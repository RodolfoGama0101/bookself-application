package reading

import (
	"errors"
	"fmt"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
)

const (
	DefaultTimezone    = "America/Sao_Paulo"
	civilDateLayout    = "2006-01-02"
	maxReadingPages    = 50000
	maxSessionNote     = 500
	maxDurationMins    = 1440
	maxSummaryDays     = 366
	defaultSummaryDays = 28
)

var (
	ErrSessionNotFound  = errors.New("reading session not found")
	ErrBookNotFound     = errors.New("book not found")
	ErrInvalidSession   = errors.New("invalid reading session")
	ErrInvalidDateRange = errors.New("invalid date range")
	ErrInvalidCursor    = errors.New("invalid cursor")
)

type SessionKind string

const (
	KindReading       SessionKind = "reading"
	KindReread        SessionKind = "reread"
	KindCorrection    SessionKind = "correction"
	KindEditionChange SessionKind = "edition_change"
)

func IsValidSessionKind(kind SessionKind) bool {
	switch kind {
	case KindReading, KindReread, KindCorrection, KindEditionChange:
		return true
	default:
		return false
	}
}

type SessionSource string

const (
	SourceManual          SessionSource = "manual"
	SourceProgressAdvance SessionSource = "progress_advance"
	SourceTimer           SessionSource = "timer"
)

func IsValidSessionSource(source SessionSource) bool {
	switch source {
	case SourceManual, SourceProgressAdvance, SourceTimer:
		return true
	default:
		return false
	}
}

type GoalMetric string

const (
	MetricPages          GoalMetric = "pages"
	MetricSessions       GoalMetric = "sessions"
	MetricBooksCompleted GoalMetric = "books_completed"
)

func IsValidGoalMetric(metric GoalMetric) bool {
	switch metric {
	case MetricPages, MetricSessions, MetricBooksCompleted:
		return true
	default:
		return false
	}
}

type GoalPeriod string

const (
	PeriodDaily   GoalPeriod = "daily"
	PeriodWeekly  GoalPeriod = "weekly"
	PeriodMonthly GoalPeriod = "monthly"
)

func IsValidGoalPeriod(period GoalPeriod) bool {
	switch period {
	case PeriodDaily, PeriodWeekly, PeriodMonthly:
		return true
	default:
		return false
	}
}

type Session struct {
	ID              string            `json:"id"`
	BookID          string            `json:"bookId"`
	BookTitle       string            `json:"bookTitle"`
	BookAuthor      string            `json:"bookAuthor"`
	MediaType       catalog.MediaType `json:"mediaType"`
	Kind            SessionKind       `json:"kind"`
	Source          SessionSource     `json:"source"`
	Amount          int               `json:"amount"`
	Unit            string            `json:"unit"`
	FromPage        int               `json:"fromPage"`
	ToPage          int               `json:"toPage"`
	FromTotalPages  *int              `json:"fromTotalPages"`
	ToTotalPages    *int              `json:"toTotalPages"`
	DurationMinutes *int              `json:"durationMinutes"`
	CompletedBook   bool              `json:"completedBook"`
	LoggedDate      string            `json:"loggedDate"`
	Timezone        string            `json:"timezone"`
	Note            string            `json:"note"`
	CreatedAt       time.Time         `json:"createdAt"`
}

type CreateSessionInput struct {
	BookID           string        `json:"bookId"`
	Kind             SessionKind   `json:"kind"`
	Source           SessionSource `json:"source"`
	PagesDelta       *int          `json:"pagesDelta,omitempty"`
	FromPage         *int          `json:"fromPage,omitempty"`
	ToPage           *int          `json:"toPage,omitempty"`
	ToTotalPages     *int          `json:"toTotalPages,omitempty"`
	DurationMinutes  *int          `json:"durationMinutes,omitempty"`
	LoggedDate       *string       `json:"loggedDate,omitempty"`
	Note             string        `json:"note"`
	SyncBookProgress *bool         `json:"syncBookProgress,omitempty"`
	CompletedBook    *bool         `json:"completedBook,omitempty"`
}

