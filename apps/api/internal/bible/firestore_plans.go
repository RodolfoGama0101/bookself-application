package bible

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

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
