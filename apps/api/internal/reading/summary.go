package reading

import (
	"fmt"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
)

const (
	maxRecentActivityItems = 5
	recentDaysRetainWindow = 14
)

type ActivityItem struct {
	ID         string    `json:"id" firestore:"id"`
	Kind       string    `json:"kind" firestore:"kind"`
	Title      string    `json:"title" firestore:"title"`
	Detail     string    `json:"detail" firestore:"detail"`
	OccurredAt time.Time `json:"occurredAt" firestore:"occurredAt"`
}

type FeaturedQuote struct {
	Text         string `json:"text" firestore:"text"`
	SourceTitle  string `json:"sourceTitle" firestore:"sourceTitle"`
	SourceAuthor string `json:"sourceAuthor" firestore:"sourceAuthor"`
}

type DashboardSummary struct {
	CurrentStreakDays int            `json:"currentStreakDays"`
	LongestStreakDays int            `json:"longestStreakDays"`
	Today             string         `json:"today"`
	RecentDays        map[string]int `json:"recentDays"`
	WeeklyPagesRead   int            `json:"weeklyPagesRead"`
	RecentActivity    []ActivityItem `json:"recentActivity"`
	FeaturedQuote     *FeaturedQuote `json:"featuredQuote"`
}

type fsReadingSummary struct {
	CurrentStreakDays int            `firestore:"currentStreakDays"`
	LongestStreakDays int            `firestore:"longestStreakDays"`
	LastReadDate      *string        `firestore:"lastReadDate"`
	RecentDays        map[string]int `firestore:"recentDays"`
	RecentActivity    []ActivityItem `firestore:"recentActivity"`
	FeaturedQuote     *FeaturedQuote `firestore:"featuredQuote"`
}

func EmptyDashboardSummary(now time.Time, timezone string) DashboardSummary {
	today, _ := accountToday(now, timezone)
	recent := make(map[string]int, 7)
	for offset := 0; offset < 7; offset++ {
		date := today.AddDate(0, 0, -offset).Format(civilDateLayout)
		recent[date] = 0
	}
	return DashboardSummary{
		Today:          today.Format(civilDateLayout),
		RecentDays:     recent,
		RecentActivity: []ActivityItem{},
	}
}

func pruneReadingRecentDays(days map[string]int, today time.Time) map[string]int {
	if len(days) == 0 {
		return map[string]int{}
	}
	cutoff := today.AddDate(0, 0, -recentDaysRetainWindow).Format(civilDateLayout)
	pruned := make(map[string]int, min(len(days), recentDaysRetainWindow+1))
	for dayKey, count := range days {
		if count > 0 && dayKey >= cutoff {
			pruned[dayKey] = count
		}
	}
	return pruned
}

func formatSessionActivityDetail(session Session) string {
	switch session.Kind {
	case KindCorrection:
		return fmt.Sprintf("Ajustou progresso para página %d", session.ToPage)
	case KindEditionChange:
		return "Atualizou edição do livro"
	default:
		if session.CompletedBook {
			if session.Amount > 0 {
				return fmt.Sprintf("Concluiu o livro (+%d págs)", session.Amount)
			}
			return "Concluiu o livro"
		}
		if session.Amount == 1 {
			return "Adicionou 1 página"
		}
		if session.Amount > 1 {
			return fmt.Sprintf("Adicionou %d páginas", session.Amount)
		}
		return "Registrou sessão de leitura"
	}
}

