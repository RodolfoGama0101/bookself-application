package rankings

import (
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
)

type Scope string

const (
	ScopeYear    Scope = "year"
	ScopeAllTime Scope = "all_time"

	MinYear         = 1900
	MaxYear         = 2100
	MaxNoteLength   = 280
	MaxRankingItems = 400
	TopEntriesLimit = 3
)

var (
	ErrInvalidRankingID     = errors.New("invalid ranking id")
	ErrInvalidMediaType     = errors.New("invalid ranking media type")
	ErrInvalidYear          = errors.New("invalid ranking year")
	ErrInvalidNote          = errors.New("ranking note exceeds maximum length")
	ErrInvalidOrder         = errors.New("invalid ranking order")
	ErrItemNotFound         = errors.New("media item not found")
	ErrItemTypeMismatch     = errors.New("media item type does not match ranking")
	ErrItemNotCompleted     = errors.New("only completed items can be ranked")
	ErrAlreadyRanked        = errors.New("item is already in this ranking")
	ErrEntryNotFound        = errors.New("ranking entry not found")
	ErrRankingLimitExceeded = errors.New("ranking has reached maximum supported size")
)

var rankingIDPattern = regexp.MustCompile(`^(book|movie)_(all_time|\d{4})$`)

type ParsedID struct {
	ID        string
	MediaType catalog.MediaType
	Scope     Scope
	Year      *int
}

func IsValidMediaType(mt catalog.MediaType) bool {
	return mt == catalog.MediaTypeBook || mt == catalog.MediaTypeMovie
}

func IsValidYear(year int) bool {
	return year >= MinYear && year <= MaxYear
}

func BuildRankingID(mediaType catalog.MediaType, scope Scope, year *int) (string, error) {
	if !IsValidMediaType(mediaType) {
		return "", ErrInvalidMediaType
	}
	if scope == ScopeAllTime {
		return fmt.Sprintf("%s_all_time", mediaType), nil
	}
	if scope != ScopeYear || year == nil || !IsValidYear(*year) {
		return "", ErrInvalidYear
	}
	return fmt.Sprintf("%s_%d", mediaType, *year), nil
}

func ParseRankingID(raw string) (ParsedID, error) {
	trimmed := strings.TrimSpace(raw)
	matches := rankingIDPattern.FindStringSubmatch(trimmed)
	if len(matches) != 3 {
		return ParsedID{}, ErrInvalidRankingID
	}
	mt := catalog.MediaType(matches[1])
	suffix := matches[2]
	if suffix == "all_time" {
		return ParsedID{
			ID:        trimmed,
			MediaType: mt,
			Scope:     ScopeAllTime,
			Year:      nil,
		}, nil
	}
	year, err := strconv.Atoi(suffix)
	if err != nil || !IsValidYear(year) {
		return ParsedID{}, ErrInvalidYear
	}
	return ParsedID{
		ID:        trimmed,
		MediaType: mt,
		Scope:     ScopeYear,
		Year:      &year,
	}, nil
}

type Entry struct {
	MediaItemID string    `json:"mediaItemId" firestore:"mediaItemId"`
	Position    int       `json:"position" firestore:"position"`
	Title       string    `json:"title" firestore:"title"`
	Creator     *string   `json:"creator" firestore:"creator"`
	CoverURL    *string   `json:"coverUrl" firestore:"coverUrl"`
	Rating      *int      `json:"rating" firestore:"rating"`
	SourceYear  *int      `json:"sourceYear" firestore:"sourceYear"`
	Note        string    `json:"note" firestore:"note"`
	AddedAt     time.Time `json:"addedAt" firestore:"addedAt"`
	UpdatedAt   time.Time `json:"updatedAt" firestore:"updatedAt"`
}

type Ranking struct {
	ID        string            `json:"id" firestore:"id"`
	MediaType catalog.MediaType `json:"mediaType" firestore:"mediaType"`
	Scope     Scope             `json:"scope" firestore:"scope"`
	Year      *int              `json:"year" firestore:"year"`
	Entries   []Entry           `json:"entries" firestore:"entries"`
	CreatedAt *time.Time        `json:"createdAt" firestore:"createdAt"`
	UpdatedAt *time.Time        `json:"updatedAt" firestore:"updatedAt"`
}

type Summary struct {
	ID         string            `json:"id"`
	MediaType  catalog.MediaType `json:"mediaType"`
	Scope      Scope             `json:"scope"`
	Year       *int              `json:"year"`
	EntryCount int               `json:"entryCount"`
	TopEntries []Entry           `json:"topEntries"`
	UpdatedAt  *time.Time        `json:"updatedAt"`
}

type AddEntryInput struct {
	MediaItemID string
	Position    *int
	Note        string
	SourceYear  *int
}

type UpdateEntryInput struct {
	Position *int
	NoteSet  bool
	Note     *string
}

type ReorderInput struct {
	OrderedMediaItemIDs []string
}

type PromoteInput struct {
	MediaItemID string
	SourceYear  int
	Position    *int
	NoteSet     bool
	Note        string
}

type ItemSnapshot struct {
	ID          string
	Type        catalog.MediaType
	Status      catalog.MediaStatus
	Title       string
	Creator     *string
	CoverURL    *string
	Rating      *int
	RankSummary *catalog.ItemRankSummary
}

func EmptyRanking(parsed ParsedID) Ranking {
	return Ranking{
		ID:        parsed.ID,
		MediaType: parsed.MediaType,
		Scope:     parsed.Scope,
		Year:      cloneIntPtr(parsed.Year),
		Entries:   []Entry{},
		CreatedAt: nil,
		UpdatedAt: nil,
	}
}

