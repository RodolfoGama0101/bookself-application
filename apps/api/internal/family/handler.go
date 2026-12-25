package family

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

type SummaryReader interface {
	ReadFamilySummary(ctx context.Context, uid string) (RawSummary, error)
}

type ItemsReader interface {
	ListBooks(ctx context.Context, uid string, status *catalog.MediaStatus, limit int, cursor string) (ListItemsResult, error)
	ListMedia(ctx context.Context, uid string, mediaType catalog.MediaType, status *catalog.MediaStatus, limit int, cursor string) (ListItemsResult, error)
}

type DisplayNameReader interface {
	ResolveDisplayName(ctx context.Context, identity httpapi.AuthIdentity) string
}

type HandlerDeps struct {
	Repo          Repository
	SummaryReader SummaryReader
	ItemsReader   ItemsReader
	NameReader    DisplayNameReader
}

type Handler struct {
	repo          Repository
	summaryReader SummaryReader
	itemsReader   ItemsReader
	nameReader    DisplayNameReader
}

func NewHandler(deps HandlerDeps) *Handler {
	return &Handler{
		repo:          deps.Repo,
		summaryReader: deps.SummaryReader,
		itemsReader:   deps.ItemsReader,
		nameReader:    deps.NameReader,
	}
}

func (h *Handler) displayName(ctx context.Context, identity httpapi.AuthIdentity) string {
	if h.nameReader != nil {
		if name := strings.TrimSpace(h.nameReader.ResolveDisplayName(ctx, identity)); name != "" {
			return NormalizeDisplayName(name)
		}
	}
	return NormalizeDisplayName(identity.DisplayName)
}

type listMembersResponse struct {
	Items []Member `json:"items"`
}

type listInvitesResponse struct {
	Items []Invite `json:"items"`
}

func (h *Handler) ListMembers(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	items, err := h.repo.ListMembers(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list family members")
		return
	}
	if items == nil {
		items = []Member{}
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, listMembersResponse{Items: items})
}

func (h *Handler) UpdateMember(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	memberUID := strings.TrimSpace(r.PathValue("memberUid"))
	if !httpapi.ValidateResourceID(memberUID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid memberUid")
		return
	}

	var req struct {
		Relationship      *Relationship            `json:"relationship"`
		RelationshipLabel httpapi.Optional[string] `json:"relationshipLabel"`
		Visibility        *Visibility              `json:"visibility"`
	}
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}
	if req.Relationship == nil && !req.RelationshipLabel.Set && req.Visibility == nil {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "at least one field must be provided")
		return
	}

	var input UpdateMemberInput
	if req.Relationship != nil {
		rel := Relationship(strings.TrimSpace(string(*req.Relationship)))
		if !IsValidRelationship(rel) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid relationship")
			return
		}
		input.Relationship = &rel
	}
	if req.RelationshipLabel.Set {
		label, err := ValidateRelationshipLabel(req.RelationshipLabel.Value)
		if err != nil {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
			return
		}
		input.RelationshipLabel = httpapi.Optional[string]{Set: true, Value: label}
	}
	if req.Visibility != nil {
		input.Visibility = req.Visibility
	}

	updated, err := h.repo.UpdateMember(r.Context(), uid, memberUID, input)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "family member not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to update family member")
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, updated)
}

func (h *Handler) RemoveMember(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	memberUID := strings.TrimSpace(r.PathValue("memberUid"))
	if !httpapi.ValidateResourceID(memberUID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid memberUid")
		return
	}

	if err := h.repo.RemoveMember(r.Context(), uid, memberUID); err != nil {
		if errors.Is(err, ErrNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "family member not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to remove family member")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) GetMemberOverview(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	memberUID := strings.TrimSpace(r.PathValue("memberUid"))
	if !httpapi.ValidateResourceID(memberUID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid memberUid")
		return
	}

	member, err := h.repo.GetMember(r.Context(), uid, memberUID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "family member not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load family member")
		return
	}

	var raw RawSummary
	if h.summaryReader != nil {
		raw, err = h.summaryReader.ReadFamilySummary(r.Context(), memberUID)
		if err != nil {
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load member summary")
			return
		}
	}

	overview := BuildMemberOverview(member, raw)
	_ = httpapi.WriteJSON(w, http.StatusOK, overview)
}

