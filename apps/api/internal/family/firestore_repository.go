package family

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/idempotency"
	"google.golang.org/api/iterator"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type FirestoreRepository struct {
	client *firestore.Client
	now    func() time.Time
}

func NewFirestoreRepository(client *firestore.Client) *FirestoreRepository {
	return &FirestoreRepository{
		client: client,
		now:    func() time.Time { return time.Now().UTC() },
	}
}

type fsInviteDoc struct {
	Code               string     `firestore:"code"`
	InviterUID         string     `firestore:"inviterUid"`
	InviterDisplayName string     `firestore:"inviterDisplayName"`
	Relationship       string     `firestore:"relationship"`
	RelationshipLabel  *string    `firestore:"relationshipLabel"`
	Visibility         Visibility `firestore:"visibility"`
	Note               string     `firestore:"note"`
	Status             string     `firestore:"status"`
	CreatedAt          time.Time  `firestore:"createdAt"`
	ExpiresAt          time.Time  `firestore:"expiresAt"`
	AcceptedByUID      *string    `firestore:"acceptedByUid,omitempty"`
	AcceptedAt         *time.Time `firestore:"acceptedAt,omitempty"`
}

func (d fsInviteDoc) toInvite(now time.Time) Invite {
	return Invite{
		Code:              d.Code,
		Status:            resolveInviteStatus(InviteStatus(d.Status), d.ExpiresAt, now),
		Relationship:      Relationship(d.Relationship),
		RelationshipLabel: cloneStringPtr(d.RelationshipLabel),
		Visibility:        d.Visibility,
		Note:              d.Note,
		CreatedAt:         d.CreatedAt,
		ExpiresAt:         d.ExpiresAt,
		AcceptedAt:        cloneTimePtr(d.AcceptedAt),
	}
}

type fsMemberDoc struct {
	MemberUID         string     `firestore:"memberUid"`
	DisplayName       string     `firestore:"displayName"`
	Relationship      string     `firestore:"relationship"`
	RelationshipLabel *string    `firestore:"relationshipLabel"`
	MyVisibility      Visibility `firestore:"myVisibility"`
	TheirVisibility   Visibility `firestore:"theirVisibility"`
	ConnectedAt       time.Time  `firestore:"connectedAt"`
	UpdatedAt         time.Time  `firestore:"updatedAt"`
}

func (d fsMemberDoc) toMember() Member {
	return Member{
		MemberUID:         d.MemberUID,
		DisplayName:       NormalizeDisplayName(d.DisplayName),
		Relationship:      Relationship(d.Relationship),
		RelationshipLabel: cloneStringPtr(d.RelationshipLabel),
		MyVisibility:      d.MyVisibility,
		TheirVisibility:   d.TheirVisibility,
		ConnectedAt:       d.ConnectedAt,
		UpdatedAt:         d.UpdatedAt,
	}
}

func (r *FirestoreRepository) inviteDoc(code string) *firestore.DocumentRef {
	return r.client.Collection("familyInvites").Doc(code)
}

func (r *FirestoreRepository) userInvitesCol(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("familyInvites")
}

func (r *FirestoreRepository) userInviteDoc(uid, code string) *firestore.DocumentRef {
	return r.userInvitesCol(uid).Doc(code)
}

func (r *FirestoreRepository) userMembersCol(uid string) *firestore.CollectionRef {
	return r.client.Collection("users").Doc(uid).Collection("familyMembers")
}

func (r *FirestoreRepository) userMemberDoc(uid, memberUID string) *firestore.DocumentRef {
	return r.userMembersCol(uid).Doc(memberUID)
}

func (r *FirestoreRepository) ListMembers(ctx context.Context, uid string) ([]Member, error) {
	iter := r.userMembersCol(uid).OrderBy("connectedAt", firestore.Desc).Limit(MaxMembersPerUser).Documents(ctx)
	defer iter.Stop()

	out := make([]Member, 0)
	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("list family members: %w", err)
		}
		var raw fsMemberDoc
		if err := doc.DataTo(&raw); err != nil {
			return nil, fmt.Errorf("decode family member: %w", err)
		}
		if raw.MemberUID == "" {
			raw.MemberUID = doc.Ref.ID
		}
		out = append(out, raw.toMember())
	}
	return out, nil
}

func (r *FirestoreRepository) GetMember(ctx context.Context, uid, memberUID string) (Member, error) {
	snap, err := r.userMemberDoc(uid, memberUID).Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return Member{}, ErrNotFound
		}
		return Member{}, fmt.Errorf("get family member: %w", err)
	}
	var raw fsMemberDoc
	if err := snap.DataTo(&raw); err != nil {
		return Member{}, fmt.Errorf("decode family member: %w", err)
	}
	if raw.MemberUID == "" {
		raw.MemberUID = snap.Ref.ID
	}
	return raw.toMember(), nil
}

