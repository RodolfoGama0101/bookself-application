package catalog

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

const (
	maxMediaURLLen   = 1024
	maxMediaNotes    = 5000
	maxMediaTags     = 20
	maxMediaTagLen   = 40
	minReleaseYear   = 1000
	maxReleaseYear   = 2100
	maxRuntimeMins   = 2000
	maxTotalEpisodes = 5000
	maxTotalTracks   = 500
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
	ExternalSource *ExternalMediaSource `json:"externalSource"`
	Title          string               `json:"title"`
	Type           MediaType            `json:"type"`
	CoverURL       *string              `json:"coverUrl"`
	Status         MediaStatus          `json:"status"`
	Creator        *string              `json:"creator"`
	ReleaseYear    *int                 `json:"releaseYear"`
	RuntimeMinutes *int                 `json:"runtimeMinutes"`
	TotalEpisodes  *int                 `json:"totalEpisodes"`
	CurrentEpisode *int                 `json:"currentEpisode"`
	Album          *string              `json:"album"`
	TotalTracks    *int                 `json:"totalTracks"`
	Tags           []string             `json:"tags"`
	Notes          string               `json:"notes"`
}

type updateMediaRequest struct {
	SeriesProgress httpapi.Optional[SeriesProgress] `json:"seriesProgress"`
	Title          httpapi.Optional[string]         `json:"title"`
	CoverURL       httpapi.Optional[string]         `json:"coverUrl"`
	Status         httpapi.Optional[MediaStatus]    `json:"status"`
	Rating         httpapi.Optional[int]            `json:"rating"`
	Creator        httpapi.Optional[string]         `json:"creator"`
	ReleaseYear    httpapi.Optional[int]            `json:"releaseYear"`
	RuntimeMinutes httpapi.Optional[int]            `json:"runtimeMinutes"`
	TotalEpisodes  httpapi.Optional[int]            `json:"totalEpisodes"`
	CurrentEpisode httpapi.Optional[int]            `json:"currentEpisode"`
	Album          httpapi.Optional[string]         `json:"album"`
	TotalTracks    httpapi.Optional[int]            `json:"totalTracks"`
	Tags           httpapi.Optional[[]string]       `json:"tags"`
	Notes          httpapi.Optional[string]         `json:"notes"`
}

