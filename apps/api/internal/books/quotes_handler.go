package books

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

const (
	maxQuoteTextRunes    = 2000
	maxQuoteChapterRunes = 120
	maxQuoteNoteRunes    = 1000
)

type listBookQuotesResponse struct {
	Items      []BookQuote `json:"items"`
	NextCursor *string     `json:"nextCursor"`
}

type createBookQuoteRequest struct {
	Text    string  `json:"text"`
	Page    *int    `json:"page"`
	Chapter *string `json:"chapter"`
	Note    *string `json:"note"`
}

func (h *Handler) ListQuotes(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	bookID := strings.TrimSpace(r.PathValue("bookId"))
	if !httpapi.ValidateResourceID(bookID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid bookId")
		return
	}

	var params ListQuotesParams
	query := r.URL.Query()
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

	res, err := h.repo.ListQuotes(r.Context(), uid, bookID, params)
	if err != nil {
		switch {
		case errors.Is(err, ErrBookNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "book not found")
		case errors.Is(err, ErrInvalidCursor):
			httpapi.WriteError(w, http.StatusBadRequest, "invalid_cursor", "invalid or mismatched cursor")
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list book quotes")
		}
		return
	}

	items := res.Items
	if items == nil {
		items = []BookQuote{}
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, listBookQuotesResponse{
		Items:      items,
		NextCursor: res.NextCursor,
	})
}

func (h *Handler) CreateQuote(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	bookID := strings.TrimSpace(r.PathValue("bookId"))
	if !httpapi.ValidateResourceID(bookID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid bookId")
		return
	}

	var req createBookQuoteRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	text := strings.TrimSpace(req.Text)
	if text == "" || utf8.RuneCountInString(text) > maxQuoteTextRunes {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "text must be between 1 and 2000 characters")
		return
	}

	if req.Page != nil && (*req.Page < 1 || *req.Page > maxBookPages) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "page must be between 1 and 50000")
		return
	}

	var chapter *string
	if req.Chapter != nil {
		trimmed := strings.TrimSpace(*req.Chapter)
		if trimmed != "" {
			if utf8.RuneCountInString(trimmed) > maxQuoteChapterRunes {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "chapter cannot exceed 120 characters")
				return
			}
			chapter = &trimmed
		}
	}

	var note *string
	if req.Note != nil {
		trimmed := strings.TrimSpace(*req.Note)
		if trimmed != "" {
			if utf8.RuneCountInString(trimmed) > maxQuoteNoteRunes {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "note cannot exceed 1000 characters")
				return
			}
			note = &trimmed
		}
	}

	quote, err := h.repo.CreateQuote(r.Context(), uid, bookID, CreateQuoteInput{
		Text:    text,
		Page:    req.Page,
		Chapter: chapter,
		Note:    note,
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrBookNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "book not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create book quote")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusCreated, quote)
}

func (h *Handler) DeleteQuote(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	bookID := strings.TrimSpace(r.PathValue("bookId"))
	if !httpapi.ValidateResourceID(bookID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid bookId")
		return
	}

	quoteID := strings.TrimSpace(r.PathValue("quoteId"))
	if !httpapi.ValidateResourceID(quoteID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid quoteId")
		return
	}

	if err := h.repo.DeleteQuote(r.Context(), uid, bookID, quoteID); err != nil {
		switch {
		case errors.Is(err, ErrBookNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "book not found")
		case errors.Is(err, ErrQuoteNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "quote not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete book quote")
		}
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
