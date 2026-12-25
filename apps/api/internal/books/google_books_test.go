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
		upstreamCalls.Add(1)

		q := r.URL.Query().Get("q")
		if q == "upstream-fail" {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		if r.URL.Query().Get("langRestrict") != "pt" {
			t.Errorf("expected langRestrict=pt on initial text search, got %q", r.URL.Query().Get("langRestrict"))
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

func TestGoogleBooksRateLimitCooldownAndMessage(t *testing.T) {
	var googleCalls atomic.Int32

	googleServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		googleCalls.Add(1)
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer googleServer.Close()

	client := NewGoogleBooksClientWithConfig(googleServer.URL, "test-key", googleServer.Client())
	handler := NewHandlerWithSearcher(NewMemoryRepository(), client)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/books/search", handler.Search)
	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodGet, "/v1/books/search?q=Dom+Casmurro", nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadGateway {
			t.Fatalf("attempt %d status = %d, want %d", i, rec.Code, http.StatusBadGateway)
		}
		if !strings.Contains(rec.Body.String(), "Limite de consultas atingido no Google Books") {
			t.Fatalf("attempt %d expected Portuguese rate-limit message, got %s", i, rec.Body.String())
		}
	}

	if googleCalls.Load() != 1 {
		t.Fatalf("googleCalls = %d, want 1 (cooldown should bypass repeated calls)", googleCalls.Load())
	}
}

func TestGoogleBooksSubtitleRetryUnrestrictedFallbackAndISBNFiltering(t *testing.T) {
	var queries []string
	var langs []string
	var mu sync.Mutex

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query().Get("q")
		lang := r.URL.Query().Get("langRestrict")
		mu.Lock()
		queries = append(queries, q)
		langs = append(langs, lang)
		mu.Unlock()

		w.Header().Set("Content-Type", "application/json")
		switch {
		case q == "Quarto de Despejo: Diário de uma Favelada" && lang == "pt":
			_, _ = w.Write([]byte(`{
				"items": [
					{
						"id": "empty-pt",
						"volumeInfo": {
							"title": "Quarto de despejo",
							"authors": ["Carolina Maria de Jesus"],
							"publishedDate": "2021",
							"language": "pt-BR",
							"industryIdentifiers": [{"type": "OTHER", "identifier": "OCLC:601421541"}]
						}
					},
					{
						"id": "swiss-noise",
						"volumeInfo": {
							"title": "Bericht des Bürgerrates",
							"publishedDate": "1955",
							"language": "de"
						}
					}
				]
			}`))
		case q == "Quarto de Despejo" && lang == "pt":
			_, _ = w.Write([]byte(`{
				"items": [
					{
						"id": "atica-br",
						"volumeInfo": {
							"title": "Quarto de despejo",
							"subtitle": "Diário de uma favelada",
							"authors": ["Carolina Maria de Jesus"],
							"publisher": "Ática",
							"publishedDate": "2014",
							"pageCount": 200,
							"language": "pt-BR",
							"industryIdentifiers": [{"type": "ISBN_13", "identifier": "9788508171279"}],
							"imageLinks": {"thumbnail": "http://books.google.com/books/content?id=atica&zoom=1"}
						}
					}
				]
			}`))
		case q == "Clean Code" && lang == "pt":
			_, _ = w.Write([]byte(`{"items": []}`))
		case q == "Clean Code" && lang == "":
			_, _ = w.Write([]byte(`{
				"items": [
					{
						"id": "cc-en",
						"volumeInfo": {
							"title": "Clean Code",
							"authors": ["Robert C. Martin"],
							"publisher": "Prentice Hall",
							"publishedDate": "2008",
							"pageCount": 464,
							"language": "en",
							"industryIdentifiers": [{"type": "ISBN_13", "identifier": "9780132350884"}],
							"imageLinks": {"thumbnail": "https://books.google.com/books/content?id=cc&zoom=1"}
						}
					}
				]
			}`))
		case q == "isbn:9788508171279" && lang == "":
			_, _ = w.Write([]byte(`{
				"items": [
					{
						"id": "atica-br",
						"volumeInfo": {
							"title": "Quarto de despejo",
							"authors": ["Carolina Maria de Jesus"],
							"industryIdentifiers": [{"type": "ISBN_13", "identifier": "9788508171279"}]
						}
					}
				]
			}`))
		default:
			_, _ = w.Write([]byte(`{"items": []}`))
		}
	}))
	defer upstream.Close()

	client := NewGoogleBooksClientWithConfig(upstream.URL, "test-key", upstream.Client())

	t.Run("retries main title without subtitle when initial match is incomplete and drops noise", func(t *testing.T) {
		items, err := client.Search(t.Context(), "Quarto de Despejo: Diário de uma Favelada", 5)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if len(items) != 2 {
			t.Fatalf("len(items) = %d, want 2 (noise should be dropped), got %+v", len(items), items)
		}
		if items[0].ID != "atica-br" {
			t.Fatalf("first item = %s, want atica-br", items[0].ID)
		}
		if items[0].ISBN == nil || *items[0].ISBN != "9788508171279" {
			t.Fatalf("unexpected first ISBN: %v", items[0].ISBN)
		}
		if items[1].ISBN != nil {
			t.Fatalf("expected OCLC library identifier to be discarded as nil ISBN, got %v", *items[1].ISBN)
		}
	})

	t.Run("falls back to unrestricted query when Portuguese search returns zero results", func(t *testing.T) {
		items, err := client.Search(t.Context(), "Clean Code", 5)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if len(items) != 1 || items[0].ID != "cc-en" {
			t.Fatalf("unexpected items: %+v", items)
		}
	})

	t.Run("skips langRestrict for direct ISBN lookups", func(t *testing.T) {
		items, err := client.Search(t.Context(), "isbn:9788508171279", 5)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if len(items) != 1 || items[0].ID != "atica-br" {
			t.Fatalf("unexpected items: %+v", items)
		}
	})

	mu.Lock()
	defer mu.Unlock()
	if len(queries) != 5 {
		t.Fatalf("queries = %v, langs = %v (want 5 calls)", queries, langs)
	}
}

