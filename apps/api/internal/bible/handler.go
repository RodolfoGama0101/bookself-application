package bible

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

type listPlansResponse struct {
	Items []Plan `json:"items"`
}

type createPlanRequest struct {
	Name     string   `json:"name"`
	PlanType PlanType `json:"planType"`
}

type toggleChaptersRequest struct {
	BookCode  string `json:"bookCode"`
	Chapters  []int  `json:"chapters"`
	Completed bool   `json:"completed"`
}

func (h *Handler) ListPlans(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	plans, err := h.repo.ListPlans(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list bible plans")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, listPlansResponse{Items: plans})
}

func (h *Handler) CreatePlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req createPlanRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len(req.Name) > 100 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "name must be between 1 and 100 characters")
		return
	}
	if !IsValidPlanType(req.PlanType) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid planType")
		return
	}

	plan, err := h.repo.CreatePlan(r.Context(), uid, req.Name, req.PlanType)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create bible plan")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusCreated, plan)
}

func (h *Handler) ToggleChapters(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	planID := strings.TrimSpace(r.PathValue("planId"))
	if planID == "" {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "missing planId")
		return
	}

	var req toggleChaptersRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid JSON payload")
		return
	}

	req.BookCode = strings.TrimSpace(req.BookCode)
	if len(req.Chapters) == 0 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "chapters must not be empty")
		return
	}

	plan, err := h.repo.ToggleChapters(r.Context(), uid, planID, req.BookCode, req.Chapters, req.Completed)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidChapter):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, ErrPlanNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible plan not found")
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to update chapters")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, plan)
}
