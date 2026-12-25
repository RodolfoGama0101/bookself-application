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
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
)

var (
	ErrBookNotFound             = errors.New("book not found")
	ErrInvalidProgress          = errors.New("currentPage cannot exceed totalPages")
	ErrInvalidCursor            = pagination.ErrInvalidCursor
	ErrCollectionTypeNotAllowed = errors.New("item media type is not allowed in this collection")
	ErrTooManyBookCollections   = errors.New("item cannot belong to more than 30 collections")
)

type ListParams struct {
	Status       *catalog.MediaStatus
	Query        string
	Tag          string
	CollectionID string
	Limit        int
	Cursor       string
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
	CoverURL    httpapi.Optional[string]
	Status      *catalog.MediaStatus
	Rating      httpapi.Optional[int]
	TotalPages  *int
	CurrentPage *int
	Format      *catalog.BookFormat
	ISBN        httpapi.Optional[string]
	Publisher   httpapi.Optional[string]
	Tags        *[]string
	Notes       *string
}

type Summary struct {
	Total          int `json:"total" firestore:"total"`
	Planned        int `json:"planned" firestore:"planned"`
	InProgress     int `json:"inProgress" firestore:"inProgress"`
	Completed      int `json:"completed" firestore:"completed"`
	PagesReadTotal int `json:"pagesReadTotal" firestore:"pagesReadTotal"`
}

type Repository interface {
	List(ctx context.Context, uid string, params ListParams) (ListResult, error)
	GetByID(ctx context.Context, uid, bookID string) (catalog.BookItem, error)
	Create(ctx context.Context, uid string, input CreateInput) (catalog.BookItem, error)
	Update(ctx context.Context, uid, bookID string, input UpdateInput) (catalog.BookItem, error)
	Delete(ctx context.Context, uid, bookID string) error
	Summary(ctx context.Context, uid string) (Summary, error)
	ListQuotes(ctx context.Context, uid, bookID string, params ListQuotesParams) (ListQuotesResult, error)
	CreateQuote(ctx context.Context, uid, bookID string, input CreateQuoteInput) (BookQuote, error)
	DeleteQuote(ctx context.Context, uid, bookID, quoteID string) error
}

type Snapshot struct {
	Seq    uint64                                 `json:"seq"`
	Books  map[string]map[string]catalog.BookItem `json:"books"`
	Quotes map[string]map[string]BookQuote        `json:"quotes,omitempty"`
}

type MemoryRepository struct {
	mu              sync.RWMutex
	seq             atomic.Uint64
	books           map[string]map[string]catalog.BookItem
	quotes          map[string]map[string]BookQuote
	idemp           *idempotency.MemoryStore
	onChange        func()
	onItemDeleted   func(uid string, collectionIDs []string)
	onRankingSync   func(uid string, item catalog.BookItem)
	onRankingDelete func(uid, bookID string)
}

func (r *MemoryRepository) SetRankingHooks(
	onSync func(uid string, item catalog.BookItem),
	onDelete func(uid, bookID string),
) {
	r.mu.Lock()
	r.onRankingSync = onSync
	r.onRankingDelete = onDelete
	r.mu.Unlock()
}

func (r *MemoryRepository) GetForRanking(uid, bookID string) (catalog.BookItem, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	userBooks := r.books[uid]
	if userBooks == nil {
		return catalog.BookItem{}, false
	}
	b, ok := userBooks[bookID]
	if !ok {
		return catalog.BookItem{}, false
	}
	return cloneBook(b), true
}

func (r *MemoryRepository) SetRankSummary(uid, bookID string, summary *catalog.ItemRankSummary) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	userBooks := r.books[uid]
	if userBooks == nil {
		return false
	}
	b, ok := userBooks[bookID]
	if !ok {
		return false
	}
	b.RankSummary = catalog.CloneItemRankSummary(summary)
	userBooks[bookID] = b
	return true
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		books:  make(map[string]map[string]catalog.BookItem),
		quotes: make(map[string]map[string]BookQuote),
		idemp:  idempotency.NewMemoryStore(),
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

	copied := make(map[string]map[string]catalog.BookItem, len(r.books))
	for uid, userBooks := range r.books {
		copied[uid] = make(map[string]catalog.BookItem, len(userBooks))
		for id, item := range userBooks {
			copied[uid][id] = cloneBook(item)
		}
	}

	copiedQuotes := make(map[string]map[string]BookQuote, len(r.quotes))
	for uid, userQuotes := range r.quotes {
		copiedQuotes[uid] = make(map[string]BookQuote, len(userQuotes))
		for id, q := range userQuotes {
			copiedQuotes[uid][id] = cloneBookQuote(q)
		}
	}

	return Snapshot{
		Seq:    r.seq.Load(),
		Books:  copied,
		Quotes: copiedQuotes,
	}
}

