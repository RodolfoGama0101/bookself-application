package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestMediaCatalogSearchOutcomes(t *testing.T) {
	tests := []struct {
		name     string
		cinemeta string
		imdb     string
		status   int
		count    int
	}{
		{name: "empty", cinemeta: "empty", imdb: "empty", status: http.StatusOK},
		{name: "partial results", cinemeta: "match", imdb: "429", status: http.StatusOK, count: 1},
		{name: "rate limit with no results from fallback", cinemeta: "empty", imdb: "429", status: http.StatusBadGateway},
		{name: "provider times out", cinemeta: "timeout", imdb: "empty", status: http.StatusBadGateway},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch {
				case r.URL.Path == "/catalog/movie/top/search=synthetic.json":
					switch test.cinemeta {
					case "match":
						_, _ = w.Write([]byte(`{"metas":[{"id":"tt0000001","name":"Synthetic movie"}]}`))
					case "empty":
						_, _ = w.Write([]byte(`{"metas":[]}`))
					case "timeout":
						<-r.Context().Done()
					}
				case r.URL.Path == "/meta/movie/tt0000001.json":
					_, _ = w.Write([]byte(`{"meta":{"id":"tt0000001","name":"Synthetic movie"}}`))
				case r.URL.Path == "/suggestion/x/synthetic.json":
					switch test.imdb {
					case "empty":
						_, _ = w.Write([]byte(`{"d":[]}`))
					case "429":
						w.WriteHeader(http.StatusTooManyRequests)
					}
				case r.URL.Path == "/search": // iTunes returns zero matches in both countries.
					_, _ = w.Write([]byte(`{"results":[]}`))
				default:
					t.Errorf("unexpected request %s", r.URL.Path)
					w.WriteHeader(http.StatusNotFound)
				}
			}))
			defer server.Close()
			client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
				CinemetaBaseURL: server.URL,
				IMDbBaseURL:     server.URL,
				ITunesBaseURL:   server.URL,
			}, server.Client())
			handler := NewHandlerWithSearcher(NewMemoryRepository(), client)
			req := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=movie&q=synthetic", nil)
			req = req.WithContext(httpapi.WithUserID(req.Context(), "synthetic-user"))
			response := httptest.NewRecorder()
			handler.Search(response, req)
			if response.Code != test.status {
				t.Fatalf("status = %d, want %d (%s)", response.Code, test.status, response.Body.String())
			}
			if test.status == http.StatusOK {
				var body searchMediaResponse
				if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
					t.Fatal(err)
				}
				if body.Items == nil || len(body.Items) != test.count {
					t.Fatalf("items = %#v, want a list with %d items", body.Items, test.count)
				}
			} else {
				var body httpapi.ErrorResponse
				if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
					t.Fatal(err)
				}
				if body.Code != "upstream_error" {
					t.Fatalf("code = %s, want upstream_error", body.Code)
				}
			}
		})
	}
}

func TestMediaCatalogCoalescesNormalizedQueriesAndCancelsWaitersIndependently(t *testing.T) {
	var requests atomic.Int32
	started := make(chan struct{})
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if requests.Add(1) == 1 {
			close(started)
		}
		select {
		case <-release:
			_, _ = w.Write([]byte(`[{"show":{"id":1,"name":"Synthetic show"}}]`))
		case <-r.Context().Done():
		}
	}))
	defer server.Close()
	ctx, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	firstCtx, cancelFirst := context.WithCancel(ctx)
	defer cancelFirst()
	client := NewExternalMediaClientWithConfig("", server.URL, server.Client())
	first := make(chan error, 1)
	go func() {
		_, err := client.Search(firstCtx, MediaTypeSeries, "  Synthetic   show  ", 8)
		first <- err
	}()
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("provider request never started")
	}
	type result struct {
		items []MediaSearchSuggestion
		err   error
	}
	second := make(chan result, 1)
	go func() {
		items, err := client.Search(ctx, MediaTypeSeries, "synthetic SHOW", 8)
		second <- result{items: items, err: err}
	}()
	ticker := time.NewTicker(time.Millisecond)
	defer ticker.Stop()
