package catalog

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultTMDBBaseURL      = "https://api.themoviedb.org/3"
	defaultCinemetaBaseURL  = "https://v3-cinemeta.strem.io"
	defaultIMDbBaseURL      = "https://v3.sg.media-imdb.com"
	defaultITunesBaseURL    = "https://itunes.apple.com"
	defaultTVMazeBaseURL    = "https://api.tvmaze.com"
	mediaSearchCacheTTL     = 10 * time.Minute
	mediaDiscoverCacheTTL   = 15 * time.Minute
	mediaDiscoverStaleTTL   = 2 * time.Hour
	mediaSearchMaxCache     = 400
	discoverFetchLimit      = 20
	movieMetaCacheTTL       = 30 * time.Minute
	movieMetaMaxCache       = 500
	tmdbPosterImageBasePath = "https://image.tmdb.org/t/p/w500"
)

var (
	blockHTMLTagRe  = regexp.MustCompile(`(?i)</?(?:p|br|div|li|h[1-6])\b[^>]*>`)
	anyHTMLTagRe    = regexp.MustCompile(`<[^>]+>`)
	whitespaceRunRe = regexp.MustCompile(`\s+`)
	releaseYearRe   = regexp.MustCompile(`^(\d{4})`)
	artworkSizeRe   = regexp.MustCompile(`(?i)/\d+x\d+bb\.`)
	runtimeHourRe   = regexp.MustCompile(`(?i)(\d+)\s*h(?:\s*(\d+)\s*m)?`)
	runtimeMinRe    = regexp.MustCompile(`(\d+)`)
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

// MediaSearchSuggestion represents normalized metadata returned by external movie or series APIs.
type MediaSearchSuggestion struct {
	ID             string    `json:"id"`
	Type           MediaType `json:"type"`
	Kind           string    `json:"kind"`
	Source         string    `json:"source"`
	Title          string    `json:"title"`
	OriginalTitle  *string   `json:"originalTitle,omitempty"`
	Creator        *string   `json:"creator"`
	ReleaseYear    *int      `json:"releaseYear"`
	RuntimeMinutes *int      `json:"runtimeMinutes"`
	TotalEpisodes  *int      `json:"totalEpisodes"`
	Genres         []string  `json:"genres"`
	Description    *string   `json:"description"`
	CoverURL       *string   `json:"coverUrl"`
	ExternalRating *float64  `json:"externalRating"`
}

// MediaSearcher queries external catalogs (TMDB, Cinemeta, IMDb, iTunes, TVMaze) and returns normalized suggestions.
type MediaSearcher interface {
	Search(ctx context.Context, mediaType MediaType, query string, limit int) ([]MediaSearchSuggestion, error)
	Discover(ctx context.Context, mediaType MediaType, limit int) ([]MediaSearchSuggestion, error)
}

// ExternalMediaProvidersConfig allows overriding provider URLs and keys (primarily for tests).
type ExternalMediaProvidersConfig struct {
	TMDBBaseURL     string
	TMDBAPIKey      string
	CinemetaBaseURL string
	WikidataBaseURL string
	IMDbBaseURL     string
	ITunesBaseURL   string
	TVMazeBaseURL   string
}

type cachedMediaSearchEntry struct {
	items      []MediaSearchSuggestion
	insertedAt time.Time
	expiresAt  time.Time
	staleUntil time.Time
}

type cachedMovieMeta struct {
	item       MediaSearchSuggestion
	insertedAt time.Time
	expiresAt  time.Time
}

// ExternalMediaClient queries TMDB, Cinemeta, IMDb, iTunes, and TVMaze APIs with an in-memory TTL cache.
type ExternalMediaClient struct {
	tmdbBaseURL     string
	tmdbAPIKey      string
	cinemetaBaseURL string
	wikidataBaseURL string
	imdbBaseURL     string
	itunesBaseURL   string
	tvmazeBaseURL   string
	httpClient      *http.Client

	mu               sync.Mutex
	cache            map[string]cachedMediaSearchEntry
	metaCache        map[string]cachedMovieMeta
	wikidataCache    map[string]wikidataTitleEntry
	providerCooldown map[string]time.Time
	inFlight         map[string]*mediaCatalogFlight
	providerSlots    chan struct{}
}

// NewExternalMediaClient builds a client targeting public zero-key APIs (iTunes, TVMaze).
func NewExternalMediaClient() *ExternalMediaClient {
	return NewExternalMediaClientWithTMDB("")
}

// NewExternalMediaClientWithTMDB builds a client using TMDB when apiKey is set and falling back to zero-key APIs.
func NewExternalMediaClientWithTMDB(tmdbAPIKey string) *ExternalMediaClient {
	return NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		TMDBAPIKey: tmdbAPIKey,
	}, &http.Client{
		Timeout: 8 * time.Second,
	})
}

