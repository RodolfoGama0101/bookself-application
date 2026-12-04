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

	plan, err := repo.CreatePlan(ctx, uid, "Plano Anual", PlanTypeSequential)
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
		_, err := repo.UpdatePlan(ctx, uid, plan.ID, &renamed, nil)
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

	plan, err := repo.CreatePlan(ctx, uid, "Plano 2026", PlanTypeFree)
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

	plan, err := repo.CreatePlan(ctx, uid, "Plano Legado", PlanTypeSequential)
	if err != nil {
		t.Fatalf("CreatePlan failed: %v", err)
	}

	now := time.Now().UTC()
	yesterday := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, time.UTC).AddDate(0, 0, -1)
	yMonth := yesterday.Format("2006-01")
	yDay := yesterday.Format("2006-01-02")

	// Seed yesterday's activity and simulate a legacy summary missing lastReadDate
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
