package pagination

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"golang.org/x/text/unicode/norm"
)

const (
	CursorVersion            = 1
	MaxSearchPrefixLen       = 12
	MaxSearchTokensPerDoc    = 120
	DefaultMaxPostFilterScan = 100
)

var ErrInvalidCursor = errors.New("invalid cursor")

// Cursor encodes a deterministic (updatedAt DESC, id DESC) pagination position
// bound to the normalized active filter hash.
type Cursor struct {
	V         int    `json:"v"`
	UpdatedAt int64  `json:"u"`
	ID        string `json:"id"`
	Filter    string `json:"f,omitempty"`
}

// Time returns the microsecond-aligned UTC timestamp stored in the cursor.
func (c Cursor) Time() time.Time {
	return time.Unix(0, c.UpdatedAt).UTC()
}

// FilterHash builds a short deterministic SHA-256 hex digest over length-prefixed
// filter components so cursors cannot be reused across different filters.
func FilterHash(parts ...string) string {
	h := sha256.New()
	for _, part := range parts {
		_, _ = fmt.Fprintf(h, "%d:%s|", len(part), part)
	}
	sum := h.Sum(nil)
	return hex.EncodeToString(sum[:8])
}

// EncodeCursor serializes an opaque versioned cursor token.
func EncodeCursor(updatedAt time.Time, id, filterHash string) string {
	payload := Cursor{
		V:         CursorVersion,
		UpdatedAt: updatedAt.UTC().Truncate(time.Microsecond).UnixNano(),
		ID:        id,
		Filter:    filterHash,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString(raw)
}

// DecodeCursor validates an opaque cursor and verifies it matches expectedFilterHash.
func DecodeCursor(raw, expectedFilterHash string) (Cursor, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return Cursor{}, ErrInvalidCursor
	}
	decoded, err := base64.RawURLEncoding.DecodeString(trimmed)
	if err != nil {
		return Cursor{}, ErrInvalidCursor
	}

	var cur Cursor
	dec := json.NewDecoder(bytes.NewReader(decoded))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&cur); err != nil {
		return Cursor{}, ErrInvalidCursor
	}
	var trailing any
	if err := dec.Decode(&trailing); err != io.EOF {
		return Cursor{}, ErrInvalidCursor
	}

	if cur.V != CursorVersion || cur.UpdatedAt <= 0 {
		return Cursor{}, ErrInvalidCursor
	}
	if cur.ID != strings.TrimSpace(cur.ID) || !httpapi.ValidateResourceID(cur.ID, 128) {
		return Cursor{}, ErrInvalidCursor
	}
	if cur.Filter != expectedFilterHash {
		return Cursor{}, ErrInvalidCursor
	}
	return cur, nil
}

// IsAfterCursor reports whether (updatedAt, id) strictly follows c in
// (updatedAt DESC, id DESC) order.
func IsAfterCursor(updatedAt time.Time, id string, c Cursor) bool {
	u := updatedAt.UTC().Truncate(time.Microsecond)
	cTime := c.Time()
	if u.Before(cTime) {
		return true
	}
	if u.Equal(cTime) && id < c.ID {
		return true
	}
	return false
}

// NormalizeText strips diacritics, lowercases, and folds whitespace into single spaces.
func NormalizeText(s string) string {
	return strings.Join(splitNormalizedWords(s), " ")
}

func splitNormalizedWords(s string) []string {
	decomposed := norm.NFD.String(strings.TrimSpace(s))
	var b strings.Builder
	b.Grow(len(decomposed))
	for _, r := range decomposed {
		if unicode.Is(unicode.Mn, r) {
			continue
		}
		b.WriteRune(unicode.ToLower(r))
	}

	words := strings.FieldsFunc(b.String(), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	})
	return words
}

// TokenizeQuery splits a user search query into deduplicated normalized word tokens.
func TokenizeQuery(q string) []string {
	words := splitNormalizedWords(q)
	if len(words) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(words))
	tokens := make([]string, 0, len(words))
	for _, w := range words {
		if _, ok := seen[w]; ok {
			continue
		}
		seen[w] = struct{}{}
		tokens = append(tokens, w)
	}
	return tokens
}

// BuildSearchTokens generates sorted, deduplicated word prefixes (1..MaxSearchPrefixLen)
// across fields, capped at MaxSearchTokensPerDoc to keep Firestore document writes bounded.
func BuildSearchTokens(fields ...string) []string {
	seen := make(map[string]struct{})
	for _, field := range fields {
		for _, word := range splitNormalizedWords(field) {
			runes := []rune(word)
			maxLen := len(runes)
			if maxLen > MaxSearchPrefixLen {
				maxLen = MaxSearchPrefixLen
			}
			for l := 1; l <= maxLen; l++ {
				seen[string(runes[:l])] = struct{}{}
			}
		}
	}
	if len(seen) == 0 {
		return nil
	}
	tokens := make([]string, 0, len(seen))
	for tok := range seen {
		tokens = append(tokens, tok)
	}
	slices.Sort(tokens)
	if len(tokens) > MaxSearchTokensPerDoc {
		tokens = tokens[:MaxSearchTokensPerDoc]
	}
	return tokens
}

// PrimaryIndexToken selects the longest query token (truncated to MaxSearchPrefixLen runes)
// for a Firestore array-contains query, and reports whether a single index lookup is exact.
func PrimaryIndexToken(queryTokens []string) (token string, exactSingleToken bool) {
	if len(queryTokens) == 0 {
		return "", true
	}
	best := queryTokens[0]
	bestLen := utf8.RuneCountInString(best)
	for _, tok := range queryTokens[1:] {
		n := utf8.RuneCountInString(tok)
		if n > bestLen {
			best = tok
			bestLen = n
		}
	}
	runes := []rune(best)
	truncated := len(runes) > MaxSearchPrefixLen
	if truncated {
		best = string(runes[:MaxSearchPrefixLen])
	}
	return best, len(queryTokens) == 1 && !truncated
}

// MatchesQuery reports whether every normalized query token is a prefix of at least one
// normalized word in fields.
func MatchesQuery(queryTokens []string, fields ...string) bool {
	if len(queryTokens) == 0 {
		return true
	}
	var words []string
	for _, field := range fields {
		words = append(words, splitNormalizedWords(field)...)
	}
	if len(words) == 0 {
		return false
	}
	for _, qTok := range queryTokens {
		matched := false
		for _, w := range words {
			if strings.HasPrefix(w, qTok) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}
	return true
}
