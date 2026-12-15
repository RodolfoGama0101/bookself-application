package reading

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

type stubBookStore struct {
	mu    sync.Mutex
	books map[string]map[string]catalog.BookItem
}

func newStubBookStore() *stubBookStore {
	return &stubBookStore{
		books: make(map[string]map[string]catalog.BookItem),
	}
}

func (s *stubBookStore) seed(uid string, book catalog.BookItem) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.books[uid] == nil {
		s.books[uid] = make(map[string]catalog.BookItem)
	}
	s.books[uid][book.ID] = book
}

func (s *stubBookStore) GetByID(_ context.Context, uid, bookID string) (catalog.BookItem, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	item, ok := s.books[uid][bookID]
	if !ok {
		return catalog.BookItem{}, ErrBookNotFound
	}
	return item, nil
}

func (s *stubBookStore) ApplyProgressUpdate(
	uid, bookID string,
	mutate func(catalog.BookItem) (catalog.BookItem, error),
) (catalog.BookItem, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	item, ok := s.books[uid][bookID]
	if !ok {
		return catalog.BookItem{}, ErrBookNotFound
	}
	next, err := mutate(item)
	if err != nil {
		return catalog.BookItem{}, err
	}
	s.books[uid][bookID] = next
	return next, nil
}

type stubTimezoneReader struct {
	tz string
}

func (s stubTimezoneReader) UserTimezone(_ context.Context, _ string) (string, error) {
	return s.tz, nil
}

func newTestRouter(t *testing.T) (http.Handler, *MemoryRepository, *stubBookStore) {
	t.Helper()
	repo := NewMemoryRepository()
	fixedNow := time.Date(2026, 12, 7, 15, 0, 0, 0, time.UTC)
	repo.SetNowFunc(func() time.Time { return fixedNow })

	bookStore := newStubBookStore()
	bookStore.seed("user-a", catalog.BookItem{
		ID:     "book-1",
		Type:   catalog.MediaTypeBook,
		Title:  "Confissões",
		Status: catalog.StatusInProgress,
		Details: catalog.BookDetails{
			Author:      "Agostinho",
			TotalPages:  300,
			CurrentPage: 50,
			Format:      catalog.FormatPhysical,
		},
	})
	bookStore.seed("user-a", catalog.BookItem{
		ID:     "book-2",
		Type:   catalog.MediaTypeBook,
		Title:  "Cristianismo Puro e Simples",
		Status: catalog.StatusCompleted,
		Details: catalog.BookDetails{
			Author:      "C. S. Lewis",
			TotalPages:  200,
			CurrentPage: 200,
			Format:      catalog.FormatEbook,
		},
	})
	bookStore.seed("user-b", catalog.BookItem{
		ID:     "book-b",
		Type:   catalog.MediaTypeBook,
		Title:  "Outro Livro",
		Status: catalog.StatusPlanned,
		Details: catalog.BookDetails{
			Author:      "Autor B",
			TotalPages:  100,
			CurrentPage: 0,
			Format:      catalog.FormatPhysical,
		},
	})

	repo.SetBookStore(bookStore)
	repo.SetTimezoneReader(stubTimezoneReader{tz: "America/Sao_Paulo"})

	h := NewHandler(repo)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/reading/sessions", h.ListSessions)
	mux.HandleFunc("POST /v1/reading/sessions", h.CreateSession)
	mux.HandleFunc("DELETE /v1/reading/sessions/{sessionId}", h.DeleteSession)
	mux.HandleFunc("GET /v1/reading/summary", h.GetSummary)
	mux.HandleFunc("GET /v1/reading/goal", h.GetGoal)
	mux.HandleFunc("PUT /v1/reading/goal", h.UpsertGoal)

	verifier := httpapi.DevTokenVerifier{AllowDevTokens: true}
	return httpapi.Auth(verifier)(httpapi.IdempotencyKey()(mux)), repo, bookStore
}

func doTestReq(
	t *testing.T,
	router http.Handler,
	method, target, uid, body, idempKey string,
) *httptest.ResponseRecorder {
	t.Helper()
	var reader io.Reader
	if body != "" {
		reader = bytes.NewBufferString(body)
	}
	req := httptest.NewRequest(method, target, reader)
	req.Header.Set("Authorization", "Bearer dev:"+uid)
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if idempKey != "" {
		req.Header.Set("Idempotency-Key", idempKey)
	}
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	return rec
}

