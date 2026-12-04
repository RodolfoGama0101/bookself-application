package firebase

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestTokenVerifierRedactsSensitiveInputs(t *testing.T) {
	const rawSecretToken = "eyJhbGciOiJSUzI1NiJ9.user@example.com.secret-signature"

	verifier := TokenVerifier{Auth: nil}
	_, err := verifier.VerifyIDToken(context.Background(), rawSecretToken)
	if err == nil {
		t.Fatalf("expected error for nil auth client")
	}
	if !errors.Is(err, httpapi.ErrInvalidToken) {
		t.Fatalf("expected ErrInvalidToken, got %v", err)
	}
	if strings.Contains(err.Error(), rawSecretToken) || strings.Contains(err.Error(), "user@example.com") {
		t.Fatalf("error leaked token or PII: %v", err)
	}
}
