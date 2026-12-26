package main

import (
	"context"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func firestoreReadiness(client *firestore.Client) func(context.Context) error {
	return func(ctx context.Context) error {
		_, err := client.Collection("serviceMetadata").Doc("readiness").Get(ctx)
		if status.Code(err) == codes.NotFound {
			return nil
		}
		return err
	}
}

func handleReadiness(logger *slog.Logger, probe func(context.Context) error) http.HandlerFunc {
	return handleReadinessWithClock(logger, probe, time.Now, time.Minute, 5*time.Second)
}

func handleReadinessWithClock(
	logger *slog.Logger,
	probe func(context.Context) error,
	now func() time.Time,
	positiveTTL time.Duration,
	negativeTTL time.Duration,
) http.HandlerFunc {
	const timeout = 800 * time.Millisecond
	var mu sync.Mutex
	var expires time.Time
	var ready bool
	var inFlight chan struct{}

	return func(w http.ResponseWriter, r *http.Request) {
		var available bool
		for {
			mu.Lock()
			if now().Before(expires) {
				available = ready
				mu.Unlock()
				break
			}
			if inFlight != nil {
				wait := inFlight
				mu.Unlock()
				select {
				case <-wait:
					continue
				case <-r.Context().Done():
					w.Header().Set("Cache-Control", "no-store")
					httpapi.WriteError(w, http.StatusServiceUnavailable, "not_ready", "service is temporarily unavailable")
					return
				}
			}
			wait := make(chan struct{})
			inFlight = wait
			mu.Unlock()

			probeReady := true
			if probe != nil {
				ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), timeout)
				probeReady = probe(ctx) == nil
				cancel()
				logger.InfoContext(r.Context(), "dependency readiness", "dependency", "firestore", "ready", probeReady)
			}

			ttl := positiveTTL
			if !probeReady {
				ttl = negativeTTL
			}
			mu.Lock()
			ready = probeReady
			expires = now().Add(ttl)
			inFlight = nil
			close(wait)
			mu.Unlock()

			available = probeReady
			break
		}

		w.Header().Set("Cache-Control", "no-store")
		if !available {
			httpapi.WriteError(w, http.StatusServiceUnavailable, "not_ready", "service is temporarily unavailable")
			return
		}
		handleHealth(logger)(w, r)
	}
}
