package bible

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestBibleHandlers(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/bible/plans", handler.ListPlans)
	mux.HandleFunc("POST /v1/bible/plans", handler.CreatePlan)
	mux.HandleFunc("PUT /v1/bible/plans/{planId}/chapters", handler.ToggleChapters)

	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	// 1. Create a plan
	createBody := bytes.NewBufferString(`{"name":"Leitura 2026","planType":"sequential"}`)
	createReq := httptest.NewRequest(http.MethodPost, "/v1/bible/plans", createBody)
	createReq.Header.Set("Authorization", "Bearer dev:user-1")
	createRec := httptest.NewRecorder()
	authRouter.ServeHTTP(createRec, createReq)

	if createRec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, want %d: %s", createRec.Code, http.StatusCreated, createRec.Body.String())
	}

	var created Plan
	if err := json.NewDecoder(createRec.Body).Decode(&created); err != nil {
		t.Fatalf("decode created plan: %v", err)
	}

	tests := []struct {
		name       string
		token      string
		target     string
		body       string
		wantStatus int
		wantCount  int
	}{
		{
			name:       "marks valid chapters as completed",
			token:      "dev:user-1",
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"GEN","chapters":[3,1,2,2],"completed":true}`,
			wantStatus: http.StatusOK,
			wantCount:  3,
		},
		{
			name:       "unmarks chapter 2",
			token:      "dev:user-1",
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"GEN","chapters":[2],"completed":false}`,
			wantStatus: http.StatusOK,
			wantCount:  2,
		},
		{
			name:       "rejects invalid book code",
			token:      "dev:user-1",
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"XYZ","chapters":[1],"completed":true}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects out of range chapter",
			token:      "dev:user-1",
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"OBA","chapters":[2],"completed":true}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "isolates plans by authenticated uid",
			token:      "dev:other-user",
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"GEN","chapters":[1],"completed":true}`,
			wantStatus: http.StatusNotFound,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPut, tc.target, bytes.NewBufferString(tc.body))
			req.Header.Set("Authorization", "Bearer "+tc.token)
			rec := httptest.NewRecorder()
			authRouter.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (%s)", rec.Code, tc.wantStatus, rec.Body.String())
			}

			if tc.wantStatus == http.StatusOK {
				var updated Plan
				if err := json.NewDecoder(rec.Body).Decode(&updated); err != nil {
					t.Fatalf("decode updated plan: %v", err)
				}
				if updated.CompletedCount != tc.wantCount {
					t.Fatalf("CompletedCount = %d, want %d", updated.CompletedCount, tc.wantCount)
				}
			}
		})
	}
}
