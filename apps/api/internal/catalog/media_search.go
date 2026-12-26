package catalog

import (
	"context"
	"crypto/sha256"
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
)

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