func ApplySessionToSummary(
	cur fsReadingSummary,
	session Session,
	bookTitle string,
	bookAuthor string,
	today time.Time,
) fsReadingSummary {
	next := fsReadingSummary{
		CurrentStreakDays: cur.CurrentStreakDays,
		LongestStreakDays: cur.LongestStreakDays,
		RecentDays:        pruneReadingRecentDays(cur.RecentDays, today),
		RecentActivity:    make([]ActivityItem, 0, min(len(cur.RecentActivity)+1, maxRecentActivityItems)),
	}
	if cur.LastReadDate != nil && strings.TrimSpace(*cur.LastReadDate) != "" {
		copied := strings.TrimSpace(*cur.LastReadDate)
		next.LastReadDate = &copied
	}
	if cur.FeaturedQuote != nil {
		copied := *cur.FeaturedQuote
		next.FeaturedQuote = &copied
	}

	title := strings.TrimSpace(bookTitle)
	if title == "" {
		title = strings.TrimSpace(session.BookTitle)
	}
	author := strings.TrimSpace(bookAuthor)
	if author == "" {
		author = strings.TrimSpace(session.BookAuthor)
	}

	if (session.Kind == KindReading || session.Kind == KindReread) && (session.Amount > 0 || session.CompletedBook) {
		loggedDate := strings.TrimSpace(session.LoggedDate)
		if loggedDate != "" {
			pagesToAdd := session.Amount
			if pagesToAdd <= 0 {
				pagesToAdd = 1
			}
			next.RecentDays[loggedDate] += pagesToAdd

			if next.LastReadDate == nil || *next.LastReadDate == "" {
				next.CurrentStreakDays = 1
				if next.LongestStreakDays < 1 {
					next.LongestStreakDays = 1
				}
				next.LastReadDate = &loggedDate
			} else if loggedDate == *next.LastReadDate {
				if next.CurrentStreakDays < 1 {
					next.CurrentStreakDays = 1
				}
				if next.LongestStreakDays < next.CurrentStreakDays {
					next.LongestStreakDays = next.CurrentStreakDays
				}
			} else if loggedDate > *next.LastReadDate {
				prevDate, prevErr := ParseCivilDate(*next.LastReadDate)
				curDate, curErr := ParseCivilDate(loggedDate)
				if prevErr == nil && curErr == nil && curDate.Equal(prevDate.AddDate(0, 0, 1)) {
					next.CurrentStreakDays++
				} else {
					next.CurrentStreakDays = 1
				}
				if next.LongestStreakDays < next.CurrentStreakDays {
					next.LongestStreakDays = next.CurrentStreakDays
				}
				next.LastReadDate = &loggedDate
			} else if next.LongestStreakDays < next.CurrentStreakDays {
				next.LongestStreakDays = next.CurrentStreakDays
			}
		}
	}

	occurredAt := session.CreatedAt.UTC()
	if occurredAt.IsZero() {
		occurredAt = today
	}
	next.RecentActivity = append(next.RecentActivity, ActivityItem{
		ID:         session.ID,
		Kind:       "book_session",
		Title:      title,
		Detail:     formatSessionActivityDetail(session),
		OccurredAt: occurredAt,
	})
	for _, existing := range cur.RecentActivity {
		if len(next.RecentActivity) >= maxRecentActivityItems {
			break
		}
		if existing.ID != "" && existing.ID == session.ID {
			continue
		}
		next.RecentActivity = append(next.RecentActivity, existing)
	}

	if note := strings.TrimSpace(session.Note); note != "" {
		next.FeaturedQuote = &FeaturedQuote{
			Text:         note,
			SourceTitle:  title,
			SourceAuthor: author,
		}
	}

	return next
}

func (s fsReadingSummary) toDashboardSummary(today time.Time) DashboardSummary {
	current := s.CurrentStreakDays
	yesterdayStr := today.AddDate(0, 0, -1).Format(civilDateLayout)
	if s.LastReadDate == nil || *s.LastReadDate < yesterdayStr {
		current = 0
	}
	longest := max(s.LongestStreakDays, current)

	recent := make(map[string]int, 7)
	weeklyPages := 0
	for offset := 0; offset < 7; offset++ {
		date := today.AddDate(0, 0, -offset).Format(civilDateLayout)
		count := s.RecentDays[date]
		recent[date] = count
		weeklyPages += count
	}

	activity := make([]ActivityItem, 0, len(s.RecentActivity))
	for _, item := range s.RecentActivity {
		activity = append(activity, item)
	}

	var quote *FeaturedQuote
	if s.FeaturedQuote != nil && strings.TrimSpace(s.FeaturedQuote.Text) != "" {
		copied := *s.FeaturedQuote
		quote = &copied
	}

	return DashboardSummary{
		CurrentStreakDays: current,
		LongestStreakDays: longest,
		Today:             today.Format(civilDateLayout),
		RecentDays:        recent,
		WeeklyPagesRead:   weeklyPages,
		RecentActivity:    activity,
		FeaturedQuote:     quote,
	}
}

