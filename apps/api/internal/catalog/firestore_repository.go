package catalog

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"cloud.google.com/go/firestore"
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
	onRankingSync   func(ctx context.Context, uid string, item MediaItem)
	onRankingDelete func(ctx context.Context, uid, itemID string, mediaType MediaType, summary *ItemRankSummary)
}

func (r *FirestoreRepository) SetRankingHooks(
	onSync func(ctx context.Context, uid string, item MediaItem),
	onDelete func(ctx context.Context, uid, itemID string, mediaType MediaType, summary *ItemRankSummary),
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

type fsMediaDetails struct {
	SeriesProgress *SeriesProgress `firestore:"seriesProgress,omitempty"`
	OriginalTitle  *string         `firestore:"originalTitle,omitempty"`
	Creator        *string         `firestore:"creator"`
	ReleaseYear    *int            `firestore:"releaseYear"`
	RuntimeMinutes *int            `firestore:"runtimeMinutes"`
	TotalEpisodes  *int            `firestore:"totalEpisodes"`
	CurrentEpisode *int            `firestore:"currentEpisode"`
}

type fsMediaDoc struct {
	ExternalSource *ExternalMediaSource `firestore:"externalSource,omitempty"`
	Type           string               `firestore:"type"`
	Title          string               `firestore:"title"`
	TitleLower     string               `firestore:"titleLower"`
	SearchTokens   []string             `firestore:"searchTokens,omitempty"`
	CoverURL       *string              `firestore:"coverUrl"`
	Status         string               `firestore:"status"`
	Rating         *int                 `firestore:"rating"`
	Tags           []string             `firestore:"tags"`
	CollectionIDs  []string             `firestore:"collectionIds"`
	Notes          string               `firestore:"notes"`
	RankSummary    *ItemRankSummary     `firestore:"rankSummary,omitempty"`
	Details        fsMediaDetails       `firestore:"details"`
	CreatedAt      time.Time            `firestore:"createdAt"`
	UpdatedAt      time.Time            `firestore:"updatedAt"`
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

func docToMediaItem(id string, d fsMediaDoc) MediaItem {
	tags := d.Tags
	if tags == nil {
		tags = []string{}
	}
	colIDs := d.CollectionIDs
	if colIDs == nil {
		colIDs = []string{}
	}

	return MediaItem{
		ID:             id,
		ExternalSource: d.ExternalSource,
		Type:           MediaType(d.Type),
		Title:          d.Title,
		CoverURL:       normalizeOptionalString(d.CoverURL),
		Status:         MediaStatus(d.Status),
		Rating:         cloneIntPtr(d.Rating),
		Tags:           tags,
		CollectionIDs:  colIDs,
		Notes:          d.Notes,
		RankSummary:    CloneItemRankSummary(d.RankSummary),
		Details: MediaDetails{
			OriginalTitle:  normalizeOptionalString(d.Details.OriginalTitle),
			Creator:        normalizeOptionalString(d.Details.Creator),
			ReleaseYear:    cloneIntPtr(d.Details.ReleaseYear),
			RuntimeMinutes: cloneIntPtr(d.Details.RuntimeMinutes),
			TotalEpisodes:  cloneIntPtr(d.Details.TotalEpisodes),
			CurrentEpisode: cloneIntPtr(d.Details.CurrentEpisode),
			SeriesProgress: cloneSeriesProgress(d.Details.SeriesProgress),
		},
		CreatedAt: d.CreatedAt,
		UpdatedAt: d.UpdatedAt,
	}
}

func (r *FirestoreRepository) GetByID(ctx context.Context, uid, itemID string) (MediaItem, error) {
	r.readCount.Add(1)
	snap, err := r.mediaCollection(uid).Doc(itemID).Get(ctx)
	if status.Code(err) == codes.NotFound {
		return MediaItem{}, ErrMediaNotFound
	}
	if err != nil {
		return MediaItem{}, fmt.Errorf("read media item %s: %w", itemID, err)
	}
	var d fsMediaDoc
	if err := snap.DataTo(&d); err != nil {
		return MediaItem{}, fmt.Errorf("decode media item %s: %w", itemID, err)
	}
	if !IsValidCatalogMediaType(MediaType(d.Type)) {
		return MediaItem{}, ErrMediaNotFound
	}
	return docToMediaItem(itemID, d), nil
}

func (r *FirestoreRepository) List(ctx context.Context, uid string, params ListParams) (ListResult, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	filterHash := mediaFilterHash(params)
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
	colFilter := strings.TrimSpace(params.CollectionID)

	q := r.mediaCollection(uid).Query
	needsPostFilter := false
	if params.Type != nil {
		q = q.Where("type", "==", string(*params.Type))
	} else if len(qTokens) > 0 || colFilter != "" {
		// Firestore forbids combining "in" and "array-contains" in the same query;
		// post-filter catalog media types when searching or filtering by collectionId across all media types.
		needsPostFilter = true
	} else {
		q = q.Where("type", "in", []string{
			string(MediaTypeMovie),
			string(MediaTypeSeries),
		})
	}
	if params.Status != nil {
		q = q.Where("status", "==", string(*params.Status))
	}
	if colFilter != "" {
		q = q.Where("collectionIds", "array-contains", colFilter)
		if len(qTokens) > 0 {
			needsPostFilter = true
		}
	} else if len(qTokens) > 0 {
		idxToken, exactSingle := pagination.PrimaryIndexToken(qTokens)
		q = q.Where("searchTokens", "array-contains", idxToken)
		if !exactSingle {
			needsPostFilter = true
		}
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

	items := make([]MediaItem, 0, limit)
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
			return ListResult{}, fmt.Errorf("iterate media items: %w", err)
		}
		r.readCount.Add(1)
		scanned++

		var d fsMediaDoc
		if err := doc.DataTo(&d); err != nil {
			return ListResult{}, fmt.Errorf("decode media item %s: %w", doc.Ref.ID, err)
		}
		lastScannedTime = d.UpdatedAt
		lastScannedID = doc.Ref.ID

		if params.Type == nil && !IsValidCatalogMediaType(MediaType(d.Type)) {
			continue
		}

		item := docToMediaItem(doc.Ref.ID, d)
		if needsPostFilter && !pagination.MatchesQuery(
			qTokens,
			item.Title,
			creatorOrEmpty(item.Details.OriginalTitle),
			creatorOrEmpty(item.Details.Creator),
		) {
			continue
		}

		if len(items) < limit {
			items = append(items, item)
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

func (r *FirestoreRepository) Create(ctx context.Context, uid string, input CreateMediaInput) (MediaItem, error) {
	if input.CurrentEpisode != nil && input.TotalEpisodes != nil && *input.CurrentEpisode > *input.TotalEpisodes {
		return MediaItem{}, ErrInvalidEpisodeProgress
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	docRef := r.mediaCollection(uid).NewDoc()
	if input.ExternalSource != nil {
		docRef = r.mediaCollection(uid).Doc(externalMediaID(input.Type, *input.ExternalSource))
	}

	tags := slices.Clone(input.Tags)
	if tags == nil {
		tags = []string{}
	}

	d := fsMediaDoc{
		ExternalSource: input.ExternalSource,
		Type:           string(input.Type),
		Title:          input.Title,
		TitleLower:     strings.ToLower(input.Title),
		SearchTokens:   pagination.BuildSearchTokens(input.Title, creatorOrEmpty(input.OriginalTitle), creatorOrEmpty(input.Creator)),
		CoverURL:       normalizeOptionalString(input.CoverURL),
		Status:         string(input.Status),
		Rating:         nil,
		Tags:           tags,
		CollectionIDs:  []string{},
		Notes:          input.Notes,
		Details: fsMediaDetails{
			OriginalTitle:  normalizeOptionalString(input.OriginalTitle),
			Creator:        normalizeOptionalString(input.Creator),
			ReleaseYear:    cloneIntPtr(input.ReleaseYear),
			RuntimeMinutes: cloneIntPtr(input.RuntimeMinutes),
			TotalEpisodes:  cloneIntPtr(input.TotalEpisodes),
			CurrentEpisode: cloneIntPtr(input.CurrentEpisode),
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	item := docToMediaItem(docRef.ID, d)
	summaryRef := r.summaryDoc(uid)

	var created MediaItem
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		created = MediaItem{}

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
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID("media.create", key))
			r.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[MediaItem](rec)
				if decErr != nil {
					return decErr
				}
				created = decoded
				return nil
			}
		}

		if input.ExternalSource != nil {
			r.readCount.Add(1)
			snap, err := tx.Get(docRef)
			if err == nil {
				var existing fsMediaDoc
				if err := snap.DataTo(&existing); err != nil {
					return fmt.Errorf("decode existing catalog import: %w", err)
				}
				created = docToMediaItem(docRef.ID, existing)
				if idempRef != nil {
					return idempotency.SaveInTx(tx, idempRef, idempKey, "media.create", reqHash, docRef.ID, created, now)
				}
				return nil
			}
			if status.Code(err) != codes.NotFound {
				return fmt.Errorf("check catalog import identity: %w", err)
			}
		}

		baseSummary, _, sumErr := r.readSummaryInTx(tx, summaryRef)
		if sumErr != nil {
			return sumErr
		}
		nextSummary := applySummaryDelta(baseSummary, deltaForCreate(input.Type, input.Status))

		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("create media item in firestore: %w", err)
		}
		if err := tx.Set(summaryRef, map[string]any{
			"media":     nextSummary,
			"updatedAt": now,
		}, firestore.MergeAll); err != nil {
			return fmt.Errorf("sync media summary: %w", err)
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, "media.create", reqHash, docRef.ID, item, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("media.create"); err != nil {
				return err
			}
		}
		created = item
		return nil
	})
	if err != nil {
		return MediaItem{}, err
	}

	return created, nil
}

func (r *FirestoreRepository) Update(ctx context.Context, uid, itemID string, input UpdateMediaInput) (MediaItem, error) {
	docRef := r.mediaCollection(uid).Doc(itemID)
	summaryRef := r.summaryDoc(uid)
	op := "media.update:" + itemID

	var updated MediaItem
	var oldWasCompleted bool
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		updated = MediaItem{}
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
				decoded, decErr := idempotency.DecodeResponse[MediaItem](rec)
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
			return fmt.Errorf("get media item %s and summary: %w", itemID, err)
		}
		snap, summarySnap := snaps[0], snaps[1]
		if !snap.Exists() {
			return ErrMediaNotFound
		}

		var d fsMediaDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode media item %s: %w", itemID, err)
		}
		if !IsValidCatalogMediaType(MediaType(d.Type)) {
			return ErrMediaNotFound
		}

		oldStatus := MediaStatus(d.Status)
		oldWasCompleted = oldStatus == StatusCompleted

		if input.Title != nil {
			d.Title = *input.Title
			d.TitleLower = strings.ToLower(*input.Title)
		}
		if input.OriginalTitle.Set {
			d.Details.OriginalTitle = normalizeOptionalString(input.OriginalTitle.Value)
		}
		if input.CoverURL.Set {
			d.CoverURL = normalizeOptionalString(input.CoverURL.Value)
		}
		if input.Status != nil {
			d.Status = string(*input.Status)
		}
		if input.Rating.Set {
			d.Rating = cloneIntPtr(input.Rating.Value)
		}
		if input.Creator.Set {
			d.Details.Creator = normalizeOptionalString(input.Creator.Value)
		}
		if input.ReleaseYear.Set {
			d.Details.ReleaseYear = cloneIntPtr(input.ReleaseYear.Value)
		}
		if input.RuntimeMinutes.Set {
			d.Details.RuntimeMinutes = cloneIntPtr(input.RuntimeMinutes.Value)
		}
		if input.TotalEpisodes.Set {
			d.Details.TotalEpisodes = cloneIntPtr(input.TotalEpisodes.Value)
		}
		if input.CurrentEpisode.Set {
			d.Details.CurrentEpisode = cloneIntPtr(input.CurrentEpisode.Value)
			d.Details.SeriesProgress = nil
		}
		if input.SeriesProgress.Set {
			if err := validateSeriesProgress(MediaType(d.Type), input.SeriesProgress.Value); err != nil {
				return err
			}
			d.Details.SeriesProgress = cloneSeriesProgress(input.SeriesProgress.Value)
		}
		if d.Details.CurrentEpisode != nil && d.Details.TotalEpisodes != nil &&
			*d.Details.CurrentEpisode > *d.Details.TotalEpisodes {
			return ErrInvalidEpisodeProgress
		}
		if input.Tags != nil {
			d.Tags = slices.Clone(*input.Tags)
		}
		if input.Notes != nil {
			d.Notes = *input.Notes
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		d.SearchTokens = pagination.BuildSearchTokens(d.Title, creatorOrEmpty(d.Details.OriginalTitle), creatorOrEmpty(d.Details.Creator))
		d.UpdatedAt = now

		delta := deltaForUpdate(oldStatus, MediaStatus(d.Status))
		baseSummary, hasSummary, sumErr := decodeSummarySnapshot(summarySnap)
		if sumErr != nil {
			return sumErr
		}

		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("update media item %s: %w", itemID, err)
		}
		if !delta.isZero() || !hasSummary {
			nextSummary := applySummaryDelta(baseSummary, delta)
			if err := tx.Set(summaryRef, map[string]any{
				"media":     nextSummary,
				"updatedAt": now,
			}, firestore.MergeAll); err != nil {
				return fmt.Errorf("sync media summary: %w", err)
			}
		}

		item := docToMediaItem(itemID, d)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, itemID, item, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("media.update"); err != nil {
				return err
			}
		}

		updated = item
		return nil
	})
	if err != nil {
		return MediaItem{}, err
	}

	if r.onRankingDelete != nil && oldWasCompleted && updated.Status != StatusCompleted && updated.RankSummary != nil {
		r.onRankingDelete(ctx, uid, updated.ID, updated.Type, updated.RankSummary)
		updated.RankSummary = nil
	} else if r.onRankingSync != nil && updated.RankSummary != nil {
		r.onRankingSync(ctx, uid, updated)
	}
	return updated, nil
}

