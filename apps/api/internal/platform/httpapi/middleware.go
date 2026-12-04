package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"
)

type contextKey string

const (
	userIDContextKey         contextKey = "firebase_uid"
	idempotencyKeyContextKey contextKey = "idempotency_key"
	IdempotencyKeyHeader                = "Idempotency-Key"
)

var ErrInvalidToken = errors.New("invalid or expired token")

type TokenVerifier interface {
	VerifyIDToken(ctx context.Context, rawToken string) (string, error)
}

type DevTokenVerifier struct {
	AllowDevTokens bool
}

func (v DevTokenVerifier) VerifyIDToken(_ context.Context, rawToken string) (string, error) {
	if !v.AllowDevTokens {
		return "", ErrInvalidToken
	}

	const prefix = "dev:"
	if !strings.HasPrefix(rawToken, prefix) {
		return "", ErrInvalidToken
	}

	uid := strings.TrimSpace(strings.TrimPrefix(rawToken, prefix))
	if uid == "" {
		return "", ErrInvalidToken
	}

	return uid, nil
}

type HybridTokenVerifier struct {
	Primary TokenVerifier
	Dev     DevTokenVerifier
}

func (v HybridTokenVerifier) VerifyIDToken(ctx context.Context, rawToken string) (string, error) {
	if v.Dev.AllowDevTokens && strings.HasPrefix(rawToken, "dev:") {
		return v.Dev.VerifyIDToken(ctx, rawToken)
	}
	if v.Primary == nil {
		return "", ErrInvalidToken
	}
	return v.Primary.VerifyIDToken(ctx, rawToken)
}

func WithUserID(ctx context.Context, uid string) context.Context {
	return context.WithValue(ctx, userIDContextKey, uid)
}

func UserIDFromContext(ctx context.Context) (string, bool) {
	uid, ok := ctx.Value(userIDContextKey).(string)
	if !ok || uid == "" {
		return "", false
	}
	return uid, true
}

func WithIdempotencyKey(ctx context.Context, key string) context.Context {
	return context.WithValue(ctx, idempotencyKeyContextKey, key)
}

func IdempotencyKeyFromContext(ctx context.Context) (string, bool) {
	key, ok := ctx.Value(idempotencyKeyContextKey).(string)
	if !ok || key == "" {
		return "", false
	}
	return key, true
}

func isValidIdempotencyKey(key string) bool {
	if key == "" || len(key) > 128 {
		return false
	}
	for _, r := range key {
		if r < 0x20 || r == 0x7f {
			return false
		}
	}
	return true
}

func IdempotencyKey() func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := strings.TrimSpace(r.Header.Get(IdempotencyKeyHeader))
			if key == "" {
				next.ServeHTTP(w, r)
				return
			}
			if !isValidIdempotencyKey(key) {
				WriteError(w, http.StatusBadRequest, "validation_error", "Idempotency-Key must be between 1 and 128 printable characters")
				return
			}
			next.ServeHTTP(w, r.WithContext(WithIdempotencyKey(r.Context(), key)))
		})
	}
}

func Auth(verifier TokenVerifier) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
			if authHeader == "" {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "missing Authorization header")
				return
			}

			const bearerPrefix = "Bearer "
			if !strings.HasPrefix(authHeader, bearerPrefix) {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "invalid Authorization scheme")
				return
			}

			rawToken := strings.TrimSpace(strings.TrimPrefix(authHeader, bearerPrefix))
			if rawToken == "" {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "empty bearer token")
				return
			}

			uid, err := verifier.VerifyIDToken(r.Context(), rawToken)
			if err != nil {
				WriteError(w, http.StatusUnauthorized, "unauthorized", "invalid bearer token")
				return
			}

			ctx := WithUserID(r.Context(), uid)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func CORS(allowedOrigins []string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			if origin != "" && (slices.Contains(allowedOrigins, "*") || slices.Contains(allowedOrigins, origin)) {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key")
				w.Header().Set("Access-Control-Expose-Headers", "Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining")
			}

			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (sr *statusRecorder) WriteHeader(code int) {
	sr.status = code
	sr.ResponseWriter.WriteHeader(code)
}

func Logging(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(rec, r)
			logger.InfoContext(
				r.Context(),
				"http request",
				"method", r.Method,
				"path", r.URL.Path,
				"status", rec.status,
				"duration_ms", time.Since(start).Milliseconds(),
			)
		})
	}
}

func Recover(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					logger.ErrorContext(r.Context(), "panic recovered", "panic", SanitizeText(fmt.Sprint(rec)))
					WriteError(w, http.StatusInternalServerError, "internal_error", "unexpected server error")
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}
