package catalog

import (
	"math"
	"sort"
	"strings"
)

var (
	mediaStopWords = map[string]struct{}{
		"o": {}, "a": {}, "os": {}, "as": {},
		"de": {}, "do": {}, "da": {}, "dos": {}, "das": {},
		"e": {}, "em": {}, "um": {}, "uma": {}, "uns": {}, "umas": {},
		"para": {}, "por": {}, "com": {}, "sem": {}, "no": {}, "na": {}, "nos": {}, "nas": {},
		"the": {}, "of": {}, "to": {}, "and": {}, "in": {}, "for": {}, "with": {},
	}
	mediaNoiseMarkers = []string{
		"making of",
		"behind the scenes",
		"minisodes",
		"special features",
		"bastidores",
	}
	numberAliasesPT = map[string][]string{
		"1":  {"um", "uma", "i"},
		"2":  {"dois", "duas", "ii"},
		"3":  {"tres", "iii"},
		"4":  {"quatro", "iv"},
		"5":  {"cinco", "v"},
		"6":  {"seis", "vi"},
		"7":  {"sete", "vii"},
		"8":  {"oito", "viii"},
		"9":  {"nove", "ix"},
		"10": {"dez", "x"},
	}
)

type mediaRankMeta struct {
	popularity float64
	voteCount  int
}

type scoredMediaItem struct {
	item        MediaSearchSuggestion
	score       float64
	origIdx     int
	hasRelevant bool
	isStrong    bool
}