// NewExternalMediaClientWithConfig allows injecting custom iTunes and TVMaze base URLs (preserved for tests).
func NewExternalMediaClientWithConfig(itunesBaseURL, tvmazeBaseURL string, httpClient *http.Client) *ExternalMediaClient {
	client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		ITunesBaseURL: itunesBaseURL,
		TVMazeBaseURL: tvmazeBaseURL,
	}, httpClient)
	client.cinemetaBaseURL = ""
	client.wikidataBaseURL = ""
	return client
}

// NewExternalMediaClientWithProviders allows injecting all provider URLs, TMDB API key, and http.Client.
func NewExternalMediaClientWithProviders(cfg ExternalMediaProvidersConfig, httpClient *http.Client) *ExternalMediaClient {
	tmdbBaseURL := strings.TrimSpace(cfg.TMDBBaseURL)
	if tmdbBaseURL == "" {
		tmdbBaseURL = defaultTMDBBaseURL
	}
	cinemetaBaseURL := strings.TrimSpace(cfg.CinemetaBaseURL)
	if cinemetaBaseURL == "" {
		cinemetaBaseURL = defaultCinemetaBaseURL
	}
	wikidataBaseURL := strings.TrimSpace(cfg.WikidataBaseURL)
	if wikidataBaseURL == "" && strings.TrimSpace(cfg.CinemetaBaseURL) == "" {
		wikidataBaseURL = defaultWikidataBaseURL
	}
	imdbBaseURL := strings.TrimSpace(cfg.IMDbBaseURL)
	if imdbBaseURL == "" {
		imdbBaseURL = defaultIMDbBaseURL
	}
	itunesBaseURL := strings.TrimSpace(cfg.ITunesBaseURL)
	if itunesBaseURL == "" {
		itunesBaseURL = defaultITunesBaseURL
	}
	tvmazeBaseURL := strings.TrimSpace(cfg.TVMazeBaseURL)
	if tvmazeBaseURL == "" {
		tvmazeBaseURL = defaultTVMazeBaseURL
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 8 * time.Second}
	}

	return &ExternalMediaClient{
		tmdbBaseURL:      strings.TrimRight(tmdbBaseURL, "/"),
		tmdbAPIKey:       strings.TrimSpace(cfg.TMDBAPIKey),
		cinemetaBaseURL:  strings.TrimRight(cinemetaBaseURL, "/"),
		wikidataBaseURL:  strings.TrimRight(wikidataBaseURL, "/"),
		imdbBaseURL:      strings.TrimRight(imdbBaseURL, "/"),
		itunesBaseURL:    strings.TrimRight(itunesBaseURL, "/"),
		tvmazeBaseURL:    strings.TrimRight(tvmazeBaseURL, "/"),
		httpClient:       httpClient,
		cache:            make(map[string]cachedMediaSearchEntry),
		metaCache:        make(map[string]cachedMovieMeta),
		wikidataCache:    make(map[string]wikidataTitleEntry),
		providerCooldown: make(map[string]time.Time),
		inFlight:         make(map[string]*mediaCatalogFlight),
		providerSlots:    make(chan struct{}, mediaProviderConcurrency),
	}
}

