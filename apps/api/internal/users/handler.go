package users

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/family"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/rankings"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
)

type HandlerDeps struct {
	BooksRepo       books.Repository
	BibleRepo       bible.Repository
	CatalogRepo     catalog.Repository
	CollectionsRepo collections.Repository
	ReadingRepo     reading.Repository
	RankingsRepo    rankings.Repository
	FamilyRepo      family.Repository
	SummaryReader   SummaryReader
	AccountStore    AccountStore
	AuthAdmin       AuthAccountAdmin
	Now             func() time.Time
	ReauthMaxAge    time.Duration
}

type Handler struct {
	booksRepo       books.Repository
	bibleRepo       bible.Repository
	catalogRepo     catalog.Repository
	collectionsRepo collections.Repository
	readingRepo     reading.Repository
	rankingsRepo    rankings.Repository
	familyRepo      family.Repository
	summaryReader   SummaryReader
	accountStore    AccountStore
	authAdmin       AuthAccountAdmin
	now             func() time.Time
	reauthMaxAge    time.Duration
}

func NewHandler(booksRepo books.Repository, bibleRepo bible.Repository) *Handler {
	return NewHandlerWithSummaryReader(
		booksRepo,
		bibleRepo,
		NewCompositeSummaryReader(booksRepo, bibleRepo, nil),
	)
}

func NewHandlerWithSummaryReader(
	booksRepo books.Repository,
	bibleRepo bible.Repository,
	summaryReader SummaryReader,
) *Handler {
	return NewHandlerWithDependencies(HandlerDeps{
		BooksRepo:     booksRepo,
		BibleRepo:     bibleRepo,
		SummaryReader: summaryReader,
	})
}

func NewHandlerWithDependencies(deps HandlerDeps) *Handler {
	summaryReader := deps.SummaryReader
	if summaryReader == nil {
		var readingProvider ReadingSummaryProvider
		if rp, ok := deps.ReadingRepo.(ReadingSummaryProvider); ok {
			readingProvider = rp
		}
		summaryReader = NewCompositeSummaryReader(deps.BooksRepo, deps.BibleRepo, deps.CatalogRepo, readingProvider)
	}
	accountStore := deps.AccountStore
	if accountStore == nil {
		var booksPurger UserPurger
		if p, ok := deps.BooksRepo.(UserPurger); ok {
			booksPurger = p
		}
		var mediaPurger UserPurger
		if p, ok := deps.CatalogRepo.(UserPurger); ok {
			mediaPurger = p
		}
		var colPurger UserPurger
		if p, ok := deps.CollectionsRepo.(UserPurger); ok {
			colPurger = p
		}
		var readPurger UserPurger
		if p, ok := deps.ReadingRepo.(UserPurger); ok {
			readPurger = p
		}
		var biblePurger BibleUserPurger
		if p, ok := deps.BibleRepo.(BibleUserPurger); ok {
			biblePurger = p
		}
		accountStore = NewMemoryAccountStore(
			deps.BibleRepo,
			booksPurger,
			mediaPurger,
			colPurger,
			readPurger,
			biblePurger,
		)
	}
	nowFn := deps.Now
	if nowFn == nil {
		nowFn = func() time.Time { return time.Now().UTC() }
	}
	reauthMaxAge := deps.ReauthMaxAge
	if reauthMaxAge <= 0 {
		reauthMaxAge = DefaultReauthMaxAge
	}

	return &Handler{
		booksRepo:       deps.BooksRepo,
		bibleRepo:       deps.BibleRepo,
		catalogRepo:     deps.CatalogRepo,
		collectionsRepo: deps.CollectionsRepo,
		readingRepo:     deps.ReadingRepo,
		rankingsRepo:    deps.RankingsRepo,
		familyRepo:      deps.FamilyRepo,
		summaryReader:   summaryReader,
		accountStore:    accountStore,
		authAdmin:       deps.AuthAdmin,
		now:             nowFn,
		reauthMaxAge:    reauthMaxAge,
	}
}

