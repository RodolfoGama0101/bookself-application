package books

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func setupQuotesRouter(repo Repository) http.Handler {
	handler := NewHandler(repo)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/books", handler.Create)
	mux.HandleFunc("GET /v1/books/{bookId}", handler.GetByID)
	mux.HandleFunc("DELETE /v1/books/{bookId}", handler.Delete)
	mux.HandleFunc("GET /v1/books/{bookId}/quotes", handler.ListQuotes)
	mux.HandleFunc("POST /v1/books/{bookId}/quotes", handler.CreateQuote)
	mux.HandleFunc("DELETE /v1/books/{bookId}/quotes/{quoteId}", handler.DeleteQuote)
	return httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(httpapi.IdempotencyKey()(mux))
}

func createTestBook(t *testing.T, router http.Handler, token string) catalog.BookItem {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/v1/books", bytes.NewBufferString(`{"title":"O Peregrino","author":"John Bunyan","totalPages":270,"status":"in_progress"}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create book status = %d (%s)", rec.Code, rec.Body.String())
	}
	var book catalog.BookItem
	if err := json.NewDecoder(rec.Body).Decode(&book); err != nil {
		t.Fatalf("decode book: %v", err)
	}
	return book
}

func TestBookQuotesHandlers(t *testing.T) {
	repo := NewMemoryRepository()
	router := setupQuotesRouter(repo)
	book := createTestBook(t, router, "dev:user-1")

	tests := []struct {
		name       string
		token      string
		bookID     string
		body       string
		wantStatus int
	}{
		{
			name:       "rejects unauthenticated request",
			token:      "",
			bookID:     book.ID,
			body:       `{"text":"Uma citação válida"}`,
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "rejects empty text",
			token:      "dev:user-1",
			bookID:     book.ID,
			body:       `{"text":"   "}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects invalid page",
			token:      "dev:user-1",
			bookID:     book.ID,
			body:       `{"text":"Citação","page":0}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects missing book",
			token:      "dev:user-1",
			bookID:     "missing-book",
			body:       `{"text":"Citação"}`,
			wantStatus: http.StatusNotFound,
		},
		{
			name:       "rejects other user book",
			token:      "dev:user-2",
			bookID:     book.ID,
			body:       `{"text":"Citação"}`,
			wantStatus: http.StatusNotFound,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/v1/books/"+tc.bookID+"/quotes", bytes.NewBufferString(tc.body))
			if tc.token != "" {
				req.Header.Set("Authorization", "Bearer "+tc.token)
			}
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, tc.wantStatus, rec.Body.String())
			}
		})
	}

	// Create 3 quotes with idempotency replay and conflict checks
	var created []BookQuote
	for i := 1; i <= 3; i++ {
		payload := `{"text":"Citação número ` + string(rune('0'+i)) + `","page":` + string(rune('0'+i)) + `0,"chapter":"Capítulo ` + string(rune('0'+i)) + `","note":"Nota ` + string(rune('0'+i)) + `"}`
		req := httptest.NewRequest(http.MethodPost, "/v1/books/"+book.ID+"/quotes", bytes.NewBufferString(payload))
		req.Header.Set("Authorization", "Bearer dev:user-1")
		if i == 1 {
			req.Header.Set("Idempotency-Key", "quote-key-1")
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create quote %d status = %d (%s)", i, rec.Code, rec.Body.String())
		}
		var q BookQuote
		if err := json.NewDecoder(rec.Body).Decode(&q); err != nil {
			t.Fatalf("decode quote %d: %v", i, err)
		}
		created = append(created, q)
	}

	// Idempotency replay returns same quote without incrementing quotesCount
	replayReq := httptest.NewRequest(http.MethodPost, "/v1/books/"+book.ID+"/quotes", bytes.NewBufferString(`{"text":"Citação número 1","page":10,"chapter":"Capítulo 1","note":"Nota 1"}`))
	replayReq.Header.Set("Authorization", "Bearer dev:user-1")
	replayReq.Header.Set("Idempotency-Key", "quote-key-1")
	replayRec := httptest.NewRecorder()
	router.ServeHTTP(replayRec, replayReq)
	if replayRec.Code != http.StatusCreated {
		t.Fatalf("replay status = %d (%s)", replayRec.Code, replayRec.Body.String())
	}
	var replayed BookQuote
	if err := json.NewDecoder(replayRec.Body).Decode(&replayed); err != nil {
		t.Fatalf("decode replayed quote: %v", err)
	}
	if replayed.ID != created[0].ID {
		t.Fatalf("replay ID = %s, want %s", replayed.ID, created[0].ID)
	}

	// Idempotency conflict returns 409
	conflictReq := httptest.NewRequest(http.MethodPost, "/v1/books/"+book.ID+"/quotes", bytes.NewBufferString(`{"text":"Texto diferente"}`))
	conflictReq.Header.Set("Authorization", "Bearer dev:user-1")
	conflictReq.Header.Set("Idempotency-Key", "quote-key-1")
	conflictRec := httptest.NewRecorder()
	router.ServeHTTP(conflictRec, conflictReq)
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("conflict status = %d, want %d", conflictRec.Code, http.StatusConflict)
	}

	// Verify book quotesCount == 3
	gotBook, err := repo.GetByID(context.Background(), "user-1", book.ID)
	if err != nil {
		t.Fatalf("GetByID failed: %v", err)
	}
	if gotBook.QuotesCount != 3 {
		t.Fatalf("QuotesCount = %d, want 3", gotBook.QuotesCount)
	}

	// Cursor pagination: page 1 (limit=2) -> page 2 (limit=2)
	page1Req := httptest.NewRequest(http.MethodGet, "/v1/books/"+book.ID+"/quotes?limit=2", nil)
	page1Req.Header.Set("Authorization", "Bearer dev:user-1")
	page1Rec := httptest.NewRecorder()
	router.ServeHTTP(page1Rec, page1Req)
	if page1Rec.Code != http.StatusOK {
		t.Fatalf("list page 1 status = %d (%s)", page1Rec.Code, page1Rec.Body.String())
	}
	var page1 listBookQuotesResponse
	if err := json.NewDecoder(page1Rec.Body).Decode(&page1); err != nil {
		t.Fatalf("decode page 1: %v", err)
	}
	if len(page1.Items) != 2 || page1.NextCursor == nil {
		t.Fatalf("unexpected page 1 result: items=%d nextCursor=%v", len(page1.Items), page1.NextCursor)
	}

	page2Req := httptest.NewRequest(http.MethodGet, "/v1/books/"+book.ID+"/quotes?limit=2&cursor="+url.QueryEscape(*page1.NextCursor), nil)
	page2Req.Header.Set("Authorization", "Bearer dev:user-1")
	page2Rec := httptest.NewRecorder()
	router.ServeHTTP(page2Rec, page2Req)
	if page2Rec.Code != http.StatusOK {
		t.Fatalf("list page 2 status = %d (%s)", page2Rec.Code, page2Rec.Body.String())
	}
	var page2 listBookQuotesResponse
	if err := json.NewDecoder(page2Rec.Body).Decode(&page2); err != nil {
		t.Fatalf("decode page 2: %v", err)
	}
	if len(page2.Items) != 1 || page2.NextCursor != nil {
		t.Fatalf("unexpected page 2 result: items=%d nextCursor=%v", len(page2.Items), page2.NextCursor)
	}

	// Delete quote by another user -> 404
	otherDelReq := httptest.NewRequest(http.MethodDelete, "/v1/books/"+book.ID+"/quotes/"+created[0].ID, nil)
	otherDelReq.Header.Set("Authorization", "Bearer dev:user-2")
	otherDelRec := httptest.NewRecorder()
	router.ServeHTTP(otherDelRec, otherDelReq)
	if otherDelRec.Code != http.StatusNotFound {
		t.Fatalf("other user delete status = %d, want 404", otherDelRec.Code)
	}

	// Delete quote by owner -> 204 and quotesCount decremented to 2
	delReq := httptest.NewRequest(http.MethodDelete, "/v1/books/"+book.ID+"/quotes/"+created[0].ID, nil)
	delReq.Header.Set("Authorization", "Bearer dev:user-1")
	delRec := httptest.NewRecorder()
	router.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete quote status = %d, want 204 (%s)", delRec.Code, delRec.Body.String())
	}

	gotBook, err = repo.GetByID(context.Background(), "user-1", book.ID)
	if err != nil {
		t.Fatalf("GetByID after delete failed: %v", err)
	}
	if gotBook.QuotesCount != 2 {
		t.Fatalf("QuotesCount after delete = %d, want 2", gotBook.QuotesCount)
	}

	// Deleting the book cleans up its quotes
	delBookReq := httptest.NewRequest(http.MethodDelete, "/v1/books/"+book.ID, nil)
	delBookReq.Header.Set("Authorization", "Bearer dev:user-1")
	delBookRec := httptest.NewRecorder()
	router.ServeHTTP(delBookRec, delBookReq)
	if delBookRec.Code != http.StatusNoContent {
		t.Fatalf("delete book status = %d, want 204", delBookRec.Code)
	}
	if len(repo.quotes["user-1"]) != 0 {
		t.Fatalf("expected all book quotes to be cleaned up on book delete, got %d", len(repo.quotes["user-1"]))
	}
}
