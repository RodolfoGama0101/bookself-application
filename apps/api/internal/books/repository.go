package books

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
)

var (
	ErrBookNotFound    = errors.New("book not found")
	ErrInvalidProgress = errors.New("currentPage cannot exceed totalPages")
)

type ListParams struct {
	Status *catalog.MediaStatus
	Query  string
	Tag    string
	Limit  int
	Cursor string
}

type ListResult struct {
	Items      []catalog.BookItem
	NextCursor *string
}

type CreateInput struct {
	Title       string
	Author      string
	CoverURL    *string
	Status      catalog.MediaStatus
	TotalPages  int
	CurrentPage int
	Format      catalog.BookFormat
	ISBN        *string
	Publisher   *string
	Tags        []string
	Notes       string
}

type UpdateInput struct {
	Title       *string
	Author      *string
	CoverURL    **string
	Status      *catalog.MediaStatus
	Rating      **int
	TotalPages  *int
	CurrentPage *int
	Format      *catalog.BookFormat
	ISBN        **string
	Publisher   **string
	Tags        *[]string
	Notes       *string
}

type Summary struct {
	Total          int `json:"total"`
	Planned        int `json:"planned"`
	InProgress     int `json:"inProgress"`
	Completed      int `json:"completed"`
	PagesReadTotal int `json:"pagesReadTotal"`
}

type Repository interface {
	List(ctx context.Context, uid string, params ListParams) (ListResult, error)
	GetByID(ctx context.Context, uid, bookID string) (catalog.BookItem, error)
	Create(ctx context.Context, uid string, input CreateInput) (catalog.BookItem, error)
	Update(ctx context.Context, uid, bookID string, input UpdateInput) (catalog.BookItem, error)
	Delete(ctx context.Context, uid, bookID string) error
	Summary(ctx context.Context, uid string) (Summary, error)
}

type MemoryRepository struct {
	mu    sync.RWMutex
	seq   atomic.Uint64
	books map[string]map[string]catalog.BookItem
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		books: make(map[string]map[string]catalog.BookItem),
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
	tagFilter := strings.TrimSpace(params.Tag)

	userBooks := r.books[uid]
	filtered := make([]catalog.BookItem, 0, len(userBooks))
	for _, book := range userBooks {
		if params.Status != nil && book.Status != *params.Status {
			continue
		}
		if qLower != "" {
			matchesTitle := strings.Contains(strings.ToLower(book.Title), qLower)
			matchesAuthor := strings.Contains(strings.ToLower(book.Details.Author), qLower)
			if !matchesTitle && !matchesAuthor {
				continue
			}
		}
		if tagFilter != "" && !slices.Contains(book.Tags, tagFilter) {
			continue
		}
		filtered = append(filtered, cloneBook(book))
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
		return ListResult{Items: []catalog.BookItem{}, NextCursor: nil}, nil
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

func (r *MemoryRepository) GetByID(_ context.Context, uid, bookID string) (catalog.BookItem, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	item, ok := r.books[uid][bookID]
	if !ok {
		return catalog.BookItem{}, ErrBookNotFound
	}
	return cloneBook(item), nil
}

func (r *MemoryRepository) Create(_ context.Context, uid string, input CreateInput) (catalog.BookItem, error) {
	if input.CurrentPage > input.TotalPages {
		return catalog.BookItem{}, ErrInvalidProgress
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if r.books[uid] == nil {
		r.books[uid] = make(map[string]catalog.BookItem)
	}

	now := time.Now().UTC()
	id := fmt.Sprintf("book-%d", r.seq.Add(1))

	tags := slices.Clone(input.Tags)
	if tags == nil {
		tags = []string{}
	}

	var startedAt *time.Time
	var finishedAt *time.Time
	if input.Status == catalog.StatusInProgress || input.Status == catalog.StatusCompleted {
		startedAt = &now
	}
	if input.Status == catalog.StatusCompleted {
		finishedAt = &now
	}

	item := catalog.BookItem{
		ID:            id,
		Type:          catalog.MediaTypeBook,
		Title:         input.Title,
		CoverURL:      input.CoverURL,
		Status:        input.Status,
		Rating:        nil,
		Tags:          tags,
		CollectionIDs: []string{},
		Notes:         input.Notes,
		Details: catalog.BookDetails{
			Author:      input.Author,
			ISBN:        input.ISBN,
			Publisher:   input.Publisher,
			TotalPages:  input.TotalPages,
			CurrentPage: input.CurrentPage,
			Format:      input.Format,
		},
		StartedAt:  startedAt,
		FinishedAt: finishedAt,
		CreatedAt:  now,
		UpdatedAt:  now,
	}

	r.books[uid][id] = item
	return cloneBook(item), nil
}

func (r *MemoryRepository) Update(_ context.Context, uid, bookID string, input UpdateInput) (catalog.BookItem, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	userBooks := r.books[uid]
	item, ok := userBooks[bookID]
	if !ok {
		return catalog.BookItem{}, ErrBookNotFound
	}

	if input.Title != nil {
		item.Title = *input.Title
	}
	if input.Author != nil {
		item.Details.Author = *input.Author
	}
	if input.CoverURL != nil {
		item.CoverURL = *input.CoverURL
	}
	if input.TotalPages != nil {
		item.Details.TotalPages = *input.TotalPages
	}
	if input.CurrentPage != nil {
		item.Details.CurrentPage = *input.CurrentPage
	}
	if item.Details.CurrentPage > item.Details.TotalPages {
		return catalog.BookItem{}, ErrInvalidProgress
	}
	if input.Format != nil {
		item.Details.Format = *input.Format
	}
	if input.ISBN != nil {
		item.Details.ISBN = *input.ISBN
	}
	if input.Publisher != nil {
		item.Details.Publisher = *input.Publisher
	}
	if input.Rating != nil {
		item.Rating = *input.Rating
	}
	if input.Tags != nil {
		item.Tags = slices.Clone(*input.Tags)
	}
	if input.Notes != nil {
		item.Notes = *input.Notes
	}

	now := time.Now().UTC()
	if input.Status != nil {
		item.Status = *input.Status
		if (*input.Status == catalog.StatusInProgress || *input.Status == catalog.StatusCompleted) && item.StartedAt == nil {
			item.StartedAt = &now
		}
		if *input.Status == catalog.StatusCompleted {
			item.FinishedAt = &now
		} else if *input.Status != catalog.StatusCompleted {
			item.FinishedAt = nil
		}
	}

	item.UpdatedAt = now
	userBooks[bookID] = item
	return cloneBook(item), nil
}

func (r *MemoryRepository) Delete(_ context.Context, uid, bookID string) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	userBooks := r.books[uid]
	if _, ok := userBooks[bookID]; !ok {
		return ErrBookNotFound
	}
	delete(userBooks, bookID)
	return nil
}

func (r *MemoryRepository) Summary(_ context.Context, uid string) (Summary, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var summary Summary
	for _, item := range r.books[uid] {
		summary.Total++
		summary.PagesReadTotal += item.Details.CurrentPage
		switch item.Status {
		case catalog.StatusPlanned:
			summary.Planned++
		case catalog.StatusInProgress:
			summary.InProgress++
		case catalog.StatusCompleted:
			summary.Completed++
		}
	}
	return summary, nil
}

func cloneBook(item catalog.BookItem) catalog.BookItem {
	item.Tags = slices.Clone(item.Tags)
	item.CollectionIDs = slices.Clone(item.CollectionIDs)
	return item
}
