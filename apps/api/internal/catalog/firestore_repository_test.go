package catalog

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
)

func TestFirestoreCatalogConcurrentUpdates(t *testing.T) {
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	ctx := context.Background()
	client, err := firestore.NewClient(ctx, "bookself-local")
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	defer func() { _ = client.Close() }()

	repo := NewFirestoreRepository(client)
	uid := fmt.Sprintf("test-catalog-%d", time.Now().UnixNano())

	totalEps := 24
	curEp := 1
	item, err := repo.Create(ctx, uid, CreateMediaInput{
		Title:          "The Chosen",
		Type:           MediaTypeSeries,
		Status:         StatusInProgress,
		TotalEpisodes:  &totalEps,
		CurrentEpisode: &curEp,
	})
	if err != nil {
		t.Fatalf("Create failed: %v", err)
	}

	var wg sync.WaitGroup
	errs := make(chan error, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		notes := "Excelente série"
		_, err := repo.Update(ctx, uid, item.ID, UpdateMediaInput{Notes: &notes})
		errs <- err
	}()
	go func() {
		defer wg.Done()
		_, err := repo.Update(ctx, uid, item.ID, UpdateMediaInput{CurrentEpisode: httpapi.Some(8)})
		errs <- err
	}()
	wg.Wait()
	close(errs)

	for err := range errs {
		if err != nil {
			t.Fatalf("concurrent Update failed: %v", err)
		}
	}

	listed, err := repo.List(ctx, uid, ListParams{Limit: 10})
	if err != nil || len(listed.Items) != 1 {
		t.Fatalf("List failed: len=%d err=%v", len(listed.Items), err)
	}
	got := listed.Items[0]
	if got.Notes != "Excelente série" {
		t.Fatalf("lost Notes update: %q", got.Notes)
	}
	if got.Details.CurrentEpisode == nil || *got.Details.CurrentEpisode != 8 {
		t.Fatalf("lost CurrentEpisode update: %v", got.Details.CurrentEpisode)
	}
}