type DashboardSummary struct {
	Books     books.Summary            `json:"books"`
	Media     catalog.Summary          `json:"media"`
	Bible     bible.Summary            `json:"bible"`
	Reading   reading.DashboardSummary `json:"reading"`
	UpdatedAt time.Time                `json:"updatedAt"`
}

func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	identity, ok := httpapi.AuthIdentityFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	profile, err := h.accountStore.GetProfile(r.Context(), identity)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load profile")
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, profile)
}

func (h *Handler) UpdateTimezone(w http.ResponseWriter, r *http.Request) {
	h.UpdateProfile(w, r)
}

func (h *Handler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	identity, ok := httpapi.AuthIdentityFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var raw struct {
		DisplayName httpapi.Optional[string] `json:"displayName"`
		Timezone    httpapi.Optional[string] `json:"timezone"`
		Preferences *UpdatePreferencesInput  `json:"preferences"`
	}
	if !httpapi.DecodeJSON(w, r, &raw) {
		return
	}

	if raw.Timezone.Set && raw.Timezone.Value == nil {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "timezone must be a valid IANA timezone")
		return
	}

	input := UpdateProfileInput{
		DisplayName: raw.DisplayName,
		Timezone:    raw.Timezone.Value,
		Preferences: raw.Preferences,
	}

	profile, err := h.accountStore.UpdateProfile(r.Context(), identity, input)
	if err != nil {
		switch {
		case errors.Is(err, bible.ErrInvalidTimezone):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "timezone must be a valid IANA timezone")
		case errors.Is(err, ErrEmptyUpdate),
			errors.Is(err, ErrInvalidDisplayName),
			errors.Is(err, ErrInvalidPreference):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to save profile")
		}
		return
	}

	if raw.DisplayName.Set && h.authAdmin != nil && !identity.IsDevToken {
		if syncErr := h.authAdmin.UpdateDisplayName(r.Context(), identity.UID, profile.DisplayName); syncErr != nil {
			slog.WarnContext(r.Context(), "failed to sync displayName to auth provider", "uid", identity.UID, "error", syncErr)
		}
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, profile)
}

