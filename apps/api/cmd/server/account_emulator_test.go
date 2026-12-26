package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
	"firebase.google.com/go/v4/auth"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
	fbplatform "github.com/rodolfo/bookself-aplication/apps/api/internal/platform/firebase"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/users"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type emulatorAuthSession struct {
	IDToken string `json:"idToken"`
	LocalID string `json:"localId"`
	Email   string `json:"email"`
}

func authEmulatorPost(t *testing.T, url string, payload any) (int, []byte) {
	t.Helper()
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	resp, err := http.Post(url, "application/json", bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("POST %s failed: %v", url, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read response %s: %v", url, err)
	}
	return resp.StatusCode, body
}

func fetchLatestOOBCode(t *testing.T, authHost, projectID, email, requestType string) string {
	t.Helper()
	url := fmt.Sprintf("http://%s/emulator/v1/projects/%s/oobCodes", authHost, projectID)
	resp, err := http.Get(url)
	if err != nil {
		t.Fatalf("GET %s failed: %v", url, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET %s status = %d", url, resp.StatusCode)
	}

	var parsed struct {
		OOBCodes []struct {
			Email       string `json:"email"`
			RequestType string `json:"requestType"`
			OOBCode     string `json:"oobCode"`
		} `json:"oobCodes"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		t.Fatalf("decode oobCodes: %v", err)
	}
	for i := len(parsed.OOBCodes) - 1; i >= 0; i-- {
		entry := parsed.OOBCodes[i]
		if strings.EqualFold(entry.Email, email) && entry.RequestType == requestType && entry.OOBCode != "" {
			return entry.OOBCode
		}
	}
	t.Fatalf("no %s oobCode found for %s", requestType, email)
	return ""
}

func TestAccountLifecycleFirebaseEmulator(t *testing.T) {
	authHost := strings.TrimSpace(os.Getenv("FIREBASE_AUTH_EMULATOR_HOST"))
	fsHost := strings.TrimSpace(os.Getenv("FIRESTORE_EMULATOR_HOST"))
	if authHost == "" || fsHost == "" {
		t.Skip("FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST must be set")
	}

	const projectID = "bookself-local"
	ctx := context.Background()

	// 1. Create User A and User B in Firebase Auth Emulator
	suffix := time.Now().UnixNano()
	emailA := fmt.Sprintf("account-a-%d@example.com", suffix)
	emailB := fmt.Sprintf("account-b-%d@example.com", suffix)
	passA := "InitialPass123!"
	newPassA := "RecoveredPass456!"
	passB := "UserBStrongPass123!"

	signUpURL := fmt.Sprintf("http://%s/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key", authHost)
	codeA, bodyA := authEmulatorPost(t, signUpURL, map[string]any{
		"email":             emailA,
		"password":          passA,
		"returnSecureToken": true,
	})
	if codeA != http.StatusOK {
		t.Fatalf("signup A failed (%d): %s", codeA, string(bodyA))
	}
	var sessionA emulatorAuthSession
	_ = json.Unmarshal(bodyA, &sessionA)

	codeB, bodyB := authEmulatorPost(t, signUpURL, map[string]any{
		"email":             emailB,
		"password":          passB,
		"returnSecureToken": true,
	})
	if codeB != http.StatusOK {
		t.Fatalf("signup B failed (%d): %s", codeB, string(bodyB))
	}
	var sessionB emulatorAuthSession
	_ = json.Unmarshal(bodyB, &sessionB)

	// 2. Password recovery flow via Auth Emulator OOB code
	sendOOBURL := fmt.Sprintf("http://%s/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=demo-api-key", authHost)
	oobStatus, oobBody := authEmulatorPost(t, sendOOBURL, map[string]any{
		"requestType": "PASSWORD_RESET",
		"email":       emailA,
	})
	if oobStatus != http.StatusOK {
		t.Fatalf("send PASSWORD_RESET failed (%d): %s", oobStatus, string(oobBody))
	}
	resetCode := fetchLatestOOBCode(t, authHost, projectID, emailA, "PASSWORD_RESET")
	resetURL := fmt.Sprintf("http://%s/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo-api-key", authHost)
	resetStatus, resetBody := authEmulatorPost(t, resetURL, map[string]any{
		"oobCode":     resetCode,
		"newPassword": newPassA,
	})
	if resetStatus != http.StatusOK {
		t.Fatalf("resetPassword failed (%d): %s", resetStatus, string(resetBody))
	}

	// Sign in with new password
	signInURL := fmt.Sprintf("http://%s/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key", authHost)
	loginStatus, loginBody := authEmulatorPost(t, signInURL, map[string]any{
		"email":             emailA,
		"password":          newPassA,
		"returnSecureToken": true,
	})
	if loginStatus != http.StatusOK {
		t.Fatalf("signIn with recovered password failed (%d): %s", loginStatus, string(loginBody))
	}
	_ = json.Unmarshal(loginBody, &sessionA)

	// 3. Email verification flow via Auth Emulator OOB code
	verifyReqStatus, verifyReqBody := authEmulatorPost(t, sendOOBURL, map[string]any{
		"requestType": "VERIFY_EMAIL",
		"idToken":     sessionA.IDToken,
	})
	if verifyReqStatus != http.StatusOK {
		t.Fatalf("send VERIFY_EMAIL failed (%d): %s", verifyReqStatus, string(verifyReqBody))
	}
	verifyCode := fetchLatestOOBCode(t, authHost, projectID, emailA, "VERIFY_EMAIL")
	applyVerifyURL := fmt.Sprintf("http://%s/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key", authHost)
	applyStatus, applyBody := authEmulatorPost(t, applyVerifyURL, map[string]any{
		"oobCode": verifyCode,
	})
	if applyStatus != http.StatusOK {
		t.Fatalf("apply VERIFY_EMAIL failed (%d): %s", applyStatus, string(applyBody))
	}

	// Refresh sign-in so ID token reflects email_verified=true and fresh auth_time
	reloginStatus, reloginBody := authEmulatorPost(t, signInURL, map[string]any{
		"email":             emailA,
		"password":          newPassA,
		"returnSecureToken": true,
	})
	if reloginStatus != http.StatusOK {
		t.Fatalf("relogin failed (%d): %s", reloginStatus, string(reloginBody))
	}
	_ = json.Unmarshal(reloginBody, &sessionA)

	// 4. Build full API router wired to Firestore + Firebase Auth Emulators
	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, nil))
	router, cleanup, err := buildApp(ctx, logger, config.Config{
		Port:                     "8080",
		AppEnv:                   "test",
		GCPProjectID:             projectID,
		AuthMode:                 "firebase",
		StorageBackend:           "firestore",
		FirebaseAuthEmulatorHost: authHost,
		CORSAllowedOrigins:       []string{"http://localhost:3000"},
	})
	if err != nil {
		t.Fatalf("buildApp failed: %v", err)
	}
	defer cleanup()

	apiCall := func(method, target, idToken, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+idToken)
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// Verify real profile & update preferences
	meRec := apiCall(http.MethodGet, "/v1/me", sessionA.IDToken, "")
	if meRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/me failed (%d): %s", meRec.Code, meRec.Body.String())
	}
	var initialProfile users.UserProfile
	_ = json.NewDecoder(meRec.Body).Decode(&initialProfile)
	if initialProfile.Email != emailA || !initialProfile.EmailVerified || initialProfile.AuthProvider != "password" {
		t.Fatalf("unexpected emulator profile: %+v", initialProfile)
	}

	patchRec := apiCall(
		http.MethodPatch,
		"/v1/me",
		sessionA.IDToken,
		`{"displayName":"Leitora Verificada","timezone":"America/Manaus","preferences":{"theme":"dark","locale":"pt-BR","bibleTranslation":"NVI","comfortableReading":true,"showHomeStreak":false,"dailyBibleReminderEnabled":true,"dailyBibleReminderTime":"07:15","weeklyGoalsSummaryEnabled":true,"weeklyGoalsSummaryDay":0,"weeklyGoalsSummaryTime":"18:30"}}`,
	)
	if patchRec.Code != http.StatusOK {
		t.Fatalf("PATCH /v1/me failed (%d): %s", patchRec.Code, patchRec.Body.String())
	}

	// 5. Seed books, media, collections, reading sessions, reading goal, bible plan & chapters for User A and User B
	bookARec := apiCall(http.MethodPost, "/v1/books", sessionA.IDToken, `{"title":"Peregrino A","author":"Bunyan","totalPages":250,"currentPage":40,"status":"in_progress","format":"physical"}`)
	if bookARec.Code != http.StatusCreated {
		t.Fatalf("create book A failed (%d): %s", bookARec.Code, bookARec.Body.String())
	}
	var bookA struct {
		ID string `json:"id"`
	}
	_ = json.NewDecoder(bookARec.Body).Decode(&bookA)

	mediaARec := apiCall(http.MethodPost, "/v1/media", sessionA.IDToken, `{"title":"Série A","type":"series","status":"in_progress"}`)
	if mediaARec.Code != http.StatusCreated {
		t.Fatalf("create media A failed (%d): %s", mediaARec.Code, mediaARec.Body.String())
	}
	var mediaA struct {
		ID string `json:"id"`
	}
	_ = json.NewDecoder(mediaARec.Body).Decode(&mediaA)

	colARec := apiCall(http.MethodPost, "/v1/collections", sessionA.IDToken, `{"name":"Estante A"}`)
	if colARec.Code != http.StatusCreated {
		t.Fatalf("create collection A failed (%d): %s", colARec.Code, colARec.Body.String())
	}
	var colA struct {
		ID string `json:"id"`
	}
	_ = json.NewDecoder(colARec.Body).Decode(&colA)

	if rec := apiCall(http.MethodPost, "/v1/reading/sessions", sessionA.IDToken, fmt.Sprintf(`{"bookId":%q,"kind":"reading","pagesDelta":15}`, bookA.ID)); rec.Code != http.StatusCreated {
		t.Fatalf("create session A failed (%d): %s", rec.Code, rec.Body.String())
	}
	if rec := apiCall(http.MethodPut, "/v1/reading/goal", sessionA.IDToken, `{"metric":"pages","period":"weekly","target":100,"active":true}`); rec.Code != http.StatusOK {
		t.Fatalf("upsert goal A failed (%d): %s", rec.Code, rec.Body.String())
	}
	planARec := apiCall(http.MethodPost, "/v1/bible/plans", sessionA.IDToken, `{"name":"Plano A","planType":"sequential"}`)
	if planARec.Code != http.StatusCreated {
		t.Fatalf("create plan A failed (%d): %s", planARec.Code, planARec.Body.String())
	}
	var planA struct {
		ID string `json:"id"`
	}
	_ = json.NewDecoder(planARec.Body).Decode(&planA)
	if rec := apiCall(http.MethodPut, "/v1/bible/plans/"+planA.ID+"/chapters", sessionA.IDToken, `{"bookCode":"GEN","chapters":[1,2],"completed":true}`); rec.Code != http.StatusOK {
		t.Fatalf("toggle chapters A failed (%d): %s", rec.Code, rec.Body.String())
	}
	if rec := apiCall(http.MethodPost, "/v1/books/"+bookA.ID+"/quotes", sessionA.IDToken, `{"text":"Citação de teste LGPD"}`); rec.Code != http.StatusCreated {
		t.Fatalf("create book quote A failed (%d): %s", rec.Code, rec.Body.String())
	}
	if rec := apiCall(http.MethodPost, "/v1/bible/notes", sessionA.IDToken, `{"bookCode":"GEN","chapter":1,"note":"Nota de teste LGPD"}`); rec.Code != http.StatusCreated {
		t.Fatalf("create bible note A failed (%d): %s", rec.Code, rec.Body.String())
	}
	if rec := apiCall(http.MethodPost, "/v1/family/invites", sessionA.IDToken, `{"relationship":"friend","visibility":{"shareBooks":true,"shareMovies":false,"shareSeries":false,"shareBible":false,"shareReadingActivity":false}}`); rec.Code != http.StatusCreated {
		t.Fatalf("create family invite A failed (%d): %s", rec.Code, rec.Body.String())
	}

	// Seed User B and verify cross-user HTTP isolation against User A's resources
	if rec := apiCall(http.MethodPost, "/v1/books", sessionB.IDToken, `{"title":"Livro Preservado B","author":"Autor B","totalPages":180,"status":"planned","format":"ebook"}`); rec.Code != http.StatusCreated {
		t.Fatalf("create book B failed (%d): %s", rec.Code, rec.Body.String())
	}
	for _, target := range []string{
		"/v1/books/" + bookA.ID,
		"/v1/bible/plans/" + planA.ID,
		"/v1/media/" + mediaA.ID,
		"/v1/collections/" + colA.ID,
	} {
		if isoRec := apiCall(http.MethodGet, target, sessionB.IDToken, ""); isoRec.Code != http.StatusNotFound {
			t.Fatalf("expected 404 cross-user isolation on GET %s, got %d: %s", target, isoRec.Code, isoRec.Body.String())
		}
	}

	// 6. Export User A data and confirm completeness + isolation
	exportRec := apiCall(http.MethodGet, "/v1/me/export", sessionA.IDToken, "")
	if exportRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/me/export failed (%d): %s", exportRec.Code, exportRec.Body.String())
	}
	if strings.Contains(exportRec.Body.String(), "Livro Preservado B") {
		t.Fatalf("export leaked User B data")
	}
	var exported users.AccountExport
	if err := json.NewDecoder(exportRec.Body).Decode(&exported); err != nil {
		t.Fatalf("decode export: %v", err)
	}
	if exported.SchemaVersion != users.AccountExportSchemaVersion ||
		exported.Account.DisplayName != "Leitora Verificada" ||
		exported.Account.Preferences.BibleTranslation != "NVI" ||
		!exported.Account.Preferences.ComfortableReading ||
		exported.Account.Preferences.ShowHomeStreak ||
		!exported.Account.Preferences.DailyBibleReminderEnabled ||
		exported.Account.Preferences.DailyBibleReminderTime != "07:15" ||
		!exported.Account.Preferences.WeeklyGoalsSummaryEnabled ||
		exported.Account.Preferences.WeeklyGoalsSummaryTime != "18:30" ||
		exported.Counts.Books != 1 || exported.Counts.BookQuotes != 1 ||
		exported.Counts.MediaItems != 1 || exported.Counts.Collections != 1 ||
		exported.Counts.ReadingSessions != 1 || exported.Counts.BiblePlans != 1 ||
		exported.Counts.BibleActivityMonths == 0 || exported.Counts.BibleNotes != 1 ||
		exported.Counts.FamilyInvites != 1 {
		t.Fatalf("unexpected export contents: %+v / %+v", exported.Account, exported.Counts)
	}

	// 7. Reauthenticate User A right before DELETE /v1/me and verify Firestore + Auth erasure without affecting User B
	reauthStatus, reauthBody := authEmulatorPost(t, signInURL, map[string]any{
		"email":             emailA,
		"password":          newPassA,
		"returnSecureToken": true,
	})
	if reauthStatus != http.StatusOK {
		t.Fatalf("reauth sign-in failed (%d): %s", reauthStatus, string(reauthBody))
	}
	_ = json.Unmarshal(reloginBody, &sessionA)
	_ = json.Unmarshal(reauthBody, &sessionA)

	delRec := apiCall(http.MethodDelete, "/v1/me", sessionA.IDToken, `{"confirmation":"EXCLUIR"}`)
	if delRec.Code != http.StatusOK {
		t.Fatalf("DELETE /v1/me failed (%d): %s", delRec.Code, delRec.Body.String())
	}
	var delResp users.AccountDeletionResponse
	_ = json.NewDecoder(delRec.Body).Decode(&delResp)
	if !delResp.Deleted || !delResp.AuthDeleted || !delResp.VerifiedEmpty {
		t.Fatalf("unexpected deletion response: %+v", delResp)
	}

	// Direct Firestore verification: User A root & all subcollections must be empty
	fsClient, err := firestore.NewClient(ctx, projectID)
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	defer func() { _ = fsClient.Close() }()

	userARef := fsClient.Collection("users").Doc(sessionA.LocalID)
	snapA, err := userARef.Get(ctx)
	if err == nil && snapA.Exists() {
		t.Fatalf("expected users/%s root doc deleted", sessionA.LocalID)
	}
	if err != nil && status.Code(err) != codes.NotFound {
		t.Fatalf("unexpected firestore error checking deleted user root: %v", err)
	}
	colIter := userARef.Collections(ctx)
	for {
		colRef, iterErr := colIter.Next()
		if errors.Is(iterErr, iterator.Done) {
			break
		}
		if iterErr != nil {
			t.Fatalf("iterate deleted user collections: %v", iterErr)
		}
		docs, docsErr := colRef.Limit(1).Documents(ctx).GetAll()
		if docsErr != nil {
			t.Fatalf("check deleted subcollection %s: %v", colRef.ID, docsErr)
		}
		if len(docs) > 0 {
			t.Fatalf("subcollection %s still has documents after deletion", colRef.ID)
		}
	}

	// Direct Firebase Auth verification: User A must no longer exist
	fbClients, err := fbplatform.NewClientsWithOptions(ctx, projectID, true, false)
	if err != nil {
		t.Fatalf("init auth client: %v", err)
	}
	if _, getErr := fbClients.Auth.GetUser(ctx, sessionA.LocalID); !auth.IsUserNotFound(getErr) {
		t.Fatalf("expected auth user-not-found for deleted User A, got err=%v", getErr)
	}

	// Verify User B still works completely
	booksBRec := apiCall(http.MethodGet, "/v1/books", sessionB.IDToken, "")
	if booksBRec.Code != http.StatusOK || !strings.Contains(booksBRec.Body.String(), "Livro Preservado B") {
		t.Fatalf("expected User B books preserved, got %d: %s", booksBRec.Code, booksBRec.Body.String())
	}

	// Verify logs never leaked email or tokens
	logs := logBuf.String()
	if strings.Contains(logs, emailA) || strings.Contains(logs, sessionA.IDToken) || strings.Contains(logs, newPassA) {
		t.Fatalf("logs leaked PII or credentials")
	}
}
