package rankings

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

type Repository interface {
	List(ctx context.Context, uid string, mediaType catalog.MediaType) ([]Summary, error)
	Get(ctx context.Context, uid, rankingID string) (Ranking, error)
	AddEntry(ctx context.Context, uid, rankingID string, input AddEntryInput) (Ranking, error)
	UpdateEntry(ctx context.Context, uid, rankingID, mediaItemID string, input UpdateEntryInput) (Ranking, error)
	RemoveEntry(ctx context.Context, uid, rankingID, mediaItemID string) (Ranking, error)
	Reorder(ctx context.Context, uid, rankingID string, input ReorderInput) (Ranking, error)
	PromoteToAllTime(ctx context.Context, uid string, mediaType catalog.MediaType, input PromoteInput) (Ranking, error)
}

type ItemStore interface {
	GetItem(uid, itemID string) (ItemSnapshot, bool)
	SetRankSummary(uid, itemID string, summary *catalog.ItemRankSummary)
}

type Snapshot struct {
	Rankings map[string]map[string]Ranking `json:"rankings"`
}

type MemoryRepository struct {
	mu        sync.RWMutex
	rankings  map[string]map[string]Ranking
	itemStore ItemStore
	idemp     *idempotency.MemoryStore
	onChange  func()
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		rankings: make(map[string]map[string]Ranking),
		idemp:    idempotency.NewMemoryStore(),
	}
}

func (r *MemoryRepository) SetItemStore(store ItemStore) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.itemStore = store
}

func (r *MemoryRepository) SetOnChange(fn func()) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.onChange = fn
}

func (r *MemoryRepository) notifyChange() {
	if r.onChange != nil {
		r.onChange()
	}
}

func (r *MemoryRepository) Export() Snapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := Snapshot{Rankings: make(map[string]map[string]Ranking, len(r.rankings))}
	for uid, userRankings := range r.rankings {
		copied := make(map[string]Ranking, len(userRankings))
		for id, rk := range userRankings {
			copied[id] = cloneRanking(rk)
		}
		out.Rankings[uid] = copied
	}
	return out
}

func (r *MemoryRepository) Import(snap Snapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.rankings = make(map[string]map[string]Ranking, len(snap.Rankings))
	for uid, userRankings := range snap.Rankings {
		copied := make(map[string]Ranking, len(userRankings))
		for id, rk := range userRankings {
			copied[id] = cloneRanking(rk)
		}
		r.rankings[uid] = copied
	}
}

func (r *MemoryRepository) PurgeUser(uid string) int {
	r.mu.Lock()
	deleted := len(r.rankings[uid])
	delete(r.rankings, uid)
	if r.idemp != nil {
		r.idemp.PurgeUser(uid)
	}
	onChange := r.onChange
	r.mu.Unlock()
	if onChange != nil {
		onChange()
	}
	return deleted
}

func (r *MemoryRepository) ensureUserLocked(uid string) map[string]Ranking {
	m, ok := r.rankings[uid]
	if !ok {
		m = make(map[string]Ranking)
		r.rankings[uid] = m
	}
	return m
}

func (r *MemoryRepository) List(_ context.Context, uid string, mediaType catalog.MediaType) ([]Summary, error) {
	if !IsValidMediaType(mediaType) {
		return nil, ErrInvalidMediaType
	}
	r.mu.RLock()
	defer r.mu.RUnlock()

	userRankings := r.rankings[uid]
	out := make([]Summary, 0, len(userRankings))
	for _, rk := range userRankings {
		if rk.MediaType == mediaType && len(rk.Entries) > 0 {
			out = append(out, ToSummary(rk))
		}
	}
	sortSummaries(out)
	return out, nil
}

func (r *MemoryRepository) Get(_ context.Context, uid, rankingID string) (Ranking, error) {
	parsed, err := ParseRankingID(rankingID)
	if err != nil {
		return Ranking{}, err
	}
	r.mu.RLock()
	defer r.mu.RUnlock()

	if userRankings, ok := r.rankings[uid]; ok {
		if rk, exists := userRankings[parsed.ID]; exists {
			return cloneRanking(rk), nil
		}
	}
	return EmptyRanking(parsed), nil
}

