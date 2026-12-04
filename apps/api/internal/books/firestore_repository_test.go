package books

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
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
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

func uniqueBooksUID(name string) string {
	return fmt.Sprintf("test-books-%s-%d", name, time.Now().UnixNano())
}

func TestFirestoreBooksAtomicSummaryAndConcurrency(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBooksUID("concurrency")

	created, err := repo.Create(ctx, uid, CreateInput{
		Title:       "Confissões",
		Author:      "Agostinho",
		Status:      catalog.StatusPlanned,
		TotalPages:  400,
		CurrentPage: 0,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatalf("Create failed: %v", err)
	}

	sum, err := repo.Summary(ctx, uid)
	if err != nil {
		t.Fatalf("Summary failed: %v", err)
	}
	if sum != (Summary{Total: 1, Planned: 1, InProgress: 0, Completed: 0, PagesReadTotal: 0}) {
		t.Fatalf("unexpected initial summary: %+v", sum)
	}

	// Concurrent updates to independent fields on the same book must all survive
	var wg sync.WaitGroup
	errs := make(chan error, 3)

	wg.Add(3)
	go func() {
		defer wg.Done()
		notes := "Anotação concorrente"
		_, err := repo.Update(ctx, uid, created.ID, UpdateInput{Notes: &notes})
		errs <- err
	}()
	go func() {
		defer wg.Done()
		page := 120
		st := catalog.StatusInProgress
		_, err := repo.Update(ctx, uid, created.ID, UpdateInput{CurrentPage: &page, Status: &st})
		errs <- err
	}()
	go func() {
		defer wg.Done()
		tags := []string{"teologia", "patristica"}
		_, err := repo.Update(ctx, uid, created.ID, UpdateInput{Tags: &tags})
		errs <- err
	}()
	wg.Wait()
	close(errs)

	for err := range errs {
		if err != nil {
			t.Fatalf("concurrent Update failed: %v", err)
		}
	}

	got, err := repo.GetByID(ctx, uid, created.ID)
	if err != nil {
		t.Fatalf("GetByID failed: %v", err)
	}
	if got.Notes != "Anotação concorrente" {
		t.Fatalf("lost Notes update: %q", got.Notes)
	}
	if got.Details.CurrentPage != 120 || got.Status != catalog.StatusInProgress {
		t.Fatalf("lost page/status update: page=%d status=%s", got.Details.CurrentPage, got.Status)
	}
	if !slices.Equal(got.Tags, []string{"teologia", "patristica"}) {
		t.Fatalf("lost Tags update: %v", got.Tags)
	}

	sum, err = repo.Summary(ctx, uid)
	if err != nil {
		t.Fatalf("Summary after concurrent updates failed: %v", err)
	}
	if sum != (Summary{Total: 1, Planned: 0, InProgress: 1, Completed: 0, PagesReadTotal: 120}) {
		t.Fatalf("unexpected summary after concurrent updates: %+v", sum)
	}

	// Concurrent creates followed by concurrent deletes
	createdIDs := make(chan string, 4)
	createErrs := make(chan error, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			b, err := repo.Create(ctx, uid, CreateInput{
				Title:       fmt.Sprintf("Livro %d", idx),
				Author:      "Autor",
				Status:      catalog.StatusCompleted,
				TotalPages:  100,
				CurrentPage: 100,
				Format:      catalog.FormatPhysical,
			})
			if err != nil {
				createErrs <- err
				return
			}
			createdIDs <- b.ID
		}(i)
	}
	wg.Wait()
	close(createErrs)
	close(createdIDs)
	for err := range createErrs {
		t.Fatalf("concurrent Create failed: %v", err)
	}

	var toDelete []string
	for id := range createdIDs {
		toDelete = append(toDelete, id)
	}

	delErrs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(id string) {
			defer wg.Done()
			delErrs <- repo.Delete(ctx, uid, id)
		}(toDelete[i])
	}
	wg.Wait()
	close(delErrs)
	for err := range delErrs {
		if err != nil {
			t.Fatalf("concurrent Delete failed: %v", err)
		}
	}

	sum, err = repo.Summary(ctx, uid)
	if err != nil {
		t.Fatalf("Summary failed: %v", err)
	}
	want := Summary{Total: 3, InProgress: 1, Completed: 2, PagesReadTotal: 320}
	if sum != want {
		t.Fatalf("summary after concurrent create/delete = %+v, want %+v", sum, want)
	}
}

