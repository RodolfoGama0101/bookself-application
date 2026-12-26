package books

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type FirestoreRepository struct {
	client          *firestore.Client
	beforeTxCommit  func(op string) error
	readCount       atomic.Int64
	maxScan         int
	onRankingSync   func(ctx context.Context, uid string, item catalog.BookItem)
	onRankingDelete func(ctx context.Context, uid, bookID string, summary *catalog.ItemRankSummary)
}

func (r *FirestoreRepository) SetRankingHooks(
	onSync func(ctx context.Context, uid string, item catalog.BookItem),
	onDelete func(ctx context.Context, uid, bookID string, summary *catalog.ItemRankSummary),
) {
	r.onRankingSync = onSync
	r.onRankingDelete = onDelete
}

func NewFirestoreRepository(client *firestore.Client) *FirestoreRepository {
	return &FirestoreRepository{
		client:  client,
		maxScan: pagination.DefaultMaxPostFilterScan,
	}
}

func (r *FirestoreRepository) ReadCount() int64 {
	return r.readCount.Load()
}

func (r *FirestoreRepository) ResetReadCount() {
	r.readCount.Store(0)
}

func (r *FirestoreRepository) SetMaxScan(n int) {
	r.maxScan = n
}

func (r *FirestoreRepository) effectiveMaxScan(limit int) int {
	scan := r.maxScan
	if scan <= 0 {
		scan = pagination.DefaultMaxPostFilterScan
	}
	if scan < limit+1 {
		scan = limit + 1
	}
	return scan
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

func (r *FirestoreRepository) mediaCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("mediaItems")
}

func (r *FirestoreRepository) summaryDoc(uid string) *firestore.DocumentRef {
	return r.client.Collection("users").Doc(uid).Collection("stats").Doc("summary")
}

func (r *FirestoreRepository) collectionsCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("collections")
}

func (r *FirestoreRepository) quotesCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("bookQuotes")
}

func docToBook(id string, d fsBookDoc) catalog.BookItem {
	var isbnPtr *string
	if d.Details.ISBN != "" {
		isbn := d.Details.ISBN
		isbnPtr = &isbn
	}
	var pubPtr *string
	if d.Details.Publisher != "" {
		pub := d.Details.Publisher
		pubPtr = &pub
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
		CoverURL:      normalizeOptionalString(d.CoverURL),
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

func (r *FirestoreRepository) List(ctx context.Context, uid string, params ListParams) (ListResult, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	filterHash := booksFilterHash(params)
	var cur pagination.Cursor
	hasCursor := false
	if params.Cursor != "" {
		var err error
		cur, err = pagination.DecodeCursor(params.Cursor, filterHash)
		if err != nil {
			return ListResult{}, ErrInvalidCursor
		}
		hasCursor = true
	}

	qTokens := pagination.TokenizeQuery(params.Query)
	tagFilter := strings.TrimSpace(params.Tag)
	colFilter := strings.TrimSpace(params.CollectionID)

	q := r.mediaCollection(uid).Where("type", "==", string(catalog.MediaTypeBook))
	if params.Status != nil {
		q = q.Where("status", "==", string(*params.Status))
	}

	needsPostFilter := false
	if colFilter != "" {
		q = q.Where("collectionIds", "array-contains", colFilter)
		needsPostFilter = tagFilter != "" || len(qTokens) > 0
	} else if tagFilter != "" {
		q = q.Where("tags", "array-contains", tagFilter)
		needsPostFilter = len(qTokens) > 0
	} else if len(qTokens) > 0 {
		idxToken, exactSingle := pagination.PrimaryIndexToken(qTokens)
		q = q.Where("searchTokens", "array-contains", idxToken)
		needsPostFilter = !exactSingle
	}

	q = q.OrderBy("updatedAt", firestore.Desc).OrderBy(firestore.DocumentID, firestore.Desc)
	if hasCursor {
		q = q.StartAfter(cur.Time(), cur.ID)
	}

	scanBudget := limit + 1
	if needsPostFilter {
		scanBudget = r.effectiveMaxScan(limit)
	}
	q = q.Limit(scanBudget)

	iter := q.Documents(ctx)
	defer iter.Stop()

	items := make([]catalog.BookItem, 0, limit)
	var nextCursor *string
	scanned := 0
	var lastScannedTime time.Time
	var lastScannedID string

	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return ListResult{}, fmt.Errorf("iterate books in firestore: %w", err)
		}
		r.readCount.Add(1)
		scanned++

		var d fsBookDoc
		if err := doc.DataTo(&d); err != nil {
			return ListResult{}, fmt.Errorf("decode book %s: %w", doc.Ref.ID, err)
		}
		lastScannedTime = d.UpdatedAt
		lastScannedID = doc.Ref.ID

		book := docToBook(doc.Ref.ID, d)
		if needsPostFilter {
			if tagFilter != "" && !slices.Contains(book.Tags, tagFilter) {
				continue
			}
			if len(qTokens) > 0 && !pagination.MatchesQuery(qTokens, book.Title, book.Details.Author) {
				continue
			}
		}

		if len(items) < limit {
			items = append(items, book)
		} else {
			last := items[len(items)-1]
			encoded := pagination.EncodeCursor(last.UpdatedAt, last.ID, filterHash)
			nextCursor = &encoded
			break
		}
	}

	if nextCursor == nil && needsPostFilter && scanned == scanBudget && lastScannedID != "" {
		encoded := pagination.EncodeCursor(lastScannedTime, lastScannedID, filterHash)
		nextCursor = &encoded
	}

	return ListResult{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func (r *FirestoreRepository) GetByID(ctx context.Context, uid, bookID string) (catalog.BookItem, error) {
	snap, err := r.mediaCollection(uid).Doc(bookID).Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return catalog.BookItem{}, ErrBookNotFound
		}
		return catalog.BookItem{}, fmt.Errorf("get book %s: %w", bookID, err)
	}

	var d fsBookDoc
	if err := snap.DataTo(&d); err != nil {
		return catalog.BookItem{}, fmt.Errorf("decode book %s: %w", bookID, err)
	}
	if d.Type != string(catalog.MediaTypeBook) {
		return catalog.BookItem{}, ErrBookNotFound
	}
	return docToBook(snap.Ref.ID, d), nil
}

