package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
	fbplatform "github.com/rodolfo/bookself-aplication/apps/api/internal/platform/firebase"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/store"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/users"
)

type healthResponse struct {
	Status  string `json:"status"`
	Service string `json:"service"`
}

type persistedState struct {
	Bible       bible.Snapshot       `json:"bible"`
	Books       books.Snapshot       `json:"books"`
	Collections collections.Snapshot `json:"collections"`
	Catalog     catalog.Snapshot     `json:"catalog"`
}

func newRouter(logger *slog.Logger, cfg config.Config) http.Handler {
	handler, _, err := buildApp(context.Background(), logger, cfg)
	if err != nil {
		logger.Error("failed to initialize app router", "error", err)
		os.Exit(1)
	}
	return handler
}

func buildApp(ctx context.Context, logger *slog.Logger, cfg config.Config) (http.Handler, func(), error) {
	needsFirebase := cfg.StorageBackend == "firestore" || cfg.AuthMode == "firebase" || cfg.AuthMode == "hybrid"

	var fbClients *fbplatform.Clients
	cleanup := func() {}
	if needsFirebase {
		clients, err := fbplatform.NewClients(ctx, cfg.GCPProjectID)
		if err != nil {
			return nil, cleanup, err
		}
		fbClients = clients
		cleanup = func() {
			if closeErr := fbClients.Close(); closeErr != nil {
				logger.Error("failed to close firestore client", "error", closeErr)
			}
		}
	}

	allowDev := cfg.AppEnv != "production"
	devVerifier := httpapi.DevTokenVerifier{AllowDevTokens: allowDev}

	var verifier httpapi.TokenVerifier
	switch cfg.AuthMode {
	case "firebase":
		verifier = fbplatform.TokenVerifier{Auth: fbClients.Auth}
	case "hybrid":
		verifier = httpapi.HybridTokenVerifier{
			Primary: fbplatform.TokenVerifier{Auth: fbClients.Auth},
			Dev:     devVerifier,
		}
	default:
		verifier = devVerifier
	}

	var (
		bibleRepo       bible.Repository
		booksRepo       books.Repository
		collectionsRepo collections.Repository
		catalogRepo     catalog.Repository
	)

	if cfg.StorageBackend == "firestore" {
		bibleRepo = bible.NewFirestoreRepository(fbClients.Firestore)
		booksRepo = books.NewFirestoreRepository(fbClients.Firestore)
		collectionsRepo = collections.NewFirestoreRepository(fbClients.Firestore)
		catalogRepo = catalog.NewFirestoreRepository(fbClients.Firestore)
	} else {
		memBible := bible.NewMemoryRepository()
		memBooks := books.NewMemoryRepository()
		memCollections := collections.NewMemoryRepository()
		memCatalog := catalog.NewMemoryRepository()

		if cfg.StorageBackend == "file" && cfg.DataFile != "" {
			fileStore := store.NewFileStore[persistedState](cfg.DataFile)
			if loaded, found, err := fileStore.Load(); err != nil {
				logger.Warn("failed to load persisted state file", "path", cfg.DataFile, "error", err)
			} else if found {
				memBible.Import(loaded.Bible)
				memBooks.Import(loaded.Books)
				memCollections.Import(loaded.Collections)
				memCatalog.Import(loaded.Catalog)
				logger.Info("loaded local snapshot", "path", cfg.DataFile)
			}

			persist := func() {
				snap := persistedState{
					Bible:       memBible.Export(),
					Books:       memBooks.Export(),
					Collections: memCollections.Export(),
					Catalog:     memCatalog.Export(),
				}
				if err := fileStore.Save(snap); err != nil {
					logger.Error("failed to persist local snapshot", "path", cfg.DataFile, "error", err)
				}
			}

			memBible.SetOnChange(persist)
			memBooks.SetOnChange(persist)
			memCollections.SetOnChange(persist)
			memCatalog.SetOnChange(persist)
		}

		bibleRepo = memBible
		booksRepo = memBooks
		collectionsRepo = memCollections
		catalogRepo = memCatalog
	}

	bibleHandler := bible.NewHandler(bibleRepo)
	booksHandler := books.NewHandlerWithSearcher(booksRepo, books.NewGoogleBooksClient(cfg.GoogleBooksAPIKey))
	collectionsHandler := collections.NewHandler(collectionsRepo)
	catalogHandler := catalog.NewHandlerWithSearcher(catalogRepo, catalog.NewExternalMediaClientWithTMDB(cfg.TMDBAPIKey))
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
	protectedMux.HandleFunc("GET /v1/books/search", booksHandler.Search)
	protectedMux.HandleFunc("GET /v1/books/{bookId}", booksHandler.GetByID)
	protectedMux.HandleFunc("PATCH /v1/books/{bookId}", booksHandler.Update)
	protectedMux.HandleFunc("DELETE /v1/books/{bookId}", booksHandler.Delete)
	protectedMux.HandleFunc("GET /v1/collections", collectionsHandler.List)
	protectedMux.HandleFunc("POST /v1/collections", collectionsHandler.Create)
	protectedMux.HandleFunc("DELETE /v1/collections/{collectionId}", collectionsHandler.Delete)
	protectedMux.HandleFunc("GET /v1/media", catalogHandler.List)
	protectedMux.HandleFunc("POST /v1/media", catalogHandler.Create)
	protectedMux.HandleFunc("GET /v1/media/discover", catalogHandler.Discover)
	protectedMux.HandleFunc("GET /v1/media/search", catalogHandler.Search)
	protectedMux.HandleFunc("PATCH /v1/media/{itemId}", catalogHandler.Update)
	protectedMux.HandleFunc("DELETE /v1/media/{itemId}", catalogHandler.Delete)

	publicMux.Handle("/v1/", httpapi.Auth(verifier)(httpapi.IdempotencyKey()(protectedMux)))

	var handler http.Handler = publicMux
	handler = httpapi.CORS(cfg.CORSAllowedOrigins)(handler)
	handler = httpapi.Logging(logger)(handler)
	handler = httpapi.Recover(logger)(handler)
	return handler, cleanup, nil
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

func runHealthcheck(port string) int {
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + port + "/health")
	if err != nil {
		return 1
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

func runReconcileSummaries(ctx context.Context, logger *slog.Logger, cfg config.Config, args []string) int {
	fs := flag.NewFlagSet("reconcile-summaries", flag.ContinueOnError)
	var uid string
	var all bool
	fs.StringVar(&uid, "uid", "", "UID do usuário para reconciliar")
	fs.BoolVar(&all, "all", false, "Reconcilia todos os usuários no Firestore")
	if err := fs.Parse(args); err != nil {
		logger.Error("invalid reconcile-summaries flags", "error", err)
		return 1
	}

	uid = strings.TrimSpace(uid)
	if (uid == "" && !all) || (uid != "" && all) {
		logger.Error("specify exactly one of --uid or --all")
		return 1
	}

	clients, err := fbplatform.NewClients(ctx, cfg.GCPProjectID)
	if err != nil {
		logger.Error("failed to connect to firebase", "error", err)
		return 1
	}
	defer func() {
		if closeErr := clients.Close(); closeErr != nil {
			logger.Error("failed to close firestore client", "error", closeErr)
		}
	}()

	booksRepo := books.NewFirestoreRepository(clients.Firestore)
	bibleRepo := bible.NewFirestoreRepository(clients.Firestore)

	if uid != "" {
		res, err := users.ReconcileUserSummary(ctx, uid, booksRepo, bibleRepo)
		if err != nil {
			logger.Error("reconcile user summary failed", "uid", uid, "error", err)
			return 1
		}
		logger.Info("reconciled user summary", "uid", res.UID, "books_total", res.Books.Total, "bible_chapters_read", res.Bible.ChaptersRead)
		return 0
	}

	results, err := users.ReconcileAllUserSummaries(ctx, clients.Firestore, booksRepo, bibleRepo)
	if err != nil {
		logger.Error("reconcile all summaries failed", "error", err)
		return 1
	}
	for _, res := range results {
		logger.Info("reconciled user summary", "uid", res.UID, "books_total", res.Books.Total, "bible_chapters_read", res.Bible.ChaptersRead)
	}
	logger.Info("reconciled all user summaries", "users_count", len(results))
	return 0
}

func main() {
	cfg := config.Load()

	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		os.Exit(runHealthcheck(cfg.Port))
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if len(os.Args) > 1 && os.Args[1] == "reconcile-summaries" {
		os.Exit(runReconcileSummaries(ctx, logger, cfg, os.Args[2:]))
	}

	handler, cleanup, err := buildApp(ctx, logger, cfg)
	if err != nil {
		logger.Error("failed to initialize application", "error", err)
		os.Exit(1)
	}
	defer cleanup()

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		logger.Info(
			"starting bookself-api",
			"port", cfg.Port,
			"env", cfg.AppEnv,
			"auth_mode", cfg.AuthMode,
			"storage_backend", cfg.StorageBackend,
		)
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
