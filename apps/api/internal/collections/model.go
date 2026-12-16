package collections

import (
	"crypto/rand"
	"encoding/base64"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

const (
	MaxItemCollections = 30
	MaxPreviewItems    = 4
	MaxSharedItems     = 50
)

type CollectionStatus string

const (
	StatusActive   CollectionStatus = "active"
	StatusArchived CollectionStatus = "archived"
)

func IsValidStatus(status CollectionStatus) bool {
	return status == StatusActive || status == StatusArchived
}

func IsValidMediaType(mt catalog.MediaType) bool {
	return mt == catalog.MediaTypeBook || catalog.IsValidCatalogMediaType(mt)
}

type CollectionPreviewItem struct {
	ID       string            `json:"id" firestore:"id"`
	Type     catalog.MediaType `json:"type" firestore:"type"`
	Title    string            `json:"title" firestore:"title"`
	CoverURL *string           `json:"coverUrl" firestore:"coverUrl"`
}

type CollectionTypeCounts struct {
	Book   int `json:"book" firestore:"book"`
	Movie  int `json:"movie" firestore:"movie"`
	Series int `json:"series" firestore:"series"`
	Music  int `json:"music" firestore:"music"`
}

type SharedCollectionItem struct {
	ID       string              `json:"id"`
	Type     catalog.MediaType   `json:"type"`
	Title    string              `json:"title"`
	Subtitle *string             `json:"subtitle"`
	CoverURL *string             `json:"coverUrl"`
	Status   catalog.MediaStatus `json:"status"`
	Rating   *int                `json:"rating"`
	Tags     []string            `json:"tags"`
}

type SharedCollectionShowcase struct {
	ShareID        string                  `json:"shareId"`
	Name           string                  `json:"name"`
	Description    string                  `json:"description"`
	AllowedTypes   []catalog.MediaType     `json:"allowedTypes"`
	ItemCount      int                     `json:"itemCount"`
	CompletedCount int                     `json:"completedCount"`
	AverageRating  *float64                `json:"averageRating"`
	RatedCount     int                     `json:"ratedCount"`
	TypeCounts     CollectionTypeCounts    `json:"typeCounts"`
	PreviewItems   []CollectionPreviewItem `json:"previewItems"`
	Items          []SharedCollectionItem  `json:"items"`
	Truncated      bool                    `json:"truncated"`
	SharedAt       time.Time               `json:"sharedAt"`
	UpdatedAt      time.Time               `json:"updatedAt"`
}

type ShareResult struct {
	Collection Collection               `json:"collection"`
	Showcase   SharedCollectionShowcase `json:"showcase"`
}

type Collection struct {
	ID           string                  `json:"id"`
	Name         string                  `json:"name"`
	Description  string                  `json:"description"`
	Status       CollectionStatus        `json:"status"`
	AllowedTypes []catalog.MediaType     `json:"allowedTypes"`
	ItemCount    int                     `json:"itemCount"`
	PreviewItems []CollectionPreviewItem `json:"previewItems"`
	ShareID      *string                 `json:"shareId"`
	SharedAt     *time.Time              `json:"sharedAt"`
	CreatedAt    time.Time               `json:"createdAt"`
	UpdatedAt    time.Time               `json:"updatedAt"`
}

type ListParams struct {
	Status string // "", "all", "active", "archived"
	Limit  int
	Cursor string
}

type ListResult struct {
	Items      []Collection `json:"items"`
	NextCursor *string      `json:"nextCursor"`
}

type CreateInput struct {
	Name         string
	Description  string
	AllowedTypes []catalog.MediaType
}

type UpdateInput struct {
	Name         httpapi.Optional[string]
	Description  httpapi.Optional[string]
	Status       httpapi.Optional[CollectionStatus]
	AllowedTypes httpapi.Optional[[]catalog.MediaType]
}

type CollectionMemberItem struct {
	ID            string                `json:"id"`
	Type          catalog.MediaType     `json:"type"`
	Title         string                `json:"title"`
	Subtitle      *string               `json:"subtitle"`
	CoverURL      *string               `json:"coverUrl"`
	Status        catalog.MediaStatus   `json:"status"`
	Rating        *int                  `json:"rating"`
	Tags          []string              `json:"tags"`
	CollectionIDs []string              `json:"collectionIds"`
	Notes         string                `json:"notes"`
	BookDetails   *catalog.BookDetails  `json:"bookDetails"`
	MediaDetails  *catalog.MediaDetails `json:"mediaDetails"`
	CreatedAt     time.Time             `json:"createdAt"`
	UpdatedAt     time.Time             `json:"updatedAt"`
}

type ListItemsParams struct {
	Type   *catalog.MediaType
	Status *catalog.MediaStatus
	Limit  int
	Cursor string
}

type ListItemsResult struct {
	Collection Collection             `json:"collection"`
	Items      []CollectionMemberItem `json:"items"`
	NextCursor *string                `json:"nextCursor"`
}

type MembershipResult struct {
	Collection    Collection `json:"collection"`
	ItemID        string     `json:"itemId"`
	CollectionIDs []string   `json:"collectionIds"`
}

func cloneStringPtr(v *string) *string {
	if v == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*v)
	if trimmed == "" {
		return nil
	}
	copied := trimmed
	return &copied
}

