package users

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type UserPurger interface {
	PurgeUser(uid string) int
}

type BibleUserPurger interface {
	PurgeUser(uid string) (plansDeleted int, activityDeleted int)
}

type storedUserProfile struct {
	DisplayName    string          `json:"displayName"`
	DisplayNameSet bool            `json:"displayNameSet,omitempty"`
	Email          string          `json:"email,omitempty"`
	Preferences    UserPreferences `json:"preferences"`
	CreatedAt      time.Time       `json:"createdAt"`
	UpdatedAt      time.Time       `json:"updatedAt"`
}

type Snapshot struct {
	Profiles map[string]storedUserProfile `json:"profiles,omitempty"`
}

type MemoryAccountStore struct {
	mu             sync.RWMutex
	profiles       map[string]storedUserProfile
	bibleRepo      bible.Repository
	booksPurger    UserPurger
	mediaPurger    UserPurger
	colPurger      UserPurger
	readPurger     UserPurger
	biblePurger    BibleUserPurger
	familyPurger   UserPurger
	rankingsPurger UserPurger
	idemp          *idempotency.MemoryStore
	onChange       func()
	now            func() time.Time
}

func NewMemoryAccountStore(
	bibleRepo bible.Repository,
	booksPurger UserPurger,
	mediaPurger UserPurger,
	colPurger UserPurger,
	readPurger UserPurger,
	biblePurger BibleUserPurger,
) *MemoryAccountStore {
	return &MemoryAccountStore{
		profiles:    make(map[string]storedUserProfile),
		bibleRepo:   bibleRepo,
		booksPurger: booksPurger,
		mediaPurger: mediaPurger,
		colPurger:   colPurger,
		readPurger:  readPurger,
		biblePurger: biblePurger,
		idemp:       idempotency.NewMemoryStore(),
		now:         func() time.Time { return time.Now().UTC().Truncate(time.Microsecond) },
	}
}

func (s *MemoryAccountStore) SetFamilyPurger(p UserPurger) {
	s.mu.Lock()
	s.familyPurger = p
	s.mu.Unlock()
}

func (s *MemoryAccountStore) SetRankingsPurger(p UserPurger) {
	s.mu.Lock()
	s.rankingsPurger = p
	s.mu.Unlock()
}

func (s *MemoryAccountStore) SetOnChange(fn func()) {
	s.mu.Lock()
	s.onChange = fn
	s.mu.Unlock()
}

func (s *MemoryAccountStore) notifyChange() {
	s.mu.RLock()
	fn := s.onChange
	s.mu.RUnlock()
	if fn != nil {
		fn()
	}
}

func (s *MemoryAccountStore) Export() Snapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()

	copied := maps.Clone(s.profiles)
	if copied == nil {
		copied = make(map[string]storedUserProfile)
	}
	return Snapshot{Profiles: copied}
}

func (s *MemoryAccountStore) Import(snap Snapshot) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if snap.Profiles == nil {
		s.profiles = make(map[string]storedUserProfile)
		return
	}
	s.profiles = maps.Clone(snap.Profiles)
}

func (s *MemoryAccountStore) GetProfile(ctx context.Context, identity httpapi.AuthIdentity) (UserProfile, error) {
	timezone := bible.DefaultTimezone
	if s.bibleRepo != nil {
		tz, err := s.bibleRepo.UserTimezone(ctx, identity.UID)
		if err != nil {
			return UserProfile{}, fmt.Errorf("load timezone: %w", err)
		}
		timezone = tz
	}

	s.mu.RLock()
	stored, exists := s.profiles[identity.UID]
	s.mu.RUnlock()

	displayName := strings.TrimSpace(identity.DisplayName)
	prefs := DefaultPreferences()
	email := strings.TrimSpace(identity.Email)
	var createdAt *time.Time
	var updatedAt *time.Time

	if exists {
		prefs = normalizePreferences(stored.Preferences)
		if stored.DisplayNameSet || strings.TrimSpace(stored.DisplayName) != "" {
			displayName = stored.DisplayName
		}
		if email == "" {
			email = stored.Email
		}
		createdAt = cloneTimePtr(&stored.CreatedAt)
		updatedAt = cloneTimePtr(&stored.UpdatedAt)
	}

	return UserProfile{
		UID:           identity.UID,
		Email:         email,
		EmailVerified: identity.EmailVerified,
		AuthProvider:  normalizeProvider(identity.Provider),
		DisplayName:   displayName,
		Timezone:      timezone,
		Preferences:   prefs,
		CreatedAt:     createdAt,
		UpdatedAt:     updatedAt,
	}, nil
}

