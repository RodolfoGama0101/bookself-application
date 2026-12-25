package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"time"
)

const (
	mediaCatalogTimeout       = 9 * time.Second
	mediaProviderTimeout      = 1500 * time.Millisecond
	mediaProviderConcurrency  = 16
	mediaCatalogMaxInFlight   = 64
	providerRateLimitCooldown = 45 * time.Second
)

var errProviderRateLimited = errors.New("media provider rate limited (429)")

type mediaCatalogLookup func(context.Context) ([]MediaSearchSuggestion, error)

type mediaCatalogFlight struct {
	done    chan struct{}
	cancel  context.CancelFunc
	waiters int
	items   []MediaSearchSuggestion
	err     error
}

func (c *ExternalMediaClient) lookup(ctx context.Context, key, operation string, mediaType MediaType, ttl, staleTTL time.Duration, fetch mediaCatalogLookup) (items []MediaSearchSuggestion, err error) {
	started := time.Now()
	cacheStatus := "miss"
	defer func() {
		outcome := "results"
		switch {
		case errors.Is(err, context.Canceled):
			outcome = "canceled"
		case err != nil:
			outcome = "unavailable"
		case len(items) == 0:
			outcome = "empty"
		}
		slog.InfoContext(ctx, "media_catalog_lookup", "operation", operation, "media_type", mediaType,
			"cache", cacheStatus, "outcome", outcome, "duration_ms", time.Since(started).Milliseconds())
	}()
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	c.mu.Lock()
	if entry, ok := c.cache[key]; ok {
		if started.Before(entry.expiresAt) {
			c.mu.Unlock()
			cacheStatus = "hit"
			return cloneMediaSuggestions(entry.items), nil
		}
		if staleTTL > 0 && started.Before(entry.staleUntil) {
			staleItems := cloneMediaSuggestions(entry.items)
			if _, busy := c.inFlight[key]; !busy && len(c.inFlight) < mediaCatalogMaxInFlight {
				bgCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), mediaCatalogTimeout)
				flight := &mediaCatalogFlight{done: make(chan struct{}), cancel: cancel}
				c.inFlight[key] = flight
				go c.completeLookup(bgCtx, key, flight, ttl, staleTTL, fetch)
			}
			c.mu.Unlock()
			cacheStatus = "stale"
			return staleItems, nil
		}
	}
	flight, joined := c.inFlight[key]
	if joined {
		cacheStatus = "coalesced"
	} else {
		if len(c.inFlight) >= mediaCatalogMaxInFlight {
			c.mu.Unlock()
			return nil, errors.New("media catalog concurrency limit reached")
		}
		// Cancel the shared request when its last caller leaves, regardless of who started it.
		lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), mediaCatalogTimeout)
		flight = &mediaCatalogFlight{done: make(chan struct{}), cancel: cancel}
		c.inFlight[key] = flight
		go c.completeLookup(lookupCtx, key, flight, ttl, staleTTL, fetch)
	}
	flight.waiters++
	c.mu.Unlock()

	select {
	case <-flight.done:
		return cloneMediaSuggestions(flight.items), flight.err
	case <-ctx.Done():
		c.mu.Lock()
		flight.waiters--
		if flight.waiters == 0 && c.inFlight[key] == flight {
			delete(c.inFlight, key)
			flight.cancel()
		}
		c.mu.Unlock()
		return nil, ctx.Err()
	}
}

func (c *ExternalMediaClient) completeLookup(ctx context.Context, key string, flight *mediaCatalogFlight, ttl, staleTTL time.Duration, fetch mediaCatalogLookup) {
	defer flight.cancel()
	items, err := fetch(ctx)
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.inFlight[key] == flight {
		if err == nil {
			c.setCached(key, items, ttl, staleTTL, time.Now())
		}
		delete(c.inFlight, key)
	}
	flight.items, flight.err = items, err
	close(flight.done)
}

func lookupMediaProviders(ctx context.Context, providers ...mediaCatalogLookup) ([]MediaSearchSuggestion, error) {
	var failures []error
	for _, provider := range providers {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		items, err := provider(ctx)
		if len(items) > 0 {
			return items, nil
		}
		if err != nil {
			failures = append(failures, err)
		}
	}
	if err := errors.Join(failures...); err != nil {
		return nil, err
	}
	return []MediaSearchSuggestion{}, nil
}

func (c *ExternalMediaClient) fetchProviderJSON(ctx context.Context, provider, requestURL, bearer string, payload any) (err error) {
	started := time.Now()
	ctx, cancel := context.WithTimeout(ctx, mediaProviderTimeout)
	defer cancel()
	status := 0
	defer func() {
		outcome := "success"
		switch {
		case errors.Is(err, context.Canceled):
			outcome = "canceled"
		case errors.Is(err, context.DeadlineExceeded):
			outcome = "timeout"
		case status == http.StatusTooManyRequests || errors.Is(err, errProviderRateLimited):
			outcome = "rate_limited"
		case err != nil:
			outcome = "failure"
		}
		slog.InfoContext(ctx, "media_catalog_provider", "provider", provider, "outcome", outcome,
			"status", status, "duration_ms", time.Since(started).Milliseconds())
	}()

	c.mu.Lock()
	cooldownUntil := c.providerCooldown[provider]
	c.mu.Unlock()
	if started.Before(cooldownUntil) {
		status = http.StatusTooManyRequests
		return fmt.Errorf("%s: %w", provider, errProviderRateLimited)
	}

	select {
	case c.providerSlots <- struct{}{}:
		defer func() { <-c.providerSlots }()
	case <-ctx.Done():
		return ctx.Err()
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, requestURL, nil)
	if err != nil {
		return fmt.Errorf("build %s request: %w", provider, err)
	}
	req.Header.Set("User-Agent", "BookselfAPI/1.0")
	req.Header.Set("Accept", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err // HTTP client errors embed the URL, which may contain a search term or key.
		}
		return fmt.Errorf("request %s: %w", provider, err)
	}
	defer func() { _ = resp.Body.Close() }()
	status = resp.StatusCode
	if status == http.StatusTooManyRequests {
		c.mu.Lock()
		if c.providerCooldown == nil {
			c.providerCooldown = make(map[string]time.Time)
		}
		c.providerCooldown[provider] = time.Now().Add(providerRateLimitCooldown)
		c.mu.Unlock()
		return fmt.Errorf("%s returned status %d: %w", provider, status, errProviderRateLimited)
	}
	if status < 200 || status >= 300 {
		return fmt.Errorf("%s returned status %d", provider, status)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(payload); err != nil {
		return fmt.Errorf("decode %s response: %w", provider, err)
	}
	if envelope, ok := payload.(interface{ hasProviderError() bool }); ok && envelope.hasProviderError() {
		return fmt.Errorf("%s returned an error payload", provider)
	}
	return nil
}
