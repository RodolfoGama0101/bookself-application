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
)

var (
	ErrMediaNotFound          = errors.New("media item not found")
	ErrInvalidEpisodeProgress = errors.New("currentEpisode cannot exceed totalEpisodes")
)

type ListParams struct {
	Type   *MediaType
	Status *MediaStatus
	Query  string
	Limit  int
	Cursor string
}

type ListResult struct {
	Items      []MediaItem
	NextCursor *string
}

type CreateMediaInput struct {
	Title          string
	Type           MediaType
	CoverURL       *string
	Status         MediaStatus
	Creator        *string
	ReleaseYear    *int
	RuntimeMinutes *int
	TotalEpisodes  *int
	CurrentEpisode *int
	Album          *string
	TotalTracks    *int
	Tags           []string
	Notes          string
}

type UpdateMediaInput struct {
	Title          *string
	CoverURL       httpapi.Optional[string]
	Status         *MediaStatus
	Rating         httpapi.Optional[int]
	Creator        httpapi.Optional[string]
	ReleaseYear    httpapi.Optional[int]
	RuntimeMinutes httpapi.Optional[int]
	TotalEpisodes  httpapi.Optional[int]
	CurrentEpisode httpapi.Optional[int]
	Album          httpapi.Optional[string]
	TotalTracks    httpapi.Optional[int]
	Tags           *[]string
	Notes          *string
}

type Repository interface {
	List(ctx context.Context, uid string, params ListParams) (ListResult, error)
	Create(ctx context.Context, uid string, input CreateMediaInput) (MediaItem, error)
	Update(ctx context.Context, uid, itemID string, input UpdateMediaInput) (MediaItem, error)
	Delete(ctx context.Context, uid, itemID string) error
}

type Snapshot struct {
	Seq   uint64                          `json:"seq"`
	Items map[string]map[string]MediaItem `json:"items"`
}

type MemoryRepository struct {
	mu       sync.RWMutex
	seq      atomic.Uint64
	items    map[string]map[string]MediaItem
	idemp    *idempotency.MemoryStore
	onChange func()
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

	qLower := strings.ToLower(strings.TrimSpace(params.Query))

	userItems := r.items[uid]
	filtered := make([]MediaItem, 0, len(userItems))
	for _, item := range userItems {
		if params.Type != nil && item.Type != *params.Type {
			continue
		}
		if params.Status != nil && item.Status != *params.Status {
			continue
		}
		if qLower != "" {
			matchesTitle := strings.Contains(strings.ToLower(item.Title), qLower)
			matchesCreator := item.Details.Creator != nil && strings.Contains(strings.ToLower(*item.Details.Creator), qLower)
			if !matchesTitle && !matchesCreator {
				continue
			}
		}
		filtered = append(filtered, cloneMediaItem(item))
	}

	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].UpdatedAt.Equal(filtered[j].UpdatedAt) {
			return filtered[i].ID < filtered[j].ID
		}
		return filtered[i].UpdatedAt.After(filtered[j].UpdatedAt)
	})

	startIndex := 0
	if params.Cursor != "" {
		for idx, item := range filtered {
			if item.ID == params.Cursor {
				startIndex = idx + 1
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
		cursorVal := filtered[endIndex-1].ID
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

	now := time.Now().UTC()
	id := fmt.Sprintf("media-%d", r.seq.Add(1))

	tags := slices.Clone(input.Tags)
	if tags == nil {
		tags = []string{}
	}

	item := MediaItem{
		ID:            id,
		Type:          input.Type,
		Title:         input.Title,
		CoverURL:      normalizeOptionalString(input.CoverURL),
		Status:        input.Status,
		Rating:        nil,
		Tags:          tags,
		CollectionIDs: []string{},
		Notes:         input.Notes,
		Details: MediaDetails{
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
	}
	if item.Details.CurrentEpisode != nil && item.Details.TotalEpisodes != nil &&
		*item.Details.CurrentEpisode > *item.Details.TotalEpisodes {
		r.mu.Unlock()
		return MediaItem{}, ErrInvalidEpisodeProgress
	}
	if input.Album.Set {
		item.Details.Album = normalizeOptionalString(input.Album.Value)
	}
	if input.TotalTracks.Set {
		item.Details.TotalTracks = cloneIntPtr(input.TotalTracks.Value)
	}
	if input.Tags != nil {
		item.Tags = slices.Clone(*input.Tags)
	}
	if input.Notes != nil {
		item.Notes = *input.Notes
	}

	now := time.Now().UTC()
	item.UpdatedAt = now
	userItems[itemID] = item
	cloned := cloneMediaItem(item)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, itemID, cloned, now); err != nil {
			r.mu.Unlock()
			return MediaItem{}, err
		}
	}
	r.mu.Unlock()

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
	if _, ok := userItems[itemID]; !ok {
		r.mu.Unlock()
		return ErrMediaNotFound
	}
	delete(userItems, itemID)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, itemID, nil, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return nil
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
	item.CoverURL = cloneStringPtr(item.CoverURL)
	item.Rating = cloneIntPtr(item.Rating)
	item.Tags = slices.Clone(item.Tags)
	item.CollectionIDs = slices.Clone(item.CollectionIDs)
	item.Details.Creator = cloneStringPtr(item.Details.Creator)
	item.Details.ReleaseYear = cloneIntPtr(item.Details.ReleaseYear)
	item.Details.RuntimeMinutes = cloneIntPtr(item.Details.RuntimeMinutes)
	item.Details.TotalEpisodes = cloneIntPtr(item.Details.TotalEpisodes)
	item.Details.CurrentEpisode = cloneIntPtr(item.Details.CurrentEpisode)
	item.Details.Album = cloneStringPtr(item.Details.Album)
	item.Details.TotalTracks = cloneIntPtr(item.Details.TotalTracks)
	return item
}