func TestRankAndDedupeBooks(t *testing.T) {
	str := func(s string) *string { return &s }
	num := func(n int) *int { return &n }

	t.Run("prefers exact title match over partial series match", func(t *testing.T) {
		items := []GoogleBookSuggestion{
			{
				ID:          "assistente",
				Title:       "Assistente do Vilão (Sucesso no TikTok)",
				Author:      "Hannah Nicole Maehrer",
				Language:    str("pt"),
				ISBN:        str("9786585348249"),
				PublishYear: num(2023),
			},
			{
				ID:          "aprendiz",
				Title:       "Aprendiz do Vilão",
				Author:      "Hannah Nicole Maehrer",
				Publisher:   str("Alt"),
				Language:    str("pt-BR"),
				TotalPages:  num(471),
				ISBN:        str("9786585348935"),
				CoverURL:    str("https://example.com/aprendiz.jpg"),
				PublishYear: num(2024),
			},
			{
				ID:          "kit",
				Title:       "Kit Vilão",
				Author:      "V. E. Schwab",
				Publisher:   str("Galera"),
				Language:    str("pt"),
				TotalPages:  num(971),
				CoverURL:    str("https://example.com/kit.jpg"),
				PublishYear: num(2023),
			},
		}

		ranked := rankAndDedupeBooks(items, "Aprendiz do Vilão", "", 8, false)
		if len(ranked) < 2 || ranked[0].ID != "aprendiz" {
			t.Fatalf("want aprendiz first, got %+v", ranked)
		}
	})

	t.Run("prefers complete modern edition over empty or 1899 scanned edition", func(t *testing.T) {
		items := []GoogleBookSuggestion{
			{
				ID:          "scan-1899",
				Title:       "Memorias de Marta",
				Author:      "Júlia Lopes de Almeida",
				Language:    str("pt-BR"),
				TotalPages:  num(166),
				CoverURL:    str("https://example.com/1899.jpg"),
				PublishYear: num(1899),
			},
			{
				ID:          "empty-2020",
				Title:       "Memórias de Martha",
				Author:      "Júlia Lopes de Almeida",
				Language:    str("pt-BR"),
				ISBN:        str("9786555650006"),
				PublishYear: num(2020),
			},
			{
				ID:          "modern-2024",
				Title:       "Memórias de Martha",
				Author:      "Júlia Lopes de Almeida",
				Publisher:   str("Lebooks Editora"),
				Language:    str("pt-BR"),
				TotalPages:  num(135),
				ISBN:        str("9786558946397"),
				CoverURL:    str("https://example.com/2024.jpg"),
				PublishYear: num(2024),
			},
		}

		ranked := rankAndDedupeBooks(items, "Memórias de Martha", "", 8, false)
		if len(ranked) != 3 || ranked[0].ID != "modern-2024" {
			t.Fatalf("want modern-2024 first, got %+v", ranked)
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
