package bible

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

var (
	ErrPlanNotFound   = errors.New("bible plan not found")
	ErrInvalidChapter = errors.New("invalid bible book or chapter")
)

type Repository interface {
	ListPlans(ctx context.Context, uid string) ([]Plan, error)
	CreatePlan(ctx context.Context, uid, name string, planType PlanType) (Plan, error)
	ToggleChapters(ctx context.Context, uid, planID, bookCode string, chapters []int, completed bool) (Plan, error)
	ActiveSummary(ctx context.Context, uid string) (Summary, error)
}

type MemoryRepository struct {
	mu    sync.RWMutex
	seq   atomic.Uint64
	plans map[string]map[string]Plan
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		plans: make(map[string]map[string]Plan),
	}
}

func (r *MemoryRepository) ListPlans(_ context.Context, uid string) ([]Plan, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	userPlans := r.plans[uid]
	result := make([]Plan, 0, len(userPlans))
	for _, plan := range userPlans {
		result = append(result, clonePlan(plan))
	}

	sort.Slice(result, func(i, j int) bool {
		return result[i].StartedAt.After(result[j].StartedAt)
	})
	return result, nil
}

func (r *MemoryRepository) CreatePlan(_ context.Context, uid, name string, planType PlanType) (Plan, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if r.plans[uid] == nil {
		r.plans[uid] = make(map[string]Plan)
	}

	now := time.Now().UTC()
	id := fmt.Sprintf("plan-%d", r.seq.Add(1))
	plan := Plan{
		ID:                id,
		Name:              name,
		PlanType:          planType,
		Status:            PlanStatusActive,
		CompletedCount:    0,
		CompletedChapters: make(map[string][]int),
		StartedAt:         now,
		FinishedAt:        nil,
		UpdatedAt:         now,
	}

	r.plans[uid][id] = plan
	return clonePlan(plan), nil
}

func (r *MemoryRepository) ToggleChapters(
	_ context.Context,
	uid, planID, bookCode string,
	chapters []int,
	completed bool,
) (Plan, error) {
	for _, chapter := range chapters {
		if !IsValidChapter(bookCode, chapter) {
			return Plan{}, fmt.Errorf("%w: %s %d", ErrInvalidChapter, bookCode, chapter)
		}
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	userPlans := r.plans[uid]
	plan, ok := userPlans[planID]
	if !ok {
		return Plan{}, ErrPlanNotFound
	}

	chapterSet := make(map[int]struct{}, len(plan.CompletedChapters[bookCode])+len(chapters))
	for _, existing := range plan.CompletedChapters[bookCode] {
		chapterSet[existing] = struct{}{}
	}

	for _, ch := range chapters {
		if completed {
			chapterSet[ch] = struct{}{}
		} else {
			delete(chapterSet, ch)
		}
	}

	if len(chapterSet) == 0 {
		delete(plan.CompletedChapters, bookCode)
	} else {
		updatedList := make([]int, 0, len(chapterSet))
		for ch := range chapterSet {
			updatedList = append(updatedList, ch)
		}
		slices.Sort(updatedList)
		plan.CompletedChapters[bookCode] = updatedList
	}

	totalCount := 0
	for _, list := range plan.CompletedChapters {
		totalCount += len(list)
	}
	plan.CompletedCount = totalCount

	now := time.Now().UTC()
	plan.UpdatedAt = now
	if totalCount >= TotalBibleChapters {
		plan.Status = PlanStatusCompleted
		plan.FinishedAt = &now
	} else {
		plan.Status = PlanStatusActive
		plan.FinishedAt = nil
	}

	userPlans[planID] = plan
	return clonePlan(plan), nil
}

func (r *MemoryRepository) ActiveSummary(_ context.Context, uid string) (Summary, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	summary := Summary{
		ActivePlanID:      nil,
		ChaptersRead:      0,
		TotalChapters:     TotalBibleChapters,
		CurrentStreakDays: 0,
	}

	userPlans := r.plans[uid]
	if len(userPlans) == 0 {
		return summary, nil
	}

	var latest *Plan
	for _, p := range userPlans {
		if p.Status == PlanStatusArchived {
			continue
		}
		candidate := p
		if latest == nil || candidate.UpdatedAt.After(latest.UpdatedAt) {
			latest = &candidate
		}
	}

	if latest != nil {
		id := latest.ID
		summary.ActivePlanID = &id
		summary.ChaptersRead = latest.CompletedCount
		if latest.CompletedCount > 0 {
			summary.CurrentStreakDays = 1
		}
	}

	return summary, nil
}

func clonePlan(plan Plan) Plan {
	clonedChapters := make(map[string][]int, len(plan.CompletedChapters))
	for k, v := range plan.CompletedChapters {
		clonedChapters[k] = slices.Clone(v)
	}
	plan.CompletedChapters = clonedChapters
	return plan
}
