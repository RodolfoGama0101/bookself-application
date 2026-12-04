package main

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
)

func TestHealthAndAuthRouting(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router := newRouter(logger, config.Config{
		Port:               "8080",
		AppEnv:             "development",
		GCPProjectID:       "bookself-local",
		AuthMode:           "dev",
		StorageBackend:     "memory",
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
		{
			name:       "allows authenticated GET /v1/media with dev token",
			method:     http.MethodGet,
			target:     "/v1/media",
			authHeader: "Bearer dev:user-123",
			wantStatus: http.StatusOK,
		},
		{
			name:       "routes GET /v1/books/search before {bookId} and validates q",
			method:     http.MethodGet,
			target:     "/v1/books/search",
			authHeader: "Bearer dev:user-123",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "routes GET /v1/media/discover before {itemId} and validates params",
			method:     http.MethodGet,
			target:     "/v1/media/discover",
			authHeader: "Bearer dev:user-123",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "routes GET /v1/media/search before {itemId} and validates params",
			method:     http.MethodGet,
			target:     "/v1/media/search",
			authHeader: "Bearer dev:user-123",
			wantStatus: http.StatusBadRequest,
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

func TestFileStoragePersistence(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	dataPath := filepath.Join(t.TempDir(), "bookself-data.json")
	cfg := config.Config{
		Port:               "8080",
		AppEnv:             "development",
		GCPProjectID:       "bookself-local",
		AuthMode:           "dev",
		StorageBackend:     "file",
		DataFile:           dataPath,
		CORSAllowedOrigins: []string{"http://localhost:3000"},
	}

	router1 := newRouter(logger, cfg)
	createReq := httptest.NewRequest(
		http.MethodPost,
		"/v1/bible/plans",
		bytes.NewBufferString(`{"name":"Plano Persistido","planType":"sequential"}`),
	)
	createReq.Header.Set("Authorization", "Bearer dev:user-1")
	createRec := httptest.NewRecorder()
	router1.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, want %d", createRec.Code, http.StatusCreated)
	}

	// Simulate restart with a fresh router pointing to the same file
	router2 := newRouter(logger, cfg)
	listReq := httptest.NewRequest(http.MethodGet, "/v1/bible/plans", nil)
	listReq.Header.Set("Authorization", "Bearer dev:user-1")
	listRec := httptest.NewRecorder()
	router2.ServeHTTP(listRec, listReq)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list status = %d, want %d", listRec.Code, http.StatusOK)
	}

	var payload struct {
		Items []struct {
			Name string `json:"name"`
		} `json:"items"`
	}
	if err := json.NewDecoder(listRec.Body).Decode(&payload); err != nil {
		t.Fatalf("decode plans: %v", err)
	}
	if len(payload.Items) != 1 || payload.Items[0].Name != "Plano Persistido" {
		t.Fatalf("expected persisted plan after restart, got %+v", payload.Items)
	}
}
