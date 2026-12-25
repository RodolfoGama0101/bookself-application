package reading

import (
	"context"
	"fmt"
	"maps"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

type Repository interface {
	ListSessions(ctx context.Context, uid string, params ListSessionsParams) (ListSessionsResult, error)
	CreateSession(ctx context.Context, uid string, input CreateSessionInput) (CreateSessionResult, error)
	DeleteSession(ctx context.Context, uid, sessionID string, revertProgress bool) error
	GetSummary(ctx context.Context, uid string, params SummaryParams) (SummaryResponse, error)
	GetGoal(ctx context.Context, uid string) (*Goal, error)
	UpsertGoal(ctx context.Context, uid string, input UpsertGoalInput) (Goal, error)
}

type MemoryBookStore interface {
	GetByID(ctx context.Context, uid, bookID string) (catalog.BookItem, error)
	ApplyProgressUpdate(uid, bookID string, mutate func(catalog.BookItem) (catalog.BookItem, error)) (catalog.BookItem, error)
}

type TimezoneReader interface {
	UserTimezone(ctx context.Context, uid string) (string, error)
}

type MemoryRepository struct {
	mu       sync.RWMutex
	seq      atomic.Uint64
	sessions map[string]map[string]Session
	goals    map[string]Goal
	idemp    *idempotency.MemoryStore
	books    MemoryBookStore
	tz       TimezoneReader
	onChange func()
	nowFn    func() time.Time
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		sessions: make(map[string]map[string]Session),
		goals:    make(map[string]Goal),
		idemp:    idempotency.NewMemoryStore(),
		nowFn:    func() time.Time { return time.Now().UTC().Truncate(time.Microsecond) },
	}
}

func (r *MemoryRepository) SetBookStore(store MemoryBookStore) {
	r.mu.Lock()
	r.books = store
	r.mu.Unlock()
}

func (r *MemoryRepository) SetTimezoneReader(tz TimezoneReader) {
	r.mu.Lock()
	r.tz = tz
	r.mu.Unlock()
}

func (r *MemoryRepository) SetOnChange(fn func()) {
	r.mu.Lock()
	r.onChange = fn
	r.mu.Unlock()
}

func (r *MemoryRepository) SetNowFunc(fn func() time.Time) {
	r.mu.Lock()
	if fn != nil {
		r.nowFn = fn
	}
	r.mu.Unlock()
}

func (r *MemoryRepository) notifyChange() {
	r.mu.RLock()
	fn := r.onChange
	r.mu.RUnlock()
	if fn != nil {
		fn()
	}
}

func (r *MemoryRepository) currentTime() time.Time {
	r.mu.RLock()
	fn := r.nowFn
	r.mu.RUnlock()
	if fn == nil {
		return time.Now().UTC().Truncate(time.Microsecond)
	}
	return fn().UTC().Truncate(time.Microsecond)
}

func (r *MemoryRepository) currentTimeLocked() time.Time {
	if r.nowFn == nil {
		return time.Now().UTC().Truncate(time.Microsecond)
	}
	return r.nowFn().UTC().Truncate(time.Microsecond)
}

func (r *MemoryRepository) Export() Snapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	copiedSessions := make(map[string]map[string]Session, len(r.sessions))
	for uid, items := range r.sessions {
		copiedSessions[uid] = make(map[string]Session, len(items))
		for id, s := range items {
			copiedSessions[uid][id] = cloneSession(s)
		}
	}
	copiedGoals := maps.Clone(r.goals)
	if copiedGoals == nil {
		copiedGoals = make(map[string]Goal)
	}

	return Snapshot{
		Seq:      r.seq.Load(),
		Sessions: copiedSessions,
		Goals:    copiedGoals,
	}
}

func (r *MemoryRepository) Import(s Snapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.seq.Store(s.Seq)
	r.sessions = make(map[string]map[string]Session, len(s.Sessions))
	for uid, items := range s.Sessions {
		r.sessions[uid] = make(map[string]Session, len(items))
		for id, item := range items {
			r.sessions[uid][id] = cloneSession(item)
		}
	}
	r.goals = maps.Clone(s.Goals)
	if r.goals == nil {
		r.goals = make(map[string]Goal)
	}
}

func (r *MemoryRepository) PurgeUser(uid string) int {
	r.mu.Lock()
	deleted := len(r.sessions[uid])
	delete(r.sessions, uid)
	if _, hasGoal := r.goals[uid]; hasGoal {
		delete(r.goals, uid)
	}
	if r.idemp != nil {
		r.idemp.PurgeUser(uid)
	}
	r.mu.Unlock()
	r.notifyChange()
	return deleted
}

func (r *MemoryRepository) userTimezone(ctx context.Context, uid string) (string, error) {
	r.mu.RLock()
	tz := r.tz
	r.mu.RUnlock()
	if tz == nil {
		return DefaultTimezone, nil
	}
	name, err := tz.UserTimezone(ctx, uid)
	if err != nil {
		return "", err
	}
	return accountLocation(name).String(), nil
}

