package catalog

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestMediaHandlers(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/media", handler.List)
	mux.HandleFunc("POST /v1/media", handler.Create)
	mux.HandleFunc("PATCH /v1/media/{itemId}", handler.Update)
	mux.HandleFunc("DELETE /v1/media/{itemId}", handler.Delete)

	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	tests := []struct {
		name       string
		token      string
		body       string
		wantStatus int
	}{
		{
			name:       "rejects invalid media type",
			token:      "dev:user-1",
			body:       `{"title":"Invalid","type":"podcast"}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects currentEpisode > totalEpisodes",
			token:      "dev:user-1",
			body:       `{"title":"The Chosen","type":"series","totalEpisodes":8,"currentEpisode":12}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "creates movie item",
			token:      "dev:user-1",
			body:       `{"title":"O Príncipe do Egito","type":"movie","coverUrl":"https://is1-ssl.mzstatic.com/image/thumb/poster/600x600bb.jpg","creator":"Brenda Chapman","releaseYear":1998,"runtimeMinutes":99,"status":"completed"}`,
			wantStatus: http.StatusCreated,
		},
		{
			name:       "creates music item",
			token:      "dev:user-1",
			body:       `{"title":"Messiah","type":"music","creator":"Händel","album":"Oratorio HWV 56","totalTracks":53,"releaseYear":1741}`,
			wantStatus: http.StatusCreated,
		},
		{
			name:       "creates series item",
			token:      "dev:user-1",
			body:       `{"title":"The Chosen","type":"series","totalEpisodes":32,"currentEpisode":10,"status":"in_progress"}`,
			wantStatus: http.StatusCreated,
		},
	}

	var lastSeries MediaItem
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/v1/media", bytes.NewBufferString(tc.body))
			req.Header.Set("Authorization", "Bearer "+tc.token)
			rec := httptest.NewRecorder()
			authRouter.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, tc.wantStatus, rec.Body.String())
			}

			if rec.Code == http.StatusCreated {
				var item MediaItem
				if err := json.NewDecoder(rec.Body).Decode(&item); err != nil {
					t.Fatalf("decode media item: %v", err)
				}
				if item.Type == MediaTypeSeries {
					lastSeries = item
				}
			}
		})
	}

	// Filter by type=movie
	listReq := httptest.NewRequest(http.MethodGet, "/v1/media?type=movie", nil)
	listReq.Header.Set("Authorization", "Bearer dev:user-1")
	listRec := httptest.NewRecorder()
	authRouter.ServeHTTP(listRec, listReq)
	if listRec.Code != http.StatusOK {
		t.Fatalf("list status = %d, want %d", listRec.Code, http.StatusOK)
	}
	var listed listMediaResponse
	if err := json.NewDecoder(listRec.Body).Decode(&listed); err != nil {
		t.Fatalf("decode list: %v", err)
	}
	if len(listed.Items) != 1 || listed.Items[0].Type != MediaTypeMovie {
		t.Fatalf("expected 1 movie, got %+v", listed.Items)
	}
	if listed.Items[0].CoverURL == nil || *listed.Items[0].CoverURL != "https://is1-ssl.mzstatic.com/image/thumb/poster/600x600bb.jpg" {
		t.Fatalf("expected movie coverUrl to be persisted, got %v", listed.Items[0].CoverURL)
	}

	// Cross-user update blocked with 404
	otherPatch := httptest.NewRequest(http.MethodPatch, "/v1/media/"+lastSeries.ID, bytes.NewBufferString(`{"currentEpisode":12}`))
	otherPatch.Header.Set("Authorization", "Bearer dev:user-2")
	otherRec := httptest.NewRecorder()
	authRouter.ServeHTTP(otherRec, otherPatch)
	if otherRec.Code != http.StatusNotFound {
		t.Fatalf("cross-user update status = %d, want %d", otherRec.Code, http.StatusNotFound)
	}

	// Owner updates episode, coverUrl and deletes
	patchReq := httptest.NewRequest(http.MethodPatch, "/v1/media/"+lastSeries.ID, bytes.NewBufferString(`{"currentEpisode":12,"rating":5,"coverUrl":"https://static.tvmaze.com/uploads/images/original/1.jpg"}`))
	patchReq.Header.Set("Authorization", "Bearer dev:user-1")
	patchRec := httptest.NewRecorder()
	authRouter.ServeHTTP(patchRec, patchReq)
	if patchRec.Code != http.StatusOK {
		t.Fatalf("update status = %d, want %d", patchRec.Code, http.StatusOK)
	}
	var updatedSeries MediaItem
	if err := json.NewDecoder(patchRec.Body).Decode(&updatedSeries); err != nil {
		t.Fatalf("decode updated series: %v", err)
	}
	if updatedSeries.CoverURL == nil || *updatedSeries.CoverURL != "https://static.tvmaze.com/uploads/images/original/1.jpg" {
		t.Fatalf("expected updated coverUrl, got %v", updatedSeries.CoverURL)
	}

	delReq := httptest.NewRequest(http.MethodDelete, "/v1/media/"+lastSeries.ID, nil)
	delReq.Header.Set("Authorization", "Bearer dev:user-1")
	delRec := httptest.NewRecorder()
	authRouter.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, want %d", delRec.Code, http.StatusNoContent)
	}
}

func TestMediaHandlersInputAndBodyLimits(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/media", handler.List)
	mux.HandleFunc("POST /v1/media", handler.Create)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.MaxBodyBytes(1024)(mux),
	)

	tests := []struct {
		name       string
		method     string
		target     string
		body       string
		wantStatus int
	}{
		{
			name:       "rejects releaseYear out of range",
			method:     http.MethodPost,
			target:     "/v1/media",
			body:       `{"title":"Filme","type":"movie","releaseYear":999}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects invalid coverUrl scheme",
			method:     http.MethodPost,
			target:     "/v1/media",
			body:       `{"title":"Filme","type":"movie","coverUrl":"ftp://example.com/a.jpg"}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects tag exceeding 40 chars",
			method:     http.MethodPost,
			target:     "/v1/media",
			body:       `{"title":"Filme","type":"movie","tags":["` + strings.Repeat("t", 41) + `"]}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects oversized body with 413",
			method:     http.MethodPost,
			target:     "/v1/media",
			body:       `{"title":"Filme","type":"movie","notes":"` + strings.Repeat("n", 1200) + `"}`,
			wantStatus: http.StatusRequestEntityTooLarge,
		},
		{
			name:       "rejects oversized cursor param",
			method:     http.MethodGet,
			target:     "/v1/media?cursor=" + strings.Repeat("c", 257),
			wantStatus: http.StatusBadRequest,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var bodyBuf *bytes.Buffer
			if tc.body != "" {
				bodyBuf = bytes.NewBufferString(tc.body)
			} else {
				bodyBuf = &bytes.Buffer{}
			}
			req := httptest.NewRequest(tc.method, tc.target, bodyBuf)
			req.Header.Set("Authorization", "Bearer dev:user-1")
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, tc.wantStatus, rec.Body.String())
			}
		})
	}
}
