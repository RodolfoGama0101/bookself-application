package catalog

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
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
	mux.HandleFunc("GET /v1/media/{itemId}", handler.GetByID)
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

	for _, tc := range []struct {
		token string
		want  int
	}{
		{token: "dev:user-1", want: http.StatusOK},
		{token: "dev:user-2", want: http.StatusNotFound},
	} {
		t.Run("read saved series as "+tc.token, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/v1/media/"+lastSeries.ID, nil)
			req.Header.Set("Authorization", "Bearer "+tc.token)
			rec := httptest.NewRecorder()
			authRouter.ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("read status = %d, want %d: %s", rec.Code, tc.want, rec.Body.String())
			}
			if tc.want == http.StatusOK {
				var item MediaItem
				if err := json.NewDecoder(rec.Body).Decode(&item); err != nil {
					t.Fatalf("decode saved series: %v", err)
				}
				if item.ID != lastSeries.ID || item.Details.CurrentEpisode == nil || *item.Details.CurrentEpisode != 10 {
					t.Fatalf("unexpected saved series: %+v", item)
				}
			}
		})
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

func TestMediaPatchTriStateAndValidation(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/media", handler.Create)
	mux.HandleFunc("GET /v1/media", handler.List)
	mux.HandleFunc("PATCH /v1/media/{itemId}", handler.Update)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.IdempotencyKey()(mux),
	)

	doReq := func(method, target, body, idempKey string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, bytes.NewBufferString(body))
		req.Header.Set("Authorization", "Bearer dev:user-1")
		if idempKey != "" {
			req.Header.Set("Idempotency-Key", idempKey)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	createRec := doReq(http.MethodPost, "/v1/media", `{
		"title":"The Chosen",
		"type":"series",
		"coverUrl":"https://example.com/chosen.jpg",
		"status":"in_progress",
		"creator":"Dallas Jenkins",
		"releaseYear":2019,
		"runtimeMinutes":55,
		"totalEpisodes":32,
		"currentEpisode":10,
		"album":"Soundtrack Vol 1",
		"totalTracks":12,
		"tags":["drama","historico"],
		"notes":"Primeira temporada"
	}`, "")
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, want 201 (%s)", createRec.Code, createRec.Body.String())
	}
	var created MediaItem
	if err := json.NewDecoder(createRec.Body).Decode(&created); err != nil {
		t.Fatalf("decode created: %v", err)
	}

	// Set rating via PATCH
	rateRec := doReq(http.MethodPatch, "/v1/media/"+created.ID, `{"rating":5}`, "")
	if rateRec.Code != http.StatusOK {
		t.Fatalf("rate status = %d, want 200 (%s)", rateRec.Code, rateRec.Body.String())
	}

	// Partial PATCH preserves all omitted fields
	partialRec := doReq(http.MethodPatch, "/v1/media/"+created.ID, `{"notes":"Revisto"}`, "")
	if partialRec.Code != http.StatusOK {
		t.Fatalf("partial patch status = %d, want 200 (%s)", partialRec.Code, partialRec.Body.String())
	}
	var afterPartial MediaItem
	if err := json.NewDecoder(partialRec.Body).Decode(&afterPartial); err != nil {
		t.Fatalf("decode afterPartial: %v", err)
	}
	if afterPartial.Notes != "Revisto" ||
		afterPartial.Title != "The Chosen" ||
		afterPartial.Status != StatusInProgress ||
		len(afterPartial.Tags) != 2 ||
		afterPartial.CoverURL == nil || *afterPartial.CoverURL != "https://example.com/chosen.jpg" ||
		afterPartial.Rating == nil || *afterPartial.Rating != 5 ||
		afterPartial.Details.Creator == nil || *afterPartial.Details.Creator != "Dallas Jenkins" ||
		afterPartial.Details.ReleaseYear == nil || *afterPartial.Details.ReleaseYear != 2019 ||
		afterPartial.Details.RuntimeMinutes == nil || *afterPartial.Details.RuntimeMinutes != 55 ||
		afterPartial.Details.TotalEpisodes == nil || *afterPartial.Details.TotalEpisodes != 32 ||
		afterPartial.Details.CurrentEpisode == nil || *afterPartial.Details.CurrentEpisode != 10 ||
		afterPartial.Details.Album == nil || *afterPartial.Details.Album != "Soundtrack Vol 1" ||
		afterPartial.Details.TotalTracks == nil || *afterPartial.Details.TotalTracks != 12 {
		t.Fatalf("partial patch did not preserve omitted fields: %+v", afterPartial)
	}

	// Clear all 9 nullable fields with explicit null
	clearRec := doReq(http.MethodPatch, "/v1/media/"+created.ID, `{
		"coverUrl":null,
		"rating":null,
		"creator":null,
		"releaseYear":null,
		"runtimeMinutes":null,
		"totalEpisodes":null,
		"currentEpisode":null,
		"album":null,
		"totalTracks":null
	}`, "")
	if clearRec.Code != http.StatusOK {
		t.Fatalf("clear patch status = %d, want 200 (%s)", clearRec.Code, clearRec.Body.String())
	}
	var afterClear MediaItem
	if err := json.NewDecoder(clearRec.Body).Decode(&afterClear); err != nil {
		t.Fatalf("decode afterClear: %v", err)
	}
	if afterClear.CoverURL != nil ||
		afterClear.Rating != nil ||
		afterClear.Details.Creator != nil ||
		afterClear.Details.ReleaseYear != nil ||
		afterClear.Details.RuntimeMinutes != nil ||
		afterClear.Details.TotalEpisodes != nil ||
		afterClear.Details.CurrentEpisode != nil ||
		afterClear.Details.Album != nil ||
		afterClear.Details.TotalTracks != nil {
		t.Fatalf("expected all 9 nullable fields cleared, got %+v", afterClear)
	}
	if afterClear.Title != "The Chosen" || afterClear.Status != StatusInProgress || len(afterClear.Tags) != 2 || afterClear.Notes != "Revisto" {
		t.Fatalf("clear patch altered non-nullable fields: %+v", afterClear)
	}

	// Re-set nullable fields
	resetRec := doReq(http.MethodPatch, "/v1/media/"+created.ID, `{
		"coverUrl":"https://example.com/chosen-v2.jpg",
		"rating":4,
		"creator":"Angel Studios",
		"releaseYear":2020,
		"runtimeMinutes":60,
		"totalEpisodes":40,
		"currentEpisode":15,
		"album":"Soundtrack Vol 2",
		"totalTracks":14
	}`, "")
	if resetRec.Code != http.StatusOK {
		t.Fatalf("reset patch status = %d, want 200 (%s)", resetRec.Code, resetRec.Body.String())
	}
	var afterReset MediaItem
	if err := json.NewDecoder(resetRec.Body).Decode(&afterReset); err != nil {
		t.Fatalf("decode afterReset: %v", err)
	}
	if afterReset.CoverURL == nil || *afterReset.CoverURL != "https://example.com/chosen-v2.jpg" ||
		afterReset.Rating == nil || *afterReset.Rating != 4 ||
		afterReset.Details.Creator == nil || *afterReset.Details.Creator != "Angel Studios" ||
		afterReset.Details.ReleaseYear == nil || *afterReset.Details.ReleaseYear != 2020 ||
		afterReset.Details.RuntimeMinutes == nil || *afterReset.Details.RuntimeMinutes != 60 ||
		afterReset.Details.TotalEpisodes == nil || *afterReset.Details.TotalEpisodes != 40 ||
		afterReset.Details.CurrentEpisode == nil || *afterReset.Details.CurrentEpisode != 15 ||
		afterReset.Details.Album == nil || *afterReset.Details.Album != "Soundtrack Vol 2" ||
		afterReset.Details.TotalTracks == nil || *afterReset.Details.TotalTracks != 14 {
		t.Fatalf("reset patch did not restore nullable fields: %+v", afterReset)
	}

	// Validation errors for empty coverUrl, null on non-nullable fields, and unknown fields
	for _, tc := range []struct {
		name   string
		method string
		target string
		body   string
	}{
		{"POST empty coverUrl", http.MethodPost, "/v1/media", `{"title":"M","type":"movie","coverUrl":""}`},
		{"PATCH empty coverUrl", http.MethodPatch, "/v1/media/" + created.ID, `{"coverUrl":""}`},
		{"PATCH null title", http.MethodPatch, "/v1/media/" + created.ID, `{"title":null}`},
		{"PATCH null status", http.MethodPatch, "/v1/media/" + created.ID, `{"status":null}`},
		{"PATCH null tags", http.MethodPatch, "/v1/media/" + created.ID, `{"tags":null}`},
		{"PATCH null notes", http.MethodPatch, "/v1/media/" + created.ID, `{"notes":null}`},
		{"POST unknown previewUrl", http.MethodPost, "/v1/media", `{"title":"M","type":"music","previewUrl":"https://example.com/a.mp3"}`},
		{"POST unknown externalRating", http.MethodPost, "/v1/media", `{"title":"M","type":"movie","externalRating":8.5}`},
		{"PATCH unknown previewUrl", http.MethodPatch, "/v1/media/" + created.ID, `{"previewUrl":"https://example.com/a.mp3"}`},
		{"PATCH unknown externalRating", http.MethodPatch, "/v1/media/" + created.ID, `{"externalRating":8.5}`},
		{"PATCH unknown extraField", http.MethodPatch, "/v1/media/" + created.ID, `{"unknownField":"x"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := doReq(tc.method, tc.target, tc.body, "")
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("%s status = %d, want 400 (%s)", tc.name, rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), `"validation_error"`) {
				t.Fatalf("%s expected validation_error code, got %s", tc.name, rec.Body.String())
			}
		})
	}

	// Idempotency distinguishes omitted {} from explicit {"rating":null}
	recEmpty := doReq(http.MethodPatch, "/v1/media/"+created.ID, `{}`, "media-tristate-idemp-1")
	if recEmpty.Code != http.StatusOK {
		t.Fatalf("idemp empty patch status = %d, want 200 (%s)", recEmpty.Code, recEmpty.Body.String())
	}
	recNullConflict := doReq(http.MethodPatch, "/v1/media/"+created.ID, `{"rating":null}`, "media-tristate-idemp-1")
	if recNullConflict.Code != http.StatusConflict {
		t.Fatalf("idemp conflict status = %d, want 409 (%s)", recNullConflict.Code, recNullConflict.Body.String())
	}
}

func TestMediaPaginationValidationAndLargeLibrary(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/media", handler.List)
	mux.HandleFunc("POST /v1/media", handler.Create)
	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	const totalMedia = 110
	for i := 0; i < totalMedia; i++ {
		title := "Série Homônima"
		mediaType := "series"
		creator := fmt.Sprintf("Diretor %03d", i)
		if i%2 == 0 {
			mediaType = "movie"
		}
		if i == 3 {
			title = "A Paixão Segundo São Mateus"
			creator = "Johann Sebastián Bach"
			mediaType = "music"
		}
		body := fmt.Sprintf(`{"title":%q,"type":%q,"creator":%q,"status":"planned"}`, title, mediaType, creator)
		req := httptest.NewRequest(http.MethodPost, "/v1/media", bytes.NewBufferString(body))
		req.Header.Set("Authorization", "Bearer dev:media-pager")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("seed media %d status = %d: %s", i, rec.Code, rec.Body.String())
		}
	}

	seen := make(map[string]int, totalMedia)
	cursor := ""
	pages := 0
	for {
		pages++
		target := "/v1/media?limit=20"
		if cursor != "" {
			target += "&cursor=" + url.QueryEscape(cursor)
		}
		req := httptest.NewRequest(http.MethodGet, target, nil)
		req.Header.Set("Authorization", "Bearer dev:media-pager")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("page %d status = %d: %s", pages, rec.Code, rec.Body.String())
		}
		var page listMediaResponse
		if err := json.NewDecoder(rec.Body).Decode(&page); err != nil {
			t.Fatalf("decode page %d: %v", pages, err)
		}
		for _, item := range page.Items {
			seen[item.ID]++
		}
		if page.NextCursor == nil {
			break
		}
		if pages == 1 {
			mismatchReq := httptest.NewRequest(http.MethodGet, "/v1/media?limit=20&type=movie&cursor="+url.QueryEscape(*page.NextCursor), nil)
			mismatchReq.Header.Set("Authorization", "Bearer dev:media-pager")
			mismatchRec := httptest.NewRecorder()
			authRouter.ServeHTTP(mismatchRec, mismatchReq)
			if mismatchRec.Code != http.StatusBadRequest || !strings.Contains(mismatchRec.Body.String(), `"invalid_cursor"`) {
				t.Fatalf("expected 400 invalid_cursor on filter mismatch, got %d (%s)", mismatchRec.Code, mismatchRec.Body.String())
			}
		}
		cursor = *page.NextCursor
	}

	if len(seen) != totalMedia {
		t.Fatalf("visited %d unique media items, want %d", len(seen), totalMedia)
	}

	badReq := httptest.NewRequest(http.MethodGet, "/v1/media?cursor=invalid-token", nil)
	badReq.Header.Set("Authorization", "Bearer dev:media-pager")
	badRec := httptest.NewRecorder()
	authRouter.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest || !strings.Contains(badRec.Body.String(), `"invalid_cursor"`) {
		t.Fatalf("expected 400 invalid_cursor, got %d (%s)", badRec.Code, badRec.Body.String())
	}

	searchReq := httptest.NewRequest(http.MethodGet, "/v1/media?q="+url.QueryEscape("paixao sebastian"), nil)
	searchReq.Header.Set("Authorization", "Bearer dev:media-pager")
	searchRec := httptest.NewRecorder()
	authRouter.ServeHTTP(searchRec, searchReq)
	if searchRec.Code != http.StatusOK {
		t.Fatalf("search status = %d: %s", searchRec.Code, searchRec.Body.String())
	}
	var searchRes listMediaResponse
	if err := json.NewDecoder(searchRec.Body).Decode(&searchRes); err != nil {
		t.Fatalf("decode search: %v", err)
	}
	if len(searchRes.Items) != 1 || searchRes.Items[0].Title != "A Paixão Segundo São Mateus" {
		t.Fatalf("expected deep search hit on page 1, got %+v", searchRes.Items)
	}
}
