package books

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

const (
	defaultGoogleBooksBaseURL    = "https://www.googleapis.com/books/v1"
	defaultOpenLibraryBaseURL    = "https://openlibrary.org"
	openLibrarySearchFields      = "key,title,subtitle,author_name,publisher,first_publish_year,number_of_pages_median,isbn,cover_i,subject,language,first_sentence"
	googleBooksCacheTTL          = 10 * time.Minute
	googleBooksMaxCacheItems     = 400
	googleBooksRateLimitCooldown = 60 * time.Second
	bookProviderTimeout          = 3 * time.Second
	bookLookupTimeout            = 8 * time.Second
	bookMaxInFlight              = 64
)

var errGoogleBooksRateLimited = errors.New("google books rate limited (429)")

var (
	blockHTMLTagRe  = regexp.MustCompile(`(?i)</?(?:p|br|div|li|h[1-6])\b[^>]*>`)
	anyHTMLTagRe    = regexp.MustCompile(`<[^>]+>`)
	whitespaceRunRe = regexp.MustCompile(`\s+`)
	publishYearRe   = regexp.MustCompile(`^(\d{4})`)
)

// GoogleBookSuggestion represents normalized book metadata returned by Google Books.
type GoogleBookSuggestion struct {
	ID            string   `json:"id"`
	Title         string   `json:"title"`
	Subtitle      *string  `json:"subtitle"`
	Author        string   `json:"author"`
	Authors       []string `json:"authors"`
	Publisher     *string  `json:"publisher"`
	PublishedDate *string  `json:"publishedDate"`
	PublishYear   *int     `json:"publishYear"`
	TotalPages    *int     `json:"totalPages"`
	ISBN          *string  `json:"isbn"`
	Categories    []string `json:"categories"`
	Description   *string  `json:"description"`
	CoverURL      *string  `json:"coverUrl"`
	Language      *string  `json:"language"`
}

// BookSearcher queries external book catalogs and returns normalized suggestions.
type BookSearcher interface {
	Search(ctx context.Context, query string, limit int) ([]GoogleBookSuggestion, error)
}

type cachedSearchEntry struct {
	items      []GoogleBookSuggestion
	insertedAt time.Time
	expiresAt  time.Time
}

type bookSearchFlight struct {
	done    chan struct{}
	cancel  context.CancelFunc
	waiters int
	items   []GoogleBookSuggestion
	err     error
}

// GoogleBooksClient queries Google Books Volumes API (falling back to Open Library) with an in-memory TTL cache.
type GoogleBooksClient struct {
	baseURL            string
	openLibraryBaseURL string
	apiKey             string
	httpClient         *http.Client

	mu                  sync.RWMutex
	cache               map[string]cachedSearchEntry
	inFlight            map[string]*bookSearchFlight
	googleCooldownUntil time.Time
}

// NewGoogleBooksClient builds a GoogleBooksClient targeting public Google Books and Open Library APIs.
func NewGoogleBooksClient(apiKey string) *GoogleBooksClient {
	return NewGoogleBooksClientWithConfig("", apiKey, &http.Client{
		Timeout: 8 * time.Second,
	})
}

// NewGoogleBooksClientWithConfig allows injecting a custom baseURL and http.Client (primarily for tests).
// When baseURL is empty, both Google Books and Open Library public endpoints are enabled.
func NewGoogleBooksClientWithConfig(baseURL, apiKey string, httpClient *http.Client) *GoogleBooksClient {
	openLibraryURL := ""
	if strings.TrimSpace(baseURL) == "" {
		baseURL = defaultGoogleBooksBaseURL
		openLibraryURL = defaultOpenLibraryBaseURL
	}
	return NewGoogleBooksClientWithProviders(baseURL, openLibraryURL, apiKey, httpClient)
}

// NewGoogleBooksClientWithProviders allows injecting both Google Books and Open Library URLs (primarily for tests).
func NewGoogleBooksClientWithProviders(baseURL, openLibraryBaseURL, apiKey string, httpClient *http.Client) *GoogleBooksClient {
	if strings.TrimSpace(baseURL) == "" {
		baseURL = defaultGoogleBooksBaseURL
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 8 * time.Second}
	}
	return &GoogleBooksClient{
		baseURL:            strings.TrimRight(baseURL, "/"),
		openLibraryBaseURL: strings.TrimRight(strings.TrimSpace(openLibraryBaseURL), "/"),
		apiKey:             strings.TrimSpace(apiKey),
		httpClient:         httpClient,
		cache:              make(map[string]cachedSearchEntry),
		inFlight:           make(map[string]*bookSearchFlight),
	}
}