func TestFirestoreBooksIdempotencyAndRollback(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBooksUID("idemp")

	createInput := CreateInput{
		Title:       "Cristianismo Puro e Simples",
		Author:      "C. S. Lewis",
		Status:      catalog.StatusInProgress,
		TotalPages:  288,
		CurrentPage: 40,
		Format:      catalog.FormatPhysical,
	}

	// Simulate partial failure right before commit: nothing may persist
	repo.beforeTxCommit = func(string) error {
		return errors.New("simulated failure before commit")
	}
	ctxCreate := httpapi.WithIdempotencyKey(ctx, "idem-create-1")
	if _, err := repo.Create(ctxCreate, uid, createInput); err == nil {
		t.Fatalf("expected injected failure error")
	}

	listed, err := repo.List(ctx, uid, ListParams{Limit: 20})
	if err != nil || len(listed.Items) != 0 {
		t.Fatalf("expected 0 books after rollback, got %d (err=%v)", len(listed.Items), err)
	}
	sum, err := repo.Summary(ctx, uid)
	if err != nil || sum.Total != 0 {
		t.Fatalf("expected 0 summary after rollback, got %+v (err=%v)", sum, err)
	}

	// Clear failure and retry with the same Idempotency-Key
	repo.beforeTxCommit = nil
	first, err := repo.Create(ctxCreate, uid, createInput)
	if err != nil {
		t.Fatalf("Create retry failed: %v", err)
	}
	replay, err := repo.Create(ctxCreate, uid, createInput)
	if err != nil {
		t.Fatalf("Create replay failed: %v", err)
	}
	if first.ID != replay.ID {
		t.Fatalf("replay created duplicate book: %q vs %q", first.ID, replay.ID)
	}

	sum, err = repo.Summary(ctx, uid)
	if err != nil || sum.Total != 1 || sum.PagesReadTotal != 40 {
		t.Fatalf("unexpected summary after idempotent replay: %+v (err=%v)", sum, err)
	}

	otherInput := createInput
	otherInput.Title = "Outro Título"
	if _, err := repo.Create(ctxCreate, uid, otherInput); !errors.Is(err, idempotency.ErrConflict) {
		t.Fatalf("expected ErrConflict on mismatched payload, got %v", err)
	}

	// Idempotent delete replay
	ctxDel := httpapi.WithIdempotencyKey(ctx, "idem-del-1")
	if err := repo.Delete(ctxDel, uid, first.ID); err != nil {
		t.Fatalf("Delete failed: %v", err)
	}
	if err := repo.Delete(ctxDel, uid, first.ID); err != nil {
		t.Fatalf("Delete replay failed: %v", err)
	}
	sum, err = repo.Summary(ctx, uid)
	if err != nil || sum != (Summary{}) {
		t.Fatalf("expected zeroed summary after delete, got %+v (err=%v)", sum, err)
	}
}

