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

type MemoryRepository struct {
	mu    sync.RWMutex
	seq   atomic.Uint64
	items map[string]map[string]Collection
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		items: make(map[string]map[string]Collection),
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
	defer r.mu.Unlock()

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
	return col, nil
}

func (r *MemoryRepository) Delete(_ context.Context, uid, collectionID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	userCols := r.items[uid]
	if _, ok := userCols[collectionID]; !ok {
		return ErrCollectionNotFound
	}
	delete(userCols, collectionID)
	return nil
}
