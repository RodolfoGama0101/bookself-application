package users

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestProfileTimezone(t *testing.T) {
	repository := bible.NewMemoryRepository()
	handler := NewHandler(nil, repository)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/me", handler.Me)
	mux.HandleFunc("PATCH /v1/me", handler.UpdateTimezone)
	request := func(method, uid, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/v1/me", strings.NewReader(body))
		if uid != "" {
			req = req.WithContext(httpapi.WithUserID(req.Context(), uid))
		}
		recorder := httptest.NewRecorder()
		mux.ServeHTTP(recorder, req)
		return recorder
	}

	for _, test := range []struct {
		name, uid, body string
		status          int
	}{
		{"unauthenticated", "", `{"timezone":"America/New_York"}`, http.StatusUnauthorized},
		{"missing", "reader", `{}`, http.StatusBadRequest},
		{"invalid IANA name", "reader", `{"timezone":"America/Invalid"}`, http.StatusBadRequest},
		{"server local timezone", "reader", `{"timezone":"Local"}`, http.StatusBadRequest},
		{"valid", "reader", `{"timezone":"America/New_York"}`, http.StatusOK},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := request(http.MethodPatch, test.uid, test.body); got.Code != test.status {
				t.Fatalf("status %d, want %d: %s", got.Code, test.status, got.Body)
			}
		})
	}

	repository.Import(repository.Export())
	for uid, timezone := range map[string]string{"reader": "America/New_York", "other": bible.DefaultTimezone} {
		got := request(http.MethodGet, uid, "")
		var profile UserProfile
		if err := json.NewDecoder(got.Body).Decode(&profile); err != nil || got.Code != http.StatusOK ||
			profile.UID != uid || profile.Timezone != timezone {
			t.Fatalf("profile for %s = %+v, status %d, err %v", uid, profile, got.Code, err)
		}
	}
}
