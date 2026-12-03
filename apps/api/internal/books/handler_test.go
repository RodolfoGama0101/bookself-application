package books

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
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