func TestReadingSessionsLifecycleCorrectionRereadEditionAndIdempotency(t *testing.T) {
	router, _, _ := newTestRouter(t)
	uid := "user-a"

	// 1. Two sessions on the same day with Idempotency-Key replay check
	rec1 := doTestReq(t, router, http.MethodPost, "/v1/reading/sessions", uid,
		`{"bookId":"book-1","kind":"reading","source":"progress_advance","pagesDelta":20,"durationMinutes":25,"loggedDate":"2026-12-07","note":"Manhã"}`,
		"sess-op-1",
	)
	if rec1.Code != http.StatusCreated {
		t.Fatalf("create session 1 = %d %s", rec1.Code, rec1.Body.String())
	}
	var res1 CreateSessionResult
	_ = json.NewDecoder(rec1.Body).Decode(&res1)
	if res1.Session.Amount != 20 || res1.Session.FromPage != 50 || res1.Session.ToPage != 70 {
		t.Fatalf("unexpected session 1: %+v", res1.Session)
	}
	if res1.Book.Details.CurrentPage != 70 {
		t.Fatalf("book currentPage = %d, want 70", res1.Book.Details.CurrentPage)
	}

	// Replay with identical key and payload must return same session and NOT advance book to 90
	recReplay := doTestReq(t, router, http.MethodPost, "/v1/reading/sessions", uid,
		`{"bookId":"book-1","kind":"reading","source":"progress_advance","pagesDelta":20,"durationMinutes":25,"loggedDate":"2026-12-07","note":"Manhã"}`,
		"sess-op-1",
	)
	if recReplay.Code != http.StatusCreated {
		t.Fatalf("replay session 1 = %d", recReplay.Code)
	}
	var resReplay CreateSessionResult
	_ = json.NewDecoder(recReplay.Body).Decode(&resReplay)
	if resReplay.Session.ID != res1.Session.ID || resReplay.Book.Details.CurrentPage != 70 {
		t.Fatalf("idempotency replay failed: %+v", resReplay)
	}

	// Reusing key with different payload returns 409 conflict
	recConflict := doTestReq(t, router, http.MethodPost, "/v1/reading/sessions", uid,
		`{"bookId":"book-1","kind":"reading","pagesDelta":10,"loggedDate":"2026-12-07"}`,
		"sess-op-1",
	)
	if recConflict.Code != http.StatusConflict {
		t.Fatalf("idempotency conflict status = %d, want 409", recConflict.Code)
	}

	// Second session on the same day (2026-12-07)
	rec2 := doTestReq(t, router, http.MethodPost, "/v1/reading/sessions", uid,
		`{"bookId":"book-1","kind":"reading","source":"manual","toPage":100,"durationMinutes":30,"loggedDate":"2026-12-07","note":"Noite"}`,
		"sess-op-2",
	)
	if rec2.Code != http.StatusCreated {
		t.Fatalf("create session 2 = %d %s", rec2.Code, rec2.Body.String())
	}
	var res2 CreateSessionResult
	_ = json.NewDecoder(rec2.Body).Decode(&res2)
	if res2.Session.Amount != 30 || res2.Book.Details.CurrentPage != 100 {
		t.Fatalf("unexpected session 2: %+v book=%+v", res2.Session, res2.Book.Details)
	}

	// 2. Negative page correction (100 -> 85, amount = -15)
	recCorr := doTestReq(t, router, http.MethodPost, "/v1/reading/sessions", uid,
		`{"bookId":"book-1","kind":"correction","toPage":85,"loggedDate":"2026-12-07","note":"Número errado"}`,
		"sess-op-3",
	)
	if recCorr.Code != http.StatusCreated {
		t.Fatalf("correction = %d %s", recCorr.Code, recCorr.Body.String())
	}
	var resCorr CreateSessionResult
	_ = json.NewDecoder(recCorr.Body).Decode(&resCorr)
	if resCorr.Session.Amount != -15 || resCorr.Book.Details.CurrentPage != 85 {
		t.Fatalf("unexpected correction: %+v book=%+v", resCorr.Session, resCorr.Book.Details)
	}

	// 3. Edition change (300 -> 360 total pages, currentPage 85 -> 95, amount must be 0)
	recEd := doTestReq(t, router, http.MethodPost, "/v1/reading/sessions", uid,
		`{"bookId":"book-1","kind":"edition_change","toTotalPages":360,"toPage":95,"loggedDate":"2026-12-07"}`,
		"sess-op-4",
	)
	if recEd.Code != http.StatusCreated {
		t.Fatalf("edition_change = %d %s", recEd.Code, recEd.Body.String())
	}
	var resEd CreateSessionResult
	_ = json.NewDecoder(recEd.Body).Decode(&resEd)
	if resEd.Session.Amount != 0 || resEd.Book.Details.TotalPages != 360 || resEd.Book.Details.CurrentPage != 95 {
		t.Fatalf("unexpected edition_change: %+v book=%+v", resEd.Session, resEd.Book.Details)
	}

	// 4. Reread on completed book-2 (starts from 0 by default -> toPage 40 -> status becomes in_progress)
	recReread := doTestReq(t, router, http.MethodPost, "/v1/reading/sessions", uid,
		`{"bookId":"book-2","kind":"reread","toPage":40,"loggedDate":"2026-12-06"}`,
		"sess-op-5",
	)
	if recReread.Code != http.StatusCreated {
		t.Fatalf("reread = %d %s", recReread.Code, recReread.Body.String())
	}
	var resReread CreateSessionResult
	_ = json.NewDecoder(recReread.Body).Decode(&resReread)
	if resReread.Session.FromPage != 0 || resReread.Session.Amount != 40 || resReread.Book.Status != catalog.StatusInProgress {
		t.Fatalf("unexpected reread: %+v book=%+v", resReread.Session, resReread.Book)
	}

	// 5. Upsert goal and verify summary totals (20+30-15+0+40 = 75 pages; 3 sessions; 1 correction; 1 edition_change)
	goalRec := doTestReq(t, router, http.MethodPut, "/v1/reading/goal", uid,
		`{"metric":"pages","period":"weekly","target":100,"active":true}`,
		"goal-op-1",
	)
	if goalRec.Code != http.StatusOK {
		t.Fatalf("upsert goal = %d %s", goalRec.Code, goalRec.Body.String())
	}

	sumRec := doTestReq(t, router, http.MethodGet, "/v1/reading/summary?from=2026-12-01&to=2026-12-07", uid, "", "")
	if sumRec.Code != http.StatusOK {
		t.Fatalf("summary = %d %s", sumRec.Code, sumRec.Body.String())
	}
	var sum SummaryResponse
	_ = json.NewDecoder(sumRec.Body).Decode(&sum)
	if sum.Period.PagesRead != 75 || sum.Period.SessionsCount != 3 || sum.Period.CorrectionsCount != 1 || sum.Period.EditionChangesCount != 1 {
		t.Fatalf("unexpected summary period: %+v", sum.Period)
	}
	if sum.Goal == nil || sum.Goal.Current != 35 { // weekly window starts Monday 2026-12-07: 20+30-15+0 = 35
		t.Fatalf("unexpected weekly goal progress: %+v", sum.Goal)
	}

	// 6. Paginated list with cursor and account isolation check
	page1Rec := doTestReq(t, router, http.MethodGet, "/v1/reading/sessions?limit=2", uid, "", "")
	if page1Rec.Code != http.StatusOK {
		t.Fatalf("list page 1 = %d", page1Rec.Code)
	}
	var page1 ListSessionsResult
	_ = json.NewDecoder(page1Rec.Body).Decode(&page1)
	if len(page1.Items) != 2 || page1.NextCursor == nil {
		t.Fatalf("page 1 = %+v, want 2 items and cursor", page1)
	}

	// Mismatched filter with cursor must return 400 invalid_cursor
	mismatchRec := doTestReq(t, router, http.MethodGet, "/v1/reading/sessions?bookId=book-1&cursor="+*page1.NextCursor, uid, "", "")
	if mismatchRec.Code != http.StatusBadRequest {
		t.Fatalf("mismatched cursor = %d, want 400", mismatchRec.Code)
	}

	// User B cannot see User A's sessions
	otherListRec := doTestReq(t, router, http.MethodGet, "/v1/reading/sessions", "user-b", "", "")
	var otherList ListSessionsResult
	_ = json.NewDecoder(otherListRec.Body).Decode(&otherList)
	if len(otherList.Items) != 0 {
		t.Fatalf("user-b saw sessions: %+v", otherList.Items)
	}

	// 7. Delete edition_change session with revertProgress=true restores totalPages=300 and currentPage=85
	delRec := doTestReq(t, router, http.MethodDelete, "/v1/reading/sessions/"+resEd.Session.ID+"?revertProgress=true", uid, "", "del-ed-1")
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete session = %d %s", delRec.Code, delRec.Body.String())
	}
}

