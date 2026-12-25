package config

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
)

func validProductionConfig() Config {
	return Config{
		Port:                     "8080",
		AppEnv:                   "production",
		GCPProjectID:             "bookself-prod-123",
		AuthMode:                 "firebase",
		StorageBackend:           "firestore",
		CORSAllowedOrigins:       []string{"https://bookself.app", "https://www.bookself.app"},
		MaxBodyBytes:             DefaultMaxBodyBytes,
		SmallBodyBytes:           DefaultSmallBodyBytes,
		RateLimitReadPerMinute:   DefaultRateLimitReadPerMin,
		RateLimitWritePerMinute:  DefaultRateLimitWritePerMin,
		RateLimitSearchPerMinute: DefaultRateLimitSearchPerMin,
	}
}

func TestConfigValidate(t *testing.T) {
	tests := []struct {
		name      string
		mutate    func(*Config)
		wantError bool
	}{
		{
			name:      "valid production config",
			mutate:    func(*Config) {},
			wantError: false,
		},
		{
			name: "valid staging config",
			mutate: func(c *Config) {
				c.AppEnv = "staging"
				c.GCPProjectID = "bookself-staging-123"
				c.CORSAllowedOrigins = []string{"https://staging.bookself.app"}
			},
			wantError: false,
		},
		{
			name: "valid local development with dev and memory",
			mutate: func(c *Config) {
				*c = Config{
					Port:               "8080",
					AppEnv:             "development",
					GCPProjectID:       "bookself-local",
					AuthMode:           "dev",
					StorageBackend:     "memory",
					CORSAllowedOrigins: []string{"http://localhost:3000"},
				}
			},
			wantError: false,
		},
		{
			name: "valid local development with hybrid and emulators",
			mutate: func(c *Config) {
				*c = Config{
					Port:                     "8080",
					AppEnv:                   "development",
					GCPProjectID:             "bookself-local",
					AuthMode:                 "hybrid",
					StorageBackend:           "firestore",
					FirestoreEmulatorHost:    "localhost:8081",
					FirebaseAuthEmulatorHost: "localhost:9099",
					CORSAllowedOrigins:       []string{"http://127.0.0.1:3000"},
				}
			},
			wantError: false,
		},
		{
			name: "valid local development with file storage",
			mutate: func(c *Config) {
				*c = Config{
					Port:               "8080",
					AppEnv:             "development",
					AuthMode:           "dev",
					StorageBackend:     "file",
					DataFile:           "tmp/data.json",
					CORSAllowedOrigins: []string{"*"},
				}
			},
			wantError: false,
		},
		{
			name: "rejects unknown APP_ENV",
			mutate: func(c *Config) {
				c.AppEnv = "qa"
			},
			wantError: true,
		},
		{
			name: "rejects invalid PORT",
			mutate: func(c *Config) {
				c.Port = "99999"
			},
			wantError: true,
		},
		{
			name: "rejects dev auth mode in production",
			mutate: func(c *Config) {
				c.AuthMode = "dev"
			},
			wantError: true,
		},
		{
			name: "rejects hybrid auth mode in production",
			mutate: func(c *Config) {
				c.AuthMode = "hybrid"
			},
			wantError: true,
		},
		{
			name: "rejects memory storage in staging",
			mutate: func(c *Config) {
				c.AppEnv = "staging"
				c.StorageBackend = "memory"
			},
			wantError: true,
		},
		{
			name: "rejects file storage in production",
			mutate: func(c *Config) {
				c.StorageBackend = "file"
				c.DataFile = "tmp/data.json"
			},
			wantError: true,
		},
		{
			name: "rejects firestore emulator host in production",
			mutate: func(c *Config) {
				c.FirestoreEmulatorHost = "localhost:8081"
			},
			wantError: true,
		},
		{
			name: "rejects firebase auth emulator host in staging",
			mutate: func(c *Config) {
				c.AppEnv = "staging"
				c.FirebaseAuthEmulatorHost = "localhost:9099"
			},
			wantError: true,
		},
		{
			name: "rejects emulator host with URL scheme in development",
			mutate: func(c *Config) {
				*c = Config{
					Port:                  "8080",
					AppEnv:                "development",
					GCPProjectID:          "bookself-local",
					AuthMode:              "hybrid",
					StorageBackend:        "firestore",
					FirestoreEmulatorHost: "http://localhost:8081",
					CORSAllowedOrigins:    []string{"http://localhost:3000"},
				}
			},
			wantError: true,
		},
		{
			name: "rejects bookself-local project ID in production",
			mutate: func(c *Config) {
				c.GCPProjectID = "bookself-local"
			},
			wantError: true,
		},
		{
			name: "rejects demo project ID prefix in production",
			mutate: func(c *Config) {
				c.GCPProjectID = "demo-bookself"
			},
			wantError: true,
		},
		{
			name: "rejects empty project ID in production",
			mutate: func(c *Config) {
				c.GCPProjectID = ""
			},
			wantError: true,
		},
		{
			name: "rejects wildcard CORS origin in production",
			mutate: func(c *Config) {
				c.CORSAllowedOrigins = []string{"*"}
			},
			wantError: true,
		},
		{
			name: "rejects http CORS origin in production",
			mutate: func(c *Config) {
				c.CORSAllowedOrigins = []string{"http://bookself.app"}
			},
			wantError: true,
		},
		{
			name: "rejects localhost CORS origin in production",
			mutate: func(c *Config) {
				c.CORSAllowedOrigins = []string{"https://localhost:3000"}
			},
			wantError: true,
		},
		{
			name: "rejects loopback IP CORS origin in production",
			mutate: func(c *Config) {
				c.CORSAllowedOrigins = []string{"https://127.0.0.1:3000"}
			},
			wantError: true,
		},
		{
			name: "rejects CORS origin with path",
			mutate: func(c *Config) {
				c.CORSAllowedOrigins = []string{"https://bookself.app/subpath"}
			},
			wantError: true,
		},
		{
			name: "rejects empty CORS origins",
			mutate: func(c *Config) {
				c.CORSAllowedOrigins = nil
			},
			wantError: true,
		},
		{
			name: "rejects SmallBodyBytes larger than MaxBodyBytes",
			mutate: func(c *Config) {
				c.MaxBodyBytes = 16384
				c.SmallBodyBytes = 32768
			},
			wantError: true,
		},
		{
			name: "rejects negative rate limit",
			mutate: func(c *Config) {
				c.RateLimitWritePerMinute = -1
			},
			wantError: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			cfg := validProductionConfig()
			tc.mutate(&cfg)
			err := cfg.Validate()
			if tc.wantError && err == nil {
				t.Fatalf("expected validation error, got nil")
			}
			if !tc.wantError && err != nil {
				t.Fatalf("expected no validation error, got: %v", err)
			}
		})
	}
}

