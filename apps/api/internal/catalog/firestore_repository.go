package catalog

import (
	"context"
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
	client    *firestore.Client
	readCount atomic.Int64
	maxScan   int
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
	Creator        *string `firestore:"creator"`
	ReleaseYear    *int    `firestore:"releaseYear"`
	RuntimeMinutes *int    `firestore:"runtimeMinutes"`
	TotalEpisodes  *int    `firestore:"totalEpisodes"`
	CurrentEpisode *int    `firestore:"currentEpisode"`
	Album          *string `firestore:"album"`
	TotalTracks    *int    `firestore:"totalTracks"`
}

type fsMediaDoc struct {
	Type          string         `firestore:"type"`
	Title         string         `firestore:"title"`
	TitleLower    string         `firestore:"titleLower"`
	SearchTokens  []string       `firestore:"searchTokens,omitempty"`
	CoverURL      *string        `firestore:"coverUrl"`
	Status        string         `firestore:"status"`
	Rating        *int           `firestore:"rating"`
	Tags          []string       `firestore:"tags"`
	CollectionIDs []string       `firestore:"collectionIds"`
	Notes         string         `firestore:"notes"`
	Details       fsMediaDetails `firestore:"details"`
	CreatedAt     time.Time      `firestore:"createdAt"`
	UpdatedAt     time.Time      `firestore:"updatedAt"`
}

func (r *FirestoreRepository) mediaCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("mediaItems")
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
		ID:            id,
		Type:          MediaType(d.Type),
		Title:         d.Title,
		CoverURL:      normalizeOptionalString(d.CoverURL),
		Status:        MediaStatus(d.Status),
		Rating:        cloneIntPtr(d.Rating),
		Tags:          tags,
		CollectionIDs: colIDs,
		Notes:         d.Notes,
		Details: MediaDetails{
			Creator:        normalizeOptionalString(d.Details.Creator),
			ReleaseYear:    cloneIntPtr(d.Details.ReleaseYear),
			RuntimeMinutes: cloneIntPtr(d.Details.RuntimeMinutes),
			TotalEpisodes:  cloneIntPtr(d.Details.TotalEpisodes),
			CurrentEpisode: cloneIntPtr(d.Details.CurrentEpisode),
			Album:          normalizeOptionalString(d.Details.Album),
			TotalTracks:    cloneIntPtr(d.Details.TotalTracks),
		},
		CreatedAt: d.CreatedAt,
		UpdatedAt: d.UpdatedAt,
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

	q := r.mediaCollection(uid).Query
	needsPostFilter := false
	if params.Type != nil {
		q = q.Where("type", "==", string(*params.Type))
	} else if len(qTokens) > 0 {
		// Firestore forbids combining "in" and "array-contains" in the same query;
		// post-filter catalog media types when searching across all media types.
		needsPostFilter = true
	} else {
		q = q.Where("type", "in", []string{
			string(MediaTypeMovie),
			string(MediaTypeSeries),
			string(MediaTypeMusic),
		})
	}
	if params.Status != nil {
		q = q.Where("status", "==", string(*params.Status))
	}
	if len(qTokens) > 0 {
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
		if err == iterator.Done {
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
			creatorOrEmpty(item.Details.Creator),
			creatorOrEmpty(item.Details.Album),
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

	tags := slices.Clone(input.Tags)
	if tags == nil {
		tags = []string{}
	}

	d := fsMediaDoc{
		Type:          string(input.Type),
		Title:         input.Title,
		TitleLower:    strings.ToLower(input.Title),
		SearchTokens:  pagination.BuildSearchTokens(input.Title, creatorOrEmpty(input.Creator), creatorOrEmpty(input.Album)),
		CoverURL:      normalizeOptionalString(input.CoverURL),
		Status:        string(input.Status),
		Rating:        nil,
		Tags:          tags,
		CollectionIDs: []string{},
		Notes:         input.Notes,
		Details: fsMediaDetails{
			Creator:        normalizeOptionalString(input.Creator),
			ReleaseYear:    cloneIntPtr(input.ReleaseYear),
			RuntimeMinutes: cloneIntPtr(input.RuntimeMinutes),
			TotalEpisodes:  cloneIntPtr(input.TotalEpisodes),
			CurrentEpisode: cloneIntPtr(input.CurrentEpisode),
			Album:          normalizeOptionalString(input.Album),
			TotalTracks:    cloneIntPtr(input.TotalTracks),
		},
		CreatedAt: now,
		UpdatedAt: now,
	}
	item := docToMediaItem(docRef.ID, d)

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

		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("create media item in firestore: %w", err)
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, "media.create", reqHash, docRef.ID, item, now); err != nil {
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
	op := "media.update:" + itemID

	var updated MediaItem
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		updated = MediaItem{}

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

		snap, err := tx.Get(docRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrMediaNotFound
			}
			return fmt.Errorf("get media item %s: %w", itemID, err)
		}

		var d fsMediaDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode media item %s: %w", itemID, err)
		}
		if !IsValidCatalogMediaType(MediaType(d.Type)) {
			return ErrMediaNotFound
		}

		if input.Title != nil {
			d.Title = *input.Title
			d.TitleLower = strings.ToLower(*input.Title)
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
		}
		if d.Details.CurrentEpisode != nil && d.Details.TotalEpisodes != nil &&
			*d.Details.CurrentEpisode > *d.Details.TotalEpisodes {
			return ErrInvalidEpisodeProgress
		}
		if input.Album.Set {
			d.Details.Album = normalizeOptionalString(input.Album.Value)
		}
		if input.TotalTracks.Set {
			d.Details.TotalTracks = cloneIntPtr(input.TotalTracks.Value)
		}
		if input.Tags != nil {
			d.Tags = slices.Clone(*input.Tags)
		}
		if input.Notes != nil {
			d.Notes = *input.Notes
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		d.SearchTokens = pagination.BuildSearchTokens(d.Title, creatorOrEmpty(d.Details.Creator), creatorOrEmpty(d.Details.Album))
		d.UpdatedAt = now
		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("update media item %s: %w", itemID, err)
		}

		item := docToMediaItem(itemID, d)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, itemID, item, now); err != nil {
				return err
			}
		}

		updated = item
		return nil
	})
	if err != nil {
		return MediaItem{}, err
	}

	return updated, nil
}

func (r *FirestoreRepository) Delete(ctx context.Context, uid, itemID string) error {
	docRef := r.mediaCollection(uid).Doc(itemID)
	op := "media.delete:" + itemID

	return r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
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
			_, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				return nil
			}
		}

		snap, err := tx.Get(docRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrMediaNotFound
			}
			return fmt.Errorf("check media item %s: %w", itemID, err)
		}

		var d fsMediaDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode media item %s: %w", itemID, err)
		}
		if !IsValidCatalogMediaType(MediaType(d.Type)) {
			return ErrMediaNotFound
		}

		if err := tx.Delete(docRef); err != nil {
			return fmt.Errorf("delete media item %s: %w", itemID, err)
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, itemID, nil, time.Now().UTC()); err != nil {
				return err
			}
		}
		return nil
	})
}
