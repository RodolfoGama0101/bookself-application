package users

import (
	"context"
	"errors"
	"fmt"
	"sort"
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
)

const (
	AccountExportSchemaVersion = "1.2.0"
	DefaultColorTheme          = "papel"
	AccountDeleteConfirmation  = "EXCLUIR"
	DefaultReauthMaxAge        = 5 * time.Minute
	maxDisplayNameRunes        = 80

	DefaultDailyBibleReminderTime = "08:00"
	MaxReadingAlerts              = 6
	maxAlertLabelRunes            = 60
	maxAlertMessageRunes          = 120
	maxAlertIDLen                 = 64
	maxAlertBookIDLen             = 128
)

var (
	ErrEmptyUpdate              = errors.New("at least one profile field must be provided")
	ErrInvalidDisplayName       = errors.New("displayName must be at most 80 printable characters")
	ErrInvalidPreference        = errors.New("invalid user preference value")
	ErrInvalidConfirmation      = errors.New("confirmation must be EXCLUIR")
	ErrReauthenticationRequired = errors.New("recent reauthentication required")
)

type ReadingAlert struct {
	ID         string  `json:"id" firestore:"id"`
	Target     string  `json:"target" firestore:"target"`
	Label      string  `json:"label" firestore:"label"`
	Time       string  `json:"time" firestore:"time"`
	DaysOfWeek []int   `json:"daysOfWeek" firestore:"daysOfWeek"`
	Enabled    bool    `json:"enabled" firestore:"enabled"`
	BookID     *string `json:"bookId,omitempty" firestore:"bookId,omitempty"`
	Message    *string `json:"message,omitempty" firestore:"message,omitempty"`
}

type UserPreferences struct {
	Theme              string         `json:"theme" firestore:"theme"`
	ColorTheme         string         `json:"colorTheme,omitempty" firestore:"colorTheme,omitempty"`
	Locale             string         `json:"locale" firestore:"locale"`
	BibleTranslation   string         `json:"bibleTranslation" firestore:"bibleTranslation"`
	ComfortableReading bool           `json:"comfortableReading" firestore:"comfortableReading"`
	ShowHomeStreak     bool           `json:"showHomeStreak" firestore:"showHomeStreak"`
	ReadingAlerts      []ReadingAlert `json:"readingAlerts" firestore:"readingAlerts"`
}