func (s *MemoryAccountStore) UpdateProfile(
	ctx context.Context,
	identity httpapi.AuthIdentity,
	input UpdateProfileInput,
) (UserProfile, error) {
	if err := ValidateUpdateProfileInput(input); err != nil {
		return UserProfile{}, err
	}

	op := "users.updateProfile"
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && s.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return UserProfile{}, err
		}
		rec, hit, err := s.idemp.Get(identity.UID, op, key, reqHash)
		if err != nil {
			return UserProfile{}, err
		}
		if hit {
			return idempotency.DecodeResponse[UserProfile](rec)
		}
	}

	if input.Timezone != nil && s.bibleRepo != nil {
		if err := s.bibleRepo.SetUserTimezone(ctx, identity.UID, strings.TrimSpace(*input.Timezone)); err != nil {
			return UserProfile{}, err
		}
	}

	timezone := bible.DefaultTimezone
	if s.bibleRepo != nil {
		tz, err := s.bibleRepo.UserTimezone(ctx, identity.UID)
		if err != nil {
			return UserProfile{}, fmt.Errorf("load timezone: %w", err)
		}
		timezone = tz
	} else if input.Timezone != nil {
		timezone = strings.TrimSpace(*input.Timezone)
	}

	now := s.now()
	s.mu.Lock()
	if hasKey && s.idemp != nil {
		rec, hit, err := s.idemp.Get(identity.UID, op, key, reqHash)
		if err != nil {
			s.mu.Unlock()
			return UserProfile{}, err
		}
		if hit {
			s.mu.Unlock()
			return idempotency.DecodeResponse[UserProfile](rec)
		}
	}

	stored, exists := s.profiles[identity.UID]
	if !exists {
		stored = storedUserProfile{
			DisplayName: strings.TrimSpace(identity.DisplayName),
			Email:       strings.TrimSpace(identity.Email),
			Preferences: DefaultPreferences(),
			CreatedAt:   now,
		}
	}

	if strings.TrimSpace(identity.Email) != "" {
		stored.Email = strings.TrimSpace(identity.Email)
	}
	if input.DisplayName.Set {
		stored.DisplayNameSet = true
		if input.DisplayName.Value == nil {
			stored.DisplayName = ""
		} else {
			cleaned, err := ValidateDisplayName(*input.DisplayName.Value)
			if err != nil {
				s.mu.Unlock()
				return UserProfile{}, err
			}
			stored.DisplayName = cleaned
		}
	}
	if input.Preferences != nil {
		stored.Preferences = applyPreferencePatch(stored.Preferences, input.Preferences)
	} else {
		stored.Preferences = normalizePreferences(stored.Preferences)
	}
	if stored.CreatedAt.IsZero() {
		stored.CreatedAt = now
	}
	stored.UpdatedAt = now
	s.profiles[identity.UID] = stored

	profile := UserProfile{
		UID:           identity.UID,
		Email:         stored.Email,
		EmailVerified: identity.EmailVerified,
		AuthProvider:  normalizeProvider(identity.Provider),
		DisplayName:   stored.DisplayName,
		Timezone:      timezone,
		Preferences:   stored.Preferences,
		CreatedAt:     cloneTimePtr(&stored.CreatedAt),
		UpdatedAt:     cloneTimePtr(&stored.UpdatedAt),
	}

	if hasKey && s.idemp != nil {
		if err := s.idemp.Save(identity.UID, op, key, reqHash, identity.UID, profile, now); err != nil {
			s.mu.Unlock()
			return UserProfile{}, err
		}
	}
	s.mu.Unlock()
	s.notifyChange()

	return profile, nil
}