func (c *GoogleBooksClient) Search(ctx context.Context, query string, limit int) ([]GoogleBookSuggestion, error) {
	trimmed := strings.Join(strings.Fields(query), " ")
	if trimmed == "" {
		return []GoogleBookSuggestion{}, nil
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if limit < 1 {
		limit = 8
	}
	if limit > 20 {
		limit = 20
	}

	cacheKey := strings.ToLower(trimmed) + "|" + strconv.Itoa(limit)
	now := time.Now()

	c.mu.Lock()
	if c.inFlight == nil {
		c.inFlight = make(map[string]*bookSearchFlight)
	}
	if entry, ok := c.cache[cacheKey]; ok && now.Before(entry.expiresAt) {
		cloned := cloneSuggestions(entry.items)
		c.mu.Unlock()
		return cloned, nil
	}
	flight, joined := c.inFlight[cacheKey]
	if !joined {
		if len(c.inFlight) >= bookMaxInFlight {
			c.mu.Unlock()
			return nil, errors.New("book catalog concurrency limit reached")
		}
		lookupCtx, cancel := context.WithTimeout(context.Background(), bookLookupTimeout)
		flight = &bookSearchFlight{done: make(chan struct{}), cancel: cancel}
		c.inFlight[cacheKey] = flight
		go c.completeSearch(lookupCtx, cacheKey, trimmed, limit, flight)
	}
	flight.waiters++
	c.mu.Unlock()

	select {
	case <-flight.done:
		return cloneSuggestions(flight.items), flight.err
	case <-ctx.Done():
		c.mu.Lock()
		flight.waiters--
		if flight.waiters == 0 && c.inFlight[cacheKey] == flight {
			delete(c.inFlight, cacheKey)
			flight.cancel()
		}
		c.mu.Unlock()
		return nil, ctx.Err()
	}
}

func (c *GoogleBooksClient) completeSearch(ctx context.Context, cacheKey, trimmed string, limit int, flight *bookSearchFlight) {
	defer flight.cancel()
	items, shouldCache, err := c.executeSearch(ctx, trimmed, limit)
	c.mu.Lock()
	if c.inFlight[cacheKey] == flight {
		if err == nil && shouldCache {
			c.storeCacheLocked(cacheKey, items, time.Now())
		}
		delete(c.inFlight, cacheKey)
	}
	flight.items, flight.err = items, err
	close(flight.done)
	c.mu.Unlock()
}

func (c *GoogleBooksClient) executeSearch(ctx context.Context, trimmed string, limit int) ([]GoogleBookSuggestion, bool, error) {
	now := time.Now()
	c.mu.RLock()
	inCooldown := now.Before(c.googleCooldownUntil)
	c.mu.RUnlock()

	var googleItems []GoogleBookSuggestion
	var googleErr error
	if inCooldown && c.openLibraryBaseURL != "" {
		googleErr = errGoogleBooksRateLimited
	} else {
		googleItems, googleErr = c.fetchGoogleBooks(ctx, trimmed, limit)
		if errors.Is(googleErr, errGoogleBooksRateLimited) {
			c.mu.Lock()
			c.googleCooldownUntil = time.Now().Add(googleBooksRateLimitCooldown)
			c.mu.Unlock()
		}
		if googleErr == nil && len(googleItems) > 0 {
			return googleItems, true, nil
		}
	}

	if c.openLibraryBaseURL != "" {
		openLibItems, openLibErr := c.fetchOpenLibrary(ctx, trimmed, limit)
		if openLibErr == nil {
			shouldCache := len(openLibItems) > 0 || googleErr == nil
			return openLibItems, shouldCache, nil
		}
		if googleErr == nil {
			return googleItems, true, nil
		}
		return nil, false, fmt.Errorf("search books catalog: %w", errors.Join(googleErr, openLibErr))
	}

	if googleErr != nil {
		return nil, false, googleErr
	}
	return googleItems, true, nil
}

// storeCacheLocked requires c.mu to be held.
func (c *GoogleBooksClient) storeCacheLocked(cacheKey string, items []GoogleBookSuggestion, now time.Time) {
	if len(c.cache) >= googleBooksMaxCacheItems {
		for k, entry := range c.cache {
			if !now.Before(entry.expiresAt) {
				delete(c.cache, k)
			}
		}
		if len(c.cache) >= googleBooksMaxCacheItems {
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
	c.cache[cacheKey] = cachedSearchEntry{
		items:      cloneSuggestions(items),
		insertedAt: now,
		expiresAt:  now.Add(googleBooksCacheTTL),
	}
}

func (c *GoogleBooksClient) fetchGoogleBooks(ctx context.Context, trimmed string, limit int) ([]GoogleBookSuggestion, error) {
	reqCtx, cancel := context.WithTimeout(ctx, bookProviderTimeout)
	defer cancel()

	params := url.Values{}
	params.Set("q", trimmed)
	params.Set("maxResults", strconv.Itoa(limit))
	params.Set("printType", "books")
	params.Set(
		"fields",
		"items(id,volumeInfo(title,subtitle,authors,publisher,publishedDate,description,industryIdentifiers,pageCount,categories,imageLinks,language))",
	)
	if c.apiKey != "" {
		params.Set("key", c.apiKey)
	}

	reqURL := c.baseURL + "/volumes?" + params.Encode()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, reqURL, nil)
	if err != nil {
		return nil, fmt.Errorf("build google books request: %w", err)
	}
	req.Header.Set("User-Agent", "BookselfAPI/1.0")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("request google books: %s", httpapi.SanitizeURLError(err))
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests {
		return nil, errGoogleBooksRateLimited
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("google books returned status %d", resp.StatusCode)
	}

	var payload googleBooksAPIResponse
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode google books response: %w", err)
	}

	return normalizeGoogleBooksPayload(payload), nil
}

func (c *GoogleBooksClient) fetchOpenLibrary(ctx context.Context, trimmed string, limit int) ([]GoogleBookSuggestion, error) {
	reqCtx, cancel := context.WithTimeout(ctx, bookProviderTimeout)
	defer cancel()

	params := url.Values{}
	params.Set("q", trimmed)
	params.Set("limit", strconv.Itoa(limit))
	params.Set("fields", openLibrarySearchFields)

	reqURL := c.openLibraryBaseURL + "/search.json?" + params.Encode()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, reqURL, nil)
	if err != nil {
		return nil, fmt.Errorf("build open library request: %w", err)
	}
	req.Header.Set("User-Agent", "BookselfAPI/1.0")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("request open library: %s", httpapi.SanitizeURLError(err))
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("open library returned status %d", resp.StatusCode)
	}

	var payload openLibraryAPIResponse
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode open library response: %w", err)
	}

	isbnRaw, _ := strings.CutPrefix(strings.ToLower(trimmed), "isbn:")
	preferredISBN, _ := normalizeISBN(isbnRaw)

	return normalizeOpenLibraryPayload(payload, preferredISBN), nil
}

