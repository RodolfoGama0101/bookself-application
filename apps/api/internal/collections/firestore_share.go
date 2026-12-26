package collections

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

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
