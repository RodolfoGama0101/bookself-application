package family

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
)

type CreateInviteInput struct {
	InviterDisplayName string
	Relationship       Relationship
	RelationshipLabel  *string
	Visibility         Visibility
	Note               string
}

type AcceptInviteInput struct {
	AccepterDisplayName string
	Relationship        Relationship
	RelationshipLabel   *string
	Visibility          Visibility
}

type UpdateMemberInput struct {
	Relationship      *Relationship
	RelationshipLabel httpapi.Optional[string]
	Visibility        *Visibility
}

type Repository interface {
	ListMembers(ctx context.Context, uid string) ([]Member, error)
	GetMember(ctx context.Context, uid, memberUID string) (Member, error)
	UpdateMember(ctx context.Context, uid, memberUID string, input UpdateMemberInput) (Member, error)
	RemoveMember(ctx context.Context, uid, memberUID string) error
	ListInvites(ctx context.Context, uid string) ([]Invite, error)
	CreateInvite(ctx context.Context, uid string, input CreateInviteInput) (Invite, error)
	RevokeInvite(ctx context.Context, uid, code string) error
	PreviewInvite(ctx context.Context, code string) (InvitePreview, error)
	AcceptInvite(ctx context.Context, uid, code string, input AcceptInviteInput) (Member, error)
}

type storedInvite struct {
	Code               string       `json:"code"`
	InviterUID         string       `json:"inviterUid"`
	InviterDisplayName string       `json:"inviterDisplayName"`
	Relationship       Relationship `json:"relationship"`
	RelationshipLabel  *string      `json:"relationshipLabel"`
	Visibility         Visibility   `json:"visibility"`
	Note               string       `json:"note"`
	Status             InviteStatus `json:"status"`
	CreatedAt          time.Time    `json:"createdAt"`
	ExpiresAt          time.Time    `json:"expiresAt"`
	AcceptedByUID      *string      `json:"acceptedByUid,omitempty"`
	AcceptedAt         *time.Time   `json:"acceptedAt,omitempty"`
}

func (s storedInvite) toInvite(now time.Time) Invite {
	return Invite{
		Code:              s.Code,
		Status:            resolveInviteStatus(s.Status, s.ExpiresAt, now),
		Relationship:      s.Relationship,
		RelationshipLabel: cloneStringPtr(s.RelationshipLabel),
		Visibility:        s.Visibility,
		Note:              s.Note,
		CreatedAt:         s.CreatedAt,
		ExpiresAt:         s.ExpiresAt,
		AcceptedAt:        cloneTimePtr(s.AcceptedAt),
	}
}

type Snapshot struct {
	Invites map[string]storedInvite      `json:"invites,omitempty"`
	Members map[string]map[string]Member `json:"members,omitempty"`
}

type MemoryRepository struct {
	mu       sync.RWMutex
	invites  map[string]storedInvite
	members  map[string]map[string]Member
	idemp    *idempotency.MemoryStore
	onChange func()
	now      func() time.Time
}

func NewMemoryRepository() *MemoryRepository {
	return &MemoryRepository{
		invites: make(map[string]storedInvite),
		members: make(map[string]map[string]Member),
		idemp:   idempotency.NewMemoryStore(),
		now:     func() time.Time { return time.Now().UTC().Truncate(time.Microsecond) },
	}
}

func (r *MemoryRepository) SetOnChange(fn func()) {
	r.mu.Lock()
	r.onChange = fn
	r.mu.Unlock()
}

func (r *MemoryRepository) notifyChange() {
	r.mu.RLock()
	fn := r.onChange
	r.mu.RUnlock()
	if fn != nil {
		fn()
	}
}

