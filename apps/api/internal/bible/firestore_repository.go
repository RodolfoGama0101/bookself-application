package bible

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type FirestoreRepository struct {
	client         *firestore.Client
	now            func() time.Time
	beforeTxCommit func(op string) error
	readCount      atomic.Int64
}

func NewFirestoreRepository(client *firestore.Client) *FirestoreRepository {
	return &FirestoreRepository{client: client, now: time.Now}
}

type fsPlanDoc struct {
	Name              string           `firestore:"name"`
	Translation       string           `firestore:"translation,omitempty"`
	PlanType          string           `firestore:"planType"`
	Status            string           `firestore:"status"`
	CompletedCount    int              `firestore:"completedCount"`
	CompletedChapters map[string][]int `firestore:"completedChapters"`
	LastRead          *ChapterPosition `firestore:"lastRead,omitempty"`
	Schedule          *PlanSchedule    `firestore:"schedule,omitempty"`
	StartedAt         time.Time        `firestore:"startedAt"`
	FinishedAt        *time.Time       `firestore:"finishedAt"`
	UpdatedAt         time.Time        `firestore:"updatedAt"`
	ReadingHistory    *readingHistory  `firestore:"readingHistory,omitempty"`
}

type fsActivityDoc struct {
	PlanID               string         `firestore:"planId"`
	Month                string         `firestore:"month"`
	Days                 map[string]int `firestore:"days"`
	TotalChaptersInMonth int            `firestore:"totalChaptersInMonth"`
	UpdatedAt            time.Time      `firestore:"updatedAt"`
}

type fsBibleSummary struct {
	ActivePlanID             *string        `firestore:"activePlanId"`
	ActivePlanName           *string        `firestore:"activePlanName"`
	ChaptersRead             int            `firestore:"chaptersRead"`
	TotalChapters            int            `firestore:"totalChapters"`
	CompletedBooks           int            `firestore:"completedBooks"`
	OldTestamentChaptersRead int            `firestore:"oldTestamentChaptersRead"`
	NewTestamentChaptersRead int            `firestore:"newTestamentChaptersRead"`
	BookChapterCounts        map[string]int `firestore:"bookChapterCounts"`
	CurrentStreakDays        int            `firestore:"currentStreakDays"`
	LongestStreakDays        int            `firestore:"longestStreakDays"`
	LastReadDate             *string        `firestore:"lastReadDate"`
	RecentDays               map[string]int `firestore:"recentDays"`
}

func (s fsBibleSummary) toSummary(today time.Time) Summary {
	var activePlanID *string
	if s.ActivePlanID != nil {
		copied := *s.ActivePlanID
		activePlanID = &copied
	}
	var activePlanName *string
	if s.ActivePlanName != nil {
		copied := *s.ActivePlanName
		activePlanName = &copied
	}
	current := s.CurrentStreakDays
	if s.LastReadDate != nil && *s.LastReadDate < civilDay(today).AddDate(0, 0, -1).Format(activityDate) {
		current = 0
	}
	bookCounts := make(map[string]int, len(s.BookChapterCounts))
	for k, v := range s.BookChapterCounts {
		if v > 0 {
			bookCounts[k] = v
		}
	}
	totalChapters := s.TotalChapters
	if totalChapters <= 0 {
		totalChapters = TotalBibleChapters
	}
	recent := make(map[string]int, 7)
	for offset := 0; offset < 7; offset++ {
		date := today.AddDate(0, 0, -offset).Format(activityDate)
		recent[date] = s.RecentDays[date]
	}
	return Summary{
		ActivePlanID:             activePlanID,
		ActivePlanName:           activePlanName,
		ChaptersRead:             s.ChaptersRead,
		TotalChapters:            totalChapters,
		CompletedBooks:           s.CompletedBooks,
		OldTestamentChaptersRead: s.OldTestamentChaptersRead,
		NewTestamentChaptersRead: s.NewTestamentChaptersRead,
		BookChapterCounts:        bookCounts,
		CurrentStreakDays:        current,
		LongestStreakDays:        s.LongestStreakDays,
		Today:                    today.Format(activityDate),
		RecentDays:               recent,
	}
}

