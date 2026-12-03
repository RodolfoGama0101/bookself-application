package bible

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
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
	UpdatePlan(ctx context.Context, uid, planID string, name *string, status *PlanStatus) (Plan, error)
	DeletePlan(ctx context.Context, uid, planID string) error
	ToggleChapters(ctx context.Context, uid, planID, bookCode string, chapters []int, completed bool) (Plan, error)
	GetActivity(ctx context.Context, uid, planID, month string) (ActivityResponse, error)
	ActiveSummary(ctx context.Context, uid string) (Summary, error)
}

type Snapshot struct {
	Seq      uint64                               `json:"seq"`
	Plans    map[string]map[string]Plan           `json:"plans"`
	Activity map[string]map[string]map[string]int `json:"activity"`
}

type MemoryRepository struct {
	mu       sync.RWMutex
	seq      atomic.Uint64
	plans    map[string]map[string]Plan
	activity map[string]map[string]map[string]int
	onChange func()
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		plans:    make(map[string]map[string]Plan),
		activity: make(map[string]map[string]map[string]int),
	}
}

func (r *MemoryRepository) SetOnChange(fn func()) {
	r.mu.Lock()
	r.onChange = fn
	r.mu.Unlock()
}

func (r *MemoryRepository) notifyChange() {
	r.mu.RLock()
	fn := r.onChange
	r.mu.RUnlock()
	if fn != nil {
		fn()
	}
}

func (r *MemoryRepository) Export() Snapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	copiedPlans := make(map[string]map[string]Plan, len(r.plans))
	for uid, userPlans := range r.plans {
		copiedPlans[uid] = make(map[string]Plan, len(userPlans))
		for id, plan := range userPlans {
			copiedPlans[uid][id] = clonePlan(plan)
		}
	}

	copiedActivity := make(map[string]map[string]map[string]int, len(r.activity))
	for uid, planMap := range r.activity {
		copiedActivity[uid] = make(map[string]map[string]int, len(planMap))
		for planID, dayMap := range planMap {
			copiedActivity[uid][planID] = make(map[string]int, len(dayMap))
			for day, count := range dayMap {
				copiedActivity[uid][planID][day] = count
			}
		}
	}

	return Snapshot{
		Seq:      r.seq.Load(),
		Plans:    copiedPlans,
		Activity: copiedActivity,
	}
}

