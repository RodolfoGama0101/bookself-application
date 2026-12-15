package bible

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
)

const (
	DefaultNotesLimit = 20
	MaxNotesLimit     = 50
	maxVerseRunes     = 24
	maxVerseTextRunes = 600
	maxNoteRunes      = 1000
)

var (
	ErrNoteNotFound      = errors.New("bible note not found")
	ErrInvalidNote       = errors.New("invalid bible note")
	ErrInvalidNoteCursor = errors.New("invalid bible notes cursor")
)

type Note struct {
	ID        string    `json:"id"`
	BookCode  string    `json:"bookCode"`
	Chapter   int       `json:"chapter"`
	Verse     *string   `json:"verse"`
	VerseText *string   `json:"verseText"`
	Note      string    `json:"note"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type CreateNoteInput struct {
	BookCode  string  `json:"bookCode"`
	Chapter   int     `json:"chapter"`
	Verse     *string `json:"verse"`
	VerseText *string `json:"verseText"`
	Note      string  `json:"note"`
}

type ListNotesParams struct {
	BookCode string
	Chapter  int
	Limit    int
	Cursor   string
}

type ListNotesResult struct {
	Items      []Note  `json:"items"`
	NextCursor *string `json:"nextCursor"`
}

func normalizeOptionalNoteField(raw *string, field string, maxLen int) (*string, error) {
	if raw == nil {
		return nil, nil
	}
	trimmed := strings.TrimSpace(*raw)
	if trimmed == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(trimmed) > maxLen {
		return nil, fmt.Errorf("%w: %s must be at most %d characters", ErrInvalidNote, field, maxLen)
	}
	return &trimmed, nil
}

func ValidateCreateNoteInput(input CreateNoteInput) (CreateNoteInput, error) {
	bookCode := strings.ToUpper(strings.TrimSpace(input.BookCode))
	if !IsValidChapter(bookCode, input.Chapter) {
		return CreateNoteInput{}, fmt.Errorf("%w: %s %d", ErrInvalidChapter, bookCode, input.Chapter)
	}

	noteText := strings.TrimSpace(input.Note)
	noteLen := utf8.RuneCountInString(noteText)
	if noteLen == 0 || noteLen > maxNoteRunes {
		return CreateNoteInput{}, fmt.Errorf("%w: note must be between 1 and %d characters", ErrInvalidNote, maxNoteRunes)
	}

	verse, err := normalizeOptionalNoteField(input.Verse, "verse", maxVerseRunes)
	if err != nil {
		return CreateNoteInput{}, err
	}

	verseText, err := normalizeOptionalNoteField(input.VerseText, "verseText", maxVerseTextRunes)
	if err != nil {
		return CreateNoteInput{}, err
	}

	return CreateNoteInput{
		BookCode:  bookCode,
		Chapter:   input.Chapter,
		Verse:     verse,
		VerseText: verseText,
		Note:      noteText,
	}, nil
}

func notesFilterHash(bookCode string, chapter int) string {
	return pagination.FilterHash("bibleNotes", bookCode, strconv.Itoa(chapter))
}

func normalizeNoteLimit(limit int) int {
	if limit <= 0 {
		return DefaultNotesLimit
	}
	if limit > MaxNotesLimit {
		return MaxNotesLimit
	}
	return limit
}

func cloneNote(n Note) Note {
	if n.Verse != nil {
		v := *n.Verse
		n.Verse = &v
	}
	if n.VerseText != nil {
		v := *n.VerseText
		n.VerseText = &v
	}
	return n
}

func (r *MemoryRepository) ListNotes(_ context.Context, uid string, params ListNotesParams) (ListNotesResult, error) {
	bookCode := strings.ToUpper(strings.TrimSpace(params.BookCode))
	chapter := params.Chapter
	if bookCode != "" {
		if _, ok := BookChapters[bookCode]; !ok {
			return ListNotesResult{}, fmt.Errorf("%w: unknown bookCode %s", ErrInvalidChapter, bookCode)
		}
		if chapter > 0 && !IsValidChapter(bookCode, chapter) {
			return ListNotesResult{}, fmt.Errorf("%w: %s %d", ErrInvalidChapter, bookCode, chapter)
		}
	} else if chapter > 0 {
		return ListNotesResult{}, fmt.Errorf("%w: chapter filter requires bookCode", ErrInvalidChapter)
	}

	limit := normalizeNoteLimit(params.Limit)
	filterHash := notesFilterHash(bookCode, chapter)
	var cur pagination.Cursor
	hasCursor := false
	if strings.TrimSpace(params.Cursor) != "" {
		var err error
		cur, err = pagination.DecodeCursor(params.Cursor, filterHash)
		if err != nil {
			return ListNotesResult{}, ErrInvalidNoteCursor
		}
		hasCursor = true
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	userNotes := r.notes[uid]
	all := make([]Note, 0, len(userNotes))
	for _, n := range userNotes {
		if bookCode != "" && n.BookCode != bookCode {
			continue
		}
		if chapter > 0 && n.Chapter != chapter {
			continue
		}
		all = append(all, cloneNote(n))
	}

	sort.Slice(all, func(i, j int) bool {
		ti := all[i].CreatedAt.UTC().Truncate(time.Microsecond)
		tj := all[j].CreatedAt.UTC().Truncate(time.Microsecond)
		if !ti.Equal(tj) {
			return ti.After(tj)
		}
		return all[i].ID > all[j].ID
	})

	items := make([]Note, 0, limit)
	var nextCursor *string
	for _, n := range all {
		if hasCursor && !pagination.IsAfterCursor(n.CreatedAt, n.ID, cur) {
			continue
		}
		if len(items) < limit {
			items = append(items, n)
		} else {
			last := items[len(items)-1]
			encoded := pagination.EncodeCursor(last.CreatedAt, last.ID, filterHash)
			nextCursor = &encoded
			break
		}
	}

	return ListNotesResult{
		Items:      items,
		NextCursor: nextCursor,
	}, nil
}

func (r *MemoryRepository) CreateNote(ctx context.Context, uid string, input CreateNoteInput) (Note, error) {
	normalized, err := ValidateCreateNoteInput(input)
	if err != nil {
		return Note{}, err
	}

	op := "bible.createNote"
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		reqHash, err = idempotency.HashPayload(normalized)
		if err != nil {
			return Note{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return Note{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Note](rec)
		}
	}

	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Note{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Note](rec)
		}
	}
	if r.notes[uid] == nil {
		r.notes[uid] = make(map[string]Note)
	}

	now := time.Now().UTC()
	id := fmt.Sprintf("bnote-%d", r.seq.Add(1))
	note := Note{
		ID:        id,
		BookCode:  normalized.BookCode,
		Chapter:   normalized.Chapter,
		Verse:     normalized.Verse,
		VerseText: normalized.VerseText,
		Note:      normalized.Note,
		CreatedAt: now,
		UpdatedAt: now,
	}
	r.notes[uid][id] = note
	cloned := cloneNote(note)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, id, cloned, now); err != nil {
			r.mu.Unlock()
			return Note{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return cloned, nil
}

func (r *MemoryRepository) DeleteNote(ctx context.Context, uid, noteID string) error {
	op := "bible.deleteNote:" + noteID
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(noteID)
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
	userNotes := r.notes[uid]
	if _, ok := userNotes[noteID]; !ok {
		r.mu.Unlock()
		return ErrNoteNotFound
	}
	delete(userNotes, noteID)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, noteID, nil, time.Now().UTC()); err != nil {
			r.mu.Unlock()
			return err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return nil
}

func (h *Handler) ListNotes(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	q := r.URL.Query()
	bookCode := strings.ToUpper(strings.TrimSpace(q.Get("bookCode")))
	chapter := 0
	if rawChapter := strings.TrimSpace(q.Get("chapter")); rawChapter != "" {
		parsed, err := strconv.Atoi(rawChapter)
		if err != nil || parsed <= 0 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "chapter must be a positive integer")
			return
		}
		chapter = parsed
	}
	if bookCode != "" {
		if _, ok := BookChapters[bookCode]; !ok {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid bookCode")
			return
		}
		if chapter > 0 && !IsValidChapter(bookCode, chapter) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "chapter out of range for bookCode")
			return
		}
	} else if chapter > 0 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "chapter filter requires bookCode")
		return
	}

	limit := DefaultNotesLimit
	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		parsed, err := strconv.Atoi(rawLimit)
		if err != nil || parsed < 1 || parsed > MaxNotesLimit {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "limit must be between 1 and 50")
			return
		}
		limit = parsed
	}

	res, err := h.repo.ListNotes(r.Context(), uid, ListNotesParams{
		BookCode: bookCode,
		Chapter:  chapter,
		Limit:    limit,
		Cursor:   strings.TrimSpace(q.Get("cursor")),
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidNoteCursor):
			httpapi.WriteError(w, http.StatusBadRequest, "invalid_cursor", err.Error())
		case errors.Is(err, ErrInvalidChapter):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list bible notes")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) CreateNote(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req CreateNoteInput
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	note, err := h.repo.CreateNote(r.Context(), uid, req)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidChapter), errors.Is(err, ErrInvalidNote):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create bible note")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusCreated, note)
}

func (h *Handler) DeleteNote(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	noteID := strings.TrimSpace(r.PathValue("noteId"))
	if !httpapi.ValidateResourceID(noteID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid noteId")
		return
	}

	err := h.repo.DeleteNote(r.Context(), uid, noteID)
	if err != nil {
		switch {
		case errors.Is(err, ErrNoteNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible note not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete bible note")
		}
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
