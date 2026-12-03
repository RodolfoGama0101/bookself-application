package bible

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type FirestoreRepository struct {
	client *firestore.Client
}

func NewFirestoreRepository(client *firestore.Client) *FirestoreRepository {
	return &FirestoreRepository{client: client}
}

type fsPlanDoc struct {
	Name              string           `firestore:"name"`
	Translation       string           `firestore:"translation,omitempty"`
	PlanType          string           `firestore:"planType"`
	Status            string           `firestore:"status"`
	CompletedCount    int              `firestore:"completedCount"`
	CompletedChapters map[string][]int `firestore:"completedChapters"`
	StartedAt         time.Time        `firestore:"startedAt"`
	FinishedAt        *time.Time       `firestore:"finishedAt"`
	UpdatedAt         time.Time        `firestore:"updatedAt"`
}

type fsActivityDoc struct {
	PlanID               string         `firestore:"planId"`
	Month                string         `firestore:"month"`
	Days                 map[string]int `firestore:"days"`
	TotalChaptersInMonth int            `firestore:"totalChaptersInMonth"`
	UpdatedAt            time.Time      `firestore:"updatedAt"`
}

func (r *FirestoreRepository) plansCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("biblePlans")
}

func (r *FirestoreRepository) activityCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("bibleActivity")
}

func (r *FirestoreRepository) summaryDoc(uid string) *firestore.DocumentRef {
	return r.client.Collection("users").Doc(uid).Collection("stats").Doc("summary")
}

func docToPlan(id string, d fsPlanDoc) Plan {
	translation := d.Translation
	if translation == "" {
		translation = TranslationCode
	}
	chapters := make(map[string][]int, len(d.CompletedChapters))
	for k, v := range d.CompletedChapters {
		chapters[k] = slices.Clone(v)
	}
	return Plan{
		ID:                id,
		Name:              d.Name,
		Translation:       translation,
		PlanType:          PlanType(d.PlanType),
		Status:            PlanStatus(d.Status),
		CompletedCount:    d.CompletedCount,
		CompletedChapters: chapters,
		StartedAt:         d.StartedAt,
		FinishedAt:        d.FinishedAt,
		UpdatedAt:         d.UpdatedAt,
	}
}

func (r *FirestoreRepository) ListPlans(ctx context.Context, uid string) ([]Plan, error) {
	iter := r.plansCollection(uid).OrderBy("startedAt", firestore.Desc).Documents(ctx)
	defer iter.Stop()

	plans := make([]Plan, 0)
	for {
		doc, err := iter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("iterate bible plans: %w", err)
		}
		var d fsPlanDoc
		if err := doc.DataTo(&d); err != nil {
			return nil, fmt.Errorf("decode bible plan %s: %w", doc.Ref.ID, err)
		}
		plans = append(plans, docToPlan(doc.Ref.ID, d))
	}

	return plans, nil
}

func (r *FirestoreRepository) CreatePlan(ctx context.Context, uid, name string, planType PlanType) (Plan, error) {
	now := time.Now().UTC()
	docRef := r.plansCollection(uid).NewDoc()

	d := fsPlanDoc{
		Name:              name,
		Translation:       TranslationCode,
		PlanType:          string(planType),
		Status:            string(PlanStatusActive),
		CompletedCount:    0,
		CompletedChapters: map[string][]int{},
		StartedAt:         now,
		FinishedAt:        nil,
		UpdatedAt:         now,
	}

	if _, err := docRef.Set(ctx, d); err != nil {
		return Plan{}, fmt.Errorf("create bible plan in firestore: %w", err)
	}

	if err := r.syncSummary(ctx, uid, docRef.ID, 0, now); err != nil {
		return Plan{}, err
	}

	return docToPlan(docRef.ID, d), nil
}

