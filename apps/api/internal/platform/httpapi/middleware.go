package httpapi

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"
	"slices"
	"strings"
	"time"
)

type contextKey string

const (
	requestIDContextKey      contextKey = "request_id"
	userIDContextKey         contextKey = "firebase_uid"
	authIdentityContextKey   contextKey = "auth_identity"
	idempotencyKeyContextKey contextKey = "idempotency_key"
	IdempotencyKeyHeader                = "Idempotency-Key"
)

var ErrInvalidToken = errors.New("invalid or expired token")

type AuthIdentity struct {
	UID           string
	Email         string
	EmailVerified bool
	DisplayName   string
	Provider      string
	AuthTime      time.Time
	IsDevToken    bool
}

type TokenVerifier interface {
	VerifyIDToken(ctx context.Context, rawToken string) (string, error)
}

type IdentityTokenVerifier interface {
	TokenVerifier
	VerifyIDTokenIdentity(ctx context.Context, rawToken string) (AuthIdentity, error)
}

type DevTokenVerifier struct {
	AllowDevTokens bool
}

func (v DevTokenVerifier) VerifyIDToken(_ context.Context, rawToken string) (string, error) {
	id, err := v.VerifyIDTokenIdentity(context.Background(), rawToken)
	if err != nil {
		return "", err
	}
	return id.UID, nil
}

func (v DevTokenVerifier) VerifyIDTokenIdentity(_ context.Context, rawToken string) (AuthIdentity, error) {
	if !v.AllowDevTokens {
		return AuthIdentity{}, ErrInvalidToken
	}

	const prefix = "dev:"
	if !strings.HasPrefix(rawToken, prefix) {
		return AuthIdentity{}, ErrInvalidToken
	}

	uid := strings.TrimSpace(strings.TrimPrefix(rawToken, prefix))
	if uid == "" {
		return AuthIdentity{}, ErrInvalidToken
	}

	return AuthIdentity{
		UID:           uid,
		EmailVerified: false,
		Provider:      "dev",
		AuthTime:      time.Now().UTC(),
		IsDevToken:    true,
	}, nil
}

type HybridTokenVerifier struct {
	Primary TokenVerifier
	Dev     DevTokenVerifier
}

func (v HybridTokenVerifier) VerifyIDToken(ctx context.Context, rawToken string) (string, error) {
	id, err := v.VerifyIDTokenIdentity(ctx, rawToken)
	if err != nil {
		return "", err
	}
	return id.UID, nil
}

func (v HybridTokenVerifier) VerifyIDTokenIdentity(ctx context.Context, rawToken string) (AuthIdentity, error) {
	if v.Dev.AllowDevTokens && strings.HasPrefix(rawToken, "dev:") {
		return v.Dev.VerifyIDTokenIdentity(ctx, rawToken)
	}
	if v.Primary == nil {
		return AuthIdentity{}, ErrInvalidToken
	}
	if idVerifier, ok := v.Primary.(IdentityTokenVerifier); ok {
		return idVerifier.VerifyIDTokenIdentity(ctx, rawToken)
	}
	uid, err := v.Primary.VerifyIDToken(ctx, rawToken)
	if err != nil {
		return AuthIdentity{}, err
	}
	return AuthIdentity{UID: uid, Provider: "unknown"}, nil
}

func WithUserID(ctx context.Context, uid string) context.Context {
	return context.WithValue(ctx, userIDContextKey, uid)
}

func WithAuthIdentity(ctx context.Context, identity AuthIdentity) context.Context {
	ctx = WithUserID(ctx, identity.UID)
	return context.WithValue(ctx, authIdentityContextKey, identity)
}

func UserIDFromContext(ctx context.Context) (string, bool) {
	if id, ok := ctx.Value(authIdentityContextKey).(AuthIdentity); ok && id.UID != "" {
		return id.UID, true
	}
	uid, ok := ctx.Value(userIDContextKey).(string)
	if !ok || uid == "" {
		return "", false
	}
	return uid, true
}