type CreateSessionResult struct {
	Session Session          `json:"session"`
	Book    catalog.BookItem `json:"book"`
}

type ListSessionsParams struct {
	BookID string
	From   string
	To     string
	Kind   *SessionKind
	Limit  int
	Cursor string
}

type ListSessionsResult struct {
	Items      []Session `json:"items"`
	NextCursor *string   `json:"nextCursor"`
}

type Goal struct {
	Metric    GoalMetric `json:"metric" firestore:"metric"`
	Period    GoalPeriod `json:"period" firestore:"period"`
	Target    int        `json:"target" firestore:"target"`
	Active    bool       `json:"active" firestore:"active"`
	UpdatedAt time.Time  `json:"updatedAt" firestore:"updatedAt"`
}

type UpsertGoalInput struct {
	Metric GoalMetric `json:"metric"`
	Period GoalPeriod `json:"period"`
	Target int        `json:"target"`
	Active bool       `json:"active"`
}

type PeriodMetrics struct {
	From                string `json:"from"`
	To                  string `json:"to"`
	Days                int    `json:"days"`
	PagesRead           int    `json:"pagesRead"`
	SessionsCount       int    `json:"sessionsCount"`
	CorrectionsCount    int    `json:"correctionsCount"`
	EditionChangesCount int    `json:"editionChangesCount"`
	BooksCompleted      int    `json:"booksCompleted"`
	DurationMinutes     int    `json:"durationMinutes"`
	ActiveDays          int    `json:"activeDays"`
}

type PeriodDelta struct {
	PagesRead       int `json:"pagesRead"`
	SessionsCount   int `json:"sessionsCount"`
	BooksCompleted  int `json:"booksCompleted"`
	DurationMinutes int `json:"durationMinutes"`
	ActiveDays      int `json:"activeDays"`
}

type PreviousPeriodSummary struct {
	Metrics PeriodMetrics `json:"metrics"`
	Delta   PeriodDelta   `json:"delta"`
}

type DailyPoint struct {
	Date            string `json:"date"`
	PagesRead       int    `json:"pagesRead"`
	SessionsCount   int    `json:"sessionsCount"`
	BooksCompleted  int    `json:"booksCompleted"`
	DurationMinutes int    `json:"durationMinutes"`
}

type WeeklyPoint struct {
	WeekStart       string `json:"weekStart"`
	WeekEnd         string `json:"weekEnd"`
	Label           string `json:"label"`
	PagesRead       int    `json:"pagesRead"`
	SessionsCount   int    `json:"sessionsCount"`
	BooksCompleted  int    `json:"booksCompleted"`
	DurationMinutes int    `json:"durationMinutes"`
}

type GoalProgress struct {
	Goal        Goal    `json:"goal"`
	WindowStart string  `json:"windowStart"`
	WindowEnd   string  `json:"windowEnd"`
	Current     int     `json:"current"`
	Target      int     `json:"target"`
	Remaining   int     `json:"remaining"`
	Percentage  float64 `json:"percentage"`
	Achieved    bool    `json:"achieved"`
}

type SummaryParams struct {
	From    string
	To      string
	BookID  string
	Compare bool
}

type SummaryResponse struct {
	Today          string                 `json:"today"`
	Timezone       string                 `json:"timezone"`
	BookID         *string                `json:"bookId"`
	Period         PeriodMetrics          `json:"period"`
	PreviousPeriod *PreviousPeriodSummary `json:"previousPeriod"`
	Daily          []DailyPoint           `json:"daily"`
	Weekly         []WeeklyPoint          `json:"weekly"`
	Goal           *GoalProgress          `json:"goal"`
}

type Snapshot struct {
	Seq      uint64                        `json:"seq"`
	Sessions map[string]map[string]Session `json:"sessions"`
	Goals    map[string]Goal               `json:"goals"`
}

var defaultLocation = func() *time.Location {
	loc, err := time.LoadLocation(DefaultTimezone)
	if err != nil {
		panic(err)
	}
	return loc
}()

func accountLocation(timezone string) *time.Location {
	trimmed := strings.TrimSpace(timezone)
	if trimmed == "" || trimmed == "Local" {
		return defaultLocation
	}
	loc, err := time.LoadLocation(trimmed)
	if err != nil {
		return defaultLocation
	}
	return loc
}

