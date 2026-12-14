package books

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
)

var ErrQuoteNotFound = errors.New("quote not found")

type BookQuote struct {
	ID          string    `json:"id"`
	MediaItemID string    `json:"mediaItemId"`
	Text        string    `json:"text"`
	Page        *int      `json:"page"`
	Chapter     *string   `json:"chapter"`
	Note        *string   `json:"note"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type CreateQuoteInput struct {
	Text    string
	Page    *int
	Chapter *string
	Note    *string
}

type ListQuotesParams struct {
	Limit  int
	Cursor string
}

type ListQuotesResult struct {
	Items      []BookQuote
	NextCursor *string
}

func bookQuotesFilterHash(bookID string) string {
	return pagination.FilterHash("bookQuotes", bookID)
}

func cloneBookQuote(q BookQuote) BookQuote {
	q.Page = cloneIntPtr(q.Page)
	q.Chapter = cloneStringPtr(q.Chapter)
	q.Note = cloneStringPtr(q.Note)
	return q
}

func sortBookQuotes(items []BookQuote) {
	sort.Slice(items, func(i, j int) bool {
		ui := items[i].CreatedAt.UTC().Truncate(time.Microsecond)
		uj := items[j].CreatedAt.UTC().Truncate(time.Microsecond)
		if ui.Equal(uj) {
			return items[i].ID > items[j].ID
		}
		return ui.After(uj)
	})
}

func (r *MemoryRepository) ListQuotes(_ context.Context, uid, bookID string, params ListQuotesParams) (ListQuotesResult, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if _, ok := r.books[uid][bookID]; !ok {
		return ListQuotesResult{}, ErrBookNotFound
	}

	limit := params.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	filterHash := bookQuotesFilterHash(bookID)
	var cur pagination.Cursor
	hasCursor := false
	if params.Cursor != "" {
		var err error
		cur, err = pagination.DecodeCursor(params.Cursor, filterHash)
		if err != nil {
			return ListQuotesResult{}, ErrInvalidCursor
		}
		hasCursor = true
	}

	filtered := make([]BookQuote, 0)
	for _, q := range r.quotes[uid] {
		if q.MediaItemID != bookID {
			continue
		}
		filtered = append(filtered, cloneBookQuote(q))
	}

	sortBookQuotes(filtered)

	startIndex := len(filtered)
	if !hasCursor {
		startIndex = 0
	} else {
		for idx, item := range filtered {
			if pagination.IsAfterCursor(item.CreatedAt, item.ID, cur) {
				startIndex = idx
				break
			}
		}
	}

	if startIndex >= len(filtered) {
		return ListQuotesResult{Items: []BookQuote{}, NextCursor: nil}, nil
	}

	endIndex := startIndex + limit
	var nextCursor *string
	if endIndex < len(filtered) {
		last := filtered[endIndex-1]
		encoded := pagination.EncodeCursor(last.CreatedAt, last.ID, filterHash)
		nextCursor = &encoded
	} else {
		endIndex = len(filtered)
	}

	return ListQuotesResult{
		Items:      filtered[startIndex:endIndex],
		NextCursor: nextCursor,
	}, nil
}

func (r *MemoryRepository) CreateQuote(ctx context.Context, uid, bookID string, input CreateQuoteInput) (BookQuote, error) {
	op := "books.quotes.create:" + bookID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return BookQuote{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return BookQuote{}, err
		}
		if hit {
			return idempotency.DecodeResponse[BookQuote](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return BookQuote{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[BookQuote](rec)
		}
	}

	userBooks := r.books[uid]
	book, ok := userBooks[bookID]
	if !ok {
		r.mu.Unlock()
		return BookQuote{}, ErrBookNotFound
	}
	if r.quotes[uid] == nil {
		r.quotes[uid] = make(map[string]BookQuote)
	}

	now := time.Now().UTC().Truncate(time.Microsecond)
	id := fmt.Sprintf("quote-%d", r.seq.Add(1))
	quote := BookQuote{
		ID:          id,
		MediaItemID: bookID,
		Text:        input.Text,
		Page:        cloneIntPtr(input.Page),
		Chapter:     normalizeOptionalString(input.Chapter),
		Note:        normalizeOptionalString(input.Note),
		CreatedAt:   now,
		UpdatedAt:   now,
	}

	r.quotes[uid][id] = quote
	book.QuotesCount++
	userBooks[bookID] = book

	cloned := cloneBookQuote(quote)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, id, cloned, now); err != nil {
			r.mu.Unlock()
			return BookQuote{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) DeleteQuote(ctx context.Context, uid, bookID, quoteID string) error {
	op := "books.quotes.delete:" + bookID + ":" + quoteID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(struct {
			BookID  string `json:"bookId"`
			QuoteID string `json:"quoteId"`
		}{BookID: bookID, QuoteID: quoteID})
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

	userQuotes := r.quotes[uid]
	quote, qOk := userQuotes[quoteID]
	if !qOk || quote.MediaItemID != bookID {
		r.mu.Unlock()
		return ErrQuoteNotFound
	}

	delete(userQuotes, quoteID)
	if book.QuotesCount > 0 {
		book.QuotesCount--
	}
	userBooks[bookID] = book

	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, quoteID, nil, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return nil
}
