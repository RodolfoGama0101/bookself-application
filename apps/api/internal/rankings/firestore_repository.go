package rankings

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
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type FirestoreRepository struct {
	client         *firestore.Client
	beforeTxCommit func(op string) error
	readCount      atomic.Int64
}

func NewFirestoreRepository(client *firestore.Client) *FirestoreRepository {
	return &FirestoreRepository{client: client}
}

func (r *FirestoreRepository) ReadCount() int64 {
	return r.readCount.Load()
}

func (r *FirestoreRepository) rankingsCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("rankings")
}

func (r *FirestoreRepository) mediaCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("mediaItems")
}

type fsRankingDoc struct {
	ID        string     `firestore:"id"`
	MediaType string     `firestore:"mediaType"`
	Scope     string     `firestore:"scope"`
	Year      *int       `firestore:"year"`
	Entries   []Entry    `firestore:"entries"`
	CreatedAt *time.Time `firestore:"createdAt"`
	UpdatedAt *time.Time `firestore:"updatedAt"`
}

func docToRanking(parsed ParsedID, d fsRankingDoc) Ranking {
	entries := make([]Entry, len(d.Entries))
	for i, e := range d.Entries {
		entries[i] = cloneEntry(e)
	}
	return Ranking{
		ID:        parsed.ID,
		MediaType: parsed.MediaType,
		Scope:     parsed.Scope,
		Year:      cloneIntPtr(parsed.Year),
		Entries:   entries,
		CreatedAt: cloneTimePtr(d.CreatedAt),
		UpdatedAt: cloneTimePtr(d.UpdatedAt),
	}
}

func rankingToDoc(rk Ranking) fsRankingDoc {
	return fsRankingDoc{
		ID:        rk.ID,
		MediaType: string(rk.MediaType),
		Scope:     string(rk.Scope),
		Year:      cloneIntPtr(rk.Year),
		Entries:   rk.Entries,
		CreatedAt: cloneTimePtr(rk.CreatedAt),
		UpdatedAt: cloneTimePtr(rk.UpdatedAt),
	}
}

type fsMediaItemView struct {
	Type        string                   `firestore:"type"`
	Status      string                   `firestore:"status"`
	Title       string                   `firestore:"title"`
	CoverURL    *string                  `firestore:"coverUrl"`
	Rating      *int                     `firestore:"rating"`
	RankSummary *catalog.ItemRankSummary `firestore:"rankSummary"`
	Details     struct {
		Author  string  `firestore:"author"`
		Creator *string `firestore:"creator"`
	} `firestore:"details"`
}

func mediaDocToSnapshot(id string, d fsMediaItemView) ItemSnapshot {
	var creator *string
	if catalog.MediaType(d.Type) == catalog.MediaTypeBook {
		trimmed := strings.TrimSpace(d.Details.Author)
		if trimmed != "" {
			creator = &trimmed
		}
	} else if d.Details.Creator != nil {
		trimmed := strings.TrimSpace(*d.Details.Creator)
		if trimmed != "" {
			creator = &trimmed
		}
	}
	return ItemSnapshot{
		ID:          id,
		Type:        catalog.MediaType(d.Type),
		Status:      catalog.MediaStatus(d.Status),
		Title:       d.Title,
		Creator:     creator,
		CoverURL:    cloneStrPtr(d.CoverURL),
		Rating:      cloneIntPtr(d.Rating),
		RankSummary: catalog.CloneItemRankSummary(d.RankSummary),
	}
}

func (r *FirestoreRepository) List(ctx context.Context, uid string, mediaType catalog.MediaType) ([]Summary, error) {
	if !IsValidMediaType(mediaType) {
		return nil, ErrInvalidMediaType
	}
	docs, err := r.rankingsCollection(uid).
		Where("mediaType", "==", string(mediaType)).
		Documents(ctx).
		GetAll()
	if err != nil {
		return nil, fmt.Errorf("list rankings: %w", err)
	}
	r.readCount.Add(int64(len(docs)))

	out := make([]Summary, 0, len(docs))
	for _, snap := range docs {
		parsed, pErr := ParseRankingID(snap.Ref.ID)
		if pErr != nil {
			continue
		}
		var d fsRankingDoc
		if err := snap.DataTo(&d); err != nil {
			return nil, fmt.Errorf("decode ranking %s: %w", snap.Ref.ID, err)
		}
		if len(d.Entries) == 0 {
			continue
		}
		out = append(out, ToSummary(docToRanking(parsed, d)))
	}
	sortSummaries(out)
	return out, nil
}

