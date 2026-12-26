package bible

import (
	"fmt"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type FirestoreRepository struct {
	client         *firestore.Client
	now            func() time.Time
	beforeTxCommit func(op string) error
	readCount      atomic.Int64
}

func NewFirestoreRepository(client *firestore.Client) *FirestoreRepository {
	return &FirestoreRepository{client: client, now: time.Now}
}

type fsPlanDoc struct {
	Name              string           `firestore:"name"`
	Translation       string           `firestore:"translation,omitempty"`
	PlanType          string           `firestore:"planType"`
	Status            string           `firestore:"status"`
	CompletedCount    int              `firestore:"completedCount"`
	CompletedChapters map[string][]int `firestore:"completedChapters"`
	LastRead          *ChapterPosition `firestore:"lastRead,omitempty"`
	Schedule          *PlanSchedule    `firestore:"schedule,omitempty"`
	StartedAt         time.Time        `firestore:"startedAt"`
	FinishedAt        *time.Time       `firestore:"finishedAt"`
	UpdatedAt         time.Time        `firestore:"updatedAt"`
	ReadingHistory    *readingHistory  `firestore:"readingHistory,omitempty"`
}

type fsActivityDoc struct {
	PlanID               string         `firestore:"planId"`
	Month                string         `firestore:"month"`
	Days                 map[string]int `firestore:"days"`
	TotalChaptersInMonth int            `firestore:"totalChaptersInMonth"`
	UpdatedAt            time.Time      `firestore:"updatedAt"`
}

type fsBibleSummary struct {
	ActivePlanID             *string        `firestore:"activePlanId"`
	ActivePlanName           *string        `firestore:"activePlanName"`
	ChaptersRead             int            `firestore:"chaptersRead"`
	TotalChapters            int            `firestore:"totalChapters"`
	CompletedBooks           int            `firestore:"completedBooks"`
	OldTestamentChaptersRead int            `firestore:"oldTestamentChaptersRead"`
	NewTestamentChaptersRead int            `firestore:"newTestamentChaptersRead"`
	BookChapterCounts        map[string]int `firestore:"bookChapterCounts"`
	CurrentStreakDays        int            `firestore:"currentStreakDays"`
	LongestStreakDays        int            `firestore:"longestStreakDays"`
	LastReadDate             *string        `firestore:"lastReadDate"`
	RecentDays               map[string]int `firestore:"recentDays"`
}

func (s fsBibleSummary) toSummary(today time.Time) Summary {
	var activePlanID *string
	if s.ActivePlanID != nil {
		copied := *s.ActivePlanID
		activePlanID = &copied
	}
	var activePlanName *string
	if s.ActivePlanName != nil {
		copied := *s.ActivePlanName
		activePlanName = &copied
	}
	current := s.CurrentStreakDays
	if s.LastReadDate != nil && *s.LastReadDate < civilDay(today).AddDate(0, 0, -1).Format(activityDate) {
		current = 0
	}
	bookCounts := make(map[string]int, len(s.BookChapterCounts))
	for k, v := range s.BookChapterCounts {
		if v > 0 {
			bookCounts[k] = v
		}
	}
	totalChapters := s.TotalChapters
	if totalChapters <= 0 {
		totalChapters = TotalBibleChapters
	}
	recent := make(map[string]int, 7)
	for offset := 0; offset < 7; offset++ {
		date := today.AddDate(0, 0, -offset).Format(activityDate)
		recent[date] = s.RecentDays[date]
	}
	return Summary{
		ActivePlanID:             activePlanID,
		ActivePlanName:           activePlanName,
		ChaptersRead:             s.ChaptersRead,
		TotalChapters:            totalChapters,
		CompletedBooks:           s.CompletedBooks,
		OldTestamentChaptersRead: s.OldTestamentChaptersRead,
		NewTestamentChaptersRead: s.NewTestamentChaptersRead,
		BookChapterCounts:        bookCounts,
		CurrentStreakDays:        current,
		LongestStreakDays:        s.LongestStreakDays,
		Today:                    today.Format(activityDate),
		RecentDays:               recent,
	}
}

// DecodeFirestoreSummary decodes stats/summary.bible and timezone from a single Firestore snapshot.
func DecodeFirestoreSummary(snap *firestore.DocumentSnapshot, now time.Time) (Summary, bool, error) {
	if snap == nil || !snap.Exists() {
		return EmptySummary(now, DefaultTimezone), false, nil
	}
	var raw struct {
		Bible    *fsBibleSummary `firestore:"bible"`
		Timezone string          `firestore:"timezone"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return Summary{}, false, fmt.Errorf("decode bible summary: %w", err)
	}
	today := activityTime(now, raw.Timezone)
	if raw.Bible == nil {
		return EmptySummary(now, raw.Timezone), false, nil
	}
	return raw.Bible.toSummary(today), true, nil
}

func pruneRecentDays(days map[string]int, today time.Time) map[string]int {
	if len(days) == 0 {
		return map[string]int{}
	}
	cutoff := civilDay(today).AddDate(0, 0, -14).Format(activityDate)
	pruned := make(map[string]int, min(len(days), 15))
	for dayKey, count := range days {
		if count > 0 && dayKey >= cutoff {
			pruned[dayKey] = count
		}
	}
	return pruned
}

func (r *FirestoreRepository) userDoc(uid string) *firestore.DocumentRef {
	return r.client.Collection("users").Doc(uid)
}

func (r *FirestoreRepository) plansCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("biblePlans")
}

func (r *FirestoreRepository) activityCollection(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("bibleActivity")
}

func (r *FirestoreRepository) summaryDoc(uid string) *firestore.DocumentRef {
	return r.client.Collection("users").Doc(uid).Collection("stats").Doc("summary")
}

func docToPlan(id string, d fsPlanDoc) Plan {
	translation := d.Translation
	if translation == "" {
		translation = TranslationCode
	}
	chapters := make(map[string][]int, len(d.CompletedChapters))
	for k, v := range d.CompletedChapters {
		chapters[k] = slices.Clone(v)
	}
	return Plan{
		ID:                id,
		Name:              d.Name,
		Translation:       translation,
		PlanType:          PlanType(d.PlanType),
		Status:            PlanStatus(d.Status),
		CompletedCount:    d.CompletedCount,
		CompletedChapters: chapters,
		LastRead:          d.LastRead,
		Schedule:          cloneSchedule(d.Schedule),
		StartedAt:         d.StartedAt,
		FinishedAt:        d.FinishedAt,
		UpdatedAt:         d.UpdatedAt,
	}
}

type userBibleSettings struct {
	activePlanID  *string
	hasActivePlan bool
	timezone      string
}

func decodeUserSettingsSnapshot(snap *firestore.DocumentSnapshot) (userBibleSettings, error) {
	if snap == nil || !snap.Exists() {
		return userBibleSettings{}, nil
	}
	values := snap.Data()
	timezone, _ := values["timezone"].(string)
	rawID, hasActivePlan := values["activeBiblePlanId"]
	settings := userBibleSettings{hasActivePlan: hasActivePlan, timezone: timezone}
	if id, ok := rawID.(string); ok && strings.TrimSpace(id) != "" {
		id = strings.TrimSpace(id)
		settings.activePlanID = &id
	}
	return settings, nil
}

func resolveStoredActiveIDFromSnapshots(
	settings userBibleSettings,
	previous fsBibleSummary,
	hasSummary bool,
) (*string, bool, string) {
	if settings.hasActivePlan {
		return settings.activePlanID, true, settings.timezone
	}
	if hasSummary && previous.ActivePlanID != nil {
		if trimmed := strings.TrimSpace(*previous.ActivePlanID); trimmed != "" {
			return &trimmed, false, settings.timezone
		}
	}
	return nil, false, settings.timezone
}

func (r *FirestoreRepository) readUserSettingsInTx(tx *firestore.Transaction, userRef *firestore.DocumentRef) (userBibleSettings, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(userRef)
	if status.Code(err) == codes.NotFound {
		return userBibleSettings{}, nil
	}
	if err != nil {
		return userBibleSettings{}, fmt.Errorf("read user bible settings: %w", err)
	}
	return decodeUserSettingsSnapshot(snap)
}

func (r *FirestoreRepository) resolveStoredActiveIDInTx(
	tx *firestore.Transaction,
	userRef, summaryRef *firestore.DocumentRef,
) (*string, bool, string, error) {
	settings, err := r.readUserSettingsInTx(tx, userRef)
	if err != nil {
		return nil, false, "", err
	}
	if settings.hasActivePlan {
		return settings.activePlanID, true, settings.timezone, nil
	}
	previous, hasSummary, err := r.readSummaryInTx(tx, summaryRef)
	if err != nil {
		return nil, false, "", err
	}
	if hasSummary && previous.ActivePlanID != nil {
		if trimmed := strings.TrimSpace(*previous.ActivePlanID); trimmed != "" {
			return &trimmed, false, settings.timezone, nil
		}
	}
	return nil, false, settings.timezone, nil
}

func decodeSummarySnapshot(snap *firestore.DocumentSnapshot) (fsBibleSummary, bool, error) {
	if snap == nil || !snap.Exists() {
		return fsBibleSummary{}, false, nil
	}

	var raw struct {
		Bible *fsBibleSummary `firestore:"bible"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return fsBibleSummary{}, false, fmt.Errorf("decode bible summary: %w", err)
	}
	if raw.Bible == nil {
		return fsBibleSummary{}, false, nil
	}
	return *raw.Bible, true, nil
}

func (r *FirestoreRepository) readSummaryInTx(tx *firestore.Transaction, summaryRef *firestore.DocumentRef) (fsBibleSummary, bool, error) {
	r.readCount.Add(1)
	snap, err := tx.Get(summaryRef)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return fsBibleSummary{}, false, nil
		}
		return fsBibleSummary{}, false, fmt.Errorf("read bible summary: %w", err)
	}

	return decodeSummarySnapshot(snap)
}

func (r *FirestoreRepository) writeActiveAndSummaryInTx(
	tx *firestore.Transaction,
	userRef, summaryRef *firestore.DocumentRef,
	nextSummary fsBibleSummary,
	now time.Time,
) error {
	var activeVal any
	if nextSummary.ActivePlanID != nil {
		activeVal = *nextSummary.ActivePlanID
	}
	if err := tx.Set(userRef, map[string]any{
		"activeBiblePlanId": activeVal,
		"updatedAt":         now,
	}, firestore.MergeAll); err != nil {
		return fmt.Errorf("sync user active bible plan: %w", err)
	}
	if err := tx.Set(summaryRef, map[string]any{
		"bible":     nextSummary,
		"updatedAt": now,
	}, firestore.MergeAll); err != nil {
		return fmt.Errorf("sync bible summary: %w", err)
	}
	return nil
}