func (h *Handler) ListMemberItems(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	memberUID := strings.TrimSpace(r.PathValue("memberUid"))
	if !httpapi.ValidateResourceID(memberUID, 128) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid memberUid")
		return
	}

	query := r.URL.Query()
	mediaType := catalog.MediaType(strings.TrimSpace(query.Get("type")))
	if mediaType != catalog.MediaTypeBook && mediaType != catalog.MediaTypeMovie && mediaType != catalog.MediaTypeSeries {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "type must be book, movie or series")
		return
	}

	var statusFilter *catalog.MediaStatus
	if rawStatus := strings.TrimSpace(query.Get("status")); rawStatus != "" {
		st := catalog.MediaStatus(rawStatus)
		if !catalog.IsValidStatus(st) {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid status")
			return
		}
		statusFilter = &st
	}

	limit := 20
	if rawLimit := strings.TrimSpace(query.Get("limit")); rawLimit != "" {
		parsed, err := strconv.Atoi(rawLimit)
		if err != nil || parsed < 1 || parsed > 50 {
			httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "limit must be between 1 and 50")
			return
		}
		limit = parsed
	}

	cursor := strings.TrimSpace(query.Get("cursor"))
	if utf8.RuneCountInString(cursor) > 256 {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "cursor cannot exceed 256 characters")
		return
	}

	member, err := h.repo.GetMember(r.Context(), uid, memberUID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "family member not found")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load family member")
		return
	}

	if !member.TheirVisibility.AllowsMediaType(mediaType) {
		httpapi.WriteError(w, http.StatusForbidden, "visibility_restricted", ErrVisibilityRestricted.Error())
		return
	}

	if h.itemsReader == nil {
		_ = httpapi.WriteJSON(w, http.StatusOK, ListItemsResult{Items: []SharedMediaItem{}})
		return
	}

	var result ListItemsResult
	if mediaType == catalog.MediaTypeBook {
		result, err = h.itemsReader.ListBooks(r.Context(), memberUID, statusFilter, limit, cursor)
	} else {
		result, err = h.itemsReader.ListMedia(r.Context(), memberUID, mediaType, statusFilter, limit, cursor)
	}
	if err != nil {
		if errors.Is(err, ErrInvalidCursor) {
			httpapi.WriteError(w, http.StatusBadRequest, "invalid_cursor", "invalid or mismatched cursor")
			return
		}
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list shared items")
		return
	}
	if result.Items == nil {
		result.Items = []SharedMediaItem{}
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, result)
}

func (h *Handler) ListInvites(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	items, err := h.repo.ListInvites(r.Context(), uid)
	if err != nil {
		httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to list family invites")
		return
	}
	if items == nil {
		items = []Invite{}
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, listInvitesResponse{Items: items})
}

func (h *Handler) CreateInvite(w http.ResponseWriter, r *http.Request) {
	identity, ok := httpapi.AuthIdentityFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}

	var req struct {
		Relationship      Relationship `json:"relationship"`
		RelationshipLabel *string      `json:"relationshipLabel"`
		Visibility        Visibility   `json:"visibility"`
		Note              string       `json:"note"`
	}
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}

	rel := Relationship(strings.TrimSpace(string(req.Relationship)))
	if !IsValidRelationship(rel) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid relationship")
		return
	}
	label, err := ValidateRelationshipLabel(req.RelationshipLabel)
	if err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		return
	}
	note, err := ValidateInviteNote(req.Note)
	if err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		return
	}

	invite, err := h.repo.CreateInvite(r.Context(), identity.UID, CreateInviteInput{
		InviterDisplayName: h.displayName(r.Context(), identity),
		Relationship:       rel,
		RelationshipLabel:  label,
		Visibility:         req.Visibility,
		Note:               note,
	})
	if err != nil {
		switch {
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		case errors.Is(err, ErrInviteLimitReached):
			httpapi.WriteError(w, http.StatusConflict, "invite_limit_reached", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to create family invite")
		}
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusCreated, invite)
}

