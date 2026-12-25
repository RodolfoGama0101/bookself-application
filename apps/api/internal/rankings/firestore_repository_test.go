package rankings

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
)

func TestFirestoreRankingsPromoteRequiresSourceYear(t *testing.T) {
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

	uid := fmt.Sprintf("rk-emu-%d", time.Now().UnixNano())
	booksRepo := books.NewFirestoreRepository(client)
	repo := NewFirestoreRepository(client)

	book, err := booksRepo.Create(ctx, uid, books.CreateInput{
		Title:       "Memórias Póstumas",
		Author:      "Machado de Assis",
		TotalPages:  220,
		CurrentPage: 220,
		Status:      catalog.StatusCompleted,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatalf("create book: %v", err)
	}

	// Promoting without being in the sourceYear ranking must fail with ErrEntryNotFound.
	if _, err := repo.PromoteToAllTime(ctx, uid, catalog.MediaTypeBook, PromoteInput{
		MediaItemID: book.ID,
		SourceYear:  2026,
	}); !errors.Is(err, ErrEntryNotFound) {
		t.Fatalf("expected ErrEntryNotFound when promoting item absent from sourceYear, got %v", err)
	}

	// Add to 2026, then promote to all-time.
	if _, err := repo.AddEntry(ctx, uid, "book_2026", AddEntryInput{
		MediaItemID: book.ID,
		Note:        "Obra-prima",
	}); err != nil {
		t.Fatalf("add to book_2026: %v", err)
	}
	allTime, err := repo.PromoteToAllTime(ctx, uid, catalog.MediaTypeBook, PromoteInput{
		MediaItemID: book.ID,
		SourceYear:  2026,
	})
	if err != nil {
		t.Fatalf("PromoteToAllTime failed: %v", err)
	}
	if len(allTime.Entries) != 1 || allTime.Entries[0].Note != "Obra-prima" {
		t.Fatalf("unexpected promoted entry: %+v", allTime.Entries)
	}
	if MaxRankingItems != 100 {
		t.Fatalf("expected MaxRankingItems=100, got %d", MaxRankingItems)
	}
}