// DecodeFirestoreSummary decodes stats/summary.bible and timezone from a single Firestore snapshot.
func DecodeFirestoreSummary(snap *firestore.DocumentSnapshot, now time.Time) (Summary, bool, error) {
	if snap == nil || !snap.Exists() {
		return EmptySummary(now, DefaultTimezone), false, nil
	}
	var raw struct {
		Bible    *fsBibleSummary `firestore:"bible"`
		Timezone string          `firestore:"timezone"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return Summary{}, false, fmt.Errorf("decode bible summary: %w", err)
	}
	today := activityTime(now, raw.Timezone)
	if raw.Bible == nil {
		return EmptySummary(now, raw.Timezone), false, nil
	}
	return raw.Bible.toSummary(today), true, nil
}

func pruneRecentDays(days map[string]int, today time.Time) map[string]int {
	if len(days) == 0 {
		return map[string]int{}
	}
	cutoff := civilDay(today).AddDate(0, 0, -14).Format(activityDate)
	pruned := make(map[string]int, min(len(days), 15))
	for dayKey, count := range days {
		if count > 0 && dayKey >= cutoff {
			pruned[dayKey] = count
		}
	}
	return pruned
}

func (r *FirestoreRepository) userDoc(uid string) *firestore.DocumentRef {
	return r.client.Collection("users").Doc(uid)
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
		LastRead:          d.LastRead,
		Schedule:          cloneSchedule(d.Schedule),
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
		if errors.Is(err, iterator.Done) {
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

func (r *FirestoreRepository) GetPlan(ctx context.Context, uid, planID string) (Plan, error) {
	r.readCount.Add(1)
	snap, err := r.plansCollection(uid).Doc(planID).Get(ctx)
	if status.Code(err) == codes.NotFound {
		return Plan{}, ErrPlanNotFound
	}
	if err != nil {
		return Plan{}, fmt.Errorf("read bible plan %s: %w", planID, err)
	}
	var d fsPlanDoc
	if err := snap.DataTo(&d); err != nil {
		return Plan{}, fmt.Errorf("decode bible plan %s: %w", planID, err)
	}
	return docToPlan(planID, d), nil
}

func (r *FirestoreRepository) CreatePlan(ctx context.Context, uid, name string, planType PlanType, schedule *PlanSchedule) (Plan, error) {
	now := time.Now().UTC()
	if r.now != nil {
		now = r.now().UTC()
	}
	docRef := r.plansCollection(uid).NewDoc()
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)

	payload := struct {
		Name     string        `json:"name"`
		PlanType PlanType      `json:"planType"`
		Schedule *PlanSchedule `json:"schedule,omitempty"`
	}{Name: name, PlanType: planType, Schedule: schedule}

	var created Plan
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		created = Plan{}

		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(payload)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID("bible.createPlan", key))
			r.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[Plan](rec)
				if decErr != nil {
					return decErr
				}
				created = decoded
				return nil
			}
		}

		resolvedSchedule := cloneSchedule(schedule)
		if resolvedSchedule == nil && planType != PlanTypeFree {
			settings, err := r.readUserSettingsInTx(tx, userRef)
			if err != nil {
				return err
			}
			resolvedSchedule = DefaultSchedule(planType, activityTime(now, settings.timezone))
		}

		d := fsPlanDoc{
			Name:              name,
			Translation:       TranslationCode,
			PlanType:          string(planType),
			Status:            string(PlanStatusActive),
			CompletedCount:    0,
			CompletedChapters: map[string][]int{},
			Schedule:          resolvedSchedule,
			ReadingHistory:    newReadingHistory(nil),
			StartedAt:         now,
			FinishedAt:        nil,
			UpdatedAt:         now,
		}
		plan := docToPlan(docRef.ID, d)

		activeID := docRef.ID
		activeName := name
		bibleSummary := fsBibleSummary{
			ActivePlanID:      &activeID,
			ActivePlanName:    &activeName,
			ChaptersRead:      0,
			TotalChapters:     TotalBibleChapters,
			BookChapterCounts: map[string]int{},
			RecentDays:        map[string]int{},
		}

		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("create bible plan in firestore: %w", err)
		}
		if err := r.writeActiveAndSummaryInTx(tx, userRef, summaryRef, bibleSummary, now); err != nil {
			return err
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, "bible.createPlan", reqHash, docRef.ID, plan, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("bible.createPlan"); err != nil {
				return err
			}
		}

		created = plan
		return nil
	})
	if err != nil {
		return Plan{}, err
	}

	return created, nil
}

func (r *FirestoreRepository) GetActivePlanID(ctx context.Context, uid string) (*string, error) {
	r.readCount.Add(1)
	userSnap, err := r.userDoc(uid).Get(ctx)
	if err == nil {
		if rawVal, exists := userSnap.Data()["activeBiblePlanId"]; exists {
			if rawVal == nil {
				return nil, nil
			}
			if str, ok := rawVal.(string); ok {
				trimmed := strings.TrimSpace(str)
				if trimmed == "" {
					return nil, nil
				}
				return &trimmed, nil
			}
			return nil, nil
		}
	} else if status.Code(err) != codes.NotFound {
		return nil, fmt.Errorf("read user active bible plan: %w", err)
	}

	r.readCount.Add(1)
	sumSnap, err := r.summaryDoc(uid).Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return nil, nil
		}
		return nil, fmt.Errorf("read bible summary: %w", err)
	}
	var raw struct {
		Bible *fsBibleSummary `firestore:"bible"`
	}
	if err := sumSnap.DataTo(&raw); err != nil || raw.Bible == nil || raw.Bible.ActivePlanID == nil {
		return nil, nil //nolint:nilerr // treat unreadable/partial summary as no active plan
	}
	trimmed := strings.TrimSpace(*raw.Bible.ActivePlanID)
	if trimmed == "" {
		return nil, nil
	}
	return &trimmed, nil
}

func (r *FirestoreRepository) SetActivePlan(ctx context.Context, uid, planID string) (Summary, error) {
	planRef := r.plansCollection(uid).Doc(planID)
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)
	payload := struct {
		PlanID string `json:"planId"`
	}{PlanID: planID}

	var result Summary
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		result = Summary{}
		now := r.now().UTC()

		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(payload)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID("bible.setActivePlan", key))
			r.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[Summary](rec)
				if decErr != nil {
					return decErr
				}
				result = decoded
				return nil
			}
		}

		r.readCount.Add(1)
		snap, err := tx.Get(planRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrPlanNotFound
			}
			return fmt.Errorf("get bible plan %s: %w", planID, err)
		}

		var d fsPlanDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode bible plan %s: %w", planID, err)
		}
		if PlanStatus(d.Status) == PlanStatusArchived {
			return ErrPlanArchived
		}

		settings, err := r.readUserSettingsInTx(tx, userRef)
		if err != nil {
			return err
		}
		history, err := r.readingHistoryInTx(tx, uid, planID, d.ReadingHistory)
		if err != nil {
			return err
		}
		localNow := activityTime(now, settings.timezone)
		recentDays, err := r.loadRecentDaysInTx(tx, uid, planID, localNow)
		if err != nil {
			return err
		}
		nextSummary := summaryFromPlanDoc(planID, d, history, recentDays, localNow)

		if err := r.writeActiveAndSummaryInTx(tx, userRef, summaryRef, nextSummary, now); err != nil {
			return err
		}
		summary := nextSummary.toSummary(activityTime(now, settings.timezone))
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, "bible.setActivePlan", reqHash, planID, summary, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("bible.setActivePlan"); err != nil {
				return err
			}
		}

		result = summary
		return nil
	})
	if err != nil {
		return Summary{}, err
	}

	return result, nil
}

func (r *FirestoreRepository) UpdatePlan(
	ctx context.Context,
	uid, planID string,
	name *string,
	planStatus *PlanStatus,
	schedule *PlanSchedule,
) (Plan, error) {
	docRef := r.plansCollection(uid).Doc(planID)
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)
	op := "bible.updatePlan:" + planID
	payload := struct {
		Name     *string       `json:"name"`
		Status   *PlanStatus   `json:"status"`
		Schedule *PlanSchedule `json:"schedule,omitempty"`
	}{Name: name, Status: planStatus, Schedule: schedule}

	var updated Plan
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		updated = Plan{}
		now := time.Now().UTC()

		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(payload)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
			r.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[Plan](rec)
				if decErr != nil {
					return decErr
				}
				updated = decoded
				return nil
			}
		}

		r.readCount.Add(1)
		snap, err := tx.Get(docRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrPlanNotFound
			}
			return fmt.Errorf("get bible plan %s: %w", planID, err)
		}

		var d fsPlanDoc
		if err := snap.DataTo(&d); err != nil {
			return fmt.Errorf("decode bible plan %s: %w", planID, err)
		}

		if name != nil {
			d.Name = *name
		}
		if schedule != nil {
			d.Schedule = cloneSchedule(schedule)
		}

		var (
			syncActive  bool
			nextSummary fsBibleSummary
		)
		if planStatus != nil {
			switch *planStatus {
			case PlanStatusArchived:
				d.Status = string(PlanStatusArchived)
			case PlanStatusActive:
				if d.CompletedCount >= TotalBibleChapters {
					d.Status = string(PlanStatusCompleted)
					if d.FinishedAt == nil {
						d.FinishedAt = &now
					}
				} else {
					d.Status = string(PlanStatusActive)
					d.FinishedAt = nil
				}
			}

			storedID, hasUserField, timezone, err := r.resolveStoredActiveIDInTx(tx, userRef, summaryRef)
			if err != nil {
				return err
			}
			localNow := activityTime(now, timezone)
			activeID := ""
			if storedID != nil {
				activeID = *storedID
			}

			switch *planStatus {
			case PlanStatusArchived:
				needFallback := activeID == planID || (activeID == "" && !hasUserField)
				if !needFallback && activeID != "" {
					r.readCount.Add(1)
					activeSnap, activeErr := tx.Get(r.plansCollection(uid).Doc(activeID))
					if activeErr != nil {
						if status.Code(activeErr) != codes.NotFound {
							return fmt.Errorf("check active bible plan %s: %w", activeID, activeErr)
						}
						needFallback = true
					} else {
						var activeDoc fsPlanDoc
						if err := activeSnap.DataTo(&activeDoc); err != nil {
							return fmt.Errorf("decode active bible plan %s: %w", activeID, err)
						}
						if PlanStatus(activeDoc.Status) == PlanStatusArchived {
							needFallback = true
						}
					}
				}
				if needFallback {
					plans, err := r.loadPlansInTx(tx, uid)
					if err != nil {
						return err
					}
					fallback := SelectFallbackActivePlan(plans, planID)
					nextSummary, err = r.buildSummaryForPlanInTx(tx, uid, fallback, localNow)
					if err != nil {
						return err
					}
					syncActive = true
				}
			case PlanStatusActive:
				restored := docToPlan(planID, d)
				restored.UpdatedAt = now
				if activeID == planID {
					nextSummary, err = r.buildSummaryForPlanInTx(tx, uid, &restored, localNow)
					if err != nil {
						return err
					}
					syncActive = true
				} else {
					hasValidOther := false
					if activeID != "" {
						r.readCount.Add(1)
						activeSnap, activeErr := tx.Get(r.plansCollection(uid).Doc(activeID))
						if activeErr != nil {
							if status.Code(activeErr) != codes.NotFound {
								return fmt.Errorf("check active bible plan %s: %w", activeID, activeErr)
							}
						} else {
							var activeDoc fsPlanDoc
							if err := activeSnap.DataTo(&activeDoc); err != nil {
								return fmt.Errorf("decode active bible plan %s: %w", activeID, err)
							}
							if PlanStatus(activeDoc.Status) != PlanStatusArchived {
								hasValidOther = true
							}
						}
					} else if !hasUserField {
						plans, err := r.loadPlansInTx(tx, uid)
						if err != nil {
							return err
						}
						if other := SelectFallbackActivePlan(plans, planID); other != nil {
							hasValidOther = true
						}
					}

					if !hasValidOther {
						nextSummary, err = r.buildSummaryForPlanInTx(tx, uid, &restored, localNow)
						if err != nil {
							return err
						}
						syncActive = true
					}
				}
			}
		} else if name != nil {
			storedID, hasUserField, timezone, err := r.resolveStoredActiveIDInTx(tx, userRef, summaryRef)
			if err != nil {
				return err
			}
			activeID := ""
			if storedID != nil {
				activeID = *storedID
			}
			if activeID == "" && !hasUserField {
				plans, err := r.loadPlansInTx(tx, uid)
				if err != nil {
					return err
				}
				if resolved := ResolveActivePlanID(plans, nil); resolved != nil {
					activeID = *resolved
				}
			}
			if activeID == planID && PlanStatus(d.Status) != PlanStatusArchived {
				localNow := activityTime(now, timezone)
				history, err := r.readingHistoryInTx(tx, uid, planID, d.ReadingHistory)
				if err != nil {
					return err
				}
				prevSum, hasPrevSum, err := r.readSummaryInTx(tx, summaryRef)
				if err != nil {
					return err
				}
				var recentDays map[string]int
				if hasPrevSum && prevSum.ActivePlanID != nil && *prevSum.ActivePlanID == planID && prevSum.RecentDays != nil {
					recentDays = prevSum.RecentDays
				} else {
					recentDays, err = r.loadRecentDaysInTx(tx, uid, planID, localNow)
					if err != nil {
						return err
					}
				}
				nextSummary = summaryFromPlanDoc(planID, d, history, recentDays, localNow)
				syncActive = true
			}
		}

		d.UpdatedAt = now
		if err := tx.Set(docRef, d); err != nil {
			return fmt.Errorf("update bible plan %s: %w", planID, err)
		}
		if syncActive {
			if err := r.writeActiveAndSummaryInTx(tx, userRef, summaryRef, nextSummary, now); err != nil {
				return err
			}
		}

		plan := docToPlan(planID, d)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, planID, plan, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("bible.updatePlan"); err != nil {
				return err
			}
		}

		updated = plan
		return nil
	})
	if err != nil {
		return Plan{}, err
	}

	return updated, nil
}

func (r *FirestoreRepository) DeletePlan(ctx context.Context, uid, planID string) error {
	docRef := r.plansCollection(uid).Doc(planID)
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)
	op := "bible.deletePlan:" + planID

	return r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		now := time.Now().UTC()

		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(planID)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
			r.readCount.Add(1)
			_, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				return nil
			}
		}

		r.readCount.Add(1)
		if _, err := tx.Get(docRef); err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrPlanNotFound
			}
			return fmt.Errorf("check bible plan %s: %w", planID, err)
		}

		actIter := tx.Documents(r.activityCollection(uid).Where("planId", "==", planID))
		var activityRefsToDelete []*firestore.DocumentRef
		for {
			actDoc, err := actIter.Next()
			if errors.Is(err, iterator.Done) {
				break
			}
			if err != nil {
				actIter.Stop()
				return fmt.Errorf("list bible activity for delete %s: %w", planID, err)
			}
			r.readCount.Add(1)
			activityRefsToDelete = append(activityRefsToDelete, actDoc.Ref)
		}
		actIter.Stop()

		storedID, hasUserField, timezone, err := r.resolveStoredActiveIDInTx(tx, userRef, summaryRef)
		if err != nil {
			return err
		}
		localNow := activityTime(now, timezone)
		activeID := ""
		if storedID != nil {
			activeID = *storedID
		}

		var (
			syncActive  bool
			nextSummary fsBibleSummary
		)
		if activeID == planID || !hasUserField {
			plans, err := r.loadPlansInTx(tx, uid)
			if err != nil {
				return err
			}
			remaining := make([]Plan, 0, len(plans))
			for _, p := range plans {
				if p.ID != planID {
					remaining = append(remaining, p)
				}
			}
			var target *Plan
			if activeID != "" && activeID != planID {
				resolvedID := ResolveActivePlanID(remaining, storedID)
				if resolvedID != nil {
					for i := range remaining {
						if remaining[i].ID == *resolvedID {
							target = &remaining[i]
							break
						}
					}
				}
			} else {
				target = SelectFallbackActivePlan(remaining, "")
			}
			nextSummary, err = r.buildSummaryForPlanInTx(tx, uid, target, localNow)
			if err != nil {
				return err
			}
			syncActive = true
		}

		if err := tx.Delete(docRef); err != nil {
			return fmt.Errorf("delete bible plan %s: %w", planID, err)
		}
		for _, actRef := range activityRefsToDelete {
			if err := tx.Delete(actRef); err != nil {
				return fmt.Errorf("delete bible activity %s: %w", actRef.ID, err)
			}
		}
		if syncActive {
			if err := r.writeActiveAndSummaryInTx(tx, userRef, summaryRef, nextSummary, now); err != nil {
				return err
			}
		}
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, planID, nil, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("bible.deletePlan"); err != nil {
				return err
			}
		}
		return nil
	})
}

func (r *FirestoreRepository) ToggleChapters(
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

func (r *FirestoreRepository) ToggleChaptersBatch(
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

func (r *FirestoreRepository) toggleItems(
	ctx context.Context,
	uid, planID, op string,
	payload any,
	items []ChapterBatchItem,
	completed bool,
) (Plan, error) {
	planRef := r.plansCollection(uid).Doc(planID)
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)

	now := r.now().UTC()
	var (
		idempRef *firestore.DocumentRef
		idempKey string
		reqHash  string
	)
	if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
		var hashErr error
		reqHash, hashErr = idempotency.HashPayload(payload)
		if hashErr != nil {
			return Plan{}, hashErr
		}
		idempKey = key
		idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
	}

	predictedMonth := activityTime(now, DefaultTimezone).Format(activityMonth)
	var predictedActRef *firestore.DocumentRef
	if completed {
		predictedActRef = r.activityCollection(uid).Doc(planID + "_" + predictedMonth)
	}

	refs := make([]*firestore.DocumentRef, 0, 5)
	refs = append(refs, planRef, userRef, summaryRef)
	idempIdx := -1
	if idempRef != nil {
		idempIdx = len(refs)
		refs = append(refs, idempRef)
	}
	actIdx := -1
	if predictedActRef != nil {
		actIdx = len(refs)
		refs = append(refs, predictedActRef)
	}

	var updatedPlan Plan
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		updatedPlan = Plan{}

		r.readCount.Add(int64(len(refs)))
		snaps, err := tx.GetAll(refs)
		if err != nil {
			return fmt.Errorf("batch read bible toggle docs for %s: %w", planID, err)
		}

		planSnap := snaps[0]
		userSnap := snaps[1]
		summarySnap := snaps[2]

		if idempIdx >= 0 {
			rec, hit, checkErr := idempotency.CheckSnapshot(snaps[idempIdx], reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				decoded, decErr := idempotency.DecodeResponse[Plan](rec)
				if decErr != nil {
					return decErr
				}
				updatedPlan = decoded
				return nil
			}
		}

		if !planSnap.Exists() {
			return ErrPlanNotFound
		}

		var d fsPlanDoc
		if err := planSnap.DataTo(&d); err != nil {
			return err
		}
		if d.CompletedChapters == nil {
			d.CompletedChapters = make(map[string][]int)
		}

		totalCount, addedDelta, nextLastRead := applyChapterBatch(d.CompletedChapters, d.LastRead, items, completed, now)
		d.CompletedCount = totalCount
		d.LastRead = nextLastRead
		d.UpdatedAt = now
		if totalCount >= TotalBibleChapters {
			if PlanStatus(d.Status) != PlanStatusArchived {
				d.Status = string(PlanStatusCompleted)
			}
			if d.FinishedAt == nil {
				d.FinishedAt = &now
			}
		} else if PlanStatus(d.Status) != PlanStatusArchived {
			d.Status = string(PlanStatusActive)
			d.FinishedAt = nil
		}

		settings, err := decodeUserSettingsSnapshot(userSnap)
		if err != nil {
			return err
		}
		prevSum, hasPrevSum, err := decodeSummarySnapshot(summarySnap)
		if err != nil {
			return err
		}
		storedID, hasUserField, timezone := resolveStoredActiveIDFromSnapshots(settings, prevSum, hasPrevSum)
		localNow := activityTime(now, timezone)
		month := localNow.Format(activityMonth)
		dayKey := localNow.Format(activityDate)
		d.ReadingHistory, err = r.readingHistoryInTx(tx, uid, planID, d.ReadingHistory)
		if err != nil {
			return err
		}

		var actRef *firestore.DocumentRef
		var actDoc fsActivityDoc
		if addedDelta > 0 {
			actRef = r.activityCollection(uid).Doc(planID + "_" + month)
			var actSnap *firestore.DocumentSnapshot
			if actIdx >= 0 && month == predictedMonth {
				actSnap = snaps[actIdx]
			} else {
				r.readCount.Add(1)
				var actErr error
				actSnap, actErr = tx.Get(actRef)
				if actErr != nil && status.Code(actErr) != codes.NotFound {
					return actErr
				}
			}
			if actSnap == nil || !actSnap.Exists() {
				actDoc = fsActivityDoc{
					PlanID: planID,
					Month:  month,
					Days:   map[string]int{},
				}
			} else if err := actSnap.DataTo(&actDoc); err != nil {
				return err
			}
			if actDoc.Days == nil {
				actDoc.Days = make(map[string]int)
			}
			d.ReadingHistory.record(localNow)
			actDoc.Days[dayKey] += addedDelta
			totalInMonth := 0
			for _, count := range actDoc.Days {
				totalInMonth += count
			}
			actDoc.TotalChaptersInMonth = totalInMonth
			actDoc.UpdatedAt = now
		}

		activeID := ""
		if storedID != nil {
			activeID = *storedID
		}
		if activeID == "" && !hasUserField {
			plans, err := r.loadPlansInTx(tx, uid)
			if err != nil {
				return err
			}
			if resolved := ResolveActivePlanID(plans, nil); resolved != nil {
				activeID = *resolved
			}
		}

		isActivePlan := PlanStatus(d.Status) != PlanStatusArchived && activeID == planID
		var nextSummary fsBibleSummary
		if isActivePlan {
			var recentDays map[string]int
			if hasPrevSum && prevSum.ActivePlanID != nil && *prevSum.ActivePlanID == planID && prevSum.RecentDays != nil {
				recentDays = make(map[string]int, len(prevSum.RecentDays)+1)
				for k, v := range prevSum.RecentDays {
					recentDays[k] = v
				}
				if addedDelta > 0 {
					recentDays[dayKey] = actDoc.Days[dayKey]
				}
			} else {
				recentDays, err = r.loadRecentDaysInTx(tx, uid, planID, localNow)
				if err != nil {
					return err
				}
				if addedDelta > 0 {
					recentDays[dayKey] = actDoc.Days[dayKey]
				}
			}
			nextSummary = summaryFromPlanDoc(planID, d, d.ReadingHistory, recentDays, localNow)
		}

		if err := tx.Set(planRef, d); err != nil {
			return err
		}
		if addedDelta > 0 {
			if err := tx.Set(actRef, actDoc); err != nil {
				return err
			}
		}
		if isActivePlan {
			if !hasUserField {
				if err := r.writeActiveAndSummaryInTx(tx, userRef, summaryRef, nextSummary, now); err != nil {
					return err
				}
			} else if err := tx.Set(summaryRef, map[string]any{
				"bible":     nextSummary,
				"updatedAt": now,
			}, firestore.MergeAll); err != nil {
				return fmt.Errorf("sync bible summary: %w", err)
			}
		}

		plan := docToPlan(planID, d)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, planID, plan, now); err != nil {
				return err
			}
		}
		if r.beforeTxCommit != nil {
			if err := r.beforeTxCommit("bible.toggle"); err != nil {
				return err
			}
		}

		updatedPlan = plan
		return nil
	})
	if err != nil {
		return Plan{}, err
	}

	return updatedPlan, nil
}

func decodeMonthSnapshot(snap *firestore.DocumentSnapshot, month string) (map[string]int, error) {
	if snap == nil || !snap.Exists() {
		return map[string]int{}, nil
	}
	doc := fsActivityDoc{Days: map[string]int{}}
	if err := snap.DataTo(&doc); err != nil {
		return nil, fmt.Errorf("decode bible activity for %s: %w", month, err)
	}
	if doc.Days == nil {
		doc.Days = map[string]int{}
	}
	return doc.Days, nil
}

func (r *FirestoreRepository) readMonthInTx(tx *firestore.Transaction, uid, planID, month string) (map[string]int, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(r.activityCollection(uid).Doc(planID + "_" + month))
	if status.Code(err) == codes.NotFound {
		return map[string]int{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read bible activity for %s: %w", month, err)
	}
	return decodeMonthSnapshot(snap, month)
}

func (r *FirestoreRepository) GetActivity(ctx context.Context, uid, planID, month string) (ActivityResponse, error) {
	now := r.now()
	planRef := r.plansCollection(uid).Doc(planID)
	userRef := r.userDoc(uid)

	// Fast non-transactional path: fetch known refs via GetAll without guessing timezone-dependent months.
	if month != "" {
		refs := []*firestore.DocumentRef{
			planRef,
			userRef,
			r.activityCollection(uid).Doc(planID + "_" + month),
		}
		r.readCount.Add(int64(len(refs)))
		snaps, err := r.client.GetAll(ctx, refs)
		if err != nil {
			return ActivityResponse{}, fmt.Errorf("read bible activity bundle %s: %w", planID, err)
		}
		if !snaps[0].Exists() {
			return ActivityResponse{}, ErrPlanNotFound
		}
		var plan fsPlanDoc
		if err := snaps[0].DataTo(&plan); err != nil {
			return ActivityResponse{}, fmt.Errorf("decode bible plan %s: %w", planID, err)
		}
		if plan.ReadingHistory != nil {
			settings, err := decodeUserSettingsSnapshot(snaps[1])
			if err != nil {
				return ActivityResponse{}, err
			}
			today := activityTime(now, settings.timezone)
			days, err := decodeMonthSnapshot(snaps[2], month)
			if err != nil {
				return ActivityResponse{}, err
			}
			return newActivityResponse(planID, month, today, days, nil, plan.ReadingHistory.streak()), nil
		}
	} else {
		refs := []*firestore.DocumentRef{planRef, userRef}
		r.readCount.Add(int64(len(refs)))
		snaps, err := r.client.GetAll(ctx, refs)
		if err != nil {
			return ActivityResponse{}, fmt.Errorf("read bible activity header %s: %w", planID, err)
		}
		if !snaps[0].Exists() {
			return ActivityResponse{}, ErrPlanNotFound
		}
		var plan fsPlanDoc
		if err := snaps[0].DataTo(&plan); err != nil {
			return ActivityResponse{}, fmt.Errorf("decode bible plan %s: %w", planID, err)
		}
		if plan.ReadingHistory != nil {
			settings, err := decodeUserSettingsSnapshot(snaps[1])
			if err != nil {
				return ActivityResponse{}, err
			}
			today := activityTime(now, settings.timezone)
			requestedMonth := today.Format(activityMonth)
			previousMonth := today.AddDate(0, 0, -6).Format(activityMonth)
			monthRefs := []*firestore.DocumentRef{
				r.activityCollection(uid).Doc(planID + "_" + requestedMonth),
			}
			if previousMonth != requestedMonth {
				monthRefs = append(monthRefs, r.activityCollection(uid).Doc(planID+"_"+previousMonth))
			}
			r.readCount.Add(int64(len(monthRefs)))
			monthSnaps, err := r.client.GetAll(ctx, monthRefs)
			if err != nil {
				return ActivityResponse{}, fmt.Errorf("read bible activity months for %s: %w", planID, err)
			}
			days, err := decodeMonthSnapshot(monthSnaps[0], requestedMonth)
			if err != nil {
				return ActivityResponse{}, err
			}
			var previousDays map[string]int
			if len(monthSnaps) > 1 {
				previousDays, err = decodeMonthSnapshot(monthSnaps[1], previousMonth)
				if err != nil {
					return ActivityResponse{}, err
				}
			}
			recent := recentActivityDays(today, days, previousDays)
			return newActivityResponse(planID, requestedMonth, today, days, recent, plan.ReadingHistory.streak()), nil
		}
	}

	// Legacy migration fallback: initialize readingHistory inside a transaction.
	var response ActivityResponse
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		r.readCount.Add(1)
		snap, err := tx.Get(planRef)
		if status.Code(err) == codes.NotFound {
			return ErrPlanNotFound
		}
		if err != nil {
			return fmt.Errorf("read bible plan %s: %w", planID, err)
		}
		var plan fsPlanDoc
		if err := snap.DataTo(&plan); err != nil {
			return fmt.Errorf("decode bible plan %s: %w", planID, err)
		}
		settings, err := r.readUserSettingsInTx(tx, userRef)
		if err != nil {
			return err
		}
		today := activityTime(now, settings.timezone)
		requestedMonth := month
		if requestedMonth == "" {
			requestedMonth = today.Format(activityMonth)
		}

		days, err := r.readMonthInTx(tx, uid, planID, requestedMonth)
		if err != nil {
			return err
		}
		var recent map[string]int
		if month == "" {
			var previousDays map[string]int
			previousMonth := today.AddDate(0, 0, -6).Format(activityMonth)
			if previousMonth != requestedMonth {
				previousDays, err = r.readMonthInTx(tx, uid, planID, previousMonth)
				if err != nil {
					return err
				}
			}
			recent = recentActivityDays(today, days, previousDays)
		}

		history, err := r.readingHistoryInTx(tx, uid, planID, plan.ReadingHistory)
		if err != nil {
			return err
		}
		if plan.ReadingHistory == nil {
			if err := tx.Update(planRef, []firestore.Update{{Path: "readingHistory", Value: history}}); err != nil {
				return fmt.Errorf("initialize bible reading history: %w", err)
			}
		}
		response = newActivityResponse(planID, requestedMonth, today, days, recent, history.streak())
		return nil
	})
	if err != nil {
		return ActivityResponse{}, err
	}
	return response, nil
}

type userBibleSettings struct {
	activePlanID  *string
	hasActivePlan bool
	timezone      string
}

func decodeUserSettingsSnapshot(snap *firestore.DocumentSnapshot) (userBibleSettings, error) {
	if snap == nil || !snap.Exists() {
		return userBibleSettings{}, nil
	}
	values := snap.Data()
	timezone, _ := values["timezone"].(string)
	rawID, hasActivePlan := values["activeBiblePlanId"]
	settings := userBibleSettings{hasActivePlan: hasActivePlan, timezone: timezone}
	if id, ok := rawID.(string); ok && strings.TrimSpace(id) != "" {
		id = strings.TrimSpace(id)
		settings.activePlanID = &id
	}
	return settings, nil
}

func resolveStoredActiveIDFromSnapshots(
	settings userBibleSettings,
	previous fsBibleSummary,
	hasSummary bool,
) (*string, bool, string) {
	if settings.hasActivePlan {
		return settings.activePlanID, true, settings.timezone
	}
	if hasSummary && previous.ActivePlanID != nil {
		if trimmed := strings.TrimSpace(*previous.ActivePlanID); trimmed != "" {
			return &trimmed, false, settings.timezone
		}
	}
	return nil, false, settings.timezone
}

func (r *FirestoreRepository) readUserSettingsInTx(tx *firestore.Transaction, userRef *firestore.DocumentRef) (userBibleSettings, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(userRef)
	if status.Code(err) == codes.NotFound {
		return userBibleSettings{}, nil
	}
	if err != nil {
		return userBibleSettings{}, fmt.Errorf("read user bible settings: %w", err)
	}
	return decodeUserSettingsSnapshot(snap)
}

func (r *FirestoreRepository) resolveStoredActiveIDInTx(
	tx *firestore.Transaction,
	userRef, summaryRef *firestore.DocumentRef,
) (*string, bool, string, error) {
	settings, err := r.readUserSettingsInTx(tx, userRef)
	if err != nil {
		return nil, false, "", err
	}
	if settings.hasActivePlan {
		return settings.activePlanID, true, settings.timezone, nil
	}
	previous, hasSummary, err := r.readSummaryInTx(tx, summaryRef)
	if err != nil {
		return nil, false, "", err
	}
	if hasSummary && previous.ActivePlanID != nil {
		if trimmed := strings.TrimSpace(*previous.ActivePlanID); trimmed != "" {
			return &trimmed, false, settings.timezone, nil
		}
	}
	return nil, false, settings.timezone, nil
}
func (r *FirestoreRepository) loadPlansInTx(tx *firestore.Transaction, uid string) ([]Plan, error) {
	iter := tx.Documents(r.plansCollection(uid).OrderBy("startedAt", firestore.Desc))
	defer iter.Stop()

	plans := make([]Plan, 0)
	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("iterate bible plans: %w", err)
		}
		r.readCount.Add(1)
		var d fsPlanDoc
		if err := doc.DataTo(&d); err != nil {
			return nil, fmt.Errorf("decode bible plan %s: %w", doc.Ref.ID, err)
		}
		plans = append(plans, docToPlan(doc.Ref.ID, d))
	}
	return plans, nil
}

func summaryFromPlanDoc(id string, d fsPlanDoc, history *readingHistory, recentDays map[string]int, localNow time.Time) fsBibleSummary {
	streak := history.streak()
	chaptersRead, completedBooks, otChapters, ntChapters, bookCounts := ComputeProgressCounts(d.CompletedChapters)
	name := d.Name
	summary := fsBibleSummary{
		ActivePlanID:             &id,
		ActivePlanName:           &name,
		ChaptersRead:             chaptersRead,
		TotalChapters:            TotalBibleChapters,
		CompletedBooks:           completedBooks,
		OldTestamentChaptersRead: otChapters,
		NewTestamentChaptersRead: ntChapters,
		BookChapterCounts:        bookCounts,
		CurrentStreakDays:        streak.trailing,
		LongestStreakDays:        streak.longest,
		RecentDays:               pruneRecentDays(recentDays, localNow),
	}
	if !streak.last.IsZero() {
		date := streak.last.Format(activityDate)
		summary.LastReadDate = &date
	}
	return summary
}

func (r *FirestoreRepository) loadRecentDaysInTx(tx *firestore.Transaction, uid, planID string, today time.Time) (map[string]int, error) {
	currentMonth := today.Format(activityMonth)
	currentDays, err := r.readMonthInTx(tx, uid, planID, currentMonth)
	if err != nil {
		return nil, err
	}
	var previousDays map[string]int
	previousMonth := today.AddDate(0, 0, -6).Format(activityMonth)
	if previousMonth != currentMonth {
		previousDays, err = r.readMonthInTx(tx, uid, planID, previousMonth)
		if err != nil {
			return nil, err
		}
	}
	return recentActivityDays(today, currentDays, previousDays), nil
}

func (r *FirestoreRepository) readingHistoryInTx(tx *firestore.Transaction, uid, planID string, history *readingHistory) (*readingHistory, error) {
	if history != nil {
		return history, nil
	}
	days, err := r.loadActivityDaysInTx(tx, uid, planID)
	if err != nil {
		return nil, err
	}
	return newReadingHistory(days), nil
}

func (r *FirestoreRepository) buildSummaryForPlanInTx(tx *firestore.Transaction, uid string, plan *Plan, localNow time.Time) (fsBibleSummary, error) {
	if plan == nil {
		return fsBibleSummary{
			TotalChapters:     TotalBibleChapters,
			BookChapterCounts: map[string]int{},
			RecentDays:        map[string]int{},
		}, nil
	}
	r.readCount.Add(1)
	snap, err := tx.Get(r.plansCollection(uid).Doc(plan.ID))
	if err != nil {
		return fsBibleSummary{}, fmt.Errorf("read bible plan %s: %w", plan.ID, err)
	}
	var doc fsPlanDoc
	if err := snap.DataTo(&doc); err != nil {
		return fsBibleSummary{}, fmt.Errorf("decode bible plan %s: %w", plan.ID, err)
	}
	history, err := r.readingHistoryInTx(tx, uid, plan.ID, doc.ReadingHistory)
	if err != nil {
		return fsBibleSummary{}, err
	}
	recentDays, err := r.loadRecentDaysInTx(tx, uid, plan.ID, localNow)
	if err != nil {
		return fsBibleSummary{}, err
	}
	return summaryFromPlanDoc(plan.ID, doc, history, recentDays, localNow), nil
}
func (r *FirestoreRepository) writeActiveAndSummaryInTx(
	tx *firestore.Transaction,
	userRef, summaryRef *firestore.DocumentRef,
	nextSummary fsBibleSummary,
	now time.Time,
) error {
	var activeVal any
	if nextSummary.ActivePlanID != nil {
		activeVal = *nextSummary.ActivePlanID
	}
	if err := tx.Set(userRef, map[string]any{
		"activeBiblePlanId": activeVal,
		"updatedAt":         now,
	}, firestore.MergeAll); err != nil {
		return fmt.Errorf("sync user active bible plan: %w", err)
	}
	if err := tx.Set(summaryRef, map[string]any{
		"bible":     nextSummary,
		"updatedAt": now,
	}, firestore.MergeAll); err != nil {
		return fmt.Errorf("sync bible summary: %w", err)
	}
	return nil
}

func decodeSummarySnapshot(snap *firestore.DocumentSnapshot) (fsBibleSummary, bool, error) {
	if snap == nil || !snap.Exists() {
		return fsBibleSummary{}, false, nil
	}

	var raw struct {
		Bible *fsBibleSummary `firestore:"bible"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return fsBibleSummary{}, false, fmt.Errorf("decode bible summary: %w", err)
	}
	if raw.Bible == nil {
		return fsBibleSummary{}, false, nil
	}
	return *raw.Bible, true, nil
}

