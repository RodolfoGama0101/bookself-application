package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"
)

// MaxBodyBytes enforces an upper limit on request body size and responds with
// 413 Payload Too Large when the Content-Length or streamed body exceeds limit.
func MaxBodyBytes(limit int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if limit <= 0 {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.ContentLength > limit {
				WriteError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "request body exceeds maximum allowed size")
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
			next.ServeHTTP(w, r)
		})
	}
}

// DecodeJSON decodes a single JSON value into dst and handles oversized bodies
// (413 payload_too_large) or malformed/trailing JSON (400 bad_request).
func DecodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if r.Body == nil {
		WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return false
	}

	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			WriteError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "request body exceeds maximum allowed size")
			return false
		}
		if strings.HasPrefix(err.Error(), "json: unknown field ") {
			WriteError(w, http.StatusBadRequest, "validation_error", strings.TrimPrefix(err.Error(), "json: "))
			return false
		}
		WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return false
	}

	var trailing any
	if err := dec.Decode(&trailing); err != io.EOF {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			WriteError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "request body exceeds maximum allowed size")
			return false
		}
		WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return false
	}

	return true
}

// ValidateResourceID verifies a path identifier is non-empty, bounded, free
// of control characters or path separators, and not a reserved Firestore ID.
func ValidateResourceID(id string, maxLen int) bool {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" || utf8.RuneCountInString(trimmed) > maxLen {
		return false
	}
	if trimmed == "." || trimmed == ".." {
		return false
	}
	if len(trimmed) >= 4 && strings.HasPrefix(trimmed, "__") && strings.HasSuffix(trimmed, "__") {
		return false
	}
	for _, r := range trimmed {
		if r < 0x20 || r == 0x7f || r == '/' {
			return false
		}
	}
	return true
}

// ValidateHTTPURL verifies raw is a public https URL without userinfo,
// loopback, localhost, or private/link-local IP hosts within maxLen runes.
func ValidateHTTPURL(raw string, maxLen int) bool {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || utf8.RuneCountInString(trimmed) > maxLen {
		return false
	}
	for _, r := range trimmed {
		if r < 0x20 || r == 0x7f {
			return false
		}
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" || parsed.User != nil {
		return false
	}
	if strings.ToLower(parsed.Scheme) != "https" {
		return false
	}
	hostname := strings.ToLower(strings.TrimSuffix(parsed.Hostname(), "."))
	if hostname == "" || hostname == "localhost" || strings.HasSuffix(hostname, ".localhost") {
		return false
	}
	if addr, err := netip.ParseAddr(hostname); err == nil {
		if addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsUnspecified() || addr.IsMulticast() {
			return false
		}
	}
	return true
}

// ValidateTags validates tag slice count and per-tag rune length, returning
// trimmed tags or a validation error message.
func ValidateTags(tags []string, maxItems, maxTagLen int) ([]string, string) {
	if len(tags) > maxItems {
		return nil, "tags cannot contain more than " + strconv.Itoa(maxItems) + " items"
	}
	normalized := make([]string, 0, len(tags))
	for _, tag := range tags {
		trimmed := strings.TrimSpace(tag)
		count := utf8.RuneCountInString(trimmed)
		if count == 0 || count > maxTagLen {
			return nil, "each tag must be between 1 and " + strconv.Itoa(maxTagLen) + " characters"
		}
		normalized = append(normalized, trimmed)
	}
	return normalized, ""
}