func TestFirestoreBooksConstantWriteReadCost(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBooksUID("cost")

	seedBooks := func(count int) string {
		var lastID string
		for i := 0; i < count; i++ {
			b, err := repo.Create(ctx, uid, CreateInput{
				Title:       fmt.Sprintf("Seed %d", i),
				Author:      "Autor",
				Status:      catalog.StatusPlanned,
				TotalPages:  200,
				CurrentPage: 0,
				Format:      catalog.FormatPhysical,
			})
			if err != nil {
				t.Fatalf("seed book failed: %v", err)
			}
			lastID = b.ID
		}
		return lastID
	}

	measureOps := func(targetID string) (createReads, updateReads, deleteReads int64) {
		repo.readCount.Store(0)
		b, err := repo.Create(ctx, uid, CreateInput{
			Title:       "Medido",
			Author:      "Autor",
			Status:      catalog.StatusInProgress,
			TotalPages:  200,
			CurrentPage: 10,
			Format:      catalog.FormatPhysical,
		})
		if err != nil {
			t.Fatalf("measured Create failed: %v", err)
		}
		createReads = repo.readCount.Load()

		repo.readCount.Store(0)
		page := 25
		if _, err := repo.Update(ctx, uid, targetID, UpdateInput{CurrentPage: &page}); err != nil {
			t.Fatalf("measured Update failed: %v", err)
		}
		updateReads = repo.readCount.Load()

		repo.readCount.Store(0)
		if err := repo.Delete(ctx, uid, b.ID); err != nil {
			t.Fatalf("measured Delete failed: %v", err)
		}
		deleteReads = repo.readCount.Load()
		return
	}

	targetSmall := seedBooks(5)
	c1, u1, d1 := measureOps(targetSmall)

	targetLarge := seedBooks(50)
	c2, u2, d2 := measureOps(targetLarge)

	if c1 != c2 || u1 != u2 || d1 != d2 {
		t.Fatalf("expected constant O(1) read cost as shelf grows: 5 books=(%d,%d,%d) vs 55 books=(%d,%d,%d)",
			c1, u1, d1, c2, u2, d2)
	}
}

func TestFirestoreBooksReconcileSummary(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBooksUID("reconcile")

	if _, err := repo.Create(ctx, uid, CreateInput{
		Title:       "Livro 1",
		Author:      "Autor 1",
		Status:      catalog.StatusInProgress,
		TotalPages:  300,
		CurrentPage: 75,
		Format:      catalog.FormatPhysical,
	}); err != nil {
		t.Fatalf("Create 1 failed: %v", err)
	}
	if _, err := repo.Create(ctx, uid, CreateInput{
		Title:       "Livro 2",
		Author:      "Autor 2",
		Status:      catalog.StatusCompleted,
		TotalPages:  200,
		CurrentPage: 200,
		Format:      catalog.FormatEbook,
	}); err != nil {
		t.Fatalf("Create 2 failed: %v", err)
	}

	// Manually corrupt stats/summary
	if _, err := repo.summaryDoc(uid).Set(ctx, map[string]any{
		"books": Summary{Total: 99, Planned: 50, PagesReadTotal: 9999},
	}, firestore.MergeAll); err != nil {
		t.Fatalf("corrupt summary failed: %v", err)
	}

	want := Summary{Total: 2, InProgress: 1, Completed: 1, PagesReadTotal: 275}
	for attempt := 1; attempt <= 2; attempt++ {
		got, err := repo.ReconcileSummary(ctx, uid)
		if err != nil {
			t.Fatalf("ReconcileSummary attempt %d failed: %v", attempt, err)
		}
		if got != want {
			t.Fatalf("ReconcileSummary attempt %d = %+v, want %+v", attempt, got, want)
		}
	}

	readBack, err := repo.Summary(ctx, uid)
	if err != nil || readBack != want {
		t.Fatalf("Summary after reconcile = %+v (err=%v), want %+v", readBack, err, want)
	}
}

