package bible

import (
	"context"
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
	beforeTxCommit func(op string) error
	readCount      atomic.Int64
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

type fsBibleSummary struct {
	ActivePlanID      *string `firestore:"activePlanId"`
	ChaptersRead      int     `firestore:"chaptersRead"`
	TotalChapters     int     `firestore:"totalChapters"`
	CurrentStreakDays int     `firestore:"currentStreakDays"`
	LongestStreakDays int     `firestore:"longestStreakDays"`
	LastReadDate      *string `firestore:"lastReadDate"`
}

func (s fsBibleSummary) toSummary() Summary {
	var activePlanID *string
	if s.ActivePlanID != nil {
		copied := *s.ActivePlanID
		activePlanID = &copied
	}
	return Summary{
		ActivePlanID:      activePlanID,
		ChaptersRead:      s.ChaptersRead,
		TotalChapters:     s.TotalChapters,
		CurrentStreakDays: s.CurrentStreakDays,
		LongestStreakDays: s.LongestStreakDays,
	}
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
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)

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
	plan := docToPlan(docRef.ID, d)
	payload := struct {
		Name     string   `json:"name"`
		PlanType PlanType `json:"planType"`
	}{Name: name, PlanType: planType}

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

		activeID := docRef.ID
		bibleSummary := fsBibleSummary{
			ActivePlanID:      &activeID,
			ChaptersRead:      0,
			TotalChapters:     TotalBibleChapters,
			CurrentStreakDays: 0,
			LongestStreakDays: 0,
			LastReadDate:      nil,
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
		return nil, nil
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

		plan := docToPlan(planID, d)
		nextSummary, err := r.buildSummaryForPlanInTx(tx, uid, &plan, now)
		if err != nil {
			return err
		}

		if err := r.writeActiveAndSummaryInTx(tx, userRef, summaryRef, nextSummary, now); err != nil {
			return err
		}
		summary := nextSummary.toSummary()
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
) (Plan, error) {
	docRef := r.plansCollection(uid).Doc(planID)
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)
	op := "bible.updatePlan:" + planID
	payload := struct {
		Name   *string     `json:"name"`
		Status *PlanStatus `json:"status"`
	}{Name: name, Status: planStatus}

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

			storedID, hasUserField, _, _, err := r.resolveStoredActiveIDInTx(tx, userRef, summaryRef)
			if err != nil {
				return err
			}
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
					nextSummary, err = r.buildSummaryForPlanInTx(tx, uid, fallback, now)
					if err != nil {
						return err
					}
					syncActive = true
				}
			case PlanStatusActive:
				restored := docToPlan(planID, d)
				restored.UpdatedAt = now
				if activeID == planID {
					nextSummary, err = r.buildSummaryForPlanInTx(tx, uid, &restored, now)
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
						nextSummary, err = r.buildSummaryForPlanInTx(tx, uid, &restored, now)
						if err != nil {
							return err
						}
						syncActive = true
					}
				}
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
			if err == iterator.Done {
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

		storedID, hasUserField, _, _, err := r.resolveStoredActiveIDInTx(tx, userRef, summaryRef)
		if err != nil {
			return err
		}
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
			nextSummary, err = r.buildSummaryForPlanInTx(tx, uid, target, now)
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
	for _, chapter := range chapters {
		if !IsValidChapter(bookCode, chapter) {
			return Plan{}, fmt.Errorf("%w: %s %d", ErrInvalidChapter, bookCode, chapter)
		}
	}

	planRef := r.plansCollection(uid).Doc(planID)
	userRef := r.userDoc(uid)
	summaryRef := r.summaryDoc(uid)
	op := "bible.toggle:" + planID
	payload := struct {
		BookCode  string `json:"bookCode"`
		Chapters  []int  `json:"chapters"`
		Completed bool   `json:"completed"`
	}{BookCode: bookCode, Chapters: chapters, Completed: completed}

	var updatedPlan Plan
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		updatedPlan = Plan{}
		now := time.Now().UTC()
		month := now.Format("2006-01")
		dayKey := now.Format("2006-01-02")
		yesterdayStr := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC).
			AddDate(0, 0, -1).
			Format("2006-01-02")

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
				updatedPlan = decoded
				return nil
			}
		}

		r.readCount.Add(1)
		snap, err := tx.Get(planRef)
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

		var actRef *firestore.DocumentRef
		var actDoc fsActivityDoc
		if addedDelta > 0 {
			actRef = r.activityCollection(uid).Doc(planID + "_" + month)
			r.readCount.Add(1)
			actSnap, actErr := tx.Get(actRef)
			if actErr != nil {
				if status.Code(actErr) != codes.NotFound {
					return actErr
				}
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
			actDoc.Days[dayKey] += addedDelta
			totalInMonth := 0
			for _, count := range actDoc.Days {
				totalInMonth += count
			}
			actDoc.TotalChaptersInMonth = totalInMonth
			actDoc.UpdatedAt = now
		}

		storedID, hasUserField, prevSummary, hasSummary, sumErr := r.resolveStoredActiveIDInTx(tx, userRef, summaryRef)
		if sumErr != nil {
			return sumErr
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
			canUseFastPath := hasSummary && prevSummary.ActivePlanID != nil && *prevSummary.ActivePlanID == planID &&
				((prevSummary.LastReadDate != nil && (*prevSummary.LastReadDate != yesterdayStr || prevSummary.CurrentStreakDays > 0)) ||
					(prevSummary.CurrentStreakDays == 0 && prevSummary.LongestStreakDays == 0))

			var currentStreak, longestStreak int
			var lastReadDate *string
			if canUseFastPath {
				currentStreak, longestStreak, lastReadDate = AdvanceStreak(
					prevSummary.CurrentStreakDays,
					prevSummary.LongestStreakDays,
					prevSummary.LastReadDate,
					dayKey,
					now,
					addedDelta,
				)
			} else {
				allDays, err := r.loadActivityDaysInTx(tx, uid, planID)
				if err != nil {
					return err
				}
				if addedDelta > 0 {
					allDays[dayKey] += addedDelta
				}
				currentStreak, longestStreak = CalculateStreak(allDays, now)
				lastReadDate = LatestActiveDay(allDays)
			}

			summaryActiveID := planID
			nextSummary = fsBibleSummary{
				ActivePlanID:      &summaryActiveID,
				ChaptersRead:      totalCount,
				TotalChapters:     TotalBibleChapters,
				CurrentStreakDays: currentStreak,
				LongestStreakDays: longestStreak,
				LastReadDate:      lastReadDate,
			}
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

func (r *FirestoreRepository) readUserActivePlanInTx(tx *firestore.Transaction, userRef *firestore.DocumentRef) (*string, bool, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(userRef)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return nil, false, nil
		}
		return nil, false, fmt.Errorf("read user active bible plan: %w", err)
	}

	rawVal, exists := snap.Data()["activeBiblePlanId"]
	if !exists {
		return nil, false, nil
	}
	if rawVal == nil {
		return nil, true, nil
	}
	str, ok := rawVal.(string)
	if !ok {
		return nil, true, nil
	}
	trimmed := strings.TrimSpace(str)
	if trimmed == "" {
		return nil, true, nil
	}
	return &trimmed, true, nil
}