type googleBooksAPIResponse struct {
	Items []googleBooksVolume `json:"items"`
}

type googleBooksVolume struct {
	ID         string                 `json:"id"`
	VolumeInfo *googleBooksVolumeInfo `json:"volumeInfo"`
}

type googleBooksVolumeInfo struct {
	Title               string                          `json:"title"`
	Subtitle            string                          `json:"subtitle"`
	Authors             []string                        `json:"authors"`
	Publisher           string                          `json:"publisher"`
	PublishedDate       string                          `json:"publishedDate"`
	Description         string                          `json:"description"`
	PageCount           int                             `json:"pageCount"`
	Categories          []string                        `json:"categories"`
	Language            string                          `json:"language"`
	IndustryIdentifiers []googleBooksIndustryIdentifier `json:"industryIdentifiers"`
	ImageLinks          *googleBooksImageLinks          `json:"imageLinks"`
}

type googleBooksIndustryIdentifier struct {
	Type       string `json:"type"`
	Identifier string `json:"identifier"`
}

type googleBooksImageLinks struct {
	SmallThumbnail string `json:"smallThumbnail"`
	Thumbnail      string `json:"thumbnail"`
	Small          string `json:"small"`
	Medium         string `json:"medium"`
}

type openLibraryAPIResponse struct {
	Docs []openLibraryDoc `json:"docs"`
}