func TestFirestoreBooksPatchTriState(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBooksUID("tristate")

	cover := "https://example.com/cover.jpg"
	isbn := "9788576220000"
	pub := "Cultura Cristã"
	created, err := repo.Create(ctx, uid, CreateInput{
		Title:       "Institutas",
		Author:      "João Calvino",
		CoverURL:    &cover,
		Status:      catalog.StatusInProgress,
		TotalPages:  500,
		CurrentPage: 50,
		Format:      catalog.FormatPhysical,
		ISBN:        &isbn,
		Publisher:   &pub,
		Tags:        []string{"teologia"},
		Notes:       "Nota inicial",
	})
	if err != nil {
		t.Fatalf("Create failed: %v", err)
	}

	if _, err := repo.Update(ctx, uid, created.ID, UpdateInput{
		Rating: httpapi.Some(4),
	}); err != nil {
		t.Fatalf("set rating failed: %v", err)
	}

	// Partial update preserves all omitted nullable fields
	updatedNotes := "Nota atualizada"
	if _, err := repo.Update(ctx, uid, created.ID, UpdateInput{
		Notes: &updatedNotes,
	}); err != nil {
		t.Fatalf("partial update failed: %v", err)
	}
	gotPartial, err := repo.GetByID(ctx, uid, created.ID)
	if err != nil {
		t.Fatalf("GetByID after partial failed: %v", err)
	}
	if gotPartial.Notes != updatedNotes ||
		gotPartial.CoverURL == nil || *gotPartial.CoverURL != cover ||
		gotPartial.Details.ISBN == nil || *gotPartial.Details.ISBN != isbn ||
		gotPartial.Details.Publisher == nil || *gotPartial.Details.Publisher != pub ||
		gotPartial.Rating == nil || *gotPartial.Rating != 4 {
		t.Fatalf("partial update did not preserve nullable fields: %+v", gotPartial)
	}

	// Explicit Null clears all 4 nullable fields while preserving non-nullable fields
	if _, err := repo.Update(ctx, uid, created.ID, UpdateInput{
		CoverURL:  httpapi.Null[string](),
		ISBN:      httpapi.Null[string](),
		Publisher: httpapi.Null[string](),
		Rating:    httpapi.Null[int](),
	}); err != nil {
		t.Fatalf("clear update failed: %v", err)
	}
	gotCleared, err := repo.GetByID(ctx, uid, created.ID)
	if err != nil {
		t.Fatalf("GetByID after clear failed: %v", err)
	}
	if gotCleared.CoverURL != nil || gotCleared.Details.ISBN != nil || gotCleared.Details.Publisher != nil || gotCleared.Rating != nil {
		t.Fatalf("expected nullable fields cleared in Firestore, got coverUrl=%v isbn=%v publisher=%v rating=%v",
			gotCleared.CoverURL, gotCleared.Details.ISBN, gotCleared.Details.Publisher, gotCleared.Rating)
	}
	if gotCleared.Title != "Institutas" || gotCleared.Details.Author != "João Calvino" || gotCleared.Notes != updatedNotes || len(gotCleared.Tags) != 1 {
		t.Fatalf("clear update modified non-nullable fields: %+v", gotCleared)
	}

	// Re-set all 4 nullable fields with Some
	if _, err := repo.Update(ctx, uid, created.ID, UpdateInput{
		CoverURL:  httpapi.Some("https://example.com/v2.jpg"),
		ISBN:      httpapi.Some("9780000000002"),
		Publisher: httpapi.Some("Editora V2"),
		Rating:    httpapi.Some(5),
	}); err != nil {
		t.Fatalf("re-set update failed: %v", err)
	}
	gotReset, err := repo.GetByID(ctx, uid, created.ID)
	if err != nil {
		t.Fatalf("GetByID after re-set failed: %v", err)
	}
	if gotReset.CoverURL == nil || *gotReset.CoverURL != "https://example.com/v2.jpg" ||
		gotReset.Details.ISBN == nil || *gotReset.Details.ISBN != "9780000000002" ||
		gotReset.Details.Publisher == nil || *gotReset.Details.Publisher != "Editora V2" ||
		gotReset.Rating == nil || *gotReset.Rating != 5 {
		t.Fatalf("re-set update did not persist nullable fields: %+v", gotReset)
	}

	// Idempotency distinguishes omitted UpdateInput{} from Rating: Null
	keyCtx := httpapi.WithIdempotencyKey(ctx, "fs-books-tristate-key")
	if _, err := repo.Update(keyCtx, uid, created.ID, UpdateInput{}); err != nil {
		t.Fatalf("idemp empty update failed: %v", err)
	}
	if _, err := repo.Update(keyCtx, uid, created.ID, UpdateInput{Rating: httpapi.Null[int]()}); !errors.Is(err, idempotency.ErrConflict) {
		t.Fatalf("expected idempotency.ErrConflict for empty vs null rating, got %v", err)
	}
}