func DefaultPreferences() UserPreferences {
	return UserPreferences{
		Theme:              "system",
		ColorTheme:         DefaultColorTheme,
		Locale:             "pt-BR",
		BibleTranslation:   bible.TranslationCode,
		ComfortableReading: false,
		ShowHomeStreak:     true,
		ReadingAlerts:      []ReadingAlert{},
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
	if p.ReadingAlerts == nil {
		p.ReadingAlerts = []ReadingAlert{}
	} else {
		cleaned := make([]ReadingAlert, 0, len(p.ReadingAlerts))
		seenIDs := make(map[string]struct{}, len(p.ReadingAlerts))
		for _, alert := range p.ReadingAlerts {
			if len(cleaned) >= MaxReadingAlerts {
				break
			}
			norm, err := validateSingleReadingAlert(alert)
			if err != nil {
				continue
			}
			if _, dup := seenIDs[norm.ID]; dup {
				continue
			}
			seenIDs[norm.ID] = struct{}{}
			cleaned = append(cleaned, norm)
		}
		p.ReadingAlerts = cleaned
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

func isValidAlertID(v string) bool {
	if v == "" || len(v) > maxAlertIDLen {
		return false
	}
	for i := 0; i < len(v); i++ {
		c := v[i]
		isAlphaNum := (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
		if !isAlphaNum && c != '_' && c != '-' {
			return false
		}
	}
	return true
}

func hasControlChars(s string) bool {
	for _, r := range s {
		if r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

func validateSingleReadingAlert(a ReadingAlert) (ReadingAlert, error) {
	id := strings.TrimSpace(a.ID)
	if !isValidAlertID(id) {
		return ReadingAlert{}, fmt.Errorf("%w: readingAlerts id must be 1-%d alphanumeric, '-' or '_' characters", ErrInvalidPreference, maxAlertIDLen)
	}
	target := strings.TrimSpace(a.Target)
	if target != "bible" && target != "books" {
		return ReadingAlert{}, fmt.Errorf("%w: readingAlerts target must be bible or books", ErrInvalidPreference)
	}
	label := strings.TrimSpace(a.Label)
	labelLen := utf8.RuneCountInString(label)
	if labelLen == 0 || labelLen > maxAlertLabelRunes || hasControlChars(label) {
		return ReadingAlert{}, fmt.Errorf("%w: readingAlerts label must be 1-%d printable characters", ErrInvalidPreference, maxAlertLabelRunes)
	}
	tm := strings.TrimSpace(a.Time)
	if !isValidReminderTime(tm) {
		return ReadingAlert{}, fmt.Errorf("%w: readingAlerts time must be HH:MM (00:00-23:59)", ErrInvalidPreference)
	}
	if len(a.DaysOfWeek) == 0 || len(a.DaysOfWeek) > 7 {
		return ReadingAlert{}, fmt.Errorf("%w: readingAlerts daysOfWeek must have 1-7 entries", ErrInvalidPreference)
	}
	seenDays := make(map[int]struct{}, len(a.DaysOfWeek))
	days := make([]int, 0, len(a.DaysOfWeek))
	for _, d := range a.DaysOfWeek {
		if d < 0 || d > 6 {
			return ReadingAlert{}, fmt.Errorf("%w: readingAlerts daysOfWeek entries must be between 0 and 6", ErrInvalidPreference)
		}
		if _, dup := seenDays[d]; dup {
			return ReadingAlert{}, fmt.Errorf("%w: readingAlerts daysOfWeek must not contain duplicates", ErrInvalidPreference)
		}
		seenDays[d] = struct{}{}
		days = append(days, d)
	}
	sort.Ints(days)

	var bookID *string
	if a.BookID != nil {
		trimmed := strings.TrimSpace(*a.BookID)
		if trimmed != "" {
			if target != "books" {
				return ReadingAlert{}, fmt.Errorf("%w: readingAlerts bookId is only allowed for books target", ErrInvalidPreference)
			}
			if len(trimmed) > maxAlertBookIDLen || hasControlChars(trimmed) {
				return ReadingAlert{}, fmt.Errorf("%w: readingAlerts bookId is invalid", ErrInvalidPreference)
			}
			bookID = &trimmed
		}
	}

	var message *string
	if a.Message != nil {
		trimmed := strings.TrimSpace(*a.Message)
		if trimmed != "" {
			if utf8.RuneCountInString(trimmed) > maxAlertMessageRunes || hasControlChars(trimmed) {
				return ReadingAlert{}, fmt.Errorf("%w: readingAlerts message must be at most %d printable characters", ErrInvalidPreference, maxAlertMessageRunes)
			}
			message = &trimmed
		}
	}

	return ReadingAlert{
		ID:         id,
		Target:     target,
		Label:      label,
		Time:       tm,
		DaysOfWeek: days,
		Enabled:    a.Enabled,
		BookID:     bookID,
		Message:    message,
	}, nil
}

func validateReadingAlerts(alerts []ReadingAlert) ([]ReadingAlert, error) {
	if len(alerts) > MaxReadingAlerts {
		return nil, fmt.Errorf("%w: readingAlerts cannot exceed %d items", ErrInvalidPreference, MaxReadingAlerts)
	}
	out := make([]ReadingAlert, 0, len(alerts))
	seenIDs := make(map[string]struct{}, len(alerts))
	for _, a := range alerts {
		norm, err := validateSingleReadingAlert(a)
		if err != nil {
			return nil, err
		}
		if _, dup := seenIDs[norm.ID]; dup {
			return nil, fmt.Errorf("%w: readingAlerts contains duplicate id %q", ErrInvalidPreference, norm.ID)
		}
		seenIDs[norm.ID] = struct{}{}
		out = append(out, norm)
	}
	return out, nil
}

func cloneReadingAlerts(alerts []ReadingAlert) []ReadingAlert {
	if alerts == nil {
		return []ReadingAlert{}
	}
	out := make([]ReadingAlert, len(alerts))
	for i, a := range alerts {
		cp := ReadingAlert{
			ID:         a.ID,
			Target:     a.Target,
			Label:      a.Label,
			Time:       a.Time,
			DaysOfWeek: append([]int(nil), a.DaysOfWeek...),
			Enabled:    a.Enabled,
		}
		if a.BookID != nil {
			v := *a.BookID
			cp.BookID = &v
		}
		if a.Message != nil {
			v := *a.Message
			cp.Message = &v
		}
		out[i] = cp
	}
	return out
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
	Theme              *string         `json:"theme"`
	ColorTheme         *string         `json:"colorTheme"`
	Locale             *string         `json:"locale"`
	BibleTranslation   *string         `json:"bibleTranslation"`
	ComfortableReading *bool           `json:"comfortableReading"`
	ShowHomeStreak     *bool           `json:"showHomeStreak"`
	ReadingAlerts      *[]ReadingAlert `json:"readingAlerts"`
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
		u.ReadingAlerts != nil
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
		if input.Preferences.ReadingAlerts != nil {
			if _, err := validateReadingAlerts(*input.Preferences.ReadingAlerts); err != nil {
				return err
			}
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
}

type AccountExportCounts struct {
	Books               int `json:"books"`
	BookQuotes          int `json:"bookQuotes"`
	MediaItems          int `json:"mediaItems"`
	Collections         int `json:"collections"`
	BiblePlans          int `json:"biblePlans"`
	BibleActivityMonths int `json:"bibleActivityMonths"`
	BibleNotes          int `json:"bibleNotes"`
	Rankings            int `json:"rankings"`
	FamilyMembers       int `json:"familyMembers"`
	FamilyInvites       int `json:"familyInvites"`
}

type AccountExport struct {
	SchemaVersion string                   `json:"schemaVersion"`
	ExportedAt    time.Time                `json:"exportedAt"`
	Account       AccountExportProfile     `json:"account"`
	Summary       DashboardSummary         `json:"summary"`
	Books         []catalog.BookItem       `json:"books"`
	BookQuotes    []books.BookQuote        `json:"bookQuotes"`
	MediaItems    []catalog.MediaItem      `json:"mediaItems"`
	Collections   []collections.Collection `json:"collections"`
	BiblePlans    []bible.Plan             `json:"biblePlans"`
	BibleActivity []bible.ActivityMonth    `json:"bibleActivity"`
	BibleNotes    []bible.Note             `json:"bibleNotes"`
	Rankings      []rankings.Ranking       `json:"rankings"`
	FamilyMembers []family.Member          `json:"familyMembers"`
	FamilyInvites []family.Invite          `json:"familyInvites"`
	Counts        AccountExportCounts      `json:"counts"`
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
	out.ReadingAlerts = cloneReadingAlerts(out.ReadingAlerts)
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
	if patch.ReadingAlerts != nil {
		if validated, err := validateReadingAlerts(*patch.ReadingAlerts); err == nil {
			out.ReadingAlerts = validated
		}
	}
	return normalizePreferences(out)
}
