package family

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

type fakeSummaryReader struct {
	summaries map[string]RawSummary
}

func (f *fakeSummaryReader) ReadFamilySummary(_ context.Context, uid string) (RawSummary, error) {
	return f.summaries[uid], nil
}

type fakeItemsReader struct {
	books []SharedMediaItem
	media []SharedMediaItem
}

func (f *fakeItemsReader) ListBooks(_ context.Context, _ string, _ *catalog.MediaStatus, _ int, _ string) (ListItemsResult, error) {
	return ListItemsResult{Items: f.books}, nil
}

func (f *fakeItemsReader) ListMedia(_ context.Context, _ string, mediaType catalog.MediaType, _ *catalog.MediaStatus, _ int, _ string) (ListItemsResult, error) {
	out := make([]SharedMediaItem, 0)
	for _, item := range f.media {
		if item.Type == mediaType {
			out = append(out, item)
		}
	}
	return ListItemsResult{Items: out}, nil
}

type fakeNameReader struct {
	names map[string]string
}

func (f *fakeNameReader) ResolveDisplayName(_ context.Context, identity httpapi.AuthIdentity) string {
	return f.names[identity.UID]
}

func withIdentity(r *http.Request, uid, displayName string) *http.Request {
	return r.WithContext(httpapi.WithAuthIdentity(r.Context(), httpapi.AuthIdentity{
		UID:         uid,
		DisplayName: displayName,
		Email:       uid + "@example.com",
	}))
}

func newTestHandler(nowFn func() time.Time) (*Handler, *MemoryRepository) {
	repo := NewMemoryRepository()
	if nowFn != nil {
		repo.now = nowFn
	}
	summary := &fakeSummaryReader{
		summaries: map[string]RawSummary{
			"alice": {
				Books: books.Summary{Total: 10, Completed: 4, InProgress: 2, Planned: 4, PagesReadTotal: 1200},
				Media: catalog.Summary{Total: 8, Movies: 5, Series: 3, Planned: 2, InProgress: 2, Completed: 4},
				Bible: bible.Summary{ChaptersRead: 120, TotalChapters: 1189, CompletedBooks: 3},
				Reading: FamilyReadingSummary{
					CurrentStreakDays: 7,
					LongestStreakDays: 14,
					Today:             "2026-12-23",
					RecentDays:        map[string]int{"2026-12-23": 25},
					WeeklyPagesRead:   140,
				},
				UpdatedAt: time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC),
			},
		},
	}
	items := &fakeItemsReader{
		books: []SharedMediaItem{{ID: "b1", Type: catalog.MediaTypeBook, Title: "O Peregrino", Status: catalog.StatusCompleted}},
		media: []SharedMediaItem{
			{ID: "m1", Type: catalog.MediaTypeMovie, Title: "Interestelar", Status: catalog.StatusCompleted},
			{ID: "s1", Type: catalog.MediaTypeSeries, Title: "The Chosen", Status: catalog.StatusInProgress},
		},
	}
	names := &fakeNameReader{names: map[string]string{"alice": "Alice Silva", "bob": "Bob Silva"}}
	return NewHandler(HandlerDeps{
		Repo:          repo,
		SummaryReader: summary,
		ItemsReader:   items,
		NameReader:    names,
	}), repo
}

func doJSON(t *testing.T, handler http.HandlerFunc, method, path string, pathValues map[string]string, body any, uid, displayName string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode request: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	for k, v := range pathValues {
		req.SetPathValue(k, v)
	}
	req = withIdentity(req, uid, displayName)
	rec := httptest.NewRecorder()
	handler(rec, req)
	return rec
}

