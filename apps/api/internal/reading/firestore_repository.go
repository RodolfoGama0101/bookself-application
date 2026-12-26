package reading

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync/atomic"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type FirestoreRepository struct {
	client    *firestore.Client
	readCount atomic.Int64
}

func NewFirestoreRepository(client *firestore.Client) *FirestoreRepository {
	return &FirestoreRepository{client: client}
}

func (r *FirestoreRepository) ReadCount() int64 {
	return r.readCount.Load()
}

func (r *FirestoreRepository) ResetReadCount() {
	r.readCount.Store(0)
}

type fsSessionDoc struct {
	MediaItemID     string    `firestore:"mediaItemId"`
	BookTitle       string    `firestore:"bookTitle"`
	BookAuthor      string    `firestore:"bookAuthor"`
	MediaType       string    `firestore:"mediaType"`
	Kind            string    `firestore:"kind"`
	Source          string    `firestore:"source"`
	Amount          int       `firestore:"amount"`
	Unit            string    `firestore:"unit"`
	FromPage        int       `firestore:"fromPage"`
	ToPage          int       `firestore:"toPage"`
	FromTotalPages  *int      `firestore:"fromTotalPages,omitempty"`
	ToTotalPages    *int      `firestore:"toTotalPages,omitempty"`
	DurationMinutes *int      `firestore:"durationMinutes,omitempty"`
	CompletedBook   bool      `firestore:"completedBook"`
	LoggedDate      string    `firestore:"loggedDate"`
	Timezone        string    `firestore:"timezone"`
	Note            string    `firestore:"note"`
	CreatedAt       time.Time `firestore:"createdAt"`
}

type fsBookDetails struct {
	Author      string `firestore:"author"`
	ISBN        string `firestore:"isbn,omitempty"`
	Publisher   string `firestore:"publisher,omitempty"`
	TotalPages  int    `firestore:"totalPages"`
	CurrentPage int    `firestore:"currentPage"`
	Format      string `firestore:"format"`
}

type fsBookDoc struct {
	Type          string                   `firestore:"type"`
	Title         string                   `firestore:"title"`
	TitleLower    string                   `firestore:"titleLower"`
	SearchTokens  []string                 `firestore:"searchTokens,omitempty"`
	CoverURL      *string                  `firestore:"coverUrl"`
	Status        string                   `firestore:"status"`
	Rating        *int                     `firestore:"rating"`
	Tags          []string                 `firestore:"tags"`
	CollectionIDs []string                 `firestore:"collectionIds"`
	Notes         string                   `firestore:"notes"`
	QuotesCount   int                      `firestore:"quotesCount"`
	RankSummary   *catalog.ItemRankSummary `firestore:"rankSummary,omitempty"`
	Details       fsBookDetails            `firestore:"details"`
	StartedAt     *time.Time               `firestore:"startedAt"`
	FinishedAt    *time.Time               `firestore:"finishedAt"`
	CreatedAt     time.Time                `firestore:"createdAt"`
	UpdatedAt     time.Time                `firestore:"updatedAt"`
}

type fsUserDoc struct {
	Timezone    string `firestore:"timezone"`
	ReadingGoal *Goal  `firestore:"readingGoal"`
}

func (r *FirestoreRepository) userDoc(uid string) *firestore.DocumentRef {
	return r.client.Collection("users").Doc(uid)
}

func (r *FirestoreRepository) logsCollection(uid string) *firestore.CollectionRef {
	return r.userDoc(uid).Collection("consumptionLogs")
}

func (r *FirestoreRepository) mediaCollection(uid string) *firestore.CollectionRef {
	return r.userDoc(uid).Collection("mediaItems")
}

func (r *FirestoreRepository) summaryDoc(uid string) *firestore.DocumentRef {
	return r.userDoc(uid).Collection("stats").Doc("summary")
}