func (r *FirestoreRepository) Get(ctx context.Context, uid, rankingID string) (Ranking, error) {
	parsed, err := ParseRankingID(rankingID)
	if err != nil {
		return Ranking{}, err
	}
	r.readCount.Add(1)
	snap, err := r.rankingsCollection(uid).Doc(parsed.ID).Get(ctx)
	if status.Code(err) == codes.NotFound {
		return EmptyRanking(parsed), nil
	}
	if err != nil {
		return Ranking{}, fmt.Errorf("get ranking %s: %w", parsed.ID, err)
	}
	var d fsRankingDoc
	if err := snap.DataTo(&d); err != nil {
		return Ranking{}, fmt.Errorf("decode ranking %s: %w", parsed.ID, err)
	}
	return docToRanking(parsed, d), nil
}

func (r *FirestoreRepository) AddEntry(ctx context.Context, uid, rankingID string, input AddEntryInput) (Ranking, error) {
	parsed, err := ParseRankingID(rankingID)
	if err != nil {
		return Ranking{}, err
	}
	itemID := strings.TrimSpace(input.MediaItemID)
	if itemID == "" {
		return Ranking{}, ErrItemNotFound
	}
	note, err := ValidateNote(input.Note)
	if err != nil {
		return Ranking{}, err
	}
	if input.SourceYear != nil && !IsValidYear(*input.SourceYear) {
		return Ranking{}, ErrInvalidYear
	}

	op := "rankings.add:" + parsed.ID
	rankRef := r.rankingsCollection(uid).Doc(parsed.ID)
	itemRef := r.mediaCollection(uid).Doc(itemID)
	var result Ranking

	err = r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		idempRef, idempKey, reqHash, replay, err := r.checkIdemp(ctx, tx, uid, op, input)
		if err != nil {
			return err
		}
		if replay != nil {
			result = *replay
			return nil
		}

		r.readCount.Add(2)
		snaps, err := tx.GetAll([]*firestore.DocumentRef{rankRef, itemRef})
		if err != nil {
			return fmt.Errorf("read ranking and item: %w", err)
		}
		rankSnap, itemSnap := snaps[0], snaps[1]
		if !itemSnap.Exists() {
			return ErrItemNotFound
		}
		var itemDoc fsMediaItemView
		if err := itemSnap.DataTo(&itemDoc); err != nil {
			return fmt.Errorf("decode media item %s: %w", itemID, err)
		}
		itemView := mediaDocToSnapshot(itemID, itemDoc)
		if itemView.Type != parsed.MediaType {
			return ErrItemTypeMismatch
		}
		if itemView.Status != catalog.StatusCompleted {
			return ErrItemNotCompleted
		}

		rk := EmptyRanking(parsed)
		if rankSnap.Exists() {
			var d fsRankingDoc
			if err := rankSnap.DataTo(&d); err != nil {
				return fmt.Errorf("decode ranking %s: %w", parsed.ID, err)
			}
			rk = docToRanking(parsed, d)
		}
		if len(rk.Entries) >= MaxRankingItems {
			return ErrRankingLimitExceeded
		}
		oldPos := make(map[string]int, len(rk.Entries))
		for _, e := range rk.Entries {
			if e.MediaItemID == itemID {
				return ErrAlreadyRanked
			}
			oldPos[e.MediaItemID] = e.Position
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		var entrySourceYear *int
		if parsed.Scope == ScopeAllTime && input.SourceYear != nil {
			entrySourceYear = cloneIntPtr(input.SourceYear)
		}
		newEntry := Entry{
			MediaItemID: itemView.ID,
			Title:       itemView.Title,
			Creator:     cloneStrPtr(itemView.Creator),
			CoverURL:    cloneStrPtr(itemView.CoverURL),
			Rating:      cloneIntPtr(itemView.Rating),
			SourceYear:  entrySourceYear,
			Note:        note,
			AddedAt:     now,
			UpdatedAt:   now,
		}
		insertIdx := clampInsertIndex(input.Position, len(rk.Entries))
		rk.Entries = insertEntry(rk.Entries, newEntry, insertIdx)
		if rk.CreatedAt == nil {
			rk.CreatedAt = &now
		}
		rk.UpdatedAt = &now

		// Pre-read shifted items before any tx writes.
		shiftedIDs := changedPositionIDs(oldPos, rk.Entries, itemID)
		shiftedSnaps, err := r.readItemSummaries(tx, uid, shiftedIDs)
		if err != nil {
			return err
		}

		if err := tx.Set(rankRef, rankingToDoc(rk)); err != nil {
			return fmt.Errorf("save ranking %s: %w", parsed.ID, err)
		}
		for _, e := range rk.Entries {
			if e.MediaItemID == itemID {
				pos := e.Position
				if err := tx.Update(itemRef, []firestore.Update{{
					Path:  "rankSummary",
					Value: ApplySummaryPosition(itemView.RankSummary, parsed, &pos),
				}}); err != nil {
					return fmt.Errorf("update rankSummary for %s: %w", itemID, err)
				}
			} else if curSummary, ok := shiftedSnaps[e.MediaItemID]; ok {
				pos := e.Position
				if err := tx.Update(r.mediaCollection(uid).Doc(e.MediaItemID), []firestore.Update{{
					Path:  "rankSummary",
					Value: ApplySummaryPosition(curSummary, parsed, &pos),
				}}); err != nil {
					return fmt.Errorf("update shifted rankSummary for %s: %w", e.MediaItemID, err)
				}
			}
		}

		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, parsed.ID, rk, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit(op); err != nil {
				return err
			}
		}
		result = rk
		return nil
	})
	if err != nil {
		return Ranking{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) UpdateEntry(ctx context.Context, uid, rankingID, mediaItemID string, input UpdateEntryInput) (Ranking, error) {
	parsed, err := ParseRankingID(rankingID)
	if err != nil {
		return Ranking{}, err
	}
	if input.NoteSet && input.Note != nil {
		cleaned, err := ValidateNote(*input.Note)
		if err != nil {
			return Ranking{}, err
		}
		input.Note = &cleaned
	}

	op := "rankings.update:" + parsed.ID + ":" + mediaItemID
	rankRef := r.rankingsCollection(uid).Doc(parsed.ID)
	var result Ranking

	err = r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		idempRef, idempKey, reqHash, replay, err := r.checkIdemp(ctx, tx, uid, op, input)
		if err != nil {
			return err
		}
		if replay != nil {
			result = *replay
			return nil
		}

		r.readCount.Add(1)
		rankSnap, err := tx.Get(rankRef)
		if status.Code(err) == codes.NotFound || !rankSnap.Exists() {
			return ErrEntryNotFound
		}
		if err != nil {
			return fmt.Errorf("read ranking %s: %w", parsed.ID, err)
		}
		var d fsRankingDoc
		if err := rankSnap.DataTo(&d); err != nil {
			return fmt.Errorf("decode ranking %s: %w", parsed.ID, err)
		}
		rk := docToRanking(parsed, d)

		idx := -1
		oldPos := make(map[string]int, len(rk.Entries))
		for i, e := range rk.Entries {
			oldPos[e.MediaItemID] = e.Position
			if e.MediaItemID == mediaItemID {
				idx = i
			}
		}
		if idx == -1 {
			return ErrEntryNotFound
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		if input.NoteSet {
			if input.Note == nil {
				rk.Entries[idx].Note = ""
			} else {
				rk.Entries[idx].Note = *input.Note
			}
		}
		rk.Entries[idx].UpdatedAt = now
		if input.Position != nil {
			targetIdx := clampInsertIndex(input.Position, len(rk.Entries)-1)
			rk.Entries = moveEntry(rk.Entries, idx, targetIdx)
		}
		rk.UpdatedAt = &now

		shiftedIDs := changedPositionIDs(oldPos, rk.Entries, "")
		shiftedSnaps, err := r.readItemSummaries(tx, uid, shiftedIDs)
		if err != nil {
			return err
		}

		if err := tx.Set(rankRef, rankingToDoc(rk)); err != nil {
			return fmt.Errorf("update ranking %s: %w", parsed.ID, err)
		}
		if err := r.writeChangedSummaries(tx, uid, parsed, rk.Entries, shiftedSnaps); err != nil {
			return err
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, parsed.ID, rk, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit(op); err != nil {
				return err
			}
		}
		result = rk
		return nil
	})
	if err != nil {
		return Ranking{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) RemoveEntry(ctx context.Context, uid, rankingID, mediaItemID string) (Ranking, error) {
	parsed, err := ParseRankingID(rankingID)
	if err != nil {
		return Ranking{}, err
	}

	op := "rankings.remove:" + parsed.ID + ":" + mediaItemID
	rankRef := r.rankingsCollection(uid).Doc(parsed.ID)
	var result Ranking

	err = r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		idempRef, idempKey, reqHash, replay, err := r.checkIdemp(ctx, tx, uid, op, mediaItemID)
		if err != nil {
			return err
		}
		if replay != nil {
			result = *replay
			return nil
		}

		r.readCount.Add(1)
		rankSnap, err := tx.Get(rankRef)
		if status.Code(err) == codes.NotFound || !rankSnap.Exists() {
			return ErrEntryNotFound
		}
		if err != nil {
			return fmt.Errorf("read ranking %s: %w", parsed.ID, err)
		}
		var d fsRankingDoc
		if err := rankSnap.DataTo(&d); err != nil {
			return fmt.Errorf("decode ranking %s: %w", parsed.ID, err)
		}
		rk := docToRanking(parsed, d)

		oldPos := make(map[string]int, len(rk.Entries))
		next := make([]Entry, 0, len(rk.Entries))
		found := false
		for _, e := range rk.Entries {
			oldPos[e.MediaItemID] = e.Position
			if e.MediaItemID == mediaItemID {
				found = true
				continue
			}
			next = append(next, e)
		}
		if !found {
			return ErrEntryNotFound
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		renumberEntries(next)
		rk.Entries = next
		rk.UpdatedAt = &now

		shiftedIDs := changedPositionIDs(oldPos, rk.Entries, "")
		allIDs := append([]string{mediaItemID}, shiftedIDs...)
		itemSnaps, err := r.readItemSummaries(tx, uid, allIDs)
		if err != nil {
			return err
		}

		if len(rk.Entries) == 0 {
			if err := tx.Delete(rankRef); err != nil {
				return fmt.Errorf("delete empty ranking %s: %w", parsed.ID, err)
			}
		} else {
			if err := tx.Set(rankRef, rankingToDoc(rk)); err != nil {
				return fmt.Errorf("save ranking %s: %w", parsed.ID, err)
			}
		}

		if curSummary, ok := itemSnaps[mediaItemID]; ok {
			nextSummary := ApplySummaryPosition(curSummary, parsed, nil)
			if err := r.setOrDeleteSummary(tx, uid, mediaItemID, nextSummary); err != nil {
				return err
			}
		}
		if err := r.writeChangedSummaries(tx, uid, parsed, rk.Entries, itemSnaps); err != nil {
			return err
		}

		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, parsed.ID, rk, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit(op); err != nil {
				return err
			}
		}
		result = rk
		return nil
	})
	if err != nil {
		return Ranking{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) Reorder(ctx context.Context, uid, rankingID string, input ReorderInput) (Ranking, error) {
	parsed, err := ParseRankingID(rankingID)
	if err != nil {
		return Ranking{}, err
	}

	op := "rankings.reorder:" + parsed.ID
	rankRef := r.rankingsCollection(uid).Doc(parsed.ID)
	var result Ranking

	err = r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		idempRef, idempKey, reqHash, replay, err := r.checkIdemp(ctx, tx, uid, op, input)
		if err != nil {
			return err
		}
		if replay != nil {
			result = *replay
			return nil
		}

		r.readCount.Add(1)
		rankSnap, err := tx.Get(rankRef)
		rk := EmptyRanking(parsed)
		if err != nil && status.Code(err) != codes.NotFound {
			return fmt.Errorf("read ranking %s: %w", parsed.ID, err)
		}
		if err == nil && rankSnap.Exists() {
			var d fsRankingDoc
			if err := rankSnap.DataTo(&d); err != nil {
				return fmt.Errorf("decode ranking %s: %w", parsed.ID, err)
			}
			rk = docToRanking(parsed, d)
		}

		if len(input.OrderedMediaItemIDs) != len(rk.Entries) {
			return ErrInvalidOrder
		}
		byID := make(map[string]Entry, len(rk.Entries))
		oldPos := make(map[string]int, len(rk.Entries))
		for _, e := range rk.Entries {
			byID[e.MediaItemID] = e
			oldPos[e.MediaItemID] = e.Position
		}
		seen := make(map[string]struct{}, len(input.OrderedMediaItemIDs))
		next := make([]Entry, 0, len(input.OrderedMediaItemIDs))
		for _, rawID := range input.OrderedMediaItemIDs {
			id := strings.TrimSpace(rawID)
			if _, dup := seen[id]; dup {
				return ErrInvalidOrder
			}
			entry, ok := byID[id]
			if !ok {
				return ErrInvalidOrder
			}
			seen[id] = struct{}{}
			next = append(next, entry)
		}

		now := time.Now().UTC().Truncate(time.Microsecond)
		renumberEntries(next)
		rk.Entries = next
		if rk.CreatedAt == nil && len(next) > 0 {
			rk.CreatedAt = &now
		}
		rk.UpdatedAt = &now

		shiftedIDs := changedPositionIDs(oldPos, rk.Entries, "")
		shiftedSnaps, err := r.readItemSummaries(tx, uid, shiftedIDs)
		if err != nil {
			return err
		}

		if len(rk.Entries) > 0 {
			if err := tx.Set(rankRef, rankingToDoc(rk)); err != nil {
				return fmt.Errorf("save reordered ranking %s: %w", parsed.ID, err)
			}
		}
		if err := r.writeChangedSummaries(tx, uid, parsed, rk.Entries, shiftedSnaps); err != nil {
			return err
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, parsed.ID, rk, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit(op); err != nil {
				return err
			}
		}
		result = rk
		return nil
	})
	if err != nil {
		return Ranking{}, err
	}
	return result, nil
}

