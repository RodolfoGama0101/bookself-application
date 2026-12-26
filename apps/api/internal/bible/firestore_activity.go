package bible

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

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
