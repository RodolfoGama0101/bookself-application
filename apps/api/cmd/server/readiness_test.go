package main

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestReadinessCachesDependencyResults(t *testing.T) {
	for _, tc := range []struct {
		name string
		err  error
		want int
	}{
		{name: "available", want: http.StatusOK},
		{name: "unavailable", err: errors.New("dependency failed"), want: http.StatusServiceUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
			calls := 0
			readiness := handleReadiness(logger, func(ctx context.Context) error {
				calls++
				if _, ok := ctx.Deadline(); !ok {
					t.Error("dependency probe requires a deadline")
				}
				return tc.err
			})
			for range 2 {
				rec := httptest.NewRecorder()
				readiness(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
				if rec.Code != tc.want {
					t.Fatalf("status = %d, want %d", rec.Code, tc.want)
				}
			}
			if calls != 1 {
				t.Fatalf("probe calls = %d, want 1", calls)
			}
			rec := httptest.NewRecorder()
			handleHealth(logger)(rec, httptest.NewRequest(http.MethodGet, "/health", nil))
			if rec.Code != http.StatusOK {
				t.Fatalf("liveness status = %d, want 200", rec.Code)
			}
		})
	}
}

func TestReadinessSeparatePositiveAndNegativeTTLs(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	current := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	now := func() time.Time { return current }

	var calls int
	probeErr := errors.New("transient failure")
	readiness := handleReadinessWithClock(logger, func(context.Context) error {
		calls++
		return probeErr
	}, now, time.Minute, 5*time.Second)

	// Initial failure cached for 5s.
	rec := httptest.NewRecorder()
	readiness(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
	if rec.Code != http.StatusServiceUnavailable || calls != 1 {
		t.Fatalf("initial failure: status=%d calls=%d", rec.Code, calls)
	}

	// Within 5s: still cached.
	current = current.Add(4 * time.Second)
	rec = httptest.NewRecorder()
	readiness(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
	if rec.Code != http.StatusServiceUnavailable || calls != 1 {
		t.Fatalf("cached failure: status=%d calls=%d", rec.Code, calls)
	}

	// After 5s: retries and recovers.
	probeErr = nil
	current = current.Add(2 * time.Second)
	rec = httptest.NewRecorder()
	readiness(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
	if rec.Code != http.StatusOK || calls != 2 {
		t.Fatalf("recovery: status=%d calls=%d", rec.Code, calls)
	}

	// Positive cache lasts 60s.
	current = current.Add(30 * time.Second)
	rec = httptest.NewRecorder()
	readiness(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
	if rec.Code != http.StatusOK || calls != 2 {
		t.Fatalf("cached success: status=%d calls=%d", rec.Code, calls)
	}

	current = current.Add(31 * time.Second)
	rec = httptest.NewRecorder()
	readiness(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
	if rec.Code != http.StatusOK || calls != 3 {
		t.Fatalf("expired success: status=%d calls=%d", rec.Code, calls)
	}
}

func TestReadinessCoalescesConcurrentProbes(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	var calls atomic.Int32
	started := make(chan struct{})
	release := make(chan struct{})

	readiness := handleReadiness(logger, func(context.Context) error {
		if calls.Add(1) == 1 {
			close(started)
		}
		<-release
		return nil
	})

	const callers = 8
	var wg sync.WaitGroup
	wg.Add(callers)
	statuses := make([]int, callers)
	for i := range callers {
		go func(idx int) {
			defer wg.Done()
			rec := httptest.NewRecorder()
			readiness(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
			statuses[idx] = rec.Code
		}(i)
	}

	<-started
	time.Sleep(15 * time.Millisecond)
	close(release)
	wg.Wait()

	if got := calls.Load(); got != 1 {
		t.Fatalf("concurrent probe calls = %d, want 1", got)
	}
	for i, code := range statuses {
		if code != http.StatusOK {
			t.Fatalf("caller %d status = %d, want 200", i, code)
		}
	}
}
