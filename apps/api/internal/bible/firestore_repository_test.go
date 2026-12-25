package bible

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"google.golang.org/api/iterator"
)

func newTestFirestoreClient(t *testing.T) *firestore.Client {
	t.Helper()
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	client, err := firestore.NewClient(context.Background(), "bookself-local")
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	t.Cleanup(func() {
		_ = client.Close()
	})
	return client
}

func uniqueBibleUID(name string) string {
	return fmt.Sprintf("test-bible-%s-%d", name, time.Now().UnixNano())
}

func TestFirestoreBibleAtomicToggleAndConcurrency(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBibleUID("concurrency")

	plan, err := repo.CreatePlan(ctx, uid, "Plano Anual", PlanTypeSequential, nil)
	if err != nil {
		t.Fatalf("CreatePlan failed: %v", err)
	}

	summary, err := repo.ActiveSummary(ctx, uid)
	if err != nil {
		t.Fatalf("ActiveSummary failed: %v", err)
	}
	if summary.ActivePlanID == nil || *summary.ActivePlanID != plan.ID || summary.ChaptersRead != 0 {
		t.Fatalf("unexpected initial bible summary: %+v", summary)
	}

	// Concurrent chapter toggles across different books + concurrent plan rename
	var wg sync.WaitGroup
	errs := make(chan error, 4)

	wg.Add(4)
	go func() {
		defer wg.Done()
		_, err := repo.ToggleChapters(ctx, uid, plan.ID, "GEN", []int{1, 2, 3}, true)
		errs <- err
	}()
	go func() {
		defer wg.Done()
		_, err := repo.ToggleChapters(ctx, uid, plan.ID, "EXO", []int{1, 2}, true)
		errs <- err
	}()
	go func() {
		defer wg.Done()
		_, err := repo.ToggleChapters(ctx, uid, plan.ID, "PSA", []int{23}, true)
		errs <- err
	}()
	go func() {
		defer wg.Done()
		renamed := "Plano Renomeado"
		_, err := repo.UpdatePlan(ctx, uid, plan.ID, &renamed, nil, nil)
		errs <- err
	}()
	wg.Wait()
	close(errs)

	for err := range errs {
		if err != nil {
			t.Fatalf("concurrent bible operation failed: %v", err)
		}
	}

	plans, err := repo.ListPlans(ctx, uid)
	if err != nil || len(plans) != 1 {
		t.Fatalf("ListPlans failed: len=%d err=%v", len(plans), err)
	}
	if plans[0].Name != "Plano Renomeado" || plans[0].CompletedCount != 6 {
		t.Fatalf("unexpected plan after concurrent updates: %+v", plans[0])
	}

	act, err := repo.GetActivity(ctx, uid, plan.ID, "")
	if err != nil {
		t.Fatalf("GetActivity failed: %v", err)
	}
	if act.TotalChaptersInMonth != 6 || act.CurrentStreakDays != 1 || act.LongestStreakDays != 1 {
		t.Fatalf("unexpected monthly activity: %+v", act)
	}

	summary, err = repo.ActiveSummary(ctx, uid)
	if err != nil {
		t.Fatalf("ActiveSummary failed: %v", err)
	}
	if summary.ChaptersRead != 6 || summary.CurrentStreakDays != 1 || summary.LongestStreakDays != 1 {
		t.Fatalf("unexpected summary after concurrent toggles: %+v", summary)
	}
}

