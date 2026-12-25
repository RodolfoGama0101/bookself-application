package collections

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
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

var errTooManyMembersForSingleTx = errors.New("collection has more than 400 members for single tx delete")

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

type fsPreviewItemDoc struct {
	ID       string  `firestore:"id"`
	Type     string  `firestore:"type"`
	Title    string  `firestore:"title"`
	CoverURL *string `firestore:"coverUrl"`
}

type fsCollectionDoc struct {
	Name         string             `firestore:"name"`
	Description  string             `firestore:"description"`
	Status       string             `firestore:"status"`
	AllowedTypes []string           `firestore:"allowedTypes"`
	ItemCount    int                `firestore:"itemCount"`
	PreviewItems []fsPreviewItemDoc `firestore:"previewItems"`
	ShareID      *string            `firestore:"shareId"`
	SharedAt     *time.Time         `firestore:"sharedAt"`
	CreatedAt    time.Time          `firestore:"createdAt"`
	UpdatedAt    time.Time          `firestore:"updatedAt"`
}

type fsSharedCollectionItemDoc struct {
	ID       string   `firestore:"id"`
	Type     string   `firestore:"type"`
	Title    string   `firestore:"title"`
	Subtitle *string  `firestore:"subtitle"`
	CoverURL *string  `firestore:"coverUrl"`
	Status   string   `firestore:"status"`
	Rating   *int     `firestore:"rating"`
	Tags     []string `firestore:"tags"`
}

type fsSharedCollectionDoc struct {
	OwnerUID       string                      `firestore:"ownerUid"`
	CollectionID   string                      `firestore:"collectionId"`
	ShareID        string                      `firestore:"shareId"`
	Name           string                      `firestore:"name"`
	Description    string                      `firestore:"description"`
	AllowedTypes   []string                    `firestore:"allowedTypes"`
	ItemCount      int                         `firestore:"itemCount"`
	CompletedCount int                         `firestore:"completedCount"`
	AverageRating  *float64                    `firestore:"averageRating"`
	RatedCount     int                         `firestore:"ratedCount"`
	TypeCounts     CollectionTypeCounts        `firestore:"typeCounts"`
	PreviewItems   []fsPreviewItemDoc          `firestore:"previewItems"`
	Items          []fsSharedCollectionItemDoc `firestore:"items"`
	Truncated      bool                        `firestore:"truncated"`
	SharedAt       time.Time                   `firestore:"sharedAt"`
	UpdatedAt      time.Time                   `firestore:"updatedAt"`
}

type fsBookDetails struct {
	Author      string `firestore:"author"`
	ISBN        string `firestore:"isbn,omitempty"`
	Publisher   string `firestore:"publisher,omitempty"`
	TotalPages  int    `firestore:"totalPages"`
	CurrentPage int    `firestore:"currentPage"`
	Format      string `firestore:"format"`
}

type fsMediaDetails struct {
	SeriesProgress *catalog.SeriesProgress `firestore:"seriesProgress,omitempty"`
	Creator        *string                 `firestore:"creator"`
	ReleaseYear    *int                    `firestore:"releaseYear"`
	RuntimeMinutes *int                    `firestore:"runtimeMinutes"`
	TotalEpisodes  *int                    `firestore:"totalEpisodes"`
	CurrentEpisode *int                    `firestore:"currentEpisode"`
}

type fsCollectionItemCommon struct {
	Type          string         `firestore:"type"`
	Title         string         `firestore:"title"`
	CoverURL      *string        `firestore:"coverUrl"`
	Status        string         `firestore:"status"`
	Rating        *int           `firestore:"rating"`
	Tags          []string       `firestore:"tags"`
	CollectionIDs []string       `firestore:"collectionIds"`
	Notes         string         `firestore:"notes"`
	CreatedAt     time.Time      `firestore:"createdAt"`
	UpdatedAt     time.Time      `firestore:"updatedAt"`
	Details       map[string]any `firestore:"details"`
}

func (r *FirestoreRepository) collectionsRef(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("collections")
}

func (r *FirestoreRepository) mediaCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("mediaItems")
}

func (r *FirestoreRepository) sharedCollectionsRef() *firestore.CollectionRef {
	return r.client.Collection("sharedCollections")
}

func docsToPreviewItems(docs []fsPreviewItemDoc) []CollectionPreviewItem {
	if len(docs) == 0 {
		return []CollectionPreviewItem{}
	}
	raw := make([]CollectionPreviewItem, 0, len(docs))
	for _, doc := range docs {
		raw = append(raw, CollectionPreviewItem{
			ID:       doc.ID,
			Type:     catalog.MediaType(strings.TrimSpace(doc.Type)),
			Title:    doc.Title,
			CoverURL: cloneStringPtr(doc.CoverURL),
		})
	}
	return normalizePreviewItems(raw)
}

