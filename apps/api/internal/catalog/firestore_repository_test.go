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
