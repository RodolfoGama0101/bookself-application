package books

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestGoogleBooksSearchHandlerAndClient(t *testing.T) {
	var upstreamCalls atomic.Int32

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls := upstreamCalls.Add(1)
		_ = calls

		q := r.URL.Query().Get("q")
		if q == "upstream-fail" {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"items": [
				{
					"id": "gb-1",
					"volumeInfo": {
						"title": "O Peregrino",
						"subtitle": "A jornada do cristão",
						"authors": ["John Bunyan"],
						"publisher": "Mundo Cristão",
						"publishedDate": "2019-03-15",
						"pageCount": 240,
						"categories": ["Religion", "Classics"],
						"description": "<p>Clássico da literatura <b>cristã</b>.</p>",
						"language": "pt",
						"industryIdentifiers": [
							{"type": "ISBN_10", "identifier": "8543301234"},
							{"type": "ISBN_13", "identifier": "9788543301235"}
						],
						"imageLinks": {
							"thumbnail": "http://books.google.com/books/content?id=gb-1&zoom=1&edge=curl"
						}
					}
				}
			]
		}`))
	}))
	defer upstream.Close()

	client := NewGoogleBooksClientWithConfig(upstream.URL, "test-key", upstream.Client())
	handler := NewHandlerWithSearcher(NewMemoryRepository(), client)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/books/search", handler.Search)
	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	t.Run("rejects unauthenticated search", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=Peregrino", nil)
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusUnauthorized)
		}
	})

	t.Run("validates short query and invalid limit", func(t *testing.T) {
		shortReq := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=a", nil)
		shortReq.Header.Set("Authorization", "Bearer dev:user-1")
		shortRec := httptest.NewRecorder()
		authRouter.ServeHTTP(shortRec, shortReq)
		if shortRec.Code != http.StatusBadRequest {
			t.Fatalf("short query status = %d, want %d", shortRec.Code, http.StatusBadRequest)
		}

		limitReq := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=Peregrino&limit=25", nil)
		limitReq.Header.Set("Authorization", "Bearer dev:user-1")
		limitRec := httptest.NewRecorder()
		authRouter.ServeHTTP(limitRec, limitReq)
		if limitRec.Code != http.StatusBadRequest {
			t.Fatalf("invalid limit status = %d, want %d", limitRec.Code, http.StatusBadRequest)
		}
	})

	t.Run("normalizes response and serves cached second request", func(t *testing.T) {
		for attempt := 0; attempt < 2; attempt++ {
			req := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=Peregrino&limit=5", nil)
			req.Header.Set("Authorization", "Bearer dev:user-1")
			rec := httptest.NewRecorder()
			authRouter.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("attempt %d status = %d, want %d (%s)", attempt, rec.Code, http.StatusOK, rec.Body.String())
			}

			var payload searchBooksResponse
			if err := json.NewDecoder(rec.Body).Decode(&payload); err != nil {
				t.Fatalf("decode search response: %v", err)
			}
			if len(payload.Items) != 1 {
				t.Fatalf("len(items) = %d, want 1", len(payload.Items))
			}

			item := payload.Items[0]
			if item.ISBN == nil || *item.ISBN != "9788543301235" {
				t.Fatalf("expected ISBN_13, got %v", item.ISBN)
			}
			if item.CoverURL == nil || *item.CoverURL != "https://books.google.com/books/content?id=gb-1&zoom=1" {
				t.Fatalf("unexpected CoverURL = %v", item.CoverURL)
			}
			if item.Description == nil || *item.Description != "Clássico da literatura cristã." {
				t.Fatalf("unexpected Description = %v", item.Description)
			}
			if item.PublishYear == nil || *item.PublishYear != 2019 {
				t.Fatalf("unexpected PublishYear = %v", item.PublishYear)
			}
		}

		if upstreamCalls.Load() != 1 {
			t.Fatalf("upstream calls = %d, want 1 (expected cache hit)", upstreamCalls.Load())
		}
	})

	t.Run("returns 502 when upstream fails", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=upstream-fail", nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadGateway {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusBadGateway)
		}
	})
}

func TestGoogleBooksClientRedactsAPIKeyOnTransportError(t *testing.T) {
	const secretKey = "AIzaSySecretTestKey12345"
	client := NewGoogleBooksClientWithConfig("http://127.0.0.1:1", secretKey, &http.Client{})

	_, err := client.Search(t.Context(), "Peregrino", 5)
	if err == nil {
		t.Fatalf("expected transport error")
	}
	if strings.Contains(err.Error(), secretKey) {
		t.Fatalf("google books error leaked API key: %v", err)
	}
}
