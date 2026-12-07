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

	// Delete movie: fav itemCount must decrement atomically from 2 -> 1
	if err := catalogRepo.Delete(ctx, uid, movie.ID); err != nil {
		t.Fatalf("delete movie: %v", err)
	}
	favAfterMovieDelete, err := colRepo.GetByID(ctx, uid, fav.ID)
	if err != nil {
		t.Fatalf("get fav after movie delete: %v", err)
	}
	if favAfterMovieDelete.ItemCount != 1 {
		t.Fatalf("fav itemCount after deleting movie = %d, want 1", favAfterMovieDelete.ItemCount)
	}

	// Delete fav collection: book must be preserved with only booksOnly.ID
	if err := colRepo.Delete(ctx, uid, fav.ID); err != nil {
		t.Fatalf("delete fav: %v", err)
	}
	bookAfterDelete, err := booksRepo.GetByID(ctx, uid, book.ID)
	if err != nil {
		t.Fatalf("book should still exist after deleting collection: %v", err)
	}
	if !slices.Equal(bookAfterDelete.CollectionIDs, []string{booksOnly.ID}) {
		t.Fatalf("book collectionIds = %v, want [%s]", bookAfterDelete.CollectionIDs, booksOnly.ID)
	}
}
