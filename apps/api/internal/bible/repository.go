package bible

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

var (
	ErrPlanNotFound   = errors.New("bible plan not found")
	ErrPlanArchived   = errors.New("archived bible plan cannot be set as active")
	ErrInvalidChapter = errors.New("invalid bible book or chapter")
)

type Repository interface {
	ListPlans(ctx context.Context, uid string) ([]Plan, error)
	GetPlan(ctx context.Context, uid, planID string) (Plan, error)
	GetActivePlanID(ctx context.Context, uid string) (*string, error)
	SetActivePlan(ctx context.Context, uid, planID string) (Summary, error)
	CreatePlan(ctx context.Context, uid, name string, planType PlanType, schedule *PlanSchedule) (Plan, error)
	UpdatePlan(ctx context.Context, uid, planID string, name *string, status *PlanStatus, schedule *PlanSchedule) (Plan, error)
	DeletePlan(ctx context.Context, uid, planID string) error
	ToggleChapters(ctx context.Context, uid, planID, bookCode string, chapters []int, completed bool) (Plan, error)
	ToggleChaptersBatch(ctx context.Context, uid, planID string, items []ChapterBatchItem, completed bool) (Plan, error)
	GetActivity(ctx context.Context, uid, planID, month string) (ActivityResponse, error)
	ExportActivity(ctx context.Context, uid string) ([]ActivityMonth, error)
	ActiveSummary(ctx context.Context, uid string) (Summary, error)
	UserTimezone(ctx context.Context, uid string) (string, error)
	SetUserTimezone(ctx context.Context, uid, timezone string) error
	ListNotes(ctx context.Context, uid string, params ListNotesParams) (ListNotesResult, error)
	CreateNote(ctx context.Context, uid string, input CreateNoteInput) (Note, error)
	DeleteNote(ctx context.Context, uid, noteID string) error
}

type Snapshot struct {
	Seq          uint64                               `json:"seq"`
	Plans        map[string]map[string]Plan           `json:"plans"`
	ActivePlanID map[string]string                    `json:"activePlanId,omitempty"`
	Activity     map[string]map[string]map[string]int `json:"activity"`
	Timezones    map[string]string                    `json:"timezones,omitempty"`
	Notes        map[string]map[string]Note           `json:"notes,omitempty"`
}

type MemoryRepository struct {
	mu           sync.RWMutex
	seq          atomic.Uint64
	plans        map[string]map[string]Plan
	activePlanID map[string]string
	activity     map[string]map[string]map[string]int
	timezones    map[string]string
	notes        map[string]map[string]Note
	idemp        *idempotency.MemoryStore
	onChange     func()
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		plans:        make(map[string]map[string]Plan),
		activePlanID: make(map[string]string),
		activity:     make(map[string]map[string]map[string]int),
		timezones:    make(map[string]string),
		notes:        make(map[string]map[string]Note),
		idemp:        idempotency.NewMemoryStore(),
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

	copiedActive := make(map[string]string, len(r.activePlanID))
	for uid, planID := range r.activePlanID {
		copiedActive[uid] = planID
	}

	copiedNotes := make(map[string]map[string]Note, len(r.notes))
	for uid, userNotes := range r.notes {
		copiedNotes[uid] = make(map[string]Note, len(userNotes))
		for id, note := range userNotes {
			copiedNotes[uid][id] = cloneNote(note)
		}
	}

	return Snapshot{
		Seq:          r.seq.Load(),
		Plans:        copiedPlans,
		ActivePlanID: copiedActive,
		Activity:     copiedActivity,
		Timezones:    maps.Clone(r.timezones),
		Notes:        copiedNotes,
	}
}