// setCached requires c.mu to be held.
func (c *ExternalMediaClient) setCached(cacheKey string, items []MediaSearchSuggestion, ttl, staleTTL time.Duration, now time.Time) {
	if len(c.cache) >= mediaSearchMaxCache {
		for k, entry := range c.cache {
			evictAt := entry.staleUntil
			if evictAt.IsZero() {
				evictAt = entry.expiresAt
			}
			if !now.Before(evictAt) {
				delete(c.cache, k)
			}
		}
		if len(c.cache) >= mediaSearchMaxCache {
			type keyAge struct {
				key string
				at  time.Time
			}
			entries := make([]keyAge, 0, len(c.cache))
			for k, entry := range c.cache {
				entries = append(entries, keyAge{key: k, at: entry.insertedAt})
			}
			sort.Slice(entries, func(i, j int) bool {
				return entries[i].at.Before(entries[j].at)
			})
			evictCount := max(1, len(entries)/4)
			for i := 0; i < evictCount; i++ {
				delete(c.cache, entries[i].key)
			}
		}
	}
	expiresAt := now.Add(ttl)
	staleUntil := expiresAt
	if staleTTL > 0 {
		staleUntil = expiresAt.Add(staleTTL)
	}
	c.cache[cacheKey] = cachedMediaSearchEntry{
		items:      cloneMediaSuggestions(items),
		insertedAt: now,
		expiresAt:  expiresAt,
		staleUntil: staleUntil,
	}
}

func (c *ExternalMediaClient) getCachedMovieMeta(imdbID string, now time.Time) (MediaSearchSuggestion, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.metaCache[imdbID]
	if !ok || !now.Before(entry.expiresAt) {
		return MediaSearchSuggestion{}, false
	}
	return cloneMediaSuggestions([]MediaSearchSuggestion{entry.item})[0], true
}

func (c *ExternalMediaClient) setCachedMovieMeta(imdbID string, item MediaSearchSuggestion, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.metaCache == nil {
		c.metaCache = make(map[string]cachedMovieMeta)
	}
	if len(c.metaCache) >= movieMetaMaxCache {
		for k, entry := range c.metaCache {
			if !now.Before(entry.expiresAt) {
				delete(c.metaCache, k)
			}
		}
		if len(c.metaCache) >= movieMetaMaxCache {
			type keyAge struct {
				key string
				at  time.Time
			}
			entries := make([]keyAge, 0, len(c.metaCache))
			for k, entry := range c.metaCache {
				entries = append(entries, keyAge{key: k, at: entry.insertedAt})
			}
			sort.Slice(entries, func(i, j int) bool {
				return entries[i].at.Before(entries[j].at)
			})
			evictCount := max(1, len(entries)/4)
			for i := 0; i < evictCount; i++ {
				delete(c.metaCache, entries[i].key)
			}
		}
	}
	c.metaCache[imdbID] = cachedMovieMeta{
		item:       cloneMediaSuggestions([]MediaSearchSuggestion{item})[0],
		insertedAt: now,
		expiresAt:  now.Add(movieMetaCacheTTL),
	}
}

func (c *ExternalMediaClient) Search(ctx context.Context, mediaType MediaType, query string, limit int) ([]MediaSearchSuggestion, error) {
	trimmed := strings.Join(strings.Fields(query), " ")
	if trimmed == "" || !IsValidCatalogMediaType(mediaType) {
		return []MediaSearchSuggestion{}, nil
	}
	if limit < 1 {
		limit = 8
	}
	if limit > 20 {
		limit = 20
	}

	key := fmt.Sprintf("search|%s|%d|%x", mediaType, limit, sha256.Sum256([]byte(strings.ToLower(trimmed))))
	return c.lookup(ctx, key, "search", mediaType, mediaSearchCacheTTL, 0, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
		switch mediaType {
		case MediaTypeMovie:
			return c.searchMovies(ctx, trimmed, limit)
		default:
			return c.searchSeries(ctx, trimmed, limit)
		}
	})
}

