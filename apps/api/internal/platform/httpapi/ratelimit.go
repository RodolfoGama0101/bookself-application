package httpapi

import (
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultRateLimiterMaxEntries = 4096
	defaultRateLimiterIdleTTL    = 15 * time.Minute
)

// RateLimitPolicy defines a per-identity token bucket budget for a route group.
type RateLimitPolicy struct {
	Name              string
	RequestsPerMinute int
	Burst             int
}

type tokenBucket struct {
	tokens     float64
	lastRefill time.Time
	lastSeen   time.Time
}

// IdentityRateLimiter enforces memory-bounded per-identity rate limits.
type IdentityRateLimiter struct {
	mu         sync.Mutex
	buckets    map[string]*tokenBucket
	now        func() time.Time
	maxEntries int
	idleTTL    time.Duration
}

// NewIdentityRateLimiter creates an IdentityRateLimiter with an optional clock
// (defaults to time.Now when nil).
func NewIdentityRateLimiter(now func() time.Time) *IdentityRateLimiter {
	return newIdentityRateLimiterWithConfig(now, defaultRateLimiterMaxEntries, defaultRateLimiterIdleTTL)
}

func newIdentityRateLimiterWithConfig(now func() time.Time, maxEntries int, idleTTL time.Duration) *IdentityRateLimiter {
	if now == nil {
		now = time.Now
	}
	if maxEntries < 1 {
		maxEntries = defaultRateLimiterMaxEntries
	}
	if idleTTL <= 0 {
		idleTTL = defaultRateLimiterIdleTTL
	}
	return &IdentityRateLimiter{
		buckets:    make(map[string]*tokenBucket),
		now:        now,
		maxEntries: maxEntries,
		idleTTL:    idleTTL,
	}
}

func (l *IdentityRateLimiter) Middleware(policy RateLimitPolicy) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if policy.RequestsPerMinute <= 0 {
			return next
		}
		burst := policy.Burst
		if burst < 1 {
			burst = 1
		}
		ratePerSec := float64(policy.RequestsPerMinute) / 60.0

		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := l.identityKey(policy.Name, r)
			allowed, remaining, retryAfter := l.allow(key, burst, ratePerSec)

			w.Header().Set("X-RateLimit-Limit", strconv.Itoa(policy.RequestsPerMinute))
			w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(remaining))

			if !allowed {
				w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
				WriteError(w, http.StatusTooManyRequests, "rate_limit_exceeded", "rate limit exceeded; retry later")
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

func (l *IdentityRateLimiter) identityKey(policyName string, r *http.Request) string {
	if uid, ok := UserIDFromContext(r.Context()); ok {
		return policyName + ":uid:" + uid
	}
	return policyName + ":ip:" + clientIP(r)
}

func (l *IdentityRateLimiter) allow(key string, burst int, ratePerSec float64) (allowed bool, remaining int, retryAfter int) {
	now := l.now()

	l.mu.Lock()
	defer l.mu.Unlock()

	b, exists := l.buckets[key]
	if !exists {
		if len(l.buckets) >= l.maxEntries {
			l.evictLocked(now)
		}
		b = &tokenBucket{
			tokens:     float64(burst),
			lastRefill: now,
			lastSeen:   now,
		}
		l.buckets[key] = b
	} else {
		elapsed := now.Sub(b.lastRefill).Seconds()
		if elapsed > 0 {
			b.tokens = math.Min(float64(burst), b.tokens+elapsed*ratePerSec)
			b.lastRefill = now
		}
		b.lastSeen = now
	}

	if b.tokens >= 1.0 {
		b.tokens -= 1.0
		return true, int(math.Floor(b.tokens)), 0
	}

	needed := 1.0 - b.tokens
	waitSec := int(math.Ceil(needed / ratePerSec))
	if waitSec < 1 {
		waitSec = 1
	}
	return false, 0, waitSec
}

func (l *IdentityRateLimiter) evictLocked(now time.Time) {
	cutoff := now.Add(-l.idleTTL)
	for k, b := range l.buckets {
		if b.lastSeen.Before(cutoff) {
			delete(l.buckets, k)
		}
	}
	if len(l.buckets) < l.maxEntries {
		return
	}

	// Evict the oldest bucket(s) so memory remains strictly bounded.
	for len(l.buckets) >= l.maxEntries {
		var oldestKey string
		var oldestTime time.Time
		first := true
		for k, b := range l.buckets {
			if first || b.lastSeen.Before(oldestTime) {
				oldestKey = k
				oldestTime = b.lastSeen
				first = false
			}
		}
		if oldestKey == "" {
			break
		}
		delete(l.buckets, oldestKey)
	}
}

func clientIP(r *http.Request) string {
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		first, _, _ := strings.Cut(xff, ",")
		if trimmed := strings.TrimSpace(first); trimmed != "" {
			return trimmed
		}
	}
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err == nil && host != "" {
		return host
	}
	if addr := strings.TrimSpace(r.RemoteAddr); addr != "" {
		return addr
	}
	return "unknown"
}
