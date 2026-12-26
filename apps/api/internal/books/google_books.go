package books

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"golang.org/x/text/unicode/norm"
)

const (
	defaultGoogleBooksBaseURL    = "https://www.googleapis.com/books/v1"
	googleBooksCacheTTL          = 10 * time.Minute
	googleBooksMaxCacheItems     = 400
	googleBooksRateLimitCooldown = 60 * time.Second
	googleBooksMaxFetchResults   = 40
	bookProviderTimeout          = 4 * time.Second
	bookLookupTimeout            = 8 * time.Second
	bookMaxInFlight              = 64
)

// ErrGoogleBooksRateLimited indicates Google Books returned HTTP 429 or is in cooldown.
var ErrGoogleBooksRateLimited = errors.New("google books rate limited (429)")

var (
	blockHTMLTagRe     = regexp.MustCompile(`(?i)</?(?:p|br|div|li|h[1-6])\b[^>]*>`)
	anyHTMLTagRe       = regexp.MustCompile(`<[^>]+>`)
	whitespaceRunRe    = regexp.MustCompile(`\s+`)
	publishYearRe      = regexp.MustCompile(`^(\d{4})`)
	parentheticalRe    = regexp.MustCompile(`\s*\([^)]*\)\s*`)
	editionSuffixWords = []string{
		"edicao de luxo",
		"edicao especial",
		"edicao comemorativa",
		"edicao de colecionador",
		"sucesso no tiktok",
		"capa dura",
		"brindes",
	}
	bundleOrGuideWords = []string{"kit", "box", "guia", "resumo", "estudo", "analise", "colecao"}
	ptStopWords        = map[string]struct{}{
		"o": {}, "a": {}, "os": {}, "as": {},
		"de": {}, "do": {}, "da": {}, "dos": {}, "das": {},
		"e": {}, "em": {}, "um": {}, "uma": {}, "uns": {}, "umas": {},
		"para": {}, "por": {}, "com": {}, "sem": {}, "no": {}, "na": {}, "nos": {}, "nas": {},
		"ao": {}, "aos": {}, "se": {}, "que": {}, "the": {}, "of": {}, "to": {}, "and": {}, "in": {},
	}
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

// GoogleBooksClient queries Google Books Volumes API with Portuguese-first ranking,
// subtitle retry, strict ISBN normalization, and an in-memory TTL cache.
type GoogleBooksClient struct {
	baseURL    string
	apiKey     string
	httpClient *http.Client

	mu                  sync.RWMutex
	cache               map[string]cachedSearchEntry
	inFlight            map[string]*bookSearchFlight
	googleCooldownUntil time.Time
}

// NewGoogleBooksClient builds a GoogleBooksClient targeting the public Google Books API.
func NewGoogleBooksClient(apiKey string) *GoogleBooksClient {
	return NewGoogleBooksClientWithConfig("", apiKey, &http.Client{
		Timeout: 8 * time.Second,
	})
}

// NewGoogleBooksClientWithConfig allows injecting a custom baseURL and http.Client (primarily for tests).
func NewGoogleBooksClientWithConfig(baseURL, apiKey string, httpClient *http.Client) *GoogleBooksClient {
	if strings.TrimSpace(baseURL) == "" {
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
		inFlight:   make(map[string]*bookSearchFlight),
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
		lookupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), bookLookupTimeout)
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

	if inCooldown {
		return nil, false, ErrGoogleBooksRateLimited
	}

	isISBNQuery := strings.HasPrefix(strings.ToLower(trimmed), "isbn:")
	fetchLimit := min(googleBooksMaxFetchResults, max(limit*3, 20))
	if isISBNQuery {
		items, err := c.fetchGoogleBooks(ctx, trimmed, limit, "")
		if err != nil {
			if errors.Is(err, ErrGoogleBooksRateLimited) {
				c.markCooldown()
			}
			return nil, false, err
		}
		ranked := rankAndDedupeBooks(items, trimmed, "", limit, true)
		return ranked, true, nil
	}

	// Step 1: search with langRestrict=pt and a wider candidate pool so ranking can pick complete BR editions.
	candidates, err := c.fetchGoogleBooks(ctx, trimmed, fetchLimit, "pt")
	if err != nil {
		if errors.Is(err, ErrGoogleBooksRateLimited) {
			c.markCooldown()
		}
		return nil, false, err
	}

	mainTitle := extractMainTitle(trimmed)
	// Step 2: if query includes a subtitle (e.g. "Quarto de Despejo: Diário de uma Favelada")
	// and the first call lacked a strong complete match, retry with just the main title.
	if mainTitle != "" && !hasStrongCompleteBookMatch(candidates, trimmed, mainTitle) {
		extra, extraErr := c.fetchGoogleBooks(ctx, mainTitle, fetchLimit, "pt")
		if extraErr == nil {
			candidates = append(candidates, extra...)
		} else if errors.Is(extraErr, ErrGoogleBooksRateLimited) {
			c.markCooldown()
		}
	}

	// Step 3: if Portuguese-restricted search returned zero candidates, fall back to unrestricted Google Books.
	if len(candidates) == 0 {
		fallbackQuery := trimmed
		unrestricted, fallbackErr := c.fetchGoogleBooks(ctx, fallbackQuery, fetchLimit, "")
		if fallbackErr != nil {
			if errors.Is(fallbackErr, ErrGoogleBooksRateLimited) {
				c.markCooldown()
			}
			return nil, false, fallbackErr
		}
		candidates = unrestricted
	}

	ranked := rankAndDedupeBooks(candidates, trimmed, mainTitle, limit, false)
	return ranked, true, nil
}

