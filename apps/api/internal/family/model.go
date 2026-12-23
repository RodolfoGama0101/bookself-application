package family

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
)

const (
	MaxMembersPerUser        = 30
	MaxPendingInvitesPerUser = 20
	InviteTTL                = 7 * 24 * time.Hour
	MaxRelationshipLabelLen  = 40
	MaxInviteNoteLen         = 160
	InviteCodeBytes          = 12 // 16 URL-safe base64 chars
	DefaultDisplayName       = "Membro Bookself"
)

var (
	ErrNotFound              = errors.New("family resource not found")
	ErrInviteUnavailable     = errors.New("invite is expired, revoked or already accepted")
	ErrCannotAcceptOwnInvite = errors.New("cannot accept your own invite")
	ErrAlreadyConnected      = errors.New("users are already connected")
	ErrMemberLimitReached    = errors.New("maximum number of family members reached")
	ErrInviteLimitReached    = errors.New("maximum number of pending invites reached")
	ErrInviteAlreadyHandled  = errors.New("invite can no longer be revoked")
	ErrVisibilityRestricted  = errors.New("member has not shared this category")
	ErrInvalidCursor         = pagination.ErrInvalidCursor
	ErrInvalidInput          = errors.New("invalid family input")
)

type Relationship string

const (
	RelationshipSpouse      Relationship = "spouse"
	RelationshipChild       Relationship = "child"
	RelationshipParent      Relationship = "parent"
	RelationshipSibling     Relationship = "sibling"
	RelationshipGrandparent Relationship = "grandparent"
	RelationshipGrandchild  Relationship = "grandchild"
	RelationshipRelative    Relationship = "relative"
	RelationshipFriend      Relationship = "friend"
	RelationshipOther       Relationship = "other"
)

func IsValidRelationship(r Relationship) bool {
	switch r {
	case RelationshipSpouse,
		RelationshipChild,
		RelationshipParent,
		RelationshipSibling,
		RelationshipGrandparent,
		RelationshipGrandchild,
		RelationshipRelative,
		RelationshipFriend,
		RelationshipOther:
		return true
	default:
		return false
	}
}

func ReciprocalRelationship(r Relationship) Relationship {
	switch r {
	case RelationshipParent:
		return RelationshipChild
	case RelationshipChild:
		return RelationshipParent
	case RelationshipGrandparent:
		return RelationshipGrandchild
	case RelationshipGrandchild:
		return RelationshipGrandparent
	default:
		return r
	}
}

func ValidateRelationshipLabel(raw *string) (*string, error) {
	if raw == nil {
		return nil, nil
	}
	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(trimmed) > MaxRelationshipLabelLen {
		return nil, fmt.Errorf("%w: relationshipLabel must be at most %d characters", ErrInvalidInput, MaxRelationshipLabelLen)
	}
	for _, r := range trimmed {
		if r < 0x20 || r == 0x7f {
			return nil, fmt.Errorf("%w: relationshipLabel contains invalid characters", ErrInvalidInput)
		}
	}
	return &trimmed, nil
}

func ValidateInviteNote(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if utf8.RuneCountInString(trimmed) > MaxInviteNoteLen {
		return "", fmt.Errorf("%w: note must be at most %d characters", ErrInvalidInput, MaxInviteNoteLen)
	}
	for _, r := range trimmed {
		if (r < 0x20 && r != '\n') || r == 0x7f {
			return "", fmt.Errorf("%w: note contains invalid characters", ErrInvalidInput)
		}
	}
	return trimmed, nil
}

func NormalizeDisplayName(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return DefaultDisplayName
	}
	if utf8.RuneCountInString(trimmed) > 80 {
		runes := []rune(trimmed)
		return string(runes[:80])
	}
	return trimmed
}

