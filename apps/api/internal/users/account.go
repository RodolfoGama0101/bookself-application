package users

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/collections"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
)

const (
	AccountExportSchemaVersion = "1.0.0"
	AccountDeleteConfirmation  = "EXCLUIR"
	DefaultReauthMaxAge        = 5 * time.Minute
	maxDisplayNameRunes        = 80
)

var (
	ErrEmptyUpdate              = errors.New("at least one profile field must be provided")
	ErrInvalidDisplayName       = errors.New("displayName must be at most 80 printable characters")
	ErrInvalidPreference        = errors.New("invalid user preference value")
	ErrInvalidConfirmation      = errors.New("confirmation must be EXCLUIR")
	ErrReauthenticationRequired = errors.New("recent reauthentication required")
)

type UserPreferences struct {
	Theme            string `json:"theme" firestore:"theme"`
	Locale           string `json:"locale" firestore:"locale"`
	BibleTranslation string `json:"bibleTranslation" firestore:"bibleTranslation"`
}

func DefaultPreferences() UserPreferences {
	return UserPreferences{
		Theme:            "system",
		Locale:           "pt-BR",
		BibleTranslation: bible.TranslationCode,
	}
}

func normalizePreferences(p UserPreferences) UserPreferences {
	def := DefaultPreferences()
	if !isValidTheme(p.Theme) {
		p.Theme = def.Theme
	}
	if !isValidLocale(p.Locale) {
		p.Locale = def.Locale
	}
	if !isValidBibleTranslation(p.BibleTranslation) {
		p.BibleTranslation = def.BibleTranslation
	}
	return p
}

func isValidTheme(v string) bool {
	return v == "system" || v == "light" || v == "dark"
}

func isValidLocale(v string) bool {
	return v == "pt-BR" || v == "en-US"
}

func isValidBibleTranslation(v string) bool {
	return v == "ARC" || v == "ARA" || v == "NVI" || v == "NTLH"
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
	Theme            *string `json:"theme"`
	Locale           *string `json:"locale"`
	BibleTranslation *string `json:"bibleTranslation"`
}

func (u *UpdatePreferencesInput) HasChanges() bool {
	if u == nil {
		return false
	}
	return u.Theme != nil || u.Locale != nil || u.BibleTranslation != nil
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
		if input.Preferences.Locale != nil && !isValidLocale(strings.TrimSpace(*input.Preferences.Locale)) {
			return fmt.Errorf("%w: locale must be pt-BR or en-US", ErrInvalidPreference)
		}
		if input.Preferences.BibleTranslation != nil && !isValidBibleTranslation(strings.TrimSpace(*input.Preferences.BibleTranslation)) {
			return fmt.Errorf("%w: bibleTranslation must be ARC, ARA, NVI, or NTLH", ErrInvalidPreference)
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
	MediaItems          int `json:"mediaItems"`
	Collections         int `json:"collections"`
	ReadingSessions     int `json:"readingSessions"`
	BiblePlans          int `json:"biblePlans"`
	BibleActivityMonths int `json:"bibleActivityMonths"`
}

type AccountExport struct {
	SchemaVersion   string                   `json:"schemaVersion"`
	ExportedAt      time.Time                `json:"exportedAt"`
	Account         AccountExportProfile     `json:"account"`
	Summary         DashboardSummary         `json:"summary"`
	Books           []catalog.BookItem       `json:"books"`
	MediaItems      []catalog.MediaItem      `json:"mediaItems"`
	Collections     []collections.Collection `json:"collections"`
	ReadingSessions []reading.Session        `json:"readingSessions"`
	BiblePlans      []bible.Plan             `json:"biblePlans"`
	BibleActivity   []bible.ActivityMonth    `json:"bibleActivity"`
	Counts          AccountExportCounts      `json:"counts"`
}

type AccountDeletionCounts struct {
	Profile         int `json:"profile"`
	Stats           int `json:"stats"`
	MediaItems      int `json:"mediaItems"`
	Collections     int `json:"collections"`
	ConsumptionLogs int `json:"consumptionLogs"`
	BiblePlans      int `json:"biblePlans"`
	BibleActivity   int `json:"bibleActivity"`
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
	if patch.Locale != nil {
		out.Locale = strings.TrimSpace(*patch.Locale)
	}
	if patch.BibleTranslation != nil {
		out.BibleTranslation = strings.TrimSpace(*patch.BibleTranslation)
	}
	return normalizePreferences(out)
}
