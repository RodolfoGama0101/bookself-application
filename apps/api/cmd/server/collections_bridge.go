package main

import (
	"errors"
	"strings"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
)

type memoryMemberStore struct {
	books   *books.MemoryRepository
	catalog *catalog.MemoryRepository
}

func newMemoryMemberStore(b *books.MemoryRepository, c *catalog.MemoryRepository) *memoryMemberStore {
	return &memoryMemberStore{books: b, catalog: c}
}

func (s *memoryMemberStore) ListByCollection(uid, collectionID string) []collections.CollectionMemberItem {
	bookItems := s.books.ListByCollection(uid, collectionID)
	mediaItems := s.catalog.ListByCollection(uid, collectionID)

	out := make([]collections.CollectionMemberItem, 0, len(bookItems)+len(mediaItems))
	for _, b := range bookItems {
		details := b.Details
		var subtitle *string
		if author := strings.TrimSpace(b.Details.Author); author != "" {
			subtitle = &author
		}
		out = append(out, collections.CollectionMemberItem{
			ID:            b.ID,
			Type:          catalog.MediaTypeBook,
			Title:         b.Title,
			Subtitle:      subtitle,
			CoverURL:      b.CoverURL,
			Status:        b.Status,
			Rating:        b.Rating,
			Tags:          b.Tags,
			CollectionIDs: b.CollectionIDs,
			Notes:         b.Notes,
			BookDetails:   &details,
			MediaDetails:  nil,
			CreatedAt:     b.CreatedAt,
			UpdatedAt:     b.UpdatedAt,
		})
	}
	for _, m := range mediaItems {
		details := m.Details
		subtitle := m.Details.Creator
		if subtitle == nil {
			subtitle = m.Details.Album
		}
		out = append(out, collections.CollectionMemberItem{
			ID:            m.ID,
			Type:          m.Type,
			Title:         m.Title,
			Subtitle:      subtitle,
			CoverURL:      m.CoverURL,
			Status:        m.Status,
			Rating:        m.Rating,
			Tags:          m.Tags,
			CollectionIDs: m.CollectionIDs,
			Notes:         m.Notes,
			BookDetails:   nil,
			MediaDetails:  &details,
			CreatedAt:     m.CreatedAt,
			UpdatedAt:     m.UpdatedAt,
		})
	}
	return out
}

func (s *memoryMemberStore) AddCollection(uid, itemID, collectionID string, allowedTypes []catalog.MediaType, maxCollections int) (bool, []string, error) {
	found, added, cols, err := s.books.AddCollection(uid, itemID, collectionID, allowedTypes, maxCollections)
	if found {
		switch {
		case errors.Is(err, books.ErrCollectionTypeNotAllowed):
			return false, nil, collections.ErrMediaTypeNotAllowed
		case errors.Is(err, books.ErrTooManyBookCollections):
			return false, nil, collections.ErrTooManyCollections
		default:
			return added, cols, err
		}
	}

	found, added, cols, err = s.catalog.AddCollection(uid, itemID, collectionID, allowedTypes, maxCollections)
	if found {
		switch {
		case errors.Is(err, catalog.ErrCollectionTypeNotAllowed):
			return false, nil, collections.ErrMediaTypeNotAllowed
		case errors.Is(err, catalog.ErrTooManyMediaCollections):
			return false, nil, collections.ErrTooManyCollections
		default:
			return added, cols, err
		}
	}

	return false, nil, collections.ErrItemNotFound
}

func (s *memoryMemberStore) RemoveCollection(uid, itemID, collectionID string) (bool, []string, error) {
	found, removed, cols := s.books.RemoveCollection(uid, itemID, collectionID)
	if found {
		return removed, cols, nil
	}

	found, removed, cols = s.catalog.RemoveCollection(uid, itemID, collectionID)
	if found {
		return removed, cols, nil
	}

	return false, nil, collections.ErrItemNotFound
}

func (s *memoryMemberStore) RemoveCollectionFromAll(uid, collectionID string) {
	s.books.RemoveCollectionFromAll(uid, collectionID)
	s.catalog.RemoveCollectionFromAll(uid, collectionID)
}