func TestInviteAcceptVisibilityAndRemovalLifecycle(t *testing.T) {
	now := time.Date(2026, 12, 23, 15, 0, 0, 0, time.UTC)
	h, repo := newTestHandler(func() time.Time { return now })

	// 1. Alice creates an invite for Bob as "parent" (she is mother -> Bob is child; she shares bible + books + movies, NOT series or reading activity)
	createRec := doJSON(t, h.CreateInvite, http.MethodPost, "/v1/family/invites", nil, map[string]any{
		"relationship":      "child",
		"relationshipLabel": "Filho querido",
		"visibility": Visibility{
			ShareBible:           true,
			ShareBooks:           true,
			ShareMovies:          true,
			ShareSeries:          false,
			ShareReadingActivity: false,
		},
		"note": "Vamos acompanhar juntos!",
	}, "alice", "Alice Silva")
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create invite expected 201, got %d: %s", createRec.Code, createRec.Body.String())
	}
	var created Invite
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode invite: %v", err)
	}
	if created.Status != InviteStatusPending || created.Code == "" {
		t.Fatalf("unexpected invite: %+v", created)
	}

	// 2. Bob previews the invite — no email or uid should leak.
	prevRec := doJSON(t, h.PreviewInvite, http.MethodGet, "/v1/family/invites/"+created.Code+"/preview", map[string]string{"code": created.Code}, nil, "bob", "Bob Silva")
	if prevRec.Code != http.StatusOK {
		t.Fatalf("preview expected 200, got %d: %s", prevRec.Code, prevRec.Body.String())
	}
	var preview InvitePreview
	if err := json.Unmarshal(prevRec.Body.Bytes(), &preview); err != nil {
		t.Fatalf("decode preview: %v", err)
	}
	if preview.InviterDisplayName != "Alice Silva" || preview.SuggestedRelationship != RelationshipParent {
		t.Fatalf("unexpected preview: %+v", preview)
	}
	if bytes.Contains(prevRec.Body.Bytes(), []byte("alice@example.com")) {
		t.Fatalf("preview leaked inviter email: %s", prevRec.Body.String())
	}

	// 3. Alice cannot accept her own invite.
	selfAccept := doJSON(t, h.AcceptInvite, http.MethodPost, "/v1/family/invites/"+created.Code+"/accept", map[string]string{"code": created.Code}, map[string]any{
		"relationship": "parent",
		"visibility":   Visibility{ShareBible: true},
	}, "alice", "Alice Silva")
	if selfAccept.Code != http.StatusConflict {
		t.Fatalf("self accept expected 409, got %d", selfAccept.Code)
	}

	// 4. Bob accepts the invite sharing only Bible.
	acceptRec := doJSON(t, h.AcceptInvite, http.MethodPost, "/v1/family/invites/"+created.Code+"/accept", map[string]string{"code": created.Code}, map[string]any{
		"relationship": "parent",
		"visibility": Visibility{
			ShareBible:           true,
			ShareBooks:           false,
			ShareMovies:          false,
			ShareSeries:          false,
			ShareReadingActivity: false,
		},
	}, "bob", "Bob Silva")
	if acceptRec.Code != http.StatusOK {
		t.Fatalf("accept expected 200, got %d: %s", acceptRec.Code, acceptRec.Body.String())
	}
	var bobView Member
	if err := json.Unmarshal(acceptRec.Body.Bytes(), &bobView); err != nil {
		t.Fatalf("decode member: %v", err)
	}
	if bobView.MemberUID != "alice" || !bobView.TheirVisibility.ShareBooks || bobView.TheirVisibility.ShareSeries {
		t.Fatalf("unexpected bobView: %+v", bobView)
	}

	// 5. Re-accepting returns 410 Gone.
	againRec := doJSON(t, h.AcceptInvite, http.MethodPost, "/v1/family/invites/"+created.Code+"/accept", map[string]string{"code": created.Code}, map[string]any{
		"relationship": "friend",
		"visibility":   Visibility{},
	}, "carol", "Carol")
	if againRec.Code != http.StatusGone {
		t.Fatalf("reuse invite expected 410, got %d", againRec.Code)
	}

	// 6. Bob fetches Alice's overview — series & reading must be withheld.
	ovRec := doJSON(t, h.GetMemberOverview, http.MethodGet, "/v1/family/members/alice/overview", map[string]string{"memberUid": "alice"}, nil, "bob", "Bob Silva")
	if ovRec.Code != http.StatusOK {
		t.Fatalf("overview expected 200, got %d: %s", ovRec.Code, ovRec.Body.String())
	}
	var ov MemberOverview
	if err := json.Unmarshal(ovRec.Body.Bytes(), &ov); err != nil {
		t.Fatalf("decode overview: %v", err)
	}
	if ov.Books == nil || ov.Bible == nil {
		t.Fatalf("expected books and bible to be visible: %+v", ov)
	}
	if ov.Reading != nil {
		t.Fatalf("expected reading activity to be hidden: %+v", ov.Reading)
	}
	if ov.Media == nil || ov.Media.MoviesCount == nil || *ov.Media.MoviesCount != 5 || ov.Media.SeriesCount != nil || ov.Media.Total != nil {
		t.Fatalf("expected only moviesCount to be visible: %+v", ov.Media)
	}

	// 7. Bob can list Alice's books and movies, but series is 403 visibility_restricted.
	booksRec := doJSON(t, h.ListMemberItems, http.MethodGet, "/v1/family/members/alice/items?type=book", map[string]string{"memberUid": "alice"}, nil, "bob", "Bob Silva")
	if booksRec.Code != http.StatusOK {
		t.Fatalf("books expected 200, got %d", booksRec.Code)
	}
	seriesRec := doJSON(t, h.ListMemberItems, http.MethodGet, "/v1/family/members/alice/items?type=series", map[string]string{"memberUid": "alice"}, nil, "bob", "Bob Silva")
	if seriesRec.Code != http.StatusForbidden {
		t.Fatalf("series expected 403, got %d: %s", seriesRec.Code, seriesRec.Body.String())
	}

	// 8. Alice updates her visibility to enable series & disable books — reflected immediately in Bob's view!
	patchRec := doJSON(t, h.UpdateMember, http.MethodPatch, "/v1/family/members/bob", map[string]string{"memberUid": "bob"}, map[string]any{
		"visibility": Visibility{
			ShareBible:           true,
			ShareBooks:           false,
			ShareMovies:          true,
			ShareSeries:          true,
			ShareReadingActivity: true,
		},
	}, "alice", "Alice Silva")
	if patchRec.Code != http.StatusOK {
		t.Fatalf("patch expected 200, got %d: %s", patchRec.Code, patchRec.Body.String())
	}
	seriesAfter := doJSON(t, h.ListMemberItems, http.MethodGet, "/v1/family/members/alice/items?type=series", map[string]string{"memberUid": "alice"}, nil, "bob", "Bob Silva")
	if seriesAfter.Code != http.StatusOK {
		t.Fatalf("series after patch expected 200, got %d", seriesAfter.Code)
	}
	booksAfter := doJSON(t, h.ListMemberItems, http.MethodGet, "/v1/family/members/alice/items?type=book", map[string]string{"memberUid": "alice"}, nil, "bob", "Bob Silva")
	if booksAfter.Code != http.StatusForbidden {
		t.Fatalf("books after patch expected 403, got %d", booksAfter.Code)
	}

	// 9. Removing the member removes both sides bilaterally.
	delRec := doJSON(t, h.RemoveMember, http.MethodDelete, "/v1/family/members/alice", map[string]string{"memberUid": "alice"}, nil, "bob", "Bob Silva")
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("delete expected 204, got %d", delRec.Code)
	}
	if _, err := repo.GetMember(context.Background(), "alice", "bob"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected alice->bob removed, got %v", err)
	}
	if _, err := repo.GetMember(context.Background(), "bob", "alice"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected bob->alice removed, got %v", err)
	}
}

