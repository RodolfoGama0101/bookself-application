package httpapi

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGzipMiddleware(t *testing.T) {
	largeBody := strings.Repeat(`{"title":"Bookself"},`, 60)

	t.Run("compresses large JSON response when client accepts gzip", func(t *testing.T) {
		handler := Gzip()(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			_, _ = w.Write([]byte(largeBody))
		}))

		req := httptest.NewRequest(http.MethodGet, "/v1/books", nil)
		req.Header.Set("Accept-Encoding", "gzip, deflate, br")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}
		if got := rec.Header().Get("Content-Encoding"); got != "gzip" {
			t.Fatalf("Content-Encoding = %q, want gzip", got)
		}
		if !strings.Contains(strings.Join(rec.Header().Values("Vary"), ","), "Accept-Encoding") {
			t.Fatalf("expected Vary to include Accept-Encoding, got %v", rec.Header().Values("Vary"))
		}

		gr, err := gzip.NewReader(rec.Body)
		if err != nil {
			t.Fatalf("gzip.NewReader failed: %v", err)
		}
		defer gr.Close()
		decoded, err := io.ReadAll(gr)
		if err != nil {
			t.Fatalf("read gzip body failed: %v", err)
		}
		if string(decoded) != largeBody {
			t.Fatalf("decompressed body mismatch: got %d bytes, want %d bytes", len(decoded), len(largeBody))
		}
	})

	t.Run("skips compression for small responses", func(t *testing.T) {
		small := `{"status":"ok"}`
		handler := Gzip()(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(small))
		}))

		req := httptest.NewRequest(http.MethodGet, "/health", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if got := rec.Header().Get("Content-Encoding"); got != "" {
			t.Fatalf("Content-Encoding = %q, want empty", got)
		}
		if rec.Body.String() != small {
			t.Fatalf("body = %q, want %q", rec.Body.String(), small)
		}
	})

	t.Run("skips compression when gzip absent or q=0", func(t *testing.T) {
		handler := Gzip()(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(largeBody))
		}))

		for _, header := range []string{"", "br", "gzip;q=0"} {
			req := httptest.NewRequest(http.MethodGet, "/v1/books", nil)
			if header != "" {
				req.Header.Set("Accept-Encoding", header)
			}
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)

			if got := rec.Header().Get("Content-Encoding"); got != "" {
				t.Fatalf("Accept-Encoding=%q: Content-Encoding = %q, want empty", header, got)
			}
			if rec.Body.String() != largeBody {
				t.Fatalf("Accept-Encoding=%q: unexpected body", header)
			}
		}
	})

	t.Run("handles 204 No Content cleanly", func(t *testing.T) {
		handler := Gzip()(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNoContent)
		}))

		req := httptest.NewRequest(http.MethodDelete, "/v1/books/1", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want 204", rec.Code)
		}
		if got := rec.Header().Get("Content-Encoding"); got != "" {
			t.Fatalf("Content-Encoding = %q, want empty", got)
		}
	})

	t.Run("skips compression for binary content types", func(t *testing.T) {
		binary := strings.Repeat("B", 1024)
		handler := Gzip()(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte(binary))
		}))

		req := httptest.NewRequest(http.MethodGet, "/cover.png", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if got := rec.Header().Get("Content-Encoding"); got != "" {
			t.Fatalf("Content-Encoding = %q, want empty", got)
		}
		if rec.Body.String() != binary {
			t.Fatalf("unexpected binary body")
		}
	})

	t.Run("preserves both Vary Origin and Vary Accept-Encoding with CORS and sets Access-Control-Max-Age", func(t *testing.T) {
		handler := CORS([]string{"https://bookself.app"})(Gzip()(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(largeBody))
		})))

		req := httptest.NewRequest(http.MethodGet, "/v1/books", nil)
		req.Header.Set("Origin", "https://bookself.app")
		req.Header.Set("Accept-Encoding", "gzip")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if got := rec.Header().Get("Access-Control-Max-Age"); got != "86400" {
			t.Fatalf("Access-Control-Max-Age = %q, want 86400", got)
		}
		vary := strings.Join(rec.Header().Values("Vary"), ", ")
		if !strings.Contains(vary, "Origin") || !strings.Contains(vary, "Accept-Encoding") {
			t.Fatalf("Vary = %q, want both Origin and Accept-Encoding", vary)
		}
		if got := rec.Header().Get("Content-Encoding"); got != "gzip" {
			t.Fatalf("Content-Encoding = %q, want gzip", got)
		}
	})
}
