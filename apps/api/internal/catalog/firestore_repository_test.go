package catalog

import (
	"context"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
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
		ep := 8
		epPtr := &ep
		_, err := repo.Update(ctx, uid, item.ID, UpdateMediaInput{CurrentEpisode: &epPtr})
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
