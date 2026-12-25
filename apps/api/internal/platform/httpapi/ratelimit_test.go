package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"
)

func TestIdentityRateLimiter(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	limiter := NewIdentityRateLimiter(func() time.Time { return now })

	writePolicy := RateLimitPolicy{Name: "write", RequestsPerMinute: 12, Burst: 2}
	readPolicy := RateLimitPolicy{Name: "read", RequestsPerMinute: 60, Burst: 2}

	okHandler := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	writeHandler := limiter.Middleware(writePolicy)(okHandler)
	readHandler := limiter.Middleware(readPolicy)(okHandler)

	doReq := func(h http.Handler, uid string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/v1/books", nil)
		req = req.WithContext(WithUserID(req.Context(), uid))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	// User A consumes burst of 2
	if rec := doReq(writeHandler, "user-a"); rec.Code != http.StatusOK {
		t.Fatalf("req 1 status = %d, want 200", rec.Code)
	}
	if rec := doReq(writeHandler, "user-a"); rec.Code != http.StatusOK {
		t.Fatalf("req 2 status = %d, want 200", rec.Code)
	}

	// Third immediate request for User A is throttled with 429 + Retry-After
	throttled := doReq(writeHandler, "user-a")
	if throttled.Code != http.StatusTooManyRequests {
		t.Fatalf("req 3 status = %d, want 429", throttled.Code)
	}
	retryAfter, err := strconv.Atoi(throttled.Header().Get("Retry-After"))
	if err != nil || retryAfter < 1 {
		t.Fatalf("expected positive integer Retry-After header, got %q", throttled.Header().Get("Retry-After"))
	}
	if throttled.Header().Get("X-RateLimit-Limit") != "12" || throttled.Header().Get("X-RateLimit-Remaining") != "0" {
		t.Fatalf("unexpected rate limit headers: limit=%q remaining=%q",
			throttled.Header().Get("X-RateLimit-Limit"),
			throttled.Header().Get("X-RateLimit-Remaining"),
		)
	}

	// User B has an isolated bucket on the same write policy
	if rec := doReq(writeHandler, "user-b"); rec.Code != http.StatusOK {
		t.Fatalf("user-b status = %d, want 200 (bucket should be isolated)", rec.Code)
	}

	// User A's read policy is isolated from User A's write policy
	if rec := doReq(readHandler, "user-a"); rec.Code != http.StatusOK {
		t.Fatalf("user-a read status = %d, want 200 (route budget should be isolated)", rec.Code)
	}

	// Advancing clock by 5 seconds refills 1 token (12/min = 0.2/sec -> 5s = 1.0 token)
	now = now.Add(5 * time.Second)
	if rec := doReq(writeHandler, "user-a"); rec.Code != http.StatusOK {
		t.Fatalf("after refill status = %d, want 200", rec.Code)
	}
}

func TestIdentityRateLimiterEvictsWhenFull(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	limiter := newIdentityRateLimiterWithConfig(func() time.Time { return now }, 0, 3, 5*time.Minute)
	policy := RateLimitPolicy{Name: "read", RequestsPerMinute: 60, Burst: 1}
	handler := limiter.Middleware(policy)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	for _, uid := range []string{"u1", "u2", "u3", "u4"} {
		now = now.Add(time.Second)
		req := httptest.NewRequest(http.MethodGet, "/v1/books", nil)
		req = req.WithContext(WithUserID(req.Context(), uid))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("uid %s status = %d, want 200", uid, rec.Code)
		}
	}

	limiter.mu.Lock()
	bucketCount := len(limiter.uidBuckets)
	limiter.mu.Unlock()
	if bucketCount > 3 {
		t.Fatalf("expected uid bucket count <= 3 after eviction, got %d", bucketCount)
	}
}