waitForSecondCaller:
	for {
		select {
		case <-ticker.C:
			client.mu.Lock()
			for _, flight := range client.inFlight {
				if flight.waiters == 2 {
					client.mu.Unlock()
					break waitForSecondCaller
				}
			}
			client.mu.Unlock()
		case <-ctx.Done():
			t.Fatal("the second caller did not join the shared request")
		}
	}
	cancelFirst()
	if err := <-first; !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled caller got %v", err)
	}
	close(release)
	got := <-second
	if got.err != nil || len(got.items) != 1 || got.items[0].Source != "tvmaze" {
		t.Fatalf("joined caller got %#v", got)
	}
	items, err := client.Search(ctx, MediaTypeSeries, "synthetic show", 8)
	if err != nil || len(items) != 1 || requests.Load() != 1 {
		t.Fatalf("cached lookup returned %#v, %v after %d provider calls", items, err, requests.Load())
	}
}

func TestMediaCatalogCancelsProviderWhenLastWaiterLeaves(t *testing.T) {
	started, canceled := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		close(started)
		<-r.Context().Done()
		close(canceled)
	}))
	defer server.Close()
	deadline, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	ctx, cancel := context.WithCancel(deadline)
	defer cancel()
	client := NewExternalMediaClientWithConfig("", server.URL, server.Client())
	done := make(chan error, 1)
	go func() {
		_, err := client.Search(ctx, MediaTypeSeries, "synthetic", 8)
		done <- err
	}()
	select {
	case <-started:
	case <-deadline.Done():
		t.Fatal("provider request never started")
	}
	cancel()
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled caller got %v", err)
	}
	select {
	case <-canceled:
	case <-time.After(500 * time.Millisecond):
		t.Fatal("provider did not see cancellation before its own timeout")
	}
}

func TestDiscoverSupersetCacheAndStaleWhileRevalidate(t *testing.T) {
	var requests atomic.Int32
	refreshed := make(chan struct{}, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := requests.Add(1)
		w.Header().Set("Content-Type", "application/json")
		if n == 1 {
			_, _ = w.Write([]byte(`[
				{"id": 1, "name": "Show A", "weight": 99},
				{"id": 2, "name": "Show B", "weight": 90},
				{"id": 3, "name": "Show C", "weight": 80},
				{"id": 4, "name": "Show D", "weight": 70}
			]`))
			return
		}
		_, _ = w.Write([]byte(`[
			{"id": 10, "name": "Fresh Show", "weight": 100}
		]`))
		select {
		case refreshed <- struct{}{}:
		default:
		}
	}))
	defer server.Close()

	client := NewExternalMediaClientWithConfig("", server.URL, server.Client())

	first, err := client.Discover(t.Context(), MediaTypeSeries, 4)
	if err != nil || len(first) != 4 {
		t.Fatalf("first discover = %d items, err=%v", len(first), err)
	}
	second, err := client.Discover(t.Context(), MediaTypeSeries, 2)
	if err != nil || len(second) != 2 || second[0].ID != "tvmaze-show-1" {
		t.Fatalf("second discover = %+v, err=%v", second, err)
	}
	if requests.Load() != 1 {
		t.Fatalf("expected 1 upstream call across limit=4 and limit=2, got %d", requests.Load())
	}

	// Expire fresh TTL while keeping entry within stale grace window.
	client.mu.Lock()
	entry := client.cache["discover|series"]
	entry.expiresAt = time.Now().Add(-time.Second)
	entry.staleUntil = time.Now().Add(time.Minute)
	client.cache["discover|series"] = entry
	client.mu.Unlock()

	stale, err := client.Discover(t.Context(), MediaTypeSeries, 2)
	if err != nil || len(stale) != 2 || stale[0].ID != "tvmaze-show-1" {
		t.Fatalf("expected stale response immediately, got %+v, err=%v", stale, err)
	}

	select {
	case <-refreshed:
	case <-time.After(2 * time.Second):
		t.Fatal("background SWR refresh did not run")
	}

	deadline := time.Now().Add(2 * time.Second)
	for {
		after, err := client.Discover(t.Context(), MediaTypeSeries, 2)
		if err == nil && len(after) == 1 && after[0].ID == "tvmaze-show-10" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("cache was not updated by SWR refresh, got %+v (err=%v)", after, err)
		}
		time.Sleep(10 * time.Millisecond)
	}
}