func (r *FirestoreRepository) UpdateMember(ctx context.Context, uid, memberUID string, input UpdateMemberInput) (Member, error) {
	myRef := r.userMemberDoc(uid, memberUID)
	peerRef := r.userMemberDoc(memberUID, uid)

	var out Member
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		mySnap, err := tx.Get(myRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrNotFound
			}
			return fmt.Errorf("load family member: %w", err)
		}
		var myDoc fsMemberDoc
		if err := mySnap.DataTo(&myDoc); err != nil {
			return fmt.Errorf("decode family member: %w", err)
		}
		if myDoc.MemberUID == "" {
			myDoc.MemberUID = memberUID
		}

		var peerSnap *firestore.DocumentSnapshot
		if input.Visibility != nil {
			ps, psErr := tx.Get(peerRef)
			if psErr != nil && status.Code(psErr) != codes.NotFound {
				return fmt.Errorf("load peer family member: %w", psErr)
			}
			peerSnap = ps
		}

		now := r.now()
		if input.Relationship != nil {
			myDoc.Relationship = string(*input.Relationship)
		}
		if input.RelationshipLabel.Set {
			myDoc.RelationshipLabel = cloneStringPtr(input.RelationshipLabel.Value)
		}
		if input.Visibility != nil {
			myDoc.MyVisibility = *input.Visibility
		}
		myDoc.UpdatedAt = now

		if err := tx.Set(myRef, myDoc); err != nil {
			return fmt.Errorf("save family member: %w", err)
		}

		if input.Visibility != nil && peerSnap != nil && peerSnap.Exists() {
			if err := tx.Update(peerRef, []firestore.Update{
				{Path: "theirVisibility", Value: *input.Visibility},
				{Path: "updatedAt", Value: now},
			}); err != nil {
				return fmt.Errorf("sync peer visibility: %w", err)
			}
		}

		out = myDoc.toMember()
		return nil
	})
	if err != nil {
		return Member{}, err
	}
	return out, nil
}

func (r *FirestoreRepository) RemoveMember(ctx context.Context, uid, memberUID string) error {
	myRef := r.userMemberDoc(uid, memberUID)
	peerRef := r.userMemberDoc(memberUID, uid)

	return r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		mySnap, err := tx.Get(myRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrNotFound
			}
			return fmt.Errorf("load family member: %w", err)
		}
		if !mySnap.Exists() {
			return ErrNotFound
		}
		if err := tx.Delete(myRef); err != nil {
			return fmt.Errorf("delete family member: %w", err)
		}
		if err := tx.Delete(peerRef); err != nil {
			return fmt.Errorf("delete peer family member: %w", err)
		}
		return nil
	})
}

func (r *FirestoreRepository) ListInvites(ctx context.Context, uid string) ([]Invite, error) {
	iter := r.userInvitesCol(uid).OrderBy("createdAt", firestore.Desc).Limit(50).Documents(ctx)
	defer iter.Stop()

	now := r.now()
	out := make([]Invite, 0)
	for {
		doc, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("list family invites: %w", err)
		}
		var raw fsInviteDoc
		if err := doc.DataTo(&raw); err != nil {
			return nil, fmt.Errorf("decode family invite: %w", err)
		}
		if raw.Code == "" {
			raw.Code = doc.Ref.ID
		}
		out = append(out, raw.toInvite(now))
	}
	return out, nil
}