func previewItemsToDocs(items []CollectionPreviewItem) []fsPreviewItemDoc {
	normalized := normalizePreviewItems(items)
	if len(normalized) == 0 {
		return []fsPreviewItemDoc{}
	}
	docs := make([]fsPreviewItemDoc, 0, len(normalized))
	for _, item := range normalized {
		docs = append(docs, fsPreviewItemDoc{
			ID:       item.ID,
			Type:     string(item.Type),
			Title:    item.Title,
			CoverURL: cloneStringPtr(item.CoverURL),
		})
	}
	return docs
}

func showcaseToFSDoc(ownerUID, collectionID string, sc SharedCollectionShowcase) fsSharedCollectionDoc {
	items := make([]fsSharedCollectionItemDoc, 0, len(sc.Items))
	for _, it := range sc.Items {
		tags := slices.Clone(it.Tags)
		if tags == nil {
			tags = []string{}
		}
		items = append(items, fsSharedCollectionItemDoc{
			ID:       it.ID,
			Type:     string(it.Type),
			Title:    it.Title,
			Subtitle: cloneStringPtr(it.Subtitle),
			CoverURL: cloneStringPtr(it.CoverURL),
			Status:   string(it.Status),
			Rating:   cloneIntPtr(it.Rating),
			Tags:     tags,
		})
	}
	return fsSharedCollectionDoc{
		OwnerUID:       ownerUID,
		CollectionID:   collectionID,
		ShareID:        sc.ShareID,
		Name:           sc.Name,
		Description:    sc.Description,
		AllowedTypes:   mediaTypesToStrings(sc.AllowedTypes),
		ItemCount:      sc.ItemCount,
		CompletedCount: sc.CompletedCount,
		AverageRating:  cloneFloatPtr(sc.AverageRating),
		RatedCount:     sc.RatedCount,
		TypeCounts:     sc.TypeCounts,
		PreviewItems:   previewItemsToDocs(sc.PreviewItems),
		Items:          items,
		Truncated:      sc.Truncated,
		SharedAt:       sc.SharedAt.UTC().Truncate(time.Microsecond),
		UpdatedAt:      sc.UpdatedAt.UTC().Truncate(time.Microsecond),
	}
}

func fsDocToShowcase(shareID string, doc fsSharedCollectionDoc) SharedCollectionShowcase {
	allowed := make([]catalog.MediaType, 0, len(doc.AllowedTypes))
	for _, raw := range doc.AllowedTypes {
		mt := catalog.MediaType(raw)
		if IsValidMediaType(mt) {
			allowed = append(allowed, mt)
		}
	}
	items := make([]SharedCollectionItem, 0, len(doc.Items))
	for _, it := range doc.Items {
		tags := slices.Clone(it.Tags)
		if tags == nil {
			tags = []string{}
		}
		items = append(items, SharedCollectionItem{
			ID:       it.ID,
			Type:     catalog.MediaType(it.Type),
			Title:    it.Title,
			Subtitle: cloneStringPtr(it.Subtitle),
			CoverURL: cloneStringPtr(it.CoverURL),
			Status:   catalog.MediaStatus(it.Status),
			Rating:   cloneIntPtr(it.Rating),
			Tags:     tags,
		})
	}
	resolvedShareID := strings.TrimSpace(doc.ShareID)
	if resolvedShareID == "" {
		resolvedShareID = shareID
	}
	return SharedCollectionShowcase{
		ShareID:        resolvedShareID,
		Name:           doc.Name,
		Description:    doc.Description,
		AllowedTypes:   allowed,
		ItemCount:      max(0, doc.ItemCount),
		CompletedCount: max(0, doc.CompletedCount),
		AverageRating:  cloneFloatPtr(doc.AverageRating),
		RatedCount:     max(0, doc.RatedCount),
		TypeCounts:     doc.TypeCounts,
		PreviewItems:   docsToPreviewItems(doc.PreviewItems),
		Items:          items,
		Truncated:      doc.Truncated,
		SharedAt:       doc.SharedAt.UTC().Truncate(time.Microsecond),
		UpdatedAt:      doc.UpdatedAt.UTC().Truncate(time.Microsecond),
	}
}

func docToCollection(id string, d fsCollectionDoc) Collection {
	allowed := make([]catalog.MediaType, 0, len(d.AllowedTypes))
	for _, raw := range d.AllowedTypes {
		mt := catalog.MediaType(raw)
		if IsValidMediaType(mt) {
			allowed = append(allowed, mt)
		}
	}
	st := CollectionStatus(strings.TrimSpace(d.Status))
	if !IsValidStatus(st) {
		st = StatusActive
	}
	count := d.ItemCount
	if count < 0 {
		count = 0
	}
	return Collection{
		ID:           id,
		Name:         d.Name,
		Description:  d.Description,
		Status:       st,
		AllowedTypes: allowed,
		ItemCount:    count,
		PreviewItems: docsToPreviewItems(d.PreviewItems),
		ShareID:      cloneStringPtr(d.ShareID),
		SharedAt:     cloneTimePtr(d.SharedAt),
		CreatedAt:    d.CreatedAt,
		UpdatedAt:    d.UpdatedAt,
	}
}