func (r *FirestoreRepository) UpdatePlan(
	ctx context.Context,
	uid, planID string,
	name *string,
	planStatus *PlanStatus,
) (Plan, error) {
	docRef := r.plansCollection(uid).Doc(planID)
	snap, err := docRef.Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return Plan{}, ErrPlanNotFound
		}
		return Plan{}, fmt.Errorf("get bible plan %s: %w", planID, err)
	}

	var d fsPlanDoc
	if err := snap.DataTo(&d); err != nil {
		return Plan{}, fmt.Errorf("decode bible plan %s: %w", planID, err)
	}

	if name != nil {
		d.Name = *name
	}
	if planStatus != nil {
		d.Status = string(*planStatus)
	}
	d.UpdatedAt = time.Now().UTC()

	if _, err := docRef.Set(ctx, d); err != nil {
		return Plan{}, fmt.Errorf("update bible plan %s: %w", planID, err)
	}

	return docToPlan(planID, d), nil
}

func (r *FirestoreRepository) DeletePlan(ctx context.Context, uid, planID string) error {
	docRef := r.plansCollection(uid).Doc(planID)
	_, err := docRef.Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return ErrPlanNotFound
		}
		return fmt.Errorf("check bible plan %s: %w", planID, err)
	}

	if _, err := docRef.Delete(ctx); err != nil {
		return fmt.Errorf("delete bible plan %s: %w", planID, err)
	}
	return nil
}

func (r *FirestoreRepository) ToggleChapters(
	ctx context.Context,
	uid, planID, bookCode string,
	chapters []int,
	completed bool,
) (Plan, error) {
	for _, chapter := range chapters {
		if !IsValidChapter(bookCode, chapter) {
			return Plan{}, fmt.Errorf("%w: %s %d", ErrInvalidChapter, bookCode, chapter)
		}
	}

	docRef := r.plansCollection(uid).Doc(planID)
	var updatedPlan Plan
	var addedDelta int
	now := time.Now().UTC()

	err := r.client.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		snap, err := tx.Get(docRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrPlanNotFound
			}
			return err
		}

		var d fsPlanDoc
		if err := snap.DataTo(&d); err != nil {
			return err
		}
		if d.CompletedChapters == nil {
			d.CompletedChapters = make(map[string][]int)
		}

		chapterSet := make(map[int]struct{}, len(d.CompletedChapters[bookCode])+len(chapters))
		for _, existing := range d.CompletedChapters[bookCode] {
			chapterSet[existing] = struct{}{}
		}

		addedDelta = 0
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
			delete(d.CompletedChapters, bookCode)
		} else {
			updatedList := make([]int, 0, len(chapterSet))
			for ch := range chapterSet {
				updatedList = append(updatedList, ch)
			}
			slices.Sort(updatedList)
			d.CompletedChapters[bookCode] = updatedList
		}

		totalCount := 0
		for _, list := range d.CompletedChapters {
			totalCount += len(list)
		}
		d.CompletedCount = totalCount
		d.UpdatedAt = now
		if totalCount >= TotalBibleChapters {
			d.Status = string(PlanStatusCompleted)
			d.FinishedAt = &now
		} else if PlanStatus(d.Status) != PlanStatusArchived {
			d.Status = string(PlanStatusActive)
			d.FinishedAt = nil
		}

		if err := tx.Set(docRef, d); err != nil {
			return err
		}

		updatedPlan = docToPlan(planID, d)
		return nil
	})
	if err != nil {
		return Plan{}, err
	}

	if addedDelta > 0 {
		if err := r.recordMonthlyActivity(ctx, uid, planID, now, addedDelta); err != nil {
			return Plan{}, err
		}
	}

	if err := r.syncSummary(ctx, uid, planID, updatedPlan.CompletedCount, now); err != nil {
		return Plan{}, err
	}

	return updatedPlan, nil
}