func (r *FirestoreRepository) CreateInvite(ctx context.Context, uid string, input CreateInviteInput) (Invite, error) {
	op := "family.createInvite"
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return Invite{}, err
		}
	}

	code, err := GenerateInviteCode()
	if err != nil {
		return Invite{}, err
	}

	var out Invite
	err = r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		if hasKey {
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
			rec, hit, err := idempotency.CheckInTx(tx, idempRef, reqHash)
			if err != nil {
				return err
			}
			if hit {
				cached, decErr := idempotency.DecodeResponse[Invite](rec)
				if decErr != nil {
					return decErr
				}
				out = cached
				return nil
			}
		}

		now := r.now()
		// Check pending invites limit inside transaction via filtered query.
		docs, err := tx.Documents(
			r.userInvitesCol(uid).
				Where("status", "==", string(InviteStatusPending)).
				Limit(MaxPendingInvitesPerUser + 1),
		).GetAll()
		if err != nil {
			return fmt.Errorf("count pending invites: %w", err)
		}
		pending := 0
		for _, doc := range docs {
			var raw fsInviteDoc
			if decErr := doc.DataTo(&raw); decErr == nil {
				if resolveInviteStatus(InviteStatus(raw.Status), raw.ExpiresAt, now) == InviteStatusPending {
					pending++
				}
			}
		}
		if pending >= MaxPendingInvitesPerUser {
			return ErrInviteLimitReached
		}

		docData := fsInviteDoc{
			Code:               code,
			InviterUID:         uid,
			InviterDisplayName: NormalizeDisplayName(input.InviterDisplayName),
			Relationship:       string(input.Relationship),
			RelationshipLabel:  cloneStringPtr(input.RelationshipLabel),
			Visibility:         input.Visibility,
			Note:               strings.TrimSpace(input.Note),
			Status:             string(InviteStatusPending),
			CreatedAt:          now,
			ExpiresAt:          now.Add(InviteTTL),
		}

		if err := tx.Create(r.inviteDoc(code), docData); err != nil {
			return fmt.Errorf("create family invite: %w", err)
		}
		if err := tx.Set(r.userInviteDoc(uid, code), docData); err != nil {
			return fmt.Errorf("create user family invite: %w", err)
		}

		out = docData.toInvite(now)
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, key, op, reqHash, code, out, now); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return Invite{}, err
	}
	return out, nil
}

func (r *FirestoreRepository) RevokeInvite(ctx context.Context, uid, code string) error {
	invRef := r.inviteDoc(code)
	userInvRef := r.userInviteDoc(uid, code)

	return r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		snap, err := tx.Get(invRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrNotFound
			}
			return fmt.Errorf("load family invite: %w", err)
		}
		var docData fsInviteDoc
		if err := snap.DataTo(&docData); err != nil {
			return fmt.Errorf("decode family invite: %w", err)
		}
		if docData.InviterUID != uid {
			return ErrNotFound
		}
		if resolveInviteStatus(InviteStatus(docData.Status), docData.ExpiresAt, r.now()) != InviteStatusPending {
			return ErrInviteAlreadyHandled
		}

		userInvSnap, userInvErr := tx.Get(userInvRef)
		if userInvErr != nil && status.Code(userInvErr) != codes.NotFound {
			return fmt.Errorf("load user family invite: %w", userInvErr)
		}

		if err := tx.Update(invRef, []firestore.Update{{Path: "status", Value: string(InviteStatusRevoked)}}); err != nil {
			return fmt.Errorf("revoke family invite: %w", err)
		}
		if userInvSnap != nil && userInvSnap.Exists() {
			if err := tx.Update(userInvRef, []firestore.Update{{Path: "status", Value: string(InviteStatusRevoked)}}); err != nil {
				return fmt.Errorf("revoke user family invite: %w", err)
			}
		}
		return nil
	})
}

func (r *FirestoreRepository) PreviewInvite(ctx context.Context, code string) (InvitePreview, error) {
	snap, err := r.inviteDoc(code).Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return InvitePreview{}, ErrNotFound
		}
		return InvitePreview{}, fmt.Errorf("get family invite: %w", err)
	}
	var docData fsInviteDoc
	if err := snap.DataTo(&docData); err != nil {
		return InvitePreview{}, fmt.Errorf("decode family invite: %w", err)
	}
	if resolveInviteStatus(InviteStatus(docData.Status), docData.ExpiresAt, r.now()) != InviteStatusPending {
		return InvitePreview{}, ErrInviteUnavailable
	}
	rel := Relationship(docData.Relationship)
	return InvitePreview{
		Code:                     docData.Code,
		InviterDisplayName:       NormalizeDisplayName(docData.InviterDisplayName),
		InviterRelationship:      rel,
		InviterRelationshipLabel: cloneStringPtr(docData.RelationshipLabel),
		SuggestedRelationship:    ReciprocalRelationship(rel),
		InviterVisibility:        docData.Visibility,
		Note:                     docData.Note,
		ExpiresAt:                docData.ExpiresAt,
	}, nil
}