func accountToday(now time.Time, timezone string) (time.Time, string) {
	loc := accountLocation(timezone)
	localNow := now.In(loc)
	day := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)
	return day, loc.String()
}

func ParseCivilDate(raw string) (time.Time, error) {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) != len(civilDateLayout) {
		return time.Time{}, ErrInvalidDateRange
	}
	parsed, err := time.Parse(civilDateLayout, trimmed)
	if err != nil || parsed.Format(civilDateLayout) != trimmed {
		return time.Time{}, ErrInvalidDateRange
	}
	return parsed.UTC(), nil
}

func resolveLoggedDate(raw *string, now time.Time, timezone string) (string, string, error) {
	today, tzName := accountToday(now, timezone)
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return today.Format(civilDateLayout), tzName, nil
	}
	parsed, err := ParseCivilDate(*raw)
	if err != nil {
		return "", "", fmt.Errorf("%w: loggedDate must be YYYY-MM-DD", ErrInvalidSession)
	}
	maxAllowed := today.AddDate(0, 0, 1)
	if parsed.After(maxAllowed) {
		return "", "", fmt.Errorf("%w: loggedDate cannot be more than 1 day in the future", ErrInvalidSession)
	}
	return parsed.Format(civilDateLayout), tzName, nil
}

func resolveSessionTransition(
	book catalog.BookItem,
	input CreateSessionInput,
	timezone string,
	now time.Time,
) (Session, catalog.BookItem, bool, error) {
	kind := input.Kind
	if kind == "" {
		kind = KindReading
	}
	if !IsValidSessionKind(kind) {
		return Session{}, book, false, fmt.Errorf("%w: invalid kind", ErrInvalidSession)
	}

	source := input.Source
	if source == "" {
		source = SourceManual
	}
	if !IsValidSessionSource(source) {
		return Session{}, book, false, fmt.Errorf("%w: invalid source", ErrInvalidSession)
	}

	syncBookProgress := true
	if input.SyncBookProgress != nil {
		syncBookProgress = *input.SyncBookProgress
	}

	loggedDate, tzName, err := resolveLoggedDate(input.LoggedDate, now, timezone)
	if err != nil {
		return Session{}, book, false, err
	}

	nextBook := book
	bookUpdated := false

	var (
		fromPage       int
		toPage         int
		amount         int
		fromTotalPages *int
		toTotalPages   *int
		completedBook  bool
	)

	switch kind {
	case KindReading, KindReread:
		if input.FromPage != nil {
			fromPage = *input.FromPage
			if fromPage < 0 || fromPage > book.Details.TotalPages {
				return Session{}, book, false, fmt.Errorf("%w: fromPage must be between 0 and book totalPages", ErrInvalidSession)
			}
		} else if kind == KindReread && book.Status == catalog.StatusCompleted {
			fromPage = 0
		} else {
			fromPage = book.Details.CurrentPage
		}

		switch {
		case input.ToPage != nil && input.PagesDelta != nil:
			if *input.ToPage-fromPage != *input.PagesDelta {
				return Session{}, book, false, fmt.Errorf("%w: toPage and pagesDelta do not match", ErrInvalidSession)
			}
			toPage = *input.ToPage
			amount = *input.PagesDelta
		case input.ToPage != nil:
			toPage = *input.ToPage
			amount = toPage - fromPage
		case input.PagesDelta != nil:
			amount = *input.PagesDelta
			toPage = fromPage + amount
		default:
			return Session{}, book, false, fmt.Errorf("%w: pagesDelta or toPage is required", ErrInvalidSession)
		}

		if amount <= 0 || amount > maxReadingPages {
			return Session{}, book, false, fmt.Errorf("%w: reading session must advance at least 1 page", ErrInvalidSession)
		}
		if toPage < 0 || toPage > maxReadingPages {
			return Session{}, book, false, fmt.Errorf("%w: toPage out of range", ErrInvalidSession)
		}

		if syncBookProgress {
			if toPage > book.Details.TotalPages {
				return Session{}, book, false, fmt.Errorf("%w: toPage cannot exceed book totalPages", ErrInvalidSession)
			}
			wasCompleted := book.Status == catalog.StatusCompleted
			nextBook.Details.CurrentPage = toPage
			if nextBook.StartedAt == nil {
				started := now
				nextBook.StartedAt = &started
			}

			if toPage == book.Details.TotalPages || (input.CompletedBook != nil && *input.CompletedBook) {
				nextBook.Status = catalog.StatusCompleted
				finished := now
				nextBook.FinishedAt = &finished
				if input.CompletedBook != nil {
					completedBook = *input.CompletedBook
				} else if kind == KindReread {
					completedBook = true
				} else {
					completedBook = !wasCompleted
				}
			} else {
				if kind == KindReread || book.Status == catalog.StatusPlanned || book.Status == catalog.StatusPaused {
					nextBook.Status = catalog.StatusInProgress
				}
				if kind == KindReread {
					nextBook.FinishedAt = nil
				} else if book.Status != catalog.StatusCompleted {
					nextBook.FinishedAt = nil
				}
				completedBook = false
			}
			nextBook.UpdatedAt = now
			bookUpdated = true
		} else if input.CompletedBook != nil {
			completedBook = *input.CompletedBook
		}

	case KindCorrection:
		if input.FromPage != nil {
			fromPage = *input.FromPage
			if fromPage < 0 || fromPage > book.Details.TotalPages {
				return Session{}, book, false, fmt.Errorf("%w: fromPage must be between 0 and book totalPages", ErrInvalidSession)
			}
		} else {
			fromPage = book.Details.CurrentPage
		}

		switch {
		case input.ToPage != nil && input.PagesDelta != nil:
			if *input.ToPage-fromPage != *input.PagesDelta {
				return Session{}, book, false, fmt.Errorf("%w: toPage and pagesDelta do not match", ErrInvalidSession)
			}
			toPage = *input.ToPage
			amount = *input.PagesDelta
		case input.ToPage != nil:
			toPage = *input.ToPage
			amount = toPage - fromPage
		case input.PagesDelta != nil:
			amount = *input.PagesDelta
			toPage = fromPage + amount
		default:
			return Session{}, book, false, fmt.Errorf("%w: pagesDelta or toPage is required for correction", ErrInvalidSession)
		}

		if amount == 0 || amount < -maxReadingPages || amount > maxReadingPages {
			return Session{}, book, false, fmt.Errorf("%w: correction requires a non-zero page delta", ErrInvalidSession)
		}
		if toPage < 0 || toPage > maxReadingPages {
			return Session{}, book, false, fmt.Errorf("%w: toPage out of range", ErrInvalidSession)
		}

		if syncBookProgress {
			if toPage > book.Details.TotalPages {
				return Session{}, book, false, fmt.Errorf("%w: toPage cannot exceed book totalPages", ErrInvalidSession)
			}
			wasCompleted := book.Status == catalog.StatusCompleted
			nextBook.Details.CurrentPage = toPage
			if toPage == book.Details.TotalPages {
				nextBook.Status = catalog.StatusCompleted
				finished := now
				nextBook.FinishedAt = &finished
				if nextBook.StartedAt == nil {
					started := now
					nextBook.StartedAt = &started
				}
				completedBook = !wasCompleted
			} else {
				if book.Status == catalog.StatusCompleted {
					nextBook.Status = catalog.StatusInProgress
					nextBook.FinishedAt = nil
				} else if toPage == 0 && book.Status == catalog.StatusInProgress {
					nextBook.Status = catalog.StatusPlanned
					nextBook.FinishedAt = nil
				}
				completedBook = false
			}
			if input.CompletedBook != nil {
				completedBook = *input.CompletedBook
			}
			nextBook.UpdatedAt = now
			bookUpdated = true
		} else if input.CompletedBook != nil {
			completedBook = *input.CompletedBook
		}

	case KindEditionChange:
		if !syncBookProgress {
			return Session{}, book, false, fmt.Errorf("%w: edition_change must synchronize book progress", ErrInvalidSession)
		}
		if input.ToTotalPages == nil || *input.ToTotalPages < 1 || *input.ToTotalPages > maxReadingPages {
			return Session{}, book, false, fmt.Errorf("%w: toTotalPages must be between 1 and 50000", ErrInvalidSession)
		}
		curTotal := book.Details.TotalPages
		newTotal := *input.ToTotalPages
		fromPage = book.Details.CurrentPage
		if input.ToPage != nil {
			toPage = *input.ToPage
		} else {
			toPage = fromPage
			if toPage > newTotal {
				toPage = newTotal
			}
		}
		if toPage < 0 || toPage > newTotal {
			return Session{}, book, false, fmt.Errorf("%w: toPage must be between 0 and toTotalPages", ErrInvalidSession)
		}

		amount = 0
		fromTotalPages = &curTotal
		toTotalPages = &newTotal

		wasCompleted := book.Status == catalog.StatusCompleted
		nextBook.Details.TotalPages = newTotal
		nextBook.Details.CurrentPage = toPage
		if toPage == newTotal {
			nextBook.Status = catalog.StatusCompleted
			finished := now
			nextBook.FinishedAt = &finished
			if nextBook.StartedAt == nil {
				started := now
				nextBook.StartedAt = &started
			}
			completedBook = !wasCompleted
		} else if book.Status == catalog.StatusCompleted {
			nextBook.Status = catalog.StatusInProgress
			nextBook.FinishedAt = nil
		}
		if input.CompletedBook != nil {
			completedBook = *input.CompletedBook
		}
		nextBook.UpdatedAt = now
		bookUpdated = true
	}

	var durationPtr *int
	if input.DurationMinutes != nil {
		d := *input.DurationMinutes
		durationPtr = &d
	}

	session := Session{
		BookID:          book.ID,
		BookTitle:       book.Title,
		BookAuthor:      book.Details.Author,
		MediaType:       catalog.MediaTypeBook,
		Kind:            kind,
		Source:          source,
		Amount:          amount,
		Unit:            "pages",
		FromPage:        fromPage,
		ToPage:          toPage,
		FromTotalPages:  fromTotalPages,
		ToTotalPages:    toTotalPages,
		DurationMinutes: durationPtr,
		CompletedBook:   completedBook,
		LoggedDate:      loggedDate,
		Timezone:        tzName,
		Note:            strings.TrimSpace(input.Note),
		CreatedAt:       now,
	}
	return session, nextBook, bookUpdated, nil
}

