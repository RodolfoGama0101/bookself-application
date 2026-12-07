package reading

import (
	"fmt"
	"math"
	"strings"
	"time"
)

func resolveSummaryRange(now time.Time, timezone, rawFrom, rawTo string) (today time.Time, tzName string, from time.Time, to time.Time, err error) {
	today, tzName = accountToday(now, timezone)

	if strings.TrimSpace(rawTo) != "" {
		to, err = ParseCivilDate(rawTo)
		if err != nil {
			return time.Time{}, "", time.Time{}, time.Time{}, fmt.Errorf("%w: invalid to date", ErrInvalidDateRange)
		}
	} else {
		to = today
	}

	if strings.TrimSpace(rawFrom) != "" {
		from, err = ParseCivilDate(rawFrom)
		if err != nil {
			return time.Time{}, "", time.Time{}, time.Time{}, fmt.Errorf("%w: invalid from date", ErrInvalidDateRange)
		}
	} else {
		from = to.AddDate(0, 0, -(defaultSummaryDays - 1))
	}

	if from.After(to) {
		return time.Time{}, "", time.Time{}, time.Time{}, fmt.Errorf("%w: from cannot be after to", ErrInvalidDateRange)
	}

	days := int(to.Sub(from)/(24*time.Hour)) + 1
	if days < 1 || days > maxSummaryDays {
		return time.Time{}, "", time.Time{}, time.Time{}, fmt.Errorf("%w: date range must be between 1 and %d days", ErrInvalidDateRange, maxSummaryDays)
	}

	return today, tzName, from, to, nil
}

func goalWindow(period GoalPeriod, today time.Time) (time.Time, time.Time) {
	switch period {
	case PeriodDaily:
		return today, today
	case PeriodWeekly:
		weekday := int(today.Weekday()) // Sunday=0 .. Saturday=6
		offsetFromMonday := (weekday + 6) % 7
		start := today.AddDate(0, 0, -offsetFromMonday)
		end := start.AddDate(0, 0, 6)
		return start, end
	case PeriodMonthly:
		start := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC)
		end := start.AddDate(0, 1, -1)
		return start, end
	default:
		return today, today
	}
}

func computePeriodMetrics(sessions []Session, from, to time.Time, bookID string) PeriodMetrics {
	fromStr := from.Format(civilDateLayout)
	toStr := to.Format(civilDateLayout)
	days := int(to.Sub(from)/(24*time.Hour)) + 1

	metrics := PeriodMetrics{
		From: fromStr,
		To:   toStr,
		Days: days,
	}

	activeDaySet := make(map[string]struct{})
	for _, s := range sessions {
		if bookID != "" && s.BookID != bookID {
			continue
		}
		if s.LoggedDate < fromStr || s.LoggedDate > toStr {
			continue
		}
		metrics.PagesRead += s.Amount
		switch s.Kind {
		case KindReading, KindReread:
			metrics.SessionsCount++
			activeDaySet[s.LoggedDate] = struct{}{}
		case KindCorrection:
			metrics.CorrectionsCount++
		case KindEditionChange:
			metrics.EditionChangesCount++
		}
		if s.CompletedBook {
			metrics.BooksCompleted++
		}
		if s.DurationMinutes != nil {
			metrics.DurationMinutes += *s.DurationMinutes
		}
	}
	metrics.ActiveDays = len(activeDaySet)
	return metrics
}

func weekMonday(day time.Time) time.Time {
	offset := (int(day.Weekday()) + 6) % 7
	return day.AddDate(0, 0, -offset)
}

func formatWeekLabel(start, end time.Time) string {
	return fmt.Sprintf("%02d/%02d – %02d/%02d", start.Day(), int(start.Month()), end.Day(), int(end.Month()))
}

