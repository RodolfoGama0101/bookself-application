package bible

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestCalculateStreak(t *testing.T) {
	today := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)

	tests := []struct {
		name        string
		days        map[string]int
		wantCurrent int
		wantLongest int
	}{
		{
			name:        "empty activity",
			days:        map[string]int{},
			wantCurrent: 0,
			wantLongest: 0,
		},
		{
			name: "active streak ending today",
			days: map[string]int{
				"2026-12-01": 2,
				"2026-12-02": 3,
				"2026-12-03": 1,
			},
			wantCurrent: 3,
			wantLongest: 3,
		},
		{
			name: "broken current streak preserves longest",
			days: map[string]int{
				"2026-11-01": 1,
				"2026-11-02": 1,
				"2026-11-03": 2,
				"2026-11-04": 1,
				"2026-11-20": 1,
			},
			wantCurrent: 0,
			wantLongest: 4,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			current, longest := CalculateStreak(tc.days, today)
			if current != tc.wantCurrent || longest != tc.wantLongest {
				t.Fatalf("got (%d, %d), want (%d, %d)", current, longest, tc.wantCurrent, tc.wantLongest)
			}
		})
	}
}

func TestBibleHandlers(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/bible/plans", handler.ListPlans)
	mux.HandleFunc("POST /v1/bible/plans", handler.CreatePlan)
	mux.HandleFunc("PATCH /v1/bible/plans/{planId}", handler.UpdatePlan)
	mux.HandleFunc("DELETE /v1/bible/plans/{planId}", handler.DeletePlan)
	mux.HandleFunc("PUT /v1/bible/plans/{planId}/chapters", handler.ToggleChapters)
	mux.HandleFunc("GET /v1/bible/plans/{planId}/activity", handler.GetActivity)

	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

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
	if created.Translation != TranslationCode {
		t.Fatalf("created.Translation = %q, want %q", created.Translation, TranslationCode)
	}

	tests := []struct {
		name       string
		token      string
		method     string
		target     string
		body       string
		wantStatus int
		wantCount  int
	}{
		{
			name:       "marks valid chapters as completed",
			token:      "dev:user-1",
			method:     http.MethodPut,
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"GEN","chapters":[3,1,2,2],"completed":true}`,
			wantStatus: http.StatusOK,
			wantCount:  3,
		},
		{
			name:       "unmarks chapter 2",
			token:      "dev:user-1",
			method:     http.MethodPut,
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"GEN","chapters":[2],"completed":false}`,
			wantStatus: http.StatusOK,
			wantCount:  2,
		},
		{
			name:       "renames plan",
			token:      "dev:user-1",
			method:     http.MethodPatch,
			target:     "/v1/bible/plans/" + created.ID,
			body:       `{"name":"Plano Cronológico 2026"}`,
			wantStatus: http.StatusOK,
			wantCount:  2,
		},
		{
			name:       "rejects invalid book code",
			token:      "dev:user-1",
			method:     http.MethodPut,
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"XYZ","chapters":[1],"completed":true}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "accepts ARC Joel chapter 3 and rejects chapter 4",
			token:      "dev:user-1",
			method:     http.MethodPut,
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"JOL","chapters":[3],"completed":true}`,
			wantStatus: http.StatusOK,
			wantCount:  3,
		},
		{
			name:       "rejects ARC Joel chapter 4",
			token:      "dev:user-1",
			method:     http.MethodPut,
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"JOL","chapters":[4],"completed":true}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "accepts ARC Malachi chapter 4",
			token:      "dev:user-1",
			method:     http.MethodPut,
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"MAL","chapters":[4],"completed":true}`,
			wantStatus: http.StatusOK,
			wantCount:  4,
		},
		{
			name:       "rejects ARC Malachi chapter 5",
			token:      "dev:user-1",
			method:     http.MethodPut,
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"MAL","chapters":[5],"completed":true}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects invalid month format",
			token:      "dev:user-1",
			method:     http.MethodGet,
			target:     "/v1/bible/plans/" + created.ID + "/activity?month=2026-13",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "isolates plans by authenticated uid",
			token:      "dev:other-user",
			method:     http.MethodPut,
			target:     "/v1/bible/plans/" + created.ID + "/chapters",
			body:       `{"bookCode":"GEN","chapters":[1],"completed":true}`,
			wantStatus: http.StatusNotFound,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var bodyReader *bytes.Buffer
			if tc.body != "" {
				bodyReader = bytes.NewBufferString(tc.body)
			} else {
				bodyReader = &bytes.Buffer{}
			}
			req := httptest.NewRequest(tc.method, tc.target, bodyReader)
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

	// Verify activity endpoint records marked chapters (3 in GEN + 1 in JOL + 1 in MAL = 5)
	actReq := httptest.NewRequest(http.MethodGet, "/v1/bible/plans/"+created.ID+"/activity", nil)
	actReq.Header.Set("Authorization", "Bearer dev:user-1")
	actRec := httptest.NewRecorder()
	authRouter.ServeHTTP(actRec, actReq)
	if actRec.Code != http.StatusOK {
		t.Fatalf("activity status = %d, want %d", actRec.Code, http.StatusOK)
	}
	var activity ActivityResponse
	if err := json.NewDecoder(actRec.Body).Decode(&activity); err != nil {
		t.Fatalf("decode activity: %v", err)
	}
	if activity.TotalChaptersInMonth != 5 || activity.CurrentStreakDays != 1 {
		t.Fatalf("unexpected activity summary: %+v", activity)
	}

	// Delete plan
	delReq := httptest.NewRequest(http.MethodDelete, "/v1/bible/plans/"+created.ID, nil)
	delReq.Header.Set("Authorization", "Bearer dev:user-1")
	delRec := httptest.NewRecorder()
	authRouter.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, want %d", delRec.Code, http.StatusNoContent)
	}
}

