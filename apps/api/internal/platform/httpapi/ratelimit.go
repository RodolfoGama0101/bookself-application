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
	defaultRateLimiterMaxEntries  = 4096
	defaultRateLimiterIdleTTL     = 15 * time.Minute
	defaultRateLimiterEvictSample = 64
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
// Authenticated UID buckets and unauthenticated IP buckets are isolated so IP
// floods cannot evict active user buckets.
type IdentityRateLimiter struct {
	mu               sync.Mutex
	uidBuckets       map[string]*tokenBucket
	ipBuckets        map[string]*tokenBucket
	now              func() time.Time
	trustedProxyHops int
	maxEntries       int
	idleTTL          time.Duration
}

// NewIdentityRateLimiter creates an IdentityRateLimiter with an optional clock
// (defaults to time.Now when nil) and zero trusted proxy hops.
func NewIdentityRateLimiter(now func() time.Time) *IdentityRateLimiter {
	return newIdentityRateLimiterWithConfig(now, 0, defaultRateLimiterMaxEntries, defaultRateLimiterIdleTTL)
}

// NewIdentityRateLimiterWithOptions creates an IdentityRateLimiter configured
// with the number of trusted reverse proxy hops for X-Forwarded-For extraction.
func NewIdentityRateLimiterWithOptions(now func() time.Time, trustedProxyHops int) *IdentityRateLimiter {
	return newIdentityRateLimiterWithConfig(now, trustedProxyHops, defaultRateLimiterMaxEntries, defaultRateLimiterIdleTTL)
}

func newIdentityRateLimiterWithConfig(now func() time.Time, trustedProxyHops int, maxEntries int, idleTTL time.Duration) *IdentityRateLimiter {
	if now == nil {
		now = time.Now
	}
	if trustedProxyHops < 0 {
		trustedProxyHops = 0
	}
	if maxEntries < 1 {
		maxEntries = defaultRateLimiterMaxEntries
	}
	if idleTTL <= 0 {
		idleTTL = defaultRateLimiterIdleTTL
	}
	return &IdentityRateLimiter{
		uidBuckets:       make(map[string]*tokenBucket),
		ipBuckets:        make(map[string]*tokenBucket),
		now:              now,
		trustedProxyHops: trustedProxyHops,
		maxEntries:       maxEntries,
		idleTTL:          idleTTL,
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
			isUID, key := l.identityKey(policy.Name, r)
			allowed, remaining, retryAfter := l.allow(isUID, key, burst, ratePerSec)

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

func (l *IdentityRateLimiter) identityKey(policyName string, r *http.Request) (bool, string) {
	if uid, ok := UserIDFromContext(r.Context()); ok {
		return true, policyName + ":uid:" + uid
	}
	return false, policyName + ":ip:" + clientIP(r, l.trustedProxyHops)
}

func (l *IdentityRateLimiter) allow(isUID bool, key string, burst int, ratePerSec float64) (allowed bool, remaining int, retryAfter int) {
	now := l.now()

	l.mu.Lock()
	defer l.mu.Unlock()

	buckets := l.ipBuckets
	if isUID {
		buckets = l.uidBuckets
	}

	b, exists := buckets[key]
	if !exists {
		if len(buckets) >= l.maxEntries {
			l.evictLocked(buckets, now)
		}
		b = &tokenBucket{
			tokens:     float64(burst),
			lastRefill: now,
			lastSeen:   now,
		}
		buckets[key] = b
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

func (l *IdentityRateLimiter) evictLocked(buckets map[string]*tokenBucket, now time.Time) {
	cutoff := now.Add(-l.idleTTL)
	// Bounded O(1) sampling avoids O(N) scans under the mutex during IP floods.
	sampled := 0
	var oldestKey string
	var oldestTime time.Time
	hasOldest := false
	for k, b := range buckets {
		sampled++
		if b.lastSeen.Before(cutoff) {
			delete(buckets, k)
		} else if !hasOldest || b.lastSeen.Before(oldestTime) {
			oldestKey = k
			oldestTime = b.lastSeen
			hasOldest = true
		}
		if sampled >= defaultRateLimiterEvictSample {
			break
		}
	}
	if len(buckets) >= l.maxEntries && hasOldest && oldestKey != "" {
		delete(buckets, oldestKey)
	}
}

func clientIP(r *http.Request, trustedProxyHops int) string {
	if trustedProxyHops > 0 {
		if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
			rawParts := strings.Split(xff, ",")
			parts := make([]string, 0, len(rawParts))
			for _, part := range rawParts {
				if trimmed := strings.TrimSpace(part); trimmed != "" {
					parts = append(parts, trimmed)
				}
			}
			if len(parts) > 0 {
				idx := len(parts) - trustedProxyHops
				if idx < 0 {
					idx = 0
				}
				return parts[idx]
			}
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