func (r *FirestoreRepository) Create(ctx context.Context, uid string, input CreateInput) (catalog.BookItem, error) {
	if input.CurrentPage > input.TotalPages {
		return catalog.BookItem{}, ErrInvalidProgress
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	docRef := r.mediaCollection(uid).NewDoc()

	tags := slices.Clone(input.Tags)
	if tags == nil {
		tags = []string{}
	}

	var startedAt *time.Time
	var finishedAt *time.Time
	if input.Status == catalog.StatusInProgress || input.Status == catalog.StatusCompleted {
		startedAt = &now
	}
	if input.Status == catalog.StatusCompleted {
		finishedAt = &now
	}

	isbn := ""
	if v := normalizeOptionalString(input.ISBN); v != nil {
		isbn = *v
	}
	pub := ""
	if v := normalizeOptionalString(input.Publisher); v != nil {
		pub = *v
	}

	d := fsBookDoc{
		Type:          string(catalog.MediaTypeBook),
		Title:         input.Title,
		TitleLower:    strings.ToLower(input.Title),
		SearchTokens:  pagination.BuildSearchTokens(input.Title, input.Author),
		CoverURL:      normalizeOptionalString(input.CoverURL),
		Status:        string(input.Status),
		Rating:        nil,
		Tags:          tags,
		CollectionIDs: []string{},
		Notes:         input.Notes,
		Details: fsBookDetails{
			Author:      input.Author,
			ISBN:        isbn,
			Publisher:   pub,
			TotalPages:  input.TotalPages,
			CurrentPage: input.CurrentPage,
			Format:      string(input.Format),
		},
		StartedAt:  startedAt,
		FinishedAt: finishedAt,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
	item := docToBook(docRef.ID, d)
	summaryRef := r.summaryDoc(uid)

	var created catalog.BookItem
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		created = catalog.BookItem{}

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
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID("books.create", key))
			r.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[catalog.BookItem](rec)
				if decErr != nil {
					return decErr
				}
				created = decoded
				return nil
			}
		}

		baseSummary, _, sumErr := r.readSummaryInTx(tx, summaryRef)
		if sumErr != nil {
			return sumErr
		}
		nextSummary := applySummaryDelta(baseSummary, deltaForCreate(input.Status, input.CurrentPage))

		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("create book in firestore: %w", err)
		}
		if err := tx.Set(summaryRef, map[string]any{
			"books":     nextSummary,
			"updatedAt": now,
		}, firestore.MergeAll); err != nil {
			return fmt.Errorf("sync books summary: %w", err)
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, "books.create", reqHash, docRef.ID, item, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("books.create"); err != nil {
				return err
			}
		}

		created = item
		return nil
	})
	if err != nil {
		return catalog.BookItem{}, err
	}

	return created, nil
}

