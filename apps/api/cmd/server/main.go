package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/users"
)

type healthResponse struct {
	Status  string `json:"status"`
	Service string `json:"service"`
}

func newRouter(logger *slog.Logger, cfg config.Config) http.Handler {
	verifier := httpapi.DevTokenVerifier{
		AllowDevTokens: cfg.AppEnv != "production",
	}

	bibleRepo := bible.NewMemoryRepository()
	booksRepo := books.NewMemoryRepository()
	collectionsRepo := collections.NewMemoryRepository()

	bibleHandler := bible.NewHandler(bibleRepo)
	booksHandler := books.NewHandler(booksRepo)
	collectionsHandler := collections.NewHandler(collectionsRepo)
	usersHandler := users.NewHandler(booksRepo, bibleRepo)

	publicMux := http.NewServeMux()
	publicMux.HandleFunc("GET /health", handleHealth(logger))

	protectedMux := http.NewServeMux()
	protectedMux.HandleFunc("GET /v1/me", usersHandler.Me)
	protectedMux.HandleFunc("GET /v1/dashboard/summary", usersHandler.DashboardSummary)
	protectedMux.HandleFunc("GET /v1/bible/plans", bibleHandler.ListPlans)
	protectedMux.HandleFunc("POST /v1/bible/plans", bibleHandler.CreatePlan)
	protectedMux.HandleFunc("PATCH /v1/bible/plans/{planId}", bibleHandler.UpdatePlan)
	protectedMux.HandleFunc("DELETE /v1/bible/plans/{planId}", bibleHandler.DeletePlan)
	protectedMux.HandleFunc("PUT /v1/bible/plans/{planId}/chapters", bibleHandler.ToggleChapters)
	protectedMux.HandleFunc("GET /v1/bible/plans/{planId}/activity", bibleHandler.GetActivity)
	protectedMux.HandleFunc("GET /v1/books", booksHandler.List)
	protectedMux.HandleFunc("POST /v1/books", booksHandler.Create)
	protectedMux.HandleFunc("GET /v1/books/{bookId}", booksHandler.GetByID)
	protectedMux.HandleFunc("PATCH /v1/books/{bookId}", booksHandler.Update)
	protectedMux.HandleFunc("DELETE /v1/books/{bookId}", booksHandler.Delete)
	protectedMux.HandleFunc("GET /v1/collections", collectionsHandler.List)
	protectedMux.HandleFunc("POST /v1/collections", collectionsHandler.Create)
	protectedMux.HandleFunc("DELETE /v1/collections/{collectionId}", collectionsHandler.Delete)

	publicMux.Handle("/v1/", httpapi.Auth(verifier)(protectedMux))

	var handler http.Handler = publicMux
	handler = httpapi.CORS(cfg.CORSAllowedOrigins)(handler)
	handler = httpapi.Logging(logger)(handler)
	handler = httpapi.Recover(logger)(handler)
	return handler
}

func handleHealth(logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		resp := healthResponse{
			Status:  "ok",
			Service: "bookself-api",
		}
		if err := httpapi.WriteJSON(w, http.StatusOK, resp); err != nil {
			logger.ErrorContext(r.Context(), "failed to encode health response", "error", err)
		}
	}
}

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	cfg := config.Load()

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           newRouter(logger, cfg),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		logger.Info("starting bookself-api", "port", cfg.Port, "env", cfg.AppEnv)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server exited with error", "error", err)
			stop()
		}
	}()

	<-ctx.Done()
	logger.Info("shutting down bookself-api")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error("graceful shutdown failed", "error", err)
		os.Exit(1)
	}
}