func (r *MemoryRepository) AddEntry(ctx context.Context, uid, rankingID string, input AddEntryInput) (Ranking, error) {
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
	if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
		reqHash, err := idempotency.HashPayload(input)
		if err != nil {
			return Ranking{}, err
		}
		if rec, hit, err := r.idemp.Get(uid, op, key, reqHash); err != nil {
			return Ranking{}, err
		} else if hit {
			return idempotency.DecodeResponse[Ranking](rec)
		}
		res, err := r.addEntryLocked(uid, parsed, itemID, input.Position, note, input.SourceYear)
		if err != nil {
			return Ranking{}, err
		}
		if err := r.idemp.Save(uid, op, key, reqHash, parsed.ID, res, time.Now().UTC()); err != nil {
			return Ranking{}, err
		}
		return res, nil
	}

	return r.addEntryLocked(uid, parsed, itemID, input.Position, note, input.SourceYear)
}

func (r *MemoryRepository) addEntryLocked(uid string, parsed ParsedID, itemID string, position *int, note string, sourceYear *int) (Ranking, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.itemStore == nil {
		return Ranking{}, ErrItemNotFound
	}
	snap, found := r.itemStore.GetItem(uid, itemID)
	if !found {
		return Ranking{}, ErrItemNotFound
	}
	if snap.Type != parsed.MediaType {
		return Ranking{}, ErrItemTypeMismatch
	}
	if snap.Status != catalog.StatusCompleted {
		return Ranking{}, ErrItemNotCompleted
	}

	userRankings := r.ensureUserLocked(uid)
	rk, exists := userRankings[parsed.ID]
	if !exists {
		rk = EmptyRanking(parsed)
	}
	if len(rk.Entries) >= MaxRankingItems {
		return Ranking{}, ErrRankingLimitExceeded
	}
	oldPos := make(map[string]int, len(rk.Entries))
	for _, e := range rk.Entries {
		if e.MediaItemID == itemID {
			return Ranking{}, ErrAlreadyRanked
		}
		oldPos[e.MediaItemID] = e.Position
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	var entrySourceYear *int
	if parsed.Scope == ScopeAllTime && sourceYear != nil {
		entrySourceYear = cloneIntPtr(sourceYear)
	}
	newEntry := Entry{
		MediaItemID: snap.ID,
		Title:       snap.Title,
		Creator:     cloneStrPtr(snap.Creator),
		CoverURL:    cloneStrPtr(snap.CoverURL),
		Rating:      cloneIntPtr(snap.Rating),
		SourceYear:  entrySourceYear,
		Note:        note,
		AddedAt:     now,
		UpdatedAt:   now,
	}

	insertIdx := clampInsertIndex(position, len(rk.Entries))
	rk.Entries = insertEntry(rk.Entries, newEntry, insertIdx)
	if rk.CreatedAt == nil {
		rk.CreatedAt = &now
	}
	rk.UpdatedAt = &now
	userRankings[parsed.ID] = rk

	r.syncChangedPositionsLocked(uid, parsed, oldPos, rk.Entries)
	r.notifyChange()
	return cloneRanking(rk), nil
}

func (r *MemoryRepository) UpdateEntry(ctx context.Context, uid, rankingID, mediaItemID string, input UpdateEntryInput) (Ranking, error) {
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
	if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
		reqHash, err := idempotency.HashPayload(input)
		if err != nil {
			return Ranking{}, err
		}
		if rec, hit, err := r.idemp.Get(uid, op, key, reqHash); err != nil {
			return Ranking{}, err
		} else if hit {
			return idempotency.DecodeResponse[Ranking](rec)
		}
		res, err := r.updateEntryLocked(uid, parsed, mediaItemID, input)
		if err != nil {
			return Ranking{}, err
		}
		if err := r.idemp.Save(uid, op, key, reqHash, parsed.ID, res, time.Now().UTC()); err != nil {
			return Ranking{}, err
		}
		return res, nil
	}

	return r.updateEntryLocked(uid, parsed, mediaItemID, input)
}

