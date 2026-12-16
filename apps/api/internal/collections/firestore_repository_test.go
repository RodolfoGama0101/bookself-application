package collections_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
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

func TestFirestoreCollectionsMixedLifecycle(t *testing.T) {
	client := newTestFirestoreClient(t)
	colRepo := collections.NewFirestoreRepository(client)
	booksRepo := books.NewFirestoreRepository(client)
	catalogRepo := catalog.NewFirestoreRepository(client)

	ctx := context.Background()
	uid := fmt.Sprintf("test-collections-%d", time.Now().UnixNano())

	book, err := booksRepo.Create(ctx, uid, books.CreateInput{
		Title:       "A Imitação de Cristo",
		Author:      "Tomás de Kempis",
		Status:      catalog.StatusInProgress,
		TotalPages:  320,
		CurrentPage: 45,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatalf("create book: %v", err)
	}

	creator := "Christopher Nolan"
	movie, err := catalogRepo.Create(ctx, uid, catalog.CreateMediaInput{
		Title:   "Interestelar",
		Type:    catalog.MediaTypeMovie,
		Status:  catalog.StatusCompleted,
		Creator: &creator,
	})
	if err != nil {
		t.Fatalf("create movie: %v", err)
	}

	// Create mixed collection + books-only collection
	fav, err := colRepo.Create(ctx, uid, collections.CreateInput{
		Name:        "Favoritos",
		Description: "Livros e filmes marcantes",
	})
	if err != nil {
		t.Fatalf("create fav collection: %v", err)
	}
	booksOnly, err := colRepo.Create(ctx, uid, collections.CreateInput{
		Name:         "Estante de Estudo",
		AllowedTypes: []catalog.MediaType{catalog.MediaTypeBook},
	})
	if err != nil {
		t.Fatalf("create booksOnly collection: %v", err)
	}

	// Add book + movie to Favoritos, and book to Estante de Estudo
	if _, err := colRepo.AddItem(ctx, uid, fav.ID, book.ID); err != nil {
		t.Fatalf("add book to fav: %v", err)
	}
	if _, err := colRepo.AddItem(ctx, uid, fav.ID, movie.ID); err != nil {
		t.Fatalf("add movie to fav: %v", err)
	}
	// Duplicate add must not double-increment itemCount
	resDup, err := colRepo.AddItem(ctx, uid, fav.ID, book.ID)
	if err != nil {
		t.Fatalf("duplicate add book to fav: %v", err)
	}
	if resDup.Collection.ItemCount != 2 {
		t.Fatalf("fav itemCount after duplicate add = %d, want 2", resDup.Collection.ItemCount)
	}

	resMulti, err := colRepo.AddItem(ctx, uid, booksOnly.ID, book.ID)
	if err != nil {
		t.Fatalf("add book to booksOnly: %v", err)
	}
	if len(resMulti.CollectionIDs) != 2 {
		t.Fatalf("book collectionIds len = %d, want 2", len(resMulti.CollectionIDs))
	}

	// Disallowed type must fail
	if _, err := colRepo.AddItem(ctx, uid, booksOnly.ID, movie.ID); !errors.Is(err, collections.ErrMediaTypeNotAllowed) {
		t.Fatalf("expected ErrMediaTypeNotAllowed, got %v", err)
	}

	// Paginate collection items (limit=1)
	page1, err := colRepo.ListItems(ctx, uid, fav.ID, collections.ListItemsParams{Limit: 1})
	if err != nil {
		t.Fatalf("list fav items page1: %v", err)
	}
	if len(page1.Items) != 1 || page1.NextCursor == nil {
		t.Fatalf("unexpected page1: %+v", page1)
	}
	page2, err := colRepo.ListItems(ctx, uid, fav.ID, collections.ListItemsParams{
		Limit:  1,
		Cursor: *page1.NextCursor,
	})
	if err != nil {
		t.Fatalf("list fav items page2: %v", err)
	}
	if len(page2.Items) != 1 || page2.NextCursor != nil {
		t.Fatalf("unexpected page2: %+v", page2)
	}
	seenIDs := []string{page1.Items[0].ID, page2.Items[0].ID}
	if !slices.Contains(seenIDs, book.ID) || !slices.Contains(seenIDs, movie.ID) {
		t.Fatalf("paginated items %v missing book or movie", seenIDs)
	}

	// Filter books & media by collectionId
	bookList, err := booksRepo.List(ctx, uid, books.ListParams{CollectionID: fav.ID})
	if err != nil {
		t.Fatalf("books.List by collectionId: %v", err)
	}
	if len(bookList.Items) != 1 || bookList.Items[0].ID != book.ID {
		t.Fatalf("books.List filtered = %+v, want [%s]", bookList.Items, book.ID)
	}

	mediaList, err := catalogRepo.List(ctx, uid, catalog.ListParams{CollectionID: fav.ID})
	if err != nil {
		t.Fatalf("catalog.List by collectionId: %v", err)
	}
	if len(mediaList.Items) != 1 || mediaList.Items[0].ID != movie.ID {
		t.Fatalf("catalog.List filtered = %+v, want [%s]", mediaList.Items, movie.ID)
	}

	// Rename & archive Favoritos
	newName := "Favoritos Renomeados"
	archived := collections.StatusArchived
	updatedFav, err := colRepo.Update(ctx, uid, fav.ID, collections.UpdateInput{
		Name:   httpapi.Some(newName),
		Status: httpapi.Some(archived),
	})
	if err != nil {
		t.Fatalf("update fav: %v", err)
	}
	if updatedFav.Name != newName || updatedFav.Status != collections.StatusArchived {
		t.Fatalf("unexpected updated fav: %+v", updatedFav)
	}

	// Verify previewItems on fav contains both items before delete
	favBeforeDelete, err := colRepo.GetByID(ctx, uid, fav.ID)
	if err != nil {
		t.Fatalf("get fav before movie delete: %v", err)
	}
	if len(favBeforeDelete.PreviewItems) != 2 {
		t.Fatalf("fav previewItems len = %d, want 2", len(favBeforeDelete.PreviewItems))
	}

	// Publish showcase, verify single-read load, and verify revoke cleans up
	shareRes, err := colRepo.PublishShare(ctx, uid, fav.ID)
	if err != nil {
		t.Fatalf("publish fav share: %v", err)
	}
	if shareRes.Collection.ShareID == nil || *shareRes.Collection.ShareID == "" {
		t.Fatalf("expected shareId on published collection")
	}
	shareID := *shareRes.Collection.ShareID

	colRepo.ResetReadCount()
	loadedShowcase, err := colRepo.GetSharedShowcase(ctx, shareID)
	if err != nil {
		t.Fatalf("get shared showcase: %v", err)
	}
	if colRepo.ReadCount() != 1 {
		t.Fatalf("GetSharedShowcase reads = %d, want 1", colRepo.ReadCount())
	}
	if loadedShowcase.ItemCount != 2 || len(loadedShowcase.Items) != 2 {
		t.Fatalf("unexpected loaded showcase: %+v", loadedShowcase)
	}

	// Delete movie: fav itemCount must decrement atomically from 2 -> 1 and previewItems removes movie
	if err := catalogRepo.Delete(ctx, uid, movie.ID); err != nil {
		t.Fatalf("delete movie: %v", err)
	}
	favAfterMovieDelete, err := colRepo.GetByID(ctx, uid, fav.ID)
	if err != nil {
		t.Fatalf("get fav after movie delete: %v", err)
	}
	if favAfterMovieDelete.ItemCount != 1 || len(favAfterMovieDelete.PreviewItems) != 1 || favAfterMovieDelete.PreviewItems[0].ID != book.ID {
		t.Fatalf("fav after deleting movie = %+v, want itemCount=1 and preview [book]", favAfterMovieDelete)
	}

	// Revoke share clears shareId and removes shared document
	revokedFav, err := colRepo.RevokeShare(ctx, uid, fav.ID)
	if err != nil {
		t.Fatalf("revoke fav share: %v", err)
	}
	if revokedFav.ShareID != nil {
		t.Fatalf("expected shareId nil after revoke, got %v", *revokedFav.ShareID)
	}
	if _, err := colRepo.GetSharedShowcase(ctx, shareID); !errors.Is(err, collections.ErrSharedCollectionNotFound) {
		t.Fatalf("expected ErrSharedCollectionNotFound after revoke, got %v", err)
	}

	// Re-publish then delete fav collection: book preserved and showcase deleted
	reShared, err := colRepo.PublishShare(ctx, uid, fav.ID)
	if err != nil {
		t.Fatalf("re-publish fav share: %v", err)
	}
	if err := colRepo.Delete(ctx, uid, fav.ID); err != nil {
		t.Fatalf("delete fav: %v", err)
	}
	if _, err := colRepo.GetSharedShowcase(ctx, *reShared.Collection.ShareID); !errors.Is(err, collections.ErrSharedCollectionNotFound) {
		t.Fatalf("expected showcase deleted when collection deleted, got %v", err)
	}
	bookAfterDelete, err := booksRepo.GetByID(ctx, uid, book.ID)
	if err != nil {
		t.Fatalf("book should still exist after deleting collection: %v", err)
	}
	if !slices.Equal(bookAfterDelete.CollectionIDs, []string{booksOnly.ID}) {
		t.Fatalf("book collectionIds = %v, want [%s]", bookAfterDelete.CollectionIDs, booksOnly.ID)
	}
}
