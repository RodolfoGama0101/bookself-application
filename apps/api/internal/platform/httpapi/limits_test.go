package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestMaxBodyBytesAndDecodeJSON(t *testing.T) {
	handler := MaxBodyBytes(64)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]any
		if !DecodeJSON(w, r, &payload) {
			return
		}
		_ = WriteJSON(w, http.StatusOK, payload)
	}))

	t.Run("accepts payload within limit", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/test", bytes.NewBufferString(`{"title":"ok"}`))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d (%s)", rec.Code, http.StatusOK, rec.Body.String())
		}
	})

	t.Run("rejects known Content-Length exceeding limit with 413", func(t *testing.T) {
		body := `{"title":"` + strings.Repeat("a", 80) + `"}`
		req := httptest.NewRequest(http.MethodPost, "/test", bytes.NewBufferString(body))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("status = %d, want %d (%s)", rec.Code, http.StatusRequestEntityTooLarge, rec.Body.String())
		}
		if !strings.Contains(rec.Body.String(), `"payload_too_large"`) {
			t.Fatalf("expected payload_too_large code, got %s", rec.Body.String())
		}
	})

	t.Run("rejects unknown Content-Length exceeding limit with 413", func(t *testing.T) {
		body := `{"title":"` + strings.Repeat("b", 80) + `"}`
		req := httptest.NewRequest(http.MethodPost, "/test", io.NopCloser(strings.NewReader(body)))
		req.ContentLength = -1
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("status = %d, want %d (%s)", rec.Code, http.StatusRequestEntityTooLarge, rec.Body.String())
		}
	})

	t.Run("rejects trailing JSON tokens with 400", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/test", bytes.NewBufferString(`{"a":1}{"b":2}`))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d (%s)", rec.Code, http.StatusBadRequest, rec.Body.String())
		}
	})
}

func TestValidationHelpers(t *testing.T) {
	if !ValidateResourceID("book-123", 128) {
		t.Fatalf("expected valid resource id")
	}
	if ValidateResourceID("", 128) || ValidateResourceID("bad/id", 128) || ValidateResourceID("bad\nid", 128) {
		t.Fatalf("expected invalid resource ids to fail")
	}
	if ValidateResourceID(strings.Repeat("a", 129), 128) {
		t.Fatalf("expected oversized resource id to fail")
	}

	if !ValidateHTTPURL("https://example.com/cover.jpg", 1024) {
		t.Fatalf("expected valid https url")
	}
	if ValidateHTTPURL("javascript:alert(1)", 1024) || ValidateHTTPURL("ftp://example.com/a", 1024) {
		t.Fatalf("expected non-http scheme to fail")
	}
	if ValidateHTTPURL("https://example.com/"+strings.Repeat("a", 1025), 1024) {
		t.Fatalf("expected oversized url to fail")
	}

	tags, errMsg := ValidateTags([]string{"  teologia ", "classicos"}, 20, 40)
	if errMsg != "" || len(tags) != 2 || tags[0] != "teologia" {
		t.Fatalf("expected valid tags, got (%v, %q)", tags, errMsg)
	}
	if _, msg := ValidateTags(make([]string, 21), 20, 40); msg == "" {
		t.Fatalf("expected >20 tags to fail")
	}
	if _, msg := ValidateTags([]string{strings.Repeat("x", 41)}, 20, 40); msg == "" {
		t.Fatalf("expected >40 char tag to fail")
	}
}

func TestSanitizationAndMiddlewareSecurity(t *testing.T) {
	raw := "Bearer secret.jwt.token failed for user.name@example.com on https://api.example.com?key=AIzaSecret&q=test"
	sanitized := SanitizeText(raw)
	if strings.Contains(sanitized, "secret.jwt.token") ||
		strings.Contains(sanitized, "user.name@example.com") ||
		strings.Contains(sanitized, "AIzaSecret") {
		t.Fatalf("sensitive material remained after SanitizeText: %s", sanitized)
	}

	urlErr := &url.Error{
		Op:  "Get",
		URL: "https://www.googleapis.com/books/v1/volumes?q=test&key=SuperSecretGoogleKey",
		Err: errors.New("dial tcp: timeout"),
	}
	sanitizedErr := SanitizeURLError(urlErr)
	if strings.Contains(sanitizedErr, "SuperSecretGoogleKey") {
		t.Fatalf("API key leaked in SanitizeURLError: %s", sanitizedErr)
	}
	if !strings.Contains(sanitizedErr, "https://www.googleapis.com/books/v1/volumes") {
		t.Fatalf("expected host/path preserved in SanitizeURLError, got %s", sanitizedErr)
	}

	// Recover middleware must redact panic payload before logging
	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, nil))
	panicHandler := Recover(logger)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("Bearer superSecretToken user@secret.org")
	}))
	req := httptest.NewRequest(http.MethodGet, "/boom", nil)
	rec := httptest.NewRecorder()
	panicHandler.ServeHTTP(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusInternalServerError)
	}
	if strings.Contains(logBuf.String(), "superSecretToken") || strings.Contains(logBuf.String(), "user@secret.org") {
		t.Fatalf("panic log leaked sensitive data: %s", logBuf.String())
	}

	// CORS exposes rate limit headers
	corsHandler := CORS([]string{"https://app.example.com"})(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	corsReq := httptest.NewRequest(http.MethodGet, "/v1/books", nil)
	corsReq.Header.Set("Origin", "https://app.example.com")
	corsRec := httptest.NewRecorder()
	corsHandler.ServeHTTP(corsRec, corsReq)
	exposed := corsRec.Header().Get("Access-Control-Expose-Headers")
	if !strings.Contains(exposed, "Retry-After") {
		t.Fatalf("expected Retry-After in Access-Control-Expose-Headers, got %q", exposed)
	}
}