func TestFirestoreCatalogPatchTriState(t *testing.T) {
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	ctx := context.Background()
	client, err := firestore.NewClient(ctx, "bookself-local")
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	defer func() { _ = client.Close() }()

	repo := NewFirestoreRepository(client)
	uid := fmt.Sprintf("test-catalog-tristate-%d", time.Now().UnixNano())

	cover := "https://example.com/media.jpg"
	creator := "Dallas Jenkins"
	year := 2019
	runtime := 55
	totalEps := 24
	curEp := 5
	album := "OST"
	totalTracks := 10
	created, err := repo.Create(ctx, uid, CreateMediaInput{
		Title:          "The Chosen",
		Type:           MediaTypeSeries,
		CoverURL:       &cover,
		Status:         StatusInProgress,
		Creator:        &creator,
		ReleaseYear:    &year,
		RuntimeMinutes: &runtime,
		TotalEpisodes:  &totalEps,
		CurrentEpisode: &curEp,
		Album:          &album,
		TotalTracks:    &totalTracks,
		Tags:           []string{"drama"},
		Notes:          "Nota inicial",
	})
	if err != nil {
		t.Fatalf("Create failed: %v", err)
	}

	if _, err := repo.Update(ctx, uid, created.ID, UpdateMediaInput{
		Rating: httpapi.Some(4),
	}); err != nil {
		t.Fatalf("set rating failed: %v", err)
	}

	// Partial update preserves all nullable fields
	updatedNotes := "Nota atualizada"
	if _, err := repo.Update(ctx, uid, created.ID, UpdateMediaInput{
		Notes: &updatedNotes,
	}); err != nil {
		t.Fatalf("partial update failed: %v", err)
	}
	listedPartial, err := repo.List(ctx, uid, ListParams{Limit: 10})
	if err != nil || len(listedPartial.Items) != 1 {
		t.Fatalf("List after partial failed: len=%d err=%v", len(listedPartial.Items), err)
	}
	gotPartial := listedPartial.Items[0]
	if gotPartial.Notes != updatedNotes ||
		gotPartial.CoverURL == nil || *gotPartial.CoverURL != cover ||
		gotPartial.Rating == nil || *gotPartial.Rating != 4 ||
		gotPartial.Details.Creator == nil || *gotPartial.Details.Creator != creator ||
		gotPartial.Details.ReleaseYear == nil || *gotPartial.Details.ReleaseYear != year ||
		gotPartial.Details.RuntimeMinutes == nil || *gotPartial.Details.RuntimeMinutes != runtime ||
		gotPartial.Details.TotalEpisodes == nil || *gotPartial.Details.TotalEpisodes != totalEps ||
		gotPartial.Details.CurrentEpisode == nil || *gotPartial.Details.CurrentEpisode != curEp ||
		gotPartial.Details.Album == nil || *gotPartial.Details.Album != album ||
		gotPartial.Details.TotalTracks == nil || *gotPartial.Details.TotalTracks != totalTracks {
		t.Fatalf("partial update did not preserve nullable fields: %+v", gotPartial)
	}

	// Clear all 9 nullable fields with Null
	if _, err := repo.Update(ctx, uid, created.ID, UpdateMediaInput{
		CoverURL:       httpapi.Null[string](),
		Rating:         httpapi.Null[int](),
		Creator:        httpapi.Null[string](),
		ReleaseYear:    httpapi.Null[int](),
		RuntimeMinutes: httpapi.Null[int](),
		TotalEpisodes:  httpapi.Null[int](),
		CurrentEpisode: httpapi.Null[int](),
		Album:          httpapi.Null[string](),
		TotalTracks:    httpapi.Null[int](),
	}); err != nil {
		t.Fatalf("clear update failed: %v", err)
	}
	listedCleared, err := repo.List(ctx, uid, ListParams{Limit: 10})
	if err != nil || len(listedCleared.Items) != 1 {
		t.Fatalf("List after clear failed: len=%d err=%v", len(listedCleared.Items), err)
	}
	gotCleared := listedCleared.Items[0]
	if gotCleared.CoverURL != nil ||
		gotCleared.Rating != nil ||
		gotCleared.Details.Creator != nil ||
		gotCleared.Details.ReleaseYear != nil ||
		gotCleared.Details.RuntimeMinutes != nil ||
		gotCleared.Details.TotalEpisodes != nil ||
		gotCleared.Details.CurrentEpisode != nil ||
		gotCleared.Details.Album != nil ||
		gotCleared.Details.TotalTracks != nil {
		t.Fatalf("expected all 9 nullable fields cleared in Firestore, got %+v", gotCleared)
	}
	if gotCleared.Title != "The Chosen" || gotCleared.Status != StatusInProgress || len(gotCleared.Tags) != 1 || gotCleared.Notes != updatedNotes {
		t.Fatalf("clear update altered non-nullable fields: %+v", gotCleared)
	}

	// Re-set nullable fields with Some
	if _, err := repo.Update(ctx, uid, created.ID, UpdateMediaInput{
		CoverURL:       httpapi.Some("https://example.com/media-v2.jpg"),
		Rating:         httpapi.Some(5),
		Creator:        httpapi.Some("Angel Studios"),
		ReleaseYear:    httpapi.Some(2021),
		RuntimeMinutes: httpapi.Some(62),
		TotalEpisodes:  httpapi.Some(32),
		CurrentEpisode: httpapi.Some(12),
		Album:          httpapi.Some("OST V2"),
		TotalTracks:    httpapi.Some(15),
	}); err != nil {
		t.Fatalf("re-set update failed: %v", err)
	}
	listedReset, err := repo.List(ctx, uid, ListParams{Limit: 10})
	if err != nil || len(listedReset.Items) != 1 {
		t.Fatalf("List after re-set failed: len=%d err=%v", len(listedReset.Items), err)
	}
	gotReset := listedReset.Items[0]
	if gotReset.CoverURL == nil || *gotReset.CoverURL != "https://example.com/media-v2.jpg" ||
		gotReset.Rating == nil || *gotReset.Rating != 5 ||
		gotReset.Details.Creator == nil || *gotReset.Details.Creator != "Angel Studios" ||
		gotReset.Details.ReleaseYear == nil || *gotReset.Details.ReleaseYear != 2021 ||
		gotReset.Details.RuntimeMinutes == nil || *gotReset.Details.RuntimeMinutes != 62 ||
		gotReset.Details.TotalEpisodes == nil || *gotReset.Details.TotalEpisodes != 32 ||
		gotReset.Details.CurrentEpisode == nil || *gotReset.Details.CurrentEpisode != 12 ||
		gotReset.Details.Album == nil || *gotReset.Details.Album != "OST V2" ||
		gotReset.Details.TotalTracks == nil || *gotReset.Details.TotalTracks != 15 {
		t.Fatalf("re-set update did not persist nullable fields: %+v", gotReset)
	}

	// Idempotency distinguishes omitted UpdateMediaInput{} from Rating: Null
	keyCtx := httpapi.WithIdempotencyKey(ctx, "fs-catalog-tristate-key")
	if _, err := repo.Update(keyCtx, uid, created.ID, UpdateMediaInput{}); err != nil {
		t.Fatalf("idemp empty update failed: %v", err)
	}
	if _, err := repo.Update(keyCtx, uid, created.ID, UpdateMediaInput{Rating: httpapi.Null[int]()}); !errors.Is(err, idempotency.ErrConflict) {
		t.Fatalf("expected idempotency.ErrConflict for empty vs null rating, got %v", err)
	}
}

