package users

import (
	"errors"
	"net/http"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

type Handler struct {
	booksRepo books.Repository
	bibleRepo bible.Repository
}

func NewHandler(booksRepo books.Repository, bibleRepo bible.Repository) *Handler {
	return &Handler{
		booksRepo: booksRepo,
		bibleRepo: bibleRepo,
	}
}

type UserProfile struct {
	UID         string `json:"uid"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Timezone    string `json:"timezone"`
}

type DashboardSummary struct {
	Books     books.Summary `json:"books"`
	Bible     bible.Summary `json:"bible"`
	UpdatedAt time.Time     `json:"updatedAt"`
}

func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	timezone, err := h.bibleRepo.UserTimezone(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load timezone")
		return
	}
	writeProfile(w, uid, timezone)
}

func (h *Handler) UpdateTimezone(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	var input struct {
		Timezone string `json:"timezone"`
	}
	if !httpapi.DecodeJSON(w, r, &input) {
		return
	}
	if err := h.bibleRepo.SetUserTimezone(r.Context(), uid, input.Timezone); err != nil {
		if errors.Is(err, bible.ErrInvalidTimezone) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "timezone must be a valid IANA timezone")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to save timezone")
		return
	}
	writeProfile(w, uid, input.Timezone)
}

func writeProfile(w http.ResponseWriter, uid, timezone string) {
	_ = httpapi.WriteJSON(w, http.StatusOK, UserProfile{
		UID:         uid,
		Email:       uid + "@local.bookself.dev",
		DisplayName: "Bookself User",
		Timezone:    timezone,
	})
}

func (h *Handler) DashboardSummary(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	booksSummary, err := h.booksRepo.Summary(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load books summary")
		return
	}

	bibleSummary, err := h.bibleRepo.ActiveSummary(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load bible summary")
		return
	}

	_ = httpapi.WriteJSON(w, http.StatusOK, DashboardSummary{
		Books:     booksSummary,
		Bible:     bibleSummary,
		UpdatedAt: time.Now().UTC(),
	})
}