func mediaSignificantTokens(normText string) []string {
	parts := strings.Fields(normText)
	out := make([]string, 0, len(parts))
	seen := make(map[string]struct{}, len(parts))
	for _, p := range parts {
		if _, stop := mediaStopWords[p]; stop {
			continue
		}
		if len(p) == 1 && (p[0] < '0' || p[0] > '9') {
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

func mediaTokenMatchesSet(token string, wordSet map[string]struct{}) bool {
	if _, ok := wordSet[token]; ok {
		return true
	}
	if aliases, ok := numberAliasesPT[token]; ok {
		for _, alias := range aliases {
			if _, found := wordSet[alias]; found {
				return true
			}
		}
	}
	return false
}

func countMediaTokenMatches(tokens []string, haystack string) int {
	if len(tokens) == 0 || haystack == "" {
		return 0
	}
	words := make(map[string]struct{})
	for _, w := range strings.Fields(haystack) {
		words[w] = struct{}{}
	}
	matched := 0
	for _, tok := range tokens {
		if mediaTokenMatchesSet(tok, words) {
			matched++
		}
	}
	return matched
}

func hasAnyMarker(normText string, markers []string) bool {
	for _, m := range markers {
		if strings.Contains(normText, m) {
			return true
		}
	}
	return false
}

// rankAndFilterMediaSearch ranks search candidates by normalized title/originalTitle relevance,
// metadata completeness, and optional popularity/vote-count signals while dropping unrelated noise.
func rankAndFilterMediaSearch(items []MediaSearchSuggestion, metaByID map[string]mediaRankMeta, query string, limit int) []MediaSearchSuggestion {
	if len(items) == 0 || limit <= 0 {
		return []MediaSearchSuggestion{}
	}

	seen := make(map[string]struct{}, len(items))
	unique := make([]MediaSearchSuggestion, 0, len(items))
	for _, item := range items {
		if item.ID != "" {
			if _, exists := seen[item.ID]; exists {
				continue
			}
			seen[item.ID] = struct{}{}
		}
		unique = append(unique, item)
	}

	queryNorm := normalizeForTitleMatch(query)
	queryTokens := mediaSignificantTokens(queryNorm)
	queryWantsExtra := hasAnyMarker(queryNorm, mediaNoiseMarkers)

	scored := make([]scoredMediaItem, len(unique))
	relevantCount := 0
	strongCount := 0

	for i, item := range unique {
		titleNorm := normalizeForTitleMatch(item.Title)
		origNorm := ""
		if item.OriginalTitle != nil {
			origNorm = normalizeForTitleMatch(*item.OriginalTitle)
		}
		combined := strings.TrimSpace(titleNorm + " " + origNorm)

		score := 0.0
		relevant := false
		strong := false

		// 1. Exact/prefix match on localized title or original title.
		switch {
		case queryNorm != "" && (titleNorm == queryNorm || origNorm == queryNorm):
			score += 130
			relevant = true
			strong = true
		case queryNorm != "" && (strings.HasPrefix(titleNorm, queryNorm+" ") || (origNorm != "" && strings.HasPrefix(origNorm, queryNorm+" "))):
			score += 88
			relevant = true
			strong = true
		}

		if !relevant {
			titleMatched := countMediaTokenMatches(queryTokens, titleNorm)
			origMatched := countMediaTokenMatches(queryTokens, origNorm)
			combinedMatched := countMediaTokenMatches(queryTokens, combined)
			bestSingle := max(titleMatched, origMatched)
			phraseMatch := queryNorm != "" && (strings.Contains(titleNorm, queryNorm) || (origNorm != "" && strings.Contains(origNorm, queryNorm)))

			switch {
			case phraseMatch:
				score += 80
				relevant = true
				strong = true
			case len(queryTokens) > 0 && bestSingle == len(queryTokens):
				// Only grant full boost when tokens aren't scattered across an unrelated title.
				score += 48
				relevant = true
			case len(queryTokens) > 0 && combinedMatched == len(queryTokens):
				score += 44
				relevant = true
			case len(queryTokens) == 1 && combinedMatched == 1:
				score += 65
				relevant = true
				strong = true
			case len(queryTokens) >= 2 && combinedMatched >= len(queryTokens)-1 && combinedMatched > 0:
				ratio := float64(combinedMatched) / float64(len(queryTokens))
				// Avoid false positives such as "Duna 2" matching "Férias Frustradas II" (only the digit matched).
				if nonNumericTokenMatches(queryTokens, combined) > 0 {
					score += ratio * 38
					relevant = true
				}
			}
		}

		// 2. Popularity & vote confidence (strong tie-breaker between homonyms and obscure titles).
		if meta, ok := metaByID[item.ID]; ok {
			if meta.voteCount > 0 {
				score += min(28.0, math.Log10(float64(meta.voteCount)+1)*7.5)
			}
			if meta.popularity > 0 {
				score += min(18.0, math.Log10(meta.popularity+1)*5.5)
			}
		}

		// 3. Metadata quality.
		if item.CoverURL != nil {
			score += 14
		}
		if item.Description != nil {
			score += 10
		}
		if item.ExternalRating != nil && *item.ExternalRating > 0 {
			score += 6 + min(6.0, *item.ExternalRating*0.6)
		}
		if item.ReleaseYear != nil {
			score += 3
		}

		// 4. Penalize extras/behind-the-scenes unless explicitly searched.
		if !queryWantsExtra && hasAnyMarker(combined, mediaNoiseMarkers) {
			score -= 18
		}

		scored[i] = scoredMediaItem{
			item:        item,
			score:       score,
			origIdx:     i,
			hasRelevant: relevant,
			isStrong:    strong,
		}
		if relevant {
			relevantCount++
		}
		if strong {
			strongCount++
		}
	}

	sort.SliceStable(scored, func(i, j int) bool {
		if strongCount > 0 && scored[i].isStrong != scored[j].isStrong {
			return scored[i].isStrong
		}
		if relevantCount > 0 && scored[i].hasRelevant != scored[j].hasRelevant {
			return scored[i].hasRelevant
		}
		if scored[i].score != scored[j].score {
			return scored[i].score > scored[j].score
		}
		return scored[i].origIdx < scored[j].origIdx
	})

	result := make([]MediaSearchSuggestion, 0, min(limit, len(scored)))
	for _, entry := range scored {
		if strongCount > 0 && !entry.isStrong {
			continue
		}
		if relevantCount > 0 && !entry.hasRelevant {
			continue
		}
		result = append(result, entry.item)
		if len(result) >= limit {
			break
		}
	}
	return result
}

func nonNumericTokenMatches(tokens []string, haystack string) int {
	if len(tokens) == 0 || haystack == "" {
		return 0
	}
	words := make(map[string]struct{})
	for _, w := range strings.Fields(haystack) {
		words[w] = struct{}{}
	}
	matched := 0
	for _, tok := range tokens {
		if _, isNum := numberAliasesPT[tok]; isNum {
			continue
		}
		if _, ok := words[tok]; ok {
			matched++
		}
	}
	return matched
}

// rankDiscoverMedia orders trending/popular discovery items prioritizing items
// that already have cover, Portuguese description, and rating while deduplicating IDs.
func rankDiscoverMedia(items []MediaSearchSuggestion, metaByID map[string]mediaRankMeta, maxYear int, limit int) []MediaSearchSuggestion {
	if len(items) == 0 || limit <= 0 {
		return []MediaSearchSuggestion{}
	}

	seen := make(map[string]struct{}, len(items))
	scored := make([]scoredMediaItem, 0, len(items))

	for i, item := range items {
		if item.ID != "" {
			if _, exists := seen[item.ID]; exists {
				continue
			}
			seen[item.ID] = struct{}{}
		}

		score := 0.0
		if item.CoverURL != nil {
			score += 30
		}
		if item.Description != nil {
			score += 24
		}
		if item.ExternalRating != nil && *item.ExternalRating > 0 {
			score += 18 + min(8.0, *item.ExternalRating*0.8)
		}
		if item.ReleaseYear != nil && maxYear > 0 && *item.ReleaseYear > maxYear {
			// Demote far-future unreleased titles in discovery lists.
			score -= 40
		}
		if meta, ok := metaByID[item.ID]; ok {
			if meta.voteCount > 0 {
				score += min(16.0, math.Log10(float64(meta.voteCount)+1)*4.5)
			}
			if meta.popularity > 0 {
				score += min(10.0, math.Log10(meta.popularity+1)*3.0)
			}
		}

		scored = append(scored, scoredMediaItem{
			item:    item,
			score:   score,
			origIdx: i,
		})
	}

	sort.SliceStable(scored, func(i, j int) bool {
		if scored[i].score != scored[j].score {
			return scored[i].score > scored[j].score
		}
		return scored[i].origIdx < scored[j].origIdx
	})

	result := make([]MediaSearchSuggestion, 0, min(limit, len(scored)))
	for _, entry := range scored {
		result = append(result, entry.item)
		if len(result) >= limit {
			break
		}
	}
	return result
}
