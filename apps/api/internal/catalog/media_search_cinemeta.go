package catalog

import (
	"context"
	"encoding/json"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	runtimeHourRe = regexp.MustCompile(`(?i)(\d+)\s*h(?:\s*(\d+)\s*m)?`)
	runtimeMinRe  = regexp.MustCompile(`(\d+)`)
)

type cinemetaCatalogResponse struct {
	Metas []cinemetaItem `json:"metas"`
}

type cinemetaMetaResponse struct {
	Meta *cinemetaItem `json:"meta"`
}

type cinemetaItem struct {
	ID          string          `json:"id"`
	IMDbID      string          `json:"imdb_id"`
	Name        string          `json:"name"`
	Director    json.RawMessage `json:"director"`
	Year        json.RawMessage `json:"year"`
	ReleaseInfo string          `json:"releaseInfo"`
	Runtime     json.RawMessage `json:"runtime"`
	Genres      []string        `json:"genres"`
	Genre       []string        `json:"genre"`
	Description string          `json:"description"`
	IMDbRating  json.RawMessage `json:"imdbRating"`
	Poster      string          `json:"poster"`
}

func (c *ExternalMediaClient) fetchCinemetaCatalog(
	ctx context.Context,
	path string,
	mediaType MediaType,
	limit int,
) ([]MediaSearchSuggestion, error) {
	var payload cinemetaCatalogResponse
	if err := c.fetchProviderJSON(ctx, "cinemeta", c.cinemetaBaseURL+path, "", &payload); err != nil {
		return nil, err
	}

	items := make([]MediaSearchSuggestion, 0, min(limit, len(payload.Metas)))
	for _, raw := range payload.Metas {
		if suggestion, ok := normalizeCinemetaItem(raw, mediaType); ok {
			items = append(items, suggestion)
		}
		if len(items) >= limit {
			break
		}
	}
	return items, nil
}

func applyCinemetaMeta(target *MediaSearchSuggestion, meta MediaSearchSuggestion) {
	if target.Creator == nil && meta.Creator != nil {
		target.Creator = meta.Creator
	}
	if target.ReleaseYear == nil && meta.ReleaseYear != nil {
		target.ReleaseYear = meta.ReleaseYear
	}
	if target.RuntimeMinutes == nil && meta.RuntimeMinutes != nil {
		target.RuntimeMinutes = meta.RuntimeMinutes
	}
	if len(target.Genres) == 0 && len(meta.Genres) > 0 {
		target.Genres = append([]string{}, meta.Genres...)
	}
	if target.Description == nil && meta.Description != nil {
		target.Description = meta.Description
	}
	if target.ExternalRating == nil && meta.ExternalRating != nil {
		target.ExternalRating = meta.ExternalRating
	}
	if meta.CoverURL != nil {
		target.CoverURL = meta.CoverURL
	}
}

func isCompleteMovieSuggestion(item MediaSearchSuggestion) bool {
	return item.Creator != nil &&
		item.RuntimeMinutes != nil &&
		item.Description != nil &&
		item.ExternalRating != nil &&
		item.CoverURL != nil
}

func (c *ExternalMediaClient) enrichCinemetaItems(ctx context.Context, items []MediaSearchSuggestion, mediaType MediaType) []MediaSearchSuggestion {
	if len(items) == 0 {
		return items
	}

	enrichCtx, cancel := context.WithTimeout(ctx, 1800*time.Millisecond)
	defer cancel()

	metaKind := "movie"
	if mediaType == MediaTypeSeries {
		metaKind = "series"
	}

	enriched := cloneMediaSuggestions(items)
	now := time.Now()
	maxEnrich := min(len(enriched), 8)
	var wg sync.WaitGroup

	for i := 0; i < maxEnrich; i++ {
		imdbID := strings.TrimPrefix(enriched[i].ID, "cinemeta-")
		if !strings.HasPrefix(imdbID, "tt") {
			continue
		}
		cacheKey := metaKind + ":" + imdbID
		if cached, ok := c.getCachedMovieMeta(cacheKey, now); ok {
			applyCinemetaMeta(&enriched[i], cached)
			continue
		}
		if isCompleteMovieSuggestion(enriched[i]) {
			continue
		}

		wg.Add(1)
		go func(idx int, id, key string) {
			defer wg.Done()
			reqURL := c.cinemetaBaseURL + "/meta/" + metaKind + "/" + url.PathEscape(id) + ".json"
			var payload cinemetaMetaResponse
			if err := c.fetchProviderJSON(enrichCtx, "cinemeta", reqURL, "", &payload); err != nil || payload.Meta == nil {
				return
			}

			metaItem, ok := normalizeCinemetaItem(*payload.Meta, mediaType)
			if !ok {
				return
			}
			c.setCachedMovieMeta(key, metaItem, time.Now())
			applyCinemetaMeta(&enriched[idx], metaItem)
		}(i, imdbID, cacheKey)
	}

	wg.Wait()
	return enriched
}