func mediaTypesToStrings(types []catalog.MediaType) []string {
	if len(types) == 0 {
		return []string{}
	}
	out := make([]string, len(types))
	for i, mt := range types {
		out[i] = string(mt)
	}
	return out
}

func normalizeOptStr(v *string) *string {
	if v == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*v)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func decodeMemberItem(snap *firestore.DocumentSnapshot) (CollectionMemberItem, error) {
	var common fsCollectionItemCommon
	if err := snap.DataTo(&common); err != nil {
		return CollectionMemberItem{}, fmt.Errorf("decode member item %s: %w", snap.Ref.ID, err)
	}

	tags := common.Tags
	if tags == nil {
		tags = []string{}
	}
	colIDs := common.CollectionIDs
	if colIDs == nil {
		colIDs = []string{}
	}

	mt := catalog.MediaType(common.Type)
	item := CollectionMemberItem{
		ID:            snap.Ref.ID,
		Type:          mt,
		Title:         common.Title,
		CoverURL:      normalizeOptStr(common.CoverURL),
		Status:        catalog.MediaStatus(common.Status),
		Rating:        common.Rating,
		Tags:          tags,
		CollectionIDs: colIDs,
		Notes:         common.Notes,
		CreatedAt:     common.CreatedAt,
		UpdatedAt:     common.UpdatedAt,
	}

	if mt == catalog.MediaTypeBook {
		var wrapper struct {
			Details fsBookDetails `firestore:"details"`
		}
		if err := snap.DataTo(&wrapper); err != nil {
			return CollectionMemberItem{}, fmt.Errorf("decode book details %s: %w", snap.Ref.ID, err)
		}
		var isbnPtr *string
		if wrapper.Details.ISBN != "" {
			v := wrapper.Details.ISBN
			isbnPtr = &v
		}
		var pubPtr *string
		if wrapper.Details.Publisher != "" {
			v := wrapper.Details.Publisher
			pubPtr = &v
		}
		item.BookDetails = &catalog.BookDetails{
			Author:      wrapper.Details.Author,
			ISBN:        isbnPtr,
			Publisher:   pubPtr,
			TotalPages:  wrapper.Details.TotalPages,
			CurrentPage: wrapper.Details.CurrentPage,
			Format:      catalog.BookFormat(wrapper.Details.Format),
		}
		if strings.TrimSpace(wrapper.Details.Author) != "" {
			author := strings.TrimSpace(wrapper.Details.Author)
			item.Subtitle = &author
		}
	} else {
		var wrapper struct {
			Details fsMediaDetails `firestore:"details"`
		}
		if err := snap.DataTo(&wrapper); err != nil {
			return CollectionMemberItem{}, fmt.Errorf("decode media details %s: %w", snap.Ref.ID, err)
		}
		creator := normalizeOptStr(wrapper.Details.Creator)
		item.MediaDetails = &catalog.MediaDetails{
			Creator:        creator,
			ReleaseYear:    wrapper.Details.ReleaseYear,
			RuntimeMinutes: wrapper.Details.RuntimeMinutes,
			TotalEpisodes:  wrapper.Details.TotalEpisodes,
			CurrentEpisode: wrapper.Details.CurrentEpisode,
			SeriesProgress: wrapper.Details.SeriesProgress,
		}
		if creator != nil {
			item.Subtitle = creator
		}
	}

	return item, nil
}

func (r *FirestoreRepository) List(ctx context.Context, uid string, params ListParams) (ListResult, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 50 {
		limit = 50
	}

	filterHash := collectionsFilterHash(params)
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

	statusFilter := strings.TrimSpace(params.Status)
	if statusFilter == "" {
		statusFilter = "all"
	}
	needsPostFilter := statusFilter != "all"

	q := r.collectionsRef(uid).OrderBy("createdAt", firestore.Desc).OrderBy(firestore.DocumentID, firestore.Desc)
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

	items := make([]Collection, 0, limit)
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
			return ListResult{}, fmt.Errorf("iterate collections: %w", err)
		}
		r.readCount.Add(1)
		scanned++

		var d fsCollectionDoc
		if err := doc.DataTo(&d); err != nil {
			return ListResult{}, fmt.Errorf("decode collection %s: %w", doc.Ref.ID, err)
		}
		col := docToCollection(doc.Ref.ID, d)
		lastScannedTime = col.CreatedAt
		lastScannedID = col.ID

		if needsPostFilter && string(col.Status) != statusFilter {
			continue
		}

		if len(items) < limit {
			items = append(items, col)
		} else {
			last := items[len(items)-1]
			encoded := pagination.EncodeCursor(last.CreatedAt, last.ID, filterHash)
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

func (r *FirestoreRepository) GetByID(ctx context.Context, uid, collectionID string) (Collection, error) {
	r.readCount.Add(1)
	snap, err := r.collectionsRef(uid).Doc(collectionID).Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return Collection{}, ErrCollectionNotFound
		}
		return Collection{}, fmt.Errorf("get collection %s: %w", collectionID, err)
	}

	var d fsCollectionDoc
	if err := snap.DataTo(&d); err != nil {
		return Collection{}, fmt.Errorf("decode collection %s: %w", collectionID, err)
	}
	return docToCollection(snap.Ref.ID, d), nil
}