func TestOptionalAndDisallowUnknownFields(t *testing.T) {
	type samplePayload struct {
		Title  Optional[string] `json:"title"`
		Rating Optional[int]    `json:"rating"`
	}

	t.Run("decodes omitted, explicit null, and value", func(t *testing.T) {
		var omitted samplePayload
		if err := json.Unmarshal([]byte(`{}`), &omitted); err != nil {
			t.Fatalf("unmarshal omitted: %v", err)
		}
		if omitted.Title.Set || omitted.Title.Value != nil {
			t.Fatalf("expected omitted title, got %+v", omitted.Title)
		}
		if omitted.Rating.Set || omitted.Rating.Value != nil {
			t.Fatalf("expected omitted rating, got %+v", omitted.Rating)
		}

		var nulled samplePayload
		if err := json.Unmarshal([]byte(`{"title":null,"rating":null}`), &nulled); err != nil {
			t.Fatalf("unmarshal nulled: %v", err)
		}
		if !nulled.Title.Set || nulled.Title.Value != nil {
			t.Fatalf("expected explicit null title, got %+v", nulled.Title)
		}
		if !nulled.Rating.Set || nulled.Rating.Value != nil {
			t.Fatalf("expected explicit null rating, got %+v", nulled.Rating)
		}

		var valued samplePayload
		if err := json.Unmarshal([]byte(`{"title":"Livro","rating":5}`), &valued); err != nil {
			t.Fatalf("unmarshal valued: %v", err)
		}
		if !valued.Title.Set || valued.Title.Value == nil || *valued.Title.Value != "Livro" {
			t.Fatalf("expected set title, got %+v", valued.Title)
		}
		if !valued.Rating.Set || valued.Rating.Value == nil || *valued.Rating.Value != 5 {
			t.Fatalf("expected set rating, got %+v", valued.Rating)
		}
	})

	t.Run("rejects mismatched type in Optional", func(t *testing.T) {
		var bad samplePayload
		if err := json.Unmarshal([]byte(`{"rating":"five"}`), &bad); err == nil {
			t.Fatalf("expected type mismatch error for string in Optional[int]")
		}
	})

	t.Run("marshals omitted vs Null vs Some distinctly", func(t *testing.T) {
		bOmitted, err := json.Marshal(Optional[int]{})
		if err != nil {
			t.Fatalf("marshal omitted: %v", err)
		}
		bNull, err := json.Marshal(Null[int]())
		if err != nil {
			t.Fatalf("marshal null: %v", err)
		}
		bSome, err := json.Marshal(Some(5))
		if err != nil {
			t.Fatalf("marshal some: %v", err)
		}
		if bytes.Equal(bOmitted, bNull) || bytes.Equal(bNull, bSome) || bytes.Equal(bOmitted, bSome) {
			t.Fatalf("expected distinct JSON representations: omitted=%s null=%s some=%s", bOmitted, bNull, bSome)
		}
	})

	t.Run("DecodeJSON rejects unknown fields with 400 validation_error", func(t *testing.T) {
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var payload samplePayload
			if !DecodeJSON(w, r, &payload) {
				return
			}
			_ = WriteJSON(w, http.StatusOK, payload)
		})

		req := httptest.NewRequest(http.MethodPatch, "/test", bytes.NewBufferString(`{"title":"Livro","extraField":true}`))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d (%s)", rec.Code, http.StatusBadRequest, rec.Body.String())
		}
		if !strings.Contains(rec.Body.String(), `"validation_error"`) {
			t.Fatalf("expected validation_error code, got %s", rec.Body.String())
		}
		if !strings.Contains(rec.Body.String(), "unknown field") {
			t.Fatalf("expected unknown field message, got %s", rec.Body.String())
		}
	})
}