func TestFirestoreBibleRetriesIdempotencyAndRollback(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBibleUID("idemp")

	plan, err := repo.CreatePlan(ctx, uid, "Plano 2026", PlanTypeFree, nil)
	if err != nil {
		t.Fatalf("CreatePlan failed: %v", err)
	}

	if _, err := repo.ToggleChapters(ctx, uid, plan.ID, "GEN", []int{1, 2}, true); err != nil {
		t.Fatalf("ToggleChapters 1 failed: %v", err)
	}
	// Re-marking the same chapters without Idempotency-Key must not inflate activity
	if _, err := repo.ToggleChapters(ctx, uid, plan.ID, "GEN", []int{1, 2}, true); err != nil {
		t.Fatalf("ToggleChapters duplicate failed: %v", err)
	}

	act, err := repo.GetActivity(ctx, uid, plan.ID, "")
	if err != nil || act.TotalChaptersInMonth != 2 {
		t.Fatalf("expected 2 chapters in activity after duplicate mark, got %+v (err=%v)", act, err)
	}

	// Partial failure rollback with Idempotency-Key
	repo.beforeTxCommit = func(string) error {
		return errors.New("simulated failure")
	}
	ctxToggle := httpapi.WithIdempotencyKey(ctx, "idem-toggle-1")
	if _, err := repo.ToggleChapters(ctxToggle, uid, plan.ID, "GEN", []int{3, 4}, true); err == nil {
		t.Fatalf("expected injected error")
	}

	summary, err := repo.ActiveSummary(ctx, uid)
	if err != nil || summary.ChaptersRead != 2 {
		t.Fatalf("expected ChaptersRead=2 after rollback, got %+v (err=%v)", summary, err)
	}
	act, err = repo.GetActivity(ctx, uid, plan.ID, "")
	if err != nil || act.TotalChaptersInMonth != 2 {
		t.Fatalf("expected TotalChaptersInMonth=2 after rollback, got %+v (err=%v)", act, err)
	}

	// Retry with same Idempotency-Key succeeds once and replays identically
	repo.beforeTxCommit = nil
	first, err := repo.ToggleChapters(ctxToggle, uid, plan.ID, "GEN", []int{3, 4}, true)
	if err != nil {
		t.Fatalf("ToggleChapters retry failed: %v", err)
	}
	replay, err := repo.ToggleChapters(ctxToggle, uid, plan.ID, "GEN", []int{3, 4}, true)
	if err != nil {
		t.Fatalf("ToggleChapters replay failed: %v", err)
	}
	if first.CompletedCount != 4 || replay.CompletedCount != 4 {
		t.Fatalf("unexpected counts on replay: %d vs %d", first.CompletedCount, replay.CompletedCount)
	}
	act, err = repo.GetActivity(ctx, uid, plan.ID, "")
	if err != nil || act.TotalChaptersInMonth != 4 {
		t.Fatalf("expected TotalChaptersInMonth=4 after replay, got %+v (err=%v)", act, err)
	}

	// Conflict on different payload with same Idempotency-Key
	if _, err := repo.ToggleChapters(ctxToggle, uid, plan.ID, "GEN", []int{5}, true); !errors.Is(err, idempotency.ErrConflict) {
		t.Fatalf("expected ErrConflict, got %v", err)
	}
}