func docToSession(id string, d fsSessionDoc) Session {
	kind := SessionKind(d.Kind)
	if !IsValidSessionKind(kind) {
		kind = KindReading
	}
	source := SessionSource(d.Source)
	if !IsValidSessionSource(source) {
		source = SourceManual
	}
	mediaType := catalog.MediaType(d.MediaType)
	if mediaType == "" {
		mediaType = catalog.MediaTypeBook
	}
	unit := d.Unit
	if unit == "" {
		unit = "pages"
	}
	tz := d.Timezone
	if tz == "" {
		tz = DefaultTimezone
	}
	return Session{
		ID:              id,
		BookID:          d.MediaItemID,
		BookTitle:       d.BookTitle,
		BookAuthor:      d.BookAuthor,
		MediaType:       mediaType,
		Kind:            kind,
		Source:          source,
		Amount:          d.Amount,
		Unit:            unit,
		FromPage:        d.FromPage,
		ToPage:          d.ToPage,
		FromTotalPages:  cloneIntPtr(d.FromTotalPages),
		ToTotalPages:    cloneIntPtr(d.ToTotalPages),
		DurationMinutes: cloneIntPtr(d.DurationMinutes),
		CompletedBook:   d.CompletedBook,
		LoggedDate:      d.LoggedDate,
		Timezone:        tz,
		Note:            d.Note,
		CreatedAt:       d.CreatedAt,
	}
}

func fsDocToBook(id string, d fsBookDoc) catalog.BookItem {
	var isbnPtr *string
	if d.Details.ISBN != "" {
		v := d.Details.ISBN
		isbnPtr = &v
	}
	var pubPtr *string
	if d.Details.Publisher != "" {
		v := d.Details.Publisher
		pubPtr = &v
	}
	tags := d.Tags
	if tags == nil {
		tags = []string{}
	}
	colIDs := d.CollectionIDs
	if colIDs == nil {
		colIDs = []string{}
	}
	return catalog.BookItem{
		ID:            id,
		Type:          catalog.MediaTypeBook,
		Title:         d.Title,
		CoverURL:      d.CoverURL,
		Status:        catalog.MediaStatus(d.Status),
		Rating:        d.Rating,
		Tags:          tags,
		CollectionIDs: colIDs,
		Notes:         d.Notes,
		QuotesCount:   d.QuotesCount,
		RankSummary:   catalog.CloneItemRankSummary(d.RankSummary),
		Details: catalog.BookDetails{
			Author:      d.Details.Author,
			ISBN:        isbnPtr,
			Publisher:   pubPtr,
			TotalPages:  d.Details.TotalPages,
			CurrentPage: d.Details.CurrentPage,
			Format:      catalog.BookFormat(d.Details.Format),
		},
		StartedAt:  d.StartedAt,
		FinishedAt: d.FinishedAt,
		CreatedAt:  d.CreatedAt,
		UpdatedAt:  d.UpdatedAt,
	}
}