func TestAdvanceStreakAndLatestActiveDay(t *testing.T) {
	now := time.Date(2026, 12, 4, 15, 0, 0, 0, time.UTC)
	dayToday := "2026-12-04"
	dayYesterday := "2026-12-03"
	dayTwoDaysAgo := "2026-12-02"

	if got := LatestActiveDay(map[string]int{"2026-12-01": 1, "2026-12-04": 0, "2026-12-03": 2}); got == nil || *got != "2026-12-03" {
		t.Fatalf("LatestActiveDay = %v, want 2026-12-03", got)
	}

	// First read ever
	cur, longest, last := AdvanceStreak(0, 0, nil, dayToday, now, 2)
	if cur != 1 || longest != 1 || last == nil || *last != dayToday {
		t.Fatalf("first read got (%d, %d, %v)", cur, longest, last)
	}

	// Same day read does not increment current streak
	cur, longest, last = AdvanceStreak(3, 5, &dayToday, dayToday, now, 4)
	if cur != 3 || longest != 5 || last == nil || *last != dayToday {
		t.Fatalf("same day got (%d, %d, %v)", cur, longest, last)
	}

	// Consecutive day from yesterday increments streak and updates longest
	cur, longest, last = AdvanceStreak(4, 4, &dayYesterday, dayToday, now, 1)
	if cur != 5 || longest != 5 || last == nil || *last != dayToday {
		t.Fatalf("consecutive day got (%d, %d, %v)", cur, longest, last)
	}

	// Gap day resets current streak to 1 and keeps longest
	cur, longest, last = AdvanceStreak(4, 7, &dayTwoDaysAgo, dayToday, now, 1)
	if cur != 1 || longest != 7 || last == nil || *last != dayToday {
		t.Fatalf("gap day got (%d, %d, %v)", cur, longest, last)
	}

	// Unmark (addedDelta == 0) preserves active streak when last read was yesterday
	cur, longest, last = AdvanceStreak(4, 7, &dayYesterday, dayToday, now, 0)
	if cur != 4 || longest != 7 || last == nil || *last != dayYesterday {
		t.Fatalf("unmark yesterday got (%d, %d, %v)", cur, longest, last)
	}

	// Unmark when last read was 2 days ago resets current streak to 0
	cur, longest, _ = AdvanceStreak(4, 7, &dayTwoDaysAgo, dayToday, now, 0)
	if cur != 0 || longest != 7 {
		t.Fatalf("unmark stale got (%d, %d)", cur, longest)
	}
}