func TestIdentityRateLimiterTrustedProxyHopsAndSpoofing(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	limiter := NewIdentityRateLimiterWithOptions(func() time.Time { return now }, 1)
	policy := RateLimitPolicy{Name: "shared", RequestsPerMinute: 12, Burst: 2}
	handler := limiter.Middleware(policy)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	// Spoofing the leftmost IP must not bypass the rate limit for the rightmost real IP.
	for i, spoofed := range []string{"10.0.0.1", "10.0.0.2", "10.0.0.3"} {
		req := httptest.NewRequest(http.MethodGet, "/v1/shared/collections/abc", nil)
		req.RemoteAddr = "127.0.0.1:4567"
		req.Header.Set("X-Forwarded-For", spoofed+", 198.51.100.7")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		want := http.StatusOK
		if i == 2 {
			want = http.StatusTooManyRequests
		}
		if rec.Code != want {
			t.Fatalf("req %d (spoofed=%s) status = %d, want %d", i+1, spoofed, rec.Code, want)
		}
	}

	// With trustedProxyHops=0, X-Forwarded-For must be ignored in favor of RemoteAddr.
	directLimiter := NewIdentityRateLimiter(func() time.Time { return now })
	directHandler := directLimiter.Middleware(policy)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	for i, spoofed := range []string{"203.0.113.1", "203.0.113.2", "203.0.113.3"} {
		req := httptest.NewRequest(http.MethodGet, "/v1/shared/collections/abc", nil)
		req.RemoteAddr = "192.0.2.55:1234"
		req.Header.Set("X-Forwarded-For", spoofed)
		rec := httptest.NewRecorder()
		directHandler.ServeHTTP(rec, req)
		want := http.StatusOK
		if i == 2 {
			want = http.StatusTooManyRequests
		}
		if rec.Code != want {
			t.Fatalf("direct req %d (spoofed=%s) status = %d, want %d", i+1, spoofed, rec.Code, want)
		}
	}
}

func TestIdentityRateLimiterIsolatesIPAndUIDBuckets(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	limiter := newIdentityRateLimiterWithConfig(func() time.Time { return now }, 1, 3, 5*time.Minute)
	policy := RateLimitPolicy{Name: "read", RequestsPerMinute: 60, Burst: 1}
	handler := limiter.Middleware(policy)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	// Authenticated user consumes their single burst token.
	authReq := httptest.NewRequest(http.MethodGet, "/v1/books", nil)
	authReq = authReq.WithContext(WithUserID(authReq.Context(), "active-user"))
	authRec := httptest.NewRecorder()
	handler.ServeHTTP(authRec, authReq)
	if authRec.Code != http.StatusOK {
		t.Fatalf("initial auth req status = %d, want 200", authRec.Code)
	}

	// Flood unauthenticated IP buckets past maxEntries.
	for i := 0; i < 10; i++ {
		now = now.Add(time.Millisecond)
		ipReq := httptest.NewRequest(http.MethodGet, "/v1/shared/collections/abc", nil)
		ipReq.Header.Set("X-Forwarded-For", "198.51.100."+strconv.Itoa(i+1))
		ipRec := httptest.NewRecorder()
		handler.ServeHTTP(ipRec, ipReq)
	}

	// The authenticated user's bucket must still exist and remain throttled.
	authReq2 := httptest.NewRequest(http.MethodGet, "/v1/books", nil)
	authReq2 = authReq2.WithContext(WithUserID(authReq2.Context(), "active-user"))
	authRec2 := httptest.NewRecorder()
	handler.ServeHTTP(authRec2, authReq2)
	if authRec2.Code != http.StatusTooManyRequests {
		t.Fatalf("active user bucket was evicted by IP flood: status = %d, want 429", authRec2.Code)
	}
}

func TestIdentityRateLimiterPreAuthBurstReturns429(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	limiter := NewIdentityRateLimiterWithOptions(func() time.Time { return now }, 1)
	preAuthPolicy := RateLimitPolicy{Name: "preauth", RequestsPerMinute: 60, Burst: 2}
	called := 0
	handler := limiter.Middleware(preAuthPolicy)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		called++
		w.WriteHeader(http.StatusUnauthorized)
	}))

	for i := 0; i < 3; i++ {
		req := httptest.NewRequest(http.MethodGet, "/v1/books", nil)
		req.Header.Set("X-Forwarded-For", "203.0.113.10")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if i < 2 && rec.Code != http.StatusUnauthorized {
			t.Fatalf("req %d status = %d, want 401", i+1, rec.Code)
		}
		if i == 2 && rec.Code != http.StatusTooManyRequests {
			t.Fatalf("req 3 status = %d, want 429", rec.Code)
		}
	}
	if called != 2 {
		t.Fatalf("expected next handler called 2 times before throttle, got %d", called)
	}
}
