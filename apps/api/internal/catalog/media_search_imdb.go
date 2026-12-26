package catalog

import (
	"context"
	"net/url"
	"strings"
)

type imdbSuggestionResponse struct {
	D []imdbSuggestionItem `json:"d"`
}

type imdbSuggestionItem struct {
	ID  string               `json:"id"`
	L   string               `json:"l"`
	Q   string               `json:"q"`
	QID string               `json:"qid"`
	S   string               `json:"s"`
	Y   int                  `json:"y"`
	I   *imdbSuggestionImage `json:"i"`
}

type imdbSuggestionImage struct {
	ImageURL string `json:"imageUrl"`
}

func (c *ExternalMediaClient) fetchIMDbMovieSuggestions(ctx context.Context, query string, limit int) ([]MediaSearchSuggestion, error) {
	var payload imdbSuggestionResponse
	if err := c.fetchProviderJSON(ctx, "imdb", c.imdbBaseURL+"/suggestion/x/"+url.PathEscape(query)+".json", "", &payload); err != nil {
		return nil, err
	}

	items := make([]MediaSearchSuggestion, 0, min(limit, len(payload.D)))
	for _, raw := range payload.D {
		id := strings.TrimSpace(raw.ID)
		title := strings.TrimSpace(raw.L)
		if id == "" || title == "" {
			continue
		}
		if raw.QID != "movie" && raw.Q != "feature" {
			continue
		}

		var releaseYear *int
		if raw.Y > 0 {
			y := raw.Y
			releaseYear = &y
		}

		var coverURL *string
		if raw.I != nil {
			coverURL = normalizeExternalCoverURL(raw.I.ImageURL)
		}

		items = append(items, MediaSearchSuggestion{
			ID:             "imdb-" + id,
			Type:           MediaTypeMovie,
			Kind:           "movie",
			Source:         "imdb",
			Title:          title,
			Creator:        trimmedStringPtr(raw.S),
			ReleaseYear:    releaseYear,
			RuntimeMinutes: nil,
			TotalEpisodes:  nil,
			Genres:         []string{},
			Description:    nil,
			CoverURL:       coverURL,
			ExternalRating: nil,
		})
		if len(items) >= limit {
			break
		}
	}
	return items, nil
}