type openLibraryDoc struct {
	Key                 string          `json:"key"`
	Title               string          `json:"title"`
	Subtitle            string          `json:"subtitle"`
	AuthorName          []string        `json:"author_name"`
	Publisher           []string        `json:"publisher"`
	FirstPublishYear    int             `json:"first_publish_year"`
	PublishDate         []string        `json:"publish_date"`
	NumberOfPagesMedian int             `json:"number_of_pages_median"`
	ISBN                []string        `json:"isbn"`
	CoverI              int             `json:"cover_i"`
	Subject             []string        `json:"subject"`
	Language            []string        `json:"language"`
	FirstSentence       json.RawMessage `json:"first_sentence"`
}

func normalizeAuthors(raw []string) (string, []string) {
	authors := make([]string, 0, len(raw))
	for _, a := range raw {
		if trimmed := strings.TrimSpace(a); trimmed != "" {
			authors = append(authors, trimmed)
		}
	}
	if len(authors) == 0 {
		return "Autor desconhecido", authors
	}
	return strings.Join(authors, ", "), authors
}

func normalizeGoogleBooksPayload(payload googleBooksAPIResponse) []GoogleBookSuggestion {
	results := make([]GoogleBookSuggestion, 0, len(payload.Items))

	for _, item := range payload.Items {
		if item.VolumeInfo == nil {
			continue
		}
		info := item.VolumeInfo
		title := strings.TrimSpace(info.Title)
		if title == "" {
			continue
		}

		author, authors := normalizeAuthors(info.Authors)

		var totalPages *int
		if info.PageCount > 0 {
			pages := info.PageCount
			totalPages = &pages
		}

		results = append(results, GoogleBookSuggestion{
			ID:            item.ID,
			Title:         title,
			Subtitle:      trimmedStringPtr(info.Subtitle),
			Author:        author,
			Authors:       authors,
			Publisher:     trimmedStringPtr(info.Publisher),
			PublishedDate: trimmedStringPtr(info.PublishedDate),
			PublishYear:   extractPublishYear(info.PublishedDate),
			TotalPages:    totalPages,
			ISBN:          extractPreferredISBN(info.IndustryIdentifiers),
			Categories:    normalizeCategories(info.Categories),
			Description:   cleanBookDescription(info.Description),
			CoverURL:      pickBestGoogleBooksCover(info.ImageLinks),
			Language:      trimmedStringPtr(info.Language),
		})
	}

	return results
}

func normalizeOpenLibraryPayload(payload openLibraryAPIResponse, preferredISBN string) []GoogleBookSuggestion {
	results := make([]GoogleBookSuggestion, 0, len(payload.Docs))

	for i, doc := range payload.Docs {
		title := strings.TrimSpace(doc.Title)
		if title == "" {
			continue
		}

		id := fmt.Sprintf("ol-%d-%s", i, title)
		if trimmedKey := strings.TrimSpace(doc.Key); trimmedKey != "" {
			id = "ol:" + strings.TrimPrefix(trimmedKey, "/works/")
		}

		author, authors := normalizeAuthors(doc.AuthorName)

		var totalPages *int
		if doc.NumberOfPagesMedian > 0 {
			pages := doc.NumberOfPagesMedian
			totalPages = &pages
		}

		rawPublishDate := firstNonEmptyTrimmed(doc.PublishDate)
		var publishYear *int
		if doc.FirstPublishYear > 0 {
			y := doc.FirstPublishYear
			publishYear = &y
		} else if rawPublishDate != nil {
			publishYear = extractPublishYear(*rawPublishDate)
		}

		publishedDate := rawPublishDate
		if publishedDate == nil && publishYear != nil {
			formatted := strconv.Itoa(*publishYear)
			publishedDate = &formatted
		}

		var coverURL *string
		if doc.CoverI > 0 {
			u := fmt.Sprintf("https://covers.openlibrary.org/b/id/%d-L.jpg?default=false", doc.CoverI)
			coverURL = &u
		}

		results = append(results, GoogleBookSuggestion{
			ID:            id,
			Title:         title,
			Subtitle:      trimmedStringPtr(doc.Subtitle),
			Author:        author,
			Authors:       authors,
			Publisher:     firstNonEmptyTrimmed(doc.Publisher),
			PublishedDate: publishedDate,
			PublishYear:   publishYear,
			TotalPages:    totalPages,
			ISBN:          extractPreferredOpenLibraryISBN(doc.ISBN, preferredISBN),
			Categories:    normalizeCategories(doc.Subject),
			Description:   cleanBookDescription(extractOpenLibraryFirstSentence(doc.FirstSentence)),
			CoverURL:      coverURL,
			Language:      firstNonEmptyTrimmed(doc.Language),
		})
	}

	return results
}

