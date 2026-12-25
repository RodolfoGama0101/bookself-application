package reading_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"sync"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
)

func newTestFirestoreClient(t *testing.T) *firestore.Client {
	t.Helper()
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	client, err := firestore.NewClient(context.Background(), "bookself-local")
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	t.Cleanup(func() {
		_ = client.Close()
	})
	return client
}

func uniqueReadingUID(name string) string {
	return fmt.Sprintf("test-reading-%s-%d", name, time.Now().UnixNano())
}

func TestFirestoreReadingLifecyclePaginationAndIsolation(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := reading.NewFirestoreRepository(client)
	booksRepo := books.NewFirestoreRepository(client)
	ctx := context.Background()

	uidA := uniqueReadingUID("user-a")
	uidB := uniqueReadingUID("user-b")

	bookA1, err := booksRepo.Create(ctx, uidA, books.CreateInput{
		Title:       "Confissões",
		Author:      "Agostinho",
		Status:      catalog.StatusPlanned,
		TotalPages:  200,
		CurrentPage: 0,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatalf("create bookA1: %v", err)
	}
	bookA2, err := booksRepo.Create(ctx, uidA, books.CreateInput{
		Title:       "O Peregrino",
		Author:      "John Bunyan",
		Status:      catalog.StatusInProgress,
		TotalPages:  150,
		CurrentPage: 20,
		Format:      catalog.FormatEbook,
	})
	if err != nil {
		t.Fatalf("create bookA2: %v", err)
	}
	bookB, err := booksRepo.Create(ctx, uidB, books.CreateInput{
		Title:       "Livro Isolado B",
		Author:      "Autor B",
		Status:      catalog.StatusPlanned,
		TotalPages:  120,
		CurrentPage: 0,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatalf("create bookB: %v", err)
	}

	// 1. Create manual session with Idempotency-Key replay & conflict check
	delta40 := 40
	dur25 := 25
	manualInput := reading.CreateSessionInput{
		BookID:          bookA1.ID,
		Kind:            reading.KindReading,
		Source:          reading.SourceManual,
		PagesDelta:      &delta40,
		DurationMinutes: &dur25,
		Note:            "Primeira leitura",
	}
	idemCtx := httpapi.WithIdempotencyKey(ctx, "reading-idem-create-1")
	firstRes, err := repo.CreateSession(idemCtx, uidA, manualInput)
	if err != nil {
		t.Fatalf("CreateSession manual failed: %v", err)
	}
	if firstRes.Session.Amount != 40 || firstRes.Book.Details.CurrentPage != 40 || firstRes.Book.Status != catalog.StatusInProgress {
		t.Fatalf("unexpected manual session result: %+v", firstRes)
	}

	replayRes, err := repo.CreateSession(idemCtx, uidA, manualInput)
	if err != nil {
		t.Fatalf("CreateSession replay failed: %v", err)
	}
	if replayRes.Session.ID != firstRes.Session.ID {
		t.Fatalf("idempotent replay created duplicate session %q vs %q", replayRes.Session.ID, firstRes.Session.ID)
	}

	delta50 := 50
	conflictInput := manualInput
	conflictInput.PagesDelta = &delta50
	if _, err := repo.CreateSession(idemCtx, uidA, conflictInput); !errors.Is(err, idempotency.ErrConflict) {
		t.Fatalf("expected idempotency.ErrConflict, got %v", err)
	}

	// 2. Create session on bookA2 and completion progress_advance session on bookA1
	delta15 := 15
	sessA2, err := repo.CreateSession(ctx, uidA, reading.CreateSessionInput{
		BookID:     bookA2.ID,
		Kind:       reading.KindReading,
		Source:     reading.SourceTimer,
		PagesDelta: &delta15,
	})
	if err != nil {
		t.Fatalf("CreateSession bookA2 failed: %v", err)
	}

	toPage200 := 200
	dur60 := 60
	completeRes, err := repo.CreateSession(ctx, uidA, reading.CreateSessionInput{
		BookID:          bookA1.ID,
		Kind:            reading.KindReading,
		Source:          reading.SourceProgressAdvance,
		ToPage:          &toPage200,
		DurationMinutes: &dur60,
		Note:            "Conclusão",
	})
	if err != nil {
		t.Fatalf("CreateSession complete bookA1 failed: %v", err)
	}
	if !completeRes.Session.CompletedBook || completeRes.Session.Amount != 160 || completeRes.Book.Status != catalog.StatusCompleted {
		t.Fatalf("expected completed bookA1 after progress_advance, got %+v", completeRes)
	}

	// 3. Paginate all 3 sessions for uidA with limit=1 (zero duplicates, zero omissions)
	var seenIDs []string
	cursor := ""
	for page := 1; ; page++ {
		res, err := repo.ListSessions(ctx, uidA, reading.ListSessionsParams{Limit: 1, Cursor: cursor})
		if err != nil {
			t.Fatalf("ListSessions page %d failed: %v", page, err)
		}
		for _, item := range res.Items {
			if slices.Contains(seenIDs, item.ID) {
				t.Fatalf("duplicate session %s across pages", item.ID)
			}
			seenIDs = append(seenIDs, item.ID)
		}
		if res.NextCursor == nil {
			break
		}
		cursor = *res.NextCursor
	}
	if len(seenIDs) != 3 {
		t.Fatalf("expected 3 unique sessions, got %d (%v)", len(seenIDs), seenIDs)
	}
	for _, wantID := range []string{firstRes.Session.ID, sessA2.Session.ID, completeRes.Session.ID} {
		if !slices.Contains(seenIDs, wantID) {
			t.Fatalf("missing session %s in paginated list %v", wantID, seenIDs)
		}
	}

	// BookID filter returns only matching sessions
	filteredA1, err := repo.ListSessions(ctx, uidA, reading.ListSessionsParams{BookID: bookA1.ID, Limit: 20})
	if err != nil {
		t.Fatalf("ListSessions BookID filter failed: %v", err)
	}
	if len(filteredA1.Items) != 2 {
		t.Fatalf("expected 2 sessions for bookA1, got %d", len(filteredA1.Items))
	}
	for _, item := range filteredA1.Items {
		if item.BookID != bookA1.ID {
			t.Fatalf("filtered list returned unexpected bookId %s", item.BookID)
		}
	}

	// Invalid cursor consumes 0 Firestore reads
	repo.ResetReadCount()
	if _, err := repo.ListSessions(ctx, uidA, reading.ListSessionsParams{Cursor: "invalid-cursor"}); !errors.Is(err, reading.ErrInvalidCursor) {
		t.Fatalf("expected ErrInvalidCursor, got %v", err)
	}
	if repo.ReadCount() != 0 {
		t.Fatalf("invalid cursor performed %d reads, want 0", repo.ReadCount())
	}

	// 4. UpsertGoal, GetGoal, and GetSummary reflect sessions and goal progress
	goal, err := repo.UpsertGoal(ctx, uidA, reading.UpsertGoalInput{
		Metric: reading.MetricPages,
		Period: reading.PeriodWeekly,
		Target: 200,
		Active: true,
	})
	if err != nil {
		t.Fatalf("UpsertGoal failed: %v", err)
	}
	loadedGoal, err := repo.GetGoal(ctx, uidA)
	if err != nil || loadedGoal == nil || loadedGoal.Target != goal.Target || loadedGoal.Metric != reading.MetricPages {
		t.Fatalf("GetGoal mismatch: got %+v (err=%v)", loadedGoal, err)
	}

	summary, err := repo.GetSummary(ctx, uidA, reading.SummaryParams{Compare: true})
	if err != nil {
		t.Fatalf("GetSummary failed: %v", err)
	}
	if summary.Period.PagesRead != 215 || summary.Period.SessionsCount != 3 || summary.Period.BooksCompleted != 1 || summary.Period.DurationMinutes != 85 {
		t.Fatalf("unexpected reading summary period metrics: %+v", summary.Period)
	}
	if summary.Goal == nil || !summary.Goal.Achieved || summary.Goal.Current != 215 {
		t.Fatalf("unexpected reading summary goal progress: %+v", summary.Goal)
	}

	// 5. Strict cross-user isolation for User B
	listB, err := repo.ListSessions(ctx, uidB, reading.ListSessionsParams{Limit: 20})
	if err != nil || len(listB.Items) != 0 {
		t.Fatalf("expected empty sessions for User B, got %+v (err=%v)", listB.Items, err)
	}
	goalB, err := repo.GetGoal(ctx, uidB)
	if err != nil || goalB != nil {
		t.Fatalf("expected nil goal for User B, got %+v (err=%v)", goalB, err)
	}
	if err := repo.DeleteSession(ctx, uidB, completeRes.Session.ID, true); !errors.Is(err, reading.ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound for cross-user delete, got %v", err)
	}
	preservedBookA1, err := booksRepo.GetByID(ctx, uidA, bookA1.ID)
	if err != nil || preservedBookA1.Details.CurrentPage != 200 || preservedBookA1.Status != catalog.StatusCompleted {
		t.Fatalf("cross-user delete attempt altered User A book: %+v (err=%v)", preservedBookA1, err)
	}
	preservedBookB, err := booksRepo.GetByID(ctx, uidB, bookB.ID)
	if err != nil || preservedBookB.Details.CurrentPage != 0 {
		t.Fatalf("expected User B book untouched: %+v (err=%v)", preservedBookB, err)
	}

	// 6. Delete latest session with revertProgress=true atomically reverts book progress
	if err := repo.DeleteSession(ctx, uidA, completeRes.Session.ID, true); err != nil {
		t.Fatalf("DeleteSession with revert failed: %v", err)
	}
	revertedBookA1, err := booksRepo.GetByID(ctx, uidA, bookA1.ID)
	if err != nil {
		t.Fatalf("GetByID after revert failed: %v", err)
	}
	if revertedBookA1.Details.CurrentPage != 40 || revertedBookA1.Status != catalog.StatusInProgress || revertedBookA1.FinishedAt != nil {
		t.Fatalf("expected bookA1 reverted to page 40 / in_progress, got %+v", revertedBookA1)
	}
	remainingA1, err := repo.ListSessions(ctx, uidA, reading.ListSessionsParams{BookID: bookA1.ID, Limit: 20})
	if err != nil || len(remainingA1.Items) != 1 || remainingA1.Items[0].ID != firstRes.Session.ID {
		t.Fatalf("expected only manual session remaining for bookA1, got %+v (err=%v)", remainingA1.Items, err)
	}
}

func TestFirestoreReadingConcurrentSessions(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := reading.NewFirestoreRepository(client)
	booksRepo := books.NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueReadingUID("concurrency")

	book, err := booksRepo.Create(ctx, uid, books.CreateInput{
		Title:       "Institutas",
		Author:      "João Calvino",
		Status:      catalog.StatusPlanned,
		TotalPages:  300,
		CurrentPage: 0,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatalf("create book: %v", err)
	}

	deltas := []int{10, 20, 30}
	var wg sync.WaitGroup
	errs := make(chan error, len(deltas))

	for _, d := range deltas {
		wg.Add(1)
		go func(pages int) {
			defer wg.Done()
			p := pages
			_, err := repo.CreateSession(ctx, uid, reading.CreateSessionInput{
				BookID:     book.ID,
				Kind:       reading.KindReading,
				Source:     reading.SourceManual,
				PagesDelta: &p,
			})
			errs <- err
		}(d)
	}
	wg.Wait()
	close(errs)

	for err := range errs {
		if err != nil {
			t.Fatalf("concurrent CreateSession failed: %v", err)
		}
	}

	sessions, err := repo.ListSessions(ctx, uid, reading.ListSessionsParams{BookID: book.ID, Limit: 20})
	if err != nil || len(sessions.Items) != len(deltas) {
		t.Fatalf("expected %d persisted sessions, got %d (err=%v)", len(deltas), len(sessions.Items), err)
	}

	gotBook, err := booksRepo.GetByID(ctx, uid, book.ID)
	if err != nil {
		t.Fatalf("GetByID after concurrent sessions failed: %v", err)
	}
	if gotBook.Details.CurrentPage != 60 || gotBook.Status != catalog.StatusInProgress {
		t.Fatalf("expected CurrentPage=60 and Status=in_progress, got page=%d status=%s", gotBook.Details.CurrentPage, gotBook.Status)
	}

	sum, err := booksRepo.Summary(ctx, uid)
	if err != nil {
		t.Fatalf("books Summary failed: %v", err)
	}
	if sum.Total != 1 || sum.InProgress != 1 || sum.PagesReadTotal != 60 {
		t.Fatalf("unexpected books summary after concurrent sessions: %+v", sum)
	}
}

func TestFirestoreReadingPreservesRankSummary(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := reading.NewFirestoreRepository(client)
	booksRepo := books.NewFirestoreRepository(client)
	ctx := context.Background()

	uid := uniqueReadingUID("rank-summary")
	book, err := booksRepo.Create(ctx, uid, books.CreateInput{
		Title:       "O Senhor dos Anéis",
		Author:      "J.R.R. Tolkien",
		Status:      catalog.StatusInProgress,
		TotalPages:  500,
		CurrentPage: 100,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatalf("create book: %v", err)
	}

	bookRef := client.Collection("users").Doc(uid).Collection("mediaItems").Doc(book.ID)
	wantRankSummary := map[string]any{
		"allTimePosition": int64(1),
		"years": []map[string]any{
			{"year": int64(2026), "position": int64(2)},
		},
	}
	if _, err := bookRef.Update(ctx, []firestore.Update{
		{Path: "rankSummary", Value: wantRankSummary},
	}); err != nil {
		t.Fatalf("seed rankSummary: %v", err)
	}

	assertRawRankSummary := func(stage string) {
		t.Helper()
		snap, err := bookRef.Get(ctx)
		if err != nil {
			t.Fatalf("%s: read raw book doc: %v", stage, err)
		}
		raw, ok := snap.Data()["rankSummary"].(map[string]any)
		if !ok || raw == nil {
			t.Fatalf("%s: expected rankSummary map to remain intact, got %#v", stage, snap.Data()["rankSummary"])
		}
		if got, _ := raw["allTimePosition"].(int64); got != 1 {
			t.Fatalf("%s: expected allTimePosition=1, got %#v", stage, raw["allTimePosition"])
		}
		years, _ := raw["years"].([]any)
		if len(years) != 1 {
			t.Fatalf("%s: expected 1 annual rank entry, got %#v", stage, raw["years"])
		}
		entry, _ := years[0].(map[string]any)
		if year, _ := entry["year"].(int64); year != 2026 {
			t.Fatalf("%s: expected years[0].year=2026, got %#v", stage, entry)
		}
		if pos, _ := entry["position"].(int64); pos != 2 {
			t.Fatalf("%s: expected years[0].position=2, got %#v", stage, entry)
		}
	}

	delta := 25
	res, err := repo.CreateSession(ctx, uid, reading.CreateSessionInput{
		BookID:     book.ID,
		Kind:       reading.KindReading,
		Source:     reading.SourceManual,
		PagesDelta: &delta,
	})
	if err != nil {
		t.Fatalf("CreateSession failed: %v", err)
	}
	if res.Book.RankSummary == nil || res.Book.RankSummary.AllTimePosition == nil || *res.Book.RankSummary.AllTimePosition != 1 {
		t.Fatalf("expected CreateSession result book to preserve RankSummary, got %+v", res.Book.RankSummary)
	}
	if len(res.Book.RankSummary.Years) != 1 || res.Book.RankSummary.Years[0].Year != 2026 || res.Book.RankSummary.Years[0].Position != 2 {
		t.Fatalf("expected CreateSession result book years=[{2026 2}], got %+v", res.Book.RankSummary.Years)
	}
	assertRawRankSummary("after CreateSession")

	if err := repo.DeleteSession(ctx, uid, res.Session.ID, true); err != nil {
		t.Fatalf("DeleteSession failed: %v", err)
	}
	assertRawRankSummary("after DeleteSession")
}

func TestFirestoreDeleteSessionReconcilesReadingSummaryAndDisjointGoalWindow(t *testing.T) {
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	projectID := os.Getenv("GCP_PROJECT_ID")
	if projectID == "" {
		projectID = "bookself-local"
	}
	ctx := context.Background()
	client, err := firestore.NewClient(ctx, projectID)
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	t.Cleanup(func() { _ = client.Close() })

	uid := fmt.Sprintf("read-reconcile-%d", time.Now().UnixNano())
	booksRepo := books.NewFirestoreRepository(client)
	repo := reading.NewFirestoreRepository(client)

	book, err := booksRepo.Create(ctx, uid, books.CreateInput{
		Title:       "O Hobbit",
		Author:      "Tolkien",
		TotalPages:  300,
		CurrentPage: 0,
		Status:      catalog.StatusPlanned,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatalf("create book: %v", err)
	}
	if _, err := repo.UpsertGoal(ctx, uid, reading.UpsertGoalInput{
		Metric: reading.MetricPages,
		Period: reading.PeriodMonthly,
		Target: 300,
		Active: true,
	}); err != nil {
		t.Fatalf("upsert goal: %v", err)
	}

	today := time.Now().UTC().Format("2006-01-02")
	delta := 40
	created, err := repo.CreateSession(ctx, uid, reading.CreateSessionInput{
		BookID:     book.ID,
		Kind:       reading.KindReading,
		Source:     reading.SourceManual,
		PagesDelta: &delta,
		LoggedDate: &today,
	})
	if err != nil {
		t.Fatalf("create today session: %v", err)
	}

	// Seed an old session from 2021 and a filler session in 2023.
	oldDelta := 15
	oldDate := "2021-06-15"
	if _, err := repo.CreateSession(ctx, uid, reading.CreateSessionInput{
		BookID:     book.ID,
		Kind:       reading.KindReading,
		Source:     reading.SourceManual,
		PagesDelta: &oldDelta,
		LoggedDate: &oldDate,
	}); err != nil {
		t.Fatalf("create 2021 session: %v", err)
	}
	midDelta := 25
	midDate := "2023-04-10"
	if _, err := repo.CreateSession(ctx, uid, reading.CreateSessionInput{
		BookID:     book.ID,
		Kind:       reading.KindReading,
		Source:     reading.SourceManual,
		PagesDelta: &midDelta,
		LoggedDate: &midDate,
	}); err != nil {
		t.Fatalf("create 2023 session: %v", err)
	}

	repo.ResetReadCount()
	sumResp, err := repo.GetSummary(ctx, uid, reading.SummaryParams{
		From:   "2021-06-10",
		To:     "2021-06-20",
		BookID: book.ID,
	})
	if err != nil {
		t.Fatalf("GetSummary disjoint failed: %v", err)
	}
	if sumResp.Period.PagesRead != 15 {
		t.Fatalf("expected 2021 Period.PagesRead=15, got %d", sumResp.Period.PagesRead)
	}
	// Must NOT read the 2023 intermediate session: userDoc(1) + 2021(1) + goalWindow(1) = 3 reads.
	if reads := repo.ReadCount(); reads > 3 {
		t.Fatalf("expected <= 3 reads with disjoint goal window (skipping 2023), got %d", reads)
	}

	// Deleting today's session must reconcile stats/summary.reading.
	if err := repo.DeleteSession(ctx, uid, created.Session.ID, false); err != nil {
		t.Fatalf("DeleteSession failed: %v", err)
	}
	snap, err := client.Collection("users").Doc(uid).Collection("stats").Doc("summary").Get(ctx)
	if err != nil {
		t.Fatalf("read summary after DeleteSession: %v", err)
	}
	dash, _, err := reading.DecodeFirestoreSummary(snap, time.Now().UTC())
	if err != nil {
		t.Fatalf("DecodeFirestoreSummary failed: %v", err)
	}
	if dash.RecentDays[today] != 0 {
		t.Fatalf("expected today recentDays=0 after deleting today's session, got %d", dash.RecentDays[today])
	}
}