func (r *FirestoreRepository) PromoteToAllTime(ctx context.Context, uid string, mediaType catalog.MediaType, input PromoteInput) (Ranking, error) {
	if !IsValidMediaType(mediaType) {
		return Ranking{}, ErrInvalidMediaType
	}
	if !IsValidYear(input.SourceYear) {
		return Ranking{}, ErrInvalidYear
	}
	sourceYear := input.SourceYear
	yearID, err := BuildRankingID(mediaType, ScopeYear, &sourceYear)
	if err != nil {
		return Ranking{}, err
	}
	yearRK, err := r.Get(ctx, uid, yearID)
	if err != nil {
		return Ranking{}, err
	}
	var sourceEntry *Entry
	for i := range yearRK.Entries {
		if yearRK.Entries[i].MediaItemID == input.MediaItemID {
			sourceEntry = &yearRK.Entries[i]
			break
		}
	}
	if sourceEntry == nil {
		return Ranking{}, ErrEntryNotFound
	}
	note := input.Note
	if !input.NoteSet {
		note = sourceEntry.Note
	}
	allTimeID, err := BuildRankingID(mediaType, ScopeAllTime, nil)
	if err != nil {
		return Ranking{}, err
	}
	return r.AddEntry(ctx, uid, allTimeID, AddEntryInput{
		MediaItemID: input.MediaItemID,
		Position:    input.Position,
		Note:        note,
		SourceYear:  &sourceYear,
	})
}

