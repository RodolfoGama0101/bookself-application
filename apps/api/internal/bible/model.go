package bible

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

type PlanType string

const (
	PlanTypeFree          PlanType = "free"
	PlanTypeSequential    PlanType = "sequential"
	PlanTypeChronological PlanType = "chronological"
)

func IsValidPlanType(planType PlanType) bool {
	switch planType {
	case PlanTypeFree, PlanTypeSequential, PlanTypeChronological:
		return true
	default:
		return false
	}
}

type PlanStatus string

const (
	PlanStatusActive    PlanStatus = "active"
	PlanStatusCompleted PlanStatus = "completed"
	PlanStatusArchived  PlanStatus = "archived"
)

type ReadingFrequency string

const (
	FrequencyDaily    ReadingFrequency = "daily"
	FrequencyWeekdays ReadingFrequency = "weekdays"
	FrequencyWeekends ReadingFrequency = "weekends"
	FrequencyCustom   ReadingFrequency = "custom"
)

type CatchUpPolicy string

const (
	CatchUpRecalculate  CatchUpPolicy = "recalculate"
	CatchUpKeepSchedule CatchUpPolicy = "keep_schedule"
)

const (
	DefaultChaptersPerDay = 3
	MinChaptersPerDay     = 1
	MaxChaptersPerDay     = 30
	maxBatchItems         = 66
)

var ErrInvalidSchedule = errors.New("invalid bible plan schedule")

type PlanSchedule struct {
	StartDate      string           `json:"startDate" firestore:"startDate"`
	ChaptersPerDay int              `json:"chaptersPerDay" firestore:"chaptersPerDay"`
	Frequency      ReadingFrequency `json:"frequency" firestore:"frequency"`
	DaysOfWeek     []int            `json:"daysOfWeek,omitempty" firestore:"daysOfWeek,omitempty"`
	CatchUpPolicy  CatchUpPolicy    `json:"catchUpPolicy" firestore:"catchUpPolicy"`
	PausedAt       *string          `json:"pausedAt,omitempty" firestore:"pausedAt,omitempty"`
}

type ChapterBatchItem struct {
	BookCode string `json:"bookCode"`
	Chapters []int  `json:"chapters"`
}

type Plan struct {
	ID                string           `json:"id"`
	Name              string           `json:"name"`
	Translation       string           `json:"translation"`
	PlanType          PlanType         `json:"planType"`
	Status            PlanStatus       `json:"status"`
	CompletedCount    int              `json:"completedCount"`
	CompletedChapters map[string][]int `json:"completedChapters"`
	LastRead          *ChapterPosition `json:"lastRead,omitempty"`
	Schedule          *PlanSchedule    `json:"schedule,omitempty"`
	StartedAt         time.Time        `json:"startedAt"`
	FinishedAt        *time.Time       `json:"finishedAt"`
	UpdatedAt         time.Time        `json:"updatedAt"`
}

type ChapterPosition struct {
	BookCode string    `json:"bookCode" firestore:"bookCode"`
	Chapter  int       `json:"chapter" firestore:"chapter"`
	ReadAt   time.Time `json:"readAt" firestore:"readAt"`
}

type ActivityMonth struct {
	PlanID               string         `json:"planId"`
	Month                string         `json:"month"`
	Days                 map[string]int `json:"days"`
	TotalChaptersInMonth int            `json:"totalChaptersInMonth"`
}

func isValidCivilDate(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	parsed, err := time.Parse(activityDate, trimmed)
	if err != nil {
		return "", false
	}
	if parsed.Year() < 2000 || parsed.Year() > 2100 {
		return "", false
	}
	return parsed.Format(activityDate), true
}