func TestFirestoreCatalogPaginationIndexesAndBoundedReads(t *testing.T) {
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	ctx := context.Background()
	client, err := firestore.NewClient(ctx, "bookself-local")
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	defer func() { _ = client.Close() }()

	repo := NewFirestoreRepository(client)
	uid := fmt.Sprintf("test-catalog-pagination-%d", time.Now().UnixNano())

	const totalMedia = 110
	sharedTimestamp := time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC)

	batch := client.Batch()
	batchCount := 0
	commitBatch := func() {
		if batchCount == 0 {
			return
		}
		if _, err := batch.Commit(ctx); err != nil {
			t.Fatalf("commit media seed batch: %v", err)
		}
		batch = client.Batch()
		batchCount = 0
	}

	for i := 0; i < totalMedia; i++ {
		title := "Obra Homônima"
		mediaType := MediaTypeMovie
		creator := fmt.Sprintf("Criador %03d", i)
		status := StatusPlanned
		if i%3 == 0 {
			mediaType = MediaTypeSeries
			status = StatusInProgress
		} else if i%5 == 0 {
			mediaType = MediaTypeMusic
		}
		if i == 7 {
			title = "Sinfonia da Esperança"
			creator = "Antônio Vivaldi"
			mediaType = MediaTypeMusic
		}

		updatedAt := sharedTimestamp.Add(time.Duration(i) * time.Second)
		if i < 12 {
			updatedAt = sharedTimestamp
		}

		docID := fmt.Sprintf("media-%03d", i)
		docRef := repo.mediaCollection(uid).Doc(docID)
		batch.Set(docRef, fsMediaDoc{
			Type:          string(mediaType),
			Title:         title,
			TitleLower:    title,
			SearchTokens:  pagination.BuildSearchTokens(title, creator),
			Status:        string(status),
			Tags:          []string{},
			CollectionIDs: []string{},
			Details: fsMediaDetails{
				Creator: &creator,
			},
			CreatedAt: updatedAt,
			UpdatedAt: updatedAt,
		})
		batchCount++
		if batchCount >= 50 {
			commitBatch()
		}
	}
	commitBatch()

	// 1. Traverse all 110 media items across pages -> zero duplicates, zero omissions
	seen := make(map[string]int, totalMedia)
	cursor := ""
	pages := 0
	for {
		pages++
		repo.ResetReadCount()
		res, err := repo.List(ctx, uid, ListParams{Limit: 20, Cursor: cursor})
		if err != nil {
			t.Fatalf("page %d failed: %v", pages, err)
		}
		if reads := repo.ReadCount(); reads > 21 {
			t.Fatalf("page %d read %d docs, want <= 21", pages, reads)
		}
		for _, item := range res.Items {
			seen[item.ID]++
		}
		if res.NextCursor == nil {
			break
		}
		cursor = *res.NextCursor
	}
	if len(seen) != totalMedia {
		t.Fatalf("visited %d unique media items, want %d", len(seen), totalMedia)
	}
	for id, count := range seen {
		if count != 1 {
			t.Fatalf("media %s visited %d times", id, count)
		}
	}

	// 2. Deep search across all types and typed search find media-007 with minimal reads
	repo.ResetReadCount()
	allTypeSearch, err := repo.List(ctx, uid, ListParams{Limit: 20, Query: "sinfonia vivaldi"})
	if err != nil {
		t.Fatalf("all-type search failed: %v", err)
	}
	allTypeReads := repo.ReadCount()
	if len(allTypeSearch.Items) != 1 || allTypeSearch.Items[0].ID != "media-007" || allTypeReads > 2 {
		t.Fatalf("unexpected all-type search result: items=%d reads=%d", len(allTypeSearch.Items), allTypeReads)
	}

	musicType := MediaTypeMusic
	repo.ResetReadCount()
	typedSearch, err := repo.List(ctx, uid, ListParams{Limit: 20, Type: &musicType, Query: "sinfonia"})
	if err != nil {
		t.Fatalf("typed search failed: %v", err)
	}
	typedReads := repo.ReadCount()
	if len(typedSearch.Items) != 1 || typedSearch.Items[0].ID != "media-007" || typedReads > 2 {
		t.Fatalf("unexpected typed search result: items=%d reads=%d", len(typedSearch.Items), typedReads)
	}

	// 3. Invalid cursor returns ErrInvalidCursor with 0 reads
	repo.ResetReadCount()
	if _, err := repo.List(ctx, uid, ListParams{Cursor: "bad-cursor"}); !errors.Is(err, ErrInvalidCursor) {
		t.Fatalf("expected ErrInvalidCursor, got %v", err)
	}
	if repo.ReadCount() != 0 {
		t.Fatalf("invalid cursor triggered %d reads, want 0", repo.ReadCount())
	}
}

