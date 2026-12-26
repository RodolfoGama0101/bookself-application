package collections

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
	"google.golang.org/api/iterator"
)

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
