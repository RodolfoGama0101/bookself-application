package users

import (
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

	_ = httpapi.WriteJSON(w, http.StatusOK, UserProfile{
		UID:         uid,
		Email:       uid + "@local.bookself.dev",
		DisplayName: "Bookself User",
		Timezone:    "America/Sao_Paulo",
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