// CleanupDeletedItem removes a deleted media item from every ranking referenced in its RankSummary.
func (r *FirestoreRepository) CleanupDeletedItem(ctx context.Context, uid, itemID string, mediaType catalog.MediaType, summary *catalog.ItemRankSummary) error {
	rankingIDs := RankingIDsFromSummary(mediaType, summary)
	for _, rankingID := range rankingIDs {
		_, err := r.RemoveEntry(ctx, uid, rankingID, itemID)
		if err != nil && !errors.Is(err, ErrEntryNotFound) {
			return err
		}
	}
	return nil
}

// SyncItemMetadata updates denormalized snapshot fields (title, creator, cover, rating) in referenced rankings.
func (r *FirestoreRepository) SyncItemMetadata(ctx context.Context, uid string, snap ItemSnapshot) error {
	rankingIDs := RankingIDsFromSummary(snap.Type, snap.RankSummary)
	if len(rankingIDs) == 0 {
		return nil
	}
	now := time.Now().UTC().Truncate(time.Microsecond)
	for _, rankingID := range rankingIDs {
		parsed, err := ParseRankingID(rankingID)
		if err != nil {
			continue
		}
		rankRef := r.rankingsCollection(uid).Doc(parsed.ID)
		err = r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
			docSnap, err := tx.Get(rankRef)
			if status.Code(err) == codes.NotFound || !docSnap.Exists() {
				return nil
			}
			if err != nil {
				return err
			}
			var d fsRankingDoc
			if err := docSnap.DataTo(&d); err != nil {
				return err
			}
			updated := false
			for i := range d.Entries {
				if d.Entries[i].MediaItemID == snap.ID {
					d.Entries[i].Title = snap.Title
					d.Entries[i].Creator = cloneStrPtr(snap.Creator)
					d.Entries[i].CoverURL = cloneStrPtr(snap.CoverURL)
					d.Entries[i].Rating = cloneIntPtr(snap.Rating)
					d.Entries[i].UpdatedAt = now
					updated = true
					break
				}
			}
			if !updated {
				return nil
			}
			d.UpdatedAt = &now
			return tx.Set(rankRef, d)
		})
		if err != nil {
			return fmt.Errorf("sync ranking metadata %s: %w", rankingID, err)
		}
	}
	return nil
}

