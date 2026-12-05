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
	StartedAt         time.Time        `json:"startedAt"`
	FinishedAt        *time.Time       `json:"finishedAt"`
	UpdatedAt         time.Time        `json:"updatedAt"`
}

type Summary struct {
	ActivePlanID      *string `json:"activePlanId" firestore:"activePlanId"`
	ChaptersRead      int     `json:"chaptersRead" firestore:"chaptersRead"`
	TotalChapters     int     `json:"totalChapters" firestore:"totalChapters"`
	CurrentStreakDays int     `json:"currentStreakDays" firestore:"currentStreakDays"`
	LongestStreakDays int     `json:"longestStreakDays" firestore:"longestStreakDays"`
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