func GenerateInviteCode() (string, error) {
	buf := make([]byte, InviteCodeBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate invite code: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

type InviteStatus string

const (
	InviteStatusPending  InviteStatus = "pending"
	InviteStatusAccepted InviteStatus = "accepted"
	InviteStatusRevoked  InviteStatus = "revoked"
	InviteStatusExpired  InviteStatus = "expired"
)

type Visibility struct {
	ShareBible           bool `json:"shareBible" firestore:"shareBible"`
	ShareBooks           bool `json:"shareBooks" firestore:"shareBooks"`
	ShareMovies          bool `json:"shareMovies" firestore:"shareMovies"`
	ShareSeries          bool `json:"shareSeries" firestore:"shareSeries"`
	ShareReadingActivity bool `json:"shareReadingActivity" firestore:"shareReadingActivity"`
}

func (v Visibility) AllowsMediaType(t catalog.MediaType) bool {
	switch t {
	case catalog.MediaTypeBook:
		return v.ShareBooks
	case catalog.MediaTypeMovie:
		return v.ShareMovies
	case catalog.MediaTypeSeries:
		return v.ShareSeries
	default:
		return false
	}
}

type Invite struct {
	Code              string       `json:"code"`
	Status            InviteStatus `json:"status"`
	Relationship      Relationship `json:"relationship"`
	RelationshipLabel *string      `json:"relationshipLabel"`
	Visibility        Visibility   `json:"visibility"`
	Note              string       `json:"note"`
	CreatedAt         time.Time    `json:"createdAt"`
	ExpiresAt         time.Time    `json:"expiresAt"`
	AcceptedAt        *time.Time   `json:"acceptedAt"`
}

type InvitePreview struct {
	Code                     string       `json:"code"`
	InviterDisplayName       string       `json:"inviterDisplayName"`
	InviterRelationship      Relationship `json:"inviterRelationship"`
	InviterRelationshipLabel *string      `json:"inviterRelationshipLabel"`
	SuggestedRelationship    Relationship `json:"suggestedRelationship"`
	InviterVisibility        Visibility   `json:"inviterVisibility"`
	Note                     string       `json:"note"`
	ExpiresAt                time.Time    `json:"expiresAt"`
}

type Member struct {
	MemberUID         string       `json:"memberUid"`
	DisplayName       string       `json:"displayName"`
	Relationship      Relationship `json:"relationship"`
	RelationshipLabel *string      `json:"relationshipLabel"`
	MyVisibility      Visibility   `json:"myVisibility"`
	TheirVisibility   Visibility   `json:"theirVisibility"`
	ConnectedAt       time.Time    `json:"connectedAt"`
	UpdatedAt         time.Time    `json:"updatedAt"`
}

type FamilyMediaSummary struct {
	MoviesCount *int `json:"moviesCount"`
	SeriesCount *int `json:"seriesCount"`
	Total       *int `json:"total"`
	Planned     *int `json:"planned"`
	InProgress  *int `json:"inProgress"`
	Completed   *int `json:"completed"`
}

type FamilyReadingSummary struct {
	CurrentStreakDays int            `json:"currentStreakDays"`
	LongestStreakDays int            `json:"longestStreakDays"`
	Today             string         `json:"today"`
	RecentDays        map[string]int `json:"recentDays"`
	WeeklyPagesRead   int            `json:"weeklyPagesRead"`
}

type RawSummary struct {
	Books     books.Summary
	Media     catalog.Summary
	Bible     bible.Summary
	Reading   FamilyReadingSummary
	UpdatedAt time.Time
}

type MemberOverview struct {
	Member    Member                `json:"member"`
	Books     *books.Summary        `json:"books"`
	Media     *FamilyMediaSummary   `json:"media"`
	Bible     *bible.Summary        `json:"bible"`
	Reading   *FamilyReadingSummary `json:"reading"`
	UpdatedAt time.Time             `json:"updatedAt"`
}

type SharedMediaItem struct {
	ID           string                `json:"id"`
	Type         catalog.MediaType     `json:"type"`
	Title        string                `json:"title"`
	CoverURL     *string               `json:"coverUrl"`
	Status       catalog.MediaStatus   `json:"status"`
	Rating       *int                  `json:"rating"`
	Tags         []string              `json:"tags"`
	BookDetails  *catalog.BookDetails  `json:"bookDetails,omitempty"`
	MediaDetails *catalog.MediaDetails `json:"mediaDetails,omitempty"`
	UpdatedAt    time.Time             `json:"updatedAt"`
}

type ListItemsResult struct {
	Items      []SharedMediaItem `json:"items"`
	NextCursor *string           `json:"nextCursor"`
}

func BuildMemberOverview(member Member, raw RawSummary) MemberOverview {
	out := MemberOverview{
		Member:    member,
		UpdatedAt: raw.UpdatedAt,
	}
	v := member.TheirVisibility
	if v.ShareBooks {
		b := raw.Books
		out.Books = &b
	}
	if v.ShareBible {
		bi := raw.Bible
		out.Bible = &bi
	}
	if v.ShareMovies || v.ShareSeries {
		ms := &FamilyMediaSummary{}
		if v.ShareMovies {
			c := raw.Media.Movies
			ms.MoviesCount = &c
		}
		if v.ShareSeries {
			c := raw.Media.Series
			ms.SeriesCount = &c
		}
		if v.ShareMovies && v.ShareSeries {
			total := raw.Media.Total
			planned := raw.Media.Planned
			inProgress := raw.Media.InProgress
			completed := raw.Media.Completed
			ms.Total = &total
			ms.Planned = &planned
			ms.InProgress = &inProgress
			ms.Completed = &completed
		}
		out.Media = ms
	}
	if v.ShareReadingActivity {
		rd := raw.Reading
		if rd.RecentDays == nil {
			rd.RecentDays = map[string]int{}
		}
		out.Reading = &rd
	}
	return out
}

func cloneStringPtr(p *string) *string {
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

func cloneTimePtr(t *time.Time) *time.Time {
	if t == nil || t.IsZero() {
		return nil
	}
	v := t.UTC()
	return &v
}

func resolveInviteStatus(status InviteStatus, expiresAt, now time.Time) InviteStatus {
	if status == InviteStatusPending && !expiresAt.IsZero() && now.After(expiresAt) {
		return InviteStatusExpired
	}
	return status
}
