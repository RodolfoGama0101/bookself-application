package catalog

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

const (
	defaultWikidataBaseURL = "https://query.wikidata.org"
	wikidataTimeout        = 5 * time.Second
	wikidataCacheTTL       = 24 * time.Hour
	wikidataMissCacheTTL   = 6 * time.Hour
	wikidataMaxCache       = 1000
	wikidataUserAgent      = "BookselfAPI/1.0 (https://github.com/RodolfoGama0101/bookself-application)"
)

var (
	imdbIDRe         = regexp.MustCompile(`^tt[0-9]{5,12}$`)
	trailingDigitsRe = regexp.MustCompile(`\s+\d+$`)
	disambigSuffixRe = regexp.MustCompile(`\s*\([^)]*(?:filme|film|série|serie|series|tv|minissérie|miniserie|documentário|documentario)[^)]*\)\s*$`)
)

// englishGenreNamesPT maps common English genre names from Cinemeta, IMDb, iTunes, and TVMaze to PT-BR.
var englishGenreNamesPT = map[string]string{
	"action":             "Ação",
	"action & adventure": "Ação e Aventura",
	"adventure":          "Aventura",
	"animation":          "Animação",
	"anime":              "Anime",
	"biography":          "Biografia",
	"children":           "Infantil",
	"comedy":             "Comédia",
	"crime":              "Crime",
	"documentary":        "Documentário",
	"drama":              "Drama",
	"espionage":          "Espionagem",
	"family":             "Família",
	"fantasy":            "Fantasia",
	"film-noir":          "Noir",
	"food":               "Gastronomia",
	"history":            "História",
	"horror":             "Terror",
	"independent":        "Independente",
	"kids":               "Infantil",
	"kids & family":      "Infantil e Família",
	"legal":              "Jurídico",
	"medical":            "Médico",
	"music":              "Música",
	"musical":            "Musical",
	"mystery":            "Mistério",
	"nature":             "Natureza",
	"reality":            "Reality",
	"reality-tv":         "Reality",
	"romance":            "Romance",
	"sci-fi":             "Ficção científica",
	"sci-fi & fantasy":   "Ficção científica e Fantasia",
	"science fiction":    "Ficção científica",
	"science-fiction":    "Ficção científica",
	"short":              "Curta-metragem",
	"soap":               "Novela",
	"sport":              "Esporte",
	"sports":             "Esporte",
	"supernatural":       "Sobrenatural",
	"suspense":           "Suspense",
	"talk":               "Talk show",
	"talk-show":          "Talk show",
	"thriller":           "Suspense",
	"travel":             "Viagem",
	"war":                "Guerra",
	"war & politics":     "Guerra e Política",
	"western":            "Faroeste",
}

func translateGenreToPT(genre string) string {
	trimmed := strings.TrimSpace(genre)
	if trimmed == "" {
		return ""
	}
	if translated, ok := englishGenreNamesPT[strings.ToLower(trimmed)]; ok {
		return translated
	}
	return trimmed
}

type wikidataTitleEntry struct {
	labelPTBR  []string
	altPTBR    []string
	labelPT    []string
	altPT      []string
	insertedAt time.Time
	expiresAt  time.Time
}

type wikidataSPARQLResponse struct {
	Results struct {
		Bindings []struct {
			IMDb      *wikidataBindingValue `json:"imdb"`
			LabelPTBR *wikidataBindingValue `json:"labelPTBR"`
			LabelPT   *wikidataBindingValue `json:"labelPT"`
			AltPTBR   *wikidataBindingValue `json:"altPTBR"`
			AltPT     *wikidataBindingValue `json:"altPT"`
		} `json:"bindings"`
	} `json:"results"`
}

type wikidataBindingValue struct {
	Value string `json:"value"`
}

func extractIMDbID(item MediaSearchSuggestion) string {
	for _, prefix := range []string{"cinemeta-", "imdb-"} {
		if strings.HasPrefix(item.ID, prefix) {
			raw := strings.TrimPrefix(item.ID, prefix)
			if imdbIDRe.MatchString(raw) {
				return raw
			}
		}
	}
	return ""
}

func normalizeForTitleMatch(raw string) string {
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

func appendUniqueTrimmed(slice []string, value string) []string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return slice
	}
	// Skip Wikipedia-style disambiguation suffixes like "The Bear (series de TV)".
	if disambigSuffixRe.MatchString(strings.ToLower(trimmed)) {
		return slice
	}
	for _, existing := range slice {
		if strings.EqualFold(existing, trimmed) {
			return slice
		}
	}
	return append(slice, trimmed)
}