func AuthIdentityFromContext(ctx context.Context) (AuthIdentity, bool) {
	if id, ok := ctx.Value(authIdentityContextKey).(AuthIdentity); ok && id.UID != "" {
		if id.Provider == "" {
			id.Provider = "unknown"
		}
		return id, true
	}
	uid, ok := ctx.Value(userIDContextKey).(string)
	if !ok || uid == "" {
		return AuthIdentity{}, false
	}
	return AuthIdentity{
		UID:      uid,
		Provider: "unknown",
	}, true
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

			var ctx context.Context
			if idVerifier, ok := verifier.(IdentityTokenVerifier); ok {
				identity, err := idVerifier.VerifyIDTokenIdentity(r.Context(), rawToken)
				if err != nil {
					WriteError(w, http.StatusUnauthorized, "unauthorized", "invalid bearer token")
					return
				}
				ctx = WithAuthIdentity(r.Context(), identity)
			} else {
				uid, err := verifier.VerifyIDToken(r.Context(), rawToken)
				if err != nil {
					WriteError(w, http.StatusUnauthorized, "unauthorized", "invalid bearer token")
					return
				}
				ctx = WithUserID(r.Context(), uid)
			}
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func CORS(allowedOrigins []string) func(http.Handler) http.Handler {
	wildcard := slices.Contains(allowedOrigins, "*")
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !wildcard {
				addVary(w.Header(), "Origin")
			}
			origin := r.Header.Get("Origin")
			if origin != "" && (wildcard || slices.Contains(allowedOrigins, origin)) {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key")
				w.Header().Set("Access-Control-Expose-Headers", "Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-Request-ID")
				w.Header().Set("Access-Control-Max-Age", "86400")
			}

			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

func SecurityHeaders() func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("X-Frame-Options", "DENY")
			h.Set("Referrer-Policy", "no-referrer")
			if strings.HasPrefix(r.URL.Path, "/v1/") && !strings.HasPrefix(r.URL.Path, "/v1/shared/") && h.Get("Cache-Control") == "" {
				h.Set("Cache-Control", "no-store")
			}
			next.ServeHTTP(w, r)
		})
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status  int
	written bool
}

func (sr *statusRecorder) Unwrap() http.ResponseWriter {
	return sr.ResponseWriter
}

func (sr *statusRecorder) Written() bool {
	return sr.written
}

func (sr *statusRecorder) WriteHeader(code int) {
	if sr.written {
		return
	}
	sr.status = code
	sr.written = true
	sr.ResponseWriter.WriteHeader(code)
}

func (sr *statusRecorder) Write(b []byte) (int, error) {
	if !sr.written {
		sr.status = http.StatusOK
		sr.written = true
	}
	return sr.ResponseWriter.Write(b)
}

type writtenChecker interface {
	Written() bool
}

type responseUnwrapper interface {
	Unwrap() http.ResponseWriter
}

func isResponseWritten(w http.ResponseWriter) bool {
	cur := w
	for cur != nil {
		if wc, ok := cur.(writtenChecker); ok && wc.Written() {
			return true
		}
		u, ok := cur.(responseUnwrapper)
		if !ok {
			return false
		}
		cur = u.Unwrap()
	}
	return false
}

const maxPanicStackBytes = 4096

func RequestIDFromContext(ctx context.Context) string {
	id, _ := ctx.Value(requestIDContextKey).(string)
	return id
}

func Logging(logger *slog.Logger, muxes ...*http.ServeMux) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
			requestID := rand.Text()
			rec.Header().Set("X-Request-ID", requestID)
			reqCtx := context.WithValue(r.Context(), requestIDContextKey, requestID)
			req := r.WithContext(reqCtx)
			next.ServeHTTP(rec, req)
			route := req.Pattern
			if route == "" {
				route = "unmatched"
				for _, mux := range muxes {
					if _, pattern := mux.Handler(req); pattern != "" {
						route = pattern
						break
					}
				}
			}
			logger.InfoContext(
				reqCtx,
				"http request",
				"request_id", requestID,
				"method", r.Method,
				"route", route,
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
					stack := string(debug.Stack())
					if len(stack) > maxPanicStackBytes {
						stack = stack[:maxPanicStackBytes]
					}
					logger.ErrorContext(
						r.Context(),
						"panic recovered",
						"request_id", RequestIDFromContext(r.Context()),
						"panic", SanitizeText(fmt.Sprint(rec)),
						"stack", SanitizeText(stack),
					)
					if !isResponseWritten(w) {
						WriteError(w, http.StatusInternalServerError, "internal_error", "unexpected server error")
					}
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}