func (h *Handler) ExportAccount(w http.ResponseWriter, r *http.Request) {
	identity, ok := httpapi.AuthIdentityFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	uid := identity.UID
	now := h.now().UTC()

	var (
		profile         UserProfile
		summary         DashboardSummary
		booksList       []catalog.BookItem
		bookQuotesList  = []books.BookQuote{}
		mediaList       []catalog.MediaItem
		collectionsList []collections.Collection
		sessionsList    []reading.Session
		readingGoal     *reading.Goal
		biblePlans      = []bible.Plan{}
		bibleActivity   = []bible.ActivityMonth{}
		bibleNotesList  = []bible.Note{}
		rankingsList    = []rankings.Ranking{}
		familyMembers   = []family.Member{}
		familyInvites   = []family.Invite{}
		activePlanID    *string

		errMu     sync.Mutex
		firstErr  error
		errDetail string
		wg        sync.WaitGroup
	)
	recordErr := func(detail string, err error) {
		errMu.Lock()
		if firstErr == nil {
			firstErr = err
			errDetail = detail
			cancel()
		}
		errMu.Unlock()
	}

	wg.Add(10)
	go func() {
		defer wg.Done()
		var err error
		profile, err = h.accountStore.GetProfile(ctx, identity)
		if err != nil {
			recordErr("failed to load profile for export", err)
		}
	}()
	go func() {
		defer wg.Done()
		var err error
		summary, err = h.summaryReader.ReadSummary(ctx, uid)
		if err != nil {
			recordErr("failed to load summary for export", err)
		}
	}()
	go func() {
		defer wg.Done()
		var err error
		booksList, err = h.exportAllBooks(ctx, uid)
		if err != nil {
			recordErr("failed to load books for export", err)
			return
		}
		quotes, qErr := h.exportAllBookQuotes(ctx, uid, booksList)
		if qErr != nil {
			recordErr("failed to load book quotes for export", qErr)
			return
		}
		bookQuotesList = quotes
	}()
	go func() {
		defer wg.Done()
		var err error
		mediaList, err = h.exportAllMedia(ctx, uid)
		if err != nil {
			recordErr("failed to load media items for export", err)
		}
	}()
	go func() {
		defer wg.Done()
		var err error
		collectionsList, err = h.exportAllCollections(ctx, uid)
		if err != nil {
			recordErr("failed to load collections for export", err)
		}
	}()
	go func() {
		defer wg.Done()
		var err error
		sessionsList, err = h.exportAllReadingSessions(ctx, uid)
		if err != nil {
			recordErr("failed to load reading sessions for export", err)
		}
	}()
	go func() {
		defer wg.Done()
		if h.readingRepo == nil {
			return
		}
		goal, goalErr := h.readingRepo.GetGoal(ctx, uid)
		if goalErr != nil {
			recordErr("failed to load reading goal for export", goalErr)
			return
		}
		readingGoal = goal
	}()
	go func() {
		defer wg.Done()
		if h.bibleRepo == nil {
			return
		}
		plans, plansErr := h.bibleRepo.ListPlans(ctx, uid)
		if plansErr != nil {
			recordErr("failed to load bible plans for export", plansErr)
			return
		}
		if plans != nil {
			biblePlans = plans
		}
		storedActive, activeErr := h.bibleRepo.GetActivePlanID(ctx, uid)
		if activeErr != nil {
			recordErr("failed to load active bible plan for export", activeErr)
			return
		}
		activePlanID = bible.ResolveActivePlanID(biblePlans, storedActive)

		activity, actErr := h.bibleRepo.ExportActivity(ctx, uid)
		if actErr != nil {
			recordErr("failed to load bible activity for export", actErr)
			return
		}
		if activity != nil {
			bibleActivity = activity
		}

		notes, notesErr := h.exportAllBibleNotes(ctx, uid)
		if notesErr != nil {
			recordErr("failed to load bible notes for export", notesErr)
			return
		}
		bibleNotesList = notes
	}()
	go func() {
		defer wg.Done()
		if h.rankingsRepo == nil {
			return
		}
		all, err := h.exportAllRankings(ctx, uid)
		if err != nil {
			recordErr("failed to load rankings for export", err)
			return
		}
		rankingsList = all
	}()
	go func() {
		defer wg.Done()
		if h.familyRepo == nil {
			return
		}
		members, mErr := h.familyRepo.ListMembers(ctx, uid)
		if mErr != nil {
			recordErr("failed to load family members for export", mErr)
			return
		}
		if members != nil {
			familyMembers = members
		}
		invites, iErr := h.familyRepo.ListInvites(ctx, uid)
		if iErr != nil {
			recordErr("failed to load family invites for export", iErr)
			return
		}
		if invites != nil {
			familyInvites = invites
		}
	}()
	wg.Wait()

	if firstErr != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", errDetail)
		return
	}

	payload := AccountExport{
		SchemaVersion: AccountExportSchemaVersion,
		ExportedAt:    now,
		Account: AccountExportProfile{
			UID:               profile.UID,
			Email:             profile.Email,
			EmailVerified:     profile.EmailVerified,
			AuthProvider:      profile.AuthProvider,
			DisplayName:       profile.DisplayName,
			Timezone:          profile.Timezone,
			Preferences:       profile.Preferences,
			CreatedAt:         profile.CreatedAt,
			UpdatedAt:         profile.UpdatedAt,
			ActiveBiblePlanID: activePlanID,
			ReadingGoal:       readingGoal,
		},
		Summary:         summary,
		Books:           booksList,
		BookQuotes:      bookQuotesList,
		MediaItems:      mediaList,
		Collections:     collectionsList,
		ReadingSessions: sessionsList,
		BiblePlans:      biblePlans,
		BibleActivity:   bibleActivity,
		BibleNotes:      bibleNotesList,
		Rankings:        rankingsList,
		FamilyMembers:   familyMembers,
		FamilyInvites:   familyInvites,
		Counts: AccountExportCounts{
			Books:               len(booksList),
			BookQuotes:          len(bookQuotesList),
			MediaItems:          len(mediaList),
			Collections:         len(collectionsList),
			ReadingSessions:     len(sessionsList),
			BiblePlans:          len(biblePlans),
			BibleActivityMonths: len(bibleActivity),
			BibleNotes:          len(bibleNotesList),
			Rankings:            len(rankingsList),
			FamilyMembers:       len(familyMembers),
			FamilyInvites:       len(familyInvites),
		},
	}

	filename := fmt.Sprintf("bookself-conta-%s.json", now.Format("2006-01-02"))
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	_ = httpapi.WriteJSON(w, http.StatusOK, payload)
}

