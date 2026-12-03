package main

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHealthEndpoint(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router := newRouter(logger)

	tests := []struct {
		name           string
		method         string
		target         string
		wantStatus     int
		wantBodyStatus string
	}{
		{
			name:           "returns ok on GET /health",
			method:         http.MethodGet,
			target:         "/health",
			wantStatus:     http.StatusOK,
			wantBodyStatus: "ok",
		},
		{
			name:       "rejects POST /health",
			method:     http.MethodPost,
			target:     "/health",
			wantStatus: http.StatusMethodNotAllowed,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.target, nil)
			rec := httptest.NewRecorder()

			router.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d", rec.Code, tc.wantStatus)
			}

			if tc.wantBodyStatus != "" {
				var body healthResponse
				if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
					t.Fatalf("failed to decode JSON response: %v", err)
				}
				if body.Status != tc.wantBodyStatus {
					t.Fatalf("body.Status = %q, want %q", body.Status, tc.wantBodyStatus)
				}
				if body.Service != "bookself-api" {
					t.Fatalf("body.Service = %q, want %q", body.Service, "bookself-api")
				}
			}
		})
	}
}
