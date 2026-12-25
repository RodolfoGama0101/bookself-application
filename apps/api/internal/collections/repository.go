package collections

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
)

var (
	ErrCollectionNotFound       = errors.New("collection not found")
	ErrItemNotFound             = errors.New("item not found")
	ErrCollectionArchived       = errors.New("cannot add items to an archived collection")
	ErrMediaTypeNotAllowed      = errors.New("item media type is not allowed in this collection")
	ErrTooManyCollections       = errors.New("item cannot belong to more than 30 collections")
	ErrSharedCollectionNotFound = errors.New("shared collection not found")
	ErrInvalidCursor            = pagination.ErrInvalidCursor
)

type MemberStore interface {
	ListByCollection(uid, collectionID string) []CollectionMemberItem
	AddCollection(uid, itemID, collectionID string, allowedTypes []catalog.MediaType, maxCollections int) (added bool, collectionIDs []string, err error)
	RemoveCollection(uid, itemID, collectionID string) (removed bool, collectionIDs []string, err error)
	RemoveCollectionFromAll(uid, collectionID string)
}

type Repository interface {
	List(ctx context.Context, uid string, params ListParams) (ListResult, error)
	GetByID(ctx context.Context, uid, collectionID string) (Collection, error)
	Create(ctx context.Context, uid string, input CreateInput) (Collection, error)
	Update(ctx context.Context, uid, collectionID string, input UpdateInput) (Collection, error)
	Delete(ctx context.Context, uid, collectionID string) error
	ListItems(ctx context.Context, uid, collectionID string, params ListItemsParams) (ListItemsResult, error)
	AddItem(ctx context.Context, uid, collectionID, itemID string) (MembershipResult, error)
	RemoveItem(ctx context.Context, uid, collectionID, itemID string) (MembershipResult, error)
	PublishShare(ctx context.Context, uid, collectionID string) (ShareResult, error)
	RevokeShare(ctx context.Context, uid, collectionID string) (Collection, error)
	GetSharedShowcase(ctx context.Context, shareID string) (SharedCollectionShowcase, error)
}

type storedSharedShowcase struct {
	OwnerUID     string                   `json:"ownerUid"`
	CollectionID string                   `json:"collectionId"`
	Showcase     SharedCollectionShowcase `json:"showcase"`
}

type Snapshot struct {
	Seq    uint64                           `json:"seq"`
	Items  map[string]map[string]Collection `json:"items"`
	Shared map[string]storedSharedShowcase  `json:"shared,omitempty"`
}

type MemoryRepository struct {
	mu          sync.RWMutex
	seq         atomic.Uint64
	items       map[string]map[string]Collection
	shared      map[string]storedSharedShowcase
	idemp       *idempotency.MemoryStore
	memberStore MemberStore
	onChange    func()
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		items:  make(map[string]map[string]Collection),
		shared: make(map[string]storedSharedShowcase),
		idemp:  idempotency.NewMemoryStore(),
	}
}

func (r *MemoryRepository) SetMemberStore(store MemberStore) {
	r.mu.Lock()
	r.memberStore = store
	r.mu.Unlock()
}

func (r *MemoryRepository) SetOnChange(fn func()) {
	r.mu.Lock()
	r.onChange = fn
	r.mu.Unlock()
}

func (r *MemoryRepository) notifyChange() {
	r.mu.RLock()
	fn := r.onChange
	r.mu.RUnlock()
	if fn != nil {
		fn()
	}
}

func normalizeCollection(col Collection) Collection {
	if col.Status == "" {
		col.Status = StatusActive
	}
	if col.AllowedTypes == nil {
		col.AllowedTypes = []catalog.MediaType{}
	} else {
		col.AllowedTypes = slices.Clone(col.AllowedTypes)
	}
	if col.ItemCount < 0 {
		col.ItemCount = 0
	}
	col.PreviewItems = normalizePreviewItems(col.PreviewItems)
	col.ShareID = cloneStringPtr(col.ShareID)
	col.SharedAt = cloneTimePtr(col.SharedAt)
	return col
}

