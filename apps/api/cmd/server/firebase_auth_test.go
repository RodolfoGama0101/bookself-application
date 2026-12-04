package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
)

func TestFirebaseAuthEmulatorIntegration(t *testing.T) {
	emulatorHost := strings.TrimSpace(os.Getenv("FIREBASE_AUTH_EMULATOR_HOST"))
	if emulatorHost == "" {
		t.Skip("FIREBASE_AUTH_EMULATOR_HOST not set")
	}

	email := fmt.Sprintf("auth-test-%d@example.com", time.Now().UnixNano())
	signUpURL := fmt.Sprintf(
		"http://%s/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key",
		emulatorHost,
	)
	signUpBody, err := json.Marshal(map[string]any{
		"email":             email,
		"password":          "StrongPass123!",
		"returnSecureToken": true,
	})
	if err != nil {
		t.Fatalf("marshal signup body: %v", err)
	}

	resp, err := http.Post(signUpURL, "application/json", bytes.NewReader(signUpBody))
	if err != nil {
		t.Fatalf("auth emulator signup request failed: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("auth emulator signup status = %d, want 200", resp.StatusCode)
	}

	var signUpResp struct {
		IDToken string `json:"idToken"`
		LocalID string `json:"localId"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&signUpResp); err != nil {
		t.Fatalf("decode signup response: %v", err)
	}
	if signUpResp.IDToken == "" || signUpResp.LocalID == "" {
		t.Fatalf("expected non-empty idToken and localId from auth emulator")
	}

	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, nil))
	router, cleanup, err := buildApp(context.Background(), logger, config.Config{
		Port:                     "8080",
		AppEnv:                   "test",
		GCPProjectID:             "bookself-local",
		AuthMode:                 "firebase",
		StorageBackend:           "memory",
		FirebaseAuthEmulatorHost: emulatorHost,
		CORSAllowedOrigins:       []string{"http://localhost:3000"},
	})
	if err != nil {
		t.Fatalf("buildApp failed: %v", err)
	}
	defer cleanup()

	t.Run("accepts real Firebase ID token from emulator", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/me", nil)
		req.Header.Set("Authorization", "Bearer "+signUpResp.IDToken)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /v1/me status = %d, want 200 (%s)", rec.Code, rec.Body.String())
		}

		var profile struct {
			UID string `json:"uid"`
		}
		if err := json.NewDecoder(rec.Body).Decode(&profile); err != nil {
			t.Fatalf("decode profile: %v", err)
		}
		if profile.UID != signUpResp.LocalID {
			t.Fatalf("profile.UID = %q, want %q", profile.UID, signUpResp.LocalID)
		}
	})

	t.Run("rejects dev tokens when AuthMode is firebase", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/me", nil)
		req.Header.Set("Authorization", "Bearer dev:"+signUpResp.LocalID)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("dev token status = %d, want 401", rec.Code)
		}
	})

	t.Run("rejects tampered token without leaking token or email", func(t *testing.T) {
		parts := strings.Split(signUpResp.IDToken, ".")
		if len(parts) < 2 {
			t.Fatalf("expected JWT format from auth emulator")
		}
		tampered := parts[0] + ".tampered-invalid-payload." + strings.Join(parts[2:], ".")
		req := httptest.NewRequest(http.MethodGet, "/v1/me", nil)
		req.Header.Set("Authorization", "Bearer "+tampered)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("tampered token status = %d, want 401", rec.Code)
		}

		combined := rec.Body.String() + logBuf.String()
		if strings.Contains(combined, tampered) || strings.Contains(combined, signUpResp.IDToken) || strings.Contains(combined, email) {
			t.Fatalf("response or logs leaked token or synthetic email")
		}
	})
}