func (s *MemoryAccountStore) DeleteAccountData(_ context.Context, uid string) (AccountDeletionCounts, bool, error) {
	var counts AccountDeletionCounts

	s.mu.Lock()
	if _, existed := s.profiles[uid]; existed {
		delete(s.profiles, uid)
		counts.Profile = 1
	}
	s.mu.Unlock()

	if s.booksPurger != nil {
		counts.MediaItems += s.booksPurger.PurgeUser(uid)
	}
	if s.mediaPurger != nil {
		counts.MediaItems += s.mediaPurger.PurgeUser(uid)
	}
	if s.colPurger != nil {
		counts.Collections = s.colPurger.PurgeUser(uid)
	}
	if s.readPurger != nil {
		counts.ConsumptionLogs = s.readPurger.PurgeUser(uid)
	}
	if s.biblePurger != nil {
		plans, activity := s.biblePurger.PurgeUser(uid)
		counts.BiblePlans = plans
		counts.BibleActivity = activity
	}
	if s.familyPurger != nil {
		s.familyPurger.PurgeUser(uid)
	}
	if s.rankingsPurger != nil {
		counts.Rankings = s.rankingsPurger.PurgeUser(uid)
	}
	if s.idemp != nil {
		counts.IdempotencyKeys = s.idemp.PurgeUser(uid)
	}

	s.mu.RLock()
	_, stillExists := s.profiles[uid]
	s.mu.RUnlock()

	s.notifyChange()
	return counts, !stillExists, nil
}

type fsUserPreferences struct {
	Theme                     string `firestore:"theme"`
	ColorTheme                string `firestore:"colorTheme,omitempty"`
	Locale                    string `firestore:"locale"`
	BibleTranslation          string `firestore:"bibleTranslation"`
	ComfortableReading        *bool  `firestore:"comfortableReading,omitempty"`
	ShowHomeStreak            *bool  `firestore:"showHomeStreak,omitempty"`
	DailyBibleReminderEnabled *bool  `firestore:"dailyBibleReminderEnabled,omitempty"`
	DailyBibleReminderTime    string `firestore:"dailyBibleReminderTime,omitempty"`
	WeeklyGoalsSummaryEnabled *bool  `firestore:"weeklyGoalsSummaryEnabled,omitempty"`
	WeeklyGoalsSummaryDay     *int   `firestore:"weeklyGoalsSummaryDay,omitempty"`
	WeeklyGoalsSummaryTime    string `firestore:"weeklyGoalsSummaryTime,omitempty"`
}

func decodeFirestorePreferences(raw *fsUserPreferences) UserPreferences {
	prefs := DefaultPreferences()
	if raw == nil {
		return prefs
	}
	if strings.TrimSpace(raw.Theme) != "" {
		prefs.Theme = strings.TrimSpace(raw.Theme)
	}
	if strings.TrimSpace(raw.ColorTheme) != "" {
		prefs.ColorTheme = strings.TrimSpace(raw.ColorTheme)
	}
	if strings.TrimSpace(raw.Locale) != "" {
		prefs.Locale = strings.TrimSpace(raw.Locale)
	}
	if strings.TrimSpace(raw.BibleTranslation) != "" {
		prefs.BibleTranslation = strings.TrimSpace(raw.BibleTranslation)
	}
	if raw.ComfortableReading != nil {
		prefs.ComfortableReading = *raw.ComfortableReading
	}
	if raw.ShowHomeStreak != nil {
		prefs.ShowHomeStreak = *raw.ShowHomeStreak
	}
	if raw.DailyBibleReminderEnabled != nil {
		prefs.DailyBibleReminderEnabled = *raw.DailyBibleReminderEnabled
	}
	if strings.TrimSpace(raw.DailyBibleReminderTime) != "" {
		prefs.DailyBibleReminderTime = strings.TrimSpace(raw.DailyBibleReminderTime)
	}
	if raw.WeeklyGoalsSummaryEnabled != nil {
		prefs.WeeklyGoalsSummaryEnabled = *raw.WeeklyGoalsSummaryEnabled
	}
	if raw.WeeklyGoalsSummaryDay != nil {
		prefs.WeeklyGoalsSummaryDay = *raw.WeeklyGoalsSummaryDay
	}
	if strings.TrimSpace(raw.WeeklyGoalsSummaryTime) != "" {
		prefs.WeeklyGoalsSummaryTime = strings.TrimSpace(raw.WeeklyGoalsSummaryTime)
	}
	return normalizePreferences(prefs)
}

