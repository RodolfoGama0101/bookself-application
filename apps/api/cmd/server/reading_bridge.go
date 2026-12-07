package main

import (
	"context"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
)

type memoryReadingBookStore struct {
	books *books.MemoryRepository
}

func newMemoryReadingBookStore(b *books.MemoryRepository) *memoryReadingBookStore {
	return &memoryReadingBookStore{books: b}
}

func (s *memoryReadingBookStore) GetByID(ctx context.Context, uid, bookID string) (catalog.BookItem, error) {
	return s.books.GetByID(ctx, uid, bookID)
}

func (s *memoryReadingBookStore) ApplyProgressUpdate(
	uid, bookID string,
	mutate func(catalog.BookItem) (catalog.BookItem, error),
) (catalog.BookItem, error) {
	return s.books.ApplyProgressUpdate(uid, bookID, mutate)
}
