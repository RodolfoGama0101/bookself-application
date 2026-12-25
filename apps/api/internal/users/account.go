package users

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/family"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/rankings"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
)

const (
	AccountExportSchemaVersion    = "1.1.0"
	DefaultColorTheme             = "papel"
	AccountDeleteConfirmation     = "EXCLUIR"
	DefaultReauthMaxAge           = 5 * time.Minute
	maxDisplayNameRunes           = 80
	DefaultDailyBibleReminderTime = "08:00"
	DefaultWeeklyGoalsSummaryDay  = 0
	DefaultWeeklyGoalsSummaryTime = "19:00"
)

var (
	ErrEmptyUpdate              = errors.New("at least one profile field must be provided")
	ErrInvalidDisplayName       = errors.New("displayName must be at most 80 printable characters")
	ErrInvalidPreference        = errors.New("invalid user preference value")
	ErrInvalidConfirmation      = errors.New("confirmation must be EXCLUIR")
	ErrReauthenticationRequired = errors.New("recent reauthentication required")
)

type UserPreferences struct {
	Theme                     string `json:"theme" firestore:"theme"`
	ColorTheme                string `json:"colorTheme,omitempty" firestore:"colorTheme,omitempty"`
	Locale                    string `json:"locale" firestore:"locale"`
	BibleTranslation          string `json:"bibleTranslation" firestore:"bibleTranslation"`
	ComfortableReading        bool   `json:"comfortableReading" firestore:"comfortableReading"`
	ShowHomeStreak            bool   `json:"showHomeStreak" firestore:"showHomeStreak"`
	DailyBibleReminderEnabled bool   `json:"dailyBibleReminderEnabled" firestore:"dailyBibleReminderEnabled"`
	DailyBibleReminderTime    string `json:"dailyBibleReminderTime" firestore:"dailyBibleReminderTime"`
	WeeklyGoalsSummaryEnabled bool   `json:"weeklyGoalsSummaryEnabled" firestore:"weeklyGoalsSummaryEnabled"`
	WeeklyGoalsSummaryDay     int    `json:"weeklyGoalsSummaryDay" firestore:"weeklyGoalsSummaryDay"`
	WeeklyGoalsSummaryTime    string `json:"weeklyGoalsSummaryTime" firestore:"weeklyGoalsSummaryTime"`
}

func DefaultPreferences() UserPreferences {
	return UserPreferences{
		Theme:                     "system",
		ColorTheme:                DefaultColorTheme,
		Locale:                    "pt-BR",
		BibleTranslation:          bible.TranslationCode,
		ComfortableReading:        false,
		ShowHomeStreak:            true,
		DailyBibleReminderEnabled: false,
		DailyBibleReminderTime:    DefaultDailyBibleReminderTime,
		WeeklyGoalsSummaryEnabled: false,
		WeeklyGoalsSummaryDay:     DefaultWeeklyGoalsSummaryDay,
		WeeklyGoalsSummaryTime:    DefaultWeeklyGoalsSummaryTime,
	}
}

func normalizePreferences(p UserPreferences) UserPreferences {
	def := DefaultPreferences()
	if !isValidTheme(p.Theme) {
		p.Theme = def.Theme
	}
	if !isValidColorTheme(p.ColorTheme) {
		p.ColorTheme = def.ColorTheme
	}
	if !isValidLocale(p.Locale) {
		p.Locale = def.Locale
	}
	if !isValidBibleTranslation(p.BibleTranslation) {
		p.BibleTranslation = def.BibleTranslation
	}
	if !isValidReminderTime(p.DailyBibleReminderTime) {
		p.DailyBibleReminderTime = def.DailyBibleReminderTime
	}
	if !isValidWeekday(p.WeeklyGoalsSummaryDay) {
		p.WeeklyGoalsSummaryDay = def.WeeklyGoalsSummaryDay
	}
	if !isValidReminderTime(p.WeeklyGoalsSummaryTime) {
		p.WeeklyGoalsSummaryTime = def.WeeklyGoalsSummaryTime
	}
	return p
}

func isValidTheme(v string) bool {
	return v == "system" || v == "light" || v == "dark"
}

