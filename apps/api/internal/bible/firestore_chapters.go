package bible

import (
	"context"
	"fmt"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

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
