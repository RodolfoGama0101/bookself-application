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

	// Verify previewItems tracks items on col1 (has book1 and movie)
	getCol1Initial := doReq(t, router, http.MethodGet, "/v1/collections/"+col1.ID, uid, "")
	var col1Initial collections.Collection
	_ = json.NewDecoder(getCol1Initial.Body).Decode(&col1Initial)
	if len(col1Initial.PreviewItems) != 2 {
		t.Fatalf("col1 previewItems len = %d, want 2 (%+v)", len(col1Initial.PreviewItems), col1Initial.PreviewItems)
	}

	// Delete book1: both col1 and col2 itemCounts & previewItems must update automatically
	delBookRec := doReq(t, router, http.MethodDelete, "/v1/books/"+book1.ID, uid, "")
	if delBookRec.Code != http.StatusNoContent {
		t.Fatalf("delete book1: %d", delBookRec.Code)
	}

	getCol1Rec := doReq(t, router, http.MethodGet, "/v1/collections/"+col1.ID, uid, "")
	var updatedCol1 collections.Collection
	_ = json.NewDecoder(getCol1Rec.Body).Decode(&updatedCol1)
	if updatedCol1.ItemCount != 1 || len(updatedCol1.PreviewItems) != 1 || updatedCol1.PreviewItems[0].ID != movie.ID {
		t.Fatalf("col1 after deleting book1 = %+v, want itemCount=1 and preview [movie]", updatedCol1)
	}

	getCol2Rec := doReq(t, router, http.MethodGet, "/v1/collections/"+col2.ID, uid, "")
	var updatedCol2 collections.Collection
	_ = json.NewDecoder(getCol2Rec.Body).Decode(&updatedCol2)
	if updatedCol2.ItemCount != 0 || len(updatedCol2.PreviewItems) != 0 {
		t.Fatalf("col2 after deleting book1 = %+v, want itemCount=0 and empty previews", updatedCol2)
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

func TestCollectionShareShowcaseEndToEndMemoryRouter(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router := newRouter(logger, config.Config{
		Port:               "8080",
		AppEnv:             "development",
		GCPProjectID:       "bookself-local",
		AuthMode:           "dev",
		StorageBackend:     "memory",
		CORSAllowedOrigins: []string{"http://localhost:3000"},
	})

	uid := "user-showcase-e2e"

	bookRec := doReq(t, router, http.MethodPost, "/v1/books", uid, `{"title":"Cristianismo Puro e Simples","author":"C. S. Lewis","status":"completed","totalPages":288,"currentPage":288,"notes":"Anotação privada secreta"}`)
	if bookRec.Code != http.StatusCreated {
		t.Fatalf("create book: %d %s", bookRec.Code, bookRec.Body.String())
	}
	var book catalog.BookItem
	_ = json.NewDecoder(bookRec.Body).Decode(&book)
	if patchRec := doReq(t, router, http.MethodPatch, "/v1/books/"+book.ID, uid, `{"rating":5}`); patchRec.Code != http.StatusOK {
		t.Fatalf("rate book: %d %s", patchRec.Code, patchRec.Body.String())
	}

	movieRec := doReq(t, router, http.MethodPost, "/v1/media", uid, `{"title":"O Senhor dos Anéis","type":"movie","creator":"Peter Jackson","status":"completed","notes":"Nota confidencial do filme"}`)
	if movieRec.Code != http.StatusCreated {
		t.Fatalf("create movie: %d %s", movieRec.Code, movieRec.Body.String())
	}
	var movie catalog.MediaItem
	_ = json.NewDecoder(movieRec.Body).Decode(&movie)
	if patchRec := doReq(t, router, http.MethodPatch, "/v1/media/"+movie.ID, uid, `{"rating":4}`); patchRec.Code != http.StatusOK {
		t.Fatalf("rate movie: %d %s", patchRec.Code, patchRec.Body.String())
	}

	seriesRec := doReq(t, router, http.MethodPost, "/v1/media", uid, `{"title":"The Chosen","type":"series"}`)
	if seriesRec.Code != http.StatusCreated {
		t.Fatalf("create series: %d %s", seriesRec.Code, seriesRec.Body.String())
	}
	var series catalog.MediaItem
	_ = json.NewDecoder(seriesRec.Body).Decode(&series)

	colRec := doReq(t, router, http.MethodPost, "/v1/collections", uid, `{"name":"Vitrine Especial","description":"Favoritos públicos"}`)
	if colRec.Code != http.StatusCreated {
		t.Fatalf("create collection: %d %s", colRec.Code, colRec.Body.String())
	}
	var col collections.Collection
	_ = json.NewDecoder(colRec.Body).Decode(&col)

	for _, itemID := range []string{book.ID, movie.ID} {
		rec := doReq(t, router, http.MethodPut, "/v1/collections/"+col.ID+"/items/"+itemID, uid, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("add item %s: %d %s", itemID, rec.Code, rec.Body.String())
		}
	}

	// Publish showcase and inspect publicly without Authorization header
	pubRec := doReq(t, router, http.MethodPost, "/v1/collections/"+col.ID+"/share", uid, "")
	if pubRec.Code != http.StatusOK {
		t.Fatalf("publish share status = %d (%s)", pubRec.Code, pubRec.Body.String())
	}
	var pubRes collections.ShareResult
	_ = json.NewDecoder(pubRec.Body).Decode(&pubRes)
	if pubRes.Collection.ShareID == nil || *pubRes.Collection.ShareID == "" {
		t.Fatalf("expected non-empty shareId, got %+v", pubRes.Collection)
	}
	shareID := *pubRes.Collection.ShareID

	publicReq := httptest.NewRequest(http.MethodGet, "/v1/shared/collections/"+shareID, nil)
	publicRec := httptest.NewRecorder()
	router.ServeHTTP(publicRec, publicReq)
	if publicRec.Code != http.StatusOK {
		t.Fatalf("public showcase status = %d (%s)", publicRec.Code, publicRec.Body.String())
	}
	publicBody := publicRec.Body.String()
	if bytes.Contains([]byte(publicBody), []byte("Anotação privada secreta")) || bytes.Contains([]byte(publicBody), []byte("Nota confidencial")) || bytes.Contains([]byte(publicBody), []byte(uid)) {
		t.Fatalf("public showcase leaked private notes or uid: %s", publicBody)
	}
	var fetchedShowcase collections.SharedCollectionShowcase
	_ = json.Unmarshal([]byte(publicBody), &fetchedShowcase)
	if fetchedShowcase.ItemCount != 2 || fetchedShowcase.CompletedCount != 2 || fetchedShowcase.AverageRating == nil || *fetchedShowcase.AverageRating != 4.5 {
		t.Fatalf("unexpected showcase metrics: %+v", fetchedShowcase)
	}

	// Add series and refresh share -> keeps same shareID and increments items
	if rec := doReq(t, router, http.MethodPut, "/v1/collections/"+col.ID+"/items/"+series.ID, uid, ""); rec.Code != http.StatusOK {
		t.Fatalf("add series to col: %d", rec.Code)
	}
	refreshRec := doReq(t, router, http.MethodPost, "/v1/collections/"+col.ID+"/share", uid, "")
	if refreshRec.Code != http.StatusOK {
		t.Fatalf("refresh share status = %d", refreshRec.Code)
	}
	var refreshed collections.ShareResult
	_ = json.NewDecoder(refreshRec.Body).Decode(&refreshed)
	if refreshed.Showcase.ShareID != shareID || refreshed.Showcase.ItemCount != 3 {
		t.Fatalf("refresh changed shareID or wrong count: %+v", refreshed.Showcase)
	}

	// Revoke share -> public showcase returns 404
	revRec := doReq(t, router, http.MethodDelete, "/v1/collections/"+col.ID+"/share", uid, "")
	if revRec.Code != http.StatusOK {
		t.Fatalf("revoke share status = %d", revRec.Code)
	}
	revokedPublicReq := httptest.NewRequest(http.MethodGet, "/v1/shared/collections/"+shareID, nil)
	revokedPublicRec := httptest.NewRecorder()
	router.ServeHTTP(revokedPublicRec, revokedPublicReq)
	if revokedPublicRec.Code != http.StatusNotFound {
		t.Fatalf("revoked showcase status = %d, want 404", revokedPublicRec.Code)
	}

	// Re-publish share, then delete collection: showcase must be removed and items preserved
	rePubRec := doReq(t, router, http.MethodPost, "/v1/collections/"+col.ID+"/share", uid, "")
	if rePubRec.Code != http.StatusOK {
		t.Fatalf("re-publish share status = %d", rePubRec.Code)
	}
	var rePubRes collections.ShareResult
	_ = json.NewDecoder(rePubRec.Body).Decode(&rePubRes)

	delColRec := doReq(t, router, http.MethodDelete, "/v1/collections/"+col.ID, uid, "")
	if delColRec.Code != http.StatusNoContent {
		t.Fatalf("delete col: %d", delColRec.Code)
	}

	deletedColPublicReq := httptest.NewRequest(http.MethodGet, "/v1/shared/collections/"+rePubRes.Showcase.ShareID, nil)
	deletedColPublicRec := httptest.NewRecorder()
	router.ServeHTTP(deletedColPublicRec, deletedColPublicReq)
	if deletedColPublicRec.Code != http.StatusNotFound {
		t.Fatalf("deleted collection showcase status = %d, want 404", deletedColPublicRec.Code)
	}

	getMovieRec := doReq(t, router, http.MethodGet, "/v1/media/"+movie.ID, uid, "")
	if getMovieRec.Code != http.StatusOK {
		t.Fatalf("movie after deleting col status = %d, want 200", getMovieRec.Code)
	}
}
