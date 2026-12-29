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
		mediaType := []catalog.MediaType{catalog.MediaTypeMovie, catalog.MediaTypeSeries}[i%2]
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
	if resp.Media.Total != 55 || resp.Media.Movies != 28 || resp.Media.Series != 27 {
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

func TestProfilePreferencesExportAndDeletion(t *testing.T) {
	ctx := t.Context()
	now := time.Date(2026, 12, 7, 15, 0, 0, 0, time.UTC)

	booksRepo := books.NewMemoryRepository()
	bibleRepo := bible.NewMemoryRepository()
	mediaRepo := catalog.NewMemoryRepository()
	collectionsRepo := collections.NewMemoryRepository()
	authAdmin := &fakeAuthAdmin{}

	handler := NewHandlerWithDependencies(HandlerDeps{
		BooksRepo:       booksRepo,
		BibleRepo:       bibleRepo,
		CatalogRepo:     mediaRepo,
		CollectionsRepo: collectionsRepo,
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
		profile.Preferences.ReadingAlerts == nil || len(profile.Preferences.ReadingAlerts) != 0 {
		t.Fatalf("unexpected initial profile: %+v", profile)
	}
	if strings.Contains(profile.Email, "local.bookself.dev") {
		t.Fatalf("unexpected synthetic email: %s", profile.Email)
	}

	// 2. Reject invalid preference, reading alert validation errors, or unknown field
	for _, badBody := range []string{
		`{}`,
		`{"preferences":{}}`,
		`{"preferences":{"bibleTranslation":"KJV"}}`,
		`{"preferences":{"theme":"neon"}}`,
		`{"preferences":{"readingAlerts":[{"id":"a1","target":"movie","label":"Inválido","time":"08:00","daysOfWeek":[1],"enabled":true}]}}`,
		`{"preferences":{"readingAlerts":[{"id":"a1","target":"bible","label":"Hora ruim","time":"25:00","daysOfWeek":[1],"enabled":true}]}}`,
		`{"preferences":{"readingAlerts":[{"id":"a1","target":"bible","label":"Sem dias","time":"08:00","daysOfWeek":[],"enabled":true}]}}`,
		`{"preferences":{"readingAlerts":[{"id":"a1","target":"bible","label":"Dias dup","time":"08:00","daysOfWeek":[1,1],"enabled":true}]}}`,
		`{"preferences":{"readingAlerts":[{"id":"a1","target":"bible","label":"Dia inválido","time":"08:00","daysOfWeek":[7],"enabled":true}]}}`,
		`{"preferences":{"readingAlerts":[{"id":"a1","target":"bible","label":"Livro em biblia","time":"08:00","daysOfWeek":[0],"enabled":true,"bookId":"book-1"}]}}`,
		`{"preferences":{"readingAlerts":[{"id":"dup","target":"bible","label":"Um","time":"08:00","daysOfWeek":[1],"enabled":true},{"id":"dup","target":"books","label":"Dois","time":"21:00","daysOfWeek":[2],"enabled":true}]}}`,
		`{"preferences":{"readingAlerts":[{"id":"1","target":"bible","label":"A","time":"08:00","daysOfWeek":[1],"enabled":true},{"id":"2","target":"bible","label":"B","time":"08:00","daysOfWeek":[1],"enabled":true},{"id":"3","target":"bible","label":"C","time":"08:00","daysOfWeek":[1],"enabled":true},{"id":"4","target":"bible","label":"D","time":"08:00","daysOfWeek":[1],"enabled":true},{"id":"5","target":"bible","label":"E","time":"08:00","daysOfWeek":[1],"enabled":true},{"id":"6","target":"bible","label":"F","time":"08:00","daysOfWeek":[1],"enabled":true},{"id":"7","target":"bible","label":"G","time":"08:00","daysOfWeek":[1],"enabled":true}]}}`,
		`{"unknownField":"x"}`,
		`{"timezone":null}`,
	} {
		rec := call(http.MethodPatch, "/v1/me", userA, badBody, "")
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("PATCH %s status = %d, want 400: %s", badBody, rec.Code, rec.Body.String())
		}
	}

	// 3. Partial profile + preferences update with idempotency and readingAlerts
	comfortOnlyRec := call(http.MethodPatch, "/v1/me", userA, `{"preferences":{"comfortableReading":true}}`, "")
	if comfortOnlyRec.Code != http.StatusOK {
		t.Fatalf("PATCH comfortableReading status = %d: %s", comfortOnlyRec.Code, comfortOnlyRec.Body.String())
	}
	var comfortOnlyProfile UserProfile
	_ = json.NewDecoder(comfortOnlyRec.Body).Decode(&comfortOnlyProfile)
	if !comfortOnlyProfile.Preferences.ComfortableReading || !comfortOnlyProfile.Preferences.ShowHomeStreak {
		t.Fatalf("partial comfortableReading update should keep showHomeStreak=true: %+v", comfortOnlyProfile.Preferences)
	}

	patchBody := `{"displayName":"Alice Gomes","timezone":"America/Recife","preferences":{"theme":"dark","locale":"en-US","bibleTranslation":"NVI","showHomeStreak":false,"readingAlerts":[{"id":"bible-morning","target":"bible","label":"Devocional","time":"07:30","daysOfWeek":[5,1,3],"enabled":true,"message":"Ler Salmos"},{"id":"books-night","target":"books","label":"Antes de dormir","time":"21:30","daysOfWeek":[0,1,2,3,4,5,6],"enabled":true,"bookId":"book-123"}]}}`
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
		len(updated.Preferences.ReadingAlerts) != 2 {
		t.Fatalf("unexpected updated profile: %+v", updated)
	}
	firstAlert := updated.Preferences.ReadingAlerts[0]
	if firstAlert.ID != "bible-morning" || firstAlert.Time != "07:30" ||
		len(firstAlert.DaysOfWeek) != 3 || firstAlert.DaysOfWeek[0] != 1 || firstAlert.DaysOfWeek[1] != 3 || firstAlert.DaysOfWeek[2] != 5 ||
		firstAlert.Message == nil || *firstAlert.Message != "Ler Salmos" {
		t.Fatalf("expected sorted normalized first alert, got %+v", firstAlert)
	}
	secondAlert := updated.Preferences.ReadingAlerts[1]
	if secondAlert.ID != "books-night" || secondAlert.Target != "books" ||
		secondAlert.BookID == nil || *secondAlert.BookID != "book-123" {
		t.Fatalf("unexpected second alert: %+v", secondAlert)
	}
	if authAdmin.updatedNames["user-a"] != "Alice Gomes" {
		t.Fatalf("expected authAdmin displayName sync, got %+v", authAdmin.updatedNames)
	}

	conflictRec := call(http.MethodPatch, "/v1/me", userA, `{"displayName":"Outro"}`, "profile-upd-1")
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 idempotency conflict, got %d", conflictRec.Code)
	}

	// Clear displayName explicitly with null and verify alerts stay intact
	clearRec := call(http.MethodPatch, "/v1/me", userA, `{"displayName":null}`, "")
	if clearRec.Code != http.StatusOK {
		t.Fatalf("clear displayName status = %d: %s", clearRec.Code, clearRec.Body.String())
	}
	afterClear := call(http.MethodGet, "/v1/me", userA, "", "")
	var cleared UserProfile
	_ = json.NewDecoder(afterClear.Body).Decode(&cleared)
	if cleared.DisplayName != "" || cleared.Preferences.ShowHomeStreak || !cleared.Preferences.ComfortableReading ||
		len(cleared.Preferences.ReadingAlerts) != 2 {
		t.Fatalf("expected cleared displayName and preserved preferences, got %+v", cleared)
	}

	// 4. Seed data for both User A and User B, then verify export isolation
	if _, err := booksRepo.Create(ctx, userA.UID, books.CreateInput{
		Title:       "Livro da Alice",
		Author:      "Autor A",
		TotalPages:  300,
		CurrentPage: 50,
		Status:      catalog.StatusInProgress,
		Format:      catalog.FormatPhysical,
	}); err != nil {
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
	if exported.SchemaVersion != "1.2.0" ||
		exported.Counts.Books != 1 || exported.Counts.MediaItems != 1 ||
		exported.Counts.Collections != 1 ||
		exported.Counts.BiblePlans != 1 || exported.Counts.BibleActivityMonths == 0 ||
		exported.Account.ActiveBiblePlanID == nil ||
		!exported.Account.Preferences.ComfortableReading ||
		exported.Account.Preferences.ShowHomeStreak ||
		len(exported.Account.Preferences.ReadingAlerts) != 2 {
		t.Fatalf("unexpected export payload: %+v / %+v", exported.Counts, exported.Account.Preferences)
	}

	// Clearing alerts with empty array [] works cleanly
	clearAlertsRec := call(http.MethodPatch, "/v1/me", userA, `{"preferences":{"readingAlerts":[]}}`, "")
	if clearAlertsRec.Code != http.StatusOK {
		t.Fatalf("clear readingAlerts status = %d: %s", clearAlertsRec.Code, clearAlertsRec.Body.String())
	}
	var clearedAlertsProfile UserProfile
	_ = json.NewDecoder(clearAlertsRec.Body).Decode(&clearedAlertsProfile)
	if len(clearedAlertsProfile.Preferences.ReadingAlerts) != 0 {
		t.Fatalf("expected empty readingAlerts, got %+v", clearedAlertsProfile.Preferences.ReadingAlerts)
	}

	// 5. Account deletion guardrails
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

	userABooks, err := booksRepo.List(ctx, userA.UID, books.ListParams{Limit: 10})
	if err != nil || len(userABooks.Items) != 0 {
		t.Fatalf("expected 0 books for deleted user A, got %d (err=%v)", len(userABooks.Items), err)
	}
	userBBooks, err := booksRepo.List(ctx, userB.UID, books.ListParams{Limit: 10})
	if err != nil || len(userBBooks.Items) != 1 || userBBooks.Items[0].Title != "Livro Secreto do Bob" {
		t.Fatalf("expected user B book intact, got %+v (err=%v)", userBBooks.Items, err)
	}
}

func TestDecodeFirestorePreferencesLegacyMigration(t *testing.T) {
	legacy := decodeFirestorePreferences(&fsUserPreferences{
		Theme:            "dark",
		Locale:           "pt-BR",
		BibleTranslation: "NVI",
	})
	if !legacy.ShowHomeStreak || legacy.ComfortableReading || len(legacy.ReadingAlerts) != 0 {
		t.Fatalf("expected legacy Firestore preferences to preserve ShowHomeStreak=true and empty alerts, got %+v", legacy)
	}

	trueVal := true
	falseVal := false
	migrated := decodeFirestorePreferences(&fsUserPreferences{
		Theme:                     "light",
		Locale:                    "pt-BR",
		BibleTranslation:          "ARC",
		ComfortableReading:        &trueVal,
		ShowHomeStreak:            &falseVal,
		DailyBibleReminderEnabled: &trueVal,
		DailyBibleReminderTime:    "06:45",
	})
	if !migrated.ComfortableReading || migrated.ShowHomeStreak || len(migrated.ReadingAlerts) != 1 {
		t.Fatalf("expected 1 migrated reading alert, got %+v", migrated)
	}
	if migrated.ReadingAlerts[0].ID != "legacy-daily-bible" ||
		migrated.ReadingAlerts[0].Target != "bible" ||
		migrated.ReadingAlerts[0].Time != "06:45" ||
		len(migrated.ReadingAlerts[0].DaysOfWeek) != 7 ||
		!migrated.ReadingAlerts[0].Enabled {
		t.Fatalf("unexpected migrated alert: %+v", migrated.ReadingAlerts[0])
	}

	explicitList := []ReadingAlert{
		{
			ID:         "custom-1",
			Target:     "books",
			Label:      "Leitura noturna",
			Time:       "22:00",
			DaysOfWeek: []int{1, 2, 3, 4, 5},
			Enabled:    true,
		},
	}
	explicit := decodeFirestorePreferences(&fsUserPreferences{
		Theme:                     "dark",
		Locale:                    "pt-BR",
		BibleTranslation:          "NVI",
		ReadingAlerts:             &explicitList,
		DailyBibleReminderEnabled: &trueVal,
		DailyBibleReminderTime:    "06:45",
	})
	if len(explicit.ReadingAlerts) != 1 || explicit.ReadingAlerts[0].ID != "custom-1" {
		t.Fatalf("expected explicit readingAlerts to take precedence over legacy fields, got %+v", explicit.ReadingAlerts)
	}
}