func (h *Handler) RevokeInvite(w http.ResponseWriter, r *http.Request) {
	uid, ok := httpapi.UserIDFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	code := strings.TrimSpace(r.PathValue("code"))
	if !httpapi.ValidateResourceID(code, 64) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid invite code")
		return
	}

	if err := h.repo.RevokeInvite(r.Context(), uid, code); err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "family invite not found")
		case errors.Is(err, ErrInviteAlreadyHandled):
			httpapi.WriteError(w, http.StatusConflict, "invite_already_handled", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to revoke family invite")
		}
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) PreviewInvite(w http.ResponseWriter, r *http.Request) {
	if _, ok := httpapi.UserIDFromContext(r.Context()); !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	code := strings.TrimSpace(r.PathValue("code"))
	if !httpapi.ValidateResourceID(code, 64) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid invite code")
		return
	}

	preview, err := h.repo.PreviewInvite(r.Context(), code)
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "family invite not found")
		case errors.Is(err, ErrInviteUnavailable):
			httpapi.WriteError(w, http.StatusGone, "invite_unavailable", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to load invite preview")
		}
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, preview)
}

func (h *Handler) AcceptInvite(w http.ResponseWriter, r *http.Request) {
	identity, ok := httpapi.AuthIdentityFromContext(r.Context())
	if !ok {
		httpapi.WriteError(w, http.StatusUnauthorized, "unauthorized", "missing authenticated user")
		return
	}
	code := strings.TrimSpace(r.PathValue("code"))
	if !httpapi.ValidateResourceID(code, 64) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid invite code")
		return
	}

	var req struct {
		Relationship      Relationship `json:"relationship"`
		RelationshipLabel *string      `json:"relationshipLabel"`
		Visibility        Visibility   `json:"visibility"`
	}
	if !httpapi.DecodeJSON(w, r, &req) {
		return
	}
	rel := Relationship(strings.TrimSpace(string(req.Relationship)))
	if !IsValidRelationship(rel) {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", "invalid relationship")
		return
	}
	label, err := ValidateRelationshipLabel(req.RelationshipLabel)
	if err != nil {
		httpapi.WriteError(w, http.StatusBadRequest, "validation_error", err.Error())
		return
	}

	member, err := h.repo.AcceptInvite(r.Context(), identity.UID, code, AcceptInviteInput{
		AccepterDisplayName: h.displayName(r.Context(), identity),
		Relationship:        rel,
		RelationshipLabel:   label,
		Visibility:          req.Visibility,
	})
	if err != nil {
		switch {
		case errors.Is(err, idempotency.ErrConflict):
			httpapi.WriteError(w, http.StatusConflict, "idempotency_conflict", err.Error())
		case errors.Is(err, ErrNotFound):
			httpapi.WriteError(w, http.StatusNotFound, "not_found", "family invite not found")
		case errors.Is(err, ErrInviteUnavailable):
			httpapi.WriteError(w, http.StatusGone, "invite_unavailable", err.Error())
		case errors.Is(err, ErrCannotAcceptOwnInvite):
			httpapi.WriteError(w, http.StatusConflict, "cannot_accept_own_invite", err.Error())
		case errors.Is(err, ErrAlreadyConnected):
			httpapi.WriteError(w, http.StatusConflict, "already_connected", err.Error())
		case errors.Is(err, ErrMemberLimitReached):
			httpapi.WriteError(w, http.StatusConflict, "member_limit_reached", err.Error())
		default:
			httpapi.WriteError(w, http.StatusInternalServerError, "internal_error", "failed to accept family invite")
		}
		return
	}
	_ = httpapi.WriteJSON(w, http.StatusOK, member)
}