func ComputeSummary(
	allSessions []Session,
	goal *Goal,
	timezone string,
	now time.Time,
	rawFrom, rawTo, bookID string,
	compare bool,
) (SummaryResponse, error) {
	today, tzName, from, to, err := resolveSummaryRange(now, timezone, rawFrom, rawTo)
	if err != nil {
		return SummaryResponse{}, err
	}

	bookFilter := strings.TrimSpace(bookID)
	var bookPtr *string
	if bookFilter != "" {
		bookPtr = &bookFilter
	}

	period := computePeriodMetrics(allSessions, from, to, bookFilter)

	daily := make([]DailyPoint, 0, period.Days)
	dailyIndex := make(map[string]int, period.Days)
	for cur := from; !cur.After(to); cur = cur.AddDate(0, 0, 1) {
		key := cur.Format(civilDateLayout)
		dailyIndex[key] = len(daily)
		daily = append(daily, DailyPoint{Date: key})
	}

	var weekly []WeeklyPoint
	weekMap := make(map[string]int)
	for cur := from; !cur.After(to); cur = cur.AddDate(0, 0, 1) {
		mon := weekMonday(cur)
		monStr := mon.Format(civilDateLayout)
		if _, exists := weekMap[monStr]; !exists {
			wStart := mon
			if wStart.Before(from) {
				wStart = from
			}
			wEnd := mon.AddDate(0, 0, 6)
			if wEnd.After(to) {
				wEnd = to
			}
			weekMap[monStr] = len(weekly)
			weekly = append(weekly, WeeklyPoint{
				WeekStart: wStart.Format(civilDateLayout),
				WeekEnd:   wEnd.Format(civilDateLayout),
				Label:     formatWeekLabel(wStart, wEnd),
			})
		}
	}

	fromStr := from.Format(civilDateLayout)
	toStr := to.Format(civilDateLayout)
	for _, s := range allSessions {
		if bookFilter != "" && s.BookID != bookFilter {
			continue
		}
		if s.LoggedDate < fromStr || s.LoggedDate > toStr {
			continue
		}
		if idx, ok := dailyIndex[s.LoggedDate]; ok {
			daily[idx].PagesRead += s.Amount
			if s.Kind == KindReading || s.Kind == KindReread {
				daily[idx].SessionsCount++
			}
			if s.CompletedBook {
				daily[idx].BooksCompleted++
			}
			if s.DurationMinutes != nil {
				daily[idx].DurationMinutes += *s.DurationMinutes
			}
		}
		if parsedDate, parseErr := ParseCivilDate(s.LoggedDate); parseErr == nil {
			monStr := weekMonday(parsedDate).Format(civilDateLayout)
			if wIdx, ok := weekMap[monStr]; ok {
				weekly[wIdx].PagesRead += s.Amount
				if s.Kind == KindReading || s.Kind == KindReread {
					weekly[wIdx].SessionsCount++
				}
				if s.CompletedBook {
					weekly[wIdx].BooksCompleted++
				}
				if s.DurationMinutes != nil {
					weekly[wIdx].DurationMinutes += *s.DurationMinutes
				}
			}
		}
	}

	var prevSummary *PreviousPeriodSummary
	if compare {
		prevTo := from.AddDate(0, 0, -1)
		prevFrom := prevTo.AddDate(0, 0, -(period.Days - 1))
		prevMetrics := computePeriodMetrics(allSessions, prevFrom, prevTo, bookFilter)
		prevSummary = &PreviousPeriodSummary{
			Metrics: prevMetrics,
			Delta: PeriodDelta{
				PagesRead:       period.PagesRead - prevMetrics.PagesRead,
				SessionsCount:   period.SessionsCount - prevMetrics.SessionsCount,
				BooksCompleted:  period.BooksCompleted - prevMetrics.BooksCompleted,
				DurationMinutes: period.DurationMinutes - prevMetrics.DurationMinutes,
				ActiveDays:      period.ActiveDays - prevMetrics.ActiveDays,
			},
		}
	}

	var goalProgress *GoalProgress
	if goal != nil {
		wStart, wEnd := goalWindow(goal.Period, today)
		// Reading goals track account-wide reading across all books.
		gMetrics := computePeriodMetrics(allSessions, wStart, wEnd, "")
		current := 0
		switch goal.Metric {
		case MetricPages:
			current = gMetrics.PagesRead
		case MetricSessions:
			current = gMetrics.SessionsCount
		case MetricBooksCompleted:
			current = gMetrics.BooksCompleted
		}
		if current < 0 {
			current = 0
		}
		remaining := goal.Target - current
		if remaining < 0 {
			remaining = 0
		}
		pct := 0.0
		if goal.Target > 0 {
			pct = math.Round((float64(current)/float64(goal.Target))*1000) / 10
			if pct > 100 {
				pct = 100
			}
		}
		goalProgress = &GoalProgress{
			Goal:        *goal,
			WindowStart: wStart.Format(civilDateLayout),
			WindowEnd:   wEnd.Format(civilDateLayout),
			Current:     current,
			Target:      goal.Target,
			Remaining:   remaining,
			Percentage:  pct,
			Achieved:    goal.Active && current >= goal.Target,
		}
	}

	return SummaryResponse{
		Today:          today.Format(civilDateLayout),
		Timezone:       tzName,
		BookID:         bookPtr,
		Period:         period,
		PreviousPeriod: prevSummary,
		Daily:          daily,
		Weekly:         weekly,
		Goal:           goalProgress,
	}, nil
}