// DecodeFirestoreSummary decodes stats/summary.reading and timezone from a single Firestore snapshot.
func DecodeFirestoreSummary(snap *firestore.DocumentSnapshot, now time.Time) (DashboardSummary, bool, error) {
	if snap == nil || !snap.Exists() {
		return EmptyDashboardSummary(now, DefaultTimezone), false, nil
	}
	var raw struct {
		Reading  *fsReadingSummary `firestore:"reading"`
		Timezone string            `firestore:"timezone"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return DashboardSummary{}, false, fmt.Errorf("decode reading summary: %w", err)
	}
	today, tzName := accountToday(now, raw.Timezone)
	if raw.Reading == nil {
		return EmptyDashboardSummary(now, tzName), false, nil
	}
	return raw.Reading.toDashboardSummary(today), true, nil
}

// RecomputeSummary builds a fresh fsReadingSummary from a list of sessions ordered arbitrarily.
func RecomputeSummary(sessions []Session, today time.Time) fsReadingSummary {
	out := fsReadingSummary{
		RecentDays:     map[string]int{},
		RecentActivity: []ActivityItem{},
	}
	if len(sessions) == 0 {
		return out
	}

	readingDates := make(map[string]int)
	cutoff := today.AddDate(0, 0, -recentDaysRetainWindow).Format(civilDateLayout)

	// Sort chronologically descending for RecentActivity and FeaturedQuote, and collect reading dates.
	sorted := make([]Session, len(sessions))
	copy(sorted, sessions)
	for i := 1; i < len(sorted); i++ {
		for j := i; j > 0; j-- {
			a, b := sorted[j-1], sorted[j]
			if a.CreatedAt.Before(b.CreatedAt) || (a.CreatedAt.Equal(b.CreatedAt) && a.LoggedDate < b.LoggedDate) {
				sorted[j-1], sorted[j] = sorted[j], sorted[j-1]
			} else {
				break
			}
		}
	}

	for _, s := range sorted {
		if len(out.RecentActivity) < maxRecentActivityItems {
			occurredAt := s.CreatedAt.UTC()
			if occurredAt.IsZero() {
				occurredAt = today
			}
			out.RecentActivity = append(out.RecentActivity, ActivityItem{
				ID:         s.ID,
				Kind:       "book_session",
				Title:      strings.TrimSpace(s.BookTitle),
				Detail:     formatSessionActivityDetail(s),
				OccurredAt: occurredAt,
			})
		}
		if out.FeaturedQuote == nil {
			if note := strings.TrimSpace(s.Note); note != "" {
				out.FeaturedQuote = &FeaturedQuote{
					Text:         note,
					SourceTitle:  strings.TrimSpace(s.BookTitle),
					SourceAuthor: strings.TrimSpace(s.BookAuthor),
				}
			}
		}
		if (s.Kind == KindReading || s.Kind == KindReread) && (s.Amount > 0 || s.CompletedBook) {
			d := strings.TrimSpace(s.LoggedDate)
			if d != "" {
				pagesToAdd := s.Amount
				if pagesToAdd <= 0 {
					pagesToAdd = 1
				}
				readingDates[d] += pagesToAdd
				if d >= cutoff {
					out.RecentDays[d] += pagesToAdd
				}
			}
		}
	}

	if len(readingDates) == 0 {
		return out
	}

	uniqueDates := make([]string, 0, len(readingDates))
	for d := range readingDates {
		uniqueDates = append(uniqueDates, d)
	}
	for i := 1; i < len(uniqueDates); i++ {
		for j := i; j > 0 && uniqueDates[j-1] > uniqueDates[j]; j-- {
			uniqueDates[j-1], uniqueDates[j] = uniqueDates[j], uniqueDates[j-1]
		}
	}

	lastDate := uniqueDates[len(uniqueDates)-1]
	out.LastReadDate = &lastDate

	longest := 0
	run := 0
	var prev time.Time
	for i, ds := range uniqueDates {
		dt, err := ParseCivilDate(ds)
		if err != nil {
			continue
		}
		if i > 0 && !prev.IsZero() && dt.Equal(prev.AddDate(0, 0, 1)) {
			run++
		} else {
			run = 1
		}
		if run > longest {
			longest = run
		}
		prev = dt
	}
	out.LongestStreakDays = longest

	// Current streak counts consecutive days ending at lastDate.
	curStreak := 1
	lastDT, err := ParseCivilDate(lastDate)
	if err == nil {
		cursor := lastDT.AddDate(0, 0, -1)
		for readingDates[cursor.Format(civilDateLayout)] > 0 {
			curStreak++
			cursor = cursor.AddDate(0, 0, -1)
		}
	}
	out.CurrentStreakDays = curStreak

	return out
}