func (r *FirestoreRepository) resolveStoredActiveIDInTx(
	tx *firestore.Transaction,
	userRef, summaryRef *firestore.DocumentRef,
) (storedID *string, hasUserField bool, prevSummary fsBibleSummary, hasSummary bool, err error) {
	userActiveID, hasUserField, err := r.readUserActivePlanInTx(tx, userRef)
	if err != nil {
		return nil, false, fsBibleSummary{}, false, err
	}
	prevSummary, hasSummary, err = r.readSummaryInTx(tx, summaryRef)
	if err != nil {
		return nil, false, fsBibleSummary{}, false, err
	}
	if hasUserField {
		storedID = userActiveID
	} else if hasSummary && prevSummary.ActivePlanID != nil {
		trimmed := strings.TrimSpace(*prevSummary.ActivePlanID)
		if trimmed != "" {
			storedID = &trimmed
		}
	}
	return storedID, hasUserField, prevSummary, hasSummary, nil
}

func (r *FirestoreRepository) loadPlansInTx(tx *firestore.Transaction, uid string) ([]Plan, error) {
	iter := tx.Documents(r.plansCollection(uid).OrderBy("startedAt", firestore.Desc))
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
		r.readCount.Add(1)
		var d fsPlanDoc
		if err := doc.DataTo(&d); err != nil {
			return nil, fmt.Errorf("decode bible plan %s: %w", doc.Ref.ID, err)
		}
		plans = append(plans, docToPlan(doc.Ref.ID, d))
	}
	return plans, nil
}

func (r *FirestoreRepository) buildSummaryForPlanInTx(
	tx *firestore.Transaction,
	uid string,
	plan *Plan,
	now time.Time,
) (fsBibleSummary, error) {
	next := fsBibleSummary{
		TotalChapters: TotalBibleChapters,
	}
	if plan == nil {
		return next, nil
	}
	allDays, err := r.loadActivityDaysInTx(tx, uid, plan.ID)
	if err != nil {
		return fsBibleSummary{}, err
	}
	currentStreak, longestStreak := CalculateStreak(allDays, now)
	id := plan.ID
	next.ActivePlanID = &id
	next.ChaptersRead = plan.CompletedCount
	next.CurrentStreakDays = currentStreak
	next.LongestStreakDays = longestStreak
	next.LastReadDate = LatestActiveDay(allDays)
	return next, nil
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

func (r *FirestoreRepository) readSummaryInTx(tx *firestore.Transaction, summaryRef *firestore.DocumentRef) (fsBibleSummary, bool, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(summaryRef)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return fsBibleSummary{}, false, nil
		}
		return fsBibleSummary{}, false, fmt.Errorf("read bible summary: %w", err)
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

func (r *FirestoreRepository) loadActivityDaysInTx(tx *firestore.Transaction, uid, planID string) (map[string]int, error) {
	iter := tx.Documents(r.activityCollection(uid).Where("planId", "==", planID))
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
		now := time.Now().UTC()

		storedID, _, _, _, sumErr := r.resolveStoredActiveIDInTx(tx, userRef, summaryRef)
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

		nextSummary, err := r.buildSummaryForPlanInTx(tx, uid, selected, now)
		if err != nil {
			return err
		}

		if err := r.writeActiveAndSummaryInTx(tx, userRef, summaryRef, nextSummary, now); err != nil {
			return err
		}

		reconciled = nextSummary.toSummary()
		return nil
	})
	if err != nil {
		return Summary{}, err
	}

	return reconciled, nil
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
			summary.ActivePlanID = &id
			summary.ChaptersRead = p.CompletedCount
			allDays, err := r.loadAllActivityDays(ctx, uid, id)
			if err == nil {
				summary.CurrentStreakDays, summary.LongestStreakDays = CalculateStreak(allDays, time.Now().UTC())
			}
			break
		}
	}

	return summary, nil
}
