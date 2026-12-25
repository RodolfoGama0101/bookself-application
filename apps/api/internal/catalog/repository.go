package catalog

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

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
)

var (
	ErrInvalidSeriesProgress    = errors.New("series progress requires a series, a nonnegative season and a positive episode")
	ErrMediaNotFound            = errors.New("media item not found")
	ErrInvalidEpisodeProgress   = errors.New("currentEpisode cannot exceed totalEpisodes")
	ErrInvalidCursor            = pagination.ErrInvalidCursor
	ErrCollectionTypeNotAllowed = errors.New("item media type is not allowed in this collection")
	ErrTooManyMediaCollections  = errors.New("item cannot belong to more than 30 collections")
)

type ListParams struct {
	Type         *MediaType
	Status       *MediaStatus
	Query        string
	CollectionID string
	Limit        int
	Cursor       string
}

type ListResult struct {
	Items      []MediaItem
	NextCursor *string
}

type CreateMediaInput struct {
	ExternalSource *ExternalMediaSource
	Title          string
	OriginalTitle  *string
	Type           MediaType
	CoverURL       *string
	Status         MediaStatus
	Creator        *string
	ReleaseYear    *int
	RuntimeMinutes *int
	TotalEpisodes  *int
	CurrentEpisode *int
	Tags           []string
	Notes          string
}

type UpdateMediaInput struct {
	SeriesProgress httpapi.Optional[SeriesProgress]
	Title          *string
	OriginalTitle  httpapi.Optional[string]
	CoverURL       httpapi.Optional[string]
	Status         *MediaStatus
	Rating         httpapi.Optional[int]
	Creator        httpapi.Optional[string]
	ReleaseYear    httpapi.Optional[int]
	RuntimeMinutes httpapi.Optional[int]
	TotalEpisodes  httpapi.Optional[int]
	CurrentEpisode httpapi.Optional[int]
	Tags           *[]string
	Notes          *string
}

type Repository interface {
	List(ctx context.Context, uid string, params ListParams) (ListResult, error)
	GetByID(ctx context.Context, uid, itemID string) (MediaItem, error)
	Create(ctx context.Context, uid string, input CreateMediaInput) (MediaItem, error)
	Update(ctx context.Context, uid, itemID string, input UpdateMediaInput) (MediaItem, error)
	Delete(ctx context.Context, uid, itemID string) error
	Summary(ctx context.Context, uid string) (Summary, error)
}

type Snapshot struct {
	Seq   uint64                          `json:"seq"`
	Items map[string]map[string]MediaItem `json:"items"`
}

type MemoryRepository struct {
	mu              sync.RWMutex
	seq             atomic.Uint64
	items           map[string]map[string]MediaItem
	idemp           *idempotency.MemoryStore
	onChange        func()
	onItemDeleted   func(uid string, collectionIDs []string)
	onRankingSync   func(uid string, item MediaItem)
	onRankingDelete func(uid, itemID string)
}

func (r *MemoryRepository) SetRankingHooks(
	onSync func(uid string, item MediaItem),
	onDelete func(uid, itemID string),
) {
	r.mu.Lock()
	r.onRankingSync = onSync
	r.onRankingDelete = onDelete
	r.mu.Unlock()
}

func (r *MemoryRepository) GetForRanking(uid, itemID string) (MediaItem, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	userItems := r.items[uid]
	if userItems == nil {
		return MediaItem{}, false
	}
	m, ok := userItems[itemID]
	if !ok {
		return MediaItem{}, false
	}
	return cloneMediaItem(m), true
}

func (r *MemoryRepository) SetRankSummary(uid, itemID string, summary *ItemRankSummary) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	userItems := r.items[uid]
	if userItems == nil {
		return false
	}
	m, ok := userItems[itemID]
	if !ok {
		return false
	}
	m.RankSummary = CloneItemRankSummary(summary)
	userItems[itemID] = m
	return true
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		items: make(map[string]map[string]MediaItem),
		idemp: idempotency.NewMemoryStore(),
	}
}

func (r *MemoryRepository) SetOnChange(fn func()) {
	r.mu.Lock()
	r.onChange = fn
	r.mu.Unlock()
}

func (r *MemoryRepository) SetOnItemDeleted(fn func(uid string, collectionIDs []string)) {
	r.mu.Lock()
	r.onItemDeleted = fn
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

func (r *MemoryRepository) Export() Snapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	copied := make(map[string]map[string]MediaItem, len(r.items))
	for uid, userItems := range r.items {
		copied[uid] = make(map[string]MediaItem, len(userItems))
		for id, item := range userItems {
			copied[uid][id] = cloneMediaItem(item)
		}
	}

	return Snapshot{
		Seq:   r.seq.Load(),
		Items: copied,
	}
}

