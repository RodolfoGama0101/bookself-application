package books

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestBooksHandlers(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/books", handler.List)
	mux.HandleFunc("POST /v1/books", handler.Create)
	mux.HandleFunc("GET /v1/books/{bookId}", handler.GetByID)
	mux.HandleFunc("PATCH /v1/books/{bookId}", handler.Update)
	mux.HandleFunc("DELETE /v1/books/{bookId}", handler.Delete)

	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	tests := []struct {
		name       string
		token      string
		body       string
		wantStatus int
	}{
		{
			name:       "rejects unauthenticated create",
			token:      "",
			body:       `{"title":"Confissões","author":"Agostinho","totalPages":300}`,
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "rejects currentPage > totalPages",
			token:      "dev:user-1",
			body:       `{"title":"Confissões","author":"Agostinho","totalPages":100,"currentPage":150}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "creates valid book",
			token:      "dev:user-1",
			body:       `{"title":"Confissões","author":"Agostinho","totalPages":300,"currentPage":50,"status":"in_progress"}`,
			wantStatus: http.StatusCreated,
		},
	}

	var created catalog.BookItem
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/v1/books", bytes.NewBufferString(tc.body))
			if tc.token != "" {
				req.Header.Set("Authorization", "Bearer "+tc.token)
			}
			rec := httptest.NewRecorder()
			authRouter.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, tc.wantStatus, rec.Body.String())
			}

			if rec.Code == http.StatusCreated {
				if err := json.NewDecoder(rec.Body).Decode(&created); err != nil {
					t.Fatalf("decode book: %v", err)
				}
			}
		})
	}

	// Update by different user should return 404
	otherReq := httptest.NewRequest(http.MethodPatch, "/v1/books/"+created.ID, bytes.NewBufferString(`{"currentPage":100}`))
	otherReq.Header.Set("Authorization", "Bearer dev:other-user")
	otherRec := httptest.NewRecorder()
	authRouter.ServeHTTP(otherRec, otherReq)
	if otherRec.Code != http.StatusNotFound {
		t.Fatalf("cross-user update status = %d, want %d", otherRec.Code, http.StatusNotFound)
	}

	// Valid update by owner
	patchReq := httptest.NewRequest(http.MethodPatch, "/v1/books/"+created.ID, bytes.NewBufferString(`{"currentPage":300,"status":"completed","rating":5}`))
	patchReq.Header.Set("Authorization", "Bearer dev:user-1")
	patchRec := httptest.NewRecorder()
	authRouter.ServeHTTP(patchRec, patchReq)
	if patchRec.Code != http.StatusOK {
		t.Fatalf("owner update status = %d, want %d (%s)", patchRec.Code, http.StatusOK, patchRec.Body.String())
	}

	// Valid get by ID + search filter
	getReq := httptest.NewRequest(http.MethodGet, "/v1/books/"+created.ID, nil)
	getReq.Header.Set("Authorization", "Bearer dev:user-1")
	getRec := httptest.NewRecorder()
	authRouter.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("get by id status = %d, want %d", getRec.Code, http.StatusOK)
	}

	searchReq := httptest.NewRequest(http.MethodGet, "/v1/books?q=agostinho", nil)
	searchReq.Header.Set("Authorization", "Bearer dev:user-1")
	searchRec := httptest.NewRecorder()
	authRouter.ServeHTTP(searchRec, searchReq)
	if searchRec.Code != http.StatusOK {
		t.Fatalf("search status = %d, want %d", searchRec.Code, http.StatusOK)
	}
	var listed listBooksResponse
	if err := json.NewDecoder(searchRec.Body).Decode(&listed); err != nil {
		t.Fatalf("decode search list: %v", err)
	}
	if len(listed.Items) != 1 || listed.Items[0].ID != created.ID {
		t.Fatalf("unexpected search results: %+v", listed.Items)
	}

	// Delete by owner
	delReq := httptest.NewRequest(http.MethodDelete, "/v1/books/"+created.ID, nil)
	delReq.Header.Set("Authorization", "Bearer dev:user-1")
	delRec := httptest.NewRecorder()
	authRouter.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, want %d", delRec.Code, http.StatusNoContent)
	}
}

func TestBooksHandlersIdempotency(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/books", handler.List)
	mux.HandleFunc("POST /v1/books", handler.Create)
	mux.HandleFunc("PATCH /v1/books/{bookId}", handler.Update)
	mux.HandleFunc("DELETE /v1/books/{bookId}", handler.Delete)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(httpapi.IdempotencyKey()(mux))

	// Invalid Idempotency-Key returns 400
	badKeyReq := httptest.NewRequest(http.MethodPost, "/v1/books", bytes.NewBufferString(`{"title":"Livro","author":"Autor","totalPages":100}`))
	badKeyReq.Header.Set("Authorization", "Bearer dev:user-1")
	badKeyReq.Header.Set("Idempotency-Key", "bad\nkey")
	badKeyRec := httptest.NewRecorder()
	router.ServeHTTP(badKeyRec, badKeyReq)
	if badKeyRec.Code != http.StatusBadRequest {
		t.Fatalf("invalid idempotency key status = %d, want %d", badKeyRec.Code, http.StatusBadRequest)
	}

	// Create replay returns identical book without duplicating
	body := `{"title":"As Crônicas de Nárnia","author":"C. S. Lewis","totalPages":752}`
	req1 := httptest.NewRequest(http.MethodPost, "/v1/books", bytes.NewBufferString(body))
	req1.Header.Set("Authorization", "Bearer dev:user-1")
	req1.Header.Set("Idempotency-Key", "create-key-1")
	rec1 := httptest.NewRecorder()
	router.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusCreated {
		t.Fatalf("first create status = %d, want %d", rec1.Code, http.StatusCreated)
	}
	var book1 catalog.BookItem
	if err := json.NewDecoder(rec1.Body).Decode(&book1); err != nil {
		t.Fatalf("decode first book: %v", err)
	}

	req2 := httptest.NewRequest(http.MethodPost, "/v1/books", bytes.NewBufferString(body))
	req2.Header.Set("Authorization", "Bearer dev:user-1")
	req2.Header.Set("Idempotency-Key", "create-key-1")
	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusCreated {
		t.Fatalf("replay create status = %d, want %d", rec2.Code, http.StatusCreated)
	}
	var book2 catalog.BookItem
	if err := json.NewDecoder(rec2.Body).Decode(&book2); err != nil {
		t.Fatalf("decode second book: %v", err)
	}
	if book1.ID != book2.ID {
		t.Fatalf("expected same ID on replay, got %q and %q", book1.ID, book2.ID)
	}

	// Same key with different payload returns 409 Conflict
	conflictReq := httptest.NewRequest(http.MethodPost, "/v1/books", bytes.NewBufferString(`{"title":"Outro Livro","author":"Outro","totalPages":120}`))
	conflictReq.Header.Set("Authorization", "Bearer dev:user-1")
	conflictReq.Header.Set("Idempotency-Key", "create-key-1")
	conflictRec := httptest.NewRecorder()
	router.ServeHTTP(conflictRec, conflictReq)
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("conflict status = %d, want %d", conflictRec.Code, http.StatusConflict)
	}

	// Patch replay and conflict
	patchReq1 := httptest.NewRequest(http.MethodPatch, "/v1/books/"+book1.ID, bytes.NewBufferString(`{"currentPage":100}`))
	patchReq1.Header.Set("Authorization", "Bearer dev:user-1")
	patchReq1.Header.Set("Idempotency-Key", "patch-key-1")
	patchRec1 := httptest.NewRecorder()
	router.ServeHTTP(patchRec1, patchReq1)
	if patchRec1.Code != http.StatusOK {
		t.Fatalf("patch1 status = %d, want %d", patchRec1.Code, http.StatusOK)
	}

	patchConflict := httptest.NewRequest(http.MethodPatch, "/v1/books/"+book1.ID, bytes.NewBufferString(`{"currentPage":200}`))
	patchConflict.Header.Set("Authorization", "Bearer dev:user-1")
	patchConflict.Header.Set("Idempotency-Key", "patch-key-1")
	patchConflictRec := httptest.NewRecorder()
	router.ServeHTTP(patchConflictRec, patchConflict)
	if patchConflictRec.Code != http.StatusConflict {
		t.Fatalf("patch conflict status = %d, want %d", patchConflictRec.Code, http.StatusConflict)
	}

	// Delete replay succeeds idempotently
	delReq1 := httptest.NewRequest(http.MethodDelete, "/v1/books/"+book1.ID, nil)
	delReq1.Header.Set("Authorization", "Bearer dev:user-1")
	delReq1.Header.Set("Idempotency-Key", "del-key-1")
	delRec1 := httptest.NewRecorder()
	router.ServeHTTP(delRec1, delReq1)
	if delRec1.Code != http.StatusNoContent {
		t.Fatalf("del1 status = %d, want %d", delRec1.Code, http.StatusNoContent)
	}

	delReq2 := httptest.NewRequest(http.MethodDelete, "/v1/books/"+book1.ID, nil)
	delReq2.Header.Set("Authorization", "Bearer dev:user-1")
	delReq2.Header.Set("Idempotency-Key", "del-key-1")
	delRec2 := httptest.NewRecorder()
	router.ServeHTTP(delRec2, delReq2)
	if delRec2.Code != http.StatusNoContent {
		t.Fatalf("del2 replay status = %d, want %d", delRec2.Code, http.StatusNoContent)
	}
}

func TestBooksHandlersInputAndBodyLimits(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/books", handler.List)
	mux.HandleFunc("POST /v1/books", handler.Create)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.MaxBodyBytes(1024)(mux),
	)

	tooManyTags := make([]string, 21)
	for i := range tooManyTags {
		tooManyTags[i] = "tag"
	}
	tooManyTagsJSON, _ := json.Marshal(tooManyTags)

	tests := []struct {
		name       string
		method     string
		target     string
		body       string
		wantStatus int
	}{
		{
			name:       "rejects totalPages above 50000",
			method:     http.MethodPost,
			target:     "/v1/books",
			body:       `{"title":"Livro","author":"Autor","totalPages":50001}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects unsafe coverUrl scheme",
			method:     http.MethodPost,
			target:     "/v1/books",
			body:       `{"title":"Livro","author":"Autor","totalPages":100,"coverUrl":"javascript:alert(1)"}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects more than 20 tags",
			method:     http.MethodPost,
			target:     "/v1/books",
			body:       `{"title":"Livro","author":"Autor","totalPages":100,"tags":` + string(tooManyTagsJSON) + `}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects notes exceeding 5000 chars with oversized body check",
			method:     http.MethodPost,
			target:     "/v1/books",
			body:       `{"title":"Livro","author":"Autor","totalPages":100,"notes":"` + strings.Repeat("a", 1200) + `"}`,
			wantStatus: http.StatusRequestEntityTooLarge,
		},
		{
			name:       "rejects oversized query param",
			method:     http.MethodGet,
			target:     "/v1/books?q=" + strings.Repeat("a", 201),
			wantStatus: http.StatusBadRequest,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var bodyBuf *bytes.Buffer
			if tc.body != "" {
				bodyBuf = bytes.NewBufferString(tc.body)
			} else {
				bodyBuf = &bytes.Buffer{}
			}
			req := httptest.NewRequest(tc.method, tc.target, bodyBuf)
			req.Header.Set("Authorization", "Bearer dev:user-1")
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, tc.wantStatus, rec.Body.String())
			}
		})
	}
}