func (r *MemoryRepository) Import(s Snapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.seq.Store(s.Seq)
	r.timezones = maps.Clone(s.Timezones)
	if r.timezones == nil {
		r.timezones = make(map[string]string)
	}
	r.notes = make(map[string]map[string]Note, len(s.Notes))
	for uid, userNotes := range s.Notes {
		r.notes[uid] = make(map[string]Note, len(userNotes))
		for id, note := range userNotes {
			r.notes[uid][id] = cloneNote(note)
		}
	}
	r.plans = make(map[string]map[string]Plan, len(s.Plans))
	for uid, userPlans := range s.Plans {
		r.plans[uid] = make(map[string]Plan, len(userPlans))
		for id, plan := range userPlans {
			r.plans[uid][id] = clonePlan(plan)
		}
	}

	r.activePlanID = make(map[string]string, len(s.ActivePlanID))
	for uid, planID := range s.ActivePlanID {
		r.activePlanID[uid] = planID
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

func (r *MemoryRepository) userPlansSliceLocked(uid string) []Plan {
	userPlans := r.plans[uid]
	result := make([]Plan, 0, len(userPlans))
	for _, plan := range userPlans {
		result = append(result, clonePlan(plan))
	}
	sort.Slice(result, func(i, j int) bool {
		return result[i].StartedAt.After(result[j].StartedAt)
	})
	return result
}

func (r *MemoryRepository) resolveActivePlanIDLocked(uid string) *string {
	plans := r.userPlansSliceLocked(uid)
	if len(plans) == 0 {
		return nil
	}
	var stored *string
	if id, ok := r.activePlanID[uid]; ok && id != "" {
		stored = &id
	}
	return ResolveActivePlanID(plans, stored)
}

func (r *MemoryRepository) ListPlans(_ context.Context, uid string) ([]Plan, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	return r.userPlansSliceLocked(uid), nil
}

func (r *MemoryRepository) GetPlan(_ context.Context, uid, planID string) (Plan, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	plan, ok := r.plans[uid][planID]
	if !ok {
		return Plan{}, ErrPlanNotFound
	}
	return clonePlan(plan), nil
}

func (r *MemoryRepository) GetActivePlanID(_ context.Context, uid string) (*string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	return r.resolveActivePlanIDLocked(uid), nil
}

func (r *MemoryRepository) SetActivePlan(ctx context.Context, uid, planID string) (Summary, error) {
	payload := struct {
		PlanID string `json:"planId"`
	}{PlanID: planID}

	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(payload)
		if err != nil {
			return Summary{}, err
		}
		rec, hit, err := r.idemp.Get(uid, "bible.setActivePlan", key, reqHash)
		if err != nil {
			return Summary{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Summary](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, "bible.setActivePlan", key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Summary{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Summary](rec)
		}
	}

	plan, ok := r.plans[uid][planID]
	if !ok {
		r.mu.Unlock()
		return Summary{}, ErrPlanNotFound
	}
	if plan.Status == PlanStatusArchived {
		r.mu.Unlock()
		return Summary{}, ErrPlanArchived
	}

	r.activePlanID[uid] = planID
	now := time.Now().UTC()
	summary := r.buildSummaryLocked(uid, plan, now)

	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, "bible.setActivePlan", key, reqHash, planID, summary, now); err != nil {
			r.mu.Unlock()
			return Summary{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return summary, nil
}

func (r *MemoryRepository) CreatePlan(ctx context.Context, uid, name string, planType PlanType, schedule *PlanSchedule) (Plan, error) {
	payload := struct {
		Name     string        `json:"name"`
		PlanType PlanType      `json:"planType"`
		Schedule *PlanSchedule `json:"schedule,omitempty"`
	}{Name: name, PlanType: planType, Schedule: schedule}

	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(payload)
		if err != nil {
			return Plan{}, err
		}
		rec, hit, err := r.idemp.Get(uid, "bible.createPlan", key, reqHash)
		if err != nil {
			return Plan{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Plan](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, "bible.createPlan", key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Plan{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Plan](rec)
		}
	}
	if r.plans[uid] == nil {
		r.plans[uid] = make(map[string]Plan)
	}

	now := time.Now().UTC()
	resolvedSchedule := cloneSchedule(schedule)
	if resolvedSchedule == nil {
		resolvedSchedule = DefaultSchedule(planType, activityTime(now, r.timezones[uid]))
	}
	id := fmt.Sprintf("plan-%d", r.seq.Add(1))
	plan := Plan{
		ID:                id,
		Name:              name,
		Translation:       TranslationCode,
		PlanType:          planType,
		Status:            PlanStatusActive,
		CompletedCount:    0,
		CompletedChapters: make(map[string][]int),
		Schedule:          resolvedSchedule,
		StartedAt:         now,
		FinishedAt:        nil,
		UpdatedAt:         now,
	}

	r.plans[uid][id] = plan
	r.activePlanID[uid] = id
	cloned := clonePlan(plan)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, "bible.createPlan", key, reqHash, id, cloned, now); err != nil {
			r.mu.Unlock()
			return Plan{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) UpdatePlan(
	ctx context.Context,
	uid, planID string,
	name *string,
	status *PlanStatus,
	schedule *PlanSchedule,
) (Plan, error) {
	op := "bible.updatePlan:" + planID
	payload := struct {
		Name     *string       `json:"name"`
		Status   *PlanStatus   `json:"status"`
		Schedule *PlanSchedule `json:"schedule,omitempty"`
	}{Name: name, Status: status, Schedule: schedule}

	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(payload)
		if err != nil {
			return Plan{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return Plan{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Plan](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Plan{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Plan](rec)
		}
	}
	userPlans := r.plans[uid]
	plan, ok := userPlans[planID]
	if !ok {
		r.mu.Unlock()
		return Plan{}, ErrPlanNotFound
	}

	now := time.Now().UTC()
	if name != nil {
		plan.Name = *name
	}
	if schedule != nil {
		plan.Schedule = cloneSchedule(schedule)
	}
	if status != nil {
		switch *status {
		case PlanStatusArchived:
			plan.Status = PlanStatusArchived
		case PlanStatusActive:
			if plan.CompletedCount >= TotalBibleChapters {
				plan.Status = PlanStatusCompleted
				if plan.FinishedAt == nil {
					plan.FinishedAt = &now
				}
			} else {
				plan.Status = PlanStatusActive
				plan.FinishedAt = nil
			}
		}
	}
	plan.UpdatedAt = now

	prevActive := r.resolveActivePlanIDLocked(uid)
	userPlans[planID] = plan

	if status != nil {
		switch *status {
		case PlanStatusArchived:
			if prevActive == nil || *prevActive == planID {
				fallback := SelectFallbackActivePlan(r.userPlansSliceLocked(uid), planID)
				if fallback != nil {
					r.activePlanID[uid] = fallback.ID
				} else {
					delete(r.activePlanID, uid)
				}
			}
		case PlanStatusActive:
			if prevActive == nil {
				r.activePlanID[uid] = planID
			}
		}
	}

	cloned := clonePlan(plan)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, planID, cloned, now); err != nil {
			r.mu.Unlock()
			return Plan{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) DeletePlan(ctx context.Context, uid, planID string) error {
	op := "bible.deletePlan:" + planID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(planID)
		if err != nil {
			return err
		}
		_, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return err
		}
		if hit {
			return nil
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		_, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return err
		}
		if hit {
			r.mu.Unlock()
			return nil
		}
	}
	userPlans := r.plans[uid]
	if _, ok := userPlans[planID]; !ok {
		r.mu.Unlock()
		return ErrPlanNotFound
	}
	delete(userPlans, planID)
	if r.activity[uid] != nil {
		delete(r.activity[uid], planID)
	}
	if r.activePlanID[uid] == planID || r.activePlanID[uid] == "" {
		fallback := SelectFallbackActivePlan(r.userPlansSliceLocked(uid), planID)
		if fallback != nil {
			r.activePlanID[uid] = fallback.ID
		} else {
			delete(r.activePlanID, uid)
		}
	}
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, planID, nil, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return nil
}

func (r *MemoryRepository) ToggleChapters(
	ctx context.Context,
	uid, planID, bookCode string,
	chapters []int,
	completed bool,
) (Plan, error) {
	items := []ChapterBatchItem{{BookCode: bookCode, Chapters: chapters}}
	if err := validateChapterBatchItems(items); err != nil {
		return Plan{}, err
	}
	payload := struct {
		BookCode  string `json:"bookCode"`
		Chapters  []int  `json:"chapters"`
		Completed bool   `json:"completed"`
	}{BookCode: bookCode, Chapters: chapters, Completed: completed}
	return r.toggleItems(ctx, uid, planID, "bible.toggle:"+planID, payload, items, completed)
}

func (r *MemoryRepository) ToggleChaptersBatch(
	ctx context.Context,
	uid, planID string,
	items []ChapterBatchItem,
	completed bool,
) (Plan, error) {
	if err := validateChapterBatchItems(items); err != nil {
		return Plan{}, err
	}
	payload := struct {
		Items     []ChapterBatchItem `json:"items"`
		Completed bool               `json:"completed"`
	}{Items: items, Completed: completed}
	return r.toggleItems(ctx, uid, planID, "bible.toggleBatch:"+planID, payload, items, completed)
}

func (r *MemoryRepository) toggleItems(
	ctx context.Context,
	uid, planID, op string,
	payload any,
	items []ChapterBatchItem,
	completed bool,
) (Plan, error) {
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(payload)
		if err != nil {
			return Plan{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return Plan{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Plan](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Plan{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Plan](rec)
		}
	}
	userPlans := r.plans[uid]
	plan, ok := userPlans[planID]
	if !ok {
		r.mu.Unlock()
		return Plan{}, ErrPlanNotFound
	}

	now := time.Now().UTC()
	totalCount, addedDelta, nextLastRead := applyChapterBatch(plan.CompletedChapters, plan.LastRead, items, completed, now)
	plan.CompletedCount = totalCount
	plan.LastRead = nextLastRead
	plan.UpdatedAt = now
	if totalCount >= TotalBibleChapters {
		if plan.Status != PlanStatusArchived {
			plan.Status = PlanStatusCompleted
		}
		if plan.FinishedAt == nil {
			plan.FinishedAt = &now
		}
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
		dayKey := activityTime(now, r.timezones[uid]).Format(activityDate)
		r.activity[uid][planID][dayKey] += addedDelta
	}

	userPlans[planID] = plan
	cloned := clonePlan(plan)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, planID, cloned, now); err != nil {
			r.mu.Unlock()
			return Plan{}, err
		}
	}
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

	now := activityTime(time.Now(), r.timezones[uid])
	allDays := r.activity[uid][planID]
	var recent map[string]int
	if month == "" {
		month = now.Format(activityMonth)
		recent = recentActivityDays(now, allDays, nil)
	}

	monthDays := make(map[string]int)
	prefix := month + "-"
	for dayKey, count := range allDays {
		if strings.HasPrefix(dayKey, prefix) && count > 0 {
			monthDays[dayKey] = count
		}
	}

	return newActivityResponse(planID, month, now, monthDays, recent, newReadingHistory(allDays).streak()), nil
}

func (r *MemoryRepository) ExportActivity(_ context.Context, uid string) ([]ActivityMonth, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	userActivity := r.activity[uid]
	if len(userActivity) == 0 {
		return []ActivityMonth{}, nil
	}

	planIDs := make([]string, 0, len(userActivity))
	for planID := range userActivity {
		planIDs = append(planIDs, planID)
	}
	slices.Sort(planIDs)

	var out []ActivityMonth
	for _, planID := range planIDs {
		byMonth := make(map[string]map[string]int)
		for dayKey, count := range userActivity[planID] {
			if count <= 0 || len(dayKey) < 7 {
				continue
			}
			month := dayKey[:7]
			if byMonth[month] == nil {
				byMonth[month] = make(map[string]int)
			}
			byMonth[month][dayKey] = count
		}
		months := make([]string, 0, len(byMonth))
		for m := range byMonth {
			months = append(months, m)
		}
		slices.Sort(months)
		for _, m := range months {
			total := 0
			for _, c := range byMonth[m] {
				total += c
			}
			out = append(out, ActivityMonth{
				PlanID:               planID,
				Month:                m,
				Days:                 byMonth[m],
				TotalChaptersInMonth: total,
			})
		}
	}
	if out == nil {
		return []ActivityMonth{}, nil
	}
	return out, nil
}

func (r *MemoryRepository) PurgeUser(uid string) (plansDeleted int, activityDeleted int) {
	r.mu.Lock()
	plansDeleted = len(r.plans[uid])
	activityDeleted = len(r.activity[uid])
	delete(r.plans, uid)
	delete(r.activePlanID, uid)
	delete(r.activity, uid)
	delete(r.timezones, uid)
	delete(r.notes, uid)
	if r.idemp != nil {
		r.idemp.PurgeUser(uid)
	}
	r.mu.Unlock()
	r.notifyChange()
	return plansDeleted, activityDeleted
}

func (r *MemoryRepository) buildSummaryLocked(uid string, plan Plan, now time.Time) Summary {
	today := activityTime(now, r.timezones[uid])
	id := plan.ID
	name := plan.Name
	current, longest := CalculateStreak(r.activity[uid][id], today)
	chaptersRead, completedBooks, otChapters, ntChapters, bookCounts := ComputeProgressCounts(plan.CompletedChapters)
	return Summary{
		ActivePlanID:             &id,
		ActivePlanName:           &name,
		ChaptersRead:             chaptersRead,
		TotalChapters:            TotalBibleChapters,
		CompletedBooks:           completedBooks,
		OldTestamentChaptersRead: otChapters,
		NewTestamentChaptersRead: ntChapters,
		BookChapterCounts:        bookCounts,
		CurrentStreakDays:        current,
		LongestStreakDays:        longest,
		Today:                    today.Format(activityDate),
		RecentDays:               recentActivityDays(today, r.activity[uid][id], nil),
	}
}

func (r *MemoryRepository) ActiveSummary(_ context.Context, uid string) (Summary, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	now := time.Now().UTC()
	summary := EmptySummary(now, r.timezones[uid])

	activeID := r.resolveActivePlanIDLocked(uid)
	if activeID == nil {
		return summary, nil
	}
	plan, ok := r.plans[uid][*activeID]
	if !ok || plan.Status == PlanStatusArchived {
		return summary, nil
	}

	return r.buildSummaryLocked(uid, plan, now), nil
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
	if plan.LastRead != nil {
		position := *plan.LastRead
		plan.LastRead = &position
	}
	plan.Schedule = cloneSchedule(plan.Schedule)
	return plan
}
