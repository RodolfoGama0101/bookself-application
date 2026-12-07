package reading

import (
	"testing"
	"time"
)

func intPtr(v int) *int { return &v }

func TestComputeSummaryConsistencyAndComparison(t *testing.T) {
	now := time.Date(2026, 12, 7, 15, 0, 0, 0, time.UTC) // Monday in Sao_Paulo (12:00 -03)

	sessions := []Session{
		// Previous 7-day period: 2026-11-24 .. 2026-11-30
		{ID: "s-prev-1", BookID: "b1", Kind: KindReading, Amount: 20, DurationMinutes: intPtr(25), LoggedDate: "2026-11-25"},
		{ID: "s-prev-2", BookID: "b2", Kind: KindReading, Amount: 10, CompletedBook: true, LoggedDate: "2026-11-29"},
		// Current 7-day period: 2026-12-01 .. 2026-12-07
		// Two sessions on the same day (2026-12-03)
		{ID: "s1", BookID: "b1", Kind: KindReading, Amount: 25, DurationMinutes: intPtr(30), LoggedDate: "2026-12-03"},
		{ID: "s2", BookID: "b1", Kind: KindReading, Amount: 15, DurationMinutes: intPtr(20), LoggedDate: "2026-12-03"},
		// Negative progress correction (-5 pages)
		{ID: "s3", BookID: "b1", Kind: KindCorrection, Amount: -5, LoggedDate: "2026-12-04"},
		// Edition change (0 pages read)
		{ID: "s4", BookID: "b1", Kind: KindEditionChange, Amount: 0, LoggedDate: "2026-12-05"},
		// Reread completion on Monday 2026-12-07
		{ID: "s5", BookID: "b2", Kind: KindReread, Amount: 40, CompletedBook: true, DurationMinutes: intPtr(45), LoggedDate: "2026-12-07"},
	}

	goal := &Goal{
		Metric: MetricPages,
		Period: PeriodWeekly,
		Target: 60,
		Active: true,
	}

	summary, err := ComputeSummary(sessions, goal, DefaultTimezone, now, "2026-12-01", "2026-12-07", "", true)
	if err != nil {
		t.Fatalf("ComputeSummary failed: %v", err)
	}

	// Period totals: 25 + 15 - 5 + 0 + 40 = 75 pages; 3 sessions (s1, s2, s5); 1 correction; 1 edition_change; 1 book completed; 2 active days (12-03, 12-07)
	if summary.Period.PagesRead != 75 {
		t.Fatalf("Period.PagesRead = %d, want 75", summary.Period.PagesRead)
	}
	if summary.Period.SessionsCount != 3 {
		t.Fatalf("Period.SessionsCount = %d, want 3", summary.Period.SessionsCount)
	}
	if summary.Period.CorrectionsCount != 1 {
		t.Fatalf("Period.CorrectionsCount = %d, want 1", summary.Period.CorrectionsCount)
	}
	if summary.Period.EditionChangesCount != 1 {
		t.Fatalf("Period.EditionChangesCount = %d, want 1", summary.Period.EditionChangesCount)
	}
	if summary.Period.BooksCompleted != 1 {
		t.Fatalf("Period.BooksCompleted = %d, want 1", summary.Period.BooksCompleted)
	}
	if summary.Period.ActiveDays != 2 {
		t.Fatalf("Period.ActiveDays = %d, want 2", summary.Period.ActiveDays)
	}
	if summary.Period.DurationMinutes != 95 {
		t.Fatalf("Period.DurationMinutes = %d, want 95", summary.Period.DurationMinutes)
	}

	// Verify daily sum == weekly sum == period totals
	var dailyPages, dailySessions, dailyCompleted, dailyMins int
	for _, d := range summary.Daily {
		dailyPages += d.PagesRead
		dailySessions += d.SessionsCount
		dailyCompleted += d.BooksCompleted
		dailyMins += d.DurationMinutes
	}
	var weeklyPages, weeklySessions, weeklyCompleted, weeklyMins int
	for _, w := range summary.Weekly {
		weeklyPages += w.PagesRead
		weeklySessions += w.SessionsCount
		weeklyCompleted += w.BooksCompleted
		weeklyMins += w.DurationMinutes
	}
	if dailyPages != summary.Period.PagesRead || weeklyPages != summary.Period.PagesRead {
		t.Fatalf("pages mismatch: period=%d daily=%d weekly=%d", summary.Period.PagesRead, dailyPages, weeklyPages)
	}
	if dailySessions != summary.Period.SessionsCount || weeklySessions != summary.Period.SessionsCount {
		t.Fatalf("sessions mismatch: period=%d daily=%d weekly=%d", summary.Period.SessionsCount, dailySessions, weeklySessions)
	}
	if dailyCompleted != summary.Period.BooksCompleted || weeklyCompleted != summary.Period.BooksCompleted {
		t.Fatalf("completed mismatch: period=%d daily=%d weekly=%d", summary.Period.BooksCompleted, dailyCompleted, weeklyCompleted)
	}
	if dailyMins != summary.Period.DurationMinutes || weeklyMins != summary.Period.DurationMinutes {
		t.Fatalf("duration mismatch: period=%d daily=%d weekly=%d", summary.Period.DurationMinutes, dailyMins, weeklyMins)
	}

	// Verify previous period comparison (2026-11-24 .. 2026-11-30 -> 30 pages, 2 sessions, 1 completed)
	if summary.PreviousPeriod == nil {
		t.Fatal("expected PreviousPeriod to be populated")
	}
	if summary.PreviousPeriod.Metrics.From != "2026-11-24" || summary.PreviousPeriod.Metrics.To != "2026-11-30" {
		t.Fatalf("unexpected previous period range: %s..%s", summary.PreviousPeriod.Metrics.From, summary.PreviousPeriod.Metrics.To)
	}
	if summary.PreviousPeriod.Metrics.PagesRead != 30 || summary.PreviousPeriod.Delta.PagesRead != 45 {
		t.Fatalf("previous pages=%d delta=%d, want 30 and 45", summary.PreviousPeriod.Metrics.PagesRead, summary.PreviousPeriod.Delta.PagesRead)
	}
	if summary.PreviousPeriod.Delta.SessionsCount != 1 {
		t.Fatalf("previous delta sessions=%d, want 1", summary.PreviousPeriod.Delta.SessionsCount)
	}

	// Weekly goal on Monday 2026-12-07 has window 2026-12-07 .. 2026-12-13 (40 pages from s5)
	if summary.Goal == nil {
		t.Fatal("expected Goal progress")
	}
	if summary.Goal.WindowStart != "2026-12-07" || summary.Goal.WindowEnd != "2026-12-13" {
		t.Fatalf("goal window = %s..%s, want 2026-12-07..2026-12-13", summary.Goal.WindowStart, summary.Goal.WindowEnd)
	}
	if summary.Goal.Current != 40 || summary.Goal.Remaining != 20 || summary.Goal.Achieved {
		t.Fatalf("unexpected goal progress: %+v", summary.Goal)
	}
}

func TestComputeSummaryTimezoneCivilDateBoundary(t *testing.T) {
	// 2026-12-08T01:30:00Z is still 2026-12-07 22:30 in America/Sao_Paulo,
	// while in Asia/Tokyo (+09:00) it is already 2026-12-08 10:30.
	now := time.Date(2026, 12, 8, 1, 30, 0, 0, time.UTC)

	spSummary, err := ComputeSummary(nil, nil, "America/Sao_Paulo", now, "", "", "", false)
	if err != nil {
		t.Fatalf("Sao_Paulo summary: %v", err)
	}
	if spSummary.Today != "2026-12-07" {
		t.Fatalf("Sao_Paulo today = %s, want 2026-12-07", spSummary.Today)
	}

	tokyoSummary, err := ComputeSummary(nil, nil, "Asia/Tokyo", now, "", "", "", false)
	if err != nil {
		t.Fatalf("Tokyo summary: %v", err)
	}
	if tokyoSummary.Today != "2026-12-08" {
		t.Fatalf("Tokyo today = %s, want 2026-12-08", tokyoSummary.Today)
	}
}