func (r *FirestoreRepository) AcceptInvite(ctx context.Context, uid, code string, input AcceptInviteInput) (Member, error) {
	op := "family.acceptInvite:" + code
	key, hasKey := httpapi.IdempotencyKeyFromContext(ctx)
	var reqHash string
	if hasKey {
		var err error
		reqHash, err = idempotency.HashPayload(input)
		if err != nil {
			return Member{}, err
		}
	}

	var out Member
	err := r.client.RunTransaction(ctx, func(_ context.Context, tx *firestore.Transaction) error {
		var idempRef *firestore.DocumentRef
		if hasKey {
			idempRef = idempotency.Collection(r.client, uid).Doc(idempotency.DocID(op, key))
			rec, hit, err := idempotency.CheckInTx(tx, idempRef, reqHash)
			if err != nil {
				return err
			}
			if hit {
				cached, decErr := idempotency.DecodeResponse[Member](rec)
				if decErr != nil {
					return decErr
				}
				out = cached
				return nil
			}
		}

		invRef := r.inviteDoc(code)
		invSnap, err := tx.Get(invRef)
		if err != nil {
			if status.Code(err) == codes.NotFound {
				return ErrNotFound
			}
			return fmt.Errorf("load family invite: %w", err)
		}
		var invData fsInviteDoc
		if err := invSnap.DataTo(&invData); err != nil {
			return fmt.Errorf("decode family invite: %w", err)
		}

		now := r.now()
		if resolveInviteStatus(InviteStatus(invData.Status), invData.ExpiresAt, now) != InviteStatusPending {
			return ErrInviteUnavailable
		}
		if invData.InviterUID == uid {
			return ErrCannotAcceptOwnInvite
		}

		accepterMemberRef := r.userMemberDoc(uid, invData.InviterUID)
		inviterMemberRef := r.userMemberDoc(invData.InviterUID, uid)

		existingSnap, err := tx.Get(accepterMemberRef)
		if err != nil && status.Code(err) != codes.NotFound {
			return fmt.Errorf("check existing membership: %w", err)
		}
		if existingSnap != nil && existingSnap.Exists() {
			return ErrAlreadyConnected
		}

		myCountDocs, err := tx.Documents(r.userMembersCol(uid).Select().Limit(MaxMembersPerUser + 1)).GetAll()
		if err != nil {
			return fmt.Errorf("count accepter members: %w", err)
		}
		if len(myCountDocs) >= MaxMembersPerUser {
			return ErrMemberLimitReached
		}
		peerCountDocs, err := tx.Documents(r.userMembersCol(invData.InviterUID).Select().Limit(MaxMembersPerUser + 1)).GetAll()
		if err != nil {
			return fmt.Errorf("count inviter members: %w", err)
		}
		if len(peerCountDocs) >= MaxMembersPerUser {
			return ErrMemberLimitReached
		}

		userInvRef := r.userInviteDoc(invData.InviterUID, code)
		userInvSnap, userInvErr := tx.Get(userInvRef)
		if userInvErr != nil && status.Code(userInvErr) != codes.NotFound {
			return fmt.Errorf("load user family invite: %w", userInvErr)
		}

		accepterDoc := fsMemberDoc{
			MemberUID:         invData.InviterUID,
			DisplayName:       NormalizeDisplayName(invData.InviterDisplayName),
			Relationship:      string(input.Relationship),
			RelationshipLabel: cloneStringPtr(input.RelationshipLabel),
			MyVisibility:      input.Visibility,
			TheirVisibility:   invData.Visibility,
			ConnectedAt:       now,
			UpdatedAt:         now,
		}
		inviterDoc := fsMemberDoc{
			MemberUID:         uid,
			DisplayName:       NormalizeDisplayName(input.AccepterDisplayName),
			Relationship:      invData.Relationship,
			RelationshipLabel: cloneStringPtr(invData.RelationshipLabel),
			MyVisibility:      invData.Visibility,
			TheirVisibility:   input.Visibility,
			ConnectedAt:       now,
			UpdatedAt:         now,
		}

		if err := tx.Set(accepterMemberRef, accepterDoc); err != nil {
			return fmt.Errorf("create accepter membership: %w", err)
		}
		if err := tx.Set(inviterMemberRef, inviterDoc); err != nil {
			return fmt.Errorf("create inviter membership: %w", err)
		}

		updates := []firestore.Update{
			{Path: "status", Value: string(InviteStatusAccepted)},
			{Path: "acceptedByUid", Value: uid},
			{Path: "acceptedAt", Value: now},
		}
		if err := tx.Update(invRef, updates); err != nil {
			return fmt.Errorf("update family invite status: %w", err)
		}
		if userInvSnap != nil && userInvSnap.Exists() {
			if err := tx.Update(userInvRef, updates); err != nil {
				return fmt.Errorf("update user family invite status: %w", err)
			}
		}

		out = accepterDoc.toMember()
		if idempRef != nil {
			if err := idempotency.SaveInTx(tx, idempRef, key, op, reqHash, invData.InviterUID, out, now); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return Member{}, err
	}
	return out, nil
}
