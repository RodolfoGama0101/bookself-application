package books

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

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

func TestGoogleBooksFallsBackToOpenLibraryOnRateLimitAndEmptyResults(t *testing.T) {
	var googleCalls atomic.Int32
	var openLibCalls atomic.Int32

	googleServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		googleCalls.Add(1)
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer googleServer.Close()

	openLibServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		openLibCalls.Add(1)
		q := r.URL.Query().Get("q")
		if q == "both-fail" {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if q == "isbn:9788577807000" {
			_, _ = w.Write([]byte(`{
				"docs": [{
					"key": "/works/OL34945508W",
					"title": "O Programador Pragmático",
					"author_name": ["Andrew Hunt", "David Thomas"],
					"publisher": ["Bookman"],
					"first_publish_year": 2010,
					"number_of_pages_median": 352,
					"isbn": ["020161622X", "9788577807000"],
					"cover_i": 13770015,
					"subject": ["Software engineering"],
					"language": ["por"],
					"first_sentence": "Um clássico da engenharia de software."
				}]
			}`))
			return
		}
		_, _ = w.Write([]byte(`{
			"docs": [{
				"key": "/works/OL123W",
				"title": "O Programador Pragmático",
				"author_name": ["Andrew Hunt"],
				"cover_i": 13770015
			}]
		}`))
	}))
	defer openLibServer.Close()

	client := NewGoogleBooksClientWithProviders(googleServer.URL, openLibServer.URL, "", googleServer.Client())
	handler := NewHandlerWithSearcher(NewMemoryRepository(), client)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/books/search", handler.Search)
	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	t.Run("falls back to Open Library when Google Books returns 429", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=O+Programador+Pragmatico&limit=5", nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d (%s)", rec.Code, http.StatusOK, rec.Body.String())
		}
		var payload searchBooksResponse
		if err := json.NewDecoder(rec.Body).Decode(&payload); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if len(payload.Items) != 1 || payload.Items[0].Title != "O Programador Pragmático" {
			t.Fatalf("unexpected items: %+v", payload.Items)
		}
		if payload.Items[0].CoverURL == nil || !strings.Contains(*payload.Items[0].CoverURL, "covers.openlibrary.org/b/id/13770015-L.jpg") {
			t.Fatalf("unexpected coverUrl: %v", payload.Items[0].CoverURL)
		}
	})

	t.Run("skips rate-limited Google Books during cooldown and preserves ISBN match from Open Library", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=9788577807000", nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d (%s)", rec.Code, http.StatusOK, rec.Body.String())
		}
		if googleCalls.Load() != 1 {
			t.Fatalf("googleCalls = %d, want 1 (cooldown should bypass Google Books)", googleCalls.Load())
		}
		var payload searchBooksResponse
		if err := json.NewDecoder(rec.Body).Decode(&payload); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if len(payload.Items) != 1 || payload.Items[0].ISBN == nil || *payload.Items[0].ISBN != "9788577807000" {
			t.Fatalf("expected matching ISBN 9788577807000, got %+v", payload.Items)
		}
	})

	t.Run("returns 502 when both Google Books and Open Library fail", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=both-fail", nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadGateway {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusBadGateway)
		}
		if openLibCalls.Load() != 3 {
			t.Fatalf("openLibCalls = %d, want 3", openLibCalls.Load())
		}
	})
}

func TestGoogleBooksCoalescingAndCacheControlHeader(t *testing.T) {
	var upstreamCalls atomic.Int32
	started := make(chan struct{})
	release := make(chan struct{})

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if upstreamCalls.Add(1) == 1 {
			close(started)
		}
		select {
		case <-release:
		case <-r.Context().Done():
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"items":[{"id":"gb-1","volumeInfo":{"title":"Narnia","authors":["C. S. Lewis"]}}]}`))
	}))
	defer upstream.Close()

	client := NewGoogleBooksClientWithConfig(upstream.URL, "", upstream.Client())
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	wg.Add(2)
	go func() {
		defer wg.Done()
		items, err := client.Search(t.Context(), "  Narnia   Chronicles ", 8)
		if err == nil && len(items) != 1 {
			err = http.ErrBodyReadAfterClose
		}
		errs <- err
	}()

	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("first request never hit upstream")
	}

	go func() {
		defer wg.Done()
		items, err := client.Search(t.Context(), "narnia chronicles", 8)
		if err == nil && len(items) != 1 {
			err = http.ErrBodyReadAfterClose
		}
		errs <- err
	}()

	deadline := time.Now().Add(2 * time.Second)
	for {
		client.mu.Lock()
		flight := client.inFlight["narnia chronicles|8"]
		joined := flight != nil && flight.waiters == 2
		client.mu.Unlock()
		if joined {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("second caller did not coalesce into in-flight search")
		}
		time.Sleep(time.Millisecond)
	}
	close(release)
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatalf("coalesced search failed: %v", err)
		}
	}
	if upstreamCalls.Load() != 1 {
		t.Fatalf("upstreamCalls = %d, want 1", upstreamCalls.Load())
	}

	handler := NewHandlerWithSearcher(NewMemoryRepository(), client)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/books/search", handler.Search)
	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	req := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=narnia+chronicles&limit=8", nil)
	req.Header.Set("Authorization", "Bearer dev:user-1")
	rec := httptest.NewRecorder()
	authRouter.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "private, max-age=300" {
		t.Fatalf("Cache-Control = %q, want private, max-age=300", cc)
	}
}