type fsUserDoc struct {
	DisplayName    string             `firestore:"displayName"`
	DisplayNameSet bool               `firestore:"displayNameSet,omitempty"`
	Email          string             `firestore:"email"`
	Timezone       string             `firestore:"timezone"`
	Preferences    *fsUserPreferences `firestore:"preferences,omitempty"`
	CreatedAt      *time.Time         `firestore:"createdAt,omitempty"`
	UpdatedAt      *time.Time         `firestore:"updatedAt,omitempty"`
}

type FirestoreAccountStore struct {
	client    *firestore.Client
	now       func() time.Time
	readCount atomic.Int64
}

func NewFirestoreAccountStore(client *firestore.Client) *FirestoreAccountStore {
	return &FirestoreAccountStore{
		client: client,
		now:    func() time.Time { return time.Now().UTC() },
	}
}

func (s *FirestoreAccountStore) ReadCount() int64 {
	return s.readCount.Load()
}

func (s *FirestoreAccountStore) ResetReadCount() {
	s.readCount.Store(0)
}

func (s *FirestoreAccountStore) userDoc(uid string) *firestore.DocumentRef {
	return s.client.Collection("users").Doc(uid)
}

func (s *FirestoreAccountStore) summaryDoc(uid string) *firestore.DocumentRef {
	return s.client.Collection("users").Doc(uid).Collection("stats").Doc("summary")
}

func validAccountTimezone(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "Local" {
		return bible.DefaultTimezone
	}
	if _, err := time.LoadLocation(trimmed); err != nil {
		return bible.DefaultTimezone
	}
	return trimmed
}

func (s *FirestoreAccountStore) GetProfile(ctx context.Context, identity httpapi.AuthIdentity) (UserProfile, error) {
	s.readCount.Add(1)
	snap, err := s.userDoc(identity.UID).Get(ctx)
	if err != nil && status.Code(err) != codes.NotFound {
		return UserProfile{}, fmt.Errorf("read user profile: %w", err)
	}

	displayName := strings.TrimSpace(identity.DisplayName)
	email := strings.TrimSpace(identity.Email)
	timezone := bible.DefaultTimezone
	prefs := DefaultPreferences()
	var createdAt *time.Time
	var updatedAt *time.Time

	if snap != nil && snap.Exists() {
		var raw fsUserDoc
		if decErr := snap.DataTo(&raw); decErr != nil {
			return UserProfile{}, fmt.Errorf("decode user profile: %w", decErr)
		}
		if raw.DisplayNameSet || strings.TrimSpace(raw.DisplayName) != "" {
			displayName = raw.DisplayName
		}
		if email == "" {
			email = strings.TrimSpace(raw.Email)
		}
		timezone = validAccountTimezone(raw.Timezone)
		prefs = decodeFirestorePreferences(raw.Preferences)
		createdAt = cloneTimePtr(raw.CreatedAt)
		updatedAt = cloneTimePtr(raw.UpdatedAt)
	}

	return UserProfile{
		UID:           identity.UID,
		Email:         email,
		EmailVerified: identity.EmailVerified,
		AuthProvider:  normalizeProvider(identity.Provider),
		DisplayName:   displayName,
		Timezone:      timezone,
		Preferences:   prefs,
		CreatedAt:     createdAt,
		UpdatedAt:     updatedAt,
	}, nil
}