func ToSummary(r Ranking) Summary {
	topCount := min(len(r.Entries), TopEntriesLimit)
	top := make([]Entry, topCount)
	for i := 0; i < topCount; i++ {
		top[i] = cloneEntry(r.Entries[i])
	}
	return Summary{
		ID:         r.ID,
		MediaType:  r.MediaType,
		Scope:      r.Scope,
		Year:       cloneIntPtr(r.Year),
		EntryCount: len(r.Entries),
		TopEntries: top,
		UpdatedAt:  cloneTimePtr(r.UpdatedAt),
	}
}

func ValidateNote(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if utf8.RuneCountInString(trimmed) > MaxNoteLength {
		return "", ErrInvalidNote
	}
	return trimmed, nil
}

func renumberEntries(entries []Entry) {
	for i := range entries {
		entries[i].Position = i + 1
	}
}

func clampInsertIndex(pos *int, currentLen int) int {
	if pos == nil {
		return currentLen
	}
	idx := *pos - 1
	if idx < 0 {
		return 0
	}
	if idx > currentLen {
		return currentLen
	}
	return idx
}

func insertEntry(entries []Entry, entry Entry, index int) []Entry {
	if index < 0 {
		index = 0
	}
	if index > len(entries) {
		index = len(entries)
	}
	out := make([]Entry, 0, len(entries)+1)
	out = append(out, entries[:index]...)
	out = append(out, entry)
	out = append(out, entries[index:]...)
	renumberEntries(out)
	return out
}

func moveEntry(entries []Entry, fromIdx, toIdx int) []Entry {
	if fromIdx == toIdx {
		return entries
	}
	item := entries[fromIdx]
	without := make([]Entry, 0, len(entries)-1)
	without = append(without, entries[:fromIdx]...)
	without = append(without, entries[fromIdx+1:]...)
	return insertEntry(without, item, toIdx)
}

func ApplySummaryPosition(current *catalog.ItemRankSummary, parsed ParsedID, position *int) *catalog.ItemRankSummary {
	next := &catalog.ItemRankSummary{
		Years: []catalog.RankYearEntry{},
	}
	if current != nil {
		if current.AllTimePosition != nil {
			v := *current.AllTimePosition
			next.AllTimePosition = &v
		}
		for _, y := range current.Years {
			next.Years = append(next.Years, y)
		}
	}

	if parsed.Scope == ScopeAllTime {
		if position == nil {
			next.AllTimePosition = nil
		} else {
			v := *position
			next.AllTimePosition = &v
		}
	} else if parsed.Year != nil {
		targetYear := *parsed.Year
		filtered := make([]catalog.RankYearEntry, 0, len(next.Years)+1)
		for _, y := range next.Years {
			if y.Year != targetYear {
				filtered = append(filtered, y)
			}
		}
		if position != nil {
			filtered = append(filtered, catalog.RankYearEntry{
				Year:     targetYear,
				Position: *position,
			})
		}
		sort.Slice(filtered, func(i, j int) bool {
			return filtered[i].Year > filtered[j].Year
		})
		next.Years = filtered
	}

	if next.AllTimePosition == nil && len(next.Years) == 0 {
		return nil
	}
	return next
}

func RankingIDsFromSummary(mediaType catalog.MediaType, summary *catalog.ItemRankSummary) []string {
	if summary == nil || !IsValidMediaType(mediaType) {
		return nil
	}
	ids := make([]string, 0, 1+len(summary.Years))
	if summary.AllTimePosition != nil {
		if id, err := BuildRankingID(mediaType, ScopeAllTime, nil); err == nil {
			ids = append(ids, id)
		}
	}
	for _, y := range summary.Years {
		year := y.Year
		if id, err := BuildRankingID(mediaType, ScopeYear, &year); err == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

func sortSummaries(items []Summary) {
	sort.Slice(items, func(i, j int) bool {
		if items[i].Scope != items[j].Scope {
			return items[i].Scope == ScopeAllTime
		}
		if items[i].Year != nil && items[j].Year != nil {
			return *items[i].Year > *items[j].Year
		}
		return items[i].ID < items[j].ID
	})
}

func cloneIntPtr(v *int) *int {
	if v == nil {
		return nil
	}
	c := *v
	return &c
}

func cloneStrPtr(v *string) *string {
	if v == nil {
		return nil
	}
	c := *v
	return &c
}

func cloneTimePtr(v *time.Time) *time.Time {
	if v == nil {
		return nil
	}
	c := *v
	return &c
}

func cloneEntry(e Entry) Entry {
	return Entry{
		MediaItemID: e.MediaItemID,
		Position:    e.Position,
		Title:       e.Title,
		Creator:     cloneStrPtr(e.Creator),
		CoverURL:    cloneStrPtr(e.CoverURL),
		Rating:      cloneIntPtr(e.Rating),
		SourceYear:  cloneIntPtr(e.SourceYear),
		Note:        e.Note,
		AddedAt:     e.AddedAt,
		UpdatedAt:   e.UpdatedAt,
	}
}

func cloneRanking(r Ranking) Ranking {
	entries := make([]Entry, len(r.Entries))
	for i, e := range r.Entries {
		entries[i] = cloneEntry(e)
	}
	return Ranking{
		ID:        r.ID,
		MediaType: r.MediaType,
		Scope:     r.Scope,
		Year:      cloneIntPtr(r.Year),
		Entries:   entries,
		CreatedAt: cloneTimePtr(r.CreatedAt),
		UpdatedAt: cloneTimePtr(r.UpdatedAt),
	}
}
