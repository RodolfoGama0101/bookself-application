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
	const ttl = time.Minute
	const timeout = 800 * time.Millisecond
	var mu sync.Mutex
	var expires time.Time
	var ready bool
	return func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		if time.Now().After(expires) {
			ready = true
			if probe != nil {
				ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), timeout)
				ready = probe(ctx) == nil
				cancel()
				logger.InfoContext(r.Context(), "dependency readiness", "dependency", "firestore", "ready", ready)
			}
			expires = time.Now().Add(ttl)
		}
		available := ready
		mu.Unlock()

		w.Header().Set("Cache-Control", "no-store")
		if !available {
			httpapi.WriteError(w, http.StatusServiceUnavailable, "not_ready", "service is temporarily unavailable")
			return
		}
		handleHealth(logger)(w, r)
	}
}
