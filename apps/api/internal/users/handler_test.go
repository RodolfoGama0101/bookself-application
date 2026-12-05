package users

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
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

func TestDashboardSummaryOver50Items(t *testing.T) {
	ctx := t.Context()
	uid := "reader-large"
	booksRepo := books.NewMemoryRepository()
	bibleRepo := bible.NewMemoryRepository()
	mediaRepo := catalog.NewMemoryRepository()

	expectedPages := 0
	expectedInProgress := 0
	expectedCompleted := 0
	expectedPlanned := 0
	for i := 0; i < 55; i++ {
		status := catalog.StatusPlanned
		current := 0
		switch i % 3 {
		case 0:
			status = catalog.StatusInProgress
			current = 40
			expectedInProgress++
		case 1:
			status = catalog.StatusCompleted
			current = 200
			expectedCompleted++
		default:
			expectedPlanned++
		}
		expectedPages += current
		if _, err := booksRepo.Create(ctx, uid, books.CreateInput{
			Title:       fmt.Sprintf("Livro %02d", i+1),
			Author:      "Autor",
			Status:      status,
			TotalPages:  200,
			CurrentPage: current,
			Format:      catalog.FormatPhysical,
		}); err != nil {
			t.Fatalf("create book %d: %v", i, err)
		}
	}

	for i := 0; i < 55; i++ {
		mediaType := []catalog.MediaType{catalog.MediaTypeMovie, catalog.MediaTypeSeries, catalog.MediaTypeMusic}[i%3]
		status := []catalog.MediaStatus{catalog.StatusPlanned, catalog.StatusInProgress, catalog.StatusCompleted}[i%3]
		if _, err := mediaRepo.Create(ctx, uid, catalog.CreateMediaInput{
			Title:  fmt.Sprintf("Midia %02d", i+1),
			Type:   mediaType,
			Status: status,
		}); err != nil {
			t.Fatalf("create media %d: %v", i, err)
		}
	}

	plan, err := bibleRepo.CreatePlan(ctx, uid, "Plano 2026", bible.PlanTypeSequential, nil)
	if err != nil {
		t.Fatalf("create plan: %v", err)
	}
	if _, err := bibleRepo.ToggleChapters(ctx, uid, plan.ID, "OBA", []int{1}, true); err != nil {
		t.Fatalf("toggle OBA: %v", err)
	}
	if _, err := bibleRepo.ToggleChapters(ctx, uid, plan.ID, "JHN", []int{1, 2}, true); err != nil {
		t.Fatalf("toggle JHN: %v", err)
	}

	handler := NewHandlerWithSummaryReader(
		booksRepo,
		bibleRepo,
		NewCompositeSummaryReader(booksRepo, bibleRepo, mediaRepo),
	)
	req := httptest.NewRequest(http.MethodGet, "/v1/dashboard/summary", nil)
	req = req.WithContext(httpapi.WithUserID(req.Context(), uid))
	rec := httptest.NewRecorder()
	handler.DashboardSummary(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var resp DashboardSummary
	if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}

	if resp.Books.Total != 55 || resp.Books.InProgress != expectedInProgress ||
		resp.Books.Completed != expectedCompleted || resp.Books.Planned != expectedPlanned ||
		resp.Books.PagesReadTotal != expectedPages {
		t.Fatalf("unexpected books summary: %+v", resp.Books)
	}
	if resp.Media.Total != 55 || resp.Media.Movies != 19 || resp.Media.Series != 18 || resp.Media.Music != 18 {
		t.Fatalf("unexpected media summary: %+v", resp.Media)
	}
	if resp.Bible.ActivePlanID == nil || *resp.Bible.ActivePlanID != plan.ID ||
		resp.Bible.ActivePlanName == nil || *resp.Bible.ActivePlanName != "Plano 2026" ||
		resp.Bible.ChaptersRead != 3 || resp.Bible.CompletedBooks != 1 ||
		resp.Bible.OldTestamentChaptersRead != 1 || resp.Bible.NewTestamentChaptersRead != 2 ||
		resp.Bible.BookChapterCounts["OBA"] != 1 || resp.Bible.BookChapterCounts["JHN"] != 2 {
		t.Fatalf("unexpected bible summary: %+v", resp.Bible)
	}
}