func (c *ExternalMediaClient) Discover(ctx context.Context, mediaType MediaType, limit int) ([]MediaSearchSuggestion, error) {
	if !IsValidCatalogMediaType(mediaType) {
		return []MediaSearchSuggestion{}, nil
	}
	if limit < 1 {
		limit = 12
	}
	if limit > discoverFetchLimit {
		limit = discoverFetchLimit
	}

	key := fmt.Sprintf("discover|%s", mediaType)
	items, err := c.lookup(ctx, key, "discover", mediaType, mediaDiscoverCacheTTL, mediaDiscoverStaleTTL, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
		switch mediaType {
		case MediaTypeMovie:
			return c.discoverMovies(ctx, discoverFetchLimit)
		default:
			return c.discoverSeries(ctx, discoverFetchLimit)
		}
	})
	if err != nil {
		return nil, err
	}
	if len(items) > limit {
		return items[:limit], nil
	}
	return items, nil
}

func (c *ExternalMediaClient) discoverMovies(ctx context.Context, limit int) ([]MediaSearchSuggestion, error) {
	var providers []mediaCatalogLookup
	if c.tmdbAPIKey != "" {
		providers = append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, meta, err := c.fetchTMDBMoviesWithMeta(ctx, "/trending/movie/week", url.Values{"language": {"pt-BR"}, "region": {"BR"}}, discoverFetchLimit)
			if err != nil {
				return nil, err
			}
			return rankDiscoverMedia(items, meta, time.Now().Year(), limit), nil
		})
	}
	if c.cinemetaBaseURL != "" {
		providers = append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, err := c.fetchCinemetaCatalog(ctx, "/catalog/movie/top.json", MediaTypeMovie, discoverFetchLimit)
			if err != nil {
				return nil, err
			}
			localized := c.localizeIMDbSuggestionsPTBR(ctx, items, "")
			return rankDiscoverMedia(localized, nil, time.Now().Year(), limit), nil
		})
	}
	return lookupMediaProviders(ctx, append(providers,
		func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			return c.fetchITunes(ctx, "movie", "movie", "BR", "a", limit, normalizeITunesMovie)
		},
		func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			return c.fetchITunes(ctx, "movie", "movie", "US", "the", limit, normalizeITunesMovie)
		},
	)...)
}

func (c *ExternalMediaClient) searchMovies(ctx context.Context, query string, limit int) ([]MediaSearchSuggestion, error) {
	var providers []mediaCatalogLookup
	if c.tmdbAPIKey != "" {
		providers = append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, meta, err := c.fetchTMDBMoviesWithMeta(ctx, "/search/movie", tmdbSearchParams(query), discoverFetchLimit)
			if err != nil {
				return nil, err
			}
			return rankAndFilterMediaSearch(items, meta, query, limit), nil
		})
	}
	if c.cinemetaBaseURL != "" {
		providers = append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, err := c.fetchCinemetaCatalog(ctx, "/catalog/movie/top/search="+url.PathEscape(query)+".json", MediaTypeMovie, limit)
			if err != nil {
				return nil, err
			}
			var enriched []MediaSearchSuggestion
			var localized []MediaSearchSuggestion
			var wg sync.WaitGroup
			wg.Add(2)
			go func() {
				defer wg.Done()
				enriched = c.enrichCinemetaItems(ctx, items, MediaTypeMovie)
			}()
			go func() {
				defer wg.Done()
				localized = c.localizeIMDbSuggestionsPTBR(ctx, items, query)
			}()
			wg.Wait()
			for i := range enriched {
				if i < len(localized) && localized[i].OriginalTitle != nil {
					enriched[i].Title = localized[i].Title
					enriched[i].OriginalTitle = localized[i].OriginalTitle
				}
			}
			return rankAndFilterMediaSearch(enriched, nil, query, limit), nil
		})
	}
	return lookupMediaProviders(ctx, append(providers,
		func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, err := c.fetchIMDbMovieSuggestions(ctx, query, limit)
			if err != nil {
				return nil, err
			}
			localized := c.localizeIMDbSuggestionsPTBR(ctx, items, query)
			return rankAndFilterMediaSearch(localized, nil, query, limit), nil
		},
		func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			return c.fetchITunes(ctx, "movie", "movie", "BR", query, limit, normalizeITunesMovie)
		},
		func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			return c.fetchITunes(ctx, "movie", "movie", "US", query, limit, normalizeITunesMovie)
		},
	)...)
}

