package rankings

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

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

type listResponse struct {
	Items []Summary `json:"items"`
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	mediaType := catalog.MediaType(strings.TrimSpace(r.URL.Query().Get("mediaType")))
	if !IsValidMediaType(mediaType) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "mediaType deve ser book ou movie.")
		return
	}

	items, err := h.repo.List(r.Context(), uid, mediaType)
	if err != nil {
		writeDomainError(w, err)
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, listResponse{Items: items})
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	rankingID := strings.TrimSpace(r.PathValue("rankingId"))
	rk, err := h.repo.Get(r.Context(), uid, rankingID)
	if err != nil {
		writeDomainError(w, err)
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, rk)
}

type addEntryRequest struct {
	MediaItemID string `json:"mediaItemId"`
	Position    *int   `json:"position"`
	Note        string `json:"note"`
	SourceYear  *int   `json:"sourceYear"`
}

func (h *Handler) AddEntry(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	rankingID := strings.TrimSpace(r.PathValue("rankingId"))
	var req addEntryRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}
	if !httpapi.ValidateResourceID(req.MediaItemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "mediaItemId inválido.")
		return
	}
	rk, err := h.repo.AddEntry(r.Context(), uid, rankingID, AddEntryInput{
		MediaItemID: req.MediaItemID,
		Position:    req.Position,
		Note:        req.Note,
		SourceYear:  req.SourceYear,
	})
	if err != nil {
		writeDomainError(w, err)
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, rk)
}

type updateEntryRequest struct {
	Position *int                     `json:"position"`
	Note     httpapi.Optional[string] `json:"note"`
}

func (h *Handler) UpdateEntry(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	rankingID := strings.TrimSpace(r.PathValue("rankingId"))
	mediaItemID := strings.TrimSpace(r.PathValue("mediaItemId"))
	if !httpapi.ValidateResourceID(mediaItemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "mediaItemId inválido.")
		return
	}
	var req updateEntryRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}
	rk, err := h.repo.UpdateEntry(r.Context(), uid, rankingID, mediaItemID, UpdateEntryInput{
		Position: req.Position,
		NoteSet:  req.Note.Set,
		Note:     req.Note.Value,
	})
	if err != nil {
		writeDomainError(w, err)
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, rk)
}

func (h *Handler) RemoveEntry(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	rankingID := strings.TrimSpace(r.PathValue("rankingId"))
	mediaItemID := strings.TrimSpace(r.PathValue("mediaItemId"))
	if !httpapi.ValidateResourceID(mediaItemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "mediaItemId inválido.")
		return
	}
	rk, err := h.repo.RemoveEntry(r.Context(), uid, rankingID, mediaItemID)
	if err != nil {
		writeDomainError(w, err)
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, rk)
}

type reorderRequest struct {
	OrderedMediaItemIDs []string `json:"orderedMediaItemIds"`
}

func (h *Handler) Reorder(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	rankingID := strings.TrimSpace(r.PathValue("rankingId"))
	var req reorderRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}
	rk, err := h.repo.Reorder(r.Context(), uid, rankingID, ReorderInput{
		OrderedMediaItemIDs: req.OrderedMediaItemIDs,
	})
	if err != nil {
		writeDomainError(w, err)
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, rk)
}

type promoteRequest struct {
	MediaItemID string          `json:"mediaItemId"`
	SourceYear  int             `json:"sourceYear"`
	Position    *int            `json:"position"`
	Note        json.RawMessage `json:"note"`
}

func (h *Handler) PromoteToAllTime(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	mediaType := catalog.MediaType(strings.TrimSpace(r.PathValue("mediaType")))
	var req promoteRequest
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}
	if !httpapi.ValidateResourceID(req.MediaItemID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "mediaItemId inválido.")
		return
	}
	input := PromoteInput{
		MediaItemID: req.MediaItemID,
		SourceYear:  req.SourceYear,
		Position:    req.Position,
	}
	if len(req.Note) > 0 && string(req.Note) != "null" {
		var note string
		if err := json.Unmarshal(req.Note, &note); err != nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "note deve ser texto.")
			return
		}
		input.NoteSet = true
		input.Note = note
	}
	rk, err := h.repo.PromoteToAllTime(r.Context(), uid, mediaType, input)
	if err != nil {
		writeDomainError(w, err)
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, rk)
}

func writeDomainError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrInvalidRankingID),
		errors.Is(err, ErrInvalidMediaType),
		errors.Is(err, ErrInvalidYear),
		errors.Is(err, ErrInvalidNote),
		errors.Is(err, ErrItemTypeMismatch):
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
	case errors.Is(err, ErrItemNotFound),
		errors.Is(err, ErrEntryNotFound):
		httpapi.WriteError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, ErrItemNotCompleted):
		httpapi.WriteError(w, http.StatusConflict, "item_not_completed", "Apenas itens concluídos podem entrar no ranking.")
	case errors.Is(err, ErrAlreadyRanked):
		httpapi.WriteError(w, http.StatusConflict, "already_ranked", "Este item já está neste ranking.")
	case errors.Is(err, ErrInvalidOrder):
		httpapi.WriteError(w, http.StatusConflict, "invalid_order", "A ordem enviada não corresponde aos itens atuais do ranking.")
	case errors.Is(err, ErrRankingLimitExceeded):
		httpapi.WriteError(w, http.StatusConflict, "limit_exceeded", "Este ranking atingiu o limite máximo de itens.")
	case errors.Is(err, idempotency.ErrConflict):
		httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
	default:
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "Erro interno ao processar ranking.")
	}
}
