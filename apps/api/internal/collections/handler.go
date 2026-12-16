package collections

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

type Handler struct {
	repo Repository
}

func NewHandler(repo Repository) *Handler {
	return &Handler{repo: repo}
}

type listCollectionsResponse struct {
	Items      []Collection `json:"items"`
	NextCursor *string      `json:"nextCursor"`
}

type createCollectionRequest struct {
	Name         string              `json:"name"`
	Description  string              `json:"description"`
	AllowedTypes []catalog.MediaType `json:"allowedTypes"`
}

type updateCollectionRequest struct {
	Name         httpapi.Optional[string]              `json:"name"`
	Description  httpapi.Optional[string]              `json:"description"`
	Status       httpapi.Optional[CollectionStatus]    `json:"status"`
	AllowedTypes httpapi.Optional[[]catalog.MediaType] `json:"allowedTypes"`
}

func validateAllowedTypes(raw []catalog.MediaType) ([]catalog.MediaType, string) {
	if len(raw) > 4 {
		return nil, "allowedTypes cannot contain more than 4 items"
	}
	seen := make(map[catalog.MediaType]struct{}, len(raw))
	out := make([]catalog.MediaType, 0, len(raw))
	for _, item := range raw {
		mt := catalog.MediaType(strings.TrimSpace(string(item)))
		if !IsValidMediaType(mt) {
			return nil, "allowedTypes entries must be book, movie, series or music"
		}
		if _, ok := seen[mt]; ok {
			continue
		}
		seen[mt] = struct{}{}
		out = append(out, mt)
	}
	return out, ""
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	query := r.URL.Query()
	var params ListParams

	statusParam := strings.TrimSpace(query.Get("status"))
	switch statusParam {
	case "", "all":
		params.Status = "all"
	case string(StatusActive), string(StatusArchived):
		params.Status = statusParam
	default:
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "status must be active, archived or all")
		return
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

	result, err := h.repo.List(r.Context(), uid, params)
	if err != nil {
		if errors.Is(err, ErrInvalidCursor) {
			httpapi.WriteError(w, http.StatusBadRequest, "invalid_cursor", "invalid or mismatched cursor")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list collections")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, listCollectionsResponse{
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

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if !httpapi.ValidateResourceID(collectionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid collectionId")
		return
	}

	col, err := h.repo.GetByID(r.Context(), uid, collectionID)
	if err != nil {
		if errors.Is(err, ErrCollectionNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to get collection")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, col)
}

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req createCollectionRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	req.Description = strings.TrimSpace(req.Description)
	if req.Name == "" || utf8.RuneCountInString(req.Name) > 80 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "name must be between 1 and 80 characters")
		return
	}
	if utf8.RuneCountInString(req.Description) > 300 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "description must be at most 300 characters")
		return
	}
	allowed, allowedErr := validateAllowedTypes(req.AllowedTypes)
	if allowedErr != "" {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", allowedErr)
		return
	}

	col, err := h.repo.Create(r.Context(), uid, CreateInput{
		Name:         req.Name,
		Description:  req.Description,
		AllowedTypes: allowed,
	})
	if err != nil {
		if errors.Is(err, idempotency.ErrConflict) {
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create collection")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusCreated, col)
}

func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if !httpapi.ValidateResourceID(collectionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid collectionId")
		return
	}

	var req updateCollectionRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	if !req.Name.Set && !req.Description.Set && !req.Status.Set && !req.AllowedTypes.Set {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "at least one field must be provided")
		return
	}

	var input UpdateInput
	if req.Name.Set {
		if req.Name.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "name cannot be null")
			return
		}
		trimmed := strings.TrimSpace(*req.Name.Value)
		if trimmed == "" || utf8.RuneCountInString(trimmed) > 80 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "name must be between 1 and 80 characters")
			return
		}
		input.Name = httpapi.Some(trimmed)
	}
	if req.Description.Set {
		if req.Description.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "description cannot be null")
			return
		}
		trimmed := strings.TrimSpace(*req.Description.Value)
		if utf8.RuneCountInString(trimmed) > 300 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "description must be at most 300 characters")
			return
		}
		input.Description = httpapi.Some(trimmed)
	}
	if req.Status.Set {
		if req.Status.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "status cannot be null")
			return
		}
		st := CollectionStatus(strings.TrimSpace(string(*req.Status.Value)))
		if !IsValidStatus(st) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "status must be active or archived")
			return
		}
		input.Status = httpapi.Some(st)
	}
	if req.AllowedTypes.Set {
		if req.AllowedTypes.Value == nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "allowedTypes cannot be null")
			return
		}
		allowed, allowedErr := validateAllowedTypes(*req.AllowedTypes.Value)
		if allowedErr != "" {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", allowedErr)
			return
		}
		input.AllowedTypes = httpapi.Some(allowed)
	}

	col, err := h.repo.Update(r.Context(), uid, collectionID, input)
	if err != nil {
		switch {
		case errors.Is(err, ErrCollectionNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to update collection")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, col)
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if !httpapi.ValidateResourceID(collectionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid collectionId")
		return
	}

	if err := h.repo.Delete(r.Context(), uid, collectionID); err != nil {
		switch {
		case errors.Is(err, ErrCollectionNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete collection")
		}
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) ListItems(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if !httpapi.ValidateResourceID(collectionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid collectionId")
		return
	}

	query := r.URL.Query()
	var params ListItemsParams

	if typeParam := strings.TrimSpace(query.Get("type")); typeParam != "" {
		mt := catalog.MediaType(typeParam)
		if !IsValidMediaType(mt) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid media type")
			return
		}
		params.Type = &mt
	}

	if statusParam := strings.TrimSpace(query.Get("status")); statusParam != "" {
		st := catalog.MediaStatus(statusParam)
		if !catalog.IsValidStatus(st) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid status filter")
			return
		}
		params.Status = &st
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

	result, err := h.repo.ListItems(r.Context(), uid, collectionID, params)
	if err != nil {
		switch {
		case errors.Is(err, ErrCollectionNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
		case errors.Is(err, ErrInvalidCursor):
			httpapi.WriteError(w, http.StatusBadRequest, "invalid_cursor", "invalid or mismatched cursor")
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list collection items")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) AddItem(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if !httpapi.ValidateResourceID(collectionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid collectionId")
		return
	}
	itemID := strings.TrimSpace(r.PathValue("itemId"))
	if !httpapi.ValidateResourceID(itemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid itemId")
		return
	}

	result, err := h.repo.AddItem(r.Context(), uid, collectionID, itemID)
	if err != nil {
		switch {
		case errors.Is(err, ErrCollectionNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
		case errors.Is(err, ErrItemNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "item not found")
		case errors.Is(err, ErrCollectionArchived):
			httpapi.WriteError(w, http.StatusConflict, "collection_archived", err.Error())
		case errors.Is(err, ErrMediaTypeNotAllowed), errors.Is(err, ErrTooManyCollections):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to add item to collection")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) RemoveItem(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if !httpapi.ValidateResourceID(collectionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid collectionId")
		return
	}
	itemID := strings.TrimSpace(r.PathValue("itemId"))
	if !httpapi.ValidateResourceID(itemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid itemId")
		return
	}

	result, err := h.repo.RemoveItem(r.Context(), uid, collectionID, itemID)
	if err != nil {
		switch {
		case errors.Is(err, ErrCollectionNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
		case errors.Is(err, ErrItemNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "item not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to remove item from collection")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) PublishShare(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if !httpapi.ValidateResourceID(collectionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid collectionId")
		return
	}

	result, err := h.repo.PublishShare(r.Context(), uid, collectionID)
	if err != nil {
		switch {
		case errors.Is(err, ErrCollectionNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to publish collection share")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) RevokeShare(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if !httpapi.ValidateResourceID(collectionID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid collectionId")
		return
	}

	col, err := h.repo.RevokeShare(r.Context(), uid, collectionID)
	if err != nil {
		switch {
		case errors.Is(err, ErrCollectionNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to revoke collection share")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, col)
}

func (h *Handler) GetSharedShowcase(w http.ResponseWriter, r *http.Request) {
	shareID := strings.TrimSpace(r.PathValue("shareId"))
	if !httpapi.ValidateResourceID(shareID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid shareId")
		return
	}

	showcase, err := h.repo.GetSharedShowcase(r.Context(), shareID)
	if err != nil {
		if errors.Is(err, ErrSharedCollectionNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "shared collection not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load shared collection showcase")
		return
	}

	w.Header().Set("Cache-Control", "public, max-age=60")
	_ = httpapi.WriteJSON(w, http.StatusOK, showcase)
}