func (r *FirestoreRepository) checkIdemp(
	ctx context.Context,
	tx *firestore.Transaction,
	uid, op string,
	payload any,
) (*firestore.DocumentRef, string, string, *Ranking, error) {
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	if !hasKey {
		return nil, "", "", nil, nil
	}
	reqHash, err := idempotency.HashPayload(payload)
	if err != nil {
		return nil, "", "", nil, err
	}
	idempRef := idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
	r.readCount.Add(1)
	rec, hit, err := idempotency.CheckInTx(tx, idempRef, reqHash)
	if err != nil {
		return nil, "", "", nil, err
	}
	if hit {
		decoded, err := idempotency.DecodeResponse[Ranking](rec)
		if err != nil {
			return nil, "", "", nil, err
		}
		return idempRef, key, reqHash, &decoded, nil
	}
	return idempRef, key, reqHash, nil, nil
}

func changedPositionIDs(oldPos map[string]int, next []Entry, excludeID string) []string {
	ids := make([]string, 0)
	for _, e := range next {
		if e.MediaItemID == excludeID {
			continue
		}
		if old, ok := oldPos[e.MediaItemID]; !ok || old != e.Position {
			ids = append(ids, e.MediaItemID)
		}
	}
	return ids
}

func (r *FirestoreRepository) readItemSummaries(
	tx *firestore.Transaction,
	uid string,
	ids []string,
) (map[string]*catalog.ItemRankSummary, error) {
	out := make(map[string]*catalog.ItemRankSummary, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	refs := make([]*firestore.DocumentRef, len(ids))
	for i, id := range ids {
		refs[i] = r.mediaCollection(uid).Doc(id)
	}
	r.readCount.Add(int64(len(refs)))
	snaps, err := tx.GetAll(refs)
	if err != nil {
		return nil, fmt.Errorf("read media items for rankSummary sync: %w", err)
	}
	for i, snap := range snaps {
		if !snap.Exists() {
			continue
		}
		var doc struct {
			RankSummary *catalog.ItemRankSummary `firestore:"rankSummary"`
		}
		if err := snap.DataTo(&doc); err != nil {
			return nil, fmt.Errorf("decode rankSummary for %s: %w", ids[i], err)
		}
		out[ids[i]] = catalog.CloneItemRankSummary(doc.RankSummary)
	}
	return out, nil
}

func (r *FirestoreRepository) writeChangedSummaries(
	tx *firestore.Transaction,
	uid string,
	parsed ParsedID,
	entries []Entry,
	loaded map[string]*catalog.ItemRankSummary,
) error {
	for _, e := range entries {
		curSummary, ok := loaded[e.MediaItemID]
		if !ok {
			continue
		}
		pos := e.Position
		nextSummary := ApplySummaryPosition(curSummary, parsed, &pos)
		if err := r.setOrDeleteSummary(tx, uid, e.MediaItemID, nextSummary); err != nil {
			return err
		}
	}
	return nil
}

func (r *FirestoreRepository) setOrDeleteSummary(
	tx *firestore.Transaction,
	uid, itemID string,
	summary *catalog.ItemRankSummary,
) error {
	ref := r.mediaCollection(uid).Doc(itemID)
	var val any = summary
	if summary == nil {
		val = firestore.Delete
	}
	if err := tx.Update(ref, []firestore.Update{{
		Path:  "rankSummary",
		Value: val,
	}}); err != nil {
		return fmt.Errorf("update rankSummary for %s: %w", itemID, err)
	}
	return nil
}