func (r *MemoryRepository) updateEntryLocked(uid string, parsed ParsedID, mediaItemID string, input UpdateEntryInput) (Ranking, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	userRankings := r.rankings[uid]
	if userRankings == nil {
		return Ranking{}, ErrEntryNotFound
	}
	rk, exists := userRankings[parsed.ID]
	if !exists {
		return Ranking{}, ErrEntryNotFound
	}
	idx := -1
	oldPos := make(map[string]int, len(rk.Entries))
	for i, e := range rk.Entries {
		oldPos[e.MediaItemID] = e.Position
		if e.MediaItemID == mediaItemID {
			idx = i
		}
	}
	if idx == -1 {
		return Ranking{}, ErrEntryNotFound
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
	userRankings[parsed.ID] = rk

	r.syncChangedPositionsLocked(uid, parsed, oldPos, rk.Entries)
	r.notifyChange()
	return cloneRanking(rk), nil
}

func (r *MemoryRepository) RemoveEntry(ctx context.Context, uid, rankingID, mediaItemID string) (Ranking, error) {
	parsed, err := ParseRankingID(rankingID)
	if err != nil {
		return Ranking{}, err
	}

	op := "rankings.remove:" + parsed.ID + ":" + mediaItemID
	if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
		reqHash, err := idempotency.HashPayload(mediaItemID)
		if err != nil {
			return Ranking{}, err
		}
		if rec, hit, err := r.idemp.Get(uid, op, key, reqHash); err != nil {
			return Ranking{}, err
		} else if hit {
			return idempotency.DecodeResponse[Ranking](rec)
		}
		res, err := r.removeEntryLocked(uid, parsed, mediaItemID)
		if err != nil {
			return Ranking{}, err
		}
		if err := r.idemp.Save(uid, op, key, reqHash, parsed.ID, res, time.Now().UTC()); err != nil {
			return Ranking{}, err
		}
		return res, nil
	}

	return r.removeEntryLocked(uid, parsed, mediaItemID)
}

func (r *MemoryRepository) removeEntryLocked(uid string, parsed ParsedID, mediaItemID string) (Ranking, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	userRankings := r.rankings[uid]
	if userRankings == nil {
		return Ranking{}, ErrEntryNotFound
	}
	rk, exists := userRankings[parsed.ID]
	if !exists {
		return Ranking{}, ErrEntryNotFound
	}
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
		return Ranking{}, ErrEntryNotFound
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	renumberEntries(next)
	rk.Entries = next
	rk.UpdatedAt = &now
	if len(rk.Entries) == 0 {
		delete(userRankings, parsed.ID)
	} else {
		userRankings[parsed.ID] = rk
	}

	if r.itemStore != nil {
		if snap, ok := r.itemStore.GetItem(uid, mediaItemID); ok {
			r.itemStore.SetRankSummary(uid, mediaItemID, ApplySummaryPosition(snap.RankSummary, parsed, nil))
		}
	}
	r.syncChangedPositionsLocked(uid, parsed, oldPos, rk.Entries)
	r.notifyChange()
	return cloneRanking(rk), nil
}

func (r *MemoryRepository) Reorder(ctx context.Context, uid, rankingID string, input ReorderInput) (Ranking, error) {
	parsed, err := ParseRankingID(rankingID)
	if err != nil {
		return Ranking{}, err
	}

	op := "rankings.reorder:" + parsed.ID
	if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
		reqHash, err := idempotency.HashPayload(input)
		if err != nil {
			return Ranking{}, err
		}
		if rec, hit, err := r.idemp.Get(uid, op, key, reqHash); err != nil {
			return Ranking{}, err
		} else if hit {
			return idempotency.DecodeResponse[Ranking](rec)
		}
		res, err := r.reorderLocked(uid, parsed, input.OrderedMediaItemIDs)
		if err != nil {
			return Ranking{}, err
		}
		if err := r.idemp.Save(uid, op, key, reqHash, parsed.ID, res, time.Now().UTC()); err != nil {
			return Ranking{}, err
		}
		return res, nil
	}

	return r.reorderLocked(uid, parsed, input.OrderedMediaItemIDs)
}

