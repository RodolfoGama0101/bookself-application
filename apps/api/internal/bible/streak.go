package bible

import (
	"slices"
	"time"
)

func CalculateStreak(days map[string]int, today time.Time) (current int, longest int) {
	if len(days) == 0 {
		return 0, 0
	}

	dayNumbers := make([]int64, 0, len(days))
	seen := make(map[int64]struct{}, len(days))

	for dateStr, count := range days {
		if count <= 0 {
			continue
		}
		parsed, err := time.Parse("2006-01-02", dateStr)
		if err != nil {
			continue
		}
		dayNum := parsed.UTC().Unix() / 86400
		if _, exists := seen[dayNum]; !exists {
			seen[dayNum] = struct{}{}
			dayNumbers = append(dayNumbers, dayNum)
		}
	}

	if len(dayNumbers) == 0 {
		return 0, 0
	}

	slices.Sort(dayNumbers)

	longest = 1
	running := 1
	for i := 1; i < len(dayNumbers); i++ {
		if dayNumbers[i] == dayNumbers[i-1]+1 {
			running++
			if running > longest {
				longest = running
			}
		} else {
			running = 1
		}
	}

	todayUTC := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	todayNum := todayUTC.Unix() / 86400
	lastDay := dayNumbers[len(dayNumbers)-1]

	if lastDay != todayNum && lastDay != todayNum-1 {
		return 0, longest
	}

	current = 1
	for i := len(dayNumbers) - 2; i >= 0; i-- {
		if dayNumbers[i+1] == dayNumbers[i]+1 {
			current++
		} else {
			break
		}
	}

	return current, longest
}

func LatestActiveDay(days map[string]int) *string {
	var latest string
	for dateStr, count := range days {
		if count <= 0 {
			continue
		}
		if _, err := time.Parse("2006-01-02", dateStr); err != nil {
			continue
		}
		if latest == "" || dateStr > latest {
			latest = dateStr
		}
	}
	if latest == "" {
		return nil
	}
	return &latest
}

func AdvanceStreak(
	prevCurrent, prevLongest int,
	prevLastRead *string,
	dayKey string,
	now time.Time,
	addedDelta int,
) (current int, longest int, lastRead *string) {
	todayUTC := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	todayStr := todayUTC.Format("2006-01-02")
	yesterdayStr := todayUTC.AddDate(0, 0, -1).Format("2006-01-02")

	longest = prevLongest
	if prevLastRead != nil && *prevLastRead != "" {
		copied := *prevLastRead
		lastRead = &copied
	}

	if addedDelta <= 0 {
		if lastRead != nil && (*lastRead == todayStr || *lastRead == yesterdayStr) {
			current = prevCurrent
		}
		return current, longest, lastRead
	}

	dayTime, err := time.Parse("2006-01-02", dayKey)
	if err != nil {
		return prevCurrent, prevLongest, lastRead
	}

	if lastRead == nil {
		current = 1
		nextDay := dayKey
		lastRead = &nextDay
	} else if *lastRead == dayKey {
		current = prevCurrent
		if current < 1 {
			current = 1
		}
	} else {
		prevTime, prevErr := time.Parse("2006-01-02", *lastRead)
		switch {
		case prevErr != nil:
			current = 1
			nextDay := dayKey
			lastRead = &nextDay
		case dayTime.Equal(prevTime.AddDate(0, 0, 1)):
			base := prevCurrent
			if base < 1 {
				base = 1
			}
			current = base + 1
			nextDay := dayKey
			lastRead = &nextDay
		case dayTime.After(prevTime):
			current = 1
			nextDay := dayKey
			lastRead = &nextDay
		default:
			if *lastRead == todayStr || *lastRead == yesterdayStr {
				current = prevCurrent
			}
		}
	}

	if current > longest {
		longest = current
	}
	return current, longest, lastRead
}