func normalizeCinemetaItem(raw cinemetaItem, mediaType MediaType) (MediaSearchSuggestion, bool) {
	title := strings.TrimSpace(raw.Name)
	if title == "" {
		return MediaSearchSuggestion{}, false
	}

	rawID := strings.TrimSpace(raw.IMDbID)
	if rawID == "" {
		rawID = strings.TrimSpace(raw.ID)
	}
	if rawID == "" {
		return MediaSearchSuggestion{}, false
	}

	creator := parseFlexibleStringOrSlice(raw.Director)

	yearStr := parseFlexibleString(raw.Year)
	if yearStr == "" {
		yearStr = raw.ReleaseInfo
	}

	rawGenres := raw.Genres
	if len(rawGenres) == 0 {
		rawGenres = raw.Genre
	}

	return MediaSearchSuggestion{
		ID:             "cinemeta-" + rawID,
		Type:           mediaType,
		Kind:           string(mediaType),
		Source:         "cinemeta",
		Title:          title,
		Creator:        creator,
		ReleaseYear:    extractReleaseYear(yearStr),
		RuntimeMinutes: parseRuntimeMinutes(raw.Runtime),
		TotalEpisodes:  nil,
		Genres:         normalizeGenres(rawGenres),
		Description:    cleanMediaDescription(raw.Description),
		CoverURL:       normalizeCinemetaPosterURL(raw.Poster),
		ExternalRating: parseFlexibleRating(raw.IMDbRating),
	}, true
}

func parseFlexibleString(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return strings.TrimSpace(s)
	}
	var n float64
	if err := json.Unmarshal(raw, &n); err == nil {
		return strconv.Itoa(int(n))
	}
	return ""
}

func parseFlexibleStringOrSlice(raw json.RawMessage) *string {
	if len(raw) == 0 {
		return nil
	}
	var list []string
	if err := json.Unmarshal(raw, &list); err == nil {
		cleaned := make([]string, 0, len(list))
		for _, item := range list {
			if trimmed := strings.TrimSpace(item); trimmed != "" {
				cleaned = append(cleaned, trimmed)
			}
		}
		if len(cleaned) == 0 {
			return nil
		}
		joined := strings.Join(cleaned, ", ")
		return &joined
	}
	var single string
	if err := json.Unmarshal(raw, &single); err == nil {
		return trimmedStringPtr(single)
	}
	return nil
}

func parseFlexibleRating(raw json.RawMessage) *float64 {
	if len(raw) == 0 {
		return nil
	}
	var num float64
	if err := json.Unmarshal(raw, &num); err == nil {
		return roundRating(num)
	}
	var str string
	if err := json.Unmarshal(raw, &str); err == nil {
		if parsed, parseErr := strconv.ParseFloat(strings.TrimSpace(str), 64); parseErr == nil {
			return roundRating(parsed)
		}
	}
	return nil
}

func parseRuntimeMinutes(raw json.RawMessage) *int {
	if len(raw) == 0 {
		return nil
	}
	var num float64
	if err := json.Unmarshal(raw, &num); err == nil && num > 0 {
		mins := int(math.Round(num))
		if mins > 0 {
			return &mins
		}
		return nil
	}
	var str string
	if err := json.Unmarshal(raw, &str); err != nil {
		return nil
	}
	trimmed := strings.ToLower(strings.TrimSpace(str))
	if trimmed == "" {
		return nil
	}
	if hm := runtimeHourRe.FindStringSubmatch(trimmed); len(hm) >= 2 {
		hours, _ := strconv.Atoi(hm[1])
		mins := 0
		if len(hm) >= 3 && hm[2] != "" {
			mins, _ = strconv.Atoi(hm[2])
		}
		total := hours*60 + mins
		if total > 0 {
			return &total
		}
	}
	if m := runtimeMinRe.FindStringSubmatch(trimmed); len(m) >= 2 {
		if val, err := strconv.Atoi(m[1]); err == nil && val > 0 {
			return &val
		}
	}
	return nil
}

func normalizeCinemetaPosterURL(raw string) *string {
	normalized := normalizeExternalCoverURL(raw)
	if normalized == nil {
		return nil
	}
	upgraded := strings.Replace(*normalized, "/poster/small/", "/poster/medium/", 1)
	return &upgraded
}