func (s *FirestoreAccountStore) UpdateProfile(
	ctx context.Context,
	identity httpapi.AuthIdentity,
	input UpdateProfileInput,
) (UserProfile, error) {
	if err := ValidateUpdateProfileInput(input); err != nil {
		return UserProfile{}, err
	}

	userRef := s.userDoc(identity.UID)
	summaryRef := s.summaryDoc(identity.UID)
	const op = "users.updateProfile"
	var out UserProfile

	err := s.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		now := s.now().UTC()
		var idempRef *firestore.DocumentRef
		var idempKey string
		var reqHash string
		if key, hasKey := httpapi.IdempotencyKeyFromContext(ctx); hasKey {
			var hashErr error
			reqHash, hashErr = idempotency.HashPayload(input)
			if hashErr != nil {
				return hashErr
			}
			idempKey = key
			idempRef = idempotency.Collection(s.client, identity.UID).Doc(idempotency.DocID(op, key))
			s.readCount.Add(1)
			rec, hit, checkErr := idempotency.CheckInTx(tx, idempRef, reqHash)
			if checkErr != nil {
				return checkErr
			}
			if hit {
				replayed, decErr := idempotency.DecodeResponse[UserProfile](rec)
				if decErr != nil {
					return decErr
				}
				out = replayed
				return nil
			}
		}

		s.readCount.Add(1)
		snap, err := tx.Get(userRef)
		if err != nil && status.Code(err) != codes.NotFound {
			return fmt.Errorf("read user profile in tx: %w", err)
		}

		var raw fsUserDoc
		if snap != nil && snap.Exists() {
			if decErr := snap.DataTo(&raw); decErr != nil {
				return fmt.Errorf("decode user profile in tx: %w", decErr)
			}
		}

		displayName := strings.TrimSpace(identity.DisplayName)
		if raw.DisplayNameSet || strings.TrimSpace(raw.DisplayName) != "" {
			displayName = raw.DisplayName
		}
		displayNameSet := raw.DisplayNameSet
		if input.DisplayName.Set {
			displayNameSet = true
			if input.DisplayName.Value == nil {
				displayName = ""
			} else {
				cleaned, valErr := ValidateDisplayName(*input.DisplayName.Value)
				if valErr != nil {
					return valErr
				}
				displayName = cleaned
			}
		}

		email := strings.TrimSpace(identity.Email)
		if email == "" {
			email = strings.TrimSpace(raw.Email)
		}

		timezone := validAccountTimezone(raw.Timezone)
		timezoneChanged := false
		if input.Timezone != nil {
			nextTZ := strings.TrimSpace(*input.Timezone)
			if nextTZ != timezone {
				timezoneChanged = true
			}
			timezone = nextTZ
		}

		prefs := decodeFirestorePreferences(raw.Preferences)
		if input.Preferences != nil {
			prefs = applyPreferencePatch(prefs, input.Preferences)
		}

		createdAt := now
		if raw.CreatedAt != nil && !raw.CreatedAt.IsZero() {
			createdAt = raw.CreatedAt.UTC()
		}

		updateFields := map[string]any{
			"displayName":    displayName,
			"displayNameSet": displayNameSet,
			"email":          email,
			"timezone":       timezone,
			"preferences":    prefs,
			"createdAt":      createdAt,
			"updatedAt":      now,
		}
		if err := tx.Set(userRef, updateFields, firestore.MergeAll); err != nil {
			return fmt.Errorf("write user profile: %w", err)
		}

		if timezoneChanged || input.Timezone != nil {
			if err := tx.Set(summaryRef, map[string]any{
				"timezone":  timezone,
				"updatedAt": now,
			}, firestore.MergeAll); err != nil {
				return fmt.Errorf("sync summary timezone: %w", err)
			}
		}

		out = UserProfile{
			UID:           identity.UID,
			Email:         email,
			EmailVerified: identity.EmailVerified,
			AuthProvider:  normalizeProvider(identity.Provider),
			DisplayName:   displayName,
			Timezone:      timezone,
			Preferences:   prefs,
			CreatedAt:     &createdAt,
			UpdatedAt:     &now,
		}

		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, idempKey, op, reqHash, identity.UID, out, now); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		return UserProfile{}, err
	}

	if input.DisplayName.Set {
		s.propagateDisplayNameToFamily(ctx, identity.UID, out.DisplayName)
	}

	return out, nil
}

