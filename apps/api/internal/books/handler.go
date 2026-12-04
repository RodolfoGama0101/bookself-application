package books

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

type Handler struct {
	repo     Repository
	searcher BookSearcher
}

func NewHandler(repo Repository) *Handler {
	return NewHandlerWithSearcher(repo, NewGoogleBooksClient(""))
}

func NewHandlerWithSearcher(repo Repository, searcher BookSearcher) *Handler {
	if searcher == nil {
		searcher = NewGoogleBooksClient("")
	}
	return &Handler{repo: repo, searcher: searcher}
}

type listBooksResponse struct {
	Items      []catalog.BookItem `json:"items"`
	NextCursor *string            `json:"nextCursor"`
}

type searchBooksResponse struct {
	Items []GoogleBookSuggestion `json:"items"`
}

type createBookRequest struct {
	Title       string              `json:"title"`
	Author      string              `json:"author"`
	CoverURL    *string             `json:"coverUrl"`
	Status      catalog.MediaStatus `json:"status"`
	TotalPages  int                 `json:"totalPages"`
	CurrentPage int                 `json:"currentPage"`
	Format      catalog.BookFormat  `json:"format"`
	ISBN        *string             `json:"isbn"`
	Publisher   *string             `json:"publisher"`
	Tags        []string            `json:"tags"`
	Notes       string              `json:"notes"`
}

type updateBookRequest struct {
	Title       *string              `json:"title"`
	Author      *string              `json:"author"`
	CoverURL    *string              `json:"coverUrl"`
	Status      *catalog.MediaStatus `json:"status"`
	Rating      *int                 `json:"rating"`
	TotalPages  *int                 `json:"totalPages"`
	CurrentPage *int                 `json:"currentPage"`
	Format      *catalog.BookFormat  `json:"format"`
	ISBN        *string              `json:"isbn"`
	Publisher   *string              `json:"publisher"`
	Tags        *[]string            `json:"tags"`
	Notes       *string              `json:"notes"`
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var params ListParams
	query := r.URL.Query()

	if statusParam := strings.TrimSpace(query.Get("status")); statusParam != "" {
		status := catalog.MediaStatus(statusParam)
		if !catalog.IsValidStatus(status) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid status filter")
			return
		}
		params.Status = &status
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
	params.Query = strings.TrimSpace(query.Get("q"))
	params.Tag = strings.TrimSpace(query.Get("tag"))

	result, err := h.repo.List(r.Context(), uid, params)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list books")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, listBooksResponse{
		Items:      result.Items,
		NextCursor: result.NextCursor,
	})
}

func (h *Handler) GetByID(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	bookID := strings.TrimSpace(r.PathValue("bookId"))
	if bookID == "" {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "missing bookId")
		return
	}

	item, err := h.repo.GetByID(r.Context(), uid, bookID)
	if err != nil {
		if errors.Is(err, ErrBookNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "book not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to fetch book")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, item)
}

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req createBookRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return
	}

	req.Title = strings.TrimSpace(req.Title)
	req.Author = strings.TrimSpace(req.Author)
	if req.Title == "" || len(req.Title) > 200 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "title must be between 1 and 200 characters")
		return
	}
	if req.Author == "" || len(req.Author) > 200 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "author must be between 1 and 200 characters")
		return
	}
	if req.TotalPages < 1 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalPages must be at least 1")
		return
	}
	if req.CurrentPage < 0 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentPage cannot be negative")
		return
	}

	status := req.Status
	if status == "" {
		status = catalog.StatusPlanned
	}
	if !catalog.IsValidStatus(status) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid status")
		return
	}

	format := req.Format
	if format == "" {
		format = catalog.FormatPhysical
	}
	if !catalog.IsValidBookFormat(format) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid book format")
		return
	}

	item, err := h.repo.Create(r.Context(), uid, CreateInput{
		Title:       req.Title,
		Author:      req.Author,
		CoverURL:    req.CoverURL,
		Status:      status,
		TotalPages:  req.TotalPages,
		CurrentPage: req.CurrentPage,
		Format:      format,
		ISBN:        req.ISBN,
		Publisher:   req.Publisher,
		Tags:        req.Tags,
		Notes:       req.Notes,
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidProgress):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create book")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusCreated, item)
}

func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	bookID := strings.TrimSpace(r.PathValue("bookId"))
	if bookID == "" {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "missing bookId")
		return
	}

	var req updateBookRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return
	}

	var input UpdateInput
	if req.Title != nil {
		trimmed := strings.TrimSpace(*req.Title)
		if trimmed == "" || len(trimmed) > 200 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "title must be between 1 and 200 characters")
			return
		}
		input.Title = &trimmed
	}
	if req.Author != nil {
		trimmed := strings.TrimSpace(*req.Author)
		if trimmed == "" || len(trimmed) > 200 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "author must be between 1 and 200 characters")
			return
		}
		input.Author = &trimmed
	}
	if req.Status != nil {
		if !catalog.IsValidStatus(*req.Status) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid status")
			return
		}
		input.Status = req.Status
	}
	if req.Rating != nil {
		if *req.Rating < 1 || *req.Rating > 5 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "rating must be between 1 and 5")
			return
		}
		input.Rating = &req.Rating
	}
	if req.TotalPages != nil {
		if *req.TotalPages < 1 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalPages must be at least 1")
			return
		}
		input.TotalPages = req.TotalPages
	}
	if req.CurrentPage != nil {
		if *req.CurrentPage < 0 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentPage cannot be negative")
			return
		}
		input.CurrentPage = req.CurrentPage
	}
	if req.Format != nil {
		if !catalog.IsValidBookFormat(*req.Format) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid book format")
			return
		}
		input.Format = req.Format
	}
	if req.CoverURL != nil {
		input.CoverURL = &req.CoverURL
	}
	if req.ISBN != nil {
		input.ISBN = &req.ISBN
	}
	if req.Publisher != nil {
		input.Publisher = &req.Publisher
	}
	if req.Tags != nil {
		input.Tags = req.Tags
	}
	if req.Notes != nil {
		input.Notes = req.Notes
	}

	item, err := h.repo.Update(r.Context(), uid, bookID, input)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidProgress):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, ErrBookNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "book not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to update book")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, item)
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	bookID := strings.TrimSpace(r.PathValue("bookId"))
	if bookID == "" {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "missing bookId")
		return
	}

	if err := h.repo.Delete(r.Context(), uid, bookID); err != nil {
		switch {
		case errors.Is(err, ErrBookNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "book not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete book")
		}
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) Search(w http.ResponseWriter, r *http.Request) {
	if _, ok := httpapi.UserIDFromContext(r.Context()); !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if len([]rune(query)) < 2 || len([]rune(query)) > 200 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "q must be between 2 and 200 characters")
		return
	}

	limit := 8
	if limitParam := strings.TrimSpace(r.URL.Query().Get("limit")); limitParam != "" {
		parsed, err := strconv.Atoi(limitParam)
		if err != nil || parsed < 1 || parsed > 20 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "limit must be between 1 and 20")
			return
		}
		limit = parsed
	}

	items, err := h.searcher.Search(r.Context(), query, limit)
	if err != nil {
		httpapi.WriteError(w, http.StatusBadGateway, "upstream_error", "failed to search google books")
		return
	}
	if items == nil {
		items = []GoogleBookSuggestion{}
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, searchBooksResponse{Items: items})
}