func (r *FirestoreRepository) readSummaryInTx(tx *firestore.Transaction, summaryRef *firestore.DocumentRef) (fsBibleSummary, bool, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(summaryRef)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return fsBibleSummary{}, false, nil
		}
		return fsBibleSummary{}, false, fmt.Errorf("read bible summary: %w", err)
	}

	return decodeSummarySnapshot(snap)
}

func (r *FirestoreRepository) loadActivityDaysInTx(tx *firestore.Transaction, uid, planID string) (map[string]int, error) {
	iter := tx.Documents(r.activityCollection(uid).Where("planId", "==", planID))
	defer iter.Stop()

	allDays := make(map[string]int)
	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("iterate bible activity: %w", err)
		}
		r.readCount.Add(1)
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

func (r *FirestoreRepository) ReconcileSummary(ctx context.Context, uid string) (Summary, error) {
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)
	var reconciled Summary

	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		reconciled = Summary{
			TotalChapters: TotalBibleChapters,
		}
		now := r.now().UTC()

		storedID, _, timezone, sumErr := r.resolveStoredActiveIDInTx(tx, userRef, summaryRef)
		if sumErr != nil {
			return sumErr
		}

		plans, err := r.loadPlansInTx(tx, uid)
		if err != nil {
			return err
		}

		var selected *Plan
		if resolvedID := ResolveActivePlanID(plans, storedID); resolvedID != nil {
			for i := range plans {
				if plans[i].ID == *resolvedID {
					selected = &plans[i]
					break
				}
			}
		}

		localNow := activityTime(now, timezone)
		nextSummary, err := r.buildSummaryForPlanInTx(tx, uid, selected, localNow)
		if err != nil {
			return err
		}

		if err := r.writeActiveAndSummaryInTx(tx, userRef, summaryRef, nextSummary, now); err != nil {
			return err
		}

		reconciled = nextSummary.toSummary(localNow)
		return nil
	})
	if err != nil {
		return Summary{}, err
	}

	return reconciled, nil
}