func tmdbSearchParams(query string) url.Values {
	return url.Values{"language": {"pt-BR"}, "region": {"BR"}, "include_adult": {"false"}, "query": {query}}
}

func (c *ExternalMediaClient) discoverSeries(ctx context.Context, limit int) ([]MediaSearchSuggestion, error) {
	var providers []mediaCatalogLookup
	if c.tmdbAPIKey != "" {
		providers = append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, meta, err := c.fetchTMDBSeriesWithMeta(ctx, "/trending/tv/week", url.Values{"language": {"pt-BR"}}, discoverFetchLimit)
			if err != nil {
				return nil, err
			}
			return rankDiscoverMedia(items, meta, time.Now().Year(), limit), nil
		})
	}
	if c.cinemetaBaseURL != "" {
		providers = append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, err := c.fetchCinemetaCatalog(ctx, "/catalog/series/top.json", MediaTypeSeries, discoverFetchLimit)
			if err != nil {
				return nil, err
			}
			localized := c.localizeIMDbSuggestionsPTBR(ctx, items, "")
			return rankDiscoverMedia(localized, nil, time.Now().Year(), limit), nil
		})
	}
	return lookupMediaProviders(ctx, append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
		return c.discoverTVMaze(ctx, limit)
	})...)
}

func (c *ExternalMediaClient) searchSeries(ctx context.Context, query string, limit int) ([]MediaSearchSuggestion, error) {
	var providers []mediaCatalogLookup
	if c.tmdbAPIKey != "" {
		providers = append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, meta, err := c.fetchTMDBSeriesWithMeta(ctx, "/search/tv", tmdbSearchParams(query), discoverFetchLimit)
			if err != nil {
				return nil, err
			}
			return rankAndFilterMediaSearch(items, meta, query, limit), nil
		})
	}
	if c.cinemetaBaseURL != "" {
		providers = append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
			items, err := c.fetchCinemetaCatalog(ctx, "/catalog/series/top/search="+url.PathEscape(query)+".json", MediaTypeSeries, limit)
			if err != nil {
				return nil, err
			}
			var enriched []MediaSearchSuggestion
			var localized []MediaSearchSuggestion
			var wg sync.WaitGroup
			wg.Add(2)
			go func() {
				defer wg.Done()
				enriched = c.enrichCinemetaItems(ctx, items, MediaTypeSeries)
			}()
			go func() {
				defer wg.Done()
				localized = c.localizeIMDbSuggestionsPTBR(ctx, items, query)
			}()
			wg.Wait()
			for i := range enriched {
				if i < len(localized) && localized[i].OriginalTitle != nil {
					enriched[i].Title = localized[i].Title
					enriched[i].OriginalTitle = localized[i].OriginalTitle
				}
			}
			return rankAndFilterMediaSearch(enriched, nil, query, limit), nil
		})
	}
	return lookupMediaProviders(ctx, append(providers, func(ctx context.Context) ([]MediaSearchSuggestion, error) {
		return c.searchTVMaze(ctx, query, limit)
	})...)
}

func (c *ExternalMediaClient) discoverTVMaze(ctx context.Context, limit int) ([]MediaSearchSuggestion, error) {
	var shows []tvMazeShow
	if err := c.fetchProviderJSON(ctx, "tvmaze", c.tvmazeBaseURL+"/shows?page=0", "", &shows); err != nil {
		return nil, err
	}

	sort.Slice(shows, func(i, j int) bool {
		if shows[i].Weight != shows[j].Weight {
			return shows[i].Weight > shows[j].Weight
		}
		var avgI, avgJ float64
		if shows[i].Rating != nil && shows[i].Rating.Average != nil {
			avgI = *shows[i].Rating.Average
		}
		if shows[j].Rating != nil && shows[j].Rating.Average != nil {
			avgJ = *shows[j].Rating.Average
		}
		return avgI > avgJ
	})

	items := make([]MediaSearchSuggestion, 0, min(limit, len(shows)))
	for i := range shows {
		if suggestion, ok := normalizeTVMazeShow(&shows[i]); ok {
			items = append(items, suggestion)
		}
		if len(items) >= limit {
			break
		}
	}
	return items, nil
}