func (h *Handler) exportAllBooks(ctx context.Context, uid string) ([]catalog.BookItem, error) {
	if h.booksRepo == nil {
		return []catalog.BookItem{}, nil
	}
	out := make([]catalog.BookItem, 0)
	cursor := ""
	for {
		res, err := h.booksRepo.List(ctx, uid, books.ListParams{Limit: 50, Cursor: cursor})
		if err != nil {
			return nil, err
		}
		out = append(out, res.Items...)
		if res.NextCursor == nil || *res.NextCursor == "" {
			break
		}
		cursor = *res.NextCursor
	}
	return out, nil
}

func (h *Handler) exportAllMedia(ctx context.Context, uid string) ([]catalog.MediaItem, error) {
	if h.catalogRepo == nil {
		return []catalog.MediaItem{}, nil
	}
	out := make([]catalog.MediaItem, 0)
	cursor := ""
	for {
		res, err := h.catalogRepo.List(ctx, uid, catalog.ListParams{Limit: 50, Cursor: cursor})
		if err != nil {
			return nil, err
		}
		out = append(out, res.Items...)
		if res.NextCursor == nil || *res.NextCursor == "" {
			break
		}
		cursor = *res.NextCursor
	}
	return out, nil
}

func (h *Handler) exportAllCollections(ctx context.Context, uid string) ([]collections.Collection, error) {
	if h.collectionsRepo == nil {
		return []collections.Collection{}, nil
	}
	out := make([]collections.Collection, 0)
	cursor := ""
	for {
		res, err := h.collectionsRepo.List(ctx, uid, collections.ListParams{Status: "all", Limit: 50, Cursor: cursor})
		if err != nil {
			return nil, err
		}
		out = append(out, res.Items...)
		if res.NextCursor == nil || *res.NextCursor == "" {
			break
		}
		cursor = *res.NextCursor
	}
	return out, nil
}

func (h *Handler) exportAllReadingSessions(ctx context.Context, uid string) ([]reading.Session, error) {
	if h.readingRepo == nil {
		return []reading.Session{}, nil
	}
	out := make([]reading.Session, 0)
	cursor := ""
	for {
		res, err := h.readingRepo.ListSessions(ctx, uid, reading.ListSessionsParams{Limit: 50, Cursor: cursor})
		if err != nil {
			return nil, err
		}
		out = append(out, res.Items...)
		if res.NextCursor == nil || *res.NextCursor == "" {
			break
		}
		cursor = *res.NextCursor
	}
	return out, nil
}