func TestInviteExpiryRevokeAndPurge(t *testing.T) {
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	h, repo := newTestHandler(func() time.Time { return now })

	// Create and expire
	createRec := doJSON(t, h.CreateInvite, http.MethodPost, "/v1/family/invites", nil, map[string]any{
		"relationship": "friend",
		"visibility":   Visibility{ShareBooks: true},
	}, "alice", "Alice")
	var inv Invite
	_ = json.Unmarshal(createRec.Body.Bytes(), &inv)

	now = now.Add(InviteTTL + time.Minute)
	prevRec := doJSON(t, h.PreviewInvite, http.MethodGet, "/v1/family/invites/"+inv.Code+"/preview", map[string]string{"code": inv.Code}, nil, "bob", "Bob")
	if prevRec.Code != http.StatusGone {
		t.Fatalf("expired preview expected 410, got %d", prevRec.Code)
	}

	// Create and revoke
	createRec2 := doJSON(t, h.CreateInvite, http.MethodPost, "/v1/family/invites", nil, map[string]any{
		"relationship": "sibling",
		"visibility":   Visibility{ShareBible: true},
	}, "alice", "Alice")
	var inv2 Invite
	_ = json.Unmarshal(createRec2.Body.Bytes(), &inv2)

	revRec := doJSON(t, h.RevokeInvite, http.MethodDelete, "/v1/family/invites/"+inv2.Code, map[string]string{"code": inv2.Code}, nil, "alice", "Alice")
	if revRec.Code != http.StatusNoContent {
		t.Fatalf("revoke expected 204, got %d", revRec.Code)
	}
	prevRev := doJSON(t, h.PreviewInvite, http.MethodGet, "/v1/family/invites/"+inv2.Code+"/preview", map[string]string{"code": inv2.Code}, nil, "bob", "Bob")
	if prevRev.Code != http.StatusGone {
		t.Fatalf("revoked preview expected 410, got %d", prevRev.Code)
	}

	// Purge user removes invites and peer links
	createRec3 := doJSON(t, h.CreateInvite, http.MethodPost, "/v1/family/invites", nil, map[string]any{
		"relationship": "spouse",
		"visibility":   Visibility{ShareBooks: true},
	}, "alice", "Alice")
	var inv3 Invite
	_ = json.Unmarshal(createRec3.Body.Bytes(), &inv3)
	_ = doJSON(t, h.AcceptInvite, http.MethodPost, "/v1/family/invites/"+inv3.Code+"/accept", map[string]string{"code": inv3.Code}, map[string]any{
		"relationship": "spouse",
		"visibility":   Visibility{ShareBooks: true},
	}, "bob", "Bob")

	repo.PurgeUser("alice")
	bobMembers, _ := repo.ListMembers(context.Background(), "bob")
	if len(bobMembers) != 0 {
		t.Fatalf("expected bob members purged after alice deleted, got %d", len(bobMembers))
	}
	aliceInvites, _ := repo.ListInvites(context.Background(), "alice")
	if len(aliceInvites) != 0 {
		t.Fatalf("expected alice invites purged, got %d", len(aliceInvites))
	}
}