func (r *FirestoreRepository) Delete(ctx context.Context, uid, itemID string) error {
	docRef := r.mediaCollection(uid).Doc(itemID)
	summaryRef := r.summaryDoc(uid)
	op := "media.delete:" + itemID
	var deletedType MediaType
	var deletedRankSummary *ItemRankSummary

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(itemID)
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
			return fmt.Errorf("check media item %s and summary: %w", itemID, err)
		}
		snap, summarySnap := snaps[0], snaps[1]
		if !snap.Exists() {
			return ErrMediaNotFound
		}

		var d fsMediaDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode media item %s: %w", itemID, err)
		}
		if !IsValidCatalogMediaType(MediaType(d.Type)) {
			return ErrMediaNotFound
		}
		deletedType = MediaType(d.Type)
		deletedRankSummary = CloneItemRankSummary(d.RankSummary)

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
				return fmt.Errorf("read collections for media delete: %w", colErr)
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
					if strings.TrimSpace(p.ID) == itemID {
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
		nextSummary := applySummaryDelta(baseSummary, deltaForDelete(MediaType(d.Type), MediaStatus(d.Status)))

		if err := tx.Delete(docRef); err != nil {
			return fmt.Errorf("delete media item %s: %w", itemID, err)
		}
		if err := tx.Set(summaryRef, map[string]any{
			"media":     nextSummary,
			"updatedAt": now,
		}, firestore.MergeAll); err != nil {
			return fmt.Errorf("sync media summary: %w", err)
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
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, itemID, nil, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("media.delete"); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	if r.onRankingDelete != nil && deletedRankSummary != nil {
		r.onRankingDelete(ctx, uid, itemID, deletedType, deletedRankSummary)
	}
	return nil
}

func decodeSummarySnapshot(snap *firestore.DocumentSnapshot) (Summary, bool, error) {
	if snap == nil || !snap.Exists() {
		return Summary{}, false, nil
	}
	var raw struct {
		Media *Summary `firestore:"media"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return Summary{}, false, fmt.Errorf("decode media summary: %w", err)
	}
	if raw.Media == nil {
		return Summary{}, false, nil
	}
	return *raw.Media, true, nil
}

func (r *FirestoreRepository) readSummaryInTx(tx *firestore.Transaction, summaryRef *firestore.DocumentRef) (Summary, bool, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(summaryRef)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return Summary{}, false, nil
		}
		return Summary{}, false, fmt.Errorf("read media summary: %w", err)
	}
	return decodeSummarySnapshot(snap)
}

func (r *FirestoreRepository) ReconcileSummary(ctx context.Context, uid string) (Summary, error) {
	summaryRef := r.summaryDoc(uid)
	var reconciled Summary

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		reconciled = Summary{}
		iter := tx.Documents(r.mediaCollection(uid).Where("type", "in", []string{
			string(MediaTypeMovie),
			string(MediaTypeSeries),
		}))
		defer iter.Stop()

		var s Summary
		for {
			doc, err := iter.Next()
			if errors.Is(err, iterator.Done) {
				break
			}
			if err != nil {
				return fmt.Errorf("recount media summary: %w", err)
			}
			r.readCount.Add(1)

			var d fsMediaDoc
			if err := doc.DataTo(&d); err != nil {
				return fmt.Errorf("decode media %s for summary: %w", doc.Ref.ID, err)
			}
			s = applySummaryDelta(s, deltaForCreate(MediaType(d.Type), MediaStatus(d.Status)))
		}

		now := time.Now().UTC()
		if err := tx.Set(summaryRef, map[string]any{
			"media":     s,
			"updatedAt": now,
		}, firestore.MergeAll); err != nil {
			return fmt.Errorf("sync media summary: %w", err)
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

	r.readCount.Add(1)
	snap, err := r.summaryDoc(uid).Get(ctx)
	if err == nil {
		var raw struct {
			Media *Summary `firestore:"media"`
		}
		if err := snap.DataTo(&raw); err == nil && raw.Media != nil {
			return *raw.Media, nil
		}
	} else if status.Code(err) != codes.NotFound {
		return summary, fmt.Errorf("read media summary: %w", err)
	}

	return summary, nil
}
