package bible

import "time"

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

type Plan struct {
	ID                string           `json:"id"`
	Name              string           `json:"name"`
	Translation       string           `json:"translation"`
	PlanType          PlanType         `json:"planType"`
	Status            PlanStatus       `json:"status"`
	CompletedCount    int              `json:"completedCount"`
	CompletedChapters map[string][]int `json:"completedChapters"`
	LastRead          *ChapterPosition `json:"lastRead,omitempty"`
	StartedAt         time.Time        `json:"startedAt"`
	FinishedAt        *time.Time       `json:"finishedAt"`
	UpdatedAt         time.Time        `json:"updatedAt"`
}

type ChapterPosition struct {
	BookCode string    `json:"bookCode" firestore:"bookCode"`
	Chapter  int       `json:"chapter" firestore:"chapter"`
	ReadAt   time.Time `json:"readAt" firestore:"readAt"`
}

func updateChapterPosition(previous *ChapterPosition, bookCode string, chapters map[int]struct{}, lastAdded int, now time.Time) *ChapterPosition {
	if lastAdded > 0 {
		return &ChapterPosition{BookCode: bookCode, Chapter: lastAdded, ReadAt: now}
	}
	if previous != nil && previous.BookCode == bookCode {
		if _, stillRead := chapters[previous.Chapter]; !stillRead {
			return nil
		}
	}
	return previous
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