func (r *MemoryRepository) Import(s Snapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.seq.Store(s.Seq)
	r.items = make(map[string]map[string]MediaItem, len(s.Items))
	for uid, userItems := range s.Items {
		r.items[uid] = make(map[string]MediaItem, len(userItems))
		for id, item := range userItems {
			r.items[uid][id] = cloneMediaItem(item)
		}
	}
}

func (r *MemoryRepository) PurgeUser(uid string) int {
	r.mu.Lock()
	deleted := len(r.items[uid])
	delete(r.items, uid)
	if r.idemp != nil {
		r.idemp.PurgeUser(uid)
	}
	r.mu.Unlock()
	r.notifyChange()
	return deleted
}

func (r *MemoryRepository) GetByID(_ context.Context, uid, itemID string) (MediaItem, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	item, ok := r.items[uid][itemID]
	if !ok || !IsValidCatalogMediaType(item.Type) {
		return MediaItem{}, ErrMediaNotFound
	}
	return cloneMediaItem(item), nil
}

func mediaFilterHash(params ListParams) string {
	mediaType := ""
	if params.Type != nil {
		mediaType = string(*params.Type)
	}
	status := ""
	if params.Status != nil {
		status = string(*params.Status)
	}
	return pagination.FilterHash(
		"media",
		mediaType,
		status,
		strings.TrimSpace(params.CollectionID),
		pagination.NormalizeText(params.Query),
	)
}

func creatorOrEmpty(v *string) string {
	if v == nil {
		return ""
	}
	return *v
}

func (r *MemoryRepository) List(_ context.Context, uid string, params ListParams) (ListResult, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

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

	userItems := r.items[uid]
	filtered := make([]MediaItem, 0, len(userItems))
	for _, item := range userItems {
		if params.Type != nil && item.Type != *params.Type {
			continue
		}
		if params.Status != nil && item.Status != *params.Status {
			continue
		}
		if colFilter != "" && !slices.Contains(item.CollectionIDs, colFilter) {
			continue
		}
		if len(qTokens) > 0 && !pagination.MatchesQuery(
			qTokens,
			item.Title,
			creatorOrEmpty(item.Details.OriginalTitle),
			creatorOrEmpty(item.Details.Creator),
		) {
			continue
		}
		filtered = append(filtered, cloneMediaItem(item))
	}

	sort.Slice(filtered, func(i, j int) bool {
		ui := filtered[i].UpdatedAt.UTC().Truncate(time.Microsecond)
		uj := filtered[j].UpdatedAt.UTC().Truncate(time.Microsecond)
		if ui.Equal(uj) {
			return filtered[i].ID > filtered[j].ID
		}
		return ui.After(uj)
	})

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
		return ListResult{Items: []MediaItem{}, NextCursor: nil}, nil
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

	return ListResult{
		Items:      filtered[startIndex:endIndex],
		NextCursor: nextCursor,
	}, nil
}