func (r *FirestoreRepository) Create(ctx context.Context, uid string, input CreateInput) (Collection, error) {
	op := "collections.create"
	var created Collection

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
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
				decoded, decErr := idempotency.DecodeResponse[Collection](rec)
				if decErr != nil {
					return decErr
				}
				created = decoded
				return nil
			}
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		docRef := r.collectionsRef(uid).NewDoc()
		d := fsCollectionDoc{
			Name:         input.Name,
			Description:  input.Description,
			Status:       string(StatusActive),
			AllowedTypes: mediaTypesToStrings(input.AllowedTypes),
			ItemCount:    0,
			PreviewItems: []fsPreviewItemDoc{},
			CreatedAt:    now,
			UpdatedAt:    now,
		}

		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("create collection in firestore: %w", err)
		}
		item := docToCollection(docRef.ID, d)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, docRef.ID, item, now); err != nil {
				return err
			}
		}
		created = item
		return nil
	})
	if err != nil {
		return Collection{}, err
	}
	return created, nil
}

func (r *FirestoreRepository) Update(ctx context.Context, uid, collectionID string, input UpdateInput) (Collection, error) {
	docRef := r.collectionsRef(uid).Doc(collectionID)
	op := "collections.update:" + collectionID
	var updated Collection

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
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
				decoded, decErr := idempotency.DecodeResponse[Collection](rec)
				if decErr != nil {
					return decErr
				}
				updated = decoded
				return nil
			}
		}

		r.readCount.Add(1)
		snap, err := tx.Get(docRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("get collection %s: %w", collectionID, err)
		}

		var d fsCollectionDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode collection %s: %w", collectionID, err)
		}
		if strings.TrimSpace(d.Status) == "" {
			d.Status = string(StatusActive)
		}
		if input.Name.Set && input.Name.Value != nil {
			d.Name = *input.Name.Value
		}
		if input.Description.Set && input.Description.Value != nil {
			d.Description = *input.Description.Value
		}
		if input.Status.Set && input.Status.Value != nil {
			d.Status = string(*input.Status.Value)
		}
		if input.AllowedTypes.Set && input.AllowedTypes.Value != nil {
			d.AllowedTypes = mediaTypesToStrings(*input.AllowedTypes.Value)
		}
		now := time.Now().UTC().Truncate(time.Microsecond)
		var revokedShareID string
		if d.Status == string(StatusArchived) && d.ShareID != nil && strings.TrimSpace(*d.ShareID) != "" {
			revokedShareID = strings.TrimSpace(*d.ShareID)
			d.ShareID = nil
			d.SharedAt = nil
		}
		d.UpdatedAt = now

		if revokedShareID != "" {
			if err := tx.Delete(r.sharedCollectionsRef().Doc(revokedShareID)); err != nil {
				return fmt.Errorf("revoke archived shared showcase %s: %w", revokedShareID, err)
			}
		}
		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("update collection %s: %w", collectionID, err)
		}

		item := docToCollection(collectionID, d)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, collectionID, item, now); err != nil {
				return err
			}
		}
		updated = item
		return nil
	})
	if err != nil {
		return Collection{}, err
	}
	return updated, nil
}

func (r *FirestoreRepository) stripCollectionBatch(ctx context.Context, uid, collectionID string, limit int) (int, error) {
	iter := r.mediaCollection(uid).Where("collectionIds", "array-contains", collectionID).Limit(limit).Documents(ctx)
	defer iter.Stop()

	batch := r.client.Batch()
	count := 0
	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return 0, fmt.Errorf("iterate collection members for cleanup: %w", err)
		}
		r.readCount.Add(1)
		var raw struct {
			CollectionIDs []string `firestore:"collectionIds"`
		}
		if err := doc.DataTo(&raw); err != nil {
			return 0, fmt.Errorf("decode collectionIds for %s: %w", doc.Ref.ID, err)
		}
		nextIDs := removeString(raw.CollectionIDs, collectionID)
		batch.Update(doc.Ref, []firestore.Update{{Path: "collectionIds", Value: nextIDs}})
		count++
	}
	if count == 0 {
		return 0, nil
	}
	if _, err := batch.Commit(ctx); err != nil {
		return 0, fmt.Errorf("commit collection member cleanup batch: %w", err)
	}
	return count, nil
}