func (r *FirestoreRepository) recordMonthlyActivity(
	ctx context.Context,
	uid, planID string,
	now time.Time,
	delta int,
) error {
	month := now.Format("2006-01")
	dayKey := now.Format("2006-01-02")
	docID := planID + "_" + month
	actRef := r.activityCollection(uid).Doc(docID)

	return r.client.RunTransaction(ctx, func(ctx context.Context, tx *firestore.Transaction) error {
		var d fsActivityDoc
		snap, err := tx.Get(actRef)
		if err != nil {
			if status.Code(err) != codes.NotFound {
				return err
			}
			d = fsActivityDoc{
				PlanID: planID,
				Month:  month,
				Days:   map[string]int{},
			}
		} else if err := snap.DataTo(&d); err != nil {
			return err
		}

		if d.Days == nil {
			d.Days = make(map[string]int)
		}
		d.Days[dayKey] += delta

		total := 0
		for _, count := range d.Days {
			total += count
		}
		d.TotalChaptersInMonth = total
		d.UpdatedAt = now

		return tx.Set(actRef, d)
	})
}

func (r *FirestoreRepository) loadAllActivityDays(ctx context.Context, uid, planID string) (map[string]int, error) {
	iter := r.activityCollection(uid).Where("planId", "==", planID).Documents(ctx)
	defer iter.Stop()

	allDays := make(map[string]int)
	for {
		doc, err := iter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("iterate bible activity: %w", err)
		}
		var d fsActivityDoc
		if err := doc.DataTo(&d); err != nil {
			return nil, fmt.Errorf("decode bible activity %s: %w", doc.Ref.ID, err)
		}
		for day, count := range d.Days {
			if count > 0 {
				allDays[day] += count
			}
		}
	}

	return allDays, nil
}

func (r *FirestoreRepository) GetActivity(ctx context.Context, uid, planID, month string) (ActivityResponse, error) {
	if _, err := r.plansCollection(uid).Doc(planID).Get(ctx); err != nil {
		if status.Code(err) == codes.NotFound {
			return ActivityResponse{}, ErrPlanNotFound
		}
		return ActivityResponse{}, fmt.Errorf("check bible plan %s: %w", planID, err)
	}

	now := time.Now().UTC()
	if month == "" {
		month = now.Format("2006-01")
	}

	allDays, err := r.loadAllActivityDays(ctx, uid, planID)
	if err != nil {
		return ActivityResponse{}, err
	}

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

func (r *FirestoreRepository) syncSummary(
	ctx context.Context,
	uid, activePlanID string,
	chaptersRead int,
	now time.Time,
) error {
	allDays, err := r.loadAllActivityDays(ctx, uid, activePlanID)
	if err != nil {
		return err
	}
	currentStreak, longestStreak := CalculateStreak(allDays, now)

	_, err = r.summaryDoc(uid).Set(ctx, map[string]any{
		"bible": map[string]any{
			"activePlanId":      activePlanID,
			"chaptersRead":      chaptersRead,
			"totalChapters":     TotalBibleChapters,
			"currentStreakDays": currentStreak,
			"longestStreakDays": longestStreak,
		},
		"updatedAt": now,
	}, firestore.MergeAll)
	if err != nil {
		return fmt.Errorf("sync bible summary: %w", err)
	}
	return nil
}

func (r *FirestoreRepository) ActiveSummary(ctx context.Context, uid string) (Summary, error) {
	summary := Summary{
		TotalChapters: TotalBibleChapters,
	}

	snap, err := r.summaryDoc(uid).Get(ctx)
	if err == nil {
		var raw struct {
			Bible *Summary `firestore:"bible"`
		}
		if err := snap.DataTo(&raw); err == nil && raw.Bible != nil {
			return *raw.Bible, nil
		}
	} else if status.Code(err) != codes.NotFound {
		return summary, fmt.Errorf("read bible summary: %w", err)
	}

	plans, err := r.ListPlans(ctx, uid)
	if err != nil {
		return summary, err
	}
	for _, p := range plans {
		if p.Status == PlanStatusArchived {
			continue
		}
		id := p.ID
		summary.ActivePlanID = &id
		summary.ChaptersRead = p.CompletedCount
		allDays, err := r.loadAllActivityDays(ctx, uid, id)
		if err == nil {
			summary.CurrentStreakDays, summary.LongestStreakDays = CalculateStreak(allDays, time.Now().UTC())
		}
		break
	}

	return summary, nil
}