func TestFirestoreBibleLegacySummaryFallbackAndReconcile(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBibleUID("reconcile")

	plan, err := repo.CreatePlan(ctx, uid, "Plano Legado", PlanTypeSequential, nil)
	if err != nil {
		t.Fatalf("CreatePlan failed: %v", err)
	}

	now := activityTime(time.Now(), DefaultTimezone)
	yesterday := now.AddDate(0, 0, -1)
	yMonth := yesterday.Format("2006-01")
	yDay := yesterday.Format("2006-01-02")

	// Seed yesterday's activity and simulate documents from before the aggregate.
	if _, err := repo.plansCollection(uid).Doc(plan.ID).Update(ctx, []firestore.Update{
		{Path: "readingHistory", Value: firestore.Delete},
	}); err != nil {
		t.Fatalf("simulate legacy plan: %v", err)
	}
	if _, err := repo.activityCollection(uid).Doc(plan.ID+"_"+yMonth).Set(ctx, fsActivityDoc{
		PlanID:               plan.ID,
		Month:                yMonth,
		Days:                 map[string]int{yDay: 2},
		TotalChaptersInMonth: 2,
		UpdatedAt:            yesterday,
	}); err != nil {
		t.Fatalf("seed yesterday activity failed: %v", err)
	}
	if _, err := repo.summaryDoc(uid).Set(ctx, map[string]any{
		"bible": map[string]any{
			"activePlanId":      plan.ID,
			"chaptersRead":      0,
			"totalChapters":     TotalBibleChapters,
			"currentStreakDays": 0,
			"longestStreakDays": 1,
		},
	}, firestore.MergeAll); err != nil {
		t.Fatalf("seed legacy summary failed: %v", err)
	}

	legacyActivity, err := repo.GetActivity(ctx, uid, plan.ID, yMonth)
	if err != nil || legacyActivity.TotalChaptersInMonth != 2 || legacyActivity.CurrentStreakDays != 1 {
		t.Fatalf("read legacy activity: %+v, %v", legacyActivity, err)
	}
	before := repo.readCount.Load()
	if _, err := repo.GetActivity(ctx, uid, plan.ID, yMonth); err != nil {
		t.Fatal(err)
	}
	if reads := repo.readCount.Load() - before; reads != 3 {
		t.Fatalf("expected 3 reads after initializing legacy history, got %d", reads)
	}

	if _, err := repo.ToggleChapters(ctx, uid, plan.ID, "GEN", []int{1}, true); err != nil {
		t.Fatalf("ToggleChapters failed: %v", err)
	}

	summary, err := repo.ActiveSummary(ctx, uid)
	if err != nil {
		t.Fatalf("ActiveSummary failed: %v", err)
	}
	if summary.CurrentStreakDays != 2 || summary.LongestStreakDays != 2 || summary.ChaptersRead != 1 {
		t.Fatalf("expected fallback streak healing to (2, 2, 1), got %+v", summary)
	}

	// Corrupt summary and verify repeatable ReconcileSummary
	if _, err := repo.summaryDoc(uid).Set(ctx, map[string]any{
		"bible": map[string]any{
			"activePlanId":      "non-existent-plan",
			"chaptersRead":      999,
			"totalChapters":     TotalBibleChapters,
			"currentStreakDays": 99,
			"longestStreakDays": 99,
		},
	}, firestore.MergeAll); err != nil {
		t.Fatalf("corrupt bible summary failed: %v", err)
	}

	for attempt := 1; attempt <= 2; attempt++ {
		got, err := repo.ReconcileSummary(ctx, uid)
		if err != nil {
			t.Fatalf("ReconcileSummary attempt %d failed: %v", attempt, err)
		}
		if got.ActivePlanID == nil || *got.ActivePlanID != plan.ID ||
			got.ChaptersRead != 1 || got.CurrentStreakDays != 2 || got.LongestStreakDays != 2 {
			t.Fatalf("ReconcileSummary attempt %d = %+v", attempt, got)
		}
	}
}

