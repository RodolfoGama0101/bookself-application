package bible

import (
	"slices"
	"time"
)

type streakStats struct {
	last     time.Time
	trailing int
	longest  int
}

func (s streakStats) current(today time.Time) int {
	// A change of timezone can put an already recorded date ahead of today.
	// Keep the run alive until the account calendar moves past its last day.
	if s.last.Before(civilDay(today).AddDate(0, 0, -1)) {
		return 0
	}
	return s.trailing
}

func streakFromDays(days []int64) streakStats {
	var streak streakStats
	if len(days) == 0 {
		return streak
	}
	slices.Sort(days)
	streak.trailing, streak.longest = 1, 1
	for i := 1; i < len(days); i++ {
		if days[i] == days[i-1]+1 {
			streak.trailing++
		} else {
			streak.trailing = 1
		}
		streak.longest = max(streak.longest, streak.trailing)
	}
	streak.last = time.Unix(days[len(days)-1]*86400, 0).UTC()
	return streak
}

func CalculateStreak(days map[string]int, today time.Time) (current int, longest int) {
	streak := newReadingHistory(days).streak()
	return streak.current(today), streak.longest
}