func readDashboardSummariesInTx(tx *firestore.Transaction, summaryRef *firestore.DocumentRef, readCount *atomic.Int64) (books.Summary, bool, fsReadingSummary, error) {
	readCount.Add(1)
	snap, err := tx.Get(summaryRef)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return books.Summary{}, false, fsReadingSummary{}, nil
		}
		return books.Summary{}, false, fsReadingSummary{}, fmt.Errorf("read dashboard summary: %w", err)
	}
	var raw struct {
		Books   *books.Summary    `firestore:"books"`
		Reading *fsReadingSummary `firestore:"reading"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return books.Summary{}, false, fsReadingSummary{}, fmt.Errorf("decode dashboard summary: %w", err)
	}
	var booksSum books.Summary
	var hasBooks bool
	if raw.Books != nil {
		booksSum = *raw.Books
		hasBooks = true
	}
	var readingSum fsReadingSummary
	if raw.Reading != nil {
		readingSum = *raw.Reading
	}
	return booksSum, hasBooks, readingSum, nil
}

func readBooksSummaryInTx(tx *firestore.Transaction, summaryRef *firestore.DocumentRef, readCount *atomic.Int64) (books.Summary, bool, error) {
	booksSum, hasBooks, _, err := readDashboardSummariesInTx(tx, summaryRef, readCount)
	return booksSum, hasBooks, err
}

func (r *FirestoreRepository) ListSessions(ctx context.Context, uid string, params ListSessionsParams) (ListSessionsResult, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	filterHash := SessionsFilterHash(params)
	var cur Cursor
	hasCursor := false
	if params.Cursor != "" {
		var err error
		cur, err = DecodeCursor(params.Cursor, filterHash)
		if err != nil {
			return ListSessionsResult{}, ErrInvalidCursor
		}
		hasCursor = true
	}

	q := r.logsCollection(uid).Query
	if bookID := strings.TrimSpace(params.BookID); bookID != "" {
		q = q.Where("mediaItemId", "==", bookID)
	}
	if params.Kind != nil {
		q = q.Where("kind", "==", string(*params.Kind))
	}
	if from := strings.TrimSpace(params.From); from != "" {
		q = q.Where("loggedDate", ">=", from)
	}
	if to := strings.TrimSpace(params.To); to != "" {
		q = q.Where("loggedDate", "<=", to)
	}

	q = q.OrderBy("loggedDate", firestore.Desc).OrderBy("createdAt", firestore.Desc).OrderBy(firestore.DocumentID, firestore.Desc)
	if hasCursor {
		q = q.StartAfter(cur.LoggedDate, cur.Time(), cur.ID)
	}
	q = q.Limit(limit + 1)

	iter := q.Documents(ctx)
	defer iter.Stop()

	items := make([]Session, 0, limit)
	var nextCursor *string

	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return ListSessionsResult{}, fmt.Errorf("iterate reading sessions: %w", err)
		}
		r.readCount.Add(1)

		var d fsSessionDoc
		if err := doc.DataTo(&d); err != nil {
			return ListSessionsResult{}, fmt.Errorf("decode reading session %s: %w", doc.Ref.ID, err)
		}
		s := docToSession(doc.Ref.ID, d)
		if len(items) < limit {
			items = append(items, s)
		} else {
			last := items[len(items)-1]
			encoded := EncodeCursor(last.LoggedDate, last.CreatedAt, last.ID, filterHash)
			nextCursor = &encoded
			break
		}
	}

	return ListSessionsResult{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func (r *FirestoreRepository) CreateSession(ctx context.Context, uid string, input CreateSessionInput) (CreateSessionResult, error) {
	op := "reading.session.create"
	logRef := r.logsCollection(uid).NewDoc()
	bookRef := r.mediaCollection(uid).Doc(input.BookID)
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)

	var result CreateSessionResult
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		result = CreateSessionResult{}

		// 1. All Firestore reads first (idempotency, user, book, summary).
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(input)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
			r.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[CreateSessionResult](rec)
				if decErr != nil {
					return decErr
				}
				result = decoded
				return nil
			}
		}

		tzName := DefaultTimezone
		r.readCount.Add(1)
		userSnap, userErr := tx.Get(userRef)
		if userErr != nil && status.Code(userErr) != codes.NotFound {
			return fmt.Errorf("read user profile: %w", userErr)
		}
		if userErr == nil {
			var u fsUserDoc
			if err := userSnap.DataTo(&u); err != nil {
				return fmt.Errorf("decode user profile: %w", err)
			}
			tzName = accountLocation(u.Timezone).String()
		}

		r.readCount.Add(1)
		bookSnap, bookErr := tx.Get(bookRef)
		if bookErr != nil {
			if status.Code(bookErr) == codes.NotFound {
				return ErrBookNotFound
			}
			return fmt.Errorf("read book %s: %w", input.BookID, bookErr)
		}
		var bDoc fsBookDoc
		if err := bookSnap.DataTo(&bDoc); err != nil {
			return fmt.Errorf("decode book %s: %w", input.BookID, err)
		}
		if bDoc.Type != string(catalog.MediaTypeBook) {
			return ErrBookNotFound
		}
		curBook := fsDocToBook(bookSnap.Ref.ID, bDoc)

		now := time.Now().UTC().Truncate(time.Microsecond)
		session, nextBook, bookUpdated, transErr := resolveSessionTransition(curBook, input, tzName, now)
		if transErr != nil {
			return transErr
		}
		session.ID = logRef.ID

		baseSummary, hasSummary, baseReadingSummary, sumErr := readDashboardSummariesInTx(tx, summaryRef, &r.readCount)
		if sumErr != nil {
			return sumErr
		}

		// 2. All Firestore writes after all reads.
		sessionDoc := fsSessionDoc{
			MediaItemID:     session.BookID,
			BookTitle:       session.BookTitle,
			BookAuthor:      session.BookAuthor,
			MediaType:       string(session.MediaType),
			Kind:            string(session.Kind),
			Source:          string(session.Source),
			Amount:          session.Amount,
			Unit:            session.Unit,
			FromPage:        session.FromPage,
			ToPage:          session.ToPage,
			FromTotalPages:  session.FromTotalPages,
			ToTotalPages:    session.ToTotalPages,
			DurationMinutes: session.DurationMinutes,
			CompletedBook:   session.CompletedBook,
			LoggedDate:      session.LoggedDate,
			Timezone:        session.Timezone,
			Note:            session.Note,
			CreatedAt:       session.CreatedAt,
		}
		if err := tx.Set(logRef, sessionDoc); err != nil {
			return fmt.Errorf("create reading session: %w", err)
		}

		today, _ := accountToday(now, tzName)
		nextReadingSummary := ApplySessionToSummary(baseReadingSummary, session, curBook.Title, curBook.Details.Author, today)
		summaryPatch := map[string]any{
			"reading":   nextReadingSummary,
			"timezone":  tzName,
			"updatedAt": now,
		}

		if bookUpdated {
			if err := tx.Update(bookRef, []firestore.Update{
				{Path: "status", Value: string(nextBook.Status)},
				{Path: "details.totalPages", Value: nextBook.Details.TotalPages},
				{Path: "details.currentPage", Value: nextBook.Details.CurrentPage},
				{Path: "startedAt", Value: nextBook.StartedAt},
				{Path: "finishedAt", Value: nextBook.FinishedAt},
				{Path: "updatedAt", Value: nextBook.UpdatedAt},
			}); err != nil {
				return fmt.Errorf("sync book progress: %w", err)
			}

			delta := books.DeltaForUpdate(curBook.Status, curBook.Details.CurrentPage, nextBook.Status, nextBook.Details.CurrentPage)
			if !delta.IsZero() || !hasSummary {
				summaryPatch["books"] = books.ApplySummaryDelta(baseSummary, delta)
			}
		}

		if err := tx.Set(summaryRef, summaryPatch, firestore.MergeAll); err != nil {
			return fmt.Errorf("sync reading dashboard summary: %w", err)
		}

		res := CreateSessionResult{
			Session: session,
			Book:    nextBook,
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, logRef.ID, res, now); err != nil {
				return err
			}
		}

		result = res
		return nil
	})
	if err != nil {
		return CreateSessionResult{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) DeleteSession(ctx context.Context, uid, sessionID string, revertProgress bool) error {
	op := fmt.Sprintf("reading.session.delete:%s:%t", sessionID, revertProgress)
	logRef := r.logsCollection(uid).Doc(sessionID)
	summaryRef := r.summaryDoc(uid)

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		// 1. Reads first.
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(struct {
				ID     string `json:"id"`
				Revert bool   `json:"revert"`
			}{ID: sessionID, Revert: revertProgress})
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
			r.readCount.Add(1)
			_, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				return nil
			}
		}

		r.readCount.Add(1)
		snap, err := tx.Get(logRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrSessionNotFound
			}
			return fmt.Errorf("read reading session %s: %w", sessionID, err)
		}
		var d fsSessionDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode reading session %s: %w", sessionID, err)
		}
		session := docToSession(sessionID, d)

		now := time.Now().UTC().Truncate(time.Microsecond)
		var bookRef *firestore.DocumentRef
		var bDoc fsBookDoc
		var curBook catalog.BookItem
		var nextBook catalog.BookItem
		var shouldUpdateBook bool
		var baseSummary books.Summary
		var hasSummary bool

		if revertProgress && session.BookID != "" {
			bookRef = r.mediaCollection(uid).Doc(session.BookID)
			r.readCount.Add(1)
			bookSnap, bookErr := tx.Get(bookRef)
			if bookErr != nil && status.Code(bookErr) != codes.NotFound {
				return fmt.Errorf("read book %s for revert: %w", session.BookID, bookErr)
			}
			if bookErr == nil {
				if err := bookSnap.DataTo(&bDoc); err == nil && bDoc.Type == string(catalog.MediaTypeBook) {
					curBook = fsDocToBook(bookSnap.Ref.ID, bDoc)
					nextBook, shouldUpdateBook = revertBookForSession(curBook, session, now)
					if shouldUpdateBook {
						var sumErr error
						baseSummary, hasSummary, sumErr = readBooksSummaryInTx(tx, summaryRef, &r.readCount)
						if sumErr != nil {
							return sumErr
						}
					}
				}
			}
		}

		// 2. Writes.
		if err := tx.Delete(logRef); err != nil {
			return fmt.Errorf("delete reading session %s: %w", sessionID, err)
		}
		if shouldUpdateBook && bookRef != nil {
			if err := tx.Update(bookRef, []firestore.Update{
				{Path: "status", Value: string(nextBook.Status)},
				{Path: "details.totalPages", Value: nextBook.Details.TotalPages},
				{Path: "details.currentPage", Value: nextBook.Details.CurrentPage},
				{Path: "finishedAt", Value: nextBook.FinishedAt},
				{Path: "updatedAt", Value: nextBook.UpdatedAt},
			}); err != nil {
				return fmt.Errorf("revert book progress %s: %w", session.BookID, err)
			}
			delta := books.DeltaForUpdate(curBook.Status, curBook.Details.CurrentPage, nextBook.Status, nextBook.Details.CurrentPage)
			if !delta.IsZero() || !hasSummary {
				nextSummary := books.ApplySummaryDelta(baseSummary, delta)
				if err := tx.Set(summaryRef, map[string]any{
					"books":     nextSummary,
					"updatedAt": now,
				}, firestore.MergeAll); err != nil {
					return fmt.Errorf("sync books summary on revert: %w", err)
				}
			}
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, sessionID, nil, now); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	_, _ = r.ReconcileSummary(ctx, uid)
	return nil
}

const (
	summaryMaxQueryDocs   = 2000
	reconcileMaxQueryDocs = 500
)

func (r *FirestoreRepository) ReconcileSummary(ctx context.Context, uid string) (DashboardSummary, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)
	tzName := DefaultTimezone

	r.readCount.Add(1)
	userSnap, userErr := r.userDoc(uid).Get(ctx)
	if userErr != nil && status.Code(userErr) != codes.NotFound {
		return DashboardSummary{}, fmt.Errorf("read user profile for reading reconcile: %w", userErr)
	}
	if userErr == nil {
		var u fsUserDoc
		if err := userSnap.DataTo(&u); err == nil && strings.TrimSpace(u.Timezone) != "" {
			tzName = accountLocation(u.Timezone).String()
		}
	}

	today, _ := accountToday(now, tzName)
	iter := r.logsCollection(uid).
		OrderBy("loggedDate", firestore.Desc).
		OrderBy("createdAt", firestore.Desc).
		Limit(reconcileMaxQueryDocs).
		Documents(ctx)
	defer iter.Stop()

	sessions := make([]Session, 0)
	for {
		doc, iterErr := iter.Next()
		if errors.Is(iterErr, iterator.Done) {
			break
		}
		if iterErr != nil {
			return DashboardSummary{}, fmt.Errorf("query reading logs for reconcile: %w", iterErr)
		}
		r.readCount.Add(1)
		var d fsSessionDoc
		if err := doc.DataTo(&d); err != nil {
			return DashboardSummary{}, fmt.Errorf("decode reading session %s: %w", doc.Ref.ID, err)
		}
		sessions = append(sessions, docToSession(doc.Ref.ID, d))
	}

	recomputed := RecomputeSummary(sessions, today)
	if _, err := r.summaryDoc(uid).Set(ctx, map[string]any{
		"reading":   recomputed,
		"updatedAt": now,
	}, firestore.MergeAll); err != nil {
		return DashboardSummary{}, fmt.Errorf("write reconciled reading summary: %w", err)
	}
	return recomputed.toDashboardSummary(today), nil
}

func (r *FirestoreRepository) querySummarySessions(ctx context.Context, uid string, start, end time.Time, bookID string) ([]Session, error) {
	q := r.logsCollection(uid).
		Where("loggedDate", ">=", start.Format(civilDateLayout)).
		Where("loggedDate", "<=", end.Format(civilDateLayout))
	if trimmedBookID := strings.TrimSpace(bookID); trimmedBookID != "" {
		q = q.Where("mediaItemId", "==", trimmedBookID)
	}
	q = q.OrderBy("loggedDate", firestore.Desc).
		OrderBy("createdAt", firestore.Desc).
		Limit(summaryMaxQueryDocs)

	iter := q.Documents(ctx)
	defer iter.Stop()

	var sessions []Session
	for {
		doc, iterErr := iter.Next()
		if errors.Is(iterErr, iterator.Done) {
			break
		}
		if iterErr != nil {
			return nil, fmt.Errorf("query reading summary logs: %w", iterErr)
		}
		r.readCount.Add(1)

		var d fsSessionDoc
		if err := doc.DataTo(&d); err != nil {
			return nil, fmt.Errorf("decode reading session %s: %w", doc.Ref.ID, err)
		}
		sessions = append(sessions, docToSession(doc.Ref.ID, d))
	}
	return sessions, nil
}

func (r *FirestoreRepository) GetSummary(ctx context.Context, uid string, params SummaryParams) (SummaryResponse, error) {
	now := time.Now().UTC().Truncate(time.Microsecond)

	tzName := DefaultTimezone
	var goalPtr *Goal

	r.readCount.Add(1)
	userSnap, userErr := r.userDoc(uid).Get(ctx)
	if userErr != nil && status.Code(userErr) != codes.NotFound {
		return SummaryResponse{}, fmt.Errorf("read user profile: %w", userErr)
	}
	if userErr == nil {
		var u fsUserDoc
		if err := userSnap.DataTo(&u); err != nil {
			return SummaryResponse{}, fmt.Errorf("decode user profile: %w", err)
		}
		tzName = accountLocation(u.Timezone).String()
		if u.ReadingGoal != nil {
			g := *u.ReadingGoal
			goalPtr = &g
		}
	}

	today, tzName, from, to, err := resolveSummaryRange(now, tzName, params.From, params.To)
	if err != nil {
		return SummaryResponse{}, err
	}

	minDate := from
	maxDate := to
	days := int(to.Sub(from)/(24*time.Hour)) + 1
	if params.Compare {
		prevFrom := from.AddDate(0, 0, -days)
		if prevFrom.Before(minDate) {
			minDate = prevFrom
		}
	}

	var sessions []Session
	var disjointGoal bool
	var gStart, gEnd time.Time
	if goalPtr != nil {
		gStart, gEnd = goalWindow(goalPtr.Period, today)
		// If the goal window does not overlap [minDate, maxDate], run two narrow queries
		// instead of scanning years of intermediate history.
		if gEnd.Before(minDate) || gStart.After(maxDate) {
			disjointGoal = true
		} else {
			if gStart.Before(minDate) {
				minDate = gStart
			}
			if gEnd.After(maxDate) {
				maxDate = gEnd
			}
		}
	}

	periodSessions, qErr := r.querySummarySessions(ctx, uid, minDate, maxDate, params.BookID)
	if qErr != nil {
		return SummaryResponse{}, qErr
	}
	sessions = periodSessions

	if disjointGoal {
		goalSessions, gErr := r.querySummarySessions(ctx, uid, gStart, gEnd, "")
		if gErr != nil {
			return SummaryResponse{}, gErr
		}
		seen := make(map[string]struct{}, len(sessions))
		for _, s := range sessions {
			seen[s.ID] = struct{}{}
		}
		for _, s := range goalSessions {
			if _, exists := seen[s.ID]; !exists {
				sessions = append(sessions, s)
			}
		}
	}

	return ComputeSummary(sessions, goalPtr, tzName, now, params.From, params.To, params.BookID, params.Compare)
}

func (r *FirestoreRepository) GetGoal(ctx context.Context, uid string) (*Goal, error) {
	r.readCount.Add(1)
	snap, err := r.userDoc(uid).Get(ctx)
	if status.Code(err) == codes.NotFound {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read reading goal: %w", err)
	}
	var u fsUserDoc
	if err := snap.DataTo(&u); err != nil {
		return nil, fmt.Errorf("decode reading goal: %w", err)
	}
	if u.ReadingGoal == nil {
		return nil, nil
	}
	g := *u.ReadingGoal
	return &g, nil
}

func (r *FirestoreRepository) UpsertGoal(ctx context.Context, uid string, input UpsertGoalInput) (Goal, error) {
	op := "reading.goal.upsert"
	userRef := r.userDoc(uid)

	var saved Goal
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		saved = Goal{}

		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(input)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
			r.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[Goal](rec)
				if decErr != nil {
					return decErr
				}
				saved = decoded
				return nil
			}
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		goal := Goal{
			Metric:    input.Metric,
			Period:    input.Period,
			Target:    input.Target,
			Active:    input.Active,
			UpdatedAt: now,
		}
		if err := tx.Set(userRef, map[string]any{
			"readingGoal": goal,
			"updatedAt":   now,
		}, firestore.MergeAll); err != nil {
			return fmt.Errorf("save reading goal: %w", err)
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, "readingGoal", goal, now); err != nil {
				return err
			}
		}
		saved = goal
		return nil
	})
	if err != nil {
		return Goal{}, err
	}
	return saved, nil
}
