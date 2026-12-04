package users

import (
	"context"
	"errors"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
)

type stubBooksReconciler struct {
	summary books.Summary
	err     error
	calls   int
}

func (s *stubBooksReconciler) ReconcileSummary(_ context.Context, _ string) (books.Summary, error) {
	s.calls++
	return s.summary, s.err
}

type stubBibleReconciler struct {
	summary bible.Summary
	err     error
	calls   int
}

func (s *stubBibleReconciler) ReconcileSummary(_ context.Context, _ string) (bible.Summary, error) {
	s.calls++
	return s.summary, s.err
}

func TestReconcileUserSummary(t *testing.T) {
	planID := "plan-1"
	booksStub := &stubBooksReconciler{
		summary: books.Summary{Total: 3, Completed: 1, InProgress: 2, PagesReadTotal: 420},
	}
	bibleStub := &stubBibleReconciler{
		summary: bible.Summary{ActivePlanID: &planID, ChaptersRead: 15, TotalChapters: bible.TotalBibleChapters, CurrentStreakDays: 3, LongestStreakDays: 5},
	}

	res, err := ReconcileUserSummary(context.Background(), "user-1", booksStub, bibleStub)
	if err != nil {
		t.Fatalf("ReconcileUserSummary failed: %v", err)
	}
	if res.UID != "user-1" || res.Books.Total != 3 || res.Bible.ChaptersRead != 15 {
		t.Fatalf("unexpected reconcile result: %+v", res)
	}
	if booksStub.calls != 1 || bibleStub.calls != 1 {
		t.Fatalf("expected 1 call per reconciler, got books=%d bible=%d", booksStub.calls, bibleStub.calls)
	}

	if _, err := ReconcileUserSummary(context.Background(), " ", booksStub, bibleStub); err == nil {
		t.Fatalf("expected error for empty uid")
	}

	booksErr := &stubBooksReconciler{err: errors.New("boom")}
	if _, err := ReconcileUserSummary(context.Background(), "user-1", booksErr, bibleStub); err == nil {
		t.Fatalf("expected books reconcile error to propagate")
	}
}