func TestLoadProductionRequiresExplicitSettings(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("AUTH_MODE", "")
	t.Setenv("STORAGE_BACKEND", "")
	t.Setenv("GCP_PROJECT_ID", "")
	t.Setenv("CORS_ALLOWED_ORIGINS", "")
	t.Setenv("FIRESTORE_EMULATOR_HOST", "")
	t.Setenv("FIREBASE_AUTH_EMULATOR_HOST", "")

	cfg := Load()
	if cfg.AuthMode != "" || cfg.StorageBackend != "" || cfg.GCPProjectID != "" || len(cfg.CORSAllowedOrigins) != 0 {
		t.Fatalf("expected no local fallbacks in production, got %+v", cfg)
	}
	if err := cfg.Validate(); err == nil {
		t.Fatalf("expected Validate() to fail when required production vars are missing")
	}
}

func TestLoadCapturesInvalidNumericEnvVars(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("MAX_BODY_BYTES", "not-a-number")
	t.Setenv("RATE_LIMIT_WRITE_PER_MINUTE", "0")

	cfg := Load()
	err := cfg.Validate()
	if err == nil {
		t.Fatalf("expected Validate() error for invalid numeric env vars")
	}
	if !strings.Contains(err.Error(), "MAX_BODY_BYTES") || !strings.Contains(err.Error(), "RATE_LIMIT_WRITE_PER_MINUTE") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestConfigRedactsSecretsInLogsAndErrors(t *testing.T) {
	const googleSecret = "AIzaSySecretGoogleKey12345"
	const tmdbSecret = "tmdb-secret-token-98765"

	cfg := validProductionConfig()
	cfg.AuthMode = "dev" // force validation error
	cfg.GoogleBooksAPIKey = googleSecret
	cfg.TMDBAPIKey = tmdbSecret

	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, nil))
	logger.Info("config loaded", "config", cfg)

	logOutput := buf.String()
	if strings.Contains(logOutput, googleSecret) || strings.Contains(logOutput, tmdbSecret) {
		t.Fatalf("secret leaked in structured log: %s", logOutput)
	}
	if !strings.Contains(logOutput, "[REDACTED]") {
		t.Fatalf("expected [REDACTED] marker in structured log: %s", logOutput)
	}

	if err := cfg.Validate(); err == nil {
		t.Fatalf("expected validation error")
	} else if strings.Contains(err.Error(), googleSecret) || strings.Contains(err.Error(), tmdbSecret) {
		t.Fatalf("secret leaked in validation error: %v", err)
	}
}

func TestTrustedProxyHopsDefaultsAndBounds(t *testing.T) {
	t.Setenv("TRUSTED_PROXY_HOPS", "")
	t.Setenv("APP_ENV", "production")
	if got := Load().TrustedProxyHops; got != 1 {
		t.Fatalf("production default TRUSTED_PROXY_HOPS = %d, want 1", got)
	}

	t.Setenv("APP_ENV", "staging")
	if got := Load().TrustedProxyHops; got != 1 {
		t.Fatalf("staging default TRUSTED_PROXY_HOPS = %d, want 1", got)
	}

	t.Setenv("APP_ENV", "development")
	if got := Load().TrustedProxyHops; got != 0 {
		t.Fatalf("development default TRUSTED_PROXY_HOPS = %d, want 0", got)
	}

	for _, bad := range []int{-1, 11} {
		cfg := validProductionConfig()
		cfg.TrustedProxyHops = bad
		if err := cfg.Validate(); err == nil || !strings.Contains(err.Error(), "TRUSTED_PROXY_HOPS") {
			t.Fatalf("expected TRUSTED_PROXY_HOPS error for %d, got %v", bad, err)
		}
	}

	t.Setenv("APP_ENV", "production")
	t.Setenv("TRUSTED_PROXY_HOPS", "12")
	if err := Load().Validate(); err == nil || !strings.Contains(err.Error(), "TRUSTED_PROXY_HOPS") {
		t.Fatalf("expected parse error for TRUSTED_PROXY_HOPS=12, got %v", err)
	}
}
