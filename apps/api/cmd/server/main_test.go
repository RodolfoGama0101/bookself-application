package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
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
		{
			name:       "allows unauthenticated GET /v1/shared/collections/{shareId} returning 404 when absent",
			method:     http.MethodGet,
			target:     "/v1/shared/collections/nonexistent-token",
			wantStatus: http.StatusNotFound,
		},
		{
			name:       "rejects unauthenticated POST /v1/collections/{collectionId}/share",
			method:     http.MethodPost,
			target:     "/v1/collections/col-1/share",
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "rejects unauthenticated DELETE /v1/collections/{collectionId}/share",
			method:     http.MethodDelete,
			target:     "/v1/collections/col-1/share",
			wantStatus: http.StatusUnauthorized,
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

func TestBuildAppRejectsInvalidProductionConfig(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))

	invalidConfigs := []struct {
		name string
		cfg  config.Config
	}{
		{
			name: "dev auth in production",
			cfg: config.Config{
				Port:               "8080",
				AppEnv:             "production",
				GCPProjectID:       "bookself-prod",
				AuthMode:           "dev",
				StorageBackend:     "firestore",
				CORSAllowedOrigins: []string{"https://bookself.app"},
			},
		},
		{
			name: "memory storage in production",
			cfg: config.Config{
				Port:               "8080",
				AppEnv:             "production",
				GCPProjectID:       "bookself-prod",
				AuthMode:           "firebase",
				StorageBackend:     "memory",
				CORSAllowedOrigins: []string{"https://bookself.app"},
			},
		},
		{
			name: "emulator host in production",
			cfg: config.Config{
				Port:                     "8080",
				AppEnv:                   "production",
				GCPProjectID:             "bookself-prod",
				AuthMode:                 "firebase",
				StorageBackend:           "firestore",
				FirebaseAuthEmulatorHost: "localhost:9099",
				CORSAllowedOrigins:       []string{"https://bookself.app"},
			},
		},
		{
			name: "wildcard cors in production",
			cfg: config.Config{
				Port:               "8080",
				AppEnv:             "production",
				GCPProjectID:       "bookself-prod",
				AuthMode:           "firebase",
				StorageBackend:     "firestore",
				CORSAllowedOrigins: []string{"*"},
			},
		},
	}

	for _, tc := range invalidConfigs {
		t.Run(tc.name, func(t *testing.T) {
			if _, cleanup, err := buildApp(context.Background(), logger, tc.cfg); err == nil {
				cleanup()
				t.Fatalf("expected buildApp to reject invalid production config")
			}
		})
	}
}

func TestRouterEnforcesBodyAndRateLimits(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router, cleanup, err := buildApp(context.Background(), logger, config.Config{
		Port:                     "8080",
		AppEnv:                   "test",
		GCPProjectID:             "bookself-local",
		AuthMode:                 "dev",
		StorageBackend:           "memory",
		CORSAllowedOrigins:       []string{"http://localhost:3000"},
		MaxBodyBytes:             65536,
		SmallBodyBytes:           16384,
		RateLimitReadPerMinute:   180,
		RateLimitWritePerMinute:  2,
		RateLimitSearchPerMinute: 1,
	})
	if err != nil {
		t.Fatalf("buildApp failed: %v", err)
	}
	defer cleanup()

	// Oversized book body (> 64 KiB) -> 413 payload_too_large
	largeBook := `{"title":"Livro","author":"Autor","totalPages":100,"notes":"` + strings.Repeat("x", 70000) + `"}`
	reqLargeBook := httptest.NewRequest(http.MethodPost, "/v1/books", bytes.NewBufferString(largeBook))
	reqLargeBook.Header.Set("Authorization", "Bearer dev:body-tester")
	recLargeBook := httptest.NewRecorder()
	router.ServeHTTP(recLargeBook, reqLargeBook)
	if recLargeBook.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized book status = %d, want 413 (%s)", recLargeBook.Code, recLargeBook.Body.String())
	}

	// Oversized collection body (> 16 KiB) -> 413 payload_too_large
	largeCollection := `{"name":"Estante","description":"` + strings.Repeat("y", 17000) + `"}`
	reqLargeCol := httptest.NewRequest(http.MethodPost, "/v1/collections", bytes.NewBufferString(largeCollection))
	reqLargeCol.Header.Set("Authorization", "Bearer dev:body-tester")
	recLargeCol := httptest.NewRecorder()
	router.ServeHTTP(recLargeCol, reqLargeCol)
	if recLargeCol.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized collection status = %d, want 413 (%s)", recLargeCol.Code, recLargeCol.Body.String())
	}

	// Write rate limit per identity (RateLimitWritePerMinute=2 -> Burst=2)
	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodPost, "/v1/collections", bytes.NewBufferString(`{"name":"S"}`))
		req.Header.Set("Authorization", "Bearer dev:rate-u1")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("write req %d status = %d, want 201", i+1, rec.Code)
		}
	}

	throttledReq := httptest.NewRequest(http.MethodPost, "/v1/collections", bytes.NewBufferString(`{"name":"S"}`))
	throttledReq.Header.Set("Authorization", "Bearer dev:rate-u1")
	throttledRec := httptest.NewRecorder()
	router.ServeHTTP(throttledRec, throttledReq)
	if throttledRec.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 on 3rd write, got %d (%s)", throttledRec.Code, throttledRec.Body.String())
	}
	if retryAfter, err := strconv.Atoi(throttledRec.Header().Get("Retry-After")); err != nil || retryAfter < 1 {
		t.Fatalf("expected positive Retry-After header, got %q", throttledRec.Header().Get("Retry-After"))
	}

	// Second user is not throttled by rate-u1's exhaustion
	otherUserReq := httptest.NewRequest(http.MethodPost, "/v1/collections", bytes.NewBufferString(`{"name":"S"}`))
	otherUserReq.Header.Set("Authorization", "Bearer dev:rate-u2")
	otherUserRec := httptest.NewRecorder()
	router.ServeHTTP(otherUserRec, otherUserReq)
	if otherUserRec.Code != http.StatusCreated {
		t.Fatalf("rate-u2 status = %d, want 201", otherUserRec.Code)
	}

	// Health endpoint remains exempt from rate limiting
	for i := 0; i < 5; i++ {
		hReq := httptest.NewRequest(http.MethodGet, "/health", nil)
		hRec := httptest.NewRecorder()
		router.ServeHTTP(hRec, hReq)
		if hRec.Code != http.StatusOK {
			t.Fatalf("/health status = %d, want 200", hRec.Code)
		}
	}
}