func cloneIntPtr(v *int) *int {
	if v == nil {
		return nil
	}
	copied := *v
	return &copied
}

func cloneFloatPtr(v *float64) *float64 {
	if v == nil {
		return nil
	}
	copied := *v
	return &copied
}

func cloneTimePtr(v *time.Time) *time.Time {
	if v == nil || v.IsZero() {
		return nil
	}
	copied := v.UTC().Truncate(time.Microsecond)
	return &copied
}

func normalizePreviewItems(items []CollectionPreviewItem) []CollectionPreviewItem {
	if len(items) == 0 {
		return []CollectionPreviewItem{}
	}
	seen := make(map[string]struct{}, len(items))
	out := make([]CollectionPreviewItem, 0, min(MaxPreviewItems, len(items)))
	for _, item := range items {
		id := strings.TrimSpace(item.ID)
		if id == "" || !IsValidMediaType(item.Type) {
			continue
		}
		if _, exists := seen[id]; exists {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, CollectionPreviewItem{
			ID:       id,
			Type:     item.Type,
			Title:    strings.TrimSpace(item.Title),
			CoverURL: cloneStringPtr(item.CoverURL),
		})
		if len(out) >= MaxPreviewItems {
			break
		}
	}
	return out
}

func prependPreviewItem(existing []CollectionPreviewItem, next CollectionPreviewItem) []CollectionPreviewItem {
	combined := make([]CollectionPreviewItem, 0, len(existing)+1)
	combined = append(combined, next)
	combined = append(combined, existing...)
	return normalizePreviewItems(combined)
}

func removePreviewItem(existing []CollectionPreviewItem, itemID string) []CollectionPreviewItem {
	target := strings.TrimSpace(itemID)
	if len(existing) == 0 {
		return []CollectionPreviewItem{}
	}
	filtered := make([]CollectionPreviewItem, 0, len(existing))
	for _, item := range existing {
		if strings.TrimSpace(item.ID) == target {
			continue
		}
		filtered = append(filtered, item)
	}
	return normalizePreviewItems(filtered)
}

func previewItemsFromMembers(members []CollectionMemberItem) []CollectionPreviewItem {
	if len(members) == 0 {
		return []CollectionPreviewItem{}
	}
	previews := make([]CollectionPreviewItem, 0, min(MaxPreviewItems, len(members)))
	for _, m := range members {
		previews = append(previews, CollectionPreviewItem{
			ID:       m.ID,
			Type:     m.Type,
			Title:    m.Title,
			CoverURL: cloneStringPtr(m.CoverURL),
		})
		if len(previews) >= MaxPreviewItems {
			break
		}
	}
	return normalizePreviewItems(previews)
}