func (r *MemoryRepository) reorderLocked(uid string, parsed ParsedID, orderedIDs []string) (Ranking, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	userRankings := r.rankings[uid]
	var rk Ranking
	if userRankings != nil {
		rk = userRankings[parsed.ID]
	}
	if rk.ID == "" {
		rk = EmptyRanking(parsed)
	}
	if len(orderedIDs) != len(rk.Entries) {
		return Ranking{}, ErrInvalidOrder
	}
	byID := make(map[string]Entry, len(rk.Entries))
	oldPos := make(map[string]int, len(rk.Entries))
	for _, e := range rk.Entries {
		byID[e.MediaItemID] = e
		oldPos[e.MediaItemID] = e.Position
	}

	seen := make(map[string]struct{}, len(orderedIDs))
	next := make([]Entry, 0, len(orderedIDs))
	for _, rawID := range orderedIDs {
		id := strings.TrimSpace(rawID)
		if _, dup := seen[id]; dup {
			return Ranking{}, ErrInvalidOrder
		}
		entry, ok := byID[id]
		if !ok {
			return Ranking{}, ErrInvalidOrder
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
	if len(next) > 0 {
		r.ensureUserLocked(uid)[parsed.ID] = rk
	}

	r.syncChangedPositionsLocked(uid, parsed, oldPos, rk.Entries)
	r.notifyChange()
	return cloneRanking(rk), nil
}

func (r *MemoryRepository) PromoteToAllTime(ctx context.Context, uid string, mediaType catalog.MediaType, input PromoteInput) (Ranking, error) {
	if !IsValidMediaType(mediaType) {
		return Ranking{}, ErrInvalidMediaType
	}
	if !IsValidYear(input.SourceYear) {
		return Ranking{}, ErrInvalidYear
	}
	yearID, err := BuildRankingID(mediaType, ScopeYear, &input.SourceYear)
	if err != nil {
		return Ranking{}, err
	}
	r.mu.RLock()
	var sourceEntry *Entry
	if userRankings := r.rankings[uid]; userRankings != nil {
		if yearRK, ok := userRankings[yearID]; ok {
			for i := range yearRK.Entries {
				if yearRK.Entries[i].MediaItemID == input.MediaItemID {
					copied := yearRK.Entries[i]
					sourceEntry = &copied
					break
				}
			}
		}
	}
	r.mu.RUnlock()
	if sourceEntry == nil {
		return Ranking{}, ErrEntryNotFound
	}

	note := ""
	if input.NoteSet {
		note, err = ValidateNote(input.Note)
		if err != nil {
			return Ranking{}, err
		}
	} else {
		note = sourceEntry.Note
	}

	allTimeID, err := BuildRankingID(mediaType, ScopeAllTime, nil)
	if err != nil {
		return Ranking{}, err
	}
	sourceYear := input.SourceYear
	return r.AddEntry(ctx, uid, allTimeID, AddEntryInput{
		MediaItemID: input.MediaItemID,
		Position:    input.Position,
		Note:        note,
		SourceYear:  &sourceYear,
	})
}

func (r *MemoryRepository) RemoveItemFromAllRankings(uid, itemID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	userRankings := r.rankings[uid]
	if len(userRankings) == 0 {
		return
	}
	changed := false
	now := time.Now().UTC().Truncate(time.Microsecond)
	for id, rk := range userRankings {
		parsed, err := ParseRankingID(id)
		if err != nil {
			continue
		}
		oldPos := make(map[string]int, len(rk.Entries))
		next := make([]Entry, 0, len(rk.Entries))
		found := false
		for _, e := range rk.Entries {
			oldPos[e.MediaItemID] = e.Position
			if e.MediaItemID == itemID {
				found = true
				continue
			}
			next = append(next, e)
		}
		if !found {
			continue
		}
		changed = true
		renumberEntries(next)
		rk.Entries = next
		rk.UpdatedAt = &now
		if len(rk.Entries) == 0 {
			delete(userRankings, id)
		} else {
			userRankings[id] = rk
		}
		r.syncChangedPositionsLocked(uid, parsed, oldPos, rk.Entries)
	}
	if changed {
		r.notifyChange()
	}
}

func (r *MemoryRepository) SyncItemMetadata(uid string, snap ItemSnapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()
	userRankings := r.rankings[uid]
	if len(userRankings) == 0 {
		return
	}
	changed := false
	now := time.Now().UTC().Truncate(time.Microsecond)
	for id, rk := range userRankings {
		if rk.MediaType != snap.Type {
			continue
		}
		for i := range rk.Entries {
			if rk.Entries[i].MediaItemID == snap.ID {
				rk.Entries[i].Title = snap.Title
				rk.Entries[i].Creator = cloneStrPtr(snap.Creator)
				rk.Entries[i].CoverURL = cloneStrPtr(snap.CoverURL)
				rk.Entries[i].Rating = cloneIntPtr(snap.Rating)
				rk.Entries[i].UpdatedAt = now
				rk.UpdatedAt = &now
				userRankings[id] = rk
				changed = true
				break
			}
		}
	}
	if changed {
		r.notifyChange()
	}
}

func (r *MemoryRepository) syncChangedPositionsLocked(uid string, parsed ParsedID, oldPos map[string]int, next []Entry) {
	if r.itemStore == nil {
		return
	}
	for _, e := range next {
		if old, existed := oldPos[e.MediaItemID]; existed && old == e.Position {
			continue
		}
		if snap, ok := r.itemStore.GetItem(uid, e.MediaItemID); ok {
			pos := e.Position
			r.itemStore.SetRankSummary(uid, e.MediaItemID, ApplySummaryPosition(snap.RankSummary, parsed, &pos))
		}
	}
}