func revertBookForSession(book catalog.BookItem, session Session, now time.Time) (catalog.BookItem, bool) {
	next := book
	if session.Kind == KindEditionChange {
		if session.FromTotalPages == nil || session.ToTotalPages == nil {
			return book, false
		}
		if book.Details.TotalPages != *session.ToTotalPages || book.Details.CurrentPage != session.ToPage {
			return book, false
		}
		prevTotal := *session.FromTotalPages
		prevPage := session.FromPage
		if prevPage > prevTotal {
			prevPage = prevTotal
		}
		next.Details.TotalPages = prevTotal
		next.Details.CurrentPage = prevPage
		if prevPage < prevTotal && next.Status == catalog.StatusCompleted {
			next.Status = catalog.StatusInProgress
			next.FinishedAt = nil
		} else if prevPage == prevTotal && next.Status != catalog.StatusCompleted {
			next.Status = catalog.StatusCompleted
			finished := now
			next.FinishedAt = &finished
		}
		next.UpdatedAt = now
		return next, true
	}

	if book.Details.CurrentPage != session.ToPage {
		return book, false
	}
	if session.FromPage < 0 || session.FromPage > book.Details.TotalPages {
		return book, false
	}
	next.Details.CurrentPage = session.FromPage
	if session.FromPage < book.Details.TotalPages && next.Status == catalog.StatusCompleted {
		next.Status = catalog.StatusInProgress
		next.FinishedAt = nil
	} else if session.FromPage == 0 && next.Status == catalog.StatusInProgress {
		next.Status = catalog.StatusPlanned
		next.FinishedAt = nil
	}
	next.UpdatedAt = now
	return next, true
}
