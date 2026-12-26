package httpapi

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSecurityHeadersAndCORS(t *testing.T) {
	inner := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	handler := CORS([]string{"https://bookself.app"})(SecurityHeaders()(inner))

	req := httptest.NewRequest(http.MethodGet, "/v1/me", nil)
	req.Header.Set("Origin", "https://bookself.app")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}
	if rec.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatalf("missing X-Frame-Options: DENY")
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store on /v1/me, got %q", rec.Header().Get("Cache-Control"))
	}
	if !strings.Contains(rec.Header().Get("Access-Control-Expose-Headers"), "X-Request-ID") {
		t.Fatalf("expected X-Request-ID in Access-Control-Expose-Headers, got %q", rec.Header().Get("Access-Control-Expose-Headers"))
	}
	if !strings.Contains(rec.Header().Get("Vary"), "Origin") {
		t.Fatalf("expected Vary: Origin for non-wildcard CORS")
	}

	// Disallowed origin should still include Vary: Origin.
	req2 := httptest.NewRequest(http.MethodGet, "/v1/shared/collections/abc", nil)
	req2.Header.Set("Origin", "https://evil.example")
	rec2 := httptest.NewRecorder()
	handler.ServeHTTP(rec2, req2)
	if !strings.Contains(rec2.Header().Get("Vary"), "Origin") {
		t.Fatalf("expected Vary: Origin even when origin does not match")
	}
	if rec2.Header().Get("Cache-Control") == "no-store" {
		t.Fatalf("did not expect forced no-store on public /v1/shared/ route")
	}
}

func TestValidateResourceIDAndHTTPSURL(t *testing.T) {
	for _, badID := range []string{"", ".", "..", "__reserved__", "a/b"} {
		if ValidateResourceID(badID, 128) {
			t.Fatalf("expected ValidateResourceID(%q) to be false", badID)
		}
	}
	if !ValidateResourceID("valid_id-123", 128) {
		t.Fatalf("expected valid_id-123 to pass")
	}

	for _, badURL := range []string{
		"http://books.google.com/cover.jpg",
		"https://user:pass@books.google.com/cover.jpg",
		"https://localhost/cover.jpg",
		"https://127.0.0.1/cover.jpg",
		"https://10.0.0.1/cover.jpg",
		"https://192.168.1.10/cover.jpg",
	} {
		if ValidateHTTPURL(badURL, 512) {
			t.Fatalf("expected ValidateHTTPURL(%q) to be false", badURL)
		}
	}
	if !ValidateHTTPURL("https://books.google.com/books/content?id=1", 512) {
		t.Fatalf("expected public https URL to pass")
	}
}

func TestStatusRecorderUnwrapAndWritten(t *testing.T) {
	inner := httptest.NewRecorder()
	rec := &statusRecorder{ResponseWriter: inner, status: http.StatusOK}
	if rec.Unwrap() != inner {
		t.Fatalf("Unwrap() did not return underlying ResponseWriter")
	}
	if rec.Written() {
		t.Fatalf("expected Written() to be false initially")
	}
	if _, err := rec.Write([]byte("hello")); err != nil {
		t.Fatalf("Write() failed: %v", err)
	}
	if !rec.Written() || rec.status != http.StatusOK {
		t.Fatalf("expected Written()=true and status=200, got written=%v status=%d", rec.Written(), rec.status)
	}
	rec.WriteHeader(http.StatusInternalServerError)
	if rec.status != http.StatusOK {
		t.Fatalf("expected status to stay 200 after write, got %d", rec.status)
	}
}

func TestLoggingUsesRequestPatternAndRequestID(t *testing.T) {
	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, nil))

	mux := http.NewServeMux()
	var seenRequestID string
	mux.HandleFunc("GET /v1/items/{id}", func(w http.ResponseWriter, r *http.Request) {
		seenRequestID = RequestIDFromContext(r.Context())
		w.WriteHeader(http.StatusCreated)
	})

	handler := Logging(logger, mux)(mux)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/items/abc", nil))

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201", rec.Code)
	}
	if seenRequestID == "" || rec.Header().Get("X-Request-ID") != seenRequestID {
		t.Fatalf("request id mismatch: ctx=%q header=%q", seenRequestID, rec.Header().Get("X-Request-ID"))
	}

	var entry map[string]any
	if err := json.Unmarshal(buf.Bytes(), &entry); err != nil {
		t.Fatalf("failed to decode log entry: %v (%s)", err, buf.String())
	}
	if entry["route"] != "GET /v1/items/{id}" {
		t.Fatalf("route = %v, want GET /v1/items/{id}", entry["route"])
	}
	if entry["request_id"] != seenRequestID {
		t.Fatalf("logged request_id = %v, want %q", entry["request_id"], seenRequestID)
	}
	if entry["status"] != float64(http.StatusCreated) {
		t.Fatalf("logged status = %v, want 201", entry["status"])
	}
}

func TestRecoverLogsStackAndSkipsWriteAfterPartialBody(t *testing.T) {
	t.Run("before write sends 500 and logs stack", func(t *testing.T) {
		var buf bytes.Buffer
		logger := slog.New(slog.NewJSONHandler(&buf, nil))
		handler := Logging(logger)(Recover(logger)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
			panic("boom-before-write")
		})))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/panic", nil))

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("status = %d, want 500", rec.Code)
		}
		if !strings.Contains(buf.String(), `"stack":`) || !strings.Contains(buf.String(), "boom-before-write") {
			t.Fatalf("expected stack trace and panic message in log, got %s", buf.String())
		}
	})

	t.Run("after write preserves status and avoids double write", func(t *testing.T) {
		var buf bytes.Buffer
		logger := slog.New(slog.NewJSONHandler(&buf, nil))
		handler := Logging(logger)(Recover(logger)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("partial"))
			panic("boom-after-write")
		})))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/panic-after", nil))

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
		if rec.Body.String() != "partial" {
			t.Fatalf("body = %q, want partial (no appended error JSON)", rec.Body.String())
		}
		if !strings.Contains(buf.String(), `"stack":`) || !strings.Contains(buf.String(), "boom-after-write") {
			t.Fatalf("expected stack trace and panic message in log, got %s", buf.String())
		}
	})
}