func (r *MemoryRepository) Export() Snapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	copied := make(map[string]map[string]Collection, len(r.items))
	for uid, userCols := range r.items {
		copied[uid] = make(map[string]Collection, len(userCols))
		for id, col := range userCols {
			copied[uid][id] = normalizeCollection(col)
		}
	}

	copiedShared := make(map[string]storedSharedShowcase, len(r.shared))
	for shareID, entry := range r.shared {
		copiedShared[shareID] = storedSharedShowcase{
			OwnerUID:     entry.OwnerUID,
			CollectionID: entry.CollectionID,
			Showcase:     cloneShowcase(entry.Showcase),
		}
	}

	return Snapshot{
		Seq:    r.seq.Load(),
		Items:  copied,
		Shared: copiedShared,
	}
}

func (r *MemoryRepository) Import(s Snapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.seq.Store(s.Seq)
	r.items = make(map[string]map[string]Collection, len(s.Items))
	for uid, userCols := range s.Items {
		r.items[uid] = make(map[string]Collection, len(userCols))
		for id, col := range userCols {
			r.items[uid][id] = normalizeCollection(col)
		}
	}
	r.shared = make(map[string]storedSharedShowcase, len(s.Shared))
	for shareID, entry := range s.Shared {
		r.shared[shareID] = storedSharedShowcase{
			OwnerUID:     entry.OwnerUID,
			CollectionID: entry.CollectionID,
			Showcase:     cloneShowcase(entry.Showcase),
		}
	}
}

func (r *MemoryRepository) PurgeUser(uid string) int {
	r.mu.Lock()
	deleted := len(r.items[uid])
	for _, col := range r.items[uid] {
		if col.ShareID != nil && *col.ShareID != "" {
			delete(r.shared, *col.ShareID)
		}
	}
	for shareID, entry := range r.shared {
		if entry.OwnerUID == uid {
			delete(r.shared, shareID)
		}
	}
	delete(r.items, uid)
	if r.idemp != nil {
		r.idemp.PurgeUser(uid)
	}
	r.mu.Unlock()
	r.notifyChange()
	return deleted
}

func collectionsFilterHash(params ListParams) string {
	status := strings.TrimSpace(params.Status)
	if status == "" {
		status = "all"
	}
	return pagination.FilterHash("collections", status)
}

func collectionItemsFilterHash(collectionID string, params ListItemsParams) string {
	mediaType := ""
	if params.Type != nil {
		mediaType = string(*params.Type)
	}
	status := ""
	if params.Status != nil {
		status = string(*params.Status)
	}
	return pagination.FilterHash("collection_items", collectionID, mediaType, status)
}

func (r *MemoryRepository) List(_ context.Context, uid string, params ListParams) (ListResult, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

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

	userCols := r.items[uid]
	filtered := make([]Collection, 0, len(userCols))
	for _, raw := range userCols {
		col := normalizeCollection(raw)
		if statusFilter != "all" && string(col.Status) != statusFilter {
			continue
		}
		filtered = append(filtered, col)
	}

	sort.Slice(filtered, func(i, j int) bool {
		ci := filtered[i].CreatedAt.UTC().Truncate(time.Microsecond)
		cj := filtered[j].CreatedAt.UTC().Truncate(time.Microsecond)
		if ci.Equal(cj) {
			return filtered[i].ID > filtered[j].ID
		}
		return ci.After(cj)
	})

	startIndex := len(filtered)
	if !hasCursor {
		startIndex = 0
	} else {
		for idx, col := range filtered {
			if pagination.IsAfterCursor(col.CreatedAt, col.ID, cur) {
				startIndex = idx
				break
			}
		}
	}

	if startIndex >= len(filtered) {
		return ListResult{Items: []Collection{}, NextCursor: nil}, nil
	}

	endIndex := startIndex + limit
	var nextCursor *string
	if endIndex < len(filtered) {
		last := filtered[endIndex-1]
		cursorVal := pagination.EncodeCursor(last.CreatedAt, last.ID, filterHash)
		nextCursor = &cursorVal
	} else {
		endIndex = len(filtered)
	}

	return ListResult{
		Items:      filtered[startIndex:endIndex],
		NextCursor: nextCursor,
	}, nil
}

