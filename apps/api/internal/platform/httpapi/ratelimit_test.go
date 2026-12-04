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
	limiter := newIdentityRateLimiterWithConfig(func() time.Time { return now }, 3, 5*time.Minute)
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
	bucketCount := len(limiter.buckets)
	limiter.mu.Unlock()
	if bucketCount > 3 {
		t.Fatalf("expected bucket count <= 3 after eviction, got %d", bucketCount)
	}
}
