package main

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
)

func doReq(t *testing.T, router http.Handler, method, target, uid, body string) *httptest.ResponseRecorder {
	t.Helper()
	var bodyReader io.Reader
	if body != "" {
		bodyReader = bytes.NewBufferString(body)
	}
	req := httptest.NewRequest(method, target, bodyReader)
	req.Header.Set("Authorization", "Bearer dev:"+uid)
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func TestMixedCollectionsEndToEndMemoryRouter(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router := newRouter(logger, config.Config{
		Port:               "8080",
		AppEnv:             "development",
		GCPProjectID:       "bookself-local",
		AuthMode:           "dev",
		StorageBackend:     "memory",
		CORSAllowedOrigins: []string{"http://localhost:3000"},
	})

	uid := "user-collections-e2e"

	// Seed 2 books and 2 media items
	book1Rec := doReq(t, router, http.MethodPost, "/v1/books", uid, `{"title":"As Crônicas de Nárnia","author":"C. S. Lewis","totalPages":752}`)
	if book1Rec.Code != http.StatusCreated {
		t.Fatalf("create book1: %d %s", book1Rec.Code, book1Rec.Body.String())
	}
	var book1 catalog.BookItem
	_ = json.NewDecoder(book1Rec.Body).Decode(&book1)

	book2Rec := doReq(t, router, http.MethodPost, "/v1/books", uid, `{"title":"Cristianismo Puro e Simples","author":"C. S. Lewis","totalPages":288}`)
	if book2Rec.Code != http.StatusCreated {
		t.Fatalf("create book2: %d", book2Rec.Code)
	}
	var book2 catalog.BookItem
	_ = json.NewDecoder(book2Rec.Body).Decode(&book2)

	movieRec := doReq(t, router, http.MethodPost, "/v1/media", uid, `{"title":"O Senhor dos Anéis","type":"movie","creator":"Peter Jackson"}`)
	if movieRec.Code != http.StatusCreated {
		t.Fatalf("create movie: %d %s", movieRec.Code, movieRec.Body.String())
	}
	var movie catalog.MediaItem
	_ = json.NewDecoder(movieRec.Body).Decode(&movie)

	seriesRec := doReq(t, router, http.MethodPost, "/v1/media", uid, `{"title":"The Chosen","type":"series"}`)
	if seriesRec.Code != http.StatusCreated {
		t.Fatalf("create series: %d", seriesRec.Code)
	}
	var series catalog.MediaItem
	_ = json.NewDecoder(seriesRec.Body).Decode(&series)

	// Create 2 collections
	col1Rec := doReq(t, router, http.MethodPost, "/v1/collections", uid, `{"name":"Favoritos Mistos","description":"Livros e filmes"}`)
	if col1Rec.Code != http.StatusCreated {
		t.Fatalf("create col1: %d", col1Rec.Code)
	}
	var col1 collections.Collection
	_ = json.NewDecoder(col1Rec.Body).Decode(&col1)

	col2Rec := doReq(t, router, http.MethodPost, "/v1/collections", uid, `{"name":"Para o Fim de Semana"}`)
	if col2Rec.Code != http.StatusCreated {
		t.Fatalf("create col2: %d", col2Rec.Code)
	}
	var col2 collections.Collection
	_ = json.NewDecoder(col2Rec.Body).Decode(&col2)

	// Add book1 + movie to col1, and book1 to col2
	for _, target := range []string{
		"/v1/collections/" + col1.ID + "/items/" + book1.ID,
		"/v1/collections/" + col1.ID + "/items/" + movie.ID,
		"/v1/collections/" + col2.ID + "/items/" + book1.ID,
	} {
		rec := doReq(t, router, http.MethodPut, target, uid, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("PUT %s = %d %s", target, rec.Code, rec.Body.String())
		}
	}

	// Filter /v1/books?collectionId=...
	booksFilteredRec := doReq(t, router, http.MethodGet, "/v1/books?collectionId="+col1.ID, uid, "")
	if booksFilteredRec.Code != http.StatusOK {
		t.Fatalf("list books by collection: %d", booksFilteredRec.Code)
	}
	var booksResp struct {
		Items []catalog.BookItem `json:"items"`
	}
	_ = json.NewDecoder(booksFilteredRec.Body).Decode(&booksResp)
	if len(booksResp.Items) != 1 || booksResp.Items[0].ID != book1.ID {
		t.Fatalf("books filtered by col1 = %+v, want only %s", booksResp.Items, book1.ID)
	}
	if !slices.Contains(booksResp.Items[0].CollectionIDs, col1.ID) || !slices.Contains(booksResp.Items[0].CollectionIDs, col2.ID) {
		t.Fatalf("book1 collectionIds = %v, want both %s and %s", booksResp.Items[0].CollectionIDs, col1.ID, col2.ID)
	}

	// Filter /v1/media?collectionId=...
	mediaFilteredRec := doReq(t, router, http.MethodGet, "/v1/media?collectionId="+col1.ID, uid, "")
	if mediaFilteredRec.Code != http.StatusOK {
		t.Fatalf("list media by collection: %d", mediaFilteredRec.Code)
	}
	var mediaResp struct {
		Items []catalog.MediaItem `json:"items"`
	}
	_ = json.NewDecoder(mediaFilteredRec.Body).Decode(&mediaResp)
	if len(mediaResp.Items) != 1 || mediaResp.Items[0].ID != movie.ID {
		t.Fatalf("media filtered by col1 = %+v, want only %s", mediaResp.Items, movie.ID)
	}

	// Delete book1: both col1 and col2 itemCounts must decrement automatically
	delBookRec := doReq(t, router, http.MethodDelete, "/v1/books/"+book1.ID, uid, "")
	if delBookRec.Code != http.StatusNoContent {
		t.Fatalf("delete book1: %d", delBookRec.Code)
	}

	getCol1Rec := doReq(t, router, http.MethodGet, "/v1/collections/"+col1.ID, uid, "")
	var updatedCol1 collections.Collection
	_ = json.NewDecoder(getCol1Rec.Body).Decode(&updatedCol1)
	if updatedCol1.ItemCount != 1 {
		t.Fatalf("col1 itemCount after deleting book1 = %d, want 1", updatedCol1.ItemCount)
	}

	getCol2Rec := doReq(t, router, http.MethodGet, "/v1/collections/"+col2.ID, uid, "")
	var updatedCol2 collections.Collection
	_ = json.NewDecoder(getCol2Rec.Body).Decode(&updatedCol2)
	if updatedCol2.ItemCount != 0 {
		t.Fatalf("col2 itemCount after deleting book1 = %d, want 0", updatedCol2.ItemCount)
	}

	// Delete col1: movie must be preserved with empty collectionIds
	delCol1Rec := doReq(t, router, http.MethodDelete, "/v1/collections/"+col1.ID, uid, "")
	if delCol1Rec.Code != http.StatusNoContent {
		t.Fatalf("delete col1: %d", delCol1Rec.Code)
	}

	getMovieRec := doReq(t, router, http.MethodGet, "/v1/media/"+movie.ID, uid, "")
	if getMovieRec.Code != http.StatusOK {
		t.Fatalf("movie after deleting col1 status = %d, want 200", getMovieRec.Code)
	}
	var fetchedMovie catalog.MediaItem
	_ = json.NewDecoder(getMovieRec.Body).Decode(&fetchedMovie)
	if len(fetchedMovie.CollectionIDs) != 0 {
		t.Fatalf("movie collectionIds after deleting col1 = %v, want empty", fetchedMovie.CollectionIDs)
	}
}
