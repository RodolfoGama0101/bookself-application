package collections

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

type Handler struct {
	repo Repository
}

func NewHandler(repo Repository) *Handler {
	return &Handler{repo: repo}
}

type listCollectionsResponse struct {
	Items []Collection `json:"items"`
}

type createCollectionRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	items, err := h.repo.List(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list collections")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, listCollectionsResponse{Items: items})
}

func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req createCollectionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	req.Description = strings.TrimSpace(req.Description)
	if req.Name == "" || len(req.Name) > 80 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "name must be between 1 and 80 characters")
		return
	}
	if len(req.Description) > 300 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "description must be at most 300 characters")
		return
	}

	col, err := h.repo.Create(r.Context(), uid, req.Name, req.Description)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create collection")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusCreated, col)
}

func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	collectionID := strings.TrimSpace(r.PathValue("collectionId"))
	if collectionID == "" {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "missing collectionId")
		return
	}

	if err := h.repo.Delete(r.Context(), uid, collectionID); err != nil {
		if errors.Is(err, ErrCollectionNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "collection not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete collection")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