func TestFirestoreCatalogAtomicSummaryAndReconcile(t *testing.T) {
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	ctx := context.Background()
	client, err := firestore.NewClient(ctx, "bookself-local")
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	defer func() { _ = client.Close() }()

	repo := NewFirestoreRepository(client)
	uid := fmt.Sprintf("test-catalog-summary-%d", time.Now().UnixNano())

	movie, err := repo.Create(ctx, uid, CreateMediaInput{
		Title:  "Interestelar",
		Type:   MediaTypeMovie,
		Status: StatusPlanned,
	})
	if err != nil {
		t.Fatalf("Create movie failed: %v", err)
	}
	series, err := repo.Create(ctx, uid, CreateMediaInput{
		Title:  "The Chosen",
		Type:   MediaTypeSeries,
		Status: StatusInProgress,
	})
	if err != nil {
		t.Fatalf("Create series failed: %v", err)
	}
	music, err := repo.Create(ctx, uid, CreateMediaInput{
		Title:  "Oceans",
		Type:   MediaTypeMusic,
		Status: StatusCompleted,
	})
	if err != nil {
		t.Fatalf("Create music failed: %v", err)
	}

	repo.ResetReadCount()
	sum, err := repo.Summary(ctx, uid)
	if err != nil {
		t.Fatalf("Summary failed: %v", err)
	}
	if repo.ReadCount() != 1 {
		t.Fatalf("expected Summary to perform 1 read, got %d", repo.ReadCount())
	}
	want := Summary{Total: 3, Movies: 1, Series: 1, Music: 1, Planned: 1, InProgress: 1, Completed: 1}
	if sum != want {
		t.Fatalf("unexpected initial summary: got %+v, want %+v", sum, want)
	}

	// Update movie status from planned -> completed
	completed := StatusCompleted
	if _, err := repo.Update(ctx, uid, movie.ID, UpdateMediaInput{Status: &completed}); err != nil {
		t.Fatalf("Update movie failed: %v", err)
	}
	// Simulated rollback preserves summary
	repo.beforeTxCommit = func(string) error { return errors.New("boom") }
	if err := repo.Delete(ctx, uid, series.ID); err == nil {
		t.Fatalf("expected simulated delete error")
	}
	repo.beforeTxCommit = nil

	sum, err = repo.Summary(ctx, uid)
	if err != nil {
		t.Fatalf("Summary after update/rollback failed: %v", err)
	}
	want = Summary{Total: 3, Movies: 1, Series: 1, Music: 1, Planned: 0, InProgress: 1, Completed: 2}
	if sum != want {
		t.Fatalf("unexpected summary after update/rollback: got %+v, want %+v", sum, want)
	}

	// Delete music item
	if err := repo.Delete(ctx, uid, music.ID); err != nil {
		t.Fatalf("Delete music failed: %v", err)
	}
	sum, err = repo.Summary(ctx, uid)
	if err != nil {
		t.Fatalf("Summary after delete failed: %v", err)
	}
	want = Summary{Total: 2, Movies: 1, Series: 1, Music: 0, Planned: 0, InProgress: 1, Completed: 1}
	if sum != want {
		t.Fatalf("unexpected summary after delete: got %+v, want %+v", sum, want)
	}

	// Corrupt summary and reconcile
	if _, err := repo.summaryDoc(uid).Set(ctx, map[string]any{
		"media": Summary{Total: 99, Movies: 99},
	}, firestore.MergeAll); err != nil {
		t.Fatalf("corrupt summary failed: %v", err)
	}
	reconciled, err := repo.ReconcileSummary(ctx, uid)
	if err != nil {
		t.Fatalf("ReconcileSummary failed: %v", err)
	}
	if reconciled != want {
		t.Fatalf("unexpected reconciled summary: got %+v, want %+v", reconciled, want)
	}
}