func (r *FirestoreRepository) ActiveSummary(ctx context.Context, uid string) (Summary, error) {
	now := r.now()
	summary := EmptySummary(now, DefaultTimezone)

	snap, err := r.summaryDoc(uid).Get(ctx)
	if err == nil {
		var raw struct {
			Bible    *fsBibleSummary `firestore:"bible"`
			Timezone string          `firestore:"timezone"`
		}
		if err := snap.DataTo(&raw); err == nil && raw.Bible != nil {
			return raw.Bible.toSummary(activityTime(now, raw.Timezone)), nil
		}
	} else if status.Code(err) != codes.NotFound {
		return summary, fmt.Errorf("read bible summary: %w", err)
	}

	storedID, err := r.GetActivePlanID(ctx, uid)
	if err != nil {
		return summary, err
	}
	plans, err := r.ListPlans(ctx, uid)
	if err != nil {
		return summary, err
	}
	resolvedID := ResolveActivePlanID(plans, storedID)
	if resolvedID == nil {
		return summary, nil
	}
	for _, p := range plans {
		if p.ID == *resolvedID {
			id := p.ID
			name := p.Name
			chaptersRead, completedBooks, otChapters, ntChapters, bookCounts := ComputeProgressCounts(p.CompletedChapters)
			summary.ActivePlanID = &id
			summary.ActivePlanName = &name
			summary.ChaptersRead = chaptersRead
			summary.CompletedBooks = completedBooks
			summary.OldTestamentChaptersRead = otChapters
			summary.NewTestamentChaptersRead = ntChapters
			summary.BookChapterCounts = bookCounts
			activity, err := r.GetActivity(ctx, uid, id, "")
			if err != nil {
				return Summary{}, err
			}
			summary.CurrentStreakDays = activity.CurrentStreakDays
			summary.LongestStreakDays = activity.LongestStreakDays
			summary.Today = activity.Today
			if activity.RecentDays != nil {
				summary.RecentDays = activity.RecentDays
			}
			break
		}
	}

	return summary, nil
}