func TestFirestoreBibleActivePlanLifecycleAndActivityCleanup(t *testing.T) {
	client := newTestFirestoreClient(t)
	repo := NewFirestoreRepository(client)
	ctx := context.Background()
	uid := uniqueBibleUID("active-lifecycle")

	planA, err := repo.CreatePlan(ctx, uid, "Plano A", PlanTypeSequential, nil)
	if err != nil {
		t.Fatalf("CreatePlan A failed: %v", err)
	}
	planB, err := repo.CreatePlan(ctx, uid, "Plano B", PlanTypeChronological, nil)
	if err != nil {
		t.Fatalf("CreatePlan B failed: %v", err)
	}

	// Switch active plan to planA and verify users/{uid}.activeBiblePlanId
	sum, err := repo.SetActivePlan(ctx, uid, planA.ID)
	if err != nil {
		t.Fatalf("SetActivePlan A failed: %v", err)
	}
	if sum.ActivePlanID == nil || *sum.ActivePlanID != planA.ID {
		t.Fatalf("expected activePlanId=%q, got %v", planA.ID, sum.ActivePlanID)
	}

	activeID, err := repo.GetActivePlanID(ctx, uid)
	if err != nil || activeID == nil || *activeID != planA.ID {
		t.Fatalf("GetActivePlanID = %v (err=%v), want %q", activeID, err, planA.ID)
	}

	// Toggle chapters in non-active planB; active plan MUST remain planA
	if _, err := repo.ToggleChapters(ctx, uid, planB.ID, "GEN", []int{1, 2, 3}, true); err != nil {
		t.Fatalf("ToggleChapters planB failed: %v", err)
	}
	if _, err := repo.ToggleChapters(ctx, uid, planA.ID, "PSA", []int{23}, true); err != nil {
		t.Fatalf("ToggleChapters planA failed: %v", err)
	}

	sum, err = repo.ActiveSummary(ctx, uid)
	if err != nil {
		t.Fatalf("ActiveSummary failed: %v", err)
	}
	if sum.ActivePlanID == nil || *sum.ActivePlanID != planA.ID || sum.ChaptersRead != 1 {
		t.Fatalf("expected summary to remain on planA (1 chapter), got %+v", sum)
	}

	// Archive active planA -> fallback to planB with planB's 3 chapters and streak=1
	archivedStatus := PlanStatusArchived
	if _, err := repo.UpdatePlan(ctx, uid, planA.ID, nil, &archivedStatus, nil); err != nil {
		t.Fatalf("archive planA failed: %v", err)
	}
	sum, err = repo.ActiveSummary(ctx, uid)
	if err != nil {
		t.Fatalf("ActiveSummary after archive failed: %v", err)
	}
	if sum.ActivePlanID == nil || *sum.ActivePlanID != planB.ID || sum.ChaptersRead != 3 || sum.CurrentStreakDays != 1 {
		t.Fatalf("expected fallback to planB (3 chapters, streak 1), got %+v", sum)
	}

	// Activity for archived planA is retained
	archAct, err := repo.GetActivity(ctx, uid, planA.ID, "")
	if err != nil || archAct.TotalChaptersInMonth != 1 {
		t.Fatalf("expected archived planA activity retained (1 chapter), got %+v (err=%v)", archAct, err)
	}

	// Restoring planA while planB is active must NOT steal activePlanId
	activeStatus := PlanStatusActive
	if _, err := repo.UpdatePlan(ctx, uid, planA.ID, nil, &activeStatus, nil); err != nil {
		t.Fatalf("restore planA failed: %v", err)
	}
	if curID, err := repo.GetActivePlanID(ctx, uid); err != nil || curID == nil || *curID != planB.ID {
		t.Fatalf("expected planB to remain active after restoring planA, got %v (err=%v)", curID, err)
	}

	// Deleting active planB cleans up its bibleActivity docs and falls back to planA
	if err := repo.DeletePlan(ctx, uid, planB.ID); err != nil {
		t.Fatalf("DeletePlan B failed: %v", err)
	}

	actIter := repo.activityCollection(uid).Where("planId", "==", planB.ID).Documents(ctx)
	_, nextErr := actIter.Next()
	actIter.Stop()
	if !errors.Is(nextErr, iterator.Done) {
		t.Fatalf("expected all bibleActivity docs for deleted planB to be removed, got err=%v", nextErr)
	}

	sum, err = repo.ActiveSummary(ctx, uid)
	if err != nil {
		t.Fatalf("ActiveSummary after delete planB failed: %v", err)
	}
	if sum.ActivePlanID == nil || *sum.ActivePlanID != planA.ID || sum.ChaptersRead != 1 {
		t.Fatalf("expected fallback to planA (1 chapter) after deleting planB, got %+v", sum)
	}

	// Deleting last planA converges activeBiblePlanId and summary to nil/0
	if err := repo.DeletePlan(ctx, uid, planA.ID); err != nil {
		t.Fatalf("DeletePlan A failed: %v", err)
	}
	sum, err = repo.ActiveSummary(ctx, uid)
	if err != nil {
		t.Fatalf("ActiveSummary after deleting all plans failed: %v", err)
	}
	if sum.ActivePlanID != nil || sum.ChaptersRead != 0 || sum.CurrentStreakDays != 0 {
		t.Fatalf("expected empty bible summary after deleting all plans, got %+v", sum)
	}

	userSnap, err := repo.userDoc(uid).Get(ctx)
	if err != nil {
		t.Fatalf("read user doc failed: %v", err)
	}
	if val, ok := userSnap.Data()["activeBiblePlanId"]; !ok || val != nil {
		t.Fatalf("expected users/%s.activeBiblePlanId == nil, got %v (present=%v)", uid, val, ok)
	}
}