func (r *MemoryRepository) GetByID(_ context.Context, uid, collectionID string) (Collection, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	col, ok := r.items[uid][collectionID]
	if !ok {
		return Collection{}, ErrCollectionNotFound
	}
	return normalizeCollection(col), nil
}

func (r *MemoryRepository) Create(ctx context.Context, uid string, input CreateInput) (Collection, error) {
	op := "collections.create"
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return Collection{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return Collection{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Collection](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Collection{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Collection](rec)
		}
	}

	if r.items[uid] == nil {
		r.items[uid] = make(map[string]Collection)
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	id := fmt.Sprintf("col-%d", r.seq.Add(1))
	allowed := slices.Clone(input.AllowedTypes)
	if allowed == nil {
		allowed = []catalog.MediaType{}
	}
	col := Collection{
		ID:           id,
		Name:         input.Name,
		Description:  input.Description,
		Status:       StatusActive,
		AllowedTypes: allowed,
		ItemCount:    0,
		PreviewItems: []CollectionPreviewItem{},
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	r.items[uid][id] = col
	cloned := normalizeCollection(col)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, id, cloned, now); err != nil {
			r.mu.Unlock()
			return Collection{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) Update(ctx context.Context, uid, collectionID string, input UpdateInput) (Collection, error) {
	op := "collections.update:" + collectionID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return Collection{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return Collection{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Collection](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Collection{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Collection](rec)
		}
	}

	userCols := r.items[uid]
	col, ok := userCols[collectionID]
	if !ok {
		r.mu.Unlock()
		return Collection{}, ErrCollectionNotFound
	}
	col = normalizeCollection(col)

	if input.Name.Set && input.Name.Value != nil {
		col.Name = *input.Name.Value
	}
	if input.Description.Set && input.Description.Value != nil {
		col.Description = *input.Description.Value
	}
	if input.Status.Set && input.Status.Value != nil {
		col.Status = *input.Status.Value
	}
	if input.AllowedTypes.Set && input.AllowedTypes.Value != nil {
		col.AllowedTypes = slices.Clone(*input.AllowedTypes.Value)
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	col.UpdatedAt = now
	userCols[collectionID] = col
	cloned := normalizeCollection(col)

	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, collectionID, cloned, now); err != nil {
			r.mu.Unlock()
			return Collection{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) Delete(ctx context.Context, uid, collectionID string) error {
	op := "collections.delete:" + collectionID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(collectionID)
		if err != nil {
			return err
		}
		_, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return err
		}
		if hit {
			return nil
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		_, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return err
		}
		if hit {
			r.mu.Unlock()
			return nil
		}
	}
	userCols := r.items[uid]
	rawCol, ok := userCols[collectionID]
	if !ok {
		r.mu.Unlock()
		return ErrCollectionNotFound
	}
	col := normalizeCollection(rawCol)
	if col.ShareID != nil && *col.ShareID != "" {
		delete(r.shared, *col.ShareID)
	}
	delete(userCols, collectionID)
	store := r.memberStore
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, collectionID, nil, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return err
		}
	}
	r.mu.Unlock()

	if store != nil {
		store.RemoveCollectionFromAll(uid, collectionID)
	}

	r.notifyChange()
	return nil
}

func sortMemberItemsDesc(items []CollectionMemberItem) []CollectionMemberItem {
	sorted := slices.Clone(items)
	sort.Slice(sorted, func(i, j int) bool {
		ui := sorted[i].UpdatedAt.UTC().Truncate(time.Microsecond)
		uj := sorted[j].UpdatedAt.UTC().Truncate(time.Microsecond)
		if ui.Equal(uj) {
			return sorted[i].ID > sorted[j].ID
		}
		return ui.After(uj)
	})
	return sorted
}

func (r *MemoryRepository) ListItems(_ context.Context, uid, collectionID string, params ListItemsParams) (ListItemsResult, error) {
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

	r.mu.RLock()
	rawCol, ok := r.items[uid][collectionID]
	if !ok {
		r.mu.RUnlock()
		return ListItemsResult{}, ErrCollectionNotFound
	}
	col := normalizeCollection(rawCol)
	store := r.memberStore
	r.mu.RUnlock()

	var allMembers []CollectionMemberItem
	if store != nil {
		allMembers = store.ListByCollection(uid, collectionID)
	}

	filtered := make([]CollectionMemberItem, 0, len(allMembers))
	for _, item := range allMembers {
		if params.Type != nil && item.Type != *params.Type {
			continue
		}
		if params.Status != nil && item.Status != *params.Status {
			continue
		}
		filtered = append(filtered, item)
	}

	filtered = sortMemberItemsDesc(filtered)

	startIndex := len(filtered)
	if !hasCursor {
		startIndex = 0
	} else {
		for idx, item := range filtered {
			if pagination.IsAfterCursor(item.UpdatedAt, item.ID, cur) {
				startIndex = idx
				break
			}
		}
	}

	if startIndex >= len(filtered) {
		return ListItemsResult{
			Collection: col,
			Items:      []CollectionMemberItem{},
			NextCursor: nil,
		}, nil
	}

	endIndex := startIndex + limit
	var nextCursor *string
	if endIndex < len(filtered) {
		last := filtered[endIndex-1]
		cursorVal := pagination.EncodeCursor(last.UpdatedAt, last.ID, filterHash)
		nextCursor = &cursorVal
	} else {
		endIndex = len(filtered)
	}

	return ListItemsResult{
		Collection: col,
		Items:      filtered[startIndex:endIndex],
		NextCursor: nextCursor,
	}, nil
}

func (r *MemoryRepository) AddItem(ctx context.Context, uid, collectionID, itemID string) (MembershipResult, error) {
	op := "collections.add_item:" + collectionID + ":" + itemID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(struct {
			CollectionID string `json:"collectionId"`
			ItemID       string `json:"itemId"`
		}{collectionID, itemID})
		if err != nil {
			return MembershipResult{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return MembershipResult{}, err
		}
		if hit {
			return idempotency.DecodeResponse[MembershipResult](rec)
		}
	}

	r.mu.RLock()
	rawCol, ok := r.items[uid][collectionID]
	store := r.memberStore
	r.mu.RUnlock()
	if !ok {
		return MembershipResult{}, ErrCollectionNotFound
	}
	col := normalizeCollection(rawCol)
	if col.Status == StatusArchived {
		return MembershipResult{}, ErrCollectionArchived
	}
	if store == nil {
		return MembershipResult{}, ErrItemNotFound
	}

	added, colIDs, err := store.AddCollection(uid, itemID, collectionID, col.AllowedTypes, MaxItemCollections)
	if err != nil {
		return MembershipResult{}, err
	}

	var nextPreviews []CollectionPreviewItem
	if added {
		members := sortMemberItemsDesc(store.ListByCollection(uid, collectionID))
		nextPreviews = previewItemsFromMembers(members)
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, idempErr := r.idemp.Get(uid, op, key, reqHash)
		if idempErr != nil {
			r.mu.Unlock()
			return MembershipResult{}, idempErr
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[MembershipResult](rec)
		}
	}
	current, ok := r.items[uid][collectionID]
	if !ok {
		r.mu.Unlock()
		return MembershipResult{}, ErrCollectionNotFound
	}
	current = normalizeCollection(current)
	now := time.Now().UTC().Truncate(time.Microsecond)
	if added {
		current.ItemCount++
		current.PreviewItems = nextPreviews
		current.UpdatedAt = now
		r.items[uid][collectionID] = current
	}
	res := MembershipResult{
		Collection:    normalizeCollection(current),
		ItemID:        itemID,
		CollectionIDs: slices.Clone(colIDs),
	}
	if hasKey && r.idemp != nil {
		if saveErr := r.idemp.Save(uid, op, key, reqHash, itemID, res, now); saveErr != nil {
			r.mu.Unlock()
			return MembershipResult{}, saveErr
		}
	}
	r.mu.Unlock()

	if added {
		r.notifyChange()
	}
	return res, nil
}

func (r *MemoryRepository) RemoveItem(ctx context.Context, uid, collectionID, itemID string) (MembershipResult, error) {
	op := "collections.remove_item:" + collectionID + ":" + itemID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(struct {
			CollectionID string `json:"collectionId"`
			ItemID       string `json:"itemId"`
		}{collectionID, itemID})
		if err != nil {
			return MembershipResult{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return MembershipResult{}, err
		}
		if hit {
			return idempotency.DecodeResponse[MembershipResult](rec)
		}
	}

	r.mu.RLock()
	_, ok := r.items[uid][collectionID]
	store := r.memberStore
	r.mu.RUnlock()
	if !ok {
		return MembershipResult{}, ErrCollectionNotFound
	}
	if store == nil {
		return MembershipResult{}, ErrItemNotFound
	}

	removed, colIDs, err := store.RemoveCollection(uid, itemID, collectionID)
	if err != nil {
		return MembershipResult{}, err
	}

	var nextPreviews []CollectionPreviewItem
	if removed {
		members := sortMemberItemsDesc(store.ListByCollection(uid, collectionID))
		nextPreviews = previewItemsFromMembers(members)
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, idempErr := r.idemp.Get(uid, op, key, reqHash)
		if idempErr != nil {
			r.mu.Unlock()
			return MembershipResult{}, idempErr
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[MembershipResult](rec)
		}
	}
	current, ok := r.items[uid][collectionID]
	if !ok {
		r.mu.Unlock()
		return MembershipResult{}, ErrCollectionNotFound
	}
	current = normalizeCollection(current)
	now := time.Now().UTC().Truncate(time.Microsecond)
	if removed {
		if current.ItemCount > 0 {
			current.ItemCount--
		}
		current.PreviewItems = nextPreviews
		current.UpdatedAt = now
		r.items[uid][collectionID] = current
	}
	res := MembershipResult{
		Collection:    normalizeCollection(current),
		ItemID:        itemID,
		CollectionIDs: slices.Clone(colIDs),
	}
	if hasKey && r.idemp != nil {
		if saveErr := r.idemp.Save(uid, op, key, reqHash, itemID, res, now); saveErr != nil {
			r.mu.Unlock()
			return MembershipResult{}, saveErr
		}
	}
	r.mu.Unlock()

	if removed {
		r.notifyChange()
	}
	return res, nil
}

func (r *MemoryRepository) DecrementCounts(uid string, collectionIDs []string) {
	if len(collectionIDs) == 0 {
		return
	}
	seen := make(map[string]struct{}, len(collectionIDs))
	uniqueIDs := make([]string, 0, len(collectionIDs))
	for _, id := range collectionIDs {
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		uniqueIDs = append(uniqueIDs, id)
	}
	if len(uniqueIDs) == 0 {
		return
	}

	r.mu.RLock()
	store := r.memberStore
	r.mu.RUnlock()

	var previewsByColID map[string][]CollectionPreviewItem
	if store != nil {
		previewsByColID = make(map[string][]CollectionPreviewItem, len(uniqueIDs))
		for _, id := range uniqueIDs {
			members := sortMemberItemsDesc(store.ListByCollection(uid, id))
			previewsByColID[id] = previewItemsFromMembers(members)
		}
	}

	changed := false
	r.mu.Lock()
	userCols := r.items[uid]
	if len(userCols) > 0 {
		now := time.Now().UTC().Truncate(time.Microsecond)
		for _, id := range uniqueIDs {
			col, ok := userCols[id]
			if !ok {
				continue
			}
			col = normalizeCollection(col)
			if col.ItemCount > 0 {
				col.ItemCount--
			}
			if previewsByColID != nil {
				col.PreviewItems = previewsByColID[id]
			}
			col.UpdatedAt = now
			userCols[id] = col
			changed = true
		}
	}
	r.mu.Unlock()

	if changed {
		r.notifyChange()
	}
}

func (r *MemoryRepository) PublishShare(ctx context.Context, uid, collectionID string) (ShareResult, error) {
	op := "collections.publish_share:" + collectionID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(collectionID)
		if err != nil {
			return ShareResult{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return ShareResult{}, err
		}
		if hit {
			return idempotency.DecodeResponse[ShareResult](rec)
		}
	}

	r.mu.RLock()
	_, ok := r.items[uid][collectionID]
	store := r.memberStore
	r.mu.RUnlock()
	if !ok {
		return ShareResult{}, ErrCollectionNotFound
	}

	var members []CollectionMemberItem
	if store != nil {
		members = sortMemberItemsDesc(store.ListByCollection(uid, collectionID))
	}

	candidateToken, err := generateShareToken()
	if err != nil {
		return ShareResult{}, fmt.Errorf("generate share token: %w", err)
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, idempErr := r.idemp.Get(uid, op, key, reqHash)
		if idempErr != nil {
			r.mu.Unlock()
			return ShareResult{}, idempErr
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[ShareResult](rec)
		}
	}

	current, ok := r.items[uid][collectionID]
	if !ok {
		r.mu.Unlock()
		return ShareResult{}, ErrCollectionNotFound
	}
	current = normalizeCollection(current)
	now := time.Now().UTC().Truncate(time.Microsecond)

	shareID := candidateToken
	sharedAt := now
	if current.ShareID != nil && *current.ShareID != "" {
		shareID = *current.ShareID
		if current.SharedAt != nil && !current.SharedAt.IsZero() {
			sharedAt = current.SharedAt.UTC().Truncate(time.Microsecond)
		}
	}

	showcase := buildShowcaseFromMembers(shareID, current, members, sharedAt, now)
	if r.shared == nil {
		r.shared = make(map[string]storedSharedShowcase)
	}
	r.shared[shareID] = storedSharedShowcase{
		OwnerUID:     uid,
		CollectionID: collectionID,
		Showcase:     cloneShowcase(showcase),
	}

	shareIDCopy := shareID
	sharedAtCopy := sharedAt
	current.ShareID = &shareIDCopy
	current.SharedAt = &sharedAtCopy
	current.PreviewItems = normalizePreviewItems(showcase.PreviewItems)
	current.UpdatedAt = now
	r.items[uid][collectionID] = current

	res := ShareResult{
		Collection: normalizeCollection(current),
		Showcase:   cloneShowcase(showcase),
	}
	if hasKey && r.idemp != nil {
		if saveErr := r.idemp.Save(uid, op, key, reqHash, shareID, res, now); saveErr != nil {
			r.mu.Unlock()
			return ShareResult{}, saveErr
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return res, nil
}

func (r *MemoryRepository) RevokeShare(ctx context.Context, uid, collectionID string) (Collection, error) {
	op := "collections.revoke_share:" + collectionID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(collectionID)
		if err != nil {
			return Collection{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return Collection{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Collection](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, idempErr := r.idemp.Get(uid, op, key, reqHash)
		if idempErr != nil {
			r.mu.Unlock()
			return Collection{}, idempErr
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Collection](rec)
		}
	}

	current, ok := r.items[uid][collectionID]
	if !ok {
		r.mu.Unlock()
		return Collection{}, ErrCollectionNotFound
	}
	current = normalizeCollection(current)
	now := time.Now().UTC().Truncate(time.Microsecond)
	changed := false
	if current.ShareID != nil && *current.ShareID != "" {
		delete(r.shared, *current.ShareID)
		current.ShareID = nil
		changed = true
	}
	if current.SharedAt != nil {
		current.SharedAt = nil
		changed = true
	}
	if changed {
		current.UpdatedAt = now
		r.items[uid][collectionID] = current
	}
	cloned := normalizeCollection(current)

	if hasKey && r.idemp != nil {
		if saveErr := r.idemp.Save(uid, op, key, reqHash, collectionID, cloned, now); saveErr != nil {
			r.mu.Unlock()
			return Collection{}, saveErr
		}
	}
	r.mu.Unlock()

	if changed {
		r.notifyChange()
	}
	return cloned, nil
}

func (r *MemoryRepository) GetSharedShowcase(_ context.Context, shareID string) (SharedCollectionShowcase, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	entry, ok := r.shared[strings.TrimSpace(shareID)]
	if !ok {
		return SharedCollectionShowcase{}, ErrSharedCollectionNotFound
	}
	return cloneShowcase(entry.Showcase), nil
}