func (r *MemoryRepository) Import(s Snapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.seq.Store(s.Seq)
	r.books = make(map[string]map[string]catalog.BookItem, len(s.Books))
	for uid, userBooks := range s.Books {
		r.books[uid] = make(map[string]catalog.BookItem, len(userBooks))
		for id, item := range userBooks {
			r.books[uid][id] = cloneBook(item)
		}
	}
	r.quotes = make(map[string]map[string]BookQuote, len(s.Quotes))
	for uid, userQuotes := range s.Quotes {
		r.quotes[uid] = make(map[string]BookQuote, len(userQuotes))
		for id, q := range userQuotes {
			r.quotes[uid][id] = cloneBookQuote(q)
		}
	}
}

func (r *MemoryRepository) PurgeUser(uid string) int {
	r.mu.Lock()
	deleted := len(r.books[uid])
	delete(r.books, uid)
	delete(r.quotes, uid)
	if r.idemp != nil {
		r.idemp.PurgeUser(uid)
	}
	r.mu.Unlock()
	r.notifyChange()
	return deleted
}

func booksFilterHash(params ListParams) string {
	status := ""
	if params.Status != nil {
		status = string(*params.Status)
	}
	return pagination.FilterHash(
		"books",
		status,
		strings.TrimSpace(params.Tag),
		strings.TrimSpace(params.CollectionID),
		pagination.NormalizeText(params.Query),
	)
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

	filterHash := booksFilterHash(params)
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
	tagFilter := strings.TrimSpace(params.Tag)
	colFilter := strings.TrimSpace(params.CollectionID)

	userBooks := r.books[uid]
	filtered := make([]catalog.BookItem, 0, len(userBooks))
	for _, book := range userBooks {
		if params.Status != nil && book.Status != *params.Status {
			continue
		}
		if len(qTokens) > 0 && !pagination.MatchesQuery(qTokens, book.Title, book.Details.Author) {
			continue
		}
		if tagFilter != "" && !slices.Contains(book.Tags, tagFilter) {
			continue
		}
		if colFilter != "" && !slices.Contains(book.CollectionIDs, colFilter) {
			continue
		}
		filtered = append(filtered, cloneBook(book))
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
		return ListResult{Items: []catalog.BookItem{}, NextCursor: nil}, nil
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

func (r *MemoryRepository) GetByID(_ context.Context, uid, bookID string) (catalog.BookItem, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	item, ok := r.books[uid][bookID]
	if !ok {
		return catalog.BookItem{}, ErrBookNotFound
	}
	return cloneBook(item), nil
}

func (r *MemoryRepository) Create(ctx context.Context, uid string, input CreateInput) (catalog.BookItem, error) {
	if input.CurrentPage > input.TotalPages {
		return catalog.BookItem{}, ErrInvalidProgress
	}

	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return catalog.BookItem{}, err
		}
		rec, hit, err := r.idemp.Get(uid, "books.create", key, reqHash)
		if err != nil {
			return catalog.BookItem{}, err
		}
		if hit {
			return idempotency.DecodeResponse[catalog.BookItem](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, "books.create", key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return catalog.BookItem{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[catalog.BookItem](rec)
		}
	}
	if r.books[uid] == nil {
		r.books[uid] = make(map[string]catalog.BookItem)
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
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
		CoverURL:      normalizeOptionalString(input.CoverURL),
		Status:        input.Status,
		Rating:        nil,
		Tags:          tags,
		CollectionIDs: []string{},
		Notes:         input.Notes,
		Details: catalog.BookDetails{
			Author:      input.Author,
			ISBN:        normalizeOptionalString(input.ISBN),
			Publisher:   normalizeOptionalString(input.Publisher),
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
	cloned := cloneBook(item)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, "books.create", key, reqHash, id, cloned, now); err != nil {
			r.mu.Unlock()
			return catalog.BookItem{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) Update(ctx context.Context, uid, bookID string, input UpdateInput) (catalog.BookItem, error) {
	op := "books.update:" + bookID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return catalog.BookItem{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return catalog.BookItem{}, err
		}
		if hit {
			return idempotency.DecodeResponse[catalog.BookItem](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return catalog.BookItem{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[catalog.BookItem](rec)
		}
	}
	userBooks := r.books[uid]
	item, ok := userBooks[bookID]
	if !ok {
		r.mu.Unlock()
		return catalog.BookItem{}, ErrBookNotFound
	}

	if input.Title != nil {
		item.Title = *input.Title
	}
	if input.Author != nil {
		item.Details.Author = *input.Author
	}
	if input.CoverURL.Set {
		item.CoverURL = normalizeOptionalString(input.CoverURL.Value)
	}
	if input.TotalPages != nil {
		item.Details.TotalPages = *input.TotalPages
	}
	if input.CurrentPage != nil {
		item.Details.CurrentPage = *input.CurrentPage
	}
	if item.Details.CurrentPage > item.Details.TotalPages {
		r.mu.Unlock()
		return catalog.BookItem{}, ErrInvalidProgress
	}
	if input.Format != nil {
		item.Details.Format = *input.Format
	}
	if input.ISBN.Set {
		item.Details.ISBN = normalizeOptionalString(input.ISBN.Value)
	}
	if input.Publisher.Set {
		item.Details.Publisher = normalizeOptionalString(input.Publisher.Value)
	}
	if input.Rating.Set {
		item.Rating = cloneIntPtr(input.Rating.Value)
	}
	if input.Tags != nil {
		item.Tags = slices.Clone(*input.Tags)
	}
	if input.Notes != nil {
		item.Notes = *input.Notes
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	if input.Status != nil {
		item.Status = *input.Status
		if (*input.Status == catalog.StatusInProgress || *input.Status == catalog.StatusCompleted) && item.StartedAt == nil {
			item.StartedAt = &now
		}
		if *input.Status == catalog.StatusCompleted {
			item.FinishedAt = &now
		} else {
			item.FinishedAt = nil
		}
	}

	item.UpdatedAt = now
	userBooks[bookID] = item
	cloned := cloneBook(item)
	onSync := r.onRankingSync
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, bookID, cloned, now); err != nil {
			r.mu.Unlock()
			return catalog.BookItem{}, err
		}
	}
	r.mu.Unlock()

	if onSync != nil && cloned.RankSummary != nil {
		onSync(uid, cloned)
	}
	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) Delete(ctx context.Context, uid, bookID string) error {
	op := "books.delete:" + bookID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(bookID)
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
	userBooks := r.books[uid]
	book, ok := userBooks[bookID]
	if !ok {
		r.mu.Unlock()
		return ErrBookNotFound
	}
	deletedCols := slices.Clone(book.CollectionIDs)
	onDeleted := r.onItemDeleted
	onRankDeleted := r.onRankingDelete
	hadRank := book.RankSummary != nil
	delete(userBooks, bookID)
	for qid, q := range r.quotes[uid] {
		if q.MediaItemID == bookID {
			delete(r.quotes[uid], qid)
		}
	}
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, bookID, nil, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return err
		}
	}
	r.mu.Unlock()

	if onDeleted != nil && len(deletedCols) > 0 {
		onDeleted(uid, deletedCols)
	}
	if onRankDeleted != nil && hadRank {
		onRankDeleted(uid, bookID)
	}
	r.notifyChange()
	return nil
}

func (r *MemoryRepository) ListByCollection(uid, collectionID string) []catalog.BookItem {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var out []catalog.BookItem
	for _, book := range r.books[uid] {
		if slices.Contains(book.CollectionIDs, collectionID) {
			out = append(out, cloneBook(book))
		}
	}
	return out
}

func (r *MemoryRepository) AddCollection(uid, bookID, collectionID string, allowedTypes []catalog.MediaType, maxCollections int) (bool, bool, []string, error) {
	r.mu.Lock()
	userBooks := r.books[uid]
	book, ok := userBooks[bookID]
	if !ok {
		r.mu.Unlock()
		return false, false, nil, nil
	}
	if len(allowedTypes) > 0 && !slices.Contains(allowedTypes, catalog.MediaTypeBook) {
		r.mu.Unlock()
		return true, false, nil, ErrCollectionTypeNotAllowed
	}
	if slices.Contains(book.CollectionIDs, collectionID) {
		cols := slices.Clone(book.CollectionIDs)
		r.mu.Unlock()
		return true, false, cols, nil
	}
	if maxCollections > 0 && len(book.CollectionIDs) >= maxCollections {
		r.mu.Unlock()
		return true, false, nil, ErrTooManyBookCollections
	}
	book.CollectionIDs = append(slices.Clone(book.CollectionIDs), collectionID)
	userBooks[bookID] = book
	cols := slices.Clone(book.CollectionIDs)
	r.mu.Unlock()

	r.notifyChange()
	return true, true, cols, nil
}

func (r *MemoryRepository) RemoveCollection(uid, bookID, collectionID string) (bool, bool, []string) {
	r.mu.Lock()
	userBooks := r.books[uid]
	book, ok := userBooks[bookID]
	if !ok {
		r.mu.Unlock()
		return false, false, nil
	}
	if !slices.Contains(book.CollectionIDs, collectionID) {
		cols := slices.Clone(book.CollectionIDs)
		r.mu.Unlock()
		return true, false, cols
	}
	next := make([]string, 0, len(book.CollectionIDs))
	for _, id := range book.CollectionIDs {
		if id != collectionID {
			next = append(next, id)
		}
	}
	book.CollectionIDs = next
	userBooks[bookID] = book
	cols := slices.Clone(next)
	r.mu.Unlock()

	r.notifyChange()
	return true, true, cols
}

func (r *MemoryRepository) RemoveCollectionFromAll(uid, collectionID string) {
	r.mu.Lock()
	changed := false
	for id, book := range r.books[uid] {
		if !slices.Contains(book.CollectionIDs, collectionID) {
			continue
		}
		next := make([]string, 0, len(book.CollectionIDs))
		for _, cid := range book.CollectionIDs {
			if cid != collectionID {
				next = append(next, cid)
			}
		}
		book.CollectionIDs = next
		r.books[uid][id] = book
		changed = true
	}
	r.mu.Unlock()

	if changed {
		r.notifyChange()
	}
}

// ApplyProgressUpdate atomically reads, validates, and persists a book progress mutation under lock.
func (r *MemoryRepository) ApplyProgressUpdate(
	uid, bookID string,
	mutate func(catalog.BookItem) (catalog.BookItem, error),
) (catalog.BookItem, error) {
	r.mu.Lock()
	userBooks := r.books[uid]
	item, ok := userBooks[bookID]
	if !ok {
		r.mu.Unlock()
		return catalog.BookItem{}, ErrBookNotFound
	}
	next, err := mutate(cloneBook(item))
	if err != nil {
		r.mu.Unlock()
		return catalog.BookItem{}, err
	}
	userBooks[bookID] = next
	cloned := cloneBook(next)
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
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

func cloneTimePtr(v *time.Time) *time.Time {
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

func cloneBook(item catalog.BookItem) catalog.BookItem {
	item.CoverURL = cloneStringPtr(item.CoverURL)
	item.Rating = cloneIntPtr(item.Rating)
	item.Tags = slices.Clone(item.Tags)
	item.CollectionIDs = slices.Clone(item.CollectionIDs)
	item.RankSummary = catalog.CloneItemRankSummary(item.RankSummary)
	item.Details.ISBN = cloneStringPtr(item.Details.ISBN)
	item.Details.Publisher = cloneStringPtr(item.Details.Publisher)
	item.StartedAt = cloneTimePtr(item.StartedAt)
	item.FinishedAt = cloneTimePtr(item.FinishedAt)
	return item
}