func (r *FirestoreRepository) Update(ctx context.Context, uid, bookID string, input UpdateInput) (catalog.BookItem, error) {
	docRef := r.mediaCollection(uid).Doc(bookID)
	summaryRef := r.summaryDoc(uid)
	op := "books.update:" + bookID

	var updated catalog.BookItem
	var oldWasCompleted bool
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		updated = catalog.BookItem{}
		oldWasCompleted = false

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
				decoded, decErr := idempotency.DecodeResponse[catalog.BookItem](rec)
				if decErr != nil {
					return decErr
				}
				updated = decoded
				return nil
			}
		}

		r.readCount.Add(2)
		snaps, err := tx.GetAll([]*firestore.DocumentRef{docRef, summaryRef})
		if err != nil {
			return fmt.Errorf("get book %s and summary: %w", bookID, err)
		}
		snap, summarySnap := snaps[0], snaps[1]
		if !snap.Exists() {
			return ErrBookNotFound
		}

		var d fsBookDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode book %s: %w", bookID, err)
		}
		if d.Type != string(catalog.MediaTypeBook) {
			return ErrBookNotFound
		}

		oldStatus := catalog.MediaStatus(d.Status)
		oldWasCompleted = oldStatus == catalog.StatusCompleted
		oldPage := d.Details.CurrentPage

		if input.Title != nil {
			d.Title = *input.Title
			d.TitleLower = strings.ToLower(*input.Title)
		}
		if input.Author != nil {
			d.Details.Author = *input.Author
		}
		if input.CoverURL.Set {
			d.CoverURL = normalizeOptionalString(input.CoverURL.Value)
		}
		if input.TotalPages != nil {
			d.Details.TotalPages = *input.TotalPages
		}
		if input.CurrentPage != nil {
			d.Details.CurrentPage = *input.CurrentPage
		}
		if d.Details.CurrentPage > d.Details.TotalPages {
			return ErrInvalidProgress
		}
		if input.Format != nil {
			d.Details.Format = string(*input.Format)
		}
		if input.ISBN.Set {
			if v := normalizeOptionalString(input.ISBN.Value); v != nil {
				d.Details.ISBN = *v
			} else {
				d.Details.ISBN = ""
			}
		}
		if input.Publisher.Set {
			if v := normalizeOptionalString(input.Publisher.Value); v != nil {
				d.Details.Publisher = *v
			} else {
				d.Details.Publisher = ""
			}
		}
		if input.Rating.Set {
			d.Rating = cloneIntPtr(input.Rating.Value)
		}
		if input.Tags != nil {
			d.Tags = slices.Clone(*input.Tags)
		}
		if input.Notes != nil {
			d.Notes = *input.Notes
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		if input.Status != nil {
			d.Status = string(*input.Status)
			if (*input.Status == catalog.StatusInProgress || *input.Status == catalog.StatusCompleted) && d.StartedAt == nil {
				d.StartedAt = &now
			}
			if *input.Status == catalog.StatusCompleted {
				d.FinishedAt = &now
			} else {
				d.FinishedAt = nil
			}
		}
		d.SearchTokens = pagination.BuildSearchTokens(d.Title, d.Details.Author)
		d.UpdatedAt = now

		delta := deltaForUpdate(oldStatus, oldPage, catalog.MediaStatus(d.Status), d.Details.CurrentPage)
		baseSummary, hasSummary, sumErr := decodeSummarySnapshot(summarySnap)
		if sumErr != nil {
			return sumErr
		}

		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("update book %s: %w", bookID, err)
		}
		if !delta.isZero() || !hasSummary {
			nextSummary := applySummaryDelta(baseSummary, delta)
			if err := tx.Set(summaryRef, map[string]any{
				"books":     nextSummary,
				"updatedAt": now,
			}, firestore.MergeAll); err != nil {
				return fmt.Errorf("sync books summary: %w", err)
			}
		}

		item := docToBook(bookID, d)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, bookID, item, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("books.update"); err != nil {
				return err
			}
		}

		updated = item
		return nil
	})
	if err != nil {
		return catalog.BookItem{}, err
	}

	if r.onRankingDelete != nil && oldWasCompleted && updated.Status != catalog.StatusCompleted && updated.RankSummary != nil {
		r.onRankingDelete(ctx, uid, updated.ID, updated.RankSummary)
		updated.RankSummary = nil
	} else if r.onRankingSync != nil && updated.RankSummary != nil {
		r.onRankingSync(ctx, uid, updated)
	}
	return updated, nil
}

