package reading

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

type Handler struct {
	repo Repository
}

func NewHandler(repo Repository) *Handler {
	return &Handler{repo: repo}
}

type createSessionRequest struct {
	BookID           string         `json:"bookId"`
	Kind             *SessionKind   `json:"kind"`
	Source           *SessionSource `json:"source"`
	PagesDelta       *int           `json:"pagesDelta"`
	FromPage         *int           `json:"fromPage"`
	ToPage           *int           `json:"toPage"`
	ToTotalPages     *int           `json:"toTotalPages"`
	DurationMinutes  *int           `json:"durationMinutes"`
	LoggedDate       *string        `json:"loggedDate"`
	Note             string         `json:"note"`
	SyncBookProgress *bool          `json:"syncBookProgress"`
	CompletedBook    *bool          `json:"completedBook"`
}

type upsertGoalRequest struct {
	Metric GoalMetric `json:"metric"`
	Period GoalPeriod `json:"period"`
	Target int        `json:"target"`
	Active *bool      `json:"active"`
}

type goalResponse struct {
	Goal *Goal `json:"goal"`
}

func (h *Handler) ListSessions(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	query := r.URL.Query()
	var params ListSessionsParams

	if bookID := strings.TrimSpace(query.Get("bookId")); bookID != "" {
		if !httpapi.ValidateResourceID(bookID, 128) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid bookId")
			return
		}
		params.BookID = bookID
	}

	if fromParam := strings.TrimSpace(query.Get("from")); fromParam != "" {
		if _, err := ParseCivilDate(fromParam); err != nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "from must be YYYY-MM-DD")
			return
		}
		params.From = fromParam
	}

	if toParam := strings.TrimSpace(query.Get("to")); toParam != "" {
		if _, err := ParseCivilDate(toParam); err != nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "to must be YYYY-MM-DD")
			return
		}
		params.To = toParam
	}

	if params.From != "" && params.To != "" && params.From > params.To {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "from cannot be after to")
		return
	}

	if kindParam := strings.TrimSpace(query.Get("kind")); kindParam != "" {
		kind := SessionKind(kindParam)
		if !IsValidSessionKind(kind) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid kind filter")
			return
		}
		params.Kind = &kind
	}

	if limitParam := strings.TrimSpace(query.Get("limit")); limitParam != "" {
		limit, err := strconv.Atoi(limitParam)
		if err != nil || limit < 1 || limit > 50 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "limit must be between 1 and 50")
			return
		}
		params.Limit = limit
	}

	params.Cursor = strings.TrimSpace(query.Get("cursor"))
	if utf8.RuneCountInString(params.Cursor) > 256 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "cursor cannot exceed 256 characters")
		return
	}

	result, err := h.repo.ListSessions(r.Context(), uid, params)
	if err != nil {
		if errors.Is(err, ErrInvalidCursor) {
			httpapi.WriteError(w, http.StatusBadRequest, "invalid_cursor", "invalid or mismatched cursor")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list reading sessions")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) CreateSession(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req createSessionRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	bookID := strings.TrimSpace(req.BookID)
	if !httpapi.ValidateResourceID(bookID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid bookId")
		return
	}

	kind := KindReading
	if req.Kind != nil {
		kind = SessionKind(strings.TrimSpace(string(*req.Kind)))
		if !IsValidSessionKind(kind) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid session kind")
			return
		}
	}

	source := SourceManual
	if req.Source != nil {
		source = SessionSource(strings.TrimSpace(string(*req.Source)))
		if !IsValidSessionSource(source) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid session source")
			return
		}
	}

	if req.PagesDelta != nil && (*req.PagesDelta < -maxReadingPages || *req.PagesDelta > maxReadingPages) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "pagesDelta out of range")
		return
	}
	if req.FromPage != nil && (*req.FromPage < 0 || *req.FromPage > maxReadingPages) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "fromPage out of range")
		return
	}
	if req.ToPage != nil && (*req.ToPage < 0 || *req.ToPage > maxReadingPages) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "toPage out of range")
		return
	}
	if req.ToTotalPages != nil && (*req.ToTotalPages < 1 || *req.ToTotalPages > maxReadingPages) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "toTotalPages must be between 1 and 50000")
		return
	}
	if req.DurationMinutes != nil && (*req.DurationMinutes < 1 || *req.DurationMinutes > maxDurationMins) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "durationMinutes must be between 1 and 1440")
		return
	}
	if utf8.RuneCountInString(req.Note) > maxSessionNote {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "note cannot exceed 500 characters")
		return
	}

	result, err := h.repo.CreateSession(r.Context(), uid, CreateSessionInput{
		BookID:           bookID,
		Kind:             kind,
		Source:           source,
		PagesDelta:       req.PagesDelta,
		FromPage:         req.FromPage,
		ToPage:           req.ToPage,
		ToTotalPages:     req.ToTotalPages,
		DurationMinutes:  req.DurationMinutes,
		LoggedDate:       req.LoggedDate,
		Note:             req.Note,
		SyncBookProgress: req.SyncBookProgress,
		CompletedBook:    req.CompletedBook,
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrBookNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "book not found")
		case errors.Is(err, ErrInvalidSession):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create reading session")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusCreated, result)
}

func (h *Handler) DeleteSession(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	sessionID := strings.TrimSpace(r.PathValue("sessionId"))
	if !httpapi.ValidateResourceID(sessionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid sessionId")
		return
	}

	revertProgress := false
	if raw := strings.TrimSpace(r.URL.Query().Get("revertProgress")); raw != "" {
		parsed, err := strconv.ParseBool(raw)
		if err != nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "revertProgress must be a boolean")
			return
		}
		revertProgress = parsed
	}

	if err := h.repo.DeleteSession(r.Context(), uid, sessionID, revertProgress); err != nil {
		switch {
		case errors.Is(err, ErrSessionNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "reading session not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete reading session")
		}
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) GetSummary(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	query := r.URL.Query()
	params := SummaryParams{
		From:    strings.TrimSpace(query.Get("from")),
		To:      strings.TrimSpace(query.Get("to")),
		BookID:  strings.TrimSpace(query.Get("bookId")),
		Compare: true,
	}

	if params.BookID != "" && !httpapi.ValidateResourceID(params.BookID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid bookId")
		return
	}

	if compareParam := strings.TrimSpace(query.Get("compare")); compareParam != "" {
		parsed, err := strconv.ParseBool(compareParam)
		if err != nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "compare must be a boolean")
			return
		}
		params.Compare = parsed
	}

	summary, err := h.repo.GetSummary(r.Context(), uid, params)
	if err != nil {
		if errors.Is(err, ErrInvalidDateRange) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load reading summary")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, summary)
}

func (h *Handler) GetGoal(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	goal, err := h.repo.GetGoal(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load reading goal")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, goalResponse{Goal: goal})
}

func (h *Handler) UpsertGoal(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req upsertGoalRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	if !IsValidGoalMetric(req.Metric) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "metric must be pages, sessions or books_completed")
		return
	}
	if !IsValidGoalPeriod(req.Period) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "period must be daily, weekly or monthly")
		return
	}
	if req.Target < 1 || req.Target > maxReadingPages {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "target must be between 1 and 50000")
		return
	}

	active := true
	if req.Active != nil {
		active = *req.Active
	}

	goal, err := h.repo.UpsertGoal(r.Context(), uid, UpsertGoalInput{
		Metric: req.Metric,
		Period: req.Period,
		Target: req.Target,
		Active: active,
	})
	if err != nil {
		if errors.Is(err, idempotency.ErrConflict) {
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to save reading goal")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, goalResponse{Goal: &goal})
}
