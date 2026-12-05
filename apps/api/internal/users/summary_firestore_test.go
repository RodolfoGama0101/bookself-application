package users

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestFirestoreDashboardSummarySingleReadOver50Items(t *testing.T) {
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}

	ctx := context.Background()
	client, err := firestore.NewClient(ctx, "bookself-local")
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	defer func() { _ = client.Close() }()

	booksRepo := books.NewFirestoreRepository(client)
	bibleRepo := bible.NewFirestoreRepository(client)
	mediaRepo := catalog.NewFirestoreRepository(client)
	summaryReader := NewFirestoreSummaryReader(client)
	uid := fmt.Sprintf("test-dashboard-single-read-%d", time.Now().UnixNano())

	const totalBooks = 55
	const totalMedia = 55
	expectedPages := 0
	expectedInProgress := 0
	expectedCompleted := 0
	expectedPlanned := 0

	for i := 0; i < totalBooks; i++ {
		status := catalog.StatusPlanned
		currentPage := 0
		switch i % 3 {
		case 0:
			status = catalog.StatusInProgress
			currentPage = 75
			expectedInProgress++
		case 1:
			status = catalog.StatusCompleted
			currentPage = 240
			expectedCompleted++
		default:
			expectedPlanned++
		}
		expectedPages += currentPage

		if _, err := booksRepo.Create(ctx, uid, books.CreateInput{
			Title:       fmt.Sprintf("Livro Trace %02d", i+1),
			Author:      "Autor Teste",
			Status:      status,
			TotalPages:  240,
			CurrentPage: currentPage,
			Format:      catalog.FormatPhysical,
		}); err != nil {
			t.Fatalf("create book %d: %v", i, err)
		}
	}

	expectedMovies := 0
	expectedSeries := 0
	expectedMusic := 0
	for i := 0; i < totalMedia; i++ {
		var mediaType catalog.MediaType
		switch i % 3 {
		case 0:
			mediaType = catalog.MediaTypeMovie
			expectedMovies++
		case 1:
			mediaType = catalog.MediaTypeSeries
			expectedSeries++
		default:
			mediaType = catalog.MediaTypeMusic
			expectedMusic++
		}
		status := []catalog.MediaStatus{
			catalog.StatusPlanned,
			catalog.StatusInProgress,
			catalog.StatusCompleted,
		}[i%3]
		if _, err := mediaRepo.Create(ctx, uid, catalog.CreateMediaInput{
			Title:  fmt.Sprintf("Midia Trace %02d", i+1),
			Type:   mediaType,
			Status: status,
		}); err != nil {
			t.Fatalf("create media %d: %v", i, err)
		}
	}

	plan, err := bibleRepo.CreatePlan(ctx, uid, "Plano Anual 2026", bible.PlanTypeSequential, nil)
	if err != nil {
		t.Fatalf("create plan: %v", err)
	}
	if _, err := bibleRepo.ToggleChapters(ctx, uid, plan.ID, "OBA", []int{1}, true); err != nil {
		t.Fatalf("toggle OBA: %v", err)
	}
	if _, err := bibleRepo.ToggleChapters(ctx, uid, plan.ID, "JHN", []int{1, 2, 3}, true); err != nil {
		t.Fatalf("toggle JHN: %v", err)
	}

	handler := NewHandlerWithSummaryReader(booksRepo, bibleRepo, summaryReader)
	booksHandler := books.NewHandler(booksRepo)

	summaryReader.ResetReadCount()
	booksRepo.ResetReadCount()

	startSummary := time.Now()
	req := httptest.NewRequest(http.MethodGet, "/v1/dashboard/summary", nil)
	req = req.WithContext(httpapi.WithUserID(req.Context(), uid))
	rec := httptest.NewRecorder()
	handler.DashboardSummary(rec, req)
	summaryElapsed := time.Since(startSummary)

	if rec.Code != http.StatusOK {
		t.Fatalf("DashboardSummary status=%d body=%s", rec.Code, rec.Body.String())
	}
	if reads := summaryReader.ReadCount(); reads != 1 {
		t.Fatalf("expected DashboardSummary to perform strictly 1 Firestore read, got %d", reads)
	}

	var gotSummary DashboardSummary
	if err := json.NewDecoder(rec.Body).Decode(&gotSummary); err != nil {
		t.Fatalf("decode summary: %v", err)
	}

	if gotSummary.Books.Total != totalBooks ||
		gotSummary.Books.InProgress != expectedInProgress ||
		gotSummary.Books.Completed != expectedCompleted ||
		gotSummary.Books.Planned != expectedPlanned ||
		gotSummary.Books.PagesReadTotal != expectedPages {
		t.Fatalf("books summary mismatch: got %+v", gotSummary.Books)
	}
	if gotSummary.Media.Total != totalMedia ||
		gotSummary.Media.Movies != expectedMovies ||
		gotSummary.Media.Series != expectedSeries ||
		gotSummary.Media.Music != expectedMusic {
		t.Fatalf("media summary mismatch: got %+v", gotSummary.Media)
	}
	if gotSummary.Bible.ActivePlanID == nil || *gotSummary.Bible.ActivePlanID != plan.ID ||
		gotSummary.Bible.ActivePlanName == nil || *gotSummary.Bible.ActivePlanName != "Plano Anual 2026" ||
		gotSummary.Bible.ChaptersRead != 4 || gotSummary.Bible.CompletedBooks != 1 ||
		gotSummary.Bible.OldTestamentChaptersRead != 1 || gotSummary.Bible.NewTestamentChaptersRead != 3 ||
		gotSummary.Bible.BookChapterCounts["OBA"] != 1 || gotSummary.Bible.BookChapterCounts["JHN"] != 3 ||
		gotSummary.Bible.CurrentStreakDays != 1 || gotSummary.Bible.Today == "" {
		t.Fatalf("bible summary mismatch: got %+v", gotSummary.Bible)
	}
	if gotSummary.Bible.RecentDays[gotSummary.Bible.Today] != 4 {
		t.Fatalf("expected today recentDays=%d, got %+v", 4, gotSummary.Bible.RecentDays)
	}

	startRecent := time.Now()
	recentReq := httptest.NewRequest(http.MethodGet, "/v1/books?status=in_progress&limit=4", nil)
	recentReq = recentReq.WithContext(httpapi.WithUserID(recentReq.Context(), uid))
	recentRec := httptest.NewRecorder()
	booksHandler.List(recentRec, recentReq)
	recentElapsed := time.Since(startRecent)

	if recentRec.Code != http.StatusOK {
		t.Fatalf("recent books status=%d body=%s", recentRec.Code, recentRec.Body.String())
	}
	recentReads := booksRepo.ReadCount()
	if recentReads > 5 {
		t.Fatalf("expected <= 5 Firestore reads for 4 recent in_progress books, got %d", recentReads)
	}

	reconciled, err := ReconcileUserSummary(ctx, uid, booksRepo, bibleRepo, mediaRepo)
	if err != nil {
		t.Fatalf("ReconcileUserSummary failed: %v", err)
	}
	if reconciled.Books != gotSummary.Books || reconciled.Media != gotSummary.Media ||
		reconciled.Bible.ChaptersRead != gotSummary.Bible.ChaptersRead ||
		reconciled.Bible.CompletedBooks != gotSummary.Bible.CompletedBooks {
		t.Fatalf("reconciled mismatch: reconciled=%+v summary=%+v", reconciled, gotSummary)
	}

	t.Logf(
		"TRACE dashboard_summary_reads=%d recent_books_reads=%d total_dashboard_reads=%d summary_latency_ms=%.2f recent_latency_ms=%.2f books_total=%d media_total=%d",
		summaryReader.ReadCount(),
		recentReads,
		summaryReader.ReadCount()+recentReads,
		float64(summaryElapsed.Microseconds())/1000.0,
		float64(recentElapsed.Microseconds())/1000.0,
		gotSummary.Books.Total,
		gotSummary.Media.Total,
	)
}