func TestCreateReadingSessionTimerSource(t *testing.T) {
	tests := []struct {
		name       string
		body       string
		idempKey   string
		wantStatus int
		wantSource SessionSource
		wantMins   int
	}{
		{
			name:       "timer source persists duration and pages",
			body:       `{"bookId":"book-1","kind":"reading","source":"timer","pagesDelta":18,"durationMinutes":25,"loggedDate":"2026-12-07","note":"Pomodoro"}`,
			idempKey:   "timer-op-1",
			wantStatus: http.StatusCreated,
			wantSource: SourceTimer,
			wantMins:   25,
		},
		{
			name:       "invalid source returns bad request",
			body:       `{"bookId":"book-1","kind":"reading","source":"invalid","pagesDelta":10}`,
			idempKey:   "timer-op-invalid",
			wantStatus: http.StatusBadRequest,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			router, _, _ := newTestRouter(t)
			rec := doTestReq(t, router, http.MethodPost, "/v1/reading/sessions", "user-a", tc.body, tc.idempKey)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tc.wantStatus, rec.Body.String())
			}
			if tc.wantStatus == http.StatusCreated {
				var res CreateSessionResult
				if err := json.NewDecoder(rec.Body).Decode(&res); err != nil {
					t.Fatalf("decode response: %v", err)
				}
				if res.Session.Source != tc.wantSource {
					t.Fatalf("source = %q, want %q", res.Session.Source, tc.wantSource)
				}
				if res.Session.DurationMinutes == nil || *res.Session.DurationMinutes != tc.wantMins {
					t.Fatalf("durationMinutes = %v, want %d", res.Session.DurationMinutes, tc.wantMins)
				}
			}
		})
	}
}
