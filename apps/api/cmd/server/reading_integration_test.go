package main

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/users"
)

func TestReadingSessionsEndToEndMemoryRouter(t *testing.T) {
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))
	router := newRouter(logger, config.Config{
		Port:               "8080",
		AppEnv:             "development",
		GCPProjectID:       "bookself-local",
		AuthMode:           "dev",
		StorageBackend:     "memory",
		CORSAllowedOrigins: []string{"http://localhost:3000"},
	})

	uid := "user-reading-e2e"

	bookRec := doReq(t, router, http.MethodPost, "/v1/books", uid, `{"title":"As Confissões","author":"Agostinho","totalPages":200,"currentPage":10,"status":"in_progress"}`)
	if bookRec.Code != http.StatusCreated {
		t.Fatalf("create book: %d %s", bookRec.Code, bookRec.Body.String())
	}
	var book catalog.BookItem
	_ = json.NewDecoder(bookRec.Body).Decode(&book)

	// Record a confirmed progress advance (+190 pages -> completes book!)
	sessRec := doReq(t, router, http.MethodPost, "/v1/reading/sessions", uid,
		`{"bookId":"`+book.ID+`","kind":"reading","source":"progress_advance","toPage":200,"durationMinutes":60}`,
	)
	if sessRec.Code != http.StatusCreated {
		t.Fatalf("create session: %d %s", sessRec.Code, sessRec.Body.String())
	}
	var sessRes reading.CreateSessionResult
	_ = json.NewDecoder(sessRec.Body).Decode(&sessRes)
	if sessRes.Session.Amount != 190 || !sessRes.Session.CompletedBook {
		t.Fatalf("unexpected session result: %+v", sessRes.Session)
	}
	if sessRes.Book.Status != catalog.StatusCompleted || sessRes.Book.Details.CurrentPage != 200 {
		t.Fatalf("book not completed atomically: %+v", sessRes.Book)
	}

	// Dashboard summary reflects updated book progress
	dashRec := doReq(t, router, http.MethodGet, "/v1/dashboard/summary", uid, "")
	if dashRec.Code != http.StatusOK {
		t.Fatalf("dashboard summary: %d", dashRec.Code)
	}
	var dash users.DashboardSummary
	_ = json.NewDecoder(dashRec.Body).Decode(&dash)
	if dash.Books.Completed != 1 || dash.Books.PagesReadTotal != 200 {
		t.Fatalf("unexpected dashboard books summary: %+v", dash.Books)
	}

	// Upsert books_completed goal and verify goal progress == 1/1 achieved
	goalRec := doReq(t, router, http.MethodPut, "/v1/reading/goal", uid, `{"metric":"books_completed","period":"monthly","target":1,"active":true}`)
	if goalRec.Code != http.StatusOK {
		t.Fatalf("upsert goal: %d", goalRec.Code)
	}

	sumRec := doReq(t, router, http.MethodGet, "/v1/reading/summary", uid, "")
	if sumRec.Code != http.StatusOK {
		t.Fatalf("reading summary: %d", sumRec.Code)
	}
	var sum reading.SummaryResponse
	_ = json.NewDecoder(sumRec.Body).Decode(&sum)
	if sum.Goal == nil || !sum.Goal.Achieved || sum.Goal.Current != 1 {
		t.Fatalf("expected achieved goal in summary, got %+v", sum.Goal)
	}
}
