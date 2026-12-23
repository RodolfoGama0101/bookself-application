package bible

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

const maxToggleChaptersBatch = 150

type Handler struct {
	repo Repository
}

func NewHandler(repo Repository) *Handler {
	return &Handler{repo: repo}
}

type listPlansResponse struct {
	Items        []Plan  `json:"items"`
	ActivePlanID *string `json:"activePlanId"`
}

type setActivePlanRequest struct {
	PlanID string `json:"planId"`
}

type createPlanRequest struct {
	Name     string        `json:"name"`
	PlanType PlanType      `json:"planType"`
	Schedule *PlanSchedule `json:"schedule"`
}

type updatePlanRequest struct {
	Name     *string       `json:"name"`
	Status   *PlanStatus   `json:"status"`
	Schedule *PlanSchedule `json:"schedule"`
}

type toggleChaptersRequest struct {
	BookCode  string `json:"bookCode"`
	Chapters  []int  `json:"chapters"`
	Completed bool   `json:"completed"`
}

type toggleChaptersBatchRequest struct {
	Items     []ChapterBatchItem `json:"items"`
	Completed bool               `json:"completed"`
}

func (h *Handler) ListPlans(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	var (
		plans          []Plan
		plansErr       error
		storedActiveID *string
		activeErr      error
		wg             sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		plans, plansErr = h.repo.ListPlans(ctx, uid)
		if plansErr != nil {
			cancel()
		}
	}()
	go func() {
		defer wg.Done()
		storedActiveID, activeErr = h.repo.GetActivePlanID(ctx, uid)
		if activeErr != nil {
			cancel()
		}
	}()
	wg.Wait()

	if plansErr != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list bible plans")
		return
	}
	if activeErr != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to resolve active bible plan")
		return
	}

	activePlanID := ResolveActivePlanID(plans, storedActiveID)
	_ = httpapi.WriteJSON(w, http.StatusOK, listPlansResponse{
		Items:        plans,
		ActivePlanID: activePlanID,
	})
}

func (h *Handler) GetPlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	planID := strings.TrimSpace(r.PathValue("planId"))
	if !httpapi.ValidateResourceID(planID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid planId")
		return
	}
	plan, err := h.repo.GetPlan(r.Context(), uid, planID)
	if errors.Is(err, ErrPlanNotFound) {
		httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible plan not found")
		return
	}
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to fetch bible plan")
		return
	}
	if err := httpapi.WriteJSON(w, http.StatusOK, plan); err != nil {
		slog.ErrorContext(r.Context(), "write bible plan response", "error", err)
	}
}