func (r *MemoryRepository) Import(s Snapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.seq.Store(s.Seq)
	r.plans = make(map[string]map[string]Plan, len(s.Plans))
	for uid, userPlans := range s.Plans {
		r.plans[uid] = make(map[string]Plan, len(userPlans))
		for id, plan := range userPlans {
			r.plans[uid][id] = clonePlan(plan)
		}
	}

	r.activity = make(map[string]map[string]map[string]int, len(s.Activity))
	for uid, planMap := range s.Activity {
		r.activity[uid] = make(map[string]map[string]int, len(planMap))
		for planID, dayMap := range planMap {
			r.activity[uid][planID] = make(map[string]int, len(dayMap))
			for day, count := range dayMap {
				r.activity[uid][planID][day] = count
			}
		}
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
	if r.plans[uid] == nil {
		r.plans[uid] = make(map[string]Plan)
	}

	now := time.Now().UTC()
	id := fmt.Sprintf("plan-%d", r.seq.Add(1))
	plan := Plan{
		ID:                id,
		Name:              name,
		Translation:       TranslationCode,
		PlanType:          planType,
		Status:            PlanStatusActive,
		CompletedCount:    0,
		CompletedChapters: make(map[string][]int),
		StartedAt:         now,
		FinishedAt:        nil,
		UpdatedAt:         now,
	}

	r.plans[uid][id] = plan
	cloned := clonePlan(plan)
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) UpdatePlan(
	_ context.Context,
	uid, planID string,
	name *string,
	status *PlanStatus,
) (Plan, error) {
	r.mu.Lock()
	userPlans := r.plans[uid]
	plan, ok := userPlans[planID]
	if !ok {
		r.mu.Unlock()
		return Plan{}, ErrPlanNotFound
	}

	if name != nil {
		plan.Name = *name
	}
	if status != nil {
		plan.Status = *status
	}
	plan.UpdatedAt = time.Now().UTC()
	userPlans[planID] = plan
	cloned := clonePlan(plan)
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) DeletePlan(_ context.Context, uid, planID string) error {
	r.mu.Lock()
	userPlans := r.plans[uid]
	if _, ok := userPlans[planID]; !ok {
		r.mu.Unlock()
		return ErrPlanNotFound
	}
	delete(userPlans, planID)
	if r.activity[uid] != nil {
		delete(r.activity[uid], planID)
	}
	r.mu.Unlock()

	r.notifyChange()
	return nil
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
	userPlans := r.plans[uid]
	plan, ok := userPlans[planID]
	if !ok {
		r.mu.Unlock()
		return Plan{}, ErrPlanNotFound
	}

	chapterSet := make(map[int]struct{}, len(plan.CompletedChapters[bookCode])+len(chapters))
	for _, existing := range plan.CompletedChapters[bookCode] {
		chapterSet[existing] = struct{}{}
	}

	addedDelta := 0
	for _, ch := range chapters {
		_, existed := chapterSet[ch]
		if completed {
			if !existed {
				chapterSet[ch] = struct{}{}
				addedDelta++
			}
		} else if existed {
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
	} else if plan.Status != PlanStatusArchived {
		plan.Status = PlanStatusActive
		plan.FinishedAt = nil
	}

	if addedDelta > 0 {
		if r.activity[uid] == nil {
			r.activity[uid] = make(map[string]map[string]int)
		}
		if r.activity[uid][planID] == nil {
			r.activity[uid][planID] = make(map[string]int)
		}
		dayKey := now.Format("2006-01-02")
		r.activity[uid][planID][dayKey] += addedDelta
	}

	userPlans[planID] = plan
	cloned := clonePlan(plan)
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) GetActivity(_ context.Context, uid, planID, month string) (ActivityResponse, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	if _, ok := r.plans[uid][planID]; !ok {
		return ActivityResponse{}, ErrPlanNotFound
	}

	now := time.Now().UTC()
	if month == "" {
		month = now.Format("2006-01")
	}

	allDays := r.activity[uid][planID]
	monthDays := make(map[string]int)
	totalInMonth := 0
	prefix := month + "-"
	for dayKey, count := range allDays {
		if strings.HasPrefix(dayKey, prefix) && count > 0 {
			monthDays[dayKey] = count
			totalInMonth += count
		}
	}

	currentStreak, longestStreak := CalculateStreak(allDays, now)
	return ActivityResponse{
		PlanID:               planID,
		Month:                month,
		Days:                 monthDays,
		TotalChaptersInMonth: totalInMonth,
		CurrentStreakDays:    currentStreak,
		LongestStreakDays:    longestStreak,
	}, nil
}

func (r *MemoryRepository) ActiveSummary(_ context.Context, uid string) (Summary, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	summary := Summary{
		ActivePlanID:      nil,
		ChaptersRead:      0,
		TotalChapters:     TotalBibleChapters,
		CurrentStreakDays: 0,
		LongestStreakDays: 0,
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
		current, longest := CalculateStreak(r.activity[uid][id], time.Now().UTC())
		summary.CurrentStreakDays = current
		summary.LongestStreakDays = longest
	}

	return summary, nil
}

func clonePlan(plan Plan) Plan {
	if plan.Translation == "" {
		plan.Translation = TranslationCode
	}
	clonedChapters := make(map[string][]int, len(plan.CompletedChapters))
	for k, v := range plan.CompletedChapters {
		clonedChapters[k] = slices.Clone(v)
	}
	plan.CompletedChapters = clonedChapters
	return plan
}
