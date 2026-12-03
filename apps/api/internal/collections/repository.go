package collections

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

var ErrCollectionNotFound = errors.New("collection not found")

type Repository interface {
	List(ctx context.Context, uid string) ([]Collection, error)
	Create(ctx context.Context, uid, name, description string) (Collection, error)
	Delete(ctx context.Context, uid, collectionID string) error
}

type Snapshot struct {
	Seq   uint64                           `json:"seq"`
	Items map[string]map[string]Collection `json:"items"`
}

type MemoryRepository struct {
	mu       sync.RWMutex
	seq      atomic.Uint64
	items    map[string]map[string]Collection
	onChange func()
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		items: make(map[string]map[string]Collection),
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

	copied := make(map[string]map[string]Collection, len(r.items))
	for uid, userCols := range r.items {
		copied[uid] = make(map[string]Collection, len(userCols))
		for id, col := range userCols {
			col.AllowedTypes = slices.Clone(col.AllowedTypes)
			copied[uid][id] = col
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
	r.items = make(map[string]map[string]Collection, len(s.Items))
	for uid, userCols := range s.Items {
		r.items[uid] = make(map[string]Collection, len(userCols))
		for id, col := range userCols {
			col.AllowedTypes = slices.Clone(col.AllowedTypes)
			r.items[uid][id] = col
		}
	}
}

func (r *MemoryRepository) List(_ context.Context, uid string) ([]Collection, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	userCols := r.items[uid]
	result := make([]Collection, 0, len(userCols))
	for _, col := range userCols {
		col.AllowedTypes = slices.Clone(col.AllowedTypes)
		result = append(result, col)
	}

	sort.Slice(result, func(i, j int) bool {
		return result[i].CreatedAt.After(result[j].CreatedAt)
	})
	return result, nil
}

func (r *MemoryRepository) Create(_ context.Context, uid, name, description string) (Collection, error) {
	r.mu.Lock()
	if r.items[uid] == nil {
		r.items[uid] = make(map[string]Collection)
	}

	now := time.Now().UTC()
	id := fmt.Sprintf("col-%d", r.seq.Add(1))
	col := Collection{
		ID:           id,
		Name:         name,
		Description:  description,
		AllowedTypes: []string{},
		ItemCount:    0,
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	r.items[uid][id] = col
	r.mu.Unlock()

	r.notifyChange()
	return col, nil
}

func (r *MemoryRepository) Delete(_ context.Context, uid, collectionID string) error {
	r.mu.Lock()
	userCols := r.items[uid]
	if _, ok := userCols[collectionID]; !ok {
		r.mu.Unlock()
		return ErrCollectionNotFound
	}
	delete(userCols, collectionID)
	r.mu.Unlock()

	r.notifyChange()
	return nil
}