func (r *FirestoreRepository) Delete(ctx context.Context, uid, bookID string) error {
	docRef := r.mediaCollection(uid).Doc(bookID)
	summaryRef := r.summaryDoc(uid)
	op := "books.delete:" + bookID
	var deletedRankSummary *catalog.ItemRankSummary

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(bookID)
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

		r.readCount.Add(2)
		snaps, err := tx.GetAll([]*firestore.DocumentRef{docRef, summaryRef})
		if err != nil {
			return fmt.Errorf("check book %s and summary: %w", bookID, err)
		}
		snap, summarySnap := snaps[0], snaps[1]
		if !snap.Exists() {
			return ErrBookNotFound
		}

		var d fsBookDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode book %s: %w", bookID, err)
		}
		if d.Type != string(catalog.MediaTypeBook) {
			return ErrBookNotFound
		}
		deletedRankSummary = catalog.CloneItemRankSummary(d.RankSummary)

		baseSummary, _, sumErr := decodeSummarySnapshot(summarySnap)
		if sumErr != nil {
			return sumErr
		}

		type fsColPreviewItem struct {
			ID       string  `firestore:"id"`
			Type     string  `firestore:"type"`
			Title    string  `firestore:"title"`
			CoverURL *string `firestore:"coverUrl"`
		}
		type colUpdate struct {
			ref           *firestore.DocumentRef
			itemCount     int
			previewItems  []fsColPreviewItem
			updatePreview bool
		}
		var colUpdates []colUpdate
		seenCols := make(map[string]struct{}, len(d.CollectionIDs))
		colRefs := make([]*firestore.DocumentRef, 0, len(d.CollectionIDs))
		for _, rawColID := range d.CollectionIDs {
			colID := strings.TrimSpace(rawColID)
			if colID == "" {
				continue
			}
			if _, ok := seenCols[colID]; ok {
				continue
			}
			seenCols[colID] = struct{}{}
			colRefs = append(colRefs, r.collectionsCollection(uid).Doc(colID))
		}
		if len(colRefs) > 0 {
			r.readCount.Add(int64(len(colRefs)))
			colSnaps, colErr := tx.GetAll(colRefs)
			if colErr != nil {
				return fmt.Errorf("read collections for book delete: %w", colErr)
			}
			for _, colSnap := range colSnaps {
				if !colSnap.Exists() {
					continue
				}
				var colDoc struct {
					ItemCount    int                `firestore:"itemCount"`
					PreviewItems []fsColPreviewItem `firestore:"previewItems"`
				}
				if err := colSnap.DataTo(&colDoc); err != nil {
					return fmt.Errorf("decode collection %s: %w", colSnap.Ref.ID, err)
				}
				nextCount := colDoc.ItemCount - 1
				if nextCount < 0 {
					nextCount = 0
				}
				nextPreviews := make([]fsColPreviewItem, 0, len(colDoc.PreviewItems))
				removedPreview := false
				for _, p := range colDoc.PreviewItems {
					if strings.TrimSpace(p.ID) == bookID {
						removedPreview = true
						continue
					}
					nextPreviews = append(nextPreviews, p)
				}
				colUpdates = append(colUpdates, colUpdate{
					ref:           colSnap.Ref,
					itemCount:     nextCount,
					previewItems:  nextPreviews,
					updatePreview: removedPreview,
				})
			}
		}

		now := time.Now().UTC()
		nextSummary := applySummaryDelta(baseSummary, deltaForDelete(catalog.MediaStatus(d.Status), d.Details.CurrentPage))

		if err := tx.Delete(docRef); err != nil {
			return fmt.Errorf("delete book %s: %w", bookID, err)
		}
		if err := tx.Set(summaryRef, map[string]any{
			"books":     nextSummary,
			"updatedAt": now,
		}, firestore.MergeAll); err != nil {
			return fmt.Errorf("sync books summary: %w", err)
		}
		for _, upd := range colUpdates {
			updates := []firestore.Update{
				{Path: "itemCount", Value: upd.itemCount},
				{Path: "updatedAt", Value: now},
			}
			if upd.updatePreview {
				updates = append(updates, firestore.Update{Path: "previewItems", Value: upd.previewItems})
			}
			if err := tx.Update(upd.ref, updates); err != nil {
				return fmt.Errorf("decrement collection count %s: %w", upd.ref.ID, err)
			}
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, bookID, nil, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("books.delete"); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}

	if r.onRankingDelete != nil && deletedRankSummary != nil {
		r.onRankingDelete(ctx, uid, bookID, deletedRankSummary)
	}
	return r.deleteQuotesForBook(ctx, uid, bookID)
}

