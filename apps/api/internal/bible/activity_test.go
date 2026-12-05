package bible

import (
	"context"
	"testing"
	"time"
)

func TestActivityCivilDate(t *testing.T) {
	tests := []struct {
		name     string
		timezone string
		instant  string
		date     string
	}{
		{"before local midnight", DefaultTimezone, "2027-01-01T02:59:59Z", "2026-12-31"},
		{"at local midnight", DefaultTimezone, "2027-01-01T03:00:00Z", "2027-01-01"},
		{"spring standard midnight", "America/New_York", "2026-03-08T04:59:59Z", "2026-03-07"},
		{"spring daylight midnight", "America/New_York", "2026-03-09T04:00:00Z", "2026-03-09"},
		{"fall first 01:30", "America/New_York", "2026-11-01T05:30:00Z", "2026-11-01"},
		{"fall second 01:30", "America/New_York", "2026-11-01T06:30:00Z", "2026-11-01"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			now, err := time.Parse(time.RFC3339, test.instant)
			if err != nil {
				t.Fatal(err)
			}
			if date := activityTime(now, test.timezone).Format(activityDate); date != test.date {
				t.Fatalf("got %s, want %s", date, test.date)
			}
		})
	}
}

func TestFirestoreActivityAcrossMonths(t *testing.T) {
	repo := NewFirestoreRepository(newTestFirestoreClient(t))
	ctx := context.Background()
	uid := uniqueBibleUID("timezone")
	now := time.Date(2026, 12, 31, 2, 59, 0, 0, time.UTC)
	repo.now = func() time.Time { return now }
	plan, err := repo.CreatePlan(ctx, uid, "Plano anual", PlanTypeSequential, nil)
	if err != nil {
		t.Fatal(err)
	}
	mark := func(chapter int, completed bool) {
		t.Helper()
		if _, err := repo.ToggleChapters(ctx, uid, plan.ID, "GEN", []int{chapter}, completed); err != nil {
			t.Fatal(err)
		}
	}
	mark(1, true) // December 30 in São Paulo.
	now = now.AddDate(0, 0, 1)
	mark(2, true) // December 31.
	now = now.Add(time.Minute)
	mark(3, true) // January 1 at midnight.
	mark(3, true) // Retry without a key.
	mark(3, false)

	check := func(month, wantMonth string, wantTotal, wantReads int) ActivityResponse {
		t.Helper()
		before := repo.readCount.Load()
		response, err := repo.GetActivity(ctx, uid, plan.ID, month)
		if err != nil {
			t.Fatal(err)
		}
		if response.Month != wantMonth || response.TotalChaptersInMonth != wantTotal ||
			response.CurrentStreakDays != 3 || response.LongestStreakDays != 3 {
			t.Fatalf("month %q returned %+v", month, response)
		}
		if reads := repo.readCount.Load() - before; reads != int64(wantReads) {
			t.Fatalf("month %q used %d reads, want %d", month, reads, wantReads)
		}
		return response
	}
	january := check("", "2027-01", 1, 4)
	if january.Today != "2027-01-01" || january.RecentDays["2026-12-31"] != 1 || january.RecentDays["2026-12-30"] != 1 {
		t.Fatalf("incorrect week across the year boundary: %+v", january)
	}
	check("2026-12", "2026-12", 2, 3)
	check("2025-01", "2025-01", 0, 3)

	if err := repo.SetUserTimezone(ctx, uid, "America/Los_Angeles"); err != nil {
		t.Fatal(err)
	}
	mark(3, true) // A new reading on December 31, after changing the timezone.
	december := check("", "2026-12", 3, 3)
	if december.Today != "2026-12-31" || december.Days["2026-12-31"] != 2 {
		t.Fatalf("changing timezone moved historical dates or misplaced the new reading: %+v", december)
	}
	check("2027-01", "2027-01", 1, 3)
	now = now.AddDate(0, 0, 3)
	summary, err := repo.ActiveSummary(ctx, uid)
	if err != nil || summary.CurrentStreakDays != 0 || summary.LongestStreakDays != 3 {
		t.Fatalf("expected the current streak to expire in the account's timezone, got %+v, %v", summary, err)
	}
}