func (r *MemoryRepository) Export() Snapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	invCopy := make(map[string]storedInvite, len(r.invites))
	for k, v := range r.invites {
		v.RelationshipLabel = cloneStringPtr(v.RelationshipLabel)
		v.AcceptedByUID = cloneStringPtr(v.AcceptedByUID)
		v.AcceptedAt = cloneTimePtr(v.AcceptedAt)
		invCopy[k] = v
	}
	memCopy := make(map[string]map[string]Member, len(r.members))
	for uid, inner := range r.members {
		innerCopy := make(map[string]Member, len(inner))
		for muid, m := range inner {
			m.RelationshipLabel = cloneStringPtr(m.RelationshipLabel)
			innerCopy[muid] = m
		}
		memCopy[uid] = innerCopy
	}
	return Snapshot{Invites: invCopy, Members: memCopy}
}

func (r *MemoryRepository) Import(snap Snapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	r.invites = make(map[string]storedInvite, len(snap.Invites))
	for k, v := range snap.Invites {
		v.RelationshipLabel = cloneStringPtr(v.RelationshipLabel)
		v.AcceptedByUID = cloneStringPtr(v.AcceptedByUID)
		v.AcceptedAt = cloneTimePtr(v.AcceptedAt)
		r.invites[k] = v
	}
	r.members = make(map[string]map[string]Member, len(snap.Members))
	for uid, inner := range snap.Members {
		innerCopy := make(map[string]Member, len(inner))
		for muid, m := range inner {
			m.RelationshipLabel = cloneStringPtr(m.RelationshipLabel)
			innerCopy[muid] = m
		}
		r.members[uid] = innerCopy
	}
}

func (r *MemoryRepository) PurgeUser(uid string) int {
	r.mu.Lock()
	deleted := 0
	if inner, ok := r.members[uid]; ok {
		for memberUID := range inner {
			if peer, peerOK := r.members[memberUID]; peerOK {
				delete(peer, uid)
			}
			deleted++
		}
		delete(r.members, uid)
	}
	for code, inv := range r.invites {
		if inv.InviterUID == uid {
			delete(r.invites, code)
			deleted++
		}
	}
	r.mu.Unlock()
	if r.idemp != nil {
		r.idemp.PurgeUser(uid)
	}
	if deleted > 0 {
		r.notifyChange()
	}
	return deleted
}

func (r *MemoryRepository) ListMembers(_ context.Context, uid string) ([]Member, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	inner := r.members[uid]
	out := make([]Member, 0, len(inner))
	for _, m := range inner {
		m.RelationshipLabel = cloneStringPtr(m.RelationshipLabel)
		out = append(out, m)
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].ConnectedAt.Equal(out[j].ConnectedAt) {
			return out[i].ConnectedAt.After(out[j].ConnectedAt)
		}
		return out[i].MemberUID < out[j].MemberUID
	})
	return out, nil
}

func (r *MemoryRepository) GetMember(_ context.Context, uid, memberUID string) (Member, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	m, ok := r.members[uid][memberUID]
	if !ok {
		return Member{}, ErrNotFound
	}
	m.RelationshipLabel = cloneStringPtr(m.RelationshipLabel)
	return m, nil
}

func (r *MemoryRepository) UpdateMember(_ context.Context, uid, memberUID string, input UpdateMemberInput) (Member, error) {
	r.mu.Lock()
	mine, ok := r.members[uid][memberUID]
	if !ok {
		r.mu.Unlock()
		return Member{}, ErrNotFound
	}

	now := r.now()
	if input.Relationship != nil {
		mine.Relationship = *input.Relationship
	}
	if input.RelationshipLabel.Set {
		mine.RelationshipLabel = cloneStringPtr(input.RelationshipLabel.Value)
	}
	if input.Visibility != nil {
		mine.MyVisibility = *input.Visibility
		if peer, peerOK := r.members[memberUID][uid]; peerOK {
			peer.TheirVisibility = *input.Visibility
			peer.UpdatedAt = now
			r.members[memberUID][uid] = peer
		}
	}
	mine.UpdatedAt = now
	r.members[uid][memberUID] = mine
	out := mine
	out.RelationshipLabel = cloneStringPtr(mine.RelationshipLabel)
	r.mu.Unlock()

	r.notifyChange()
	return out, nil
}

