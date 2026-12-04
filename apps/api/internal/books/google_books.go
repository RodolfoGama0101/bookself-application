package books

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

const (
	defaultGoogleBooksBaseURL = "https://www.googleapis.com/books/v1"
	googleBooksCacheTTL       = 10 * time.Minute
	googleBooksMaxCacheItems  = 100
)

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
	items     []GoogleBookSuggestion
	expiresAt time.Time
}

// GoogleBooksClient queries Google Books Volumes API with an in-memory TTL cache.
type GoogleBooksClient struct {
	baseURL    string
	apiKey     string
	httpClient *http.Client

	mu    sync.RWMutex
	cache map[string]cachedSearchEntry
}

// NewGoogleBooksClient builds a GoogleBooksClient targeting the public Google Books API.
func NewGoogleBooksClient(apiKey string) *GoogleBooksClient {
	return NewGoogleBooksClientWithConfig(defaultGoogleBooksBaseURL, apiKey, &http.Client{
		Timeout: 8 * time.Second,
	})
}

// NewGoogleBooksClientWithConfig allows injecting a custom baseURL and http.Client (primarily for tests).
func NewGoogleBooksClientWithConfig(baseURL, apiKey string, httpClient *http.Client) *GoogleBooksClient {
	if baseURL == "" {
		baseURL = defaultGoogleBooksBaseURL
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 8 * time.Second}
	}
	return &GoogleBooksClient{
		baseURL:    strings.TrimRight(baseURL, "/"),
		apiKey:     strings.TrimSpace(apiKey),
		httpClient: httpClient,
		cache:      make(map[string]cachedSearchEntry),
	}
}

func (c *GoogleBooksClient) Search(ctx context.Context, query string, limit int) ([]GoogleBookSuggestion, error) {
	trimmed := strings.TrimSpace(query)
	if trimmed == "" {
		return []GoogleBookSuggestion{}, nil
	}
	if limit < 1 {
		limit = 8
	}
	if limit > 20 {
		limit = 20
	}

	cacheKey := strings.ToLower(trimmed) + "|" + strconv.Itoa(limit)
	now := time.Now()

	c.mu.RLock()
	if entry, ok := c.cache[cacheKey]; ok && now.Before(entry.expiresAt) {
		cloned := cloneSuggestions(entry.items)
		c.mu.RUnlock()
		return cloned, nil
	}
	c.mu.RUnlock()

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
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, reqURL, nil)
	if err != nil {
		return nil, fmt.Errorf("build google books request: %w", err)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("request google books: %s", httpapi.SanitizeURLError(err))
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("google books returned status %d", resp.StatusCode)
	}

	var payload googleBooksAPIResponse
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode google books response: %w", err)
	}

	items := normalizeGoogleBooksPayload(payload)

	c.mu.Lock()
	if len(c.cache) >= googleBooksMaxCacheItems {
		for k, entry := range c.cache {
			if now.After(entry.expiresAt) {
				delete(c.cache, k)
			}
		}
		if len(c.cache) >= googleBooksMaxCacheItems {
			clear(c.cache)
		}
	}
	c.cache[cacheKey] = cachedSearchEntry{
		items:     cloneSuggestions(items),
		expiresAt: now.Add(googleBooksCacheTTL),
	}
	c.mu.Unlock()

	return items, nil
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

		authors := make([]string, 0, len(info.Authors))
		for _, a := range info.Authors {
			if trimmed := strings.TrimSpace(a); trimmed != "" {
				authors = append(authors, trimmed)
			}
		}
		author := "Autor desconhecido"
		if len(authors) > 0 {
			author = strings.Join(authors, ", ")
		}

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
