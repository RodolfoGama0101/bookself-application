package catalog

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

type Handler struct {
	repo     Repository
	searcher MediaSearcher
}

func NewHandler(repo Repository) *Handler {
	return NewHandlerWithSearcher(repo, NewExternalMediaClient())
}

func NewHandlerWithSearcher(repo Repository, searcher MediaSearcher) *Handler {
	if searcher == nil {
		searcher = NewExternalMediaClient()
	}
	return &Handler{repo: repo, searcher: searcher}
}

type listMediaResponse struct {
	Items      []MediaItem `json:"items"`
	NextCursor *string     `json:"nextCursor"`
}

type searchMediaResponse struct {
	Items []MediaSearchSuggestion `json:"items"`
}

type createMediaRequest struct {
	Title          string      `json:"title"`
	Type           MediaType   `json:"type"`
	CoverURL       *string     `json:"coverUrl"`
	Status         MediaStatus `json:"status"`
	Creator        *string     `json:"creator"`
	ReleaseYear    *int        `json:"releaseYear"`
	RuntimeMinutes *int        `json:"runtimeMinutes"`
	TotalEpisodes  *int        `json:"totalEpisodes"`
	CurrentEpisode *int        `json:"currentEpisode"`
	Album          *string     `json:"album"`
	TotalTracks    *int        `json:"totalTracks"`
	Tags           []string    `json:"tags"`
	Notes          string      `json:"notes"`
}