func (r *FirestoreRepository) Delete(ctx context.Context, uid, collectionID string) error {
	docRef := r.collectionsRef(uid).Doc(collectionID)
	op := "collections.delete:" + collectionID

	for {
		err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
			var idempRef *firestore.DocumentRef
			var idempKey string
			var reqHash string
			if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
				var hashErr error
				reqHash, hashErr = idempotency.HashPayload(collectionID)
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
			colSnap, err := tx.Get(docRef)
			if err != nil {
				if status.Code(err) == codes.NotFound {
					return ErrCollectionNotFound
				}
				return fmt.Errorf("check collection %s: %w", collectionID, err)
			}
			var colDoc fsCollectionDoc
			if err := colSnap.DataTo(&colDoc); err != nil {
				return fmt.Errorf("decode collection %s for delete: %w", collectionID, err)
			}

			iter := tx.Documents(r.mediaCollection(uid).Where("collectionIds", "array-contains", collectionID).Limit(401))

			type memberUpdate struct {
				ref *firestore.DocumentRef
				ids []string
			}
			var updates []memberUpdate
			for {
				memberSnap, err := iter.Next()
				if errors.Is(err, iterator.Done) {
					break
				}
				if err != nil {
					iter.Stop()
					return fmt.Errorf("list collection members for delete: %w", err)
				}
				r.readCount.Add(1)
				if len(updates) >= 400 {
					iter.Stop()
					return errTooManyMembersForSingleTx
				}
				var raw struct {
					CollectionIDs []string `firestore:"collectionIds"`
				}
				if err := memberSnap.DataTo(&raw); err != nil {
					iter.Stop()
					return fmt.Errorf("decode member collectionIds %s: %w", memberSnap.Ref.ID, err)
				}
				updates = append(updates, memberUpdate{
					ref: memberSnap.Ref,
					ids: removeString(raw.CollectionIDs, collectionID),
				})
			}
			iter.Stop()

			for _, upd := range updates {
				if err := tx.Update(upd.ref, []firestore.Update{{Path: "collectionIds", Value: upd.ids}}); err != nil {
					return fmt.Errorf("remove collection reference from item %s: %w", upd.ref.ID, err)
				}
			}
			if colDoc.ShareID != nil {
				if shareID := strings.TrimSpace(*colDoc.ShareID); shareID != "" {
					if err := tx.Delete(r.sharedCollectionsRef().Doc(shareID)); err != nil {
						return fmt.Errorf("delete shared showcase %s: %w", shareID, err)
					}
				}
			}
			if err := tx.Delete(docRef); err != nil {
				return fmt.Errorf("delete collection %s: %w", collectionID, err)
			}
			if idempRef != nil {
				if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, collectionID, nil, time.Now().UTC()); err != nil {
					return err
				}
			}
			return nil
		})
		if errors.Is(err, errTooManyMembersForSingleTx) {
			stripped, batchErr := r.stripCollectionBatch(ctx, uid, collectionID, 400)
			if batchErr != nil {
				return batchErr
			}
			if stripped == 0 {
				return fmt.Errorf("unexpected empty batch during collection delete")
			}
			continue
		}
		return err
	}
}

