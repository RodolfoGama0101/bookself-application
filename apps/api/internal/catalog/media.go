package catalog

import "time"

type MediaType string

const (
	MediaTypeBook   MediaType = "book"
	MediaTypeMovie  MediaType = "movie"
	MediaTypeMusic  MediaType = "music"
	MediaTypeSeries MediaType = "series"
)

func IsValidCatalogMediaType(mediaType MediaType) bool {
	switch mediaType {
	case MediaTypeMovie, MediaTypeSeries, MediaTypeMusic:
		return true
	default:
		return false
	}
}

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

type MediaDetails struct {
	Creator        *string `json:"creator"`
	ReleaseYear    *int    `json:"releaseYear"`
	RuntimeMinutes *int    `json:"runtimeMinutes"`
	TotalEpisodes  *int    `json:"totalEpisodes"`
	CurrentEpisode *int    `json:"currentEpisode"`
	Album          *string `json:"album"`
	TotalTracks    *int    `json:"totalTracks"`
}

type MediaItem struct {
	ID            string       `json:"id"`
	Type          MediaType    `json:"type"`
	Title         string       `json:"title"`
	CoverURL      *string      `json:"coverUrl"`
	Status        MediaStatus  `json:"status"`
	Rating        *int         `json:"rating"`
	Tags          []string     `json:"tags"`
	CollectionIDs []string     `json:"collectionIds"`
	Notes         string       `json:"notes"`
	Details       MediaDetails `json:"details"`
	CreatedAt     time.Time    `json:"createdAt"`
	UpdatedAt     time.Time    `json:"updatedAt"`
}

// Summary holds aggregated per-user counters for non-book catalog media items.
type Summary struct {
	Total      int `json:"total" firestore:"total"`
	Movies     int `json:"movies" firestore:"movies"`
	Series     int `json:"series" firestore:"series"`
	Music      int `json:"music" firestore:"music"`
	Planned    int `json:"planned" firestore:"planned"`
	InProgress int `json:"inProgress" firestore:"inProgress"`
	Completed  int `json:"completed" firestore:"completed"`
}