func decodeSummarySnapshot(snap *firestore.DocumentSnapshot) (Summary, bool, error) {
	if snap == nil || !snap.Exists() {
		return Summary{}, false, nil
	}
	var raw struct {
		Books *Summary `firestore:"books"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return Summary{}, false, fmt.Errorf("decode books summary: %w", err)
	}
	if raw.Books == nil {
		return Summary{}, false, nil
	}
	return *raw.Books, true, nil
}

func (r *FirestoreRepository) readSummaryInTx(tx *firestore.Transaction, summaryRef *firestore.DocumentRef) (Summary, bool, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(summaryRef)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return Summary{}, false, nil
		}
		return Summary{}, false, fmt.Errorf("read books summary: %w", err)
	}
	return decodeSummarySnapshot(snap)
}

func (r *FirestoreRepository) ReconcileSummary(ctx context.Context, uid string) (Summary, error) {
	summaryRef := r.summaryDoc(uid)
	var reconciled Summary

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		reconciled = Summary{}
		iter := tx.Documents(r.mediaCollection(uid).Where("type", "==", string(catalog.MediaTypeBook)))
		defer iter.Stop()

		var s Summary
		for {
			doc, err := iter.Next()
			if errors.Is(err, iterator.Done) {
				break
			}
			if err != nil {
				return fmt.Errorf("recount books summary: %w", err)
			}
			r.readCount.Add(1)

			var d fsBookDoc
			if err := doc.DataTo(&d); err != nil {
				return fmt.Errorf("decode book %s for summary: %w", doc.Ref.ID, err)
			}
			s.Total++
			s.PagesReadTotal += d.Details.CurrentPage
			switch catalog.MediaStatus(d.Status) {
			case catalog.StatusPlanned:
				s.Planned++
			case catalog.StatusInProgress:
				s.InProgress++
			case catalog.StatusCompleted:
				s.Completed++
			}
		}

		now := time.Now().UTC()
		if err := tx.Set(summaryRef, map[string]any{
			"books":     s,
			"updatedAt": now,
		}, firestore.MergeAll); err != nil {
			return fmt.Errorf("sync books summary: %w", err)
		}

		reconciled = s
		return nil
	})
	if err != nil {
		return Summary{}, err
	}

	return reconciled, nil
}

func (r *FirestoreRepository) Summary(ctx context.Context, uid string) (Summary, error) {
	var summary Summary

	snap, err := r.summaryDoc(uid).Get(ctx)
	if err == nil {
		var raw struct {
			Books *Summary `firestore:"books"`
		}
		if err := snap.DataTo(&raw); err == nil && raw.Books != nil {
			return *raw.Books, nil
		}
	} else if status.Code(err) != codes.NotFound {
		return summary, fmt.Errorf("read books summary: %w", err)
	}

	return summary, nil
}

type fsBookQuoteDoc struct {
	MediaItemID string    `firestore:"mediaItemId"`
	Text        string    `firestore:"text"`
	Page        *int      `firestore:"page,omitempty"`
	Chapter     *string   `firestore:"chapter,omitempty"`
	Note        *string   `firestore:"note,omitempty"`
	CreatedAt   time.Time `firestore:"createdAt"`
	UpdatedAt   time.Time `firestore:"updatedAt"`
}

func docToBookQuote(id string, d fsBookQuoteDoc) BookQuote {
	return BookQuote{
		ID:          id,
		MediaItemID: d.MediaItemID,
		Text:        d.Text,
		Page:        cloneIntPtr(d.Page),
		Chapter:     normalizeOptionalString(d.Chapter),
		Note:        normalizeOptionalString(d.Note),
		CreatedAt:   d.CreatedAt,
		UpdatedAt:   d.UpdatedAt,
	}
}

func (r *FirestoreRepository) deleteQuotesForBook(ctx context.Context, uid, bookID string) error {
	for {
		iter := r.quotesCollection(uid).Where("mediaItemId", "==", bookID).Limit(400).Documents(ctx)
		batch := r.client.Batch()
		count := 0
		for {
			doc, err := iter.Next()
			if errors.Is(err, iterator.Done) {
				break
			}
			if err != nil {
				iter.Stop()
				return fmt.Errorf("iterate quotes for book delete %s: %w", bookID, err)
			}
			r.readCount.Add(1)
			batch.Delete(doc.Ref)
			count++
		}
		iter.Stop()
		if count == 0 {
			return nil
		}
		if _, err := batch.Commit(ctx); err != nil {
			return fmt.Errorf("commit quote cleanup batch for book %s: %w", bookID, err)
		}
		if count < 400 {
			return nil
		}
	}
}

func (r *FirestoreRepository) ListQuotes(ctx context.Context, uid, bookID string, params ListQuotesParams) (ListQuotesResult, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	filterHash := bookQuotesFilterHash(bookID)
	var cur pagination.Cursor
	hasCursor := false
	if params.Cursor != "" {
		var err error
		cur, err = pagination.DecodeCursor(params.Cursor, filterHash)
		if err != nil {
			return ListQuotesResult{}, ErrInvalidCursor
		}
		hasCursor = true
	}

	r.readCount.Add(1)
	if _, err := r.GetByID(ctx, uid, bookID); err != nil {
		return ListQuotesResult{}, err
	}

	q := r.quotesCollection(uid).
		Where("mediaItemId", "==", bookID).
		OrderBy("createdAt", firestore.Desc).
		OrderBy(firestore.DocumentID, firestore.Desc)
	if hasCursor {
		q = q.StartAfter(cur.Time(), cur.ID)
	}
	q = q.Limit(limit + 1)

	iter := q.Documents(ctx)
	defer iter.Stop()

	items := make([]BookQuote, 0, limit)
	var nextCursor *string
	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return ListQuotesResult{}, fmt.Errorf("iterate book quotes in firestore: %w", err)
		}
		r.readCount.Add(1)

		var d fsBookQuoteDoc
		if err := doc.DataTo(&d); err != nil {
			return ListQuotesResult{}, fmt.Errorf("decode book quote %s: %w", doc.Ref.ID, err)
		}
		quote := docToBookQuote(doc.Ref.ID, d)
		if len(items) < limit {
			items = append(items, quote)
		} else {
			last := items[len(items)-1]
			encoded := pagination.EncodeCursor(last.CreatedAt, last.ID, filterHash)
			nextCursor = &encoded
			break
		}
	}

	return ListQuotesResult{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func (r *FirestoreRepository) CreateQuote(ctx context.Context, uid, bookID string, input CreateQuoteInput) (BookQuote, error) {
	bookRef := r.mediaCollection(uid).Doc(bookID)
	quoteRef := r.quotesCollection(uid).NewDoc()
	op := "books.quotes.create:" + bookID
	now := time.Now().UTC().Truncate(time.Microsecond)

	qDoc := fsBookQuoteDoc{
		MediaItemID: bookID,
		Text:        input.Text,
		Page:        cloneIntPtr(input.Page),
		Chapter:     normalizeOptionalString(input.Chapter),
		Note:        normalizeOptionalString(input.Note),
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	item := docToBookQuote(quoteRef.ID, qDoc)

	var created BookQuote
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		created = BookQuote{}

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
				decoded, decErr := idempotency.DecodeResponse[BookQuote](rec)
				if decErr != nil {
					return decErr
				}
				created = decoded
				return nil
			}
		}

		r.readCount.Add(1)
		bookSnap, err := tx.Get(bookRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrBookNotFound
			}
			return fmt.Errorf("read book %s for quote create: %w", bookID, err)
		}
		var bDoc fsBookDoc
		if err := bookSnap.DataTo(&bDoc); err != nil {
			return fmt.Errorf("decode book %s for quote create: %w", bookID, err)
		}
		if bDoc.Type != string(catalog.MediaTypeBook) {
			return ErrBookNotFound
		}

		if err := tx.Set(quoteRef, qDoc); err != nil {
			return fmt.Errorf("create book quote: %w", err)
		}
		if err := tx.Update(bookRef, []firestore.Update{
			{Path: "quotesCount", Value: bDoc.QuotesCount + 1},
		}); err != nil {
			return fmt.Errorf("increment book quotesCount: %w", err)
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, quoteRef.ID, item, now); err != nil {
				return err
			}
		}

		created = item
		return nil
	})
	if err != nil {
		return BookQuote{}, err
	}
	return created, nil
}

func (r *FirestoreRepository) DeleteQuote(ctx context.Context, uid, bookID, quoteID string) error {
	bookRef := r.mediaCollection(uid).Doc(bookID)
	quoteRef := r.quotesCollection(uid).Doc(quoteID)
	op := "books.quotes.delete:" + bookID + ":" + quoteID

	return r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(struct {
				BookID  string `json:"bookId"`
				QuoteID string `json:"quoteId"`
			}{BookID: bookID, QuoteID: quoteID})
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
		bookSnap, err := tx.Get(bookRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrBookNotFound
			}
			return fmt.Errorf("read book %s for quote delete: %w", bookID, err)
		}
		var bDoc fsBookDoc
		if err := bookSnap.DataTo(&bDoc); err != nil {
			return fmt.Errorf("decode book %s for quote delete: %w", bookID, err)
		}
		if bDoc.Type != string(catalog.MediaTypeBook) {
			return ErrBookNotFound
		}

		r.readCount.Add(1)
		quoteSnap, qErr := tx.Get(quoteRef)
		if qErr != nil {
			if status.Code(qErr) == codes.NotFound {
				return ErrQuoteNotFound
			}
			return fmt.Errorf("read quote %s: %w", quoteID, qErr)
		}
		var qDoc fsBookQuoteDoc
		if err := quoteSnap.DataTo(&qDoc); err != nil {
			return fmt.Errorf("decode quote %s: %w", quoteID, err)
		}
		if qDoc.MediaItemID != bookID {
			return ErrQuoteNotFound
		}

		nextCount := bDoc.QuotesCount - 1
		if nextCount < 0 {
			nextCount = 0
		}

		if err := tx.Delete(quoteRef); err != nil {
			return fmt.Errorf("delete book quote %s: %w", quoteID, err)
		}
		if err := tx.Update(bookRef, []firestore.Update{
			{Path: "quotesCount", Value: nextCount},
		}); err != nil {
			return fmt.Errorf("decrement book quotesCount: %w", err)
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, quoteID, nil, time.Now().UTC()); err != nil {
				return err
			}
		}
		return nil
	})
}