func TestFirestoreCatalogImportIdentityAndSeriesPosition(t *testing.T) {
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	client, err := firestore.NewClient(ctx, "bookself-local")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = client.Close() }()

	repo := NewFirestoreRepository(client)
	uid := fmt.Sprintf("test-import-media-%d", time.Now().UnixNano())
	input := CreateMediaInput{
		Type: MediaTypeSeries, Status: StatusPlanned, Title: "Título em teste",
		ExternalSource: &ExternalMediaSource{Provider: "tmdb", ID: "source-one"},
	}
	type outcome struct {
		item MediaItem
		err  error
	}
	results := make(chan outcome, 2)
	for range 2 {
		go func() {
			item, err := repo.Create(ctx, uid, input)
			results <- outcome{item: item, err: err}
		}()
	}
	first, second := <-results, <-results
	if first.err != nil || second.err != nil || first.item.ID != second.item.ID {
		t.Fatalf("expected only one record for the same identity: %+v %+v", first, second)
	}

	variant := input
	variant.ExternalSource = &ExternalMediaSource{Provider: "tmdb", ID: "source-two"}
	other, err := repo.Create(ctx, uid, variant)
	if err != nil || other.ID == first.item.ID {
		t.Fatalf("a distinct source item can have the same title: %+v %v", other, err)
	}
	summary, err := repo.Summary(ctx, uid)
	if err != nil || summary.Total != 2 || summary.Series != 2 {
		t.Fatalf("summary must count two unique series: %+v %v", summary, err)
	}

	position := SeriesProgress{Season: 4, Episode: 2}
	if _, err := repo.Update(ctx, uid, first.item.ID, UpdateMediaInput{SeriesProgress: httpapi.Some(position)}); err != nil {
		t.Fatalf("save position: %v", err)
	}
	fresh, err := NewFirestoreRepository(client).GetByID(ctx, uid, first.item.ID)
	if err != nil || fresh.Details.SeriesProgress == nil || *fresh.Details.SeriesProgress != position {
		t.Fatalf("position did not survive reload: %+v %v", fresh.Details, err)
	}
}
