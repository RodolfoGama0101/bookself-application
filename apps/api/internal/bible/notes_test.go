package bible

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestBibleNotesHandlers(t *testing.T) {
	repo := NewMemoryRepository()
	handler := NewHandler(repo)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/bible/notes", handler.ListNotes)
	mux.HandleFunc("POST /v1/bible/notes", handler.CreateNote)
	mux.HandleFunc("DELETE /v1/bible/notes/{noteId}", handler.DeleteNote)

	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(
		httpapi.IdempotencyKey()(mux),
	)

	validationCases := []struct {
		name       string
		method     string
		target     string
		body       string
		wantStatus int
	}{
		{
			name:       "rejects invalid book code",
			method:     http.MethodPost,
			target:     "/v1/bible/notes",
			body:       `{"bookCode":"INVALID","chapter":1,"note":"Estudo"}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects out of range chapter",
			method:     http.MethodPost,
			target:     "/v1/bible/notes",
			body:       `{"bookCode":"PSA","chapter":151,"note":"Estudo"}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects empty note",
			method:     http.MethodPost,
			target:     "/v1/bible/notes",
			body:       `{"bookCode":"PSA","chapter":23,"note":"   "}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects oversized verse",
			method:     http.MethodPost,
			target:     "/v1/bible/notes",
			body:       `{"bookCode":"PSA","chapter":23,"verse":"` + strings.Repeat("1", 25) + `","note":"Ok"}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects oversized verseText",
			method:     http.MethodPost,
			target:     "/v1/bible/notes",
			body:       `{"bookCode":"PSA","chapter":23,"verseText":"` + strings.Repeat("a", 601) + `","note":"Ok"}`,
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects chapter query without bookCode",
			method:     http.MethodGet,
			target:     "/v1/bible/notes?chapter=23",
			wantStatus: http.StatusBadRequest,
		},
		{
			name:       "rejects invalid limit",
			method:     http.MethodGet,
			target:     "/v1/bible/notes?limit=100",
			wantStatus: http.StatusBadRequest,
		},
	}

	for _, tc := range validationCases {
		t.Run(tc.name, func(t *testing.T) {
			var bodyBuf *bytes.Buffer
			if tc.body != "" {
				bodyBuf = bytes.NewBufferString(tc.body)
			} else {
				bodyBuf = &bytes.Buffer{}
			}
			req := httptest.NewRequest(tc.method, tc.target, bodyBuf)
			req.Header.Set("Authorization", "Bearer dev:user-1")
			rec := httptest.NewRecorder()
			authRouter.ServeHTTP(rec, req)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tc.wantStatus, rec.Body.String())
			}
		})
	}

	// Create 3 notes with idempotency test on the first one.
	createPayload := `{"bookCode":"psa","chapter":23,"verse":"1-2","verseText":"O Senhor é o meu pastor; nada me faltará.","note":"Reflexão sobre confiança e descanso."}`
	req1 := httptest.NewRequest(http.MethodPost, "/v1/bible/notes", bytes.NewBufferString(createPayload))
	req1.Header.Set("Authorization", "Bearer dev:user-1")
	req1.Header.Set("Idempotency-Key", "note-idem-1")
	rec1 := httptest.NewRecorder()
	authRouter.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusCreated {
		t.Fatalf("create note 1 status = %d: %s", rec1.Code, rec1.Body.String())
	}
	var note1 Note
	if err := json.NewDecoder(rec1.Body).Decode(&note1); err != nil {
		t.Fatalf("decode note 1: %v", err)
	}
	if note1.BookCode != "PSA" || note1.Chapter != 23 || note1.Verse == nil || *note1.Verse != "1-2" {
		t.Fatalf("unexpected note1: %+v", note1)
	}

	// Replay with same Idempotency-Key returns same note.
	reqReplay := httptest.NewRequest(http.MethodPost, "/v1/bible/notes", bytes.NewBufferString(createPayload))
	reqReplay.Header.Set("Authorization", "Bearer dev:user-1")
	reqReplay.Header.Set("Idempotency-Key", "note-idem-1")
	recReplay := httptest.NewRecorder()
	authRouter.ServeHTTP(recReplay, reqReplay)
	if recReplay.Code != http.StatusCreated {
		t.Fatalf("replay status = %d", recReplay.Code)
	}
	var replayed Note
	_ = json.NewDecoder(recReplay.Body).Decode(&replayed)
	if replayed.ID != note1.ID {
		t.Fatalf("replayed ID = %q, want %q", replayed.ID, note1.ID)
	}

	// Different payload with same Idempotency-Key returns 409.
	reqConflict := httptest.NewRequest(http.MethodPost, "/v1/bible/notes", bytes.NewBufferString(`{"bookCode":"PSA","chapter":46,"note":"Outro"}`))
	reqConflict.Header.Set("Authorization", "Bearer dev:user-1")
	reqConflict.Header.Set("Idempotency-Key", "note-idem-1")
	recConflict := httptest.NewRecorder()
	authRouter.ServeHTTP(recConflict, reqConflict)
	if recConflict.Code != http.StatusConflict {
		t.Fatalf("conflict status = %d, want 409", recConflict.Code)
	}

	time.Sleep(2 * time.Millisecond)
	req2 := httptest.NewRequest(http.MethodPost, "/v1/bible/notes", bytes.NewBufferString(`{"bookCode":"PSA","chapter":46,"verse":"10","note":"Aquietai-vos"}`))
	req2.Header.Set("Authorization", "Bearer dev:user-1")
	rec2 := httptest.NewRecorder()
	authRouter.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusCreated {
		t.Fatalf("create note 2 status = %d", rec2.Code)
	}

	time.Sleep(2 * time.Millisecond)
	req3 := httptest.NewRequest(http.MethodPost, "/v1/bible/notes", bytes.NewBufferString(`{"bookCode":"ROM","chapter":8,"verse":"1","note":"Nenhuma condenação"}`))
	req3.Header.Set("Authorization", "Bearer dev:user-1")
	rec3 := httptest.NewRecorder()
	authRouter.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusCreated {
		t.Fatalf("create note 3 status = %d", rec3.Code)
	}

	// Filter by bookCode PSA with pagination limit=1.
	listReq1 := httptest.NewRequest(http.MethodGet, "/v1/bible/notes?bookCode=PSA&limit=1", nil)
	listReq1.Header.Set("Authorization", "Bearer dev:user-1")
	listRec1 := httptest.NewRecorder()
	authRouter.ServeHTTP(listRec1, listReq1)
	if listRec1.Code != http.StatusOK {
		t.Fatalf("list page 1 status = %d", listRec1.Code)
	}
	var page1 ListNotesResult
	if err := json.NewDecoder(listRec1.Body).Decode(&page1); err != nil {
		t.Fatalf("decode page 1: %v", err)
	}
	if len(page1.Items) != 1 || page1.Items[0].Chapter != 46 || page1.NextCursor == nil {
		t.Fatalf("unexpected page 1: %+v", page1)
	}

	// Using cursor with different filter fails 400 invalid_cursor.
	badCurReq := httptest.NewRequest(http.MethodGet, "/v1/bible/notes?bookCode=ROM&cursor="+*page1.NextCursor, nil)
	badCurReq.Header.Set("Authorization", "Bearer dev:user-1")
	badCurRec := httptest.NewRecorder()
	authRouter.ServeHTTP(badCurRec, badCurReq)
	if badCurRec.Code != http.StatusBadRequest {
		t.Fatalf("mismatched cursor status = %d, want 400", badCurRec.Code)
	}

	// Next page with same filter returns note1.
	listReq2 := httptest.NewRequest(http.MethodGet, "/v1/bible/notes?bookCode=PSA&limit=1&cursor="+*page1.NextCursor, nil)
	listReq2.Header.Set("Authorization", "Bearer dev:user-1")
	listRec2 := httptest.NewRecorder()
	authRouter.ServeHTTP(listRec2, listReq2)
	if listRec2.Code != http.StatusOK {
		t.Fatalf("list page 2 status = %d", listRec2.Code)
	}
	var page2 ListNotesResult
	_ = json.NewDecoder(listRec2.Body).Decode(&page2)
	if len(page2.Items) != 1 || page2.Items[0].ID != note1.ID || page2.NextCursor != nil {
		t.Fatalf("unexpected page 2: %+v", page2)
	}

	// Filter by bookCode + chapter.
	chapReq := httptest.NewRequest(http.MethodGet, "/v1/bible/notes?bookCode=PSA&chapter=23", nil)
	chapReq.Header.Set("Authorization", "Bearer dev:user-1")
	chapRec := httptest.NewRecorder()
	authRouter.ServeHTTP(chapRec, chapReq)
	var chapRes ListNotesResult
	_ = json.NewDecoder(chapRec.Body).Decode(&chapRes)
	if len(chapRes.Items) != 1 || chapRes.Items[0].ID != note1.ID {
		t.Fatalf("unexpected chapter filter result: %+v", chapRes)
	}

	// User-2 isolation: list empty, delete user-1 note -> 404.
	u2List := httptest.NewRequest(http.MethodGet, "/v1/bible/notes", nil)
	u2List.Header.Set("Authorization", "Bearer dev:user-2")
	u2ListRec := httptest.NewRecorder()
	authRouter.ServeHTTP(u2ListRec, u2List)
	var u2Res ListNotesResult
	_ = json.NewDecoder(u2ListRec.Body).Decode(&u2Res)
	if len(u2Res.Items) != 0 {
		t.Fatalf("expected 0 notes for user-2, got %d", len(u2Res.Items))
	}

	u2Del := httptest.NewRequest(http.MethodDelete, "/v1/bible/notes/"+note1.ID, nil)
	u2Del.Header.Set("Authorization", "Bearer dev:user-2")
	u2DelRec := httptest.NewRecorder()
	authRouter.ServeHTTP(u2DelRec, u2Del)
	if u2DelRec.Code != http.StatusNotFound {
		t.Fatalf("cross-user delete status = %d, want 404", u2DelRec.Code)
	}

	// User-1 deletes note1 -> 204, deleting again -> 404.
	delReq := httptest.NewRequest(http.MethodDelete, "/v1/bible/notes/"+note1.ID, nil)
	delReq.Header.Set("Authorization", "Bearer dev:user-1")
	delRec := httptest.NewRecorder()
	authRouter.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, want 204", delRec.Code)
	}

	delAgain := httptest.NewRequest(http.MethodDelete, "/v1/bible/notes/"+note1.ID, nil)
	delAgain.Header.Set("Authorization", "Bearer dev:user-1")
	delAgainRec := httptest.NewRecorder()
	authRouter.ServeHTTP(delAgainRec, delAgain)
	if delAgainRec.Code != http.StatusNotFound {
		t.Fatalf("delete again status = %d, want 404", delAgainRec.Code)
	}
}
