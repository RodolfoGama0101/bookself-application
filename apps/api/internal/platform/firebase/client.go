package firebase

import (
	"context"
	"fmt"

	"cloud.google.com/go/firestore"
	firebase "firebase.google.com/go/v4"
	"firebase.google.com/go/v4/auth"
)

type Clients struct {
	Auth      *auth.Client
	Firestore *firestore.Client
}

func NewClients(ctx context.Context, projectID string) (*Clients, error) {
	app, err := firebase.NewApp(ctx, &firebase.Config{
		ProjectID: projectID,
	})
	if err != nil {
		return nil, fmt.Errorf("initialize firebase app: %w", err)
	}

	authClient, err := app.Auth(ctx)
	if err != nil {
		return nil, fmt.Errorf("initialize firebase auth client: %w", err)
	}

	fsClient, err := firestore.NewClient(ctx, projectID)
	if err != nil {
		return nil, fmt.Errorf("initialize firestore client: %w", err)
	}

	return &Clients{
		Auth:      authClient,
		Firestore: fsClient,
	}, nil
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
	if v.Auth == nil {
		return "", fmt.Errorf("firebase auth client is nil")
	}
	token, err := v.Auth.VerifyIDToken(ctx, rawToken)
	if err != nil {
		return "", fmt.Errorf("verify firebase id token: %w", err)
	}
	return token.UID, nil
}