func (r *FirestoreRepository) ExportActivity(ctx context.Context, uid string) ([]ActivityMonth, error) {
	docs, err := r.activityCollection(uid).Documents(ctx).GetAll()
	if err != nil {
		return nil, fmt.Errorf("list bible activity for export: %w", err)
	}
	r.readCount.Add(int64(max(1, len(docs))))

	out := make([]ActivityMonth, 0, len(docs))
	for _, doc := range docs {
		var raw fsActivityDoc
		if err := doc.DataTo(&raw); err != nil {
			return nil, fmt.Errorf("decode bible activity %s: %w", doc.Ref.ID, err)
		}
		days := make(map[string]int, len(raw.Days))
		total := 0
		for k, v := range raw.Days {
			if v > 0 {
				days[k] = v
				total += v
			}
		}
		if raw.TotalChaptersInMonth > total {
			total = raw.TotalChaptersInMonth
		}
		out = append(out, ActivityMonth{
			PlanID:               raw.PlanID,
			Month:                raw.Month,
			Days:                 days,
			TotalChaptersInMonth: total,
		})
	}

	slices.SortFunc(out, func(a, b ActivityMonth) int {
		if cmp := strings.Compare(a.PlanID, b.PlanID); cmp != 0 {
			return cmp
		}
		return strings.Compare(a.Month, b.Month)
	})
	return out, nil
}