func (s *FirestoreAccountStore) propagateDisplayNameToFamily(ctx context.Context, uid, displayName string) {
	memberDocs, err := s.userDoc(uid).Collection("familyMembers").Select().Limit(30).Documents(ctx).GetAll()
	if err != nil || len(memberDocs) == 0 {
		return
	}
	batch := s.client.Batch()
	now := s.now()
	updates := []firestore.Update{
		{Path: "displayName", Value: displayName},
		{Path: "updatedAt", Value: now},
	}
	for _, doc := range memberDocs {
		peerUID := strings.TrimSpace(doc.Ref.ID)
		if peerUID == "" || peerUID == uid {
			continue
		}
		peerMemberRef := s.userDoc(peerUID).Collection("familyMembers").Doc(uid)
		batch.Update(peerMemberRef, updates)
	}
	_, _ = batch.Commit(ctx)
}

var knownUserSubcollections = []string{
	"mediaItems",
	"bookQuotes",
	"collections",
	"consumptionLogs",
	"biblePlans",
	"bibleActivity",
	"bibleNotes",
	"rankings",
	"familyMembers",
	"familyInvites",
	"stats",
	"idempotencyKeys",
}

func (s *FirestoreAccountStore) DeleteAccountData(ctx context.Context, uid string) (AccountDeletionCounts, bool, error) {
	var counts AccountDeletionCounts
	userRef := s.userDoc(uid)

	seenCols := make(map[string]struct{}, len(knownUserSubcollections)+4)
	colOrder := make([]string, 0, len(knownUserSubcollections)+4)
	for _, name := range knownUserSubcollections {
		seenCols[name] = struct{}{}
		colOrder = append(colOrder, name)
	}

	colIter := userRef.Collections(ctx)
	for {
		colRef, err := colIter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return counts, false, fmt.Errorf("list user subcollections: %w", err)
		}
		if _, exists := seenCols[colRef.ID]; !exists {
			seenCols[colRef.ID] = struct{}{}
			colOrder = append(colOrder, colRef.ID)
		}
	}

	for _, colName := range colOrder {
		deleted, err := s.deleteCollectionInBatches(ctx, uid, userRef.Collection(colName), colName)
		if err != nil {
			return counts, false, fmt.Errorf("delete subcollection %s: %w", colName, err)
		}
		addDeletionCount(&counts, colName, deleted)
	}

	snap, err := userRef.Get(ctx)
	if err != nil && status.Code(err) != codes.NotFound {
		return counts, false, fmt.Errorf("read user root document: %w", err)
	}
	if snap != nil && snap.Exists() {
		if _, delErr := userRef.Delete(ctx); delErr != nil {
			return counts, false, fmt.Errorf("delete user root document: %w", delErr)
		}
		counts.Profile = 1
	}

	verifiedEmpty, err := s.verifyUserEmpty(ctx, userRef, colOrder)
	if err != nil {
		return counts, false, err
	}
	return counts, verifiedEmpty, nil
}

