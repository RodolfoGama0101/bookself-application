package catalog

import (
	"context"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

var artworkSizeRe = regexp.MustCompile(`(?i)/\d+x\d+bb\.`)

type itunesSearchResponse struct {
	Results []itunesSearchResult `json:"results"`
}

type itunesSearchResult struct {
	WrapperType      string  `json:"wrapperType"`
	Kind             string  `json:"kind"`
	CollectionType   string  `json:"collectionType"`
	TrackID          int64   `json:"trackId"`
	CollectionID     int64   `json:"collectionId"`
	TrackName        string  `json:"trackName"`
	CollectionName   string  `json:"collectionName"`
	ArtistName       string  `json:"artistName"`
	ReleaseDate      string  `json:"releaseDate"`
	TrackTimeMillis  float64 `json:"trackTimeMillis"`
	TrackCount       int     `json:"trackCount"`
	PrimaryGenreName string  `json:"primaryGenreName"`
	LongDescription  string  `json:"longDescription"`
	ShortDescription string  `json:"shortDescription"`
	ArtworkURL100    string  `json:"artworkUrl100"`
	ArtworkURL60     string  `json:"artworkUrl60"`
}

func (c *ExternalMediaClient) fetchITunes(
	ctx context.Context,
	media string,
	entity string,
	country string,
	query string,
	limit int,
	mapper func(itunesSearchResult, int) (MediaSearchSuggestion, bool),
) ([]MediaSearchSuggestion, error) {
	params := url.Values{}
	params.Set("term", query)
	params.Set("media", media)
	params.Set("entity", entity)
	params.Set("country", country)
	params.Set("limit", strconv.Itoa(limit))

	var payload itunesSearchResponse
	if err := c.fetchProviderJSON(ctx, "itunes", c.itunesBaseURL+"/search?"+params.Encode(), "", &payload); err != nil {
		return nil, err
	}

	items := make([]MediaSearchSuggestion, 0, len(payload.Results))
	for idx, raw := range payload.Results {
		if suggestion, ok := mapper(raw, idx); ok {
			items = append(items, suggestion)
		}
	}
	return items, nil
}

func normalizeITunesMovie(raw itunesSearchResult, idx int) (MediaSearchSuggestion, bool) {
	title := strings.TrimSpace(raw.TrackName)
	if title == "" {
		return MediaSearchSuggestion{}, false
	}

	id := fmt.Sprintf("itunes-movie-%d", idx)
	if raw.TrackID > 0 {
		id = fmt.Sprintf("itunes-movie-%d", raw.TrackID)
	}

	var runtimeMinutes *int
	if raw.TrackTimeMillis > 0 {
		mins := max(1, int(math.Round(raw.TrackTimeMillis/60000.0)))
		runtimeMinutes = &mins
	}

	desc := raw.LongDescription
	if strings.TrimSpace(desc) == "" {
		desc = raw.ShortDescription
	}

	genres := []string{}
	if g := translateGenreToPT(raw.PrimaryGenreName); g != "" {
		genres = []string{g}
	}

	cover := normalizeITunesArtworkURL(raw.ArtworkURL100)
	if cover == nil {
		cover = normalizeITunesArtworkURL(raw.ArtworkURL60)
	}

	return MediaSearchSuggestion{
		ID:             id,
		Type:           MediaTypeMovie,
		Kind:           "movie",
		Source:         "itunes",
		Title:          title,
		Creator:        trimmedStringPtr(raw.ArtistName),
		ReleaseYear:    extractReleaseYear(raw.ReleaseDate),
		RuntimeMinutes: runtimeMinutes,
		TotalEpisodes:  nil,
		Genres:         genres,
		Description:    cleanMediaDescription(desc),
		CoverURL:       cover,
		ExternalRating: nil,
	}, true
}

func normalizeITunesArtworkURL(raw string) *string {
	normalized := normalizeExternalCoverURL(raw)
	if normalized == nil {
		return nil
	}
	scaled := artworkSizeRe.ReplaceAllString(*normalized, "/600x600bb.")
	return &scaled
}