func buildShowcaseFromMembers(
	shareID string,
	col Collection,
	members []CollectionMemberItem,
	sharedAt time.Time,
	updatedAt time.Time,
) SharedCollectionShowcase {
	capped := members
	truncated := len(members) > MaxSharedItems
	if len(capped) > MaxSharedItems {
		capped = capped[:MaxSharedItems]
	}

	items := make([]SharedCollectionItem, 0, len(capped))
	var counts CollectionTypeCounts
	completedCount := 0
	ratedCount := 0
	ratingSum := 0

	for _, member := range capped {
		tags := slices.Clone(member.Tags)
		if tags == nil {
			tags = []string{}
		}
		items = append(items, SharedCollectionItem{
			ID:       member.ID,
			Type:     member.Type,
			Title:    member.Title,
			Subtitle: cloneStringPtr(member.Subtitle),
			CoverURL: cloneStringPtr(member.CoverURL),
			Status:   member.Status,
			Rating:   cloneIntPtr(member.Rating),
			Tags:     tags,
		})

		switch member.Type {
		case catalog.MediaTypeBook:
			counts.Book++
		case catalog.MediaTypeMovie:
			counts.Movie++
		case catalog.MediaTypeSeries:
			counts.Series++
		case catalog.MediaTypeMusic:
			counts.Music++
		}
		if member.Status == catalog.StatusCompleted {
			completedCount++
		}
		if member.Rating != nil && *member.Rating >= 1 && *member.Rating <= 5 {
			ratedCount++
			ratingSum += *member.Rating
		}
	}

	var averageRating *float64
	if ratedCount > 0 {
		avg := math.Round((float64(ratingSum)/float64(ratedCount))*10) / 10
		averageRating = &avg
	}

	allowed := slices.Clone(col.AllowedTypes)
	if allowed == nil {
		allowed = []catalog.MediaType{}
	}

	itemCount := col.ItemCount
	if len(items) > itemCount {
		itemCount = len(items)
	}
	if col.ItemCount > len(items) {
		truncated = true
	}

	return SharedCollectionShowcase{
		ShareID:        strings.TrimSpace(shareID),
		Name:           col.Name,
		Description:    col.Description,
		AllowedTypes:   allowed,
		ItemCount:      itemCount,
		CompletedCount: completedCount,
		AverageRating:  averageRating,
		RatedCount:     ratedCount,
		TypeCounts:     counts,
		PreviewItems:   previewItemsFromMembers(capped),
		Items:          items,
		Truncated:      truncated,
		SharedAt:       sharedAt.UTC().Truncate(time.Microsecond),
		UpdatedAt:      updatedAt.UTC().Truncate(time.Microsecond),
	}
}

func cloneShowcase(sc SharedCollectionShowcase) SharedCollectionShowcase {
	allowed := slices.Clone(sc.AllowedTypes)
	if allowed == nil {
		allowed = []catalog.MediaType{}
	}
	previews := normalizePreviewItems(sc.PreviewItems)
	items := make([]SharedCollectionItem, 0, len(sc.Items))
	for _, it := range sc.Items {
		tags := slices.Clone(it.Tags)
		if tags == nil {
			tags = []string{}
		}
		items = append(items, SharedCollectionItem{
			ID:       it.ID,
			Type:     it.Type,
			Title:    it.Title,
			Subtitle: cloneStringPtr(it.Subtitle),
			CoverURL: cloneStringPtr(it.CoverURL),
			Status:   it.Status,
			Rating:   cloneIntPtr(it.Rating),
			Tags:     tags,
		})
	}
	return SharedCollectionShowcase{
		ShareID:        sc.ShareID,
		Name:           sc.Name,
		Description:    sc.Description,
		AllowedTypes:   allowed,
		ItemCount:      sc.ItemCount,
		CompletedCount: sc.CompletedCount,
		AverageRating:  cloneFloatPtr(sc.AverageRating),
		RatedCount:     sc.RatedCount,
		TypeCounts:     sc.TypeCounts,
		PreviewItems:   previews,
		Items:          items,
		Truncated:      sc.Truncated,
		SharedAt:       sc.SharedAt.UTC().Truncate(time.Microsecond),
		UpdatedAt:      sc.UpdatedAt.UTC().Truncate(time.Microsecond),
	}
}

func generateShareToken() (string, error) {
	var buf [18]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf[:]), nil
}
