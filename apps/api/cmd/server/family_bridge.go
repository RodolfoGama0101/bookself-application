package main

import (
	"context"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/family"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/users"
)

type familySummaryBridge struct {
	reader users.SummaryReader
}

func (b familySummaryBridge) ReadFamilySummary(ctx context.Context, uid string) (family.RawSummary, error) {
	summary, err := b.reader.ReadSummary(ctx, uid)
	if err != nil {
		return family.RawSummary{}, err
	}
	return family.RawSummary{
		Books: summary.Books,
		Media: summary.Media,
		Bible: summary.Bible,
		Reading: family.FamilyReadingSummary{
			CurrentStreakDays: summary.Reading.CurrentStreakDays,
			LongestStreakDays: summary.Reading.LongestStreakDays,
			Today:             summary.Reading.Today,
			RecentDays:        summary.Reading.RecentDays,
			WeeklyPagesRead:   summary.Reading.WeeklyPagesRead,
		},
		UpdatedAt: summary.UpdatedAt,
	}, nil
}

type familyItemsBridge struct {
	booksRepo   books.Repository
	catalogRepo catalog.Repository
}

func (b familyItemsBridge) ListBooks(
	ctx context.Context,
	uid string,
	status *catalog.MediaStatus,
	limit int,
	cursor string,
) (family.ListItemsResult, error) {
	res, err := b.booksRepo.List(ctx, uid, books.ListParams{
		Status: status,
		Limit:  limit,
		Cursor: cursor,
	})
	if err != nil {
		return family.ListItemsResult{}, err
	}
	items := make([]family.SharedMediaItem, 0, len(res.Items))
	for _, book := range res.Items {
		details := book.Details
		tags := book.Tags
		if tags == nil {
			tags = []string{}
		}
		// Notes, collectionIds and quotesCount are intentionally omitted.
		items = append(items, family.SharedMediaItem{
			ID:          book.ID,
			Type:        catalog.MediaTypeBook,
			Title:       book.Title,
			CoverURL:    book.CoverURL,
			Status:      book.Status,
			Rating:      book.Rating,
			Tags:        tags,
			BookDetails: &details,
			UpdatedAt:   book.UpdatedAt,
		})
	}
	return family.ListItemsResult{Items: items, NextCursor: res.NextCursor}, nil
}

func (b familyItemsBridge) ListMedia(
	ctx context.Context,
	uid string,
	mediaType catalog.MediaType,
	status *catalog.MediaStatus,
	limit int,
	cursor string,
) (family.ListItemsResult, error) {
	res, err := b.catalogRepo.List(ctx, uid, catalog.ListParams{
		Type:   &mediaType,
		Status: status,
		Limit:  limit,
		Cursor: cursor,
	})
	if err != nil {
		return family.ListItemsResult{}, err
	}
	items := make([]family.SharedMediaItem, 0, len(res.Items))
	for _, item := range res.Items {
		details := item.Details
		tags := item.Tags
		if tags == nil {
			tags = []string{}
		}
		// Notes and collectionIds are intentionally omitted.
		items = append(items, family.SharedMediaItem{
			ID:           item.ID,
			Type:         item.Type,
			Title:        item.Title,
			CoverURL:     item.CoverURL,
			Status:       item.Status,
			Rating:       item.Rating,
			Tags:         tags,
			MediaDetails: &details,
			UpdatedAt:    item.UpdatedAt,
		})
	}
	return family.ListItemsResult{Items: items, NextCursor: res.NextCursor}, nil
}

type familyNameBridge struct {
	accountStore users.AccountStore
}

func (b familyNameBridge) ResolveDisplayName(ctx context.Context, identity httpapi.AuthIdentity) string {
	if b.accountStore != nil {
		if profile, err := b.accountStore.GetProfile(ctx, identity); err == nil {
			if profile.DisplayName != "" {
				return profile.DisplayName
			}
		}
	}
	return identity.DisplayName
}
