package main

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
)

func TestHealthAndAuthRouting(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router := newRouter(logger, config.Config{
		Port:               "8080",
		AppEnv:             "development",
		GCPProjectID:       "bookself-local",
		CORSAllowedOrigins: []string{"http://localhost:3000"},
	})

	tests := []struct {
		name           string
		method         string
		target         string
		authHeader     string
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
		{
			name:       "rejects unauthenticated GET /v1/me",
			method:     http.MethodGet,
			target:     "/v1/me",
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "allows authenticated GET /v1/me with dev token",
			method:     http.MethodGet,
			target:     "/v1/me",
			authHeader: "Bearer dev:user-123",
			wantStatus: http.StatusOK,
		},
		{
			name:       "allows authenticated GET /v1/dashboard/summary with dev token",
			method:     http.MethodGet,
			target:     "/v1/dashboard/summary",
			authHeader: "Bearer dev:user-123",
			wantStatus: http.StatusOK,
		},
		{
			name:       "allows authenticated GET /v1/collections with dev token",
			method:     http.MethodGet,
			target:     "/v1/collections",
			authHeader: "Bearer dev:user-123",
			wantStatus: http.StatusOK,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.target, nil)
			if tc.authHeader != "" {
				req.Header.Set("Authorization", tc.authHeader)
			}
			rec := httptest.NewRecorder()

			router.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, tc.wantStatus, rec.Body.String())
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
