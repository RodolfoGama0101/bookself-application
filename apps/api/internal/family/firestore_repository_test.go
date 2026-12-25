package family

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"cloud.google.com/go/firestore"
)

func newTestFamilyFirestore(t *testing.T) (*firestore.Client, *FirestoreRepository) {
	t.Helper()
	if os.Getenv("FIRESTORE_EMULATOR_HOST") == "" {
		t.Skip("FIRESTORE_EMULATOR_HOST not set")
	}
	projectID := os.Getenv("GCP_PROJECT_ID")
	if projectID == "" {
		projectID = "bookself-local"
	}
	client, err := firestore.NewClient(context.Background(), projectID)
	if err != nil {
		t.Fatalf("create firestore client: %v", err)
	}
	t.Cleanup(func() { _ = client.Close() })
	return client, NewFirestoreRepository(client)
}

func TestFirestoreFamilyInvitesMirrorSafetyAndPendingLimit(t *testing.T) {
	client, repo := newTestFamilyFirestore(t)
	ctx := context.Background()
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	inviter := "fam-inv-" + suffix
	accepter := "fam-acc-" + suffix

	// Seed 25 already-revoked invites to ensure they do NOT block pending limit
	for i := 0; i < 25; i++ {
		code := fmt.Sprintf("OLD-%s-%02d", suffix, i)
		doc := fsInviteDoc{
			Code:               code,
			InviterUID:         inviter,
			InviterDisplayName: "Alice",
			Relationship:       string(RelationshipSpouse),
			Visibility:         Visibility{ShareBooks: true},
			Status:             string(InviteStatusRevoked),
			CreatedAt:          time.Now().UTC().Add(-48 * time.Hour),
			ExpiresAt:          time.Now().UTC().Add(-24 * time.Hour),
		}
		if _, err := repo.userInviteDoc(inviter, code).Set(ctx, doc); err != nil {
			t.Fatalf("seed revoked invite: %v", err)
		}
	}

	// Should still allow creating exactly MaxPendingInvitesPerUser pending invites.
	var lastCode string
	for i := 0; i < MaxPendingInvitesPerUser; i++ {
		inv, err := repo.CreateInvite(ctx, inviter, CreateInviteInput{
			InviterDisplayName: "Alice",
			Relationship:       RelationshipSibling,
			Visibility:         Visibility{ShareBooks: true},
		})
		if err != nil {
			t.Fatalf("CreateInvite %d failed: %v", i, err)
		}
		lastCode = inv.Code
	}
	if _, err := repo.CreateInvite(ctx, inviter, CreateInviteInput{
		InviterDisplayName: "Alice",
		Relationship:       RelationshipSibling,
		Visibility:         Visibility{ShareBooks: true},
	}); !errors.Is(err, ErrInviteLimitReached) {
		t.Fatalf("expected ErrInviteLimitReached, got %v", err)
	}

	// Delete the userInvite mirror doc and verify RevokeInvite still succeeds cleanly.
	if _, err := repo.userInviteDoc(inviter, lastCode).Delete(ctx); err != nil {
		t.Fatalf("delete mirror invite: %v", err)
	}
	if err := repo.RevokeInvite(ctx, inviter, lastCode); err != nil {
		t.Fatalf("RevokeInvite without mirror failed: %v", err)
	}

	// Create a new invite, delete its mirror doc, and verify AcceptInvite succeeds cleanly.
	inv, err := repo.CreateInvite(ctx, inviter, CreateInviteInput{
		InviterDisplayName: "Alice",
		Relationship:       RelationshipFriend,
		Visibility:         Visibility{ShareBooks: true, ShareBible: true},
	})
	if err != nil {
		t.Fatalf("CreateInvite for accept failed: %v", err)
	}
	if _, err := repo.userInviteDoc(inviter, inv.Code).Delete(ctx); err != nil {
		t.Fatalf("delete mirror invite before accept: %v", err)
	}
	member, err := repo.AcceptInvite(ctx, accepter, inv.Code, AcceptInviteInput{
		AccepterDisplayName: "Bob",
		Relationship:        RelationshipFriend,
		Visibility:          Visibility{ShareBooks: true},
	})
	if err != nil {
		t.Fatalf("AcceptInvite without mirror failed: %v", err)
	}
	if member.MemberUID != inviter {
		t.Fatalf("expected memberUid=%s, got %s", inviter, member.MemberUID)
	}
	_ = client
}