func ValidateAndNormalizeSchedule(s *PlanSchedule) (*PlanSchedule, error) {
	if s == nil {
		return nil, nil
	}

	startDate, ok := isValidCivilDate(s.StartDate)
	if !ok {
		return nil, fmt.Errorf("%w: startDate must be YYYY-MM-DD between 2000 and 2100", ErrInvalidSchedule)
	}
	if s.ChaptersPerDay < MinChaptersPerDay || s.ChaptersPerDay > MaxChaptersPerDay {
		return nil, fmt.Errorf("%w: chaptersPerDay must be between %d and %d", ErrInvalidSchedule, MinChaptersPerDay, MaxChaptersPerDay)
	}

	var daysOfWeek []int
	switch s.Frequency {
	case FrequencyDaily, FrequencyWeekdays, FrequencyWeekends:
		daysOfWeek = nil
	case FrequencyCustom:
		if len(s.DaysOfWeek) == 0 || len(s.DaysOfWeek) > 7 {
			return nil, fmt.Errorf("%w: daysOfWeek must contain between 1 and 7 weekdays for custom frequency", ErrInvalidSchedule)
		}
		seen := make(map[int]struct{}, len(s.DaysOfWeek))
		daysOfWeek = make([]int, 0, len(s.DaysOfWeek))
		for _, day := range s.DaysOfWeek {
			if day < 0 || day > 6 {
				return nil, fmt.Errorf("%w: daysOfWeek values must be between 0 and 6", ErrInvalidSchedule)
			}
			if _, exists := seen[day]; !exists {
				seen[day] = struct{}{}
				daysOfWeek = append(daysOfWeek, day)
			}
		}
		slices.Sort(daysOfWeek)
	default:
		return nil, fmt.Errorf("%w: invalid frequency", ErrInvalidSchedule)
	}

	switch s.CatchUpPolicy {
	case CatchUpRecalculate, CatchUpKeepSchedule:
	default:
		return nil, fmt.Errorf("%w: invalid catchUpPolicy", ErrInvalidSchedule)
	}

	var pausedAt *string
	if s.PausedAt != nil {
		trimmed := strings.TrimSpace(*s.PausedAt)
		if trimmed != "" {
			normalized, ok := isValidCivilDate(trimmed)
			if !ok {
				return nil, fmt.Errorf("%w: pausedAt must be YYYY-MM-DD between 2000 and 2100", ErrInvalidSchedule)
			}
			pausedAt = &normalized
		}
	}

	return &PlanSchedule{
		StartDate:      startDate,
		ChaptersPerDay: s.ChaptersPerDay,
		Frequency:      s.Frequency,
		DaysOfWeek:     daysOfWeek,
		CatchUpPolicy:  s.CatchUpPolicy,
		PausedAt:       pausedAt,
	}, nil
}

func DefaultSchedule(planType PlanType, localToday time.Time) *PlanSchedule {
	if planType == PlanTypeFree {
		return nil
	}
	return &PlanSchedule{
		StartDate:      localToday.Format(activityDate),
		ChaptersPerDay: DefaultChaptersPerDay,
		Frequency:      FrequencyDaily,
		CatchUpPolicy:  CatchUpRecalculate,
	}
}

func validateChapterBatchItems(items []ChapterBatchItem) error {
	if len(items) == 0 || len(items) > maxBatchItems {
		return fmt.Errorf("%w: items must contain between 1 and %d entries", ErrInvalidChapter, maxBatchItems)
	}
	totalChapters := 0
	for _, item := range items {
		if len(item.Chapters) == 0 {
			return fmt.Errorf("%w: %s chapters must not be empty", ErrInvalidChapter, item.BookCode)
		}
		totalChapters += len(item.Chapters)
		if totalChapters > maxToggleChaptersBatch {
			return fmt.Errorf("%w: total chapters must not exceed %d", ErrInvalidChapter, maxToggleChaptersBatch)
		}
		for _, ch := range item.Chapters {
			if !IsValidChapter(item.BookCode, ch) {
				return fmt.Errorf("%w: %s %d", ErrInvalidChapter, item.BookCode, ch)
			}
		}
	}
	return nil
}

func cloneSchedule(s *PlanSchedule) *PlanSchedule {
	if s == nil {
		return nil
	}
	out := *s
	if s.DaysOfWeek != nil {
		out.DaysOfWeek = slices.Clone(s.DaysOfWeek)
	}
	if s.PausedAt != nil {
		paused := *s.PausedAt
		out.PausedAt = &paused
	}
	return &out
}

