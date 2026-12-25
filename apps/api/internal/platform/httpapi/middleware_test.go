package httpapi

import (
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