func (h *Handler) SetActivePlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req setActivePlanRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	planID := strings.TrimSpace(req.PlanID)
	if !httpapi.ValidateResourceID(planID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid planId")
		return
	}

	summary, err := h.repo.SetActivePlan(r.Context(), uid, planID)
	if err != nil {
		switch {
		case errors.Is(err, ErrPlanNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible plan not found")
		case errors.Is(err, ErrPlanArchived):
			httpapi.WriteError(w, http.StatusConflict, "conflict", "archived bible plan cannot be set as active")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to set active bible plan")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, summary)
}

func (h *Handler) CreatePlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req createPlanRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || utf8.RuneCountInString(req.Name) > 100 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "name must be between 1 and 100 characters")
		return
	}
	if !IsValidPlanType(req.PlanType) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid planType")
		return
	}

	normalizedSchedule, err := ValidateAndNormalizeSchedule(req.Schedule)
	if err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		return
	}

	plan, err := h.repo.CreatePlan(r.Context(), uid, req.Name, req.PlanType, normalizedSchedule)
	if err != nil {
		if errors.Is(err, idempotency.ErrConflict) {
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create bible plan")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusCreated, plan)
}

func (h *Handler) UpdatePlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	planID := strings.TrimSpace(r.PathValue("planId"))
	if !httpapi.ValidateResourceID(planID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid planId")
		return
	}

	var req updatePlanRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	if req.Name == nil && req.Status == nil && req.Schedule == nil {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "provide at least one field to update")
		return
	}

	var trimmedName *string
	if req.Name != nil {
		val := strings.TrimSpace(*req.Name)
		if val == "" || utf8.RuneCountInString(val) > 100 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "name must be between 1 and 100 characters")
			return
		}
		trimmedName = &val
	}

	if req.Status != nil && *req.Status != PlanStatusActive && *req.Status != PlanStatusArchived {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "status must be active or archived")
		return
	}

	normalizedSchedule, err := ValidateAndNormalizeSchedule(req.Schedule)
	if err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		return
	}

	plan, err := h.repo.UpdatePlan(r.Context(), uid, planID, trimmedName, req.Status, normalizedSchedule)
	if err != nil {
		switch {
		case errors.Is(err, ErrPlanNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible plan not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to update bible plan")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, plan)
}

func (h *Handler) DeletePlan(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	planID := strings.TrimSpace(r.PathValue("planId"))
	if !httpapi.ValidateResourceID(planID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid planId")
		return
	}

	if err := h.repo.DeletePlan(r.Context(), uid, planID); err != nil {
		switch {
		case errors.Is(err, ErrPlanNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible plan not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to delete bible plan")
		}
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) ToggleChapters(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	planID := strings.TrimSpace(r.PathValue("planId"))
	if !httpapi.ValidateResourceID(planID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid planId")
		return
	}

	var req toggleChaptersRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	req.BookCode = strings.TrimSpace(req.BookCode)
	bookCodeLen := utf8.RuneCountInString(req.BookCode)
	if bookCodeLen < 2 || bookCodeLen > 5 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "bookCode must be between 2 and 5 characters")
		return
	}
	if len(req.Chapters) == 0 || len(req.Chapters) > maxToggleChaptersBatch {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "chapters must contain between 1 and 150 items")
		return
	}

	plan, err := h.repo.ToggleChapters(r.Context(), uid, planID, req.BookCode, req.Chapters, req.Completed)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidChapter):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, ErrPlanNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible plan not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			slog.ErrorContext(r.Context(), "toggle bible chapters failed", "plan_id", planID, "book_code", req.BookCode, "completed", req.Completed, "chapters_count", len(req.Chapters), "error", err)
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to update chapters")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, plan)
}

func (h *Handler) ToggleChaptersBatch(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	planID := strings.TrimSpace(r.PathValue("planId"))
	if !httpapi.ValidateResourceID(planID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid planId")
		return
	}

	var req toggleChaptersBatchRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	if len(req.Items) == 0 || len(req.Items) > maxBatchItems {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "items must contain between 1 and 66 entries")
		return
	}

	totalChapters := 0
	normalized := make([]ChapterBatchItem, 0, len(req.Items))
	for _, item := range req.Items {
		code := strings.TrimSpace(item.BookCode)
		codeLen := utf8.RuneCountInString(code)
		if codeLen < 2 || codeLen > 5 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "bookCode must be between 2 and 5 characters")
			return
		}
		if len(item.Chapters) == 0 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "each batch item must contain at least 1 chapter")
			return
		}
		totalChapters += len(item.Chapters)
		if totalChapters > maxToggleChaptersBatch {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "total chapters in batch must not exceed 150")
			return
		}
		normalized = append(normalized, ChapterBatchItem{
			BookCode: code,
			Chapters: item.Chapters,
		})
	}

	plan, err := h.repo.ToggleChaptersBatch(r.Context(), uid, planID, normalized, req.Completed)
	if err != nil {
		switch {
		case errors.Is(err, ErrInvalidChapter):
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		case errors.Is(err, ErrPlanNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible plan not found")
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		default:
			slog.ErrorContext(r.Context(), "toggle bible chapters batch failed", "plan_id", planID, "completed", req.Completed, "items_count", len(normalized), "chapters_count", totalChapters, "error", err)
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to update chapters batch")
		}
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, plan)
}

func (h *Handler) GetActivity(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	planID := strings.TrimSpace(r.PathValue("planId"))
	if !httpapi.ValidateResourceID(planID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "bad_request", "invalid planId")
		return
	}

	month := strings.TrimSpace(r.URL.Query().Get("month"))
	if month != "" {
		if _, err := time.Parse("2006-01", month); err != nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "month must be in YYYY-MM format")
			return
		}
	}

	activity, err := h.repo.GetActivity(r.Context(), uid, planID, month)
	if err != nil {
		if errors.Is(err, ErrPlanNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "bible plan not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load bible activity")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, activity)
}
