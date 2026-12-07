package firebase

import (
	"context"
	"fmt"
	"strings"
	"time"

	"cloud.google.com/go/firestore"
	firebase "firebase.google.com/go/v4"
	"firebase.google.com/go/v4/auth"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

type Clients struct {
	Auth      *auth.Client
	Firestore *firestore.Client
}

func NewClients(ctx context.Context, projectID string) (*Clients, error) {
	return NewClientsWithOptions(ctx, projectID, true, true)
}

func NewClientsWithOptions(ctx context.Context, projectID string, needAuth, needFirestore bool) (*Clients, error) {
	app, err := firebase.NewApp(ctx, &firebase.Config{
		ProjectID: projectID,
	})
	if err != nil {
		return nil, fmt.Errorf("initialize firebase app: %w", err)
	}

	clients := &Clients{}
	if needAuth {
		authClient, err := app.Auth(ctx)
		if err != nil {
			return nil, fmt.Errorf("initialize firebase auth client: %w", err)
		}
		clients.Auth = authClient
	}

	if needFirestore {
		fsClient, err := firestore.NewClient(ctx, projectID)
		if err != nil {
			return nil, fmt.Errorf("initialize firestore client: %w", err)
		}
		clients.Firestore = fsClient
	}

	return clients, nil
}

func (c *Clients) Close() error {
	if c == nil || c.Firestore == nil {
		return nil
	}
	return c.Firestore.Close()
}

type TokenVerifier struct {
	Auth *auth.Client
}

func (v TokenVerifier) VerifyIDToken(ctx context.Context, rawToken string) (string, error) {
	id, err := v.VerifyIDTokenIdentity(ctx, rawToken)
	if err != nil {
		return "", err
	}
	return id.UID, nil
}

func (v TokenVerifier) VerifyIDTokenIdentity(ctx context.Context, rawToken string) (httpapi.AuthIdentity, error) {
	if v.Auth == nil {
		return httpapi.AuthIdentity{}, fmt.Errorf("firebase auth client is nil: %w", httpapi.ErrInvalidToken)
	}
	token, err := v.Auth.VerifyIDToken(ctx, rawToken)
	if err != nil {
		return httpapi.AuthIdentity{}, fmt.Errorf("verify firebase id token: %w", httpapi.ErrInvalidToken)
	}

	email, _ := token.Claims["email"].(string)
	emailVerified, _ := token.Claims["email_verified"].(bool)
	displayName, _ := token.Claims["name"].(string)
	provider := normalizeProvider(token.Firebase.SignInProvider)
	authTime := extractAuthTime(token.Claims)

	return httpapi.AuthIdentity{
		UID:           token.UID,
		Email:         strings.TrimSpace(email),
		EmailVerified: emailVerified,
		DisplayName:   strings.TrimSpace(displayName),
		Provider:      provider,
		AuthTime:      authTime,
	}, nil
}

func normalizeProvider(raw string) string {
	switch strings.TrimSpace(raw) {
	case "password":
		return "password"
	case "google.com":
		return "google.com"
	default:
		return "unknown"
	}
}

func extractAuthTime(claims map[string]any) time.Time {
	if len(claims) == 0 {
		return time.Time{}
	}
	raw, ok := claims["auth_time"]
	if !ok {
		return time.Time{}
	}
	switch v := raw.(type) {
	case float64:
		if v > 0 {
			return time.Unix(int64(v), 0).UTC()
		}
	case int64:
		if v > 0 {
			return time.Unix(v, 0).UTC()
		}
	case int:
		if v > 0 {
			return time.Unix(int64(v), 0).UTC()
		}
	}
	return time.Time{}
}

type AccountAdmin struct {
	Auth *auth.Client
}

func NewAccountAdmin(client *auth.Client) *AccountAdmin {
	if client == nil {
		return nil
	}
	return &AccountAdmin{Auth: client}
}

func (a *AccountAdmin) UpdateDisplayName(ctx context.Context, uid, displayName string) error {
	if a == nil || a.Auth == nil {
		return nil
	}
	params := (&auth.UserToUpdate{}).DisplayName(strings.TrimSpace(displayName))
	if _, err := a.Auth.UpdateUser(ctx, uid, params); err != nil {
		return fmt.Errorf("update firebase auth display name: %w", err)
	}
	return nil
}

func (a *AccountAdmin) DeleteUser(ctx context.Context, uid string) error {
	if a == nil || a.Auth == nil {
		return nil
	}
	err := a.Auth.DeleteUser(ctx, uid)
	if err != nil {
		if auth.IsUserNotFound(err) {
			return nil
		}
		return fmt.Errorf("delete firebase auth user: %w", err)
	}
	return nil
}