func (r *MemoryRepository) RemoveMember(_ context.Context, uid, memberUID string) error {
	r.mu.Lock()
	inner, ok := r.members[uid]
	if !ok {
		r.mu.Unlock()
		return ErrNotFound
	}
	if _, exists := inner[memberUID]; !exists {
		r.mu.Unlock()
		return ErrNotFound
	}
	delete(inner, memberUID)
	if peer, peerOK := r.members[memberUID]; peerOK {
		delete(peer, uid)
	}
	r.mu.Unlock()

	r.notifyChange()
	return nil
}

func (r *MemoryRepository) ListInvites(_ context.Context, uid string) ([]Invite, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	now := r.now()
	out := make([]Invite, 0)
	for _, inv := range r.invites {
		if inv.InviterUID != uid {
			continue
		}
		out = append(out, inv.toInvite(now))
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].CreatedAt.After(out[j].CreatedAt)
		}
		return out[i].Code < out[j].Code
	})
	return out, nil
}

func (r *MemoryRepository) CreateInvite(ctx context.Context, uid string, input CreateInviteInput) (Invite, error) {
	op := "family.createInvite"
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return Invite{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return Invite{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Invite](rec)
		}
	}

	now := r.now()
	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Invite{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Invite](rec)
		}
	}

	pendingCount := 0
	for _, inv := range r.invites {
		if inv.InviterUID == uid && resolveInviteStatus(inv.Status, inv.ExpiresAt, now) == InviteStatusPending {
			pendingCount++
		}
	}
	if pendingCount >= MaxPendingInvitesPerUser {
		r.mu.Unlock()
		return Invite{}, ErrInviteLimitReached
	}

	code, err := GenerateInviteCode()
	if err != nil {
		r.mu.Unlock()
		return Invite{}, err
	}
	for {
		if _, exists := r.invites[code]; !exists {
			break
		}
		code, err = GenerateInviteCode()
		if err != nil {
			r.mu.Unlock()
			return Invite{}, err
		}
	}

	stored := storedInvite{
		Code:               code,
		InviterUID:         uid,
		InviterDisplayName: NormalizeDisplayName(input.InviterDisplayName),
		Relationship:       input.Relationship,
		RelationshipLabel:  cloneStringPtr(input.RelationshipLabel),
		Visibility:         input.Visibility,
		Note:               strings.TrimSpace(input.Note),
		Status:             InviteStatusPending,
		CreatedAt:          now,
		ExpiresAt:          now.Add(InviteTTL),
	}
	r.invites[code] = stored
	out := stored.toInvite(now)

	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, code, out, now); err != nil {
			r.mu.Unlock()
			return Invite{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return out, nil
}

func (r *MemoryRepository) RevokeInvite(_ context.Context, uid, code string) error {
	r.mu.Lock()
	inv, ok := r.invites[code]
	if !ok || inv.InviterUID != uid {
		r.mu.Unlock()
		return ErrNotFound
	}
	now := r.now()
	if resolveInviteStatus(inv.Status, inv.ExpiresAt, now) != InviteStatusPending {
		r.mu.Unlock()
		return ErrInviteAlreadyHandled
	}
	inv.Status = InviteStatusRevoked
	r.invites[code] = inv
	r.mu.Unlock()

	r.notifyChange()
	return nil
}

func (r *MemoryRepository) PreviewInvite(_ context.Context, code string) (InvitePreview, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	inv, ok := r.invites[code]
	if !ok {
		return InvitePreview{}, ErrNotFound
	}
	now := r.now()
	if resolveInviteStatus(inv.Status, inv.ExpiresAt, now) != InviteStatusPending {
		return InvitePreview{}, ErrInviteUnavailable
	}
	return InvitePreview{
		Code:                     inv.Code,
		InviterDisplayName:       NormalizeDisplayName(inv.InviterDisplayName),
		InviterRelationship:      inv.Relationship,
		InviterRelationshipLabel: cloneStringPtr(inv.RelationshipLabel),
		SuggestedRelationship:    ReciprocalRelationship(inv.Relationship),
		InviterVisibility:        inv.Visibility,
		Note:                     inv.Note,
		ExpiresAt:                inv.ExpiresAt,
	}, nil
}

func (r *MemoryRepository) AcceptInvite(ctx context.Context, uid, code string, input AcceptInviteInput) (Member, error) {
	op := "family.acceptInvite:" + code
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey && r.idemp != nil {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return Member{}, err
		}
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			return Member{}, err
		}
		if hit {
			return idempotency.DecodeResponse[Member](rec)
		}
	}

	now := r.now()
	r.mu.Lock()
	if hasKey && r.idemp != nil {
		rec, hit, err := r.idemp.Get(uid, op, key, reqHash)
		if err != nil {
			r.mu.Unlock()
			return Member{}, err
		}
		if hit {
			r.mu.Unlock()
			return idempotency.DecodeResponse[Member](rec)
		}
	}

	inv, ok := r.invites[code]
	if !ok {
		r.mu.Unlock()
		return Member{}, ErrNotFound
	}
	if resolveInviteStatus(inv.Status, inv.ExpiresAt, now) != InviteStatusPending {
		r.mu.Unlock()
		return Member{}, ErrInviteUnavailable
	}
	if inv.InviterUID == uid {
		r.mu.Unlock()
		return Member{}, ErrCannotAcceptOwnInvite
	}
	if _, already := r.members[uid][inv.InviterUID]; already {
		r.mu.Unlock()
		return Member{}, ErrAlreadyConnected
	}
	if len(r.members[uid]) >= MaxMembersPerUser || len(r.members[inv.InviterUID]) >= MaxMembersPerUser {
		r.mu.Unlock()
		return Member{}, ErrMemberLimitReached
	}

	accepterMember := Member{
		MemberUID:         inv.InviterUID,
		DisplayName:       NormalizeDisplayName(inv.InviterDisplayName),
		Relationship:      input.Relationship,
		RelationshipLabel: cloneStringPtr(input.RelationshipLabel),
		MyVisibility:      input.Visibility,
		TheirVisibility:   inv.Visibility,
		ConnectedAt:       now,
		UpdatedAt:         now,
	}
	inviterMember := Member{
		MemberUID:         uid,
		DisplayName:       NormalizeDisplayName(input.AccepterDisplayName),
		Relationship:      inv.Relationship,
		RelationshipLabel: cloneStringPtr(inv.RelationshipLabel),
		MyVisibility:      inv.Visibility,
		TheirVisibility:   input.Visibility,
		ConnectedAt:       now,
		UpdatedAt:         now,
	}

	if r.members[uid] == nil {
		r.members[uid] = make(map[string]Member)
	}
	if r.members[inv.InviterUID] == nil {
		r.members[inv.InviterUID] = make(map[string]Member)
	}
	r.members[uid][inv.InviterUID] = accepterMember
	r.members[inv.InviterUID][uid] = inviterMember

	inv.Status = InviteStatusAccepted
	inv.AcceptedByUID = &uid
	inv.AcceptedAt = &now
	r.invites[code] = inv

	out := accepterMember
	out.RelationshipLabel = cloneStringPtr(accepterMember.RelationshipLabel)
	if hasKey && r.idemp != nil {
		if err := r.idemp.Save(uid, op, key, reqHash, inv.InviterUID, out, now); err != nil {
			r.mu.Unlock()
			return Member{}, err
		}
	}
	r.mu.Unlock()

	r.notifyChange()
	return out, nil
}
