package catalog

import "time"

type MediaType string

const (
	MediaTypeBook   MediaType = "book"
	MediaTypeMovie  MediaType = "movie"
	MediaTypeMusic  MediaType = "music"
	MediaTypeSeries MediaType = "series"
)

type MediaStatus string

const (
	StatusPlanned    MediaStatus = "planned"
	StatusInProgress MediaStatus = "in_progress"
	StatusCompleted  MediaStatus = "completed"
	StatusPaused     MediaStatus = "paused"
	StatusDropped    MediaStatus = "dropped"
)

func IsValidStatus(status MediaStatus) bool {
	switch status {
	case StatusPlanned, StatusInProgress, StatusCompleted, StatusPaused, StatusDropped:
		return true
	default:
		return false
	}
}

type BookFormat string

const (
	FormatPhysical  BookFormat = "physical"
	FormatEbook     BookFormat = "ebook"
	FormatAudiobook BookFormat = "audiobook"
)

func IsValidBookFormat(format BookFormat) bool {
	switch format {
	case FormatPhysical, FormatEbook, FormatAudiobook:
		return true
	default:
		return false
	}
}

type BookDetails struct {
	Author      string     `json:"author"`
	ISBN        *string    `json:"isbn"`
	Publisher   *string    `json:"publisher"`
	TotalPages  int        `json:"totalPages"`
	CurrentPage int        `json:"currentPage"`
	Format      BookFormat `json:"format"`
}

type BookItem struct {
	ID            string      `json:"id"`
	Type          MediaType   `json:"type"`
	Title         string      `json:"title"`
	CoverURL      *string     `json:"coverUrl"`
	Status        MediaStatus `json:"status"`
	Rating        *int        `json:"rating"`
	Tags          []string    `json:"tags"`
	CollectionIDs []string    `json:"collectionIds"`
	Notes         string      `json:"notes"`
	Details       BookDetails `json:"details"`
	StartedAt     *time.Time  `json:"startedAt"`
	FinishedAt    *time.Time  `json:"finishedAt"`
	CreatedAt     time.Time   `json:"createdAt"`
	UpdatedAt     time.Time   `json:"updatedAt"`
}