func (r *MemoryRepository) ListSessions(_ context.Context, uid string, params ListSessionsParams) (ListSessionsResult, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	limit := params.Limit
	if limit <= 0 {
		limit = 20
	}
	if limit > 50 {
		limit = 50
	}

	filterHash := SessionsFilterHash(params)
	var cur Cursor
	hasCursor := false
	if params.Cursor != "" {
		var err error
		cur, err = DecodeCursor(params.Cursor, filterHash)
		if err != nil {
			return ListSessionsResult{}, ErrInvalidCursor
		}
		hasCursor = true
	}

	bookID := strings.TrimSpace(params.BookID)
	from := strings.TrimSpace(params.From)
	to := strings.TrimSpace(params.To)

	userSessions := r.sessions[uid]
	filtered := make([]Session, 0, len(userSessions))
	for _, s := range userSessions {
		if bookID != "" && s.BookID != bookID {
			continue
		}
		if params.Kind != nil && s.Kind != *params.Kind {
			continue
		}
		if from != "" && s.LoggedDate < from {
			continue
		}
		if to != "" && s.LoggedDate > to {
			continue
		}
		filtered = append(filtered, cloneSession(s))
	}

	sort.Slice(filtered, func(i, j int) bool {
		if filtered[i].LoggedDate != filtered[j].LoggedDate {
			return filtered[i].LoggedDate > filtered[j].LoggedDate
		}
		ci := filtered[i].CreatedAt.UTC().Truncate(time.Microsecond)
		cj := filtered[j].CreatedAt.UTC().Truncate(time.Microsecond)
		if ci.Equal(cj) {
			return filtered[i].ID > filtered[j].ID
		}
		return ci.After(cj)
	})

	startIndex := len(filtered)
	if !hasCursor {
		startIndex = 0
	} else {
		for idx, item := range filtered {
			if IsAfterCursor(item.LoggedDate, item.CreatedAt, item.ID, cur) {
				startIndex = idx
				break
			}
		}
	}

	if startIndex >= len(filtered) {
		return ListSessionsResult{Items: []Session{}, NextCursor: nil}, nil
	}

	endIndex := startIndex + limit
	var nextCursor *string
	if endIndex < len(filtered) {
		last := filtered[endIndex-1]
		encoded := EncodeCursor(last.LoggedDate, last.CreatedAt, last.ID, filterHash)
		nextCursor = &encoded
	} else {
		endIndex = len(filtered)
	}

	return ListSessionsResult{
		Items:      filtered[startIndex:endIndex],
		NextCursor: nextCursor,
	}, nil
}

func (r *MemoryRepository) CreateSession(ctx context.Context, uid string, input CreateSessionInput) (CreateSessionResult, error) {
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return CreateSessionResult{}, err
		}
		rec, hit, err := r.idemp.Get(uid, "reading.session.create", key, reqHash)
		if err != nil {
			return CreateSessionResult{}, err
		}
		if hit {
			return idempotency.DecodeResponse[CreateSessionResult](rec)
		}
	}

	r.mu.RLock()
	bookStore := r.books
	r.mu.RUnlock()
	if bookStore == nil {
		return CreateSessionResult{}, ErrBookNotFound
	}

	tzName, err := r.userTimezone(ctx, uid)
	if err != nil {
		return CreateSessionResult{}, err
	}

	now := r.currentTime()
	syncBookProgress := true
	if input.SyncBookProgress != nil {
		syncBookProgress = *input.SyncBookProgress
	}

	var session Session
	var resultBook catalog.BookItem

	if syncBookProgress {
		updatedBook, applyErr := bookStore.ApplyProgressUpdate(uid, input.BookID, func(book catalog.BookItem) (catalog.BookItem, error) {
			resolved, nextBook, _, transErr := resolveSessionTransition(book, input, tzName, now)
			if transErr != nil {
				return book, transErr
			}
			session = resolved
			return nextBook, nil
		})
		if applyErr != nil {
			if strings.Contains(applyErr.Error(), "book not found") {
				return CreateSessionResult{}, ErrBookNotFound
			}
			return CreateSessionResult{}, applyErr
		}
		resultBook = updatedBook
	} else {
		book, getErr := bookStore.GetByID(ctx, uid, input.BookID)
		if getErr != nil {
			if strings.Contains(getErr.Error(), "book not found") {
				return CreateSessionResult{}, ErrBookNotFound
			}
			return CreateSessionResult{}, getErr
		}
		resolved, _, _, transErr := resolveSessionTransition(book, input, tzName, now)
		if transErr != nil {
			return CreateSessionResult{}, transErr
		}
		session = resolved
		resultBook = book
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, checkErr := r.idemp.Get(uid, "reading.session.create", key, reqHash)
		if checkErr != nil {
			r.mu.Unlock()
			return CreateSessionResult{}, checkErr
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[CreateSessionResult](rec)
		}
	}
	if r.sessions[uid] == nil {
		r.sessions[uid] = make(map[string]Session)
	}
	session.ID = fmt.Sprintf("rsess-%d", r.seq.Add(1))
	r.sessions[uid][session.ID] = cloneSession(session)

	res := CreateSessionResult{
		Session: cloneSession(session),
		Book:    resultBook,
	}
	if hasKey && r.idemp != nil {
		if saveErr := r.idemp.Save(uid, "reading.session.create", key, reqHash, session.ID, res, time.Now().UTC()); saveErr != nil {
			r.mu.Unlock()
			return CreateSessionResult{}, saveErr
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return res, nil
}

func (r *MemoryRepository) DeleteSession(ctx context.Context, uid, sessionID string, revertProgress bool) error {
	op := fmt.Sprintf("reading.session.delete:%s:%t", sessionID, revertProgress)
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(struct {
			ID     string `json:"id"`
			Revert bool   `json:"revert"`
		}{ID: sessionID, Revert: revertProgress})
		if err != nil {
			return err
		}
		_, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return err
		}
		if hit {
			return nil
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		_, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return err
		}
		if hit {
			r.mu.Unlock()
			return nil
		}
	}
	userSessions := r.sessions[uid]
	session, ok := userSessions[sessionID]
	if !ok {
		r.mu.Unlock()
		return ErrSessionNotFound
	}
	bookStore := r.books
	delete(userSessions, sessionID)
	now := r.currentTimeLocked()
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, sessionID, nil, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return err
		}
	}
	r.mu.Unlock()

	if revertProgress && bookStore != nil {
		_, _ = bookStore.ApplyProgressUpdate(uid, session.BookID, func(book catalog.BookItem) (catalog.BookItem, error) {
			reverted, changed := revertBookForSession(book, session, now)
			if !changed {
				return book, nil
			}
			return reverted, nil
		})
	}

	r.notifyChange()
	return nil
}

