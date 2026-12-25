package books

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

const (
	maxBookPages   = 50000
	maxBookNotes   = 5000
	maxBookTags    = 20
	maxBookTagLen  = 40
	maxBookURLLen  = 1024
	maxBookISBNLen = 32
	maxBookPubLen  = 120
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
	Title       httpapi.Optional[string]              `json:"title"`
	Author      httpapi.Optional[string]              `json:"author"`
	CoverURL    httpapi.Optional[string]              `json:"coverUrl"`
	Status      httpapi.Optional[catalog.MediaStatus] `json:"status"`
	Rating      httpapi.Optional[int]                 `json:"rating"`
	TotalPages  httpapi.Optional[int]                 `json:"totalPages"`
	CurrentPage httpapi.Optional[int]                 `json:"currentPage"`
	Format      httpapi.Optional[catalog.BookFormat]  `json:"format"`
	ISBN        httpapi.Optional[string]              `json:"isbn"`
	Publisher   httpapi.Optional[string]              `json:"publisher"`
	Tags        httpapi.Optional[[]string]            `json:"tags"`
	Notes       httpapi.Optional[string]              `json:"notes"`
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
	if utf8.RuneCountInString(params.Cursor) > 256 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "cursor cannot exceed 256 characters")
		return
	}
	params.Query = strings.TrimSpace(query.Get("q"))
	if utf8.RuneCountInString(params.Query) > 200 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "q cannot exceed 200 characters")
		return
	}
	params.Tag = strings.TrimSpace(query.Get("tag"))
	if utf8.RuneCountInString(params.Tag) > maxBookTagLen {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "tag cannot exceed 40 characters")
		return
	}
	if colParam := strings.TrimSpace(query.Get("collectionId")); colParam != "" {
		if !httpapi.ValidateResourceID(colParam, 128) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid collectionId")
			return
		}
		params.CollectionID = colParam
	}

	result, err := h.repo.List(r.Context(), uid, params)
	if err != nil {
		if errors.Is(err, ErrInvalidCursor) {
			httpapi.WriteError(w, http.StatusBadRequest, "invalid_cursor", "invalid or mismatched cursor")
			return
		}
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
	if !httpapi.ValidateResourceID(bookID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid bookId")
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
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	req.Title = strings.TrimSpace(req.Title)
	req.Author = strings.TrimSpace(req.Author)
	if req.Title == "" || utf8.RuneCountInString(req.Title) > 200 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "title must be between 1 and 200 characters")
		return
	}
	if req.Author == "" || utf8.RuneCountInString(req.Author) > 200 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "author must be between 1 and 200 characters")
		return
	}
	if req.TotalPages < 1 || req.TotalPages > maxBookPages {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalPages must be between 1 and 50000")
		return
	}
	if req.CurrentPage < 0 || req.CurrentPage > maxBookPages {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentPage must be between 0 and 50000")
		return
	}
	if req.CoverURL != nil {
		trimmed := strings.TrimSpace(*req.CoverURL)
		if !httpapi.ValidateHTTPURL(trimmed, maxBookURLLen) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "coverUrl must be a valid http(s) URL up to 1024 characters")
			return
		}
		req.CoverURL = &trimmed
	}
	if req.ISBN != nil {
		trimmed := strings.TrimSpace(*req.ISBN)
		if trimmed == "" {
			req.ISBN = nil
		} else {
			if utf8.RuneCountInString(trimmed) > maxBookISBNLen {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "isbn cannot exceed 32 characters")
				return
			}
			req.ISBN = &trimmed
		}
	}
	if req.Publisher != nil {
		trimmed := strings.TrimSpace(*req.Publisher)
		if trimmed == "" {
			req.Publisher = nil
		} else {
			if utf8.RuneCountInString(trimmed) > maxBookPubLen {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "publisher cannot exceed 120 characters")
				return
			}
			req.Publisher = &trimmed
		}
	}
	tags, tagErr := httpapi.ValidateTags(req.Tags, maxBookTags, maxBookTagLen)
	if tagErr != "" {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", tagErr)
		return
	}
	req.Tags = tags
	if utf8.RuneCountInString(req.Notes) > maxBookNotes {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "notes cannot exceed 5000 characters")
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
	if !httpapi.ValidateResourceID(bookID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid bookId")
		return
	}

	var req updateBookRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	var input UpdateInput
	if req.Title.Set {
		if req.Title.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "title cannot be null")
			return
		}
		trimmed := strings.TrimSpace(*req.Title.Value)
		if trimmed == "" || utf8.RuneCountInString(trimmed) > 200 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "title must be between 1 and 200 characters")
			return
		}
		input.Title = &trimmed
	}
	if req.Author.Set {
		if req.Author.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "author cannot be null")
			return
		}
		trimmed := strings.TrimSpace(*req.Author.Value)
		if trimmed == "" || utf8.RuneCountInString(trimmed) > 200 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "author must be between 1 and 200 characters")
			return
		}
		input.Author = &trimmed
	}
	if req.Status.Set {
		if req.Status.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "status cannot be null")
			return
		}
		if !catalog.IsValidStatus(*req.Status.Value) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid status")
			return
		}
		status := *req.Status.Value
		input.Status = &status
	}
	if req.Rating.Set {
		if req.Rating.Value == nil {
			input.Rating = httpapi.Null[int]()
		} else {
			rating := *req.Rating.Value
			if rating < 1 || rating > 5 {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "rating must be between 1 and 5")
				return
			}
			input.Rating = httpapi.Some(rating)
		}
	}
	if req.TotalPages.Set {
		if req.TotalPages.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalPages cannot be null")
			return
		}
		totalPages := *req.TotalPages.Value
		if totalPages < 1 || totalPages > maxBookPages {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalPages must be between 1 and 50000")
			return
		}
		input.TotalPages = &totalPages
	}
	if req.CurrentPage.Set {
		if req.CurrentPage.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentPage cannot be null")
			return
		}
		currentPage := *req.CurrentPage.Value
		if currentPage < 0 || currentPage > maxBookPages {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentPage must be between 0 and 50000")
			return
		}
		input.CurrentPage = &currentPage
	}
	if req.Format.Set {
		if req.Format.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "format cannot be null")
			return
		}
		if !catalog.IsValidBookFormat(*req.Format.Value) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid book format")
			return
		}
		format := *req.Format.Value
		input.Format = &format
	}
	if req.CoverURL.Set {
		if req.CoverURL.Value == nil {
			input.CoverURL = httpapi.Null[string]()
		} else {
			trimmed := strings.TrimSpace(*req.CoverURL.Value)
			if !httpapi.ValidateHTTPURL(trimmed, maxBookURLLen) {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "coverUrl must be a valid http(s) URL up to 1024 characters")
				return
			}
			input.CoverURL = httpapi.Some(trimmed)
		}
	}
	if req.ISBN.Set {
		if req.ISBN.Value == nil {
			input.ISBN = httpapi.Null[string]()
		} else {
			trimmed := strings.TrimSpace(*req.ISBN.Value)
			if trimmed == "" {
				input.ISBN = httpapi.Null[string]()
			} else {
				if utf8.RuneCountInString(trimmed) > maxBookISBNLen {
					httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "isbn cannot exceed 32 characters")
					return
				}
				input.ISBN = httpapi.Some(trimmed)
			}
		}
	}
	if req.Publisher.Set {
		if req.Publisher.Value == nil {
			input.Publisher = httpapi.Null[string]()
		} else {
			trimmed := strings.TrimSpace(*req.Publisher.Value)
			if trimmed == "" {
				input.Publisher = httpapi.Null[string]()
			} else {
				if utf8.RuneCountInString(trimmed) > maxBookPubLen {
					httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "publisher cannot exceed 120 characters")
					return
				}
				input.Publisher = httpapi.Some(trimmed)
			}
		}
	}
	if req.Tags.Set {
		if req.Tags.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "tags cannot be null")
			return
		}
		tags, tagErr := httpapi.ValidateTags(*req.Tags.Value, maxBookTags, maxBookTagLen)
		if tagErr != "" {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", tagErr)
			return
		}
		input.Tags = &tags
	}
	if req.Notes.Set {
		if req.Notes.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "notes cannot be null")
			return
		}
		notes := *req.Notes.Value
		if utf8.RuneCountInString(notes) > maxBookNotes {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "notes cannot exceed 5000 characters")
			return
		}
		input.Notes = &notes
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
	if !httpapi.ValidateResourceID(bookID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid bookId")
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
	isbnQuery, explicitISBN := strings.CutPrefix(strings.ToLower(query), "isbn:")
	isbn, validISBN := normalizeISBN(isbnQuery)
	if explicitISBN && !validISBN {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "isbn must have a valid check digit")
		return
	}
	if validISBN {
		query = "isbn:" + isbn
	}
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
		if errors.Is(err, ErrGoogleBooksRateLimited) {
			httpapi.WriteError(w, http.StatusBadGateway, "upstream_error", "Limite de consultas atingido no Google Books. Tente novamente em instantes.")
			return
		}
		httpapi.WriteError(w, http.StatusBadGateway, "upstream_error", "failed to search google books")
		return
	}
	if validISBN {
		matching := make([]GoogleBookSuggestion, 0, len(items))
		for _, item := range items {
			if item.ISBN == nil {
				continue
			}
			if candidate, ok := normalizeISBN(*item.ISBN); ok && candidate == isbn {
				matching = append(matching, item)
			}
		}
		items = matching
	}
	if items == nil {
		items = []GoogleBookSuggestion{}
	}

	w.Header().Set("Cache-Control", "private, max-age=300")
	_ = httpapi.WriteJSON(w, http.StatusOK, searchBooksResponse{Items: items})
}