func (e wikidataTitleEntry) isEmpty() bool {
	return len(e.labelPTBR) == 0 && len(e.altPTBR) == 0 && len(e.labelPT) == 0 && len(e.altPT) == 0
}

func (e wikidataTitleEntry) clone() wikidataTitleEntry {
	return wikidataTitleEntry{
		labelPTBR:  append([]string(nil), e.labelPTBR...),
		altPTBR:    append([]string(nil), e.altPTBR...),
		labelPT:    append([]string(nil), e.labelPT...),
		altPT:      append([]string(nil), e.altPT...),
		insertedAt: e.insertedAt,
		expiresAt:  e.expiresAt,
	}
}

func pickBestPTBRTitle(entry wikidataTitleEntry, originalTitle, query string) string {
	// 1. Direct pt-BR label is always the highest quality source.
	if len(entry.labelPTBR) > 0 {
		return entry.labelPTBR[0]
	}

	normQuery := normalizeForTitleMatch(query)
	normOrig := normalizeForTitleMatch(originalTitle)

	// 2. Score pt-BR altLabels when rdfs:label in pt-BR is absent.
	if best := pickBestCandidate(entry.altPTBR, normOrig, normQuery); best != "" {
		return best
	}

	// 3. Fallback to generic pt label (if different or only option).
	if best := pickBestCandidate(entry.labelPT, normOrig, normQuery); best != "" {
		return best
	}

	// 4. Fallback to generic pt altLabels.
	return pickBestCandidate(entry.altPT, normOrig, normQuery)
}

func pickBestCandidate(candidates []string, normOrig, normQuery string) string {
	if len(candidates) == 0 {
		return ""
	}
	if len(candidates) == 1 {
		return candidates[0]
	}

	queryTokens := strings.Fields(normQuery)
	best := candidates[0]
	bestScore := -1000

	for _, cand := range candidates {
		normCand := normalizeForTitleMatch(cand)
		score := 0
		if normCand != "" && normCand != normOrig {
			score += 20
		}
		if len(queryTokens) > 0 {
			matched := 0
			for _, tok := range queryTokens {
				if strings.Contains(normCand, tok) {
					matched++
				}
			}
			score += matched * 15
		}
		if strings.Contains(cand, ":") {
			score += 8
		}
		if trailingDigitsRe.MatchString(cand) {
			score -= 10
		}
		if strings.Contains(cand, " - Parte ") {
			score -= 4
		}
		if score > bestScore {
			bestScore = score
			best = cand
		}
	}
	return best
}

func (c *ExternalMediaClient) getCachedWikidataTitle(imdbID string, now time.Time) (wikidataTitleEntry, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.wikidataCache == nil {
		return wikidataTitleEntry{}, false
	}
	entry, ok := c.wikidataCache[imdbID]
	if !ok || !now.Before(entry.expiresAt) {
		return wikidataTitleEntry{}, false
	}
	return entry.clone(), true
}

func (c *ExternalMediaClient) setCachedWikidataTitles(entries map[string]wikidataTitleEntry, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.wikidataCache == nil {
		c.wikidataCache = make(map[string]wikidataTitleEntry)
	}
	if len(c.wikidataCache)+len(entries) >= wikidataMaxCache {
		for k, entry := range c.wikidataCache {
			if !now.Before(entry.expiresAt) {
				delete(c.wikidataCache, k)
			}
		}
		if len(c.wikidataCache)+len(entries) >= wikidataMaxCache {
			type keyAge struct {
				key string
				at  time.Time
			}
			ages := make([]keyAge, 0, len(c.wikidataCache))
			for k, entry := range c.wikidataCache {
				ages = append(ages, keyAge{key: k, at: entry.insertedAt})
			}
			sort.Slice(ages, func(i, j int) bool {
				return ages[i].at.Before(ages[j].at)
			})
			evictCount := max(1, len(ages)/4)
			for i := 0; i < evictCount; i++ {
				delete(c.wikidataCache, ages[i].key)
			}
		}
	}
	for id, entry := range entries {
		ttl := wikidataCacheTTL
		if entry.isEmpty() {
			ttl = wikidataMissCacheTTL
		}
		entry.insertedAt = now
		entry.expiresAt = now.Add(ttl)
		c.wikidataCache[id] = entry
	}
}

