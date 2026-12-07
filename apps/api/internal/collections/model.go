package collections

import (
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

const MaxItemCollections = 30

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

type Collection struct {
	ID           string              `json:"id"`
	Name         string              `json:"name"`
	Description  string              `json:"description"`
	Status       CollectionStatus    `json:"status"`
	AllowedTypes []catalog.MediaType `json:"allowedTypes"`
	ItemCount    int                 `json:"itemCount"`
	CreatedAt    time.Time           `json:"createdAt"`
	UpdatedAt    time.Time           `json:"updatedAt"`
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