func isValidColorTheme(v string) bool {
	return v == "papel" || v == "indigo" || v == "sage" || v == "amber" || v == "plum"
}

func isValidLocale(v string) bool {
	return v == "pt-BR" || v == "en-US"
}

func isValidBibleTranslation(v string) bool {
	return v == "ARC" || v == "ARA" || v == "NVI" || v == "NTLH"
}

func isValidReminderTime(v string) bool {
	if len(v) != 5 || v[2] != ':' {
		return false
	}
	h0, h1 := v[0], v[1]
	m0, m1 := v[3], v[4]
	if h0 < '0' || h0 > '9' || h1 < '0' || h1 > '9' || m0 < '0' || m0 > '9' || m1 < '0' || m1 > '9' {
		return false
	}
	hour := int(h0-'0')*10 + int(h1-'0')
	minute := int(m0-'0')*10 + int(m1-'0')
	return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

func isValidWeekday(v int) bool {
	return v >= 0 && v <= 6
}

func ValidateDisplayName(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if utf8.RuneCountInString(trimmed) > maxDisplayNameRunes {
		return "", ErrInvalidDisplayName
	}
	for _, r := range trimmed {
		if r < 0x20 || r == 0x7f {
			return "", ErrInvalidDisplayName
		}
	}
	return trimmed, nil
}

type UserProfile struct {
	UID           string          `json:"uid"`
	Email         string          `json:"email"`
	EmailVerified bool            `json:"emailVerified"`
	AuthProvider  string          `json:"authProvider"`
	DisplayName   string          `json:"displayName"`
	Timezone      string          `json:"timezone"`
	Preferences   UserPreferences `json:"preferences"`
	CreatedAt     *time.Time      `json:"createdAt"`
	UpdatedAt     *time.Time      `json:"updatedAt"`
}

type UpdatePreferencesInput struct {
	Theme                     *string `json:"theme"`
	ColorTheme                *string `json:"colorTheme"`
	Locale                    *string `json:"locale"`
	BibleTranslation          *string `json:"bibleTranslation"`
	ComfortableReading        *bool   `json:"comfortableReading"`
	ShowHomeStreak            *bool   `json:"showHomeStreak"`
	DailyBibleReminderEnabled *bool   `json:"dailyBibleReminderEnabled"`
	DailyBibleReminderTime    *string `json:"dailyBibleReminderTime"`
	WeeklyGoalsSummaryEnabled *bool   `json:"weeklyGoalsSummaryEnabled"`
	WeeklyGoalsSummaryDay     *int    `json:"weeklyGoalsSummaryDay"`
	WeeklyGoalsSummaryTime    *string `json:"weeklyGoalsSummaryTime"`
}

func (u *UpdatePreferencesInput) HasChanges() bool {
	if u == nil {
		return false
	}
	return u.Theme != nil ||
		u.ColorTheme != nil ||
		u.Locale != nil ||
		u.BibleTranslation != nil ||
		u.ComfortableReading != nil ||
		u.ShowHomeStreak != nil ||
		u.DailyBibleReminderEnabled != nil ||
		u.DailyBibleReminderTime != nil ||
		u.WeeklyGoalsSummaryEnabled != nil ||
		u.WeeklyGoalsSummaryDay != nil ||
		u.WeeklyGoalsSummaryTime != nil
}

type UpdateProfileInput struct {
	DisplayName httpapi.Optional[string]
	Timezone    *string
	Preferences *UpdatePreferencesInput
}

func ValidateUpdateProfileInput(input UpdateProfileInput) error {
	hasUpdate := input.DisplayName.Set || input.Timezone != nil || input.Preferences.HasChanges()
	if !hasUpdate {
		return ErrEmptyUpdate
	}
	if input.DisplayName.Set && input.DisplayName.Value != nil {
		if _, err := ValidateDisplayName(*input.DisplayName.Value); err != nil {
			return err
		}
	}
	if input.Timezone != nil {
		tz := strings.TrimSpace(*input.Timezone)
		if tz == "" || tz == "Local" {
			return bible.ErrInvalidTimezone
		}
		if _, err := time.LoadLocation(tz); err != nil {
			return fmt.Errorf("%w: %w", bible.ErrInvalidTimezone, err)
		}
	}
	if input.Preferences != nil {
		if input.Preferences.Theme != nil && !isValidTheme(strings.TrimSpace(*input.Preferences.Theme)) {
			return fmt.Errorf("%w: theme must be system, light, or dark", ErrInvalidPreference)
		}
		if input.Preferences.ColorTheme != nil && !isValidColorTheme(strings.TrimSpace(*input.Preferences.ColorTheme)) {
			return fmt.Errorf("%w: colorTheme must be papel, indigo, sage, amber, or plum", ErrInvalidPreference)
		}
		if input.Preferences.Locale != nil && !isValidLocale(strings.TrimSpace(*input.Preferences.Locale)) {
			return fmt.Errorf("%w: locale must be pt-BR or en-US", ErrInvalidPreference)
		}
		if input.Preferences.BibleTranslation != nil && !isValidBibleTranslation(strings.TrimSpace(*input.Preferences.BibleTranslation)) {
			return fmt.Errorf("%w: bibleTranslation must be ARC, ARA, NVI, or NTLH", ErrInvalidPreference)
		}
		if input.Preferences.DailyBibleReminderTime != nil && !isValidReminderTime(strings.TrimSpace(*input.Preferences.DailyBibleReminderTime)) {
			return fmt.Errorf("%w: dailyBibleReminderTime must be HH:MM (00:00-23:59)", ErrInvalidPreference)
		}
		if input.Preferences.WeeklyGoalsSummaryDay != nil && !isValidWeekday(*input.Preferences.WeeklyGoalsSummaryDay) {
			return fmt.Errorf("%w: weeklyGoalsSummaryDay must be between 0 and 6", ErrInvalidPreference)
		}
		if input.Preferences.WeeklyGoalsSummaryTime != nil && !isValidReminderTime(strings.TrimSpace(*input.Preferences.WeeklyGoalsSummaryTime)) {
			return fmt.Errorf("%w: weeklyGoalsSummaryTime must be HH:MM (00:00-23:59)", ErrInvalidPreference)
		}
	}
	return nil
}

type AccountExportProfile struct {
	UID               string          `json:"uid"`
	Email             string          `json:"email"`
	EmailVerified     bool            `json:"emailVerified"`
	AuthProvider      string          `json:"authProvider"`
	DisplayName       string          `json:"displayName"`
	Timezone          string          `json:"timezone"`
	Preferences       UserPreferences `json:"preferences"`
	CreatedAt         *time.Time      `json:"createdAt"`
	UpdatedAt         *time.Time      `json:"updatedAt"`
	ActiveBiblePlanID *string         `json:"activeBiblePlanId"`
	ReadingGoal       *reading.Goal   `json:"readingGoal"`
}

type AccountExportCounts struct {
	Books               int `json:"books"`
	BookQuotes          int `json:"bookQuotes"`
	MediaItems          int `json:"mediaItems"`
	Collections         int `json:"collections"`
	ReadingSessions     int `json:"readingSessions"`
	BiblePlans          int `json:"biblePlans"`
	BibleActivityMonths int `json:"bibleActivityMonths"`
	BibleNotes          int `json:"bibleNotes"`
	Rankings            int `json:"rankings"`
	FamilyMembers       int `json:"familyMembers"`
	FamilyInvites       int `json:"familyInvites"`
}

type AccountExport struct {
	SchemaVersion   string                   `json:"schemaVersion"`
	ExportedAt      time.Time                `json:"exportedAt"`
	Account         AccountExportProfile     `json:"account"`
	Summary         DashboardSummary         `json:"summary"`
	Books           []catalog.BookItem       `json:"books"`
	BookQuotes      []books.BookQuote        `json:"bookQuotes"`
	MediaItems      []catalog.MediaItem      `json:"mediaItems"`
	Collections     []collections.Collection `json:"collections"`
	ReadingSessions []reading.Session        `json:"readingSessions"`
	BiblePlans      []bible.Plan             `json:"biblePlans"`
	BibleActivity   []bible.ActivityMonth    `json:"bibleActivity"`
	BibleNotes      []bible.Note             `json:"bibleNotes"`
	Rankings        []rankings.Ranking       `json:"rankings"`
	FamilyMembers   []family.Member          `json:"familyMembers"`
	FamilyInvites   []family.Invite          `json:"familyInvites"`
	Counts          AccountExportCounts      `json:"counts"`
}

type AccountDeletionCounts struct {
	Profile         int `json:"profile"`
	Stats           int `json:"stats"`
	MediaItems      int `json:"mediaItems"`
	BookQuotes      int `json:"bookQuotes"`
	Collections     int `json:"collections"`
	ConsumptionLogs int `json:"consumptionLogs"`
	BiblePlans      int `json:"biblePlans"`
	BibleActivity   int `json:"bibleActivity"`
	BibleNotes      int `json:"bibleNotes"`
	Rankings        int `json:"rankings"`
	FamilyMembers   int `json:"familyMembers"`
	FamilyInvites   int `json:"familyInvites"`
	IdempotencyKeys int `json:"idempotencyKeys"`
}

type AccountDeletionResponse struct {
	Deleted       bool                  `json:"deleted"`
	UID           string                `json:"uid"`
	DeletedAt     time.Time             `json:"deletedAt"`
	AuthDeleted   bool                  `json:"authDeleted"`
	VerifiedEmpty bool                  `json:"verifiedEmpty"`
	DeletedCounts AccountDeletionCounts `json:"deletedCounts"`
}

type AuthAccountAdmin interface {
	UpdateDisplayName(ctx context.Context, uid, displayName string) error
	DeleteUser(ctx context.Context, uid string) error
}

type AccountStore interface {
	GetProfile(ctx context.Context, identity httpapi.AuthIdentity) (UserProfile, error)
	UpdateProfile(ctx context.Context, identity httpapi.AuthIdentity, input UpdateProfileInput) (UserProfile, error)
	DeleteAccountData(ctx context.Context, uid string) (AccountDeletionCounts, bool, error)
}

func cloneTimePtr(t *time.Time) *time.Time {
	if t == nil || t.IsZero() {
		return nil
	}
	v := t.UTC()
	return &v
}

func normalizeProvider(provider string) string {
	switch strings.TrimSpace(provider) {
	case "password", "google.com", "dev", "unknown":
		return strings.TrimSpace(provider)
	default:
		return "unknown"
	}
}

func applyPreferencePatch(base UserPreferences, patch *UpdatePreferencesInput) UserPreferences {
	out := normalizePreferences(base)
	if patch == nil {
		return out
	}
	if patch.Theme != nil {
		out.Theme = strings.TrimSpace(*patch.Theme)
	}
	if patch.ColorTheme != nil {
		out.ColorTheme = strings.TrimSpace(*patch.ColorTheme)
	}
	if patch.Locale != nil {
		out.Locale = strings.TrimSpace(*patch.Locale)
	}
	if patch.BibleTranslation != nil {
		out.BibleTranslation = strings.TrimSpace(*patch.BibleTranslation)
	}
	if patch.ComfortableReading != nil {
		out.ComfortableReading = *patch.ComfortableReading
	}
	if patch.ShowHomeStreak != nil {
		out.ShowHomeStreak = *patch.ShowHomeStreak
	}
	if patch.DailyBibleReminderEnabled != nil {
		out.DailyBibleReminderEnabled = *patch.DailyBibleReminderEnabled
	}
	if patch.DailyBibleReminderTime != nil {
		out.DailyBibleReminderTime = strings.TrimSpace(*patch.DailyBibleReminderTime)
	}
	if patch.WeeklyGoalsSummaryEnabled != nil {
		out.WeeklyGoalsSummaryEnabled = *patch.WeeklyGoalsSummaryEnabled
	}
	if patch.WeeklyGoalsSummaryDay != nil {
		out.WeeklyGoalsSummaryDay = *patch.WeeklyGoalsSummaryDay
	}
	if patch.WeeklyGoalsSummaryTime != nil {
		out.WeeklyGoalsSummaryTime = strings.TrimSpace(*patch.WeeklyGoalsSummaryTime)
	}
	return normalizePreferences(out)
}