func (c *ExternalMediaClient) localizeIMDbSuggestionsPTBR(ctx context.Context, items []MediaSearchSuggestion, query string) []MediaSearchSuggestion {
	if c.wikidataBaseURL == "" || len(items) == 0 {
		return items
	}

	now := time.Now()
	resolved := make(map[string]wikidataTitleEntry, len(items))
	missing := make([]string, 0, len(items))
	seenMissing := make(map[string]struct{}, len(items))

	for _, item := range items {
		imdbID := extractIMDbID(item)
		if imdbID == "" {
			continue
		}
		if cached, ok := c.getCachedWikidataTitle(imdbID, now); ok {
			resolved[imdbID] = cached
			continue
		}
		if _, exists := seenMissing[imdbID]; !exists {
			seenMissing[imdbID] = struct{}{}
			missing = append(missing, imdbID)
		}
	}

	if len(missing) > 0 {
		fetched := c.fetchWikidataTitles(ctx, missing)
		if len(fetched) > 0 {
			for id, entry := range fetched {
				resolved[id] = entry
			}
			c.setCachedWikidataTitles(fetched, time.Now())
		}
	}

	out := cloneMediaSuggestions(items)
	for i := range out {
		imdbID := extractIMDbID(out[i])
		if imdbID == "" {
			continue
		}
		entry, ok := resolved[imdbID]
		if !ok || entry.isEmpty() {
			continue
		}
		localized := pickBestPTBRTitle(entry, out[i].Title, query)
		if localized == "" {
			continue
		}
		if !strings.EqualFold(localized, out[i].Title) {
			original := out[i].Title
			out[i].OriginalTitle = &original
			out[i].Title = localized
		}
	}
	return out
}

func (c *ExternalMediaClient) fetchWikidataTitles(ctx context.Context, imdbIDs []string) map[string]wikidataTitleEntry {
	if len(imdbIDs) == 0 {
		return nil
	}
	if len(imdbIDs) > 20 {
		imdbIDs = imdbIDs[:20]
	}

	quoted := make([]string, 0, len(imdbIDs))
	for _, id := range imdbIDs {
		if imdbIDRe.MatchString(id) {
			quoted = append(quoted, `"`+id+`"`)
		}
	}
	if len(quoted) == 0 {
		return nil
	}

	sparql := fmt.Sprintf(
		`SELECT ?imdb ?labelPTBR ?labelPT ?altPTBR ?altPT WHERE { `+
			`VALUES ?imdb { %s } `+
			`?item wdt:P345 ?imdb . `+
			`OPTIONAL { ?item rdfs:label ?labelPTBR . FILTER(LANG(?labelPTBR) = "pt-br") } `+
			`OPTIONAL { ?item rdfs:label ?labelPT . FILTER(LANG(?labelPT) = "pt") } `+
			`OPTIONAL { ?item skos:altLabel ?altPTBR . FILTER(LANG(?altPTBR) = "pt-br") } `+
			`OPTIONAL { ?item skos:altLabel ?altPT . FILTER(LANG(?altPT) = "pt") } `+
			`}`,
		strings.Join(quoted, " "),
	)

	reqCtx, cancel := context.WithTimeout(ctx, wikidataTimeout)
	defer cancel()

	reqURL := c.wikidataBaseURL + "/sparql?format=json&query=" + url.QueryEscape(sparql)
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, reqURL, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("User-Agent", wikidataUserAgent)
	req.Header.Set("Accept", "application/sparql-results+json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil
	}

	var payload wikidataSPARQLResponse
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil
	}

	results := make(map[string]wikidataTitleEntry, len(imdbIDs))
	for _, id := range imdbIDs {
		results[id] = wikidataTitleEntry{}
	}

	for _, row := range payload.Results.Bindings {
		if row.IMDb == nil {
			continue
		}
		imdbID := strings.TrimSpace(row.IMDb.Value)
		if !imdbIDRe.MatchString(imdbID) {
			continue
		}
		entry := results[imdbID]
		if row.LabelPTBR != nil {
			entry.labelPTBR = appendUniqueTrimmed(entry.labelPTBR, row.LabelPTBR.Value)
		}
		if row.AltPTBR != nil {
			entry.altPTBR = appendUniqueTrimmed(entry.altPTBR, row.AltPTBR.Value)
		}
		if row.LabelPT != nil {
			entry.labelPT = appendUniqueTrimmed(entry.labelPT, row.LabelPT.Value)
		}
		if row.AltPT != nil {
			entry.altPT = appendUniqueTrimmed(entry.altPT, row.AltPT.Value)
		}
		results[imdbID] = entry
	}
	return results
}