func (h *Handler) exportAllBookQuotes(ctx context.Context, uid string, booksList []catalog.BookItem) ([]books.BookQuote, error) {
	if h.booksRepo == nil || len(booksList) == 0 {
		return []books.BookQuote{}, nil
	}
	out := make([]books.BookQuote, 0)
	for _, b := range booksList {
		if b.QuotesCount <= 0 {
			continue
		}
		cursor := ""
		for {
			res, err := h.booksRepo.ListQuotes(ctx, uid, b.ID, books.ListQuotesParams{Limit: 50, Cursor: cursor})
			if err != nil {
				if errors.Is(err, books.ErrBookNotFound) {
					break
				}
				return nil, err
			}
			out = append(out, res.Items...)
			if res.NextCursor == nil || *res.NextCursor == "" {
				break
			}
			cursor = *res.NextCursor
		}
	}
	return out, nil
}

func (h *Handler) exportAllBibleNotes(ctx context.Context, uid string) ([]bible.Note, error) {
	if h.bibleRepo == nil {
		return []bible.Note{}, nil
	}
	out := make([]bible.Note, 0)
	cursor := ""
	for {
		res, err := h.bibleRepo.ListNotes(ctx, uid, bible.ListNotesParams{Limit: 50, Cursor: cursor})
		if err != nil {
			return nil, err
		}
		out = append(out, res.Items...)
		if res.NextCursor == nil || *res.NextCursor == "" {
			break
		}
		cursor = *res.NextCursor
	}
	return out, nil
}

func (h *Handler) exportAllRankings(ctx context.Context, uid string) ([]rankings.Ranking, error) {
	if h.rankingsRepo == nil {
		return []rankings.Ranking{}, nil
	}
	out := make([]rankings.Ranking, 0)
	for _, mt := range []catalog.MediaType{catalog.MediaTypeBook, catalog.MediaTypeMovie} {
		summaries, err := h.rankingsRepo.List(ctx, uid, mt)
		if err != nil {
			return nil, err
		}
		for _, s := range summaries {
			if s.EntryCount <= 0 {
				continue
			}
			rk, rkErr := h.rankingsRepo.Get(ctx, uid, s.ID)
			if rkErr != nil {
				return nil, rkErr
			}
			out = append(out, rk)
		}
	}
	return out, nil
}

func (h *Handler) DeleteAccount(w http.ResponseWriter, r *http.Request) {
	identity, ok := httpapi.AuthIdentityFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var input struct {
		Confirmation string `json:"confirmation"`
	}
	if !httpapi.DecodeJSON(w, r, &input) {
		return
	}
	if strings.TrimSpace(input.Confirmation) != AccountDeleteConfirmation {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "confirmation must be EXCLUIR")
		return
	}

	now := h.now().UTC()
	if !identity.IsDevToken {
		if identity.AuthTime.IsZero() || now.Sub(identity.AuthTime) > h.reauthMaxAge {
			httpapi.WriteError(
				w,
				http.StatusForbidden,
				"reauthentication_required",
				"Reautenticação recente obrigatória antes de excluir a conta.",
			)
			return
		}
	}

	counts, verifiedEmpty, err := h.accountStore.DeleteAccountData(r.Context(), identity.UID)
	if err != nil || !verifiedEmpty {
		slog.ErrorContext(r.Context(), "failed to purge account data", "uid", identity.UID, "verified_empty", verifiedEmpty, "error", err)
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete account data")
		return
	}

	authDeleted := false
	if h.authAdmin != nil && !identity.IsDevToken {
		if err := h.authAdmin.DeleteUser(r.Context(), identity.UID); err != nil {
			slog.ErrorContext(r.Context(), "failed to delete firebase auth user after data wipe", "uid", identity.UID, "error", err)
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to remove authentication account; retry deletion")
			return
		}
		authDeleted = true
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, AccountDeletionResponse{
		Deleted:       true,
		UID:           identity.UID,
		DeletedAt:     now,
		AuthDeleted:   authDeleted,
		VerifiedEmpty: verifiedEmpty,
		DeletedCounts: counts,
	})
}

func (h *Handler) DashboardSummary(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	summary, err := h.summaryReader.ReadSummary(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load dashboard summary")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, summary)
}