func (c *ExternalMediaClient) searchTVMaze(ctx context.Context, query string, limit int) ([]MediaSearchSuggestion, error) {
	params := url.Values{"q": {query}}
	var payload []tvMazeSearchEntry
	if err := c.fetchProviderJSON(ctx, "tvmaze", c.tvmazeBaseURL+"/search/shows?"+params.Encode(), "", &payload); err != nil {
		return nil, err
	}

	items := make([]MediaSearchSuggestion, 0, min(limit, len(payload)))
	for _, entry := range payload {
		if entry.Show == nil {
			continue
		}
		if suggestion, ok := normalizeTVMazeShow(entry.Show); ok {
			items = append(items, suggestion)
		}
		if len(items) >= limit {
			break
		}
	}

	return items, nil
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

type tvMazeSearchEntry struct {
	Show *tvMazeShow `json:"show"`
}

type tvMazeShow struct {
	ID             int           `json:"id"`
	Name           string        `json:"name"`
	Premiered      string        `json:"premiered"`
	AverageRuntime *int          `json:"averageRuntime"`
	Runtime        *int          `json:"runtime"`
	Genres         []string      `json:"genres"`
	Summary        string        `json:"summary"`
	Weight         float64       `json:"weight"`
	Rating         *tvMazeRating `json:"rating"`
	Image          *tvMazeImage  `json:"image"`
	Network        *tvMazeOrg    `json:"network"`
	WebChannel     *tvMazeOrg    `json:"webChannel"`
}

type tvMazeRating struct {
	Average *float64 `json:"average"`
}

type tvMazeImage struct {
	Medium   string `json:"medium"`
	Original string `json:"original"`
}

type tvMazeOrg struct {
	Name string `json:"name"`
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
		CoverURL:       normalizeCinemetaPosterUrl(raw.Poster),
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

func normalizeCinemetaPosterUrl(raw string) *string {
	normalized := normalizeExternalCoverURL(raw)
	if normalized == nil {
		return nil
	}
	upgraded := strings.Replace(*normalized, "/poster/small/", "/poster/medium/", 1)
	return &upgraded
}

func normalizeTVMazeShow(show *tvMazeShow) (MediaSearchSuggestion, bool) {
	if show == nil {
		return MediaSearchSuggestion{}, false
	}
	title := strings.TrimSpace(show.Name)
	if title == "" {
		return MediaSearchSuggestion{}, false
	}

	var creator *string
	if show.Network != nil && strings.TrimSpace(show.Network.Name) != "" {
		creator = trimmedStringPtr(show.Network.Name)
	} else if show.WebChannel != nil && strings.TrimSpace(show.WebChannel.Name) != "" {
		creator = trimmedStringPtr(show.WebChannel.Name)
	}

	var runtimeMinutes *int
	if show.AverageRuntime != nil && *show.AverageRuntime > 0 {
		val := *show.AverageRuntime
		runtimeMinutes = &val
	} else if show.Runtime != nil && *show.Runtime > 0 {
		val := *show.Runtime
		runtimeMinutes = &val
	}

	var coverURL *string
	if show.Image != nil {
		coverURL = normalizeExternalCoverURL(show.Image.Original)
		if coverURL == nil {
			coverURL = normalizeExternalCoverURL(show.Image.Medium)
		}
	}

	var externalRating *float64
	if show.Rating != nil && show.Rating.Average != nil {
		externalRating = roundRating(*show.Rating.Average)
	}

	return MediaSearchSuggestion{
		ID:             fmt.Sprintf("tvmaze-show-%d", show.ID),
		Type:           MediaTypeSeries,
		Kind:           "series",
		Source:         "tvmaze",
		Title:          title,
		Creator:        creator,
		ReleaseYear:    extractReleaseYear(show.Premiered),
		RuntimeMinutes: runtimeMinutes,
		TotalEpisodes:  nil,
		Genres:         normalizeGenres(show.Genres),
		Description:    cleanMediaDescription(show.Summary),
		CoverURL:       coverURL,
		ExternalRating: externalRating,
	}, true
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

func mergeMediaSuggestions(lists [][]MediaSearchSuggestion, limit int) []MediaSearchSuggestion {
	if limit <= 0 {
		return []MediaSearchSuggestion{}
	}
	merged := make([]MediaSearchSuggestion, 0, limit)
	seen := make(map[string]struct{}, limit)

	maxLen := 0
	for _, list := range lists {
		if len(list) > maxLen {
			maxLen = len(list)
		}
	}

	for i := 0; i < maxLen && len(merged) < limit; i++ {
		for _, list := range lists {
			if i >= len(list) {
				continue
			}
			item := list[i]
			if _, exists := seen[item.ID]; exists {
				continue
			}
			seen[item.ID] = struct{}{}
			merged = append(merged, item)
			if len(merged) >= limit {
				break
			}
		}
	}

	return merged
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

func roundRating(raw float64) *float64 {
	if raw <= 0 || math.IsNaN(raw) || math.IsInf(raw, 0) {
		return nil
	}
	rounded := math.Round(raw*10) / 10
	if rounded > 10 {
		rounded = 10
	}
	return &rounded
}

func normalizeExternalCoverURL(raw string) *string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return nil
	}
	if parsed.Scheme == "http" {
		parsed.Scheme = "https"
	}
	if parsed.Scheme != "https" {
		return nil
	}
	out := parsed.String()
	return &out
}

func normalizeITunesArtworkURL(raw string) *string {
	normalized := normalizeExternalCoverURL(raw)
	if normalized == nil {
		return nil
	}
	scaled := artworkSizeRe.ReplaceAllString(*normalized, "/600x600bb.")
	return &scaled
}

func extractReleaseYear(rawDate string) *int {
	matches := releaseYearRe.FindStringSubmatch(strings.TrimSpace(rawDate))
	if len(matches) < 2 {
		return nil
	}
	year, err := strconv.Atoi(matches[1])
	if err != nil {
		return nil
	}
	return &year
}

func cleanMediaDescription(raw string) *string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	withSpaces := blockHTMLTagRe.ReplaceAllString(raw, " ")
	withoutTags := anyHTMLTagRe.ReplaceAllString(withSpaces, "")
	collapsed := strings.TrimSpace(whitespaceRunRe.ReplaceAllString(withoutTags, " "))
	if collapsed == "" {
		return nil
	}
	runes := []rune(collapsed)
	if len(runes) > 500 {
		trimmed := strings.TrimRight(string(runes[:497]), " ") + "..."
		return &trimmed
	}
	return &collapsed
}

func normalizeGenres(raw []string) []string {
	if len(raw) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, min(len(raw), 4))
	for _, g := range raw {
		trimmed := translateGenreToPT(g)
		if trimmed == "" {
			continue
		}
		if _, exists := seen[trimmed]; exists {
			continue
		}
		seen[trimmed] = struct{}{}
		out = append(out, trimmed)
		if len(out) >= 4 {
			break
		}
	}
	return out
}

func trimmedStringPtr(raw string) *string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func cloneMediaSuggestions(items []MediaSearchSuggestion) []MediaSearchSuggestion {
	cloned := make([]MediaSearchSuggestion, len(items))
	for i, item := range items {
		cloned[i] = item
		cloned[i].OriginalTitle = cloneStringPtr(item.OriginalTitle)
		cloned[i].Genres = append([]string{}, item.Genres...)
	}
	return cloned
}