func (c *GoogleBooksClient) markCooldown() {
	c.mu.Lock()
	c.googleCooldownUntil = time.Now().Add(googleBooksRateLimitCooldown)
	c.mu.Unlock()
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

func (c *GoogleBooksClient) fetchGoogleBooks(ctx context.Context, trimmed string, maxResults int, langRestrict string) ([]GoogleBookSuggestion, error) {
	reqCtx, cancel := context.WithTimeout(ctx, bookProviderTimeout)
	defer cancel()

	params := url.Values{}
	params.Set("q", trimmed)
	params.Set("maxResults", strconv.Itoa(maxResults))
	params.Set("printType", "books")
	params.Set("orderBy", "relevance")
	if langRestrict != "" {
		params.Set("langRestrict", langRestrict)
	}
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
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode == http.StatusTooManyRequests {
		return nil, ErrGoogleBooksRateLimited
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("google books returned status %d", resp.StatusCode)
	}

	var payload googleBooksAPIResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode google books response: %w", err)
	}

	return normalizeGoogleBooksPayload(payload), nil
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
	Large          string `json:"large"`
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

func extractMainTitle(query string) string {
	for _, sep := range []string{":", " — ", " – ", " - "} {
		idx := strings.Index(query, sep)
		if idx <= 0 {
			continue
		}
		head := strings.TrimSpace(query[:idx])
		if utf8.RuneCountInString(head) >= 4 {
			return head
		}
	}
	return ""
}

func normalizeForRanking(raw string) string {
	decomposed := norm.NFD.String(strings.ToLower(strings.TrimSpace(raw)))
	var b strings.Builder
	b.Grow(len(decomposed))
	for _, r := range decomposed {
		if unicode.Is(unicode.Mn, r) {
			continue
		}
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		} else {
			b.WriteByte(' ')
		}
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

func significantTokens(normText string) []string {
	parts := strings.Fields(normText)
	out := make([]string, 0, len(parts))
	seen := make(map[string]struct{}, len(parts))
	for _, p := range parts {
		if _, stop := ptStopWords[p]; stop {
			continue
		}
		if len(p) < 2 {
			continue
		}
		if _, exists := seen[p]; exists {
			continue
		}
		seen[p] = struct{}{}
		out = append(out, p)
	}
	if len(out) == 0 && len(parts) > 0 {
		return parts
	}
	return out
}

func stripParenthetical(raw string) string {
	return strings.TrimSpace(parentheticalRe.ReplaceAllString(raw, " "))
}

func bookMatchesTitleStrongly(item GoogleBookSuggestion, fullQueryNorm, mainTitleNorm string) bool {
	titleNorm := normalizeForRanking(item.Title)
	titleNoParen := normalizeForRanking(stripParenthetical(item.Title))
	combined := titleNorm
	if item.Subtitle != nil {
		subNorm := normalizeForRanking(*item.Subtitle)
		if subNorm != "" {
			combined = strings.TrimSpace(titleNorm + " " + subNorm)
		}
	}
	if combined == fullQueryNorm || titleNorm == fullQueryNorm || titleNoParen == fullQueryNorm {
		return true
	}
	if mainTitleNorm != "" && (titleNorm == mainTitleNorm || titleNoParen == mainTitleNorm) {
		return true
	}
	return false
}

func isCompleteBookEdition(item GoogleBookSuggestion) bool {
	return item.CoverURL != nil &&
		item.TotalPages != nil && *item.TotalPages >= 40 &&
		item.Publisher != nil &&
		item.Author != "Autor desconhecido" &&
		item.ISBN != nil
}

func hasStrongCompleteBookMatch(items []GoogleBookSuggestion, fullQuery, mainTitle string) bool {
	fullQueryNorm := normalizeForRanking(fullQuery)
	mainTitleNorm := normalizeForRanking(mainTitle)
	for _, item := range items {
		if bookMatchesTitleStrongly(item, fullQueryNorm, mainTitleNorm) && isCompleteBookEdition(item) {
			return true
		}
	}
	return false
}

type scoredBook struct {
	item        GoogleBookSuggestion
	score       int
	origIdx     int
	hasRelevant bool
}

func scoreBookSuggestion(item GoogleBookSuggestion, fullQueryNorm, mainTitleNorm string, queryTokens, mainTokens []string, queryHasBundle, queryHasEdition bool) (int, bool) {
	titleNorm := normalizeForRanking(item.Title)
	titleNoParen := normalizeForRanking(stripParenthetical(item.Title))
	subtitleNorm := ""
	if item.Subtitle != nil {
		subtitleNorm = normalizeForRanking(*item.Subtitle)
	}
	combinedTitle := strings.TrimSpace(titleNorm + " " + subtitleNorm)
	authorNorm := normalizeForRanking(item.Author)
	titleAndAuthor := strings.TrimSpace(combinedTitle + " " + authorNorm)

	score := 0
	relevant := false

	// 1. Title & author relevance (dominant weight).
	switch {
	case combinedTitle == fullQueryNorm && subtitleNorm != "":
		score += 135
		relevant = true
	case titleNorm == fullQueryNorm:
		score += 125
		relevant = true
	case titleNoParen == fullQueryNorm && titleNoParen != "":
		score += 110
		relevant = true
	case mainTitleNorm != "" && titleNorm == mainTitleNorm:
		score += 115
		relevant = true
	case mainTitleNorm != "" && titleNoParen == mainTitleNorm:
		score += 100
		relevant = true
	case strings.HasPrefix(titleNorm, fullQueryNorm+" "):
		score += 85
		relevant = true
	case mainTitleNorm != "" && strings.HasPrefix(titleNorm, mainTitleNorm+" "):
		score += 80
		relevant = true
	}

	if !relevant {
		matchedTitleTokens := countTokenMatches(queryTokens, combinedTitle)
		matchedMainTokens := countTokenMatches(mainTokens, combinedTitle)
		matchedAllTokens := countTokenMatches(queryTokens, titleAndAuthor)

		switch {
		case len(mainTokens) > 0 && matchedMainTokens == len(mainTokens):
			score += 75
			relevant = true
		case len(queryTokens) > 0 && matchedTitleTokens == len(queryTokens):
			score += 70
			relevant = true
		case len(queryTokens) > 0 && matchedAllTokens == len(queryTokens):
			score += 65
			relevant = true
		case matchedAllTokens > 0:
			ratio := float64(matchedAllTokens) / float64(max(1, len(queryTokens)))
			score += int(ratio * 40)
			if len(queryTokens) == 1 || ratio >= 0.5 {
				relevant = true
			}
		}
	}

	// 2. Language preference for Brazilian users.
	if item.Language != nil {
		lang := strings.ToLower(strings.TrimSpace(*item.Language))
		switch {
		case lang == "pt-br":
			score += 25
		case lang == "pt" || strings.HasPrefix(lang, "pt-") || lang == "por":
			score += 18
		}
	}

	// 3. Valid ISBN origin boost (Brazilian prefixes 97865 / 97885).
	if item.ISBN != nil {
		isbn := *item.ISBN
		switch {
		case strings.HasPrefix(isbn, "97865") || strings.HasPrefix(isbn, "97885"):
			score += 18
		case strings.HasPrefix(isbn, "978989"):
			score += 6
		default:
			score += 8
		}
	}

	// 4. Metadata completeness (surfaces editions with cover, pages, publisher, author).
	if item.CoverURL != nil {
		score += 32
	}
	if item.TotalPages != nil {
		if *item.TotalPages >= 40 {
			score += 20
		} else {
			score += 2
		}
	}
	if item.Publisher != nil {
		score += 12
	}
	if item.Author != "Autor desconhecido" {
		score += 10
	}
	if item.Description != nil {
		score += 6
	}

	// 5. Edition age & noise penalties.
	if item.PublishYear != nil {
		y := *item.PublishYear
		switch {
		case y >= 2000:
			score += 8
		case y >= 1970:
			score += 4
		case y < 1930:
			score -= 15
		}
	}

	if !queryHasBundle {
		for _, word := range bundleOrGuideWords {
			if containsWord(titleNorm, word) {
				score -= 22
				break
			}
		}
	}

	if !queryHasEdition {
		for _, phrase := range editionSuffixWords {
			if strings.Contains(titleNorm, phrase) || strings.Contains(subtitleNorm, phrase) {
				score -= 6
				break
			}
		}
	}

	return score, relevant
}

func countTokenMatches(tokens []string, haystack string) int {
	if len(tokens) == 0 || haystack == "" {
		return 0
	}
	haystackSet := make(map[string]struct{})
	for _, w := range strings.Fields(haystack) {
		haystackSet[w] = struct{}{}
	}
	matched := 0
	for _, tok := range tokens {
		if _, ok := haystackSet[tok]; ok {
			matched++
		}
	}
	return matched
}

func containsWord(normText, word string) bool {
	for _, w := range strings.Fields(normText) {
		if w == word {
			return true
		}
	}
	return false
}

func containsAnyWord(normText string, words []string) bool {
	for _, word := range words {
		if containsWord(normText, word) {
			return true
		}
	}
	return false
}

func containsAnyPhrase(normText string, phrases []string) bool {
	for _, p := range phrases {
		if strings.Contains(normText, p) {
			return true
		}
	}
	return false
}

func rankAndDedupeBooks(items []GoogleBookSuggestion, fullQuery, mainTitle string, limit int, isISBNQuery bool) []GoogleBookSuggestion {
	if len(items) == 0 || limit <= 0 {
		return []GoogleBookSuggestion{}
	}

	// Deduplicate exact Google Books volume IDs first.
	seenIDs := make(map[string]struct{}, len(items))
	unique := make([]GoogleBookSuggestion, 0, len(items))
	for _, item := range items {
		if item.ID != "" {
			if _, exists := seenIDs[item.ID]; exists {
				continue
			}
			seenIDs[item.ID] = struct{}{}
		}
		unique = append(unique, item)
	}

	if isISBNQuery {
		if len(unique) > limit {
			return unique[:limit]
		}
		return unique
	}

	fullQueryNorm := normalizeForRanking(fullQuery)
	mainTitleNorm := normalizeForRanking(mainTitle)
	queryTokens := significantTokens(fullQueryNorm)
	mainTokens := significantTokens(mainTitleNorm)
	if len(mainTokens) == 0 {
		mainTokens = queryTokens
	}
	queryHasBundle := containsAnyWord(fullQueryNorm, bundleOrGuideWords)
	queryHasEdition := containsAnyPhrase(fullQueryNorm, editionSuffixWords)

	scored := make([]scoredBook, len(unique))
	relevantCount := 0
	for i, item := range unique {
		s, rel := scoreBookSuggestion(item, fullQueryNorm, mainTitleNorm, queryTokens, mainTokens, queryHasBundle, queryHasEdition)
		scored[i] = scoredBook{item: item, score: s, origIdx: i, hasRelevant: rel}
		if rel {
			relevantCount++
		}
	}

	sort.SliceStable(scored, func(i, j int) bool {
		if relevantCount > 0 && scored[i].hasRelevant != scored[j].hasRelevant {
			return scored[i].hasRelevant
		}
		if scored[i].score != scored[j].score {
			return scored[i].score > scored[j].score
		}
		return scored[i].origIdx < scored[j].origIdx
	})

	// Drop unrelated noise when we already have relevant matches.
	result := make([]GoogleBookSuggestion, 0, min(limit, len(scored)))
	seenISBNs := make(map[string]struct{}, limit)
	for _, entry := range scored {
		if relevantCount > 0 && !entry.hasRelevant {
			continue
		}
		if entry.item.ISBN != nil {
			if _, exists := seenISBNs[*entry.item.ISBN]; exists {
				continue
			}
			seenISBNs[*entry.item.ISBN] = struct{}{}
		}
		result = append(result, entry.item)
		if len(result) >= limit {
			break
		}
	}

	return result
}

func pickBestGoogleBooksCover(links *googleBooksImageLinks) *string {
	if links == nil {
		return nil
	}

	candidates := []string{
		links.Large,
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

// extractPreferredISBN returns only valid ISBN-13 (preferred) or normalized ISBN-10,
// ignoring internal library identifiers such as OCLC:, IND:, or VAND:.
func extractPreferredISBN(identifiers []googleBooksIndustryIdentifier) *string {
	var isbn10 string

	for _, id := range identifiers {
		val := strings.TrimSpace(id.Identifier)
		if val == "" {
			continue
		}
		switch id.Type {
		case "ISBN_13":
			if normalized, ok := normalizeISBN(val); ok {
				return &normalized
			}
		case "ISBN_10":
			if isbn10 == "" {
				if normalized, ok := normalizeISBN(val); ok {
					isbn10 = normalized
				}
			}
		}
	}

	if isbn10 != "" {
		return &isbn10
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