func (s *FirestoreAccountStore) deleteCollectionInBatches(ctx context.Context, uid string, col *firestore.CollectionRef, colName string) (int, error) {
	cleanupShared := colName == "collections"
	cleanupFamilyMembers := colName == "familyMembers"
	cleanupFamilyInvites := colName == "familyInvites"
	batchLimit := 400
	if cleanupShared || cleanupFamilyMembers || cleanupFamilyInvites {
		batchLimit = 200
	}
	total := 0
	for {
		docs, err := col.Limit(batchLimit).Documents(ctx).GetAll()
		if err != nil {
			return total, err
		}
		if len(docs) == 0 {
			return total, nil
		}
		batch := s.client.Batch()
		for _, doc := range docs {
			if cleanupShared {
				var shareRefDoc struct {
					ShareID *string `firestore:"shareId"`
				}
				if err := doc.DataTo(&shareRefDoc); err == nil && shareRefDoc.ShareID != nil {
					if shareID := strings.TrimSpace(*shareRefDoc.ShareID); shareID != "" {
						batch.Delete(s.client.Collection("sharedCollections").Doc(shareID))
					}
				}
			}
			if cleanupFamilyMembers {
				if memberUID := strings.TrimSpace(doc.Ref.ID); memberUID != "" {
					batch.Delete(s.client.Collection("users").Doc(memberUID).Collection("familyMembers").Doc(uid))
				}
			}
			if cleanupFamilyInvites {
				if code := strings.TrimSpace(doc.Ref.ID); code != "" {
					batch.Delete(s.client.Collection("familyInvites").Doc(code))
				}
			}
			batch.Delete(doc.Ref)
		}
		if _, err := batch.Commit(ctx); err != nil {
			return total, err
		}
		total += len(docs)
	}
}

func (s *FirestoreAccountStore) verifyUserEmpty(ctx context.Context, userRef *firestore.DocumentRef, colNames []string) (bool, error) {
	snap, err := userRef.Get(ctx)
	if err == nil && snap.Exists() {
		return false, fmt.Errorf("user root document still exists after deletion")
	}
	if err != nil && status.Code(err) != codes.NotFound {
		return false, fmt.Errorf("verify user root document deletion: %w", err)
	}

	for _, colName := range colNames {
		docs, err := userRef.Collection(colName).Limit(1).Documents(ctx).GetAll()
		if err != nil {
			return false, fmt.Errorf("verify subcollection %s deletion: %w", colName, err)
		}
		if len(docs) > 0 {
			return false, fmt.Errorf("subcollection %s still contains documents after deletion", colName)
		}
	}

	colIter := userRef.Collections(ctx)
	for {
		colRef, err := colIter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return false, fmt.Errorf("verify remaining subcollections: %w", err)
		}
		docs, err := colRef.Limit(1).Documents(ctx).GetAll()
		if err != nil {
			return false, fmt.Errorf("verify remaining subcollection %s: %w", colRef.ID, err)
		}
		if len(docs) > 0 {
			return false, fmt.Errorf("subcollection %s still contains documents after deletion", colRef.ID)
		}
	}

	return true, nil
}

func addDeletionCount(counts *AccountDeletionCounts, colName string, deleted int) {
	switch colName {
	case "stats":
		counts.Stats += deleted
	case "mediaItems":
		counts.MediaItems += deleted
	case "bookQuotes":
		counts.BookQuotes += deleted
	case "collections":
		counts.Collections += deleted
	case "consumptionLogs":
		counts.ConsumptionLogs += deleted
	case "biblePlans":
		counts.BiblePlans += deleted
	case "bibleActivity":
		counts.BibleActivity += deleted
	case "bibleNotes":
		counts.BibleNotes += deleted
	case "rankings":
		counts.Rankings += deleted
	case "familyMembers":
		counts.FamilyMembers += deleted
	case "familyInvites":
		counts.FamilyInvites += deleted
	case "idempotencyKeys":
		counts.IdempotencyKeys += deleted
	}
}
