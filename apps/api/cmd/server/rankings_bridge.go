package main

import (
	"strings"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/rankings"
)

type memoryRankingsItemStore struct {
	books   *books.MemoryRepository
	catalog *catalog.MemoryRepository
}

func newMemoryRankingsItemStore(b *books.MemoryRepository, c *catalog.MemoryRepository) *memoryRankingsItemStore {
	return &memoryRankingsItemStore{books: b, catalog: c}
}

func bookToRankingSnapshot(b catalog.BookItem) rankings.ItemSnapshot {
	var creator *string
	if trimmed := strings.TrimSpace(b.Details.Author); trimmed != "" {
		creator = &trimmed
	}
	return rankings.ItemSnapshot{
		ID:          b.ID,
		Type:        catalog.MediaTypeBook,
		Status:      b.Status,
		Title:       b.Title,
		Creator:     creator,
		CoverURL:    b.CoverURL,
		Rating:      b.Rating,
		RankSummary: b.RankSummary,
	}
}

func mediaToRankingSnapshot(m catalog.MediaItem) rankings.ItemSnapshot {
	var creator *string
	if m.Details.Creator != nil {
		if trimmed := strings.TrimSpace(*m.Details.Creator); trimmed != "" {
			creator = &trimmed
		}
	}
	return rankings.ItemSnapshot{
		ID:          m.ID,
		Type:        m.Type,
		Status:      m.Status,
		Title:       m.Title,
		Creator:     creator,
		CoverURL:    m.CoverURL,
		Rating:      m.Rating,
		RankSummary: m.RankSummary,
	}
}

func (s *memoryRankingsItemStore) GetItem(uid, itemID string) (rankings.ItemSnapshot, bool) {
	if b, ok := s.books.GetForRanking(uid, itemID); ok {
		return bookToRankingSnapshot(b), true
	}
	if m, ok := s.catalog.GetForRanking(uid, itemID); ok {
		return mediaToRankingSnapshot(m), true
	}
	return rankings.ItemSnapshot{}, false
}

func (s *memoryRankingsItemStore) SetRankSummary(uid, itemID string, summary *catalog.ItemRankSummary) {
	if s.books.SetRankSummary(uid, itemID, summary) {
		return
	}
	s.catalog.SetRankSummary(uid, itemID, summary)
}