func applyChapterBatch(
	completedChapters map[string][]int,
	previous *ChapterPosition,
	items []ChapterBatchItem,
	completed bool,
	now time.Time,
) (totalCount int, addedDelta int, nextLastRead *ChapterPosition) {
	modifiedBooks := make(map[string]struct{}, len(items))
	lastAddedBook := ""
	lastAddedChapter := 0

	for _, item := range items {
		modifiedBooks[item.BookCode] = struct{}{}
		chapterSet := make(map[int]struct{}, len(completedChapters[item.BookCode])+len(item.Chapters))
		for _, existing := range completedChapters[item.BookCode] {
			chapterSet[existing] = struct{}{}
		}

		bookMaxAdded := 0
		for _, ch := range item.Chapters {
			_, existed := chapterSet[ch]
			if completed {
				if !existed {
					chapterSet[ch] = struct{}{}
					addedDelta++
					bookMaxAdded = max(bookMaxAdded, ch)
				}
			} else if existed {
				delete(chapterSet, ch)
			}
		}

		if bookMaxAdded > 0 {
			lastAddedBook = item.BookCode
			lastAddedChapter = bookMaxAdded
		}

		if len(chapterSet) == 0 {
			delete(completedChapters, item.BookCode)
		} else {
			updatedList := make([]int, 0, len(chapterSet))
			for ch := range chapterSet {
				updatedList = append(updatedList, ch)
			}
			slices.Sort(updatedList)
			completedChapters[item.BookCode] = updatedList
		}
	}

	for _, list := range completedChapters {
		totalCount += len(list)
	}

	if lastAddedBook != "" {
		nextLastRead = &ChapterPosition{BookCode: lastAddedBook, Chapter: lastAddedChapter, ReadAt: now}
	} else if previous != nil {
		if _, modified := modifiedBooks[previous.BookCode]; modified {
			if slices.Contains(completedChapters[previous.BookCode], previous.Chapter) {
				copied := *previous
				nextLastRead = &copied
			}
		} else {
			copied := *previous
			nextLastRead = &copied
		}
	}

	return totalCount, addedDelta, nextLastRead
}

type Summary struct {
	ActivePlanID             *string        `json:"activePlanId" firestore:"activePlanId"`
	ActivePlanName           *string        `json:"activePlanName" firestore:"activePlanName"`
	ChaptersRead             int            `json:"chaptersRead" firestore:"chaptersRead"`
	TotalChapters            int            `json:"totalChapters" firestore:"totalChapters"`
	CompletedBooks           int            `json:"completedBooks" firestore:"completedBooks"`
	OldTestamentChaptersRead int            `json:"oldTestamentChaptersRead" firestore:"oldTestamentChaptersRead"`
	NewTestamentChaptersRead int            `json:"newTestamentChaptersRead" firestore:"newTestamentChaptersRead"`
	BookChapterCounts        map[string]int `json:"bookChapterCounts" firestore:"bookChapterCounts"`
	CurrentStreakDays        int            `json:"currentStreakDays" firestore:"currentStreakDays"`
	LongestStreakDays        int            `json:"longestStreakDays" firestore:"longestStreakDays"`
	Today                    string         `json:"today" firestore:"-"`
	RecentDays               map[string]int `json:"recentDays" firestore:"-"`
}

func EmptySummary(now time.Time, timezone string) Summary {
	today := activityTime(now, timezone)
	return Summary{
		TotalChapters:     TotalBibleChapters,
		BookChapterCounts: map[string]int{},
		Today:             today.Format(activityDate),
		RecentDays:        recentActivityDays(today, nil, nil),
	}
}

type ActivityResponse struct {
	PlanID               string         `json:"planId"`
	Month                string         `json:"month"`
	Today                string         `json:"today"`
	Days                 map[string]int `json:"days"`
	RecentDays           map[string]int `json:"recentDays,omitempty"`
	TotalChaptersInMonth int            `json:"totalChaptersInMonth"`
	CurrentStreakDays    int            `json:"currentStreakDays"`
	LongestStreakDays    int            `json:"longestStreakDays"`
}