func (h *Handler) GetByID(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	itemID := strings.TrimSpace(r.PathValue("itemId"))
	if !httpapi.ValidateResourceID(itemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid itemId")
		return
	}
	item, err := h.repo.GetByID(r.Context(), uid, itemID)
	if errors.Is(err, ErrMediaNotFound) {
		httpapi.WriteError(w, http.StatusNotFound, "not_found", "media item not found")
		return
	}
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to fetch media item")
		return
	}
	if err := httpapi.WriteJSON(w, http.StatusOK, item); err != nil {
		slog.ErrorContext(r.Context(), "write media item response", "error", err)
	}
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
	if utf8.RuneCountInString(params.Query) > 200 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "q cannot exceed 200 characters")
		return
	}
	if colParam := strings.TrimSpace(query.Get("collectionId")); colParam != "" {
		if !httpapi.ValidateResourceID(colParam, 128) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid collectionId")
			return
		}
		params.CollectionID = colParam
	}
	params.Cursor = strings.TrimSpace(query.Get("cursor"))
	if utf8.RuneCountInString(params.Cursor) > 256 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "cursor cannot exceed 256 characters")
		return
	}

	result, err := h.repo.List(r.Context(), uid, params)
	if err != nil {
		if errors.Is(err, ErrInvalidCursor) {
			httpapi.WriteError(w, http.StatusBadRequest, "invalid_cursor", "invalid or mismatched cursor")
			return
		}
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
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	req.Title = strings.TrimSpace(req.Title)
	if req.Title == "" || utf8.RuneCountInString(req.Title) > 200 {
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

	if req.CoverURL != nil {
		trimmed := strings.TrimSpace(*req.CoverURL)
		if !httpapi.ValidateHTTPURL(trimmed, maxMediaURLLen) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "coverUrl must be a valid http(s) URL up to 1024 characters")
			return
		}
		req.CoverURL = &trimmed
	}
	if req.Creator != nil {
		trimmed := strings.TrimSpace(*req.Creator)
		if trimmed == "" {
			req.Creator = nil
		} else {
			if utf8.RuneCountInString(trimmed) > 200 {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "creator cannot exceed 200 characters")
				return
			}
			req.Creator = &trimmed
		}
	}
	if req.Album != nil {
		trimmed := strings.TrimSpace(*req.Album)
		if trimmed == "" {
			req.Album = nil
		} else {
			if utf8.RuneCountInString(trimmed) > 200 {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "album cannot exceed 200 characters")
				return
			}
			req.Album = &trimmed
		}
	}
	if req.ReleaseYear != nil && (*req.ReleaseYear < minReleaseYear || *req.ReleaseYear > maxReleaseYear) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "releaseYear must be between 1000 and 2100")
		return
	}
	if req.RuntimeMinutes != nil && (*req.RuntimeMinutes < 1 || *req.RuntimeMinutes > maxRuntimeMins) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "runtimeMinutes must be between 1 and 2000")
		return
	}
	if req.CurrentEpisode != nil && (*req.CurrentEpisode < 0 || *req.CurrentEpisode > maxTotalEpisodes) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentEpisode must be between 0 and 5000")
		return
	}
	if req.TotalEpisodes != nil && (*req.TotalEpisodes < 1 || *req.TotalEpisodes > maxTotalEpisodes) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalEpisodes must be between 1 and 5000")
		return
	}
	if req.TotalTracks != nil && (*req.TotalTracks < 1 || *req.TotalTracks > maxTotalTracks) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalTracks must be between 1 and 500")
		return
	}
	tags, tagErr := httpapi.ValidateTags(req.Tags, maxMediaTags, maxMediaTagLen)
	if tagErr != "" {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", tagErr)
		return
	}
	req.Tags = tags
	if utf8.RuneCountInString(req.Notes) > maxMediaNotes {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "notes cannot exceed 5000 characters")
		return
	}

	if req.ExternalSource != nil && !validExternalMediaSource(*req.ExternalSource) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid externalSource")
		return
	}
	item, err := h.repo.Create(r.Context(), uid, CreateMediaInput{
		ExternalSource: req.ExternalSource,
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
		case errors.Is(err, ErrInvalidEpisodeProgress), errors.Is(err, ErrInvalidSeriesProgress):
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
	if !httpapi.ValidateResourceID(itemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid itemId")
		return
	}

	var req updateMediaRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	var input UpdateMediaInput
	input.SeriesProgress = req.SeriesProgress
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
	if req.CoverURL.Set {
		if req.CoverURL.Value == nil {
			input.CoverURL = httpapi.Null[string]()
		} else {
			trimmed := strings.TrimSpace(*req.CoverURL.Value)
			if !httpapi.ValidateHTTPURL(trimmed, maxMediaURLLen) {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "coverUrl must be a valid http(s) URL up to 1024 characters")
				return
			}
			input.CoverURL = httpapi.Some(trimmed)
		}
	}
	if req.Status.Set {
		if req.Status.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "status cannot be null")
			return
		}
		if !IsValidStatus(*req.Status.Value) {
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
	if req.CurrentEpisode.Set {
		if req.CurrentEpisode.Value == nil {
			input.CurrentEpisode = httpapi.Null[int]()
		} else {
			currentEpisode := *req.CurrentEpisode.Value
			if currentEpisode < 0 || currentEpisode > maxTotalEpisodes {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "currentEpisode must be between 0 and 5000")
				return
			}
			input.CurrentEpisode = httpapi.Some(currentEpisode)
		}
	}
	if req.TotalEpisodes.Set {
		if req.TotalEpisodes.Value == nil {
			input.TotalEpisodes = httpapi.Null[int]()
		} else {
			totalEpisodes := *req.TotalEpisodes.Value
			if totalEpisodes < 1 || totalEpisodes > maxTotalEpisodes {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalEpisodes must be between 1 and 5000")
				return
			}
			input.TotalEpisodes = httpapi.Some(totalEpisodes)
		}
	}
	if req.Creator.Set {
		if req.Creator.Value == nil {
			input.Creator = httpapi.Null[string]()
		} else {
			trimmed := strings.TrimSpace(*req.Creator.Value)
			if trimmed == "" {
				input.Creator = httpapi.Null[string]()
			} else {
				if utf8.RuneCountInString(trimmed) > 200 {
					httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "creator cannot exceed 200 characters")
					return
				}
				input.Creator = httpapi.Some(trimmed)
			}
		}
	}
	if req.ReleaseYear.Set {
		if req.ReleaseYear.Value == nil {
			input.ReleaseYear = httpapi.Null[int]()
		} else {
			releaseYear := *req.ReleaseYear.Value
			if releaseYear < minReleaseYear || releaseYear > maxReleaseYear {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "releaseYear must be between 1000 and 2100")
				return
			}
			input.ReleaseYear = httpapi.Some(releaseYear)
		}
	}
	if req.RuntimeMinutes.Set {
		if req.RuntimeMinutes.Value == nil {
			input.RuntimeMinutes = httpapi.Null[int]()
		} else {
			runtimeMinutes := *req.RuntimeMinutes.Value
			if runtimeMinutes < 1 || runtimeMinutes > maxRuntimeMins {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "runtimeMinutes must be between 1 and 2000")
				return
			}
			input.RuntimeMinutes = httpapi.Some(runtimeMinutes)
		}
	}
	if req.Album.Set {
		if req.Album.Value == nil {
			input.Album = httpapi.Null[string]()
		} else {
			trimmed := strings.TrimSpace(*req.Album.Value)
			if trimmed == "" {
				input.Album = httpapi.Null[string]()
			} else {
				if utf8.RuneCountInString(trimmed) > 200 {
					httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "album cannot exceed 200 characters")
					return
				}
				input.Album = httpapi.Some(trimmed)
			}
		}
	}
	if req.TotalTracks.Set {
		if req.TotalTracks.Value == nil {
			input.TotalTracks = httpapi.Null[int]()
		} else {
			totalTracks := *req.TotalTracks.Value
			if totalTracks < 1 || totalTracks > maxTotalTracks {
				httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "totalTracks must be between 1 and 500")
				return
			}
			input.TotalTracks = httpapi.Some(totalTracks)
		}
	}
	if req.Tags.Set {
		if req.Tags.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "tags cannot be null")
			return
		}
		tags, tagErr := httpapi.ValidateTags(*req.Tags.Value, maxMediaTags, maxMediaTagLen)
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
		if utf8.RuneCountInString(notes) > maxMediaNotes {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "notes cannot exceed 5000 characters")
			return
		}
		input.Notes = &notes
	}

	item, err := h.repo.Update(r.Context(), uid, itemID, input)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidEpisodeProgress), errors.Is(err, ErrInvalidSeriesProgress):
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
	if !httpapi.ValidateResourceID(itemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid itemId")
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

	w.Header().Set("Cache-Control", "private, max-age=180")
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

	w.Header().Set("Cache-Control", "private, max-age=300, stale-while-revalidate=600")
	_ = httpapi.WriteJSON(w, http.StatusOK, searchMediaResponse{Items: items})
}