type updateMediaRequest struct {
	Title          *string      `json:"title"`
	CoverURL       *string      `json:"coverUrl"`
	Status         *MediaStatus `json:"status"`
	Rating         *int         `json:"rating"`
	Creator        *string      `json:"creator"`
	ReleaseYear    *int         `json:"releaseYear"`
	RuntimeMinutes *int         `json:"runtimeMinutes"`
	TotalEpisodes  *int         `json:"totalEpisodes"`
	CurrentEpisode *int         `json:"currentEpisode"`
	Album          *string      `json:"album"`
	TotalTracks    *int         `json:"totalTracks"`
	Tags           *[]string    `json:"tags"`
	Notes          *string      `json:"notes"`
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var params ListParams
	query := r.URL.Query()

	if typeParam := strings.TrimSpace(query.Get("type")); typeParam != "" {
		mt := MediaType(typeParam)
		if !IsValidCatalogMediaType(mt) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid media type")
			return
		}
		params.Type = &mt
	}

	if statusParam := strings.TrimSpace(query.Get("status")); statusParam != "" {
		status := MediaStatus(statusParam)
		if !IsValidStatus(status) {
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

	params.Query = strings.TrimSpace(query.Get("q"))
	params.Cursor = strings.TrimSpace(query.Get("cursor"))

	result, err := h.repo.List(r.Context(), uid, params)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list media items")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, listMediaResponse{
		Items:      result.Items,
		NextCursor: result.NextCursor,
	})
}

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req createMediaRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return
	}

	req.Title = strings.TrimSpace(req.Title)
	if req.Title == "" || len(req.Title) > 200 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "title must be between 1 and 200 characters")
		return
	}
	if !IsValidCatalogMediaType(req.Type) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "type must be movie, series or music")
		return
	}

	status := req.Status
	if status == "" {
		status = StatusPlanned
	}
	if !IsValidStatus(status) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid status")
		return
	}

	if req.CurrentEpisode != nil && *req.CurrentEpisode < 0 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentEpisode cannot be negative")
		return
	}
	if req.TotalEpisodes != nil && *req.TotalEpisodes < 1 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalEpisodes must be at least 1")
		return
	}

	item, err := h.repo.Create(r.Context(), uid, CreateMediaInput{
		Title:          req.Title,
		Type:           req.Type,
		CoverURL:       req.CoverURL,
		Status:         status,
		Creator:        req.Creator,
		ReleaseYear:    req.ReleaseYear,
		RuntimeMinutes: req.RuntimeMinutes,
		TotalEpisodes:  req.TotalEpisodes,
		CurrentEpisode: req.CurrentEpisode,
		Album:          req.Album,
		TotalTracks:    req.TotalTracks,
		Tags:           req.Tags,
		Notes:          req.Notes,
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidEpisodeProgress):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create media item")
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

	itemID := strings.TrimSpace(r.PathValue("itemId"))
	if itemID == "" {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "missing itemId")
		return
	}

	var req updateMediaRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return
	}

	var input UpdateMediaInput
	if req.Title != nil {
		trimmed := strings.TrimSpace(*req.Title)
		if trimmed == "" || len(trimmed) > 200 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "title must be between 1 and 200 characters")
			return
		}
		input.Title = &trimmed
	}
	if req.CoverURL != nil {
		input.CoverURL = &req.CoverURL
	}
	if req.Status != nil {
		if !IsValidStatus(*req.Status) {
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
	if req.CurrentEpisode != nil {
		if *req.CurrentEpisode < 0 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentEpisode cannot be negative")
			return
		}
		input.CurrentEpisode = &req.CurrentEpisode
	}
	if req.TotalEpisodes != nil {
		if *req.TotalEpisodes < 1 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalEpisodes must be at least 1")
			return
		}
		input.TotalEpisodes = &req.TotalEpisodes
	}
	if req.Creator != nil {
		input.Creator = &req.Creator
	}
	if req.ReleaseYear != nil {
		input.ReleaseYear = &req.ReleaseYear
	}
	if req.RuntimeMinutes != nil {
		input.RuntimeMinutes = &req.RuntimeMinutes
	}
	if req.Album != nil {
		input.Album = &req.Album
	}
	if req.TotalTracks != nil {
		input.TotalTracks = &req.TotalTracks
	}
	if req.Tags != nil {
		input.Tags = req.Tags
	}
	if req.Notes != nil {
		input.Notes = req.Notes
	}

	item, err := h.repo.Update(r.Context(), uid, itemID, input)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidEpisodeProgress):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, ErrMediaNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "media item not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to update media item")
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

	itemID := strings.TrimSpace(r.PathValue("itemId"))
	if itemID == "" {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "missing itemId")
		return
	}

	if err := h.repo.Delete(r.Context(), uid, itemID); err != nil {
		switch {
		case errors.Is(err, ErrMediaNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "media item not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete media item")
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

	mediaType := MediaType(strings.TrimSpace(r.URL.Query().Get("type")))
	if !IsValidCatalogMediaType(mediaType) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "type must be movie, series or music")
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

	items, err := h.searcher.Search(r.Context(), mediaType, query, limit)
	if err != nil {
		httpapi.WriteError(w, http.StatusBadGateway, "upstream_error", "failed to search external media catalog")
		return
	}
	if items == nil {
		items = []MediaSearchSuggestion{}
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, searchMediaResponse{Items: items})
}

func (h *Handler) Discover(w http.ResponseWriter, r *http.Request) {
	if _, ok := httpapi.UserIDFromContext(r.Context()); !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	mediaType := MediaType(strings.TrimSpace(r.URL.Query().Get("type")))
	if !IsValidCatalogMediaType(mediaType) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "type must be movie, series or music")
		return
	}

	limit := 12
	if limitParam := strings.TrimSpace(r.URL.Query().Get("limit")); limitParam != "" {
		parsed, err := strconv.Atoi(limitParam)
		if err != nil || parsed < 1 || parsed > 20 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "limit must be between 1 and 20")
			return
		}
		limit = parsed
	}

	items, err := h.searcher.Discover(r.Context(), mediaType, limit)
	if err != nil {
		httpapi.WriteError(w, http.StatusBadGateway, "upstream_error", "failed to discover external media catalog")
		return
	}
	if items == nil {
		items = []MediaSearchSuggestion{}
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, searchMediaResponse{Items: items})
}
