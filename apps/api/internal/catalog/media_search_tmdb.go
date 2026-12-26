package catalog

import (
	"context"
	"fmt"
	"net/url"
	"strings"
)

var tmdbGenreNamesPT = map[int]string{
	28:    "Ação",
	12:    "Aventura",
	16:    "Animação",
	35:    "Comédia",
	80:    "Crime",
	99:    "Documentário",
	18:    "Drama",
	10751: "Família",
	14:    "Fantasia",
	36:    "História",
	27:    "Terror",
	10402: "Música",
	9648:  "Mistério",
	10749: "Romance",
	878:   "Ficção científica",
	53:    "Suspense",
	10752: "Guerra",
	37:    "Faroeste",
	10759: "Ação e Aventura",
	10762: "Infantil",
	10764: "Reality",
	10765: "Sci-Fi e Fantasia",
	10768: "Guerra e Política",
}

type tmdbListResponse struct {
	Results []tmdbMediaItem `json:"results"`
}

type tmdbMediaItem struct {
	ID            int     `json:"id"`
	Title         string  `json:"title"`
	OriginalTitle string  `json:"original_title"`
	Name          string  `json:"name"`
	OriginalName  string  `json:"original_name"`
	ReleaseDate   string  `json:"release_date"`
	FirstAirDate  string  `json:"first_air_date"`
	Overview      string  `json:"overview"`
	PosterPath    string  `json:"poster_path"`
	GenreIDs      []int   `json:"genre_ids"`
	VoteAverage   float64 `json:"vote_average"`
	VoteCount     int     `json:"vote_count"`
	Popularity    float64 `json:"popularity"`
}

func tmdbSearchParams(query string) url.Values {
	return url.Values{"language": {"pt-BR"}, "region": {"BR"}, "include_adult": {"false"}, "query": {query}}
}

func (c *ExternalMediaClient) doTMDBRequest(ctx context.Context, path string, params url.Values) (*tmdbListResponse, error) {
	if params == nil {
		params = url.Values{}
	}
	useBearer := strings.Contains(c.tmdbAPIKey, ".") || len(c.tmdbAPIKey) > 40
	if !useBearer {
		params.Set("api_key", c.tmdbAPIKey)
	}

	reqURL := c.tmdbBaseURL + path
	if encoded := params.Encode(); encoded != "" {
		reqURL += "?" + encoded
	}

	var bearer string
	if useBearer {
		bearer = c.tmdbAPIKey
	}
	var payload tmdbListResponse
	if err := c.fetchProviderJSON(ctx, "tmdb", reqURL, bearer, &payload); err != nil {
		return nil, err
	}
	return &payload, nil
}

func (c *ExternalMediaClient) fetchTMDBMoviesWithMeta(ctx context.Context, path string, params url.Values, limit int) ([]MediaSearchSuggestion, map[string]mediaRankMeta, error) {
	payload, err := c.doTMDBRequest(ctx, path, params)
	if err != nil {
		return nil, nil, err
	}

	items := make([]MediaSearchSuggestion, 0, min(limit, len(payload.Results)))
	meta := make(map[string]mediaRankMeta, min(limit, len(payload.Results)))
	for _, raw := range payload.Results {
		origTitle := strings.TrimSpace(raw.OriginalTitle)
		title := strings.TrimSpace(raw.Title)
		if title == "" {
			title = origTitle
		}
		if title == "" {
			continue
		}
		var originalTitlePtr *string
		if origTitle != "" && !strings.EqualFold(origTitle, title) {
			originalTitlePtr = &origTitle
		}

		id := fmt.Sprintf("tmdb-movie-%d", raw.ID)
		items = append(items, MediaSearchSuggestion{
			ID:             id,
			Type:           MediaTypeMovie,
			Kind:           "movie",
			Source:         "tmdb",
			Title:          title,
			OriginalTitle:  originalTitlePtr,
			Creator:        nil,
			ReleaseYear:    extractReleaseYear(raw.ReleaseDate),
			RuntimeMinutes: nil,
			TotalEpisodes:  nil,
			Genres:         mapTMDBGenres(raw.GenreIDs),
			Description:    cleanMediaDescription(raw.Overview),
			CoverURL:       buildTMDBPosterURL(raw.PosterPath),
			ExternalRating: roundRating(raw.VoteAverage),
		})
		meta[id] = mediaRankMeta{popularity: raw.Popularity, voteCount: raw.VoteCount}
		if len(items) >= limit {
			break
		}
	}
	return items, meta, nil
}

func (c *ExternalMediaClient) fetchTMDBSeriesWithMeta(ctx context.Context, path string, params url.Values, limit int) ([]MediaSearchSuggestion, map[string]mediaRankMeta, error) {
	payload, err := c.doTMDBRequest(ctx, path, params)
	if err != nil {
		return nil, nil, err
	}

	items := make([]MediaSearchSuggestion, 0, min(limit, len(payload.Results)))
	meta := make(map[string]mediaRankMeta, min(limit, len(payload.Results)))
	for _, raw := range payload.Results {
		origName := strings.TrimSpace(raw.OriginalName)
		title := strings.TrimSpace(raw.Name)
		if title == "" {
			title = origName
		}
		if title == "" {
			continue
		}
		var originalTitlePtr *string
		if origName != "" && !strings.EqualFold(origName, title) {
			originalTitlePtr = &origName
		}

		id := fmt.Sprintf("tmdb-tv-%d", raw.ID)
		items = append(items, MediaSearchSuggestion{
			ID:             id,
			Type:           MediaTypeSeries,
			Kind:           "series",
			Source:         "tmdb",
			Title:          title,
			OriginalTitle:  originalTitlePtr,
			Creator:        nil,
			ReleaseYear:    extractReleaseYear(raw.FirstAirDate),
			RuntimeMinutes: nil,
			TotalEpisodes:  nil,
			Genres:         mapTMDBGenres(raw.GenreIDs),
			Description:    cleanMediaDescription(raw.Overview),
			CoverURL:       buildTMDBPosterURL(raw.PosterPath),
			ExternalRating: roundRating(raw.VoteAverage),
		})
		meta[id] = mediaRankMeta{popularity: raw.Popularity, voteCount: raw.VoteCount}
		if len(items) >= limit {
			break
		}
	}
	return items, meta, nil
}

func mapTMDBGenres(ids []int) []string {
	if len(ids) == 0 {
		return []string{}
	}
	names := make([]string, 0, min(len(ids), 4))
	for _, id := range ids {
		if label, ok := tmdbGenreNamesPT[id]; ok {
			names = append(names, label)
		}
		if len(names) >= 4 {
			break
		}
	}
	return normalizeGenres(names)
}

func buildTMDBPosterURL(posterPath string) *string {
	trimmed := strings.TrimSpace(posterPath)
	if trimmed == "" {
		return nil
	}
	if !strings.HasPrefix(trimmed, "/") {
		trimmed = "/" + trimmed
	}
	out := tmdbPosterImageBasePath + trimmed
	return &out
}