func (r *FirestoreRepository) ListItems(ctx context.Context, uid, collectionID string, params ListItemsParams) (ListItemsResult, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	filterHash := collectionItemsFilterHash(collectionID, params)
	var cur pagination.Cursor
	hasCursor := false
	if params.Cursor != "" {
		var err error
		cur, err = pagination.DecodeCursor(params.Cursor, filterHash)
		if err != nil {
			return ListItemsResult{}, ErrInvalidCursor
		}
		hasCursor = true
	}

	queryCtx, cancelQuery := context.WithCancel(ctx)
	defer cancelQuery()

	var (
		col        Collection
		colErr     error
		items      = make([]CollectionMemberItem, 0, limit)
		nextCursor *string
		itemsErr   error
		wg         sync.WaitGroup
	)

	wg.Add(2)
	go func() {
		defer wg.Done()
		col, colErr = r.GetByID(queryCtx, uid, collectionID)
		if colErr != nil {
			cancelQuery()
		}
	}()
	go func() {
		defer wg.Done()
		q := r.mediaCollection(uid).Where("collectionIds", "array-contains", collectionID)
		if params.Type != nil {
			q = q.Where("type", "==", string(*params.Type))
		}
		if params.Status != nil {
			q = q.Where("status", "==", string(*params.Status))
		}
		q = q.OrderBy("updatedAt", firestore.Desc).OrderBy(firestore.DocumentID, firestore.Desc)
		if hasCursor {
			q = q.StartAfter(cur.Time(), cur.ID)
		}
		q = q.Limit(limit + 1)

		iter := q.Documents(queryCtx)
		defer iter.Stop()

		for {
			doc, err := iter.Next()
			if errors.Is(err, iterator.Done) {
				break
			}
			if err != nil {
				itemsErr = fmt.Errorf("iterate collection items: %w", err)
				return
			}
			r.readCount.Add(1)

			item, decErr := decodeMemberItem(doc)
			if decErr != nil {
				itemsErr = decErr
				return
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
	}()
	wg.Wait()

	if colErr != nil {
		return ListItemsResult{}, colErr
	}
	if itemsErr != nil {
		return ListItemsResult{}, itemsErr
	}

	return ListItemsResult{
		Collection: col,
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func (r *FirestoreRepository) AddItem(ctx context.Context, uid, collectionID, itemID string) (MembershipResult, error) {
	colRef := r.collectionsRef(uid).Doc(collectionID)
	itemRef := r.mediaCollection(uid).Doc(itemID)
	op := "collections.add_item:" + collectionID + ":" + itemID
	var result MembershipResult

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(struct {
				CollectionID string `json:"collectionId"`
				ItemID       string `json:"itemId"`
			}{collectionID, itemID})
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
				decoded, decErr := idempotency.DecodeResponse[MembershipResult](rec)
				if decErr != nil {
					return decErr
				}
				result = decoded
				return nil
			}
		}

		r.readCount.Add(2)
		snaps, err := tx.GetAll([]*firestore.DocumentRef{colRef, itemRef})
		if err != nil {
			return fmt.Errorf("read collection %s and item %s: %w", collectionID, itemID, err)
		}
		colSnap, itemSnap := snaps[0], snaps[1]
		if !colSnap.Exists() {
			return ErrCollectionNotFound
		}
		if !itemSnap.Exists() {
			return ErrItemNotFound
		}

		var colDoc fsCollectionDoc
		if err := colSnap.DataTo(&colDoc); err != nil {
			return fmt.Errorf("decode collection %s: %w", collectionID, err)
		}
		col := docToCollection(collectionID, colDoc)
		if col.Status == StatusArchived {
			return ErrCollectionArchived
		}

		var itemDoc struct {
			Type          string   `firestore:"type"`
			Title         string   `firestore:"title"`
			CoverURL      *string  `firestore:"coverUrl"`
			CollectionIDs []string `firestore:"collectionIds"`
		}
		if err := itemSnap.DataTo(&itemDoc); err != nil {
			return fmt.Errorf("decode item %s: %w", itemID, err)
		}
		itemType := catalog.MediaType(itemDoc.Type)
		if !IsValidMediaType(itemType) {
			return ErrItemNotFound
		}
		if len(col.AllowedTypes) > 0 && !slices.Contains(col.AllowedTypes, itemType) {
			return ErrMediaTypeNotAllowed
		}

		currentIDs := dedupeStrings(itemDoc.CollectionIDs)
		now := time.Now().UTC().Truncate(time.Microsecond)
		if slices.Contains(currentIDs, collectionID) {
			res := MembershipResult{
				Collection:    col,
				ItemID:        itemID,
				CollectionIDs: currentIDs,
			}
			if idempRef != nil {
				if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, itemID, res, now); err != nil {
					return err
				}
			}
			result = res
			return nil
		}

		if len(currentIDs) >= MaxItemCollections {
			return ErrTooManyCollections
		}

		nextIDs := append(currentIDs, collectionID)
		col.ItemCount++
		col.PreviewItems = prependPreviewItem(col.PreviewItems, CollectionPreviewItem{
			ID:       itemID,
			Type:     itemType,
			Title:    strings.TrimSpace(itemDoc.Title),
			CoverURL: cloneStringPtr(itemDoc.CoverURL),
		})
		col.UpdatedAt = now

		if err := tx.Update(itemRef, []firestore.Update{{Path: "collectionIds", Value: nextIDs}}); err != nil {
			return fmt.Errorf("update item collectionIds %s: %w", itemID, err)
		}
		if err := tx.Update(colRef, []firestore.Update{
			{Path: "itemCount", Value: col.ItemCount},
			{Path: "previewItems", Value: previewItemsToDocs(col.PreviewItems)},
			{Path: "updatedAt", Value: now},
		}); err != nil {
			return fmt.Errorf("update collection count %s: %w", collectionID, err)
		}

		res := MembershipResult{
			Collection:    col,
			ItemID:        itemID,
			CollectionIDs: nextIDs,
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, itemID, res, now); err != nil {
				return err
			}
		}
		result = res
		return nil
	})
	if err != nil {
		return MembershipResult{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) RemoveItem(ctx context.Context, uid, collectionID, itemID string) (MembershipResult, error) {
	colRef := r.collectionsRef(uid).Doc(collectionID)
	itemRef := r.mediaCollection(uid).Doc(itemID)
	op := "collections.remove_item:" + collectionID + ":" + itemID
	var result MembershipResult

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(struct {
				CollectionID string `json:"collectionId"`
				ItemID       string `json:"itemId"`
			}{collectionID, itemID})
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
				decoded, decErr := idempotency.DecodeResponse[MembershipResult](rec)
				if decErr != nil {
					return decErr
				}
				result = decoded
				return nil
			}
		}

		r.readCount.Add(2)
		snaps, err := tx.GetAll([]*firestore.DocumentRef{colRef, itemRef})
		if err != nil {
			return fmt.Errorf("read collection %s and item %s: %w", collectionID, itemID, err)
		}
		colSnap, itemSnap := snaps[0], snaps[1]
		if !colSnap.Exists() {
			return ErrCollectionNotFound
		}
		if !itemSnap.Exists() {
			return ErrItemNotFound
		}

		var colDoc fsCollectionDoc
		if err := colSnap.DataTo(&colDoc); err != nil {
			return fmt.Errorf("decode collection %s: %w", collectionID, err)
		}
		col := docToCollection(collectionID, colDoc)

		var itemDoc struct {
			Type          string   `firestore:"type"`
			CollectionIDs []string `firestore:"collectionIds"`
		}
		if err := itemSnap.DataTo(&itemDoc); err != nil {
			return fmt.Errorf("decode item %s: %w", itemID, err)
		}
		if !IsValidMediaType(catalog.MediaType(itemDoc.Type)) {
			return ErrItemNotFound
		}

		currentIDs := dedupeStrings(itemDoc.CollectionIDs)
		now := time.Now().UTC().Truncate(time.Microsecond)
		if !slices.Contains(currentIDs, collectionID) {
			res := MembershipResult{
				Collection:    col,
				ItemID:        itemID,
				CollectionIDs: currentIDs,
			}
			if idempRef != nil {
				if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, itemID, res, now); err != nil {
					return err
				}
			}
			result = res
			return nil
		}

		nextIDs := removeString(currentIDs, collectionID)
		if col.ItemCount > 0 {
			col.ItemCount--
		}
		col.PreviewItems = removePreviewItem(col.PreviewItems, itemID)
		col.UpdatedAt = now

		if err := tx.Update(itemRef, []firestore.Update{{Path: "collectionIds", Value: nextIDs}}); err != nil {
			return fmt.Errorf("update item collectionIds %s: %w", itemID, err)
		}
		if err := tx.Update(colRef, []firestore.Update{
			{Path: "itemCount", Value: col.ItemCount},
			{Path: "previewItems", Value: previewItemsToDocs(col.PreviewItems)},
			{Path: "updatedAt", Value: now},
		}); err != nil {
			return fmt.Errorf("update collection count %s: %w", collectionID, err)
		}

		res := MembershipResult{
			Collection:    col,
			ItemID:        itemID,
			CollectionIDs: nextIDs,
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, itemID, res, now); err != nil {
				return err
			}
		}
		result = res
		return nil
	})
	if err != nil {
		return MembershipResult{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) PublishShare(ctx context.Context, uid, collectionID string) (ShareResult, error) {
	colRef := r.collectionsRef(uid).Doc(collectionID)
	op := "collections.publish_share:" + collectionID
	candidateToken, err := generateShareToken()
	if err != nil {
		return ShareResult{}, fmt.Errorf("generate share token: %w", err)
	}
	var result ShareResult

	err = r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(collectionID)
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
				decoded, decErr := idempotency.DecodeResponse[ShareResult](rec)
				if decErr != nil {
					return decErr
				}
				result = decoded
				return nil
			}
		}

		r.readCount.Add(1)
		colSnap, err := tx.Get(colRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("read collection %s: %w", collectionID, err)
		}
		var colDoc fsCollectionDoc
		if err := colSnap.DataTo(&colDoc); err != nil {
			return fmt.Errorf("decode collection %s: %w", collectionID, err)
		}
		col := docToCollection(collectionID, colDoc)

		q := r.mediaCollection(uid).
			Where("collectionIds", "array-contains", collectionID).
			OrderBy("updatedAt", firestore.Desc).
			OrderBy(firestore.DocumentID, firestore.Desc).
			Limit(MaxSharedItems + 1)
		iter := tx.Documents(q)
		var members []CollectionMemberItem
		for {
			doc, err := iter.Next()
			if errors.Is(err, iterator.Done) {
				break
			}
			if err != nil {
				iter.Stop()
				return fmt.Errorf("iterate collection members for share %s: %w", collectionID, err)
			}
			r.readCount.Add(1)
			member, decErr := decodeMemberItem(doc)
			if decErr != nil {
				iter.Stop()
				return decErr
			}
			members = append(members, member)
		}
		iter.Stop()

		now := time.Now().UTC().Truncate(time.Microsecond)
		shareID := candidateToken
		sharedAt := now
		if col.ShareID != nil && *col.ShareID != "" {
			shareID = *col.ShareID
			if col.SharedAt != nil && !col.SharedAt.IsZero() {
				sharedAt = col.SharedAt.UTC().Truncate(time.Microsecond)
			}
		}

		showcase := buildShowcaseFromMembers(shareID, col, members, sharedAt, now)
		if err := tx.Set(r.sharedCollectionsRef().Doc(shareID), showcaseToFSDoc(uid, collectionID, showcase)); err != nil {
			return fmt.Errorf("write shared showcase %s: %w", shareID, err)
		}

		shareIDCopy := shareID
		sharedAtCopy := sharedAt
		col.ShareID = &shareIDCopy
		col.SharedAt = &sharedAtCopy
		col.PreviewItems = normalizePreviewItems(showcase.PreviewItems)
		col.UpdatedAt = now

		if err := tx.Update(colRef, []firestore.Update{
			{Path: "shareId", Value: shareID},
			{Path: "sharedAt", Value: sharedAt},
			{Path: "previewItems", Value: previewItemsToDocs(col.PreviewItems)},
			{Path: "updatedAt", Value: now},
		}); err != nil {
			return fmt.Errorf("update collection share metadata %s: %w", collectionID, err)
		}

		res := ShareResult{
			Collection: col,
			Showcase:   showcase,
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, shareID, res, now); err != nil {
				return err
			}
		}
		result = res
		return nil
	})
	if err != nil {
		return ShareResult{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) RevokeShare(ctx context.Context, uid, collectionID string) (Collection, error) {
	colRef := r.collectionsRef(uid).Doc(collectionID)
	op := "collections.revoke_share:" + collectionID
	var updated Collection

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(collectionID)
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
				decoded, decErr := idempotency.DecodeResponse[Collection](rec)
				if decErr != nil {
					return decErr
				}
				updated = decoded
				return nil
			}
		}

		r.readCount.Add(1)
		colSnap, err := tx.Get(colRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("read collection %s: %w", collectionID, err)
		}
		var colDoc fsCollectionDoc
		if err := colSnap.DataTo(&colDoc); err != nil {
			return fmt.Errorf("decode collection %s: %w", collectionID, err)
		}
		col := docToCollection(collectionID, colDoc)

		now := time.Now().UTC().Truncate(time.Microsecond)
		if col.ShareID != nil && *col.ShareID != "" {
			if err := tx.Delete(r.sharedCollectionsRef().Doc(*col.ShareID)); err != nil {
				return fmt.Errorf("delete shared showcase %s: %w", *col.ShareID, err)
			}
			col.ShareID = nil
			col.SharedAt = nil
			col.UpdatedAt = now
			if err := tx.Update(colRef, []firestore.Update{
				{Path: "shareId", Value: nil},
				{Path: "sharedAt", Value: nil},
				{Path: "updatedAt", Value: now},
			}); err != nil {
				return fmt.Errorf("clear collection share metadata %s: %w", collectionID, err)
			}
		} else if col.SharedAt != nil {
			col.SharedAt = nil
			col.UpdatedAt = now
			if err := tx.Update(colRef, []firestore.Update{
				{Path: "sharedAt", Value: nil},
				{Path: "updatedAt", Value: now},
			}); err != nil {
				return fmt.Errorf("clear collection sharedAt %s: %w", collectionID, err)
			}
		}

		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, collectionID, col, now); err != nil {
				return err
			}
		}
		updated = col
		return nil
	})
	if err != nil {
		return Collection{}, err
	}
	return updated, nil
}