func firstNonEmptyTrimmed(items []string) *string {
	for _, item := range items {
		if trimmed := strings.TrimSpace(item); trimmed != "" {
			return &trimmed
		}
	}
	return nil
}

func extractOpenLibraryFirstSentence(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var single string
	if err := json.Unmarshal(raw, &single); err == nil {
		return single
	}
	var list []string
	if err := json.Unmarshal(raw, &list); err == nil && len(list) > 0 {
		return list[0]
	}
	return ""
}

func extractPreferredOpenLibraryISBN(candidates []string, preferredISBN string) *string {
	var firstISBN13 string
	var firstISBN10 string
	var fallback string

	for _, raw := range candidates {
		val := strings.TrimSpace(raw)
		if val == "" {
			continue
		}
		if preferredISBN != "" {
			if normalized, ok := normalizeISBN(val); ok && normalized == preferredISBN {
				return &normalized
			}
		}

		compact := strings.NewReplacer("-", "", " ", "").Replace(val)
		switch {
		case len(compact) == 13 && firstISBN13 == "":
			firstISBN13 = compact
		case len(compact) == 10 && firstISBN10 == "":
			firstISBN10 = compact
		case fallback == "":
			fallback = val
		}
	}

	if firstISBN13 != "" {
		return &firstISBN13
	}
	if firstISBN10 != "" {
		return &firstISBN10
	}
	if fallback != "" {
		return &fallback
	}
	return nil
}

func pickBestGoogleBooksCover(links *googleBooksImageLinks) *string {
	if links == nil {
		return nil
	}

	candidates := []string{
		links.Medium,
		links.Small,
		links.Thumbnail,
		links.SmallThumbnail,
	}
	for _, raw := range candidates {
		if normalized := normalizeGoogleBooksCoverURL(raw); normalized != nil {
			return normalized
		}
	}
	return nil
}

func normalizeGoogleBooksCoverURL(raw string) *string {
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

	query := parsed.Query()
	if query.Get("edge") == "curl" {
		query.Del("edge")
		parsed.RawQuery = query.Encode()
	}

	out := parsed.String()
	return &out
}

func extractPreferredISBN(identifiers []googleBooksIndustryIdentifier) *string {
	var isbn10 string
	var fallback string

	for _, id := range identifiers {
		val := strings.TrimSpace(id.Identifier)
		if val == "" {
			continue
		}
		switch id.Type {
		case "ISBN_13":
			return &val
		case "ISBN_10":
			if isbn10 == "" {
				isbn10 = val
			}
		default:
			if fallback == "" {
				fallback = val
			}
		}
	}

	if isbn10 != "" {
		return &isbn10
	}
	if fallback != "" {
		return &fallback
	}
	return nil
}

func extractPublishYear(publishedDate string) *int {
	matches := publishYearRe.FindStringSubmatch(strings.TrimSpace(publishedDate))
	if len(matches) < 2 {
		return nil
	}
	year, err := strconv.Atoi(matches[1])
	if err != nil {
		return nil
	}
	return &year
}

func cleanBookDescription(raw string) *string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	withBlockSpaces := blockHTMLTagRe.ReplaceAllString(raw, " ")
	withoutTags := anyHTMLTagRe.ReplaceAllString(withBlockSpaces, "")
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

func normalizeCategories(raw []string) []string {
	if len(raw) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, min(len(raw), 4))
	for _, cat := range raw {
		trimmed := strings.TrimSpace(cat)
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

func cloneSuggestions(items []GoogleBookSuggestion) []GoogleBookSuggestion {
	cloned := make([]GoogleBookSuggestion, len(items))
	for i, item := range items {
		cloned[i] = item
		cloned[i].Authors = append([]string{}, item.Authors...)
		cloned[i].Categories = append([]string{}, item.Categories...)
	}
	return cloned
}
