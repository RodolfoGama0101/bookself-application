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