func TestBibleHandlersIdempotency(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/bible/plans", handler.CreatePlan)
	mux.HandleFunc("PATCH /v1/bible/plans/{planId}", handler.UpdatePlan)
	mux.HandleFunc("DELETE /v1/bible/plans/{planId}", handler.DeletePlan)
	mux.HandleFunc("PUT /v1/bible/plans/{planId}/chapters", handler.ToggleChapters)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(httpapi.IdempotencyKey()(mux))

	// Create plan with idempotency key
	createReq1 := httptest.NewRequest(http.MethodPost, "/v1/bible/plans", bytes.NewBufferString(`{"name":"Plano 2026","planType":"sequential"}`))
	createReq1.Header.Set("Authorization", "Bearer dev:user-1")
	createReq1.Header.Set("Idempotency-Key", "plan-create-1")
	createRec1 := httptest.NewRecorder()
	router.ServeHTTP(createRec1, createReq1)
	if createRec1.Code != http.StatusCreated {
		t.Fatalf("create1 status = %d, want %d", createRec1.Code, http.StatusCreated)
	}
	var plan1 Plan
	if err := json.NewDecoder(createRec1.Body).Decode(&plan1); err != nil {
		t.Fatalf("decode plan1: %v", err)
	}

	createReq2 := httptest.NewRequest(http.MethodPost, "/v1/bible/plans", bytes.NewBufferString(`{"name":"Plano 2026","planType":"sequential"}`))
	createReq2.Header.Set("Authorization", "Bearer dev:user-1")
	createReq2.Header.Set("Idempotency-Key", "plan-create-1")
	createRec2 := httptest.NewRecorder()
	router.ServeHTTP(createRec2, createReq2)
	if createRec2.Code != http.StatusCreated {
		t.Fatalf("create2 status = %d, want %d", createRec2.Code, http.StatusCreated)
	}
	var plan2 Plan
	if err := json.NewDecoder(createRec2.Body).Decode(&plan2); err != nil {
		t.Fatalf("decode plan2: %v", err)
	}
	if plan1.ID != plan2.ID {
		t.Fatalf("expected identical plan ID on replay, got %q and %q", plan1.ID, plan2.ID)
	}

	// Conflict on different payload with same key
	conflictReq := httptest.NewRequest(http.MethodPost, "/v1/bible/plans", bytes.NewBufferString(`{"name":"Outro Plano","planType":"free"}`))
	conflictReq.Header.Set("Authorization", "Bearer dev:user-1")
	conflictReq.Header.Set("Idempotency-Key", "plan-create-1")
	conflictRec := httptest.NewRecorder()
	router.ServeHTTP(conflictRec, conflictReq)
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("create conflict status = %d, want %d", conflictRec.Code, http.StatusConflict)
	}

	// Toggle chapters replay & conflict
	toggleReq1 := httptest.NewRequest(http.MethodPut, "/v1/bible/plans/"+plan1.ID+"/chapters", bytes.NewBufferString(`{"bookCode":"GEN","chapters":[1,2],"completed":true}`))
	toggleReq1.Header.Set("Authorization", "Bearer dev:user-1")
	toggleReq1.Header.Set("Idempotency-Key", "toggle-1")
	toggleRec1 := httptest.NewRecorder()
	router.ServeHTTP(toggleRec1, toggleReq1)
	if toggleRec1.Code != http.StatusOK {
		t.Fatalf("toggle1 status = %d, want %d", toggleRec1.Code, http.StatusOK)
	}

	toggleConflict := httptest.NewRequest(http.MethodPut, "/v1/bible/plans/"+plan1.ID+"/chapters", bytes.NewBufferString(`{"bookCode":"GEN","chapters":[3],"completed":true}`))
	toggleConflict.Header.Set("Authorization", "Bearer dev:user-1")
	toggleConflict.Header.Set("Idempotency-Key", "toggle-1")
	toggleConflictRec := httptest.NewRecorder()
	router.ServeHTTP(toggleConflictRec, toggleConflict)
	if toggleConflictRec.Code != http.StatusConflict {
		t.Fatalf("toggle conflict status = %d, want %d", toggleConflictRec.Code, http.StatusConflict)
	}
}

func TestBibleHandlersInputAndBodyLimits(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	plan, err := repo.CreatePlan(t.Context(), "user-1", "Plano", PlanTypeSequential)
	if err != nil {
		t.Fatalf("create plan: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/bible/plans", handler.CreatePlan)
	mux.HandleFunc("PUT /v1/bible/plans/{planId}/chapters", handler.ToggleChapters)

	router := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.MaxBodyBytes(1024)(mux),
	)

	tooManyChapters := make([]int, 151)
	for i := range tooManyChapters {
		tooManyChapters[i] = 1
	}
	tooManyJSON, _ := json.Marshal(tooManyChapters)

	reqChapters := httptest.NewRequest(
		http.MethodPut,
		"/v1/bible/plans/"+plan.ID+"/chapters",
		bytes.NewBufferString(`{"bookCode":"PSA","chapters":`+string(tooManyJSON)+`,"completed":true}`),
	)
	reqChapters.Header.Set("Authorization", "Bearer dev:user-1")
	recChapters := httptest.NewRecorder()
	router.ServeHTTP(recChapters, reqChapters)
	if recChapters.Code != http.StatusBadRequest {
		t.Fatalf("chapters > 150 status = %d, want 400 (%s)", recChapters.Code, recChapters.Body.String())
	}

	oversized := bytes.NewBufferString(`{"name":"` + string(bytes.Repeat([]byte("a"), 1200)) + `","planType":"free"}`)
	reqLarge := httptest.NewRequest(http.MethodPost, "/v1/bible/plans", oversized)
	reqLarge.Header.Set("Authorization", "Bearer dev:user-1")
	recLarge := httptest.NewRecorder()
	router.ServeHTTP(recLarge, reqLarge)
	if recLarge.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized body status = %d, want 413 (%s)", recLarge.Code, recLarge.Body.String())
	}
}
