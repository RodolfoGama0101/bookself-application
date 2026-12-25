package catalog

import "time"

type MediaType string

const (
	MediaTypeBook   MediaType = "book"
	MediaTypeMovie  MediaType = "movie"
	MediaTypeSeries MediaType = "series"
)

func IsValidCatalogMediaType(mediaType MediaType) bool {
	switch mediaType {
	case MediaTypeMovie, MediaTypeSeries:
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

type RankYearEntry struct {
	Year     int `json:"year" firestore:"year"`
	Position int `json:"position" firestore:"position"`
}

type ItemRankSummary struct {
	AllTimePosition *int            `json:"allTimePosition" firestore:"allTimePosition"`
	Years           []RankYearEntry `json:"years" firestore:"years"`
}

func CloneItemRankSummary(summary *ItemRankSummary) *ItemRankSummary {
	if summary == nil {
		return nil
	}
	var allTime *int
	if summary.AllTimePosition != nil {
		v := *summary.AllTimePosition
		allTime = &v
	}
	years := make([]RankYearEntry, len(summary.Years))
	copy(years, summary.Years)
	return &ItemRankSummary{
		AllTimePosition: allTime,
		Years:           years,
	}
}

type BookItem struct {
	ID            string           `json:"id"`
	Type          MediaType        `json:"type"`
	Title         string           `json:"title"`
	CoverURL      *string          `json:"coverUrl"`
	Status        MediaStatus      `json:"status"`
	Rating        *int             `json:"rating"`
	Tags          []string         `json:"tags"`
	CollectionIDs []string         `json:"collectionIds"`
	Notes         string           `json:"notes"`
	QuotesCount   int              `json:"quotesCount"`
	RankSummary   *ItemRankSummary `json:"rankSummary,omitempty"`
	Details       BookDetails      `json:"details"`
	StartedAt     *time.Time       `json:"startedAt"`
	FinishedAt    *time.Time       `json:"finishedAt"`
	CreatedAt     time.Time        `json:"createdAt"`
	UpdatedAt     time.Time        `json:"updatedAt"`
}

type SeriesProgress struct {
	Season  int `json:"season" firestore:"season"`
	Episode int `json:"episode" firestore:"episode"`
}

func cloneSeriesProgress(progress *SeriesProgress) *SeriesProgress {
	if progress == nil {
		return nil
	}
	copy := *progress
	return &copy
}

type MediaDetails struct {
	SeriesProgress *SeriesProgress `json:"seriesProgress,omitempty"`
	OriginalTitle  *string         `json:"originalTitle,omitempty"`
	Creator        *string         `json:"creator"`
	ReleaseYear    *int            `json:"releaseYear"`
	RuntimeMinutes *int            `json:"runtimeMinutes"`
	TotalEpisodes  *int            `json:"totalEpisodes"`
	CurrentEpisode *int            `json:"currentEpisode"`
}

type ExternalMediaSource struct {
	Provider string `json:"provider" firestore:"provider"`
	ID       string `json:"id" firestore:"id"`
}

type MediaItem struct {
	ExternalSource *ExternalMediaSource `json:"externalSource,omitempty"`
	ID             string               `json:"id"`
	Type           MediaType            `json:"type"`
	Title          string               `json:"title"`
	CoverURL       *string              `json:"coverUrl"`
	Status         MediaStatus          `json:"status"`
	Rating         *int                 `json:"rating"`
	Tags           []string             `json:"tags"`
	CollectionIDs  []string             `json:"collectionIds"`
	Notes          string               `json:"notes"`
	RankSummary    *ItemRankSummary     `json:"rankSummary,omitempty"`
	Details        MediaDetails         `json:"details"`
	CreatedAt      time.Time            `json:"createdAt"`
	UpdatedAt      time.Time            `json:"updatedAt"`
}

// Summary holds aggregated per-user counters for non-book catalog media items.
type Summary struct {
	Total      int `json:"total" firestore:"total"`
	Movies     int `json:"movies" firestore:"movies"`
	Series     int `json:"series" firestore:"series"`
	Planned    int `json:"planned" firestore:"planned"`
	InProgress int `json:"inProgress" firestore:"inProgress"`
	Completed  int `json:"completed" firestore:"completed"`
}