func (r *MemoryRepository) Create(ctx context.Context, uid string, input CreateMediaInput) (MediaItem, error) {
	if input.CurrentEpisode != nil && input.TotalEpisodes != nil && *input.CurrentEpisode > *input.TotalEpisodes {
		return MediaItem{}, ErrInvalidEpisodeProgress
	}

	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return MediaItem{}, err
		}
		rec, hit, err := r.idemp.Get(uid, "media.create", key, reqHash)
		if err != nil {
			return MediaItem{}, err
		}
		if hit {
			return idempotency.DecodeResponse[MediaItem](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, "media.create", key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return MediaItem{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[MediaItem](rec)
		}
	}
	if r.items[uid] == nil {
		r.items[uid] = make(map[string]MediaItem)
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	id := fmt.Sprintf("media-%d", r.seq.Add(1))
	if input.ExternalSource != nil {
		id = externalMediaID(input.Type, *input.ExternalSource)
		if existing, found := r.items[uid][id]; found {
			cloned := cloneMediaItem(existing)
			if hasKey && r.idemp != nil {
				if err := r.idemp.Save(uid, "media.create", key, reqHash, id, cloned, now); err != nil {
					r.mu.Unlock()
					return MediaItem{}, err
				}
			}
			r.mu.Unlock()
			return cloned, nil
		}
	}

	tags := slices.Clone(input.Tags)
	if tags == nil {
		tags = []string{}
	}

	item := MediaItem{
		ID:             id,
		ExternalSource: input.ExternalSource,
		Type:           input.Type,
		Title:          input.Title,
		CoverURL:       normalizeOptionalString(input.CoverURL),
		Status:         input.Status,
		Rating:         nil,
		Tags:           tags,
		CollectionIDs:  []string{},
		Notes:          input.Notes,
		Details: MediaDetails{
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

	r.items[uid][id] = item
	cloned := cloneMediaItem(item)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, "media.create", key, reqHash, id, cloned, now); err != nil {
			r.mu.Unlock()
			return MediaItem{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) Update(ctx context.Context, uid, itemID string, input UpdateMediaInput) (MediaItem, error) {
	op := "media.update:" + itemID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return MediaItem{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return MediaItem{}, err
		}
		if hit {
			return idempotency.DecodeResponse[MediaItem](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return MediaItem{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[MediaItem](rec)
		}
	}
	userItems := r.items[uid]
	item, ok := userItems[itemID]
	if !ok {
		r.mu.Unlock()
		return MediaItem{}, ErrMediaNotFound
	}

	if input.Title != nil {
		item.Title = *input.Title
	}
	if input.OriginalTitle.Set {
		item.Details.OriginalTitle = normalizeOptionalString(input.OriginalTitle.Value)
	}
	if input.CoverURL.Set {
		item.CoverURL = normalizeOptionalString(input.CoverURL.Value)
	}
	if input.Status != nil {
		item.Status = *input.Status
	}
	if input.Rating.Set {
		item.Rating = cloneIntPtr(input.Rating.Value)
	}
	if input.Creator.Set {
		item.Details.Creator = normalizeOptionalString(input.Creator.Value)
	}
	if input.ReleaseYear.Set {
		item.Details.ReleaseYear = cloneIntPtr(input.ReleaseYear.Value)
	}
	if input.RuntimeMinutes.Set {
		item.Details.RuntimeMinutes = cloneIntPtr(input.RuntimeMinutes.Value)
	}
	if input.TotalEpisodes.Set {
		item.Details.TotalEpisodes = cloneIntPtr(input.TotalEpisodes.Value)
	}
	if input.CurrentEpisode.Set {
		item.Details.CurrentEpisode = cloneIntPtr(input.CurrentEpisode.Value)
		item.Details.SeriesProgress = nil
	}
	if input.SeriesProgress.Set {
		if err := validateSeriesProgress(item.Type, input.SeriesProgress.Value); err != nil {
			r.mu.Unlock()
			return MediaItem{}, err
		}
		item.Details.SeriesProgress = cloneSeriesProgress(input.SeriesProgress.Value)
	}
	if item.Details.CurrentEpisode != nil && item.Details.TotalEpisodes != nil &&
		*item.Details.CurrentEpisode > *item.Details.TotalEpisodes {
		r.mu.Unlock()
		return MediaItem{}, ErrInvalidEpisodeProgress
	}
	if input.Tags != nil {
		item.Tags = slices.Clone(*input.Tags)
	}
	if input.Notes != nil {
		item.Notes = *input.Notes
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	item.UpdatedAt = now
	userItems[itemID] = item
	cloned := cloneMediaItem(item)
	onSync := r.onRankingSync
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, itemID, cloned, now); err != nil {
			r.mu.Unlock()
			return MediaItem{}, err
		}
	}
	r.mu.Unlock()

	if onSync != nil && cloned.RankSummary != nil {
		onSync(uid, cloned)
	}
	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) Delete(ctx context.Context, uid, itemID string) error {
	op := "media.delete:" + itemID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(itemID)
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
	userItems := r.items[uid]
	item, ok := userItems[itemID]
	if !ok {
		r.mu.Unlock()
		return ErrMediaNotFound
	}
	deletedCols := slices.Clone(item.CollectionIDs)
	onDeleted := r.onItemDeleted
	onRankDeleted := r.onRankingDelete
	hadRank := item.RankSummary != nil
	delete(userItems, itemID)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, itemID, nil, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return err
		}
	}
	r.mu.Unlock()

	if onDeleted != nil && len(deletedCols) > 0 {
		onDeleted(uid, deletedCols)
	}
	if onRankDeleted != nil && hadRank {
		onRankDeleted(uid, itemID)
	}
	r.notifyChange()
	return nil
}

func (r *MemoryRepository) ListByCollection(uid, collectionID string) []MediaItem {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var out []MediaItem
	for _, item := range r.items[uid] {
		if slices.Contains(item.CollectionIDs, collectionID) {
			out = append(out, cloneMediaItem(item))
		}
	}
	return out
}

func (r *MemoryRepository) AddCollection(uid, itemID, collectionID string, allowedTypes []MediaType, maxCollections int) (bool, bool, []string, error) {
	r.mu.Lock()
	userItems := r.items[uid]
	item, ok := userItems[itemID]
	if !ok || !IsValidCatalogMediaType(item.Type) {
		r.mu.Unlock()
		return false, false, nil, nil
	}
	if len(allowedTypes) > 0 && !slices.Contains(allowedTypes, item.Type) {
		r.mu.Unlock()
		return true, false, nil, ErrCollectionTypeNotAllowed
	}
	if slices.Contains(item.CollectionIDs, collectionID) {
		cols := slices.Clone(item.CollectionIDs)
		r.mu.Unlock()
		return true, false, cols, nil
	}
	if maxCollections > 0 && len(item.CollectionIDs) >= maxCollections {
		r.mu.Unlock()
		return true, false, nil, ErrTooManyMediaCollections
	}
	item.CollectionIDs = append(slices.Clone(item.CollectionIDs), collectionID)
	userItems[itemID] = item
	cols := slices.Clone(item.CollectionIDs)
	r.mu.Unlock()

	r.notifyChange()
	return true, true, cols, nil
}

func (r *MemoryRepository) RemoveCollection(uid, itemID, collectionID string) (bool, bool, []string) {
	r.mu.Lock()
	userItems := r.items[uid]
	item, ok := userItems[itemID]
	if !ok || !IsValidCatalogMediaType(item.Type) {
		r.mu.Unlock()
		return false, false, nil
	}
	if !slices.Contains(item.CollectionIDs, collectionID) {
		cols := slices.Clone(item.CollectionIDs)
		r.mu.Unlock()
		return true, false, cols
	}
	next := make([]string, 0, len(item.CollectionIDs))
	for _, id := range item.CollectionIDs {
		if id != collectionID {
			next = append(next, id)
		}
	}
	item.CollectionIDs = next
	userItems[itemID] = item
	cols := slices.Clone(next)
	r.mu.Unlock()

	r.notifyChange()
	return true, true, cols
}

func (r *MemoryRepository) RemoveCollectionFromAll(uid, collectionID string) {
	r.mu.Lock()
	changed := false
	for id, item := range r.items[uid] {
		if !slices.Contains(item.CollectionIDs, collectionID) {
			continue
		}
		next := make([]string, 0, len(item.CollectionIDs))
		for _, cid := range item.CollectionIDs {
			if cid != collectionID {
				next = append(next, cid)
			}
		}
		item.CollectionIDs = next
		r.items[uid][id] = item
		changed = true
	}
	r.mu.Unlock()

	if changed {
		r.notifyChange()
	}
}

func (r *MemoryRepository) Summary(_ context.Context, uid string) (Summary, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var summary Summary
	for _, item := range r.items[uid] {
		summary = applySummaryDelta(summary, deltaForCreate(item.Type, item.Status))
	}
	return summary, nil
}

func cloneStringPtr(v *string) *string {
	if v == nil {
		return nil
	}
	copied := *v
	return &copied
}

func cloneIntPtr(v *int) *int {
	if v == nil {
		return nil
	}
	copied := *v
	return &copied
}

func normalizeOptionalString(v *string) *string {
	if v == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*v)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func cloneMediaItem(item MediaItem) MediaItem {
	if item.ExternalSource != nil {
		source := *item.ExternalSource
		item.ExternalSource = &source
	}
	item.CoverURL = cloneStringPtr(item.CoverURL)
	item.Rating = cloneIntPtr(item.Rating)
	item.Tags = slices.Clone(item.Tags)
	item.CollectionIDs = slices.Clone(item.CollectionIDs)
	item.RankSummary = CloneItemRankSummary(item.RankSummary)
	item.Details.OriginalTitle = cloneStringPtr(item.Details.OriginalTitle)
	item.Details.Creator = cloneStringPtr(item.Details.Creator)
	item.Details.ReleaseYear = cloneIntPtr(item.Details.ReleaseYear)
	item.Details.RuntimeMinutes = cloneIntPtr(item.Details.RuntimeMinutes)
	item.Details.TotalEpisodes = cloneIntPtr(item.Details.TotalEpisodes)
	item.Details.CurrentEpisode = cloneIntPtr(item.Details.CurrentEpisode)
	item.Details.SeriesProgress = cloneSeriesProgress(item.Details.SeriesProgress)
	return item
}
