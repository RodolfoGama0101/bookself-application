package collections

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestCollectionsHandlers(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/collections", handler.List)
	mux.HandleFunc("POST /v1/collections", handler.Create)
	mux.HandleFunc("DELETE /v1/collections/{collectionId}", handler.Delete)

	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	createReq := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Teologia","description":"Livros de estudo"}`),
	)
	createReq.Header.Set("Authorization", "Bearer dev:user-1")
	createRec := httptest.NewRecorder()
	authRouter.ServeHTTP(createRec, createReq)

	if createRec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, want %d", createRec.Code, http.StatusCreated)
	}

	var created Collection
	if err := json.NewDecoder(createRec.Body).Decode(&created); err != nil {
		t.Fatalf("decode collection: %v", err)
	}

	// Cross-user delete must fail with 404
	otherDel := httptest.NewRequest(http.MethodDelete, "/v1/collections/"+created.ID, nil)
	otherDel.Header.Set("Authorization", "Bearer dev:user-2")
	otherRec := httptest.NewRecorder()
	authRouter.ServeHTTP(otherRec, otherDel)
	if otherRec.Code != http.StatusNotFound {
		t.Fatalf("cross-user delete status = %d, want %d", otherRec.Code, http.StatusNotFound)
	}

	// Owner delete succeeds
	delReq := httptest.NewRequest(http.MethodDelete, "/v1/collections/"+created.ID, nil)
	delReq.Header.Set("Authorization", "Bearer dev:user-1")
	delRec := httptest.NewRecorder()
	authRouter.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, want %d", delRec.Code, http.StatusNoContent)
	}
}

func TestCollectionsHandlersInputAndBodyLimits(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/collections", handler.Create)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.MaxBodyBytes(1024)(mux),
	)

	tooLongDesc := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Teologia","description":"`+strings.Repeat("a", 301)+`"}`),
	)
	tooLongDesc.Header.Set("Authorization", "Bearer dev:user-1")
	recDesc := httptest.NewRecorder()
	router.ServeHTTP(recDesc, tooLongDesc)
	if recDesc.Code != http.StatusBadRequest {
		t.Fatalf("description > 300 status = %d, want 400", recDesc.Code)
	}

	oversized := httptest.NewRequest(
		http.MethodPost,
		"/v1/collections",
		bytes.NewBufferString(`{"name":"Teologia","description":"`+strings.Repeat("b", 1200)+`"}`),
	)
	oversized.Header.Set("Authorization", "Bearer dev:user-1")
	recLarge := httptest.NewRecorder()
	router.ServeHTTP(recLarge, oversized)
	if recLarge.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized status = %d, want 413", recLarge.Code)
	}
}
