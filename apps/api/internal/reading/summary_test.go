package reading

import (
	"testing"
	"time"
)

func TestApplySessionToSummaryAndToDashboardSummary(t *testing.T) {
	today := time.Date(2026, 12, 14, 0, 0, 0, 0, time.UTC)

	tests := []struct {
		name              string
		sessions          []Session
		evalToday         time.Time
		wantCurrentStreak int
		wantLongestStreak int
		wantWeeklyPages   int
		wantActivityLen   int
		wantFirstActivity string
		wantFeaturedQuote string
		wantTodayDayCount int
	}{
		{
			name: "first session sets streak to 1",
			sessions: []Session{
				{
					ID:         "s1",
					Kind:       KindReading,
					Amount:     15,
					LoggedDate: "2026-12-14",
					CreatedAt:  time.Date(2026, 12, 14, 9, 0, 0, 0, time.UTC),
				},
			},
			evalToday:         today,
			wantCurrentStreak: 1,
			wantLongestStreak: 1,
			wantWeeklyPages:   15,
			wantActivityLen:   1,
			wantFirstActivity: "s1",
			wantTodayDayCount: 15,
		},
		{
			name: "same day second session keeps streak 1 and accumulates pages",
			sessions: []Session{
				{
					ID:         "s1",
					Kind:       KindReading,
					Amount:     12,
					LoggedDate: "2026-12-14",
					CreatedAt:  time.Date(2026, 12, 14, 9, 0, 0, 0, time.UTC),
				},
				{
					ID:         "s2",
					Kind:       KindReread,
					Amount:     18,
					LoggedDate: "2026-12-14",
					CreatedAt:  time.Date(2026, 12, 14, 18, 0, 0, 0, time.UTC),
				},
			},
			evalToday:         today,
			wantCurrentStreak: 1,
			wantLongestStreak: 1,
			wantWeeklyPages:   30,
			wantActivityLen:   2,
			wantFirstActivity: "s2",
			wantTodayDayCount: 30,
		},
		{
			name: "consecutive days increment streak and longest",
			sessions: []Session{
				{
					ID:         "s1",
					Kind:       KindReading,
					Amount:     10,
					LoggedDate: "2026-12-12",
					CreatedAt:  time.Date(2026, 12, 12, 10, 0, 0, 0, time.UTC),
				},
				{
					ID:         "s2",
					Kind:       KindReading,
					Amount:     20,
					LoggedDate: "2026-12-13",
					CreatedAt:  time.Date(2026, 12, 13, 10, 0, 0, 0, time.UTC),
				},
				{
					ID:         "s3",
					Kind:       KindReading,
					Amount:     25,
					LoggedDate: "2026-12-14",
					CreatedAt:  time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC),
				},
			},
			evalToday:         today,
			wantCurrentStreak: 3,
			wantLongestStreak: 3,
			wantWeeklyPages:   55,
			wantActivityLen:   3,
			wantFirstActivity: "s3",
			wantTodayDayCount: 25,
		},
		{
			name: "gap greater than 1 day resets current streak while preserving longest",
			sessions: []Session{
				{
					ID:         "s1",
					Kind:       KindReading,
					Amount:     10,
					LoggedDate: "2026-12-09",
					CreatedAt:  time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC),
				},
				{
					ID:         "s2",
					Kind:       KindReading,
					Amount:     10,
					LoggedDate: "2026-12-10",
					CreatedAt:  time.Date(2026, 12, 10, 10, 0, 0, 0, time.UTC),
				},
				{
					ID:         "s3",
					Kind:       KindReading,
					Amount:     10,
					LoggedDate: "2026-12-11",
					CreatedAt:  time.Date(2026, 12, 11, 10, 0, 0, 0, time.UTC),
				},
				{
					ID:         "s4",
					Kind:       KindReading,
					Amount:     14,
					LoggedDate: "2026-12-14",
					CreatedAt:  time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC),
				},
			},
			evalToday:         today,
			wantCurrentStreak: 1,
			wantLongestStreak: 3,
			wantWeeklyPages:   44,
			wantActivityLen:   4,
			wantFirstActivity: "s4",
			wantTodayDayCount: 14,
		},
		{
			name: "stale last read date zeroes current streak on read",
			sessions: []Session{
				{
					ID:         "s1",
					Kind:       KindReading,
					Amount:     12,
					LoggedDate: "2026-12-10",
					CreatedAt:  time.Date(2026, 12, 10, 10, 0, 0, 0, time.UTC),
				},
				{
					ID:         "s2",
					Kind:       KindReading,
					Amount:     18,
					LoggedDate: "2026-12-11",
					CreatedAt:  time.Date(2026, 12, 11, 10, 0, 0, 0, time.UTC),
				},
			},
			evalToday:         today,
			wantCurrentStreak: 0,
			wantLongestStreak: 2,
			wantWeeklyPages:   30,
			wantActivityLen:   2,
			wantFirstActivity: "s2",
			wantTodayDayCount: 0,
		},
		{
			name: "caps activity at 5 items and captures featured quote",
			sessions: []Session{
				{ID: "s1", Kind: KindReading, Amount: 5, LoggedDate: "2026-12-14", Note: "Primeira nota", CreatedAt: time.Date(2026, 12, 14, 8, 0, 0, 0, time.UTC)},
				{ID: "s2", Kind: KindReading, Amount: 5, LoggedDate: "2026-12-14", CreatedAt: time.Date(2026, 12, 14, 9, 0, 0, 0, time.UTC)},
				{ID: "s3", Kind: KindReading, Amount: 5, LoggedDate: "2026-12-14", CreatedAt: time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC)},
				{ID: "s4", Kind: KindReading, Amount: 5, LoggedDate: "2026-12-14", Note: "Citação em destaque!", CreatedAt: time.Date(2026, 12, 14, 11, 0, 0, 0, time.UTC)},
				{ID: "s5", Kind: KindReading, Amount: 5, LoggedDate: "2026-12-14", CreatedAt: time.Date(2026, 12, 14, 12, 0, 0, 0, time.UTC)},
				{ID: "s6", Kind: KindReading, Amount: 5, LoggedDate: "2026-12-14", CreatedAt: time.Date(2026, 12, 14, 13, 0, 0, 0, time.UTC)},
			},
			evalToday:         today,
			wantCurrentStreak: 1,
			wantLongestStreak: 1,
			wantWeeklyPages:   30,
			wantActivityLen:   5,
			wantFirstActivity: "s6",
			wantFeaturedQuote: "Citação em destaque!",
			wantTodayDayCount: 30,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var fs fsReadingSummary
			for _, sess := range tc.sessions {
				fs = ApplySessionToSummary(fs, sess, "O Peregrino", "John Bunyan", tc.evalToday)
			}

			got := fs.toDashboardSummary(tc.evalToday)
			if got.CurrentStreakDays != tc.wantCurrentStreak {
				t.Fatalf("CurrentStreakDays = %d, want %d", got.CurrentStreakDays, tc.wantCurrentStreak)
			}
			if got.LongestStreakDays != tc.wantLongestStreak {
				t.Fatalf("LongestStreakDays = %d, want %d", got.LongestStreakDays, tc.wantLongestStreak)
			}
			if got.WeeklyPagesRead != tc.wantWeeklyPages {
				t.Fatalf("WeeklyPagesRead = %d, want %d", got.WeeklyPagesRead, tc.wantWeeklyPages)
			}
			if len(got.RecentActivity) != tc.wantActivityLen {
				t.Fatalf("len(RecentActivity) = %d, want %d", len(got.RecentActivity), tc.wantActivityLen)
			}
			if tc.wantActivityLen > 0 && got.RecentActivity[0].ID != tc.wantFirstActivity {
				t.Fatalf("RecentActivity[0].ID = %q, want %q", got.RecentActivity[0].ID, tc.wantFirstActivity)
			}
			if tc.wantFeaturedQuote != "" {
				if got.FeaturedQuote == nil || got.FeaturedQuote.Text != tc.wantFeaturedQuote {
					t.Fatalf("FeaturedQuote = %+v, want text %q", got.FeaturedQuote, tc.wantFeaturedQuote)
				}
			}
			todayKey := tc.evalToday.Format(civilDateLayout)
			if got.RecentDays[todayKey] != tc.wantTodayDayCount {
				t.Fatalf("RecentDays[%s] = %d, want %d", todayKey, got.RecentDays[todayKey], tc.wantTodayDayCount)
			}
		})
	}
}
