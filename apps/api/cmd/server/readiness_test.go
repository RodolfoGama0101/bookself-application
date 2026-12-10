package main

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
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