func (r *MemoryRepository) GetSummary(ctx context.Context, uid string, params SummaryParams) (SummaryResponse, error) {
	tzName, err := r.userTimezone(ctx, uid)
	if err != nil {
		return SummaryResponse{}, err
	}

	r.mu.RLock()
	userSessions := r.sessions[uid]
	items := make([]Session, 0, len(userSessions))
	for _, s := range userSessions {
		items = append(items, cloneSession(s))
	}
	var goalPtr *Goal
	if g, ok := r.goals[uid]; ok {
		copied := g
		goalPtr = &copied
	}
	now := r.nowFn()
	r.mu.RUnlock()

	return ComputeSummary(items, goalPtr, tzName, now, params.From, params.To, params.BookID, params.Compare)
}

func (r *MemoryRepository) DashboardSummary(ctx context.Context, uid string) (DashboardSummary, error) {
	tzName, err := r.userTimezone(ctx, uid)
	if err != nil {
		return DashboardSummary{}, err
	}

	r.mu.RLock()
	userSessions := r.sessions[uid]
	items := make([]Session, 0, len(userSessions))
	for _, s := range userSessions {
		items = append(items, cloneSession(s))
	}
	now := r.currentTimeLocked()
	r.mu.RUnlock()

	sort.Slice(items, func(i, j int) bool {
		if items[i].LoggedDate != items[j].LoggedDate {
			return items[i].LoggedDate < items[j].LoggedDate
		}
		ci := items[i].CreatedAt.UTC().Truncate(time.Microsecond)
		cj := items[j].CreatedAt.UTC().Truncate(time.Microsecond)
		if ci.Equal(cj) {
			return items[i].ID < items[j].ID
		}
		return ci.Before(cj)
	})

	today, _ := accountToday(now, tzName)
	var fs fsReadingSummary
	for _, item := range items {
		fs = ApplySessionToSummary(fs, item, item.BookTitle, item.BookAuthor, today)
	}
	return fs.toDashboardSummary(today), nil
}

func (r *MemoryRepository) GetGoal(_ context.Context, uid string) (*Goal, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	g, ok := r.goals[uid]
	if !ok {
		return nil, nil
	}
	copied := g
	return &copied, nil
}

func (r *MemoryRepository) UpsertGoal(ctx context.Context, uid string, input UpsertGoalInput) (Goal, error) {
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return Goal{}, err
		}
		rec, hit, err := r.idemp.Get(uid, "reading.goal.upsert", key, reqHash)
		if err != nil {
			return Goal{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Goal](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, "reading.goal.upsert", key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Goal{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Goal](rec)
		}
	}

	now := r.currentTimeLocked()
	goal := Goal{
		Metric:    input.Metric,
		Period:    input.Period,
		Target:    input.Target,
		Active:    input.Active,
		UpdatedAt: now,
	}
	r.goals[uid] = goal
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, "reading.goal.upsert", key, reqHash, "readingGoal", goal, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return Goal{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return goal, nil
}

func cloneIntPtr(v *int) *int {
	if v == nil {
		return nil
	}
	copied := *v
	return &copied
}

func cloneSession(s Session) Session {
	s.FromTotalPages = cloneIntPtr(s.FromTotalPages)
	s.ToTotalPages = cloneIntPtr(s.ToTotalPages)
	s.DurationMinutes = cloneIntPtr(s.DurationMinutes)
	return s
}
