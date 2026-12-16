package users

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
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

	readingRepo := reading.NewMemoryRepository()
	readingRepo.SetBookStore(&testReadingBookStore{books: booksRepo})
	readingRepo.SetTimezoneReader(bibleRepo)
	booksList, err := booksRepo.List(ctx, uid, books.ListParams{Limit: 1})
	if err != nil || len(booksList.Items) == 0 {
		t.Fatalf("list books for reading session: %v", err)
	}
	delta := 10
	if _, err := readingRepo.CreateSession(ctx, uid, reading.CreateSessionInput{
		BookID:     booksList.Items[0].ID,
		Kind:       reading.KindReading,
		Source:     reading.SourceManual,
		PagesDelta: &delta,
		Note:       "A humildade não é pensar menos de si mesmo.",
	}); err != nil {
		t.Fatalf("create reading session: %v", err)
	}

	handler := NewHandlerWithSummaryReader(
		booksRepo,
		bibleRepo,
		NewCompositeSummaryReader(booksRepo, bibleRepo, mediaRepo, readingRepo),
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
		resp.Books.PagesReadTotal != expectedPages+delta {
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
	if resp.Reading.CurrentStreakDays != 1 || resp.Reading.LongestStreakDays != 1 ||
		resp.Reading.WeeklyPagesRead != 10 || len(resp.Reading.RecentActivity) != 1 ||
		resp.Reading.FeaturedQuote == nil || resp.Reading.FeaturedQuote.Text != "A humildade não é pensar menos de si mesmo." {
		t.Fatalf("unexpected reading summary: %+v", resp.Reading)
	}
}

type fakeAuthAdmin struct {
	updatedNames map[string]string
	deletedUIDs  []string
	failDelete   bool
}

func (f *fakeAuthAdmin) UpdateDisplayName(_ context.Context, uid, displayName string) error {
	if f.updatedNames == nil {
		f.updatedNames = make(map[string]string)
	}
	f.updatedNames[uid] = displayName
	return nil
}

func (f *fakeAuthAdmin) DeleteUser(_ context.Context, uid string) error {
	if f.failDelete {
		return errors.New("transient auth error")
	}
	f.deletedUIDs = append(f.deletedUIDs, uid)
	return nil
}

type testReadingBookStore struct {
	books *books.MemoryRepository
}

func (s *testReadingBookStore) GetByID(ctx context.Context, uid, bookID string) (catalog.BookItem, error) {
	return s.books.GetByID(ctx, uid, bookID)
}

func (s *testReadingBookStore) ApplyProgressUpdate(
	uid, bookID string,
	mutate func(catalog.BookItem) (catalog.BookItem, error),
) (catalog.BookItem, error) {
	return s.books.ApplyProgressUpdate(uid, bookID, mutate)
}

func TestProfilePreferencesExportAndDeletion(t *testing.T) {
	ctx := t.Context()
	now := time.Date(2026, 12, 7, 15, 0, 0, 0, time.UTC)

	booksRepo := books.NewMemoryRepository()
	bibleRepo := bible.NewMemoryRepository()
	mediaRepo := catalog.NewMemoryRepository()
	collectionsRepo := collections.NewMemoryRepository()
	readingRepo := reading.NewMemoryRepository()
	readingRepo.SetBookStore(&testReadingBookStore{books: booksRepo})
	readingRepo.SetTimezoneReader(bibleRepo)
	authAdmin := &fakeAuthAdmin{}

	handler := NewHandlerWithDependencies(HandlerDeps{
		BooksRepo:       booksRepo,
		BibleRepo:       bibleRepo,
		CatalogRepo:     mediaRepo,
		CollectionsRepo: collectionsRepo,
		ReadingRepo:     readingRepo,
		AuthAdmin:       authAdmin,
		Now:             func() time.Time { return now },
		ReauthMaxAge:    5 * time.Minute,
	})

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/me", handler.Me)
	mux.HandleFunc("PATCH /v1/me", handler.UpdateProfile)
	mux.HandleFunc("GET /v1/me/export", handler.ExportAccount)
	mux.HandleFunc("DELETE /v1/me", handler.DeleteAccount)

	call := func(method, path string, identity httpapi.AuthIdentity, body string, idempKey string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req = req.WithContext(httpapi.WithAuthIdentity(req.Context(), identity))
		if idempKey != "" {
			req = req.WithContext(httpapi.WithIdempotencyKey(req.Context(), idempKey))
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	userA := httpapi.AuthIdentity{
		UID:           "user-a",
		Email:         "alice@example.com",
		EmailVerified: true,
		DisplayName:   "Alice",
		Provider:      "password",
		AuthTime:      now.Add(-1 * time.Minute),
	}
	userB := httpapi.AuthIdentity{
		UID:           "user-b",
		Email:         "bob@example.com",
		EmailVerified: true,
		DisplayName:   "Bob",
		Provider:      "google.com",
		AuthTime:      now.Add(-1 * time.Minute),
	}

	// 1. Real profile from verified claims without synthetic defaults
	getRec := call(http.MethodGet, "/v1/me", userA, "", "")
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/me status = %d: %s", getRec.Code, getRec.Body.String())
	}
	var profile UserProfile
	if err := json.NewDecoder(getRec.Body).Decode(&profile); err != nil {
		t.Fatalf("decode profile: %v", err)
	}
	if profile.Email != "alice@example.com" || !profile.EmailVerified || profile.AuthProvider != "password" ||
		profile.DisplayName != "Alice" || profile.Preferences.BibleTranslation != "ARC" ||
		profile.Preferences.ComfortableReading || !profile.Preferences.ShowHomeStreak ||
		profile.Preferences.DailyBibleReminderEnabled || profile.Preferences.DailyBibleReminderTime != "08:00" ||
		profile.Preferences.WeeklyGoalsSummaryEnabled || profile.Preferences.WeeklyGoalsSummaryDay != 0 ||
		profile.Preferences.WeeklyGoalsSummaryTime != "19:00" {
		t.Fatalf("unexpected initial profile: %+v", profile)
	}
	if strings.Contains(profile.Email, "local.bookself.dev") {
		t.Fatalf("unexpected synthetic email: %s", profile.Email)
	}

	// 2. Reject invalid preference or unknown field
	for _, badBody := range []string{
		`{}`,
		`{"preferences":{}}`,
		`{"preferences":{"bibleTranslation":"KJV"}}`,
		`{"preferences":{"theme":"neon"}}`,
		`{"preferences":{"dailyBibleReminderTime":"25:00"}}`,
		`{"preferences":{"dailyBibleReminderTime":"8:00"}}`,
		`{"preferences":{"dailyBibleReminderTime":"bad"}}`,
		`{"preferences":{"weeklyGoalsSummaryTime":"19:99"}}`,
		`{"preferences":{"weeklyGoalsSummaryDay":-1}}`,
		`{"preferences":{"weeklyGoalsSummaryDay":7}}`,
		`{"unknownField":"x"}`,
		`{"timezone":null}`,
	} {
		rec := call(http.MethodPatch, "/v1/me", userA, badBody, "")
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("PATCH %s status = %d, want 400: %s", badBody, rec.Code, rec.Body.String())
		}
	}

	// 3. Partial profile + preferences update with idempotency
	comfortOnlyRec := call(http.MethodPatch, "/v1/me", userA, `{"preferences":{"comfortableReading":true}}`, "")
	if comfortOnlyRec.Code != http.StatusOK {
		t.Fatalf("PATCH comfortableReading status = %d: %s", comfortOnlyRec.Code, comfortOnlyRec.Body.String())
	}
	var comfortOnlyProfile UserProfile
	_ = json.NewDecoder(comfortOnlyRec.Body).Decode(&comfortOnlyProfile)
	if !comfortOnlyProfile.Preferences.ComfortableReading || !comfortOnlyProfile.Preferences.ShowHomeStreak {
		t.Fatalf("partial comfortableReading update should keep showHomeStreak=true: %+v", comfortOnlyProfile.Preferences)
	}

	patchBody := `{"displayName":"Alice Gomes","timezone":"America/Recife","preferences":{"theme":"dark","locale":"en-US","bibleTranslation":"NVI","showHomeStreak":false,"dailyBibleReminderEnabled":true,"dailyBibleReminderTime":"07:30","weeklyGoalsSummaryEnabled":true,"weeklyGoalsSummaryDay":5,"weeklyGoalsSummaryTime":"20:15"}}`
	patchRec := call(http.MethodPatch, "/v1/me", userA, patchBody, "profile-upd-1")
	if patchRec.Code != http.StatusOK {
		t.Fatalf("PATCH /v1/me status = %d: %s", patchRec.Code, patchRec.Body.String())
	}
	var updated UserProfile
	_ = json.NewDecoder(patchRec.Body).Decode(&updated)
	if updated.DisplayName != "Alice Gomes" || updated.Timezone != "America/Recife" ||
		updated.Preferences.Theme != "dark" || updated.Preferences.Locale != "en-US" ||
		updated.Preferences.BibleTranslation != "NVI" ||
		!updated.Preferences.ComfortableReading || updated.Preferences.ShowHomeStreak ||
		!updated.Preferences.DailyBibleReminderEnabled || updated.Preferences.DailyBibleReminderTime != "07:30" ||
		!updated.Preferences.WeeklyGoalsSummaryEnabled || updated.Preferences.WeeklyGoalsSummaryDay != 5 ||
		updated.Preferences.WeeklyGoalsSummaryTime != "20:15" {
		t.Fatalf("unexpected updated profile: %+v", updated)
	}
	if authAdmin.updatedNames["user-a"] != "Alice Gomes" {
		t.Fatalf("expected authAdmin displayName sync, got %+v", authAdmin.updatedNames)
	}

	conflictRec := call(http.MethodPatch, "/v1/me", userA, `{"displayName":"Outro"}`, "profile-upd-1")
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 idempotency conflict, got %d", conflictRec.Code)
	}

	// Clear displayName explicitly with null and verify it stays empty instead of reverting to JWT name
	clearRec := call(http.MethodPatch, "/v1/me", userA, `{"displayName":null}`, "")
	if clearRec.Code != http.StatusOK {
		t.Fatalf("clear displayName status = %d: %s", clearRec.Code, clearRec.Body.String())
	}
	afterClear := call(http.MethodGet, "/v1/me", userA, "", "")
	var cleared UserProfile
	_ = json.NewDecoder(afterClear.Body).Decode(&cleared)
	if cleared.DisplayName != "" || cleared.Preferences.ShowHomeStreak || !cleared.Preferences.ComfortableReading {
		t.Fatalf("expected cleared displayName and preserved preferences, got %+v", cleared)
	}

	// 4. Seed data for both User A and User B, then verify export isolation
	bookA, err := booksRepo.Create(ctx, userA.UID, books.CreateInput{
		Title:       "Livro da Alice",
		Author:      "Autor A",
		TotalPages:  300,
		CurrentPage: 50,
		Status:      catalog.StatusInProgress,
		Format:      catalog.FormatPhysical,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := booksRepo.Create(ctx, userB.UID, books.CreateInput{
		Title:      "Livro Secreto do Bob",
		Author:     "Autor B",
		TotalPages: 200,
		Status:     catalog.StatusPlanned,
		Format:     catalog.FormatEbook,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := mediaRepo.Create(ctx, userA.UID, catalog.CreateMediaInput{
		Title:  "Filme A",
		Type:   catalog.MediaTypeMovie,
		Status: catalog.StatusCompleted,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := collectionsRepo.Create(ctx, userA.UID, collections.CreateInput{
		Name: "Estante A",
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := readingRepo.CreateSession(ctx, userA.UID, reading.CreateSessionInput{
		BookID:     bookA.ID,
		Kind:       reading.KindReading,
		Source:     reading.SourceManual,
		PagesDelta: intPtr(20),
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := readingRepo.UpsertGoal(ctx, userA.UID, reading.UpsertGoalInput{
		Metric: reading.MetricPages,
		Period: reading.PeriodWeekly,
		Target: 150,
		Active: true,
	}); err != nil {
		t.Fatal(err)
	}
	planA, err := bibleRepo.CreatePlan(ctx, userA.UID, "Plano Alice", bible.PlanTypeSequential, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := bibleRepo.ToggleChapters(ctx, userA.UID, planA.ID, "GEN", []int{1, 2}, true); err != nil {
		t.Fatal(err)
	}

	exportRec := call(http.MethodGet, "/v1/me/export", userA, "", "")
	if exportRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/me/export status = %d: %s", exportRec.Code, exportRec.Body.String())
	}
	if exportRec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store, got %q", exportRec.Header().Get("Cache-Control"))
	}
	if strings.Contains(exportRec.Body.String(), "Livro Secreto do Bob") {
		t.Fatalf("export leaked user B data")
	}
	var exported AccountExport
	if err := json.NewDecoder(exportRec.Body).Decode(&exported); err != nil {
		t.Fatalf("decode export: %v", err)
	}
	if exported.SchemaVersion != AccountExportSchemaVersion ||
		exported.Counts.Books != 1 || exported.Counts.MediaItems != 1 ||
		exported.Counts.Collections != 1 || exported.Counts.ReadingSessions != 1 ||
		exported.Counts.BiblePlans != 1 || exported.Counts.BibleActivityMonths == 0 ||
		exported.Account.ReadingGoal == nil || exported.Account.ActiveBiblePlanID == nil ||
		!exported.Account.Preferences.ComfortableReading ||
		exported.Account.Preferences.ShowHomeStreak ||
		!exported.Account.Preferences.DailyBibleReminderEnabled ||
		exported.Account.Preferences.DailyBibleReminderTime != "07:30" ||
		!exported.Account.Preferences.WeeklyGoalsSummaryEnabled ||
		exported.Account.Preferences.WeeklyGoalsSummaryDay != 5 ||
		exported.Account.Preferences.WeeklyGoalsSummaryTime != "20:15" {
		t.Fatalf("unexpected export payload: %+v / %+v", exported.Counts, exported.Account.Preferences)
	}

	// 5. Account deletion guardrails: bad confirmation, stale auth_time, retry after transient auth error
	badConfirm := call(http.MethodDelete, "/v1/me", userA, `{"confirmation":"apagar"}`, "")
	if badConfirm.Code != http.StatusBadRequest {
		t.Fatalf("bad confirmation status = %d, want 400", badConfirm.Code)
	}

	staleUserA := userA
	staleUserA.AuthTime = now.Add(-10 * time.Minute)
	staleRec := call(http.MethodDelete, "/v1/me", staleUserA, `{"confirmation":"EXCLUIR"}`, "")
	if staleRec.Code != http.StatusForbidden || !strings.Contains(staleRec.Body.String(), "reauthentication_required") {
		t.Fatalf("expected 403 reauthentication_required, got %d: %s", staleRec.Code, staleRec.Body.String())
	}

	authAdmin.failDelete = true
	retryFailRec := call(http.MethodDelete, "/v1/me", userA, `{"confirmation":"EXCLUIR"}`, "")
	if retryFailRec.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 on auth delete failure, got %d", retryFailRec.Code)
	}

	// Retry succeeds idempotently and verifies User B remains untouched
	authAdmin.failDelete = false
	delRec := call(http.MethodDelete, "/v1/me", userA, `{"confirmation":"EXCLUIR"}`, "")
	if delRec.Code != http.StatusOK {
		t.Fatalf("retry DELETE /v1/me status = %d: %s", delRec.Code, delRec.Body.String())
	}
	var delResp AccountDeletionResponse
	if err := json.NewDecoder(delRec.Body).Decode(&delResp); err != nil {
		t.Fatalf("decode delete response: %v", err)
	}
	if !delResp.Deleted || !delResp.AuthDeleted || !delResp.VerifiedEmpty {
		t.Fatalf("unexpected delete response: %+v", delResp)
	}
	if len(authAdmin.deletedUIDs) != 1 || authAdmin.deletedUIDs[0] != userA.UID {
		t.Fatalf("unexpected deletedUIDs: %+v", authAdmin.deletedUIDs)
	}

	// Verify User A's books/plans are empty and User B's book is intact
	userABooks, err := booksRepo.List(ctx, userA.UID, books.ListParams{Limit: 10})
	if err != nil || len(userABooks.Items) != 0 {
		t.Fatalf("expected 0 books for deleted user A, got %d (err=%v)", len(userABooks.Items), err)
	}
	userBBooks, err := booksRepo.List(ctx, userB.UID, books.ListParams{Limit: 10})
	if err != nil || len(userBBooks.Items) != 1 || userBBooks.Items[0].Title != "Livro Secreto do Bob" {
		t.Fatalf("expected user B book intact, got %+v (err=%v)", userBBooks.Items, err)
	}
}

func TestDecodeFirestorePreferencesLegacyDefaults(t *testing.T) {
	legacy := decodeFirestorePreferences(&fsUserPreferences{
		Theme:            "dark",
		Locale:           "pt-BR",
		BibleTranslation: "NVI",
	})
	if !legacy.ShowHomeStreak || legacy.ComfortableReading ||
		legacy.DailyBibleReminderEnabled || legacy.DailyBibleReminderTime != "08:00" ||
		legacy.WeeklyGoalsSummaryEnabled || legacy.WeeklyGoalsSummaryDay != 0 ||
		legacy.WeeklyGoalsSummaryTime != "19:00" {
		t.Fatalf("expected legacy Firestore preferences to preserve ShowHomeStreak=true and defaults, got %+v", legacy)
	}

	falseVal := false
	trueVal := true
	day := 6
	explicit := decodeFirestorePreferences(&fsUserPreferences{
		Theme:                     "light",
		Locale:                    "en-US",
		BibleTranslation:          "ARC",
		ComfortableReading:        &trueVal,
		ShowHomeStreak:            &falseVal,
		DailyBibleReminderEnabled: &trueVal,
		DailyBibleReminderTime:    "06:45",
		WeeklyGoalsSummaryEnabled: &trueVal,
		WeeklyGoalsSummaryDay:     &day,
		WeeklyGoalsSummaryTime:    "21:30",
	})
	if !explicit.ComfortableReading || explicit.ShowHomeStreak ||
		!explicit.DailyBibleReminderEnabled || explicit.DailyBibleReminderTime != "06:45" ||
		!explicit.WeeklyGoalsSummaryEnabled || explicit.WeeklyGoalsSummaryDay != 6 ||
		explicit.WeeklyGoalsSummaryTime != "21:30" {
		t.Fatalf("unexpected explicit Firestore preferences decode: %+v", explicit)
	}
}

func intPtr(v int) *int {
	return &v
}
