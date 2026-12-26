package bible

import (
	"errors"
	"fmt"
	"math/bits"
	"time"
	_ "time/tzdata"
)

const (
	DefaultTimezone = "America/Sao_Paulo"
	activityDate    = "2006-01-02"
	activityMonth   = "2006-01"
)

var ErrInvalidTimezone = errors.New("timezone must be a valid IANA timezone")

func timezoneLocation(name string) (*time.Location, error) {
	if name == "" || name == "Local" {
		return nil, ErrInvalidTimezone
	}
	location, err := time.LoadLocation(name)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidTimezone, err)
	}
	return location, nil
}

var defaultActivityLocation = func() *time.Location {
	location, err := time.LoadLocation(DefaultTimezone)
	if err != nil {
		panic(err) // The time/tzdata import embeds the default IANA zone.
	}
	return location
}()

func activityTime(now time.Time, timezone string) time.Time {
	return now.In(accountLocation(timezone))
}

func accountLocation(timezone string) *time.Location {
	if location, err := timezoneLocation(timezone); err == nil {
		return location
	}
	return defaultActivityLocation
}

// readingHistory stores the marked days of each month in the low 31 bits.
type readingHistory struct {
	Months map[string]int64 `firestore:"months"`
}

func newReadingHistory(days map[string]int) *readingHistory {
	history := &readingHistory{Months: make(map[string]int64)}
	for date, count := range days {
		day, err := time.Parse(activityDate, date)
		if err == nil && count > 0 {
			history.record(day)
		}
	}
	return history
}

func (h *readingHistory) record(day time.Time) {
	if h.Months == nil {
		h.Months = make(map[string]int64)
	}
	month := day.Format(activityMonth)
	h.Months[month] |= 1 << (day.Day() - 1)
}

func (h *readingHistory) streak() streakStats {
	var days []int64
	for month, mask := range h.Months {
		first, err := time.Parse(activityMonth, month)
		if err != nil {
			continue
		}
		for marked := uint32(mask); marked != 0; marked &= marked - 1 { //nolint:gosec // 31-day month bitmask fits in uint32
			days = append(days, first.Unix()/86400+int64(bits.TrailingZeros32(marked)))
		}
	}
	return streakFromDays(days)
}

func civilDay(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

func newActivityResponse(planID, month string, today time.Time, monthDays, recentDays map[string]int, streak streakStats) ActivityResponse {
	total := 0
	for _, count := range monthDays {
		total += count
	}
	return ActivityResponse{
		PlanID:               planID,
		Month:                month,
		Today:                today.Format(activityDate),
		Days:                 monthDays,
		RecentDays:           recentDays,
		TotalChaptersInMonth: total,
		CurrentStreakDays:    streak.current(today),
		LongestStreakDays:    streak.longest,
	}
}

func recentActivityDays(today time.Time, currentMonth, previousMonth map[string]int) map[string]int {
	recent := make(map[string]int, 7)
	for offset := 0; offset < 7; offset++ {
		date := today.AddDate(0, 0, -offset).Format(activityDate)
		recent[date] = currentMonth[date] + previousMonth[date]
	}
	return recent
}
