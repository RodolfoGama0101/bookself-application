package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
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
	"github.com/rodolfo/bookself-aplication/apps/api/internal/family"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/config"
	fbplatform "github.com/rodolfo/bookself-aplication/apps/api/internal/platform/firebase"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/store"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/rankings"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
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
	Rankings    rankings.Snapshot    `json:"rankings,omitempty"`
	Reading     reading.Snapshot     `json:"reading"`
	Family      family.Snapshot      `json:"family,omitempty"`
	Users       users.Snapshot       `json:"users"`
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
	if err := cfg.Validate(); err != nil {
		return nil, func() {}, fmt.Errorf("invalid configuration: %w", err)
	}

	needAuth := cfg.AuthMode == "firebase" || cfg.AuthMode == "hybrid"
	needFirestore := cfg.StorageBackend == "firestore"

	var fbClients *fbplatform.Clients
	cleanup := func() {}
	if needAuth || needFirestore {
		clients, err := fbplatform.NewClientsWithOptions(ctx, cfg.GCPProjectID, needAuth, needFirestore)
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

	allowDev := cfg.IsLocal()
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
	case "dev":
		verifier = devVerifier
	default:
		return nil, cleanup, fmt.Errorf("unsupported auth mode %q", cfg.AuthMode)
	}

	var (
		bibleRepo       bible.Repository
		booksRepo       books.Repository
		collectionsRepo collections.Repository
		catalogRepo     catalog.Repository
		rankingsRepo    rankings.Repository
		readingRepo     reading.Repository
		familyRepo      family.Repository
		accountStore    users.AccountStore
	)

	if cfg.StorageBackend == "firestore" {
		fsBooks := books.NewFirestoreRepository(fbClients.Firestore)
		fsCatalog := catalog.NewFirestoreRepository(fbClients.Firestore)
		fsRankings := rankings.NewFirestoreRepository(fbClients.Firestore)
		fsBooks.SetRankingHooks(
			func(hookCtx context.Context, uid string, item catalog.BookItem) {
				if err := fsRankings.SyncItemMetadata(hookCtx, uid, bookToRankingSnapshot(item)); err != nil {
					logger.Warn("failed to sync book metadata to rankings", "error", err)
				}
			},
			func(hookCtx context.Context, uid, bookID string, summary *catalog.ItemRankSummary) {
				if err := fsRankings.CleanupDeletedItem(hookCtx, uid, bookID, catalog.MediaTypeBook, summary); err != nil {
					logger.Warn("failed to cleanup deleted book from rankings", "error", err)
				}
			},
		)
		fsCatalog.SetRankingHooks(
			func(hookCtx context.Context, uid string, item catalog.MediaItem) {
				if err := fsRankings.SyncItemMetadata(hookCtx, uid, mediaToRankingSnapshot(item)); err != nil {
					logger.Warn("failed to sync media metadata to rankings", "error", err)
				}
			},
			func(hookCtx context.Context, uid, itemID string, mediaType catalog.MediaType, summary *catalog.ItemRankSummary) {
				if err := fsRankings.CleanupDeletedItem(hookCtx, uid, itemID, mediaType, summary); err != nil {
					logger.Warn("failed to cleanup deleted media from rankings", "error", err)
				}
			},
		)
		bibleRepo = bible.NewFirestoreRepository(fbClients.Firestore)
		booksRepo = fsBooks
		collectionsRepo = collections.NewFirestoreRepository(fbClients.Firestore)
		catalogRepo = fsCatalog
		rankingsRepo = fsRankings
		readingRepo = reading.NewFirestoreRepository(fbClients.Firestore)
		familyRepo = family.NewFirestoreRepository(fbClients.Firestore)
		accountStore = users.NewFirestoreAccountStore(fbClients.Firestore)
	} else {
		memBible := bible.NewMemoryRepository()
		memBooks := books.NewMemoryRepository()
		memCollections := collections.NewMemoryRepository()
		memCatalog := catalog.NewMemoryRepository()
		memRankings := rankings.NewMemoryRepository()
		memReading := reading.NewMemoryRepository()
		memFamily := family.NewMemoryRepository()
		memUsers := users.NewMemoryAccountStore(memBible, memBooks, memCatalog, memCollections, memReading, memBible)
		memUsers.SetFamilyPurger(memFamily)
		memUsers.SetRankingsPurger(memRankings)

		memCollections.SetMemberStore(newMemoryMemberStore(memBooks, memCatalog))
		memRankings.SetItemStore(newMemoryRankingsItemStore(memBooks, memCatalog))
		memBooks.SetOnItemDeleted(memCollections.DecrementCounts)
		memBooks.SetRankingHooks(
			func(uid string, item catalog.BookItem) {
				memRankings.SyncItemMetadata(uid, bookToRankingSnapshot(item))
			},
			memRankings.RemoveItemFromAllRankings,
		)
		memCatalog.SetOnItemDeleted(memCollections.DecrementCounts)
		memCatalog.SetRankingHooks(
			func(uid string, item catalog.MediaItem) {
				memRankings.SyncItemMetadata(uid, mediaToRankingSnapshot(item))
			},
			memRankings.RemoveItemFromAllRankings,
		)
		memReading.SetBookStore(newMemoryReadingBookStore(memBooks))
		memReading.SetTimezoneReader(memBible)

		if cfg.StorageBackend == "file" && cfg.DataFile != "" {
			fileStore := store.NewFileStore[persistedState](cfg.DataFile)
			if loaded, found, err := fileStore.Load(); err != nil {
				logger.Warn("failed to load persisted state file", "path", cfg.DataFile, "error", err)
			} else if found {
				memBible.Import(loaded.Bible)
				memBooks.Import(loaded.Books)
				memCollections.Import(loaded.Collections)
				memCatalog.Import(loaded.Catalog)
				memRankings.Import(loaded.Rankings)
				memReading.Import(loaded.Reading)
				memFamily.Import(loaded.Family)
				memUsers.Import(loaded.Users)
				logger.Info("loaded local snapshot", "path", cfg.DataFile)
			}

			persist := func() {
				snap := persistedState{
					Bible:       memBible.Export(),
					Books:       memBooks.Export(),
					Collections: memCollections.Export(),
					Catalog:     memCatalog.Export(),
					Rankings:    memRankings.Export(),
					Reading:     memReading.Export(),
					Family:      memFamily.Export(),
					Users:       memUsers.Export(),
				}
				if err := fileStore.Save(snap); err != nil {
					logger.Error("failed to persist local snapshot", "path", cfg.DataFile, "error", err)
				}
			}

			memBible.SetOnChange(persist)
			memBooks.SetOnChange(persist)
			memCollections.SetOnChange(persist)
			memCatalog.SetOnChange(persist)
			memRankings.SetOnChange(persist)
			memReading.SetOnChange(persist)
			memFamily.SetOnChange(persist)
			memUsers.SetOnChange(persist)
		}

		bibleRepo = memBible
		booksRepo = memBooks
		collectionsRepo = memCollections
		catalogRepo = memCatalog
		rankingsRepo = memRankings
		readingRepo = memReading
		familyRepo = memFamily
		accountStore = memUsers
	}

	catalogHTTP := &http.Client{Timeout: 8 * time.Second, Transport: httpapi.ProviderTransport{Logger: logger, Base: httpapi.NewPooledTransport()}}
	bibleHandler := bible.NewHandler(bibleRepo)
	booksHandler := books.NewHandlerWithSearcher(booksRepo, books.NewGoogleBooksClientWithConfig("", cfg.GoogleBooksAPIKey, catalogHTTP))
	collectionsHandler := collections.NewHandler(collectionsRepo)
	catalogHandler := catalog.NewHandlerWithSearcher(catalogRepo, catalog.NewExternalMediaClientWithProviders(catalog.ExternalMediaProvidersConfig{TMDBAPIKey: cfg.TMDBAPIKey}, catalogHTTP))
	rankingsHandler := rankings.NewHandler(rankingsRepo)
	readingHandler := reading.NewHandler(readingRepo)
	var summaryReader users.SummaryReader
	if cfg.StorageBackend == "firestore" {
		summaryReader = users.NewFirestoreSummaryReader(fbClients.Firestore)
	} else {
		var readingProvider users.ReadingSummaryProvider
		if rp, ok := readingRepo.(users.ReadingSummaryProvider); ok {
			readingProvider = rp
		}
		summaryReader = users.NewCompositeSummaryReader(booksRepo, bibleRepo, catalogRepo, readingProvider)
	}
	var authAdmin users.AuthAccountAdmin
	if fbClients != nil && fbClients.Auth != nil {
		authAdmin = fbplatform.NewAccountAdmin(fbClients.Auth)
	}
	usersHandler := users.NewHandlerWithDependencies(users.HandlerDeps{
		BooksRepo:       booksRepo,
		BibleRepo:       bibleRepo,
		CatalogRepo:     catalogRepo,
		CollectionsRepo: collectionsRepo,
		ReadingRepo:     readingRepo,
		RankingsRepo:    rankingsRepo,
		FamilyRepo:      familyRepo,
		SummaryReader:   summaryReader,
		AccountStore:    accountStore,
		AuthAdmin:       authAdmin,
	})
	familyHandler := family.NewHandler(family.HandlerDeps{
		Repo:          familyRepo,
		SummaryReader: familySummaryBridge{reader: summaryReader},
		ItemsReader:   familyItemsBridge{booksRepo: booksRepo, catalogRepo: catalogRepo},
		NameReader:    familyNameBridge{accountStore: accountStore},
	})

	limits := cfg.EffectiveLimits()
	limiter := httpapi.NewIdentityRateLimiterWithOptions(nil, cfg.TrustedProxyHops)
	preAuthPolicy := httpapi.RateLimitPolicy{
		Name:              "preauth",
		RequestsPerMinute: max(limits.ReadPerMinute*2, 300),
		Burst:             max(1, min(60, limits.ReadPerMinute)),
	}
	readPolicy := httpapi.RateLimitPolicy{
		Name:              "read",
		RequestsPerMinute: limits.ReadPerMinute,
		Burst:             max(1, min(40, limits.ReadPerMinute)),
	}
	writePolicy := httpapi.RateLimitPolicy{
		Name:              "write",
		RequestsPerMinute: limits.WritePerMinute,
		Burst:             max(1, min(15, limits.WritePerMinute)),
	}
	searchPolicy := httpapi.RateLimitPolicy{
		Name:              "search",
		RequestsPerMinute: limits.SearchPerMinute,
		Burst:             max(1, min(10, limits.SearchPerMinute)),
	}
	withPolicy := func(policy httpapi.RateLimitPolicy, bodyLimit int64, fn http.HandlerFunc) http.Handler {
		var h http.Handler = fn
		if bodyLimit > 0 {
			h = httpapi.MaxBodyBytes(bodyLimit)(h)
		}
		return limiter.Middleware(policy)(h)
	}

	publicMux := http.NewServeMux()
	publicMux.HandleFunc("GET /health", handleHealth(logger))
	var readinessProbe func(context.Context) error
	if cfg.StorageBackend == "firestore" {
		readinessProbe = firestoreReadiness(fbClients.Firestore)
	}
	publicMux.HandleFunc("GET /ready", handleReadiness(logger, readinessProbe))

	protectedMux := http.NewServeMux()
	protectedMux.Handle("GET /v1/me", withPolicy(readPolicy, 0, usersHandler.Me))
	protectedMux.Handle("PATCH /v1/me", withPolicy(writePolicy, limits.SmallBodyBytes, usersHandler.UpdateProfile))
	protectedMux.Handle("DELETE /v1/me", withPolicy(writePolicy, limits.SmallBodyBytes, usersHandler.DeleteAccount))
	protectedMux.Handle("GET /v1/me/export", withPolicy(writePolicy, 0, usersHandler.ExportAccount))
	protectedMux.Handle("GET /v1/dashboard/summary", withPolicy(readPolicy, 0, usersHandler.DashboardSummary))
	protectedMux.Handle("GET /v1/bible/plans", withPolicy(readPolicy, 0, bibleHandler.ListPlans))
	protectedMux.Handle("PUT /v1/bible/active-plan", withPolicy(writePolicy, limits.SmallBodyBytes, bibleHandler.SetActivePlan))
	protectedMux.Handle("POST /v1/bible/plans", withPolicy(writePolicy, limits.SmallBodyBytes, bibleHandler.CreatePlan))
	protectedMux.Handle("GET /v1/bible/plans/{planId}", withPolicy(readPolicy, 0, bibleHandler.GetPlan))
	protectedMux.Handle("PATCH /v1/bible/plans/{planId}", withPolicy(writePolicy, limits.SmallBodyBytes, bibleHandler.UpdatePlan))
	protectedMux.Handle("DELETE /v1/bible/plans/{planId}", withPolicy(writePolicy, limits.SmallBodyBytes, bibleHandler.DeletePlan))
	protectedMux.Handle("PUT /v1/bible/plans/{planId}/chapters", withPolicy(writePolicy, limits.SmallBodyBytes, bibleHandler.ToggleChapters))
	protectedMux.Handle("PUT /v1/bible/plans/{planId}/chapters/batch", withPolicy(writePolicy, limits.SmallBodyBytes, bibleHandler.ToggleChaptersBatch))
	protectedMux.Handle("GET /v1/bible/plans/{planId}/activity", withPolicy(readPolicy, 0, bibleHandler.GetActivity))
	protectedMux.Handle("GET /v1/bible/notes", withPolicy(readPolicy, 0, bibleHandler.ListNotes))
	protectedMux.Handle("POST /v1/bible/notes", withPolicy(writePolicy, limits.SmallBodyBytes, bibleHandler.CreateNote))
	protectedMux.Handle("DELETE /v1/bible/notes/{noteId}", withPolicy(writePolicy, limits.SmallBodyBytes, bibleHandler.DeleteNote))
	protectedMux.Handle("GET /v1/books", withPolicy(readPolicy, 0, booksHandler.List))
	protectedMux.Handle("POST /v1/books", withPolicy(writePolicy, limits.MaxBodyBytes, booksHandler.Create))
	protectedMux.Handle("GET /v1/books/search", withPolicy(searchPolicy, 0, booksHandler.Search))
	protectedMux.Handle("GET /v1/books/{bookId}", withPolicy(readPolicy, 0, booksHandler.GetByID))
	protectedMux.Handle("PATCH /v1/books/{bookId}", withPolicy(writePolicy, limits.MaxBodyBytes, booksHandler.Update))
	protectedMux.Handle("DELETE /v1/books/{bookId}", withPolicy(writePolicy, limits.MaxBodyBytes, booksHandler.Delete))
	protectedMux.Handle("GET /v1/books/{bookId}/quotes", withPolicy(readPolicy, 0, booksHandler.ListQuotes))
	protectedMux.Handle("POST /v1/books/{bookId}/quotes", withPolicy(writePolicy, limits.SmallBodyBytes, booksHandler.CreateQuote))
	protectedMux.Handle("DELETE /v1/books/{bookId}/quotes/{quoteId}", withPolicy(writePolicy, 0, booksHandler.DeleteQuote))
	protectedMux.Handle("GET /v1/collections", withPolicy(readPolicy, 0, collectionsHandler.List))
	protectedMux.Handle("POST /v1/collections", withPolicy(writePolicy, limits.SmallBodyBytes, collectionsHandler.Create))
	protectedMux.Handle("GET /v1/collections/{collectionId}", withPolicy(readPolicy, 0, collectionsHandler.GetByID))
	protectedMux.Handle("PATCH /v1/collections/{collectionId}", withPolicy(writePolicy, limits.SmallBodyBytes, collectionsHandler.Update))
	protectedMux.Handle("DELETE /v1/collections/{collectionId}", withPolicy(writePolicy, limits.SmallBodyBytes, collectionsHandler.Delete))
	protectedMux.Handle("GET /v1/collections/{collectionId}/items", withPolicy(readPolicy, 0, collectionsHandler.ListItems))
	protectedMux.Handle("PUT /v1/collections/{collectionId}/items/{itemId}", withPolicy(writePolicy, limits.SmallBodyBytes, collectionsHandler.AddItem))
	protectedMux.Handle("DELETE /v1/collections/{collectionId}/items/{itemId}", withPolicy(writePolicy, limits.SmallBodyBytes, collectionsHandler.RemoveItem))
	protectedMux.Handle("POST /v1/collections/{collectionId}/share", withPolicy(writePolicy, limits.SmallBodyBytes, collectionsHandler.PublishShare))
	protectedMux.Handle("DELETE /v1/collections/{collectionId}/share", withPolicy(writePolicy, limits.SmallBodyBytes, collectionsHandler.RevokeShare))
	protectedMux.Handle("GET /v1/media", withPolicy(readPolicy, 0, catalogHandler.List))
	protectedMux.Handle("POST /v1/media", withPolicy(writePolicy, limits.MaxBodyBytes, catalogHandler.Create))
	protectedMux.Handle("GET /v1/media/discover", withPolicy(searchPolicy, 0, catalogHandler.Discover))
	protectedMux.Handle("GET /v1/media/search", withPolicy(searchPolicy, 0, catalogHandler.Search))
	protectedMux.Handle("GET /v1/media/{itemId}", withPolicy(readPolicy, 0, catalogHandler.GetByID))
	protectedMux.Handle("PATCH /v1/media/{itemId}", withPolicy(writePolicy, limits.MaxBodyBytes, catalogHandler.Update))
	protectedMux.Handle("DELETE /v1/media/{itemId}", withPolicy(writePolicy, limits.MaxBodyBytes, catalogHandler.Delete))
	protectedMux.Handle("GET /v1/rankings", withPolicy(readPolicy, 0, rankingsHandler.List))
	protectedMux.Handle("GET /v1/rankings/{rankingId}", withPolicy(readPolicy, 0, rankingsHandler.Get))
	protectedMux.Handle("POST /v1/rankings/{rankingId}/entries", withPolicy(writePolicy, limits.SmallBodyBytes, rankingsHandler.AddEntry))
	protectedMux.Handle("PATCH /v1/rankings/{rankingId}/entries/{mediaItemId}", withPolicy(writePolicy, limits.SmallBodyBytes, rankingsHandler.UpdateEntry))
	protectedMux.Handle("DELETE /v1/rankings/{rankingId}/entries/{mediaItemId}", withPolicy(writePolicy, limits.SmallBodyBytes, rankingsHandler.RemoveEntry))
	protectedMux.Handle("PUT /v1/rankings/{rankingId}/order", withPolicy(writePolicy, limits.MaxBodyBytes, rankingsHandler.Reorder))
	protectedMux.Handle("POST /v1/rankings/{mediaType}/all-time/promote", withPolicy(writePolicy, limits.SmallBodyBytes, rankingsHandler.PromoteToAllTime))
	protectedMux.Handle("GET /v1/reading/sessions", withPolicy(readPolicy, 0, readingHandler.ListSessions))
	protectedMux.Handle("POST /v1/reading/sessions", withPolicy(writePolicy, limits.SmallBodyBytes, readingHandler.CreateSession))
	protectedMux.Handle("DELETE /v1/reading/sessions/{sessionId}", withPolicy(writePolicy, limits.SmallBodyBytes, readingHandler.DeleteSession))
	protectedMux.Handle("GET /v1/reading/summary", withPolicy(readPolicy, 0, readingHandler.GetSummary))
	protectedMux.Handle("GET /v1/reading/goal", withPolicy(readPolicy, 0, readingHandler.GetGoal))
	protectedMux.Handle("PUT /v1/reading/goal", withPolicy(writePolicy, limits.SmallBodyBytes, readingHandler.UpsertGoal))
	protectedMux.Handle("GET /v1/family/members", withPolicy(readPolicy, 0, familyHandler.ListMembers))
	protectedMux.Handle("PATCH /v1/family/members/{memberUid}", withPolicy(writePolicy, limits.SmallBodyBytes, familyHandler.UpdateMember))
	protectedMux.Handle("DELETE /v1/family/members/{memberUid}", withPolicy(writePolicy, limits.SmallBodyBytes, familyHandler.RemoveMember))
	protectedMux.Handle("GET /v1/family/members/{memberUid}/overview", withPolicy(readPolicy, 0, familyHandler.GetMemberOverview))
	protectedMux.Handle("GET /v1/family/members/{memberUid}/items", withPolicy(readPolicy, 0, familyHandler.ListMemberItems))
	protectedMux.Handle("GET /v1/family/invites", withPolicy(readPolicy, 0, familyHandler.ListInvites))
	protectedMux.Handle("POST /v1/family/invites", withPolicy(writePolicy, limits.SmallBodyBytes, familyHandler.CreateInvite))
	protectedMux.Handle("DELETE /v1/family/invites/{code}", withPolicy(writePolicy, limits.SmallBodyBytes, familyHandler.RevokeInvite))
	protectedMux.Handle("GET /v1/family/invites/{code}/preview", withPolicy(readPolicy, 0, familyHandler.PreviewInvite))
	protectedMux.Handle("POST /v1/family/invites/{code}/accept", withPolicy(writePolicy, limits.SmallBodyBytes, familyHandler.AcceptInvite))

	publicMux.Handle("GET /v1/shared/collections/{shareId}", withPolicy(readPolicy, 0, collectionsHandler.GetSharedShowcase))
	publicMux.Handle("/v1/", limiter.Middleware(preAuthPolicy)(httpapi.Auth(verifier)(httpapi.IdempotencyKey()(protectedMux))))

	var handler http.Handler = publicMux
	handler = httpapi.Gzip()(handler)
	handler = httpapi.SecurityHeaders()(handler)
	handler = httpapi.CORS(cfg.CORSAllowedOrigins)(handler)
	handler = httpapi.Logging(logger, protectedMux, publicMux)(handler)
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
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+port+"/health", nil)
	if err != nil {
		return 1
	}
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return 1
	}
	defer func() { _ = resp.Body.Close() }()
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
	if strings.TrimSpace(cfg.GCPProjectID) == "" {
		logger.Error("GCP_PROJECT_ID must be configured for reconcile-summaries")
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
	catalogRepo := catalog.NewFirestoreRepository(clients.Firestore)
	readingRepo := reading.NewFirestoreRepository(clients.Firestore)

	if uid != "" {
		res, err := users.ReconcileUserSummaryWithReading(ctx, uid, booksRepo, bibleRepo, catalogRepo, readingRepo)
		if err != nil {
			logger.Error("reconcile user summary failed", "uid", uid, "error", err)
			return 1
		}
		logger.Info(
			"reconciled user summary",
			"uid", res.UID,
			"books_total", res.Books.Total,
			"media_total", res.Media.Total,
			"bible_chapters_read", res.Bible.ChaptersRead,
			"reading_streak_days", res.Reading.CurrentStreakDays,
		)
		return 0
	}

	results, err := users.ReconcileAllUserSummariesWithReading(ctx, clients.Firestore, booksRepo, bibleRepo, catalogRepo, readingRepo)
	if err != nil {
		logger.Error("reconcile all summaries failed", "error", err)
		return 1
	}
	for _, res := range results {
		logger.Info(
			"reconciled user summary",
			"uid", res.UID,
			"books_total", res.Books.Total,
			"media_total", res.Media.Total,
			"bible_chapters_read", res.Bible.ChaptersRead,
			"reading_streak_days", res.Reading.CurrentStreakDays,
		)
	}
	logger.Info("reconciled all user summaries", "users_count", len(results))
	return 0
}

func main() {
	os.Exit(run())
}

func run() int {
	cfg := config.Load()

	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		return runHealthcheck(cfg.Port)
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(logger)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if len(os.Args) > 1 && os.Args[1] == "reconcile-summaries" {
		return runReconcileSummaries(ctx, logger, cfg, os.Args[2:])
	}

	handler, cleanup, err := buildApp(ctx, logger, cfg)
	if err != nil {
		logger.Error("failed to initialize application", "error", err)
		return 1
	}
	defer cleanup()

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      35 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	limits := cfg.EffectiveLimits()

	go func() {
		logger.Info(
			"starting bookself-api",
			"port", cfg.Port,
			"env", cfg.AppEnv,
			"auth_mode", cfg.AuthMode,
			"storage_backend", cfg.StorageBackend,
			"max_body_bytes", limits.MaxBodyBytes,
			"small_body_bytes", limits.SmallBodyBytes,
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
		return 1
	}
	return 0
}