func (r *FirestoreRepository) GetSharedShowcase(ctx context.Context, shareID string) (SharedCollectionShowcase, error) {
	trimmed := strings.TrimSpace(shareID)
	r.readCount.Add(1)
	snap, err := r.sharedCollectionsRef().Doc(trimmed).Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return SharedCollectionShowcase{}, ErrSharedCollectionNotFound
		}
		return SharedCollectionShowcase{}, fmt.Errorf("get shared showcase %s: %w", trimmed, err)
	}

	var doc fsSharedCollectionDoc
	if err := snap.DataTo(&doc); err != nil {
		return SharedCollectionShowcase{}, fmt.Errorf("decode shared showcase %s: %w", trimmed, err)
	}
	return fsDocToShowcase(snap.Ref.ID, doc), nil
}

func dedupeStrings(values []string) []string {
	if len(values) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(values))
	out := make([]string, 0, len(values))
	for _, raw := range values {
		v := strings.TrimSpace(raw)
		if v == "" {
			continue
		}
		if _, ok := seen[v]; ok {
			continue
		}
		seen[v] = struct{}{}
		out = append(out, v)
	}
	return out
}

func removeString(values []string, target string) []string {
	if len(values) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(values))
	for _, raw := range values {
		if raw == target || strings.TrimSpace(raw) == "" {
			continue
		}
		out = append(out, raw)
	}
	return out
}
