package collections

import (
	"context"
	"errors"
	"fmt"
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
