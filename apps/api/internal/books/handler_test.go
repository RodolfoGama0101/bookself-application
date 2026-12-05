package books

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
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

func TestBooksPatchTriStateAndValidation(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/books", handler.Create)
	mux.HandleFunc("GET /v1/books/{bookId}", handler.GetByID)
	mux.HandleFunc("PATCH /v1/books/{bookId}", handler.Update)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.IdempotencyKey()(mux),
	)

	doReq := func(method, target, body string, idempKey string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, bytes.NewBufferString(body))
		req.Header.Set("Authorization", "Bearer dev:user-1")
		if idempKey != "" {
			req.Header.Set("Idempotency-Key", idempKey)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// Create initial book with nullable metadata populated
	createRec := doReq(http.MethodPost, "/v1/books", `{
		"title":"Institutas",
		"author":"João Calvino",
		"coverUrl":"https://example.com/cover.jpg",
		"status":"in_progress",
		"totalPages":600,
		"currentPage":120,
		"format":"physical",
		"isbn":"9788576220000",
		"publisher":"Cultura Cristã",
		"tags":["teologia","classicos"],
		"notes":"Leitura inicial"
	}`, "")
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, want 201 (%s)", createRec.Code, createRec.Body.String())
	}
	var created catalog.BookItem
	if err := json.NewDecoder(createRec.Body).Decode(&created); err != nil {
		t.Fatalf("decode created: %v", err)
	}

	// Set rating via PATCH
	rateRec := doReq(http.MethodPatch, "/v1/books/"+created.ID, `{"rating":4}`, "")
	if rateRec.Code != http.StatusOK {
		t.Fatalf("rate status = %d, want 200 (%s)", rateRec.Code, rateRec.Body.String())
	}

	// Partial PATCH preserves all omitted fields
	partialRec := doReq(http.MethodPatch, "/v1/books/"+created.ID, `{"notes":"Atualizado"}`, "")
	if partialRec.Code != http.StatusOK {
		t.Fatalf("partial patch status = %d, want 200 (%s)", partialRec.Code, partialRec.Body.String())
	}
	var afterPartial catalog.BookItem
	if err := json.NewDecoder(partialRec.Body).Decode(&afterPartial); err != nil {
		t.Fatalf("decode afterPartial: %v", err)
	}
	if afterPartial.Notes != "Atualizado" ||
		afterPartial.Title != "Institutas" ||
		afterPartial.Details.Author != "João Calvino" ||
		afterPartial.CoverURL == nil || *afterPartial.CoverURL != "https://example.com/cover.jpg" ||
		afterPartial.Details.ISBN == nil || *afterPartial.Details.ISBN != "9788576220000" ||
		afterPartial.Details.Publisher == nil || *afterPartial.Details.Publisher != "Cultura Cristã" ||
		afterPartial.Rating == nil || *afterPartial.Rating != 4 ||
		afterPartial.Details.TotalPages != 600 ||
		afterPartial.Details.CurrentPage != 120 ||
		afterPartial.Details.Format != catalog.FormatPhysical ||
		len(afterPartial.Tags) != 2 ||
		afterPartial.Status != catalog.StatusInProgress {
		t.Fatalf("partial patch did not preserve omitted fields: %+v", afterPartial)
	}

	// Explicit null clears all 4 nullable fields while preserving non-nullable fields
	clearRec := doReq(http.MethodPatch, "/v1/books/"+created.ID, `{"coverUrl":null,"isbn":null,"publisher":null,"rating":null}`, "")
	if clearRec.Code != http.StatusOK {
		t.Fatalf("clear patch status = %d, want 200 (%s)", clearRec.Code, clearRec.Body.String())
	}
	var afterClear catalog.BookItem
	if err := json.NewDecoder(clearRec.Body).Decode(&afterClear); err != nil {
		t.Fatalf("decode afterClear: %v", err)
	}
	if afterClear.CoverURL != nil || afterClear.Details.ISBN != nil || afterClear.Details.Publisher != nil || afterClear.Rating != nil {
		t.Fatalf("expected all nullable fields cleared, got coverUrl=%v isbn=%v publisher=%v rating=%v",
			afterClear.CoverURL, afterClear.Details.ISBN, afterClear.Details.Publisher, afterClear.Rating)
	}
	if afterClear.Title != "Institutas" || afterClear.Notes != "Atualizado" || len(afterClear.Tags) != 2 ||
		afterClear.Details.TotalPages != 600 || afterClear.Details.CurrentPage != 120 || afterClear.Status != catalog.StatusInProgress {
		t.Fatalf("clear patch altered non-nullable fields: %+v", afterClear)
	}

	// Re-set nullable fields to non-null values
	resetRec := doReq(http.MethodPatch, "/v1/books/"+created.ID, `{"coverUrl":"https://example.com/new.jpg","isbn":"9780000000001","publisher":"Nova","rating":5}`, "")
	if resetRec.Code != http.StatusOK {
		t.Fatalf("reset patch status = %d, want 200 (%s)", resetRec.Code, resetRec.Body.String())
	}
	var afterReset catalog.BookItem
	if err := json.NewDecoder(resetRec.Body).Decode(&afterReset); err != nil {
		t.Fatalf("decode afterReset: %v", err)
	}
	if afterReset.CoverURL == nil || *afterReset.CoverURL != "https://example.com/new.jpg" ||
		afterReset.Details.ISBN == nil || *afterReset.Details.ISBN != "9780000000001" ||
		afterReset.Details.Publisher == nil || *afterReset.Details.Publisher != "Nova" ||
		afterReset.Rating == nil || *afterReset.Rating != 5 {
		t.Fatalf("reset patch did not restore nullable fields: %+v", afterReset)
	}

	// Whitespace-only isbn and publisher clear them to nil
	wsRec := doReq(http.MethodPatch, "/v1/books/"+created.ID, `{"isbn":"   ","publisher":" \t "}`, "")
	if wsRec.Code != http.StatusOK {
		t.Fatalf("whitespace patch status = %d, want 200 (%s)", wsRec.Code, wsRec.Body.String())
	}
	var afterWS catalog.BookItem
	if err := json.NewDecoder(wsRec.Body).Decode(&afterWS); err != nil {
		t.Fatalf("decode afterWS: %v", err)
	}
	if afterWS.Details.ISBN != nil || afterWS.Details.Publisher != nil {
		t.Fatalf("expected whitespace isbn/publisher to clear to nil, got isbn=%v pub=%v", afterWS.Details.ISBN, afterWS.Details.Publisher)
	}

	// Empty coverUrl string rejected with 400 validation_error on POST and PATCH
	for _, tc := range []struct {
		name   string
		method string
		target string
		body   string
	}{
		{"POST empty coverUrl", http.MethodPost, "/v1/books", `{"title":"L","author":"A","totalPages":10,"coverUrl":""}`},
		{"PATCH empty coverUrl", http.MethodPatch, "/v1/books/" + created.ID, `{"coverUrl":""}`},
		{"PATCH null title", http.MethodPatch, "/v1/books/" + created.ID, `{"title":null}`},
		{"PATCH null author", http.MethodPatch, "/v1/books/" + created.ID, `{"author":null}`},
		{"PATCH null status", http.MethodPatch, "/v1/books/" + created.ID, `{"status":null}`},
		{"PATCH null totalPages", http.MethodPatch, "/v1/books/" + created.ID, `{"totalPages":null}`},
		{"PATCH null currentPage", http.MethodPatch, "/v1/books/" + created.ID, `{"currentPage":null}`},
		{"PATCH null format", http.MethodPatch, "/v1/books/" + created.ID, `{"format":null}`},
		{"PATCH null tags", http.MethodPatch, "/v1/books/" + created.ID, `{"tags":null}`},
		{"PATCH null notes", http.MethodPatch, "/v1/books/" + created.ID, `{"notes":null}`},
		{"POST unknown previewUrl", http.MethodPost, "/v1/books", `{"title":"L","author":"A","totalPages":10,"previewUrl":"https://example.com/p"}`},
		{"POST unknown externalRating", http.MethodPost, "/v1/books", `{"title":"L","author":"A","totalPages":10,"externalRating":4.5}`},
		{"PATCH unknown previewUrl", http.MethodPatch, "/v1/books/" + created.ID, `{"previewUrl":"https://example.com/p"}`},
		{"PATCH unknown externalRating", http.MethodPatch, "/v1/books/" + created.ID, `{"externalRating":4.5}`},
		{"PATCH unknown extraField", http.MethodPatch, "/v1/books/" + created.ID, `{"unknownField":123}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := doReq(tc.method, tc.target, tc.body, "")
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("%s status = %d, want 400 (%s)", tc.name, rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), `"validation_error"`) {
				t.Fatalf("%s expected validation_error code, got %s", tc.name, rec.Body.String())
			}
		})
	}

	// Idempotency distinguishes omitted {} from explicit {"rating":null}
	recEmpty := doReq(http.MethodPatch, "/v1/books/"+created.ID, `{}`, "tristate-idemp-1")
	if recEmpty.Code != http.StatusOK {
		t.Fatalf("idemp empty patch status = %d, want 200 (%s)", recEmpty.Code, recEmpty.Body.String())
	}
	recNullConflict := doReq(http.MethodPatch, "/v1/books/"+created.ID, `{"rating":null}`, "tristate-idemp-1")
	if recNullConflict.Code != http.StatusConflict {
		t.Fatalf("idemp conflict status = %d, want 409 (%s)", recNullConflict.Code, recNullConflict.Body.String())
	}
}

func TestBooksPaginationValidationAndLargeLibrary(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/books", handler.List)
	mux.HandleFunc("POST /v1/books", handler.Create)
	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	const totalBooks = 120
	for i := 0; i < totalBooks; i++ {
		title := "Título Repetido"
		author := fmt.Sprintf("Autor %03d", i)
		status := "in_progress"
		if i%3 == 0 {
			status = "completed"
		}
		if i == 5 {
			title = "As Confissões Únicas"
			author = "Agostinho"
		}
		body := fmt.Sprintf(`{"title":%q,"author":%q,"totalPages":200,"status":%q}`, title, author, status)
		req := httptest.NewRequest(http.MethodPost, "/v1/books", bytes.NewBufferString(body))
		req.Header.Set("Authorization", "Bearer dev:pager-user")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("seed book %d status = %d: %s", i, rec.Code, rec.Body.String())
		}
	}

	// Traverse all 120 books (many with identical titles & microsecond-close/equal timestamps)
	seen := make(map[string]int, totalBooks)
	var orderedIDs []string
	cursor := ""
	pages := 0
	for {
		pages++
		target := "/v1/books?limit=25"
		if cursor != "" {
			target += "&cursor=" + url.QueryEscape(cursor)
		}
		req := httptest.NewRequest(http.MethodGet, target, nil)
		req.Header.Set("Authorization", "Bearer dev:pager-user")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("page %d status = %d: %s", pages, rec.Code, rec.Body.String())
		}
		var page listBooksResponse
		if err := json.NewDecoder(rec.Body).Decode(&page); err != nil {
			t.Fatalf("decode page %d: %v", pages, err)
		}
		for _, item := range page.Items {
			seen[item.ID]++
			orderedIDs = append(orderedIDs, item.ID)
		}
		if page.NextCursor == nil {
			break
		}
		if pages == 1 {
			// Reusing a cursor with a changed filter must return 400 invalid_cursor
			mismatchReq := httptest.NewRequest(http.MethodGet, "/v1/books?limit=25&status=completed&cursor="+url.QueryEscape(*page.NextCursor), nil)
			mismatchReq.Header.Set("Authorization", "Bearer dev:pager-user")
			mismatchRec := httptest.NewRecorder()
			authRouter.ServeHTTP(mismatchRec, mismatchReq)
			if mismatchRec.Code != http.StatusBadRequest || !strings.Contains(mismatchRec.Body.String(), `"invalid_cursor"`) {
				t.Fatalf("expected 400 invalid_cursor on filter mismatch, got %d (%s)", mismatchRec.Code, mismatchRec.Body.String())
			}
		}
		cursor = *page.NextCursor
	}

	if len(orderedIDs) != totalBooks || len(seen) != totalBooks {
		t.Fatalf("visited %d total / %d unique books, want %d", len(orderedIDs), len(seen), totalBooks)
	}

	// Invalid cursor returns 400 invalid_cursor
	badReq := httptest.NewRequest(http.MethodGet, "/v1/books?cursor=not-valid-base64", nil)
	badReq.Header.Set("Authorization", "Bearer dev:pager-user")
	badRec := httptest.NewRecorder()
	authRouter.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest || !strings.Contains(badRec.Body.String(), `"invalid_cursor"`) {
		t.Fatalf("expected 400 invalid_cursor, got %d (%s)", badRec.Code, badRec.Body.String())
	}

	// Searching for item created early (outside page 1) finds it accent-insensitively on page 1
	searchReq := httptest.NewRequest(http.MethodGet, "/v1/books?q="+url.QueryEscape("confissoes agost"), nil)
	searchReq.Header.Set("Authorization", "Bearer dev:pager-user")
	searchRec := httptest.NewRecorder()
	authRouter.ServeHTTP(searchRec, searchReq)
	if searchRec.Code != http.StatusOK {
		t.Fatalf("search status = %d: %s", searchRec.Code, searchRec.Body.String())
	}
	var searchRes listBooksResponse
	if err := json.NewDecoder(searchRec.Body).Decode(&searchRes); err != nil {
		t.Fatalf("decode search: %v", err)
	}
	if len(searchRes.Items) != 1 || searchRes.Items[0].Title != "As Confissões Únicas" {
		t.Fatalf("expected deep search hit on page 1, got %+v", searchRes.Items)
	}
}
