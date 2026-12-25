package rankings

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

type fakeItemStore struct {
	items map[string]map[string]ItemSnapshot
}

func newFakeItemStore() *fakeItemStore {
	return &fakeItemStore{items: make(map[string]map[string]ItemSnapshot)}
}

func (f *fakeItemStore) put(uid string, item ItemSnapshot) {
	if _, ok := f.items[uid]; !ok {
		f.items[uid] = make(map[string]ItemSnapshot)
	}
	f.items[uid][item.ID] = item
}

func (f *fakeItemStore) GetItem(uid, itemID string) (ItemSnapshot, bool) {
	it, ok := f.items[uid][itemID]
	return it, ok
}

func (f *fakeItemStore) SetRankSummary(uid, itemID string, summary *catalog.ItemRankSummary) {
	it, ok := f.items[uid][itemID]
	if !ok {
		return
	}
	it.RankSummary = catalog.CloneItemRankSummary(summary)
	f.items[uid][itemID] = it
}

func TestRankingsFullLifecycle(t *testing.T) {
	repo := NewMemoryRepository()
	store := newFakeItemStore()
	repo.SetItemStore(store)

	uid := "user-1"
	author := "C. S. Lewis"
	director := "Christopher Nolan"
	rating5 := 5
	store.put(uid, ItemSnapshot{ID: "b1", Type: catalog.MediaTypeBook, Status: catalog.StatusCompleted, Title: "Mero Cristianismo", Creator: &author, Rating: &rating5})
	store.put(uid, ItemSnapshot{ID: "b2", Type: catalog.MediaTypeBook, Status: catalog.StatusCompleted, Title: "Cartas de um Diabo", Creator: &author, Rating: &rating5})
	store.put(uid, ItemSnapshot{ID: "b3", Type: catalog.MediaTypeBook, Status: catalog.StatusInProgress, Title: "Em andamento", Creator: &author})
	store.put(uid, ItemSnapshot{ID: "m1", Type: catalog.MediaTypeMovie, Status: catalog.StatusCompleted, Title: "Interestelar", Creator: &director, Rating: &rating5})

	ctx := context.Background()

	// Reject non-completed book.
	if _, err := repo.AddEntry(ctx, uid, "book_2026", AddEntryInput{MediaItemID: "b3"}); !errors.Is(err, ErrItemNotCompleted) {
		t.Fatalf("expected ErrItemNotCompleted, got %v", err)
	}
	// Reject movie inside book ranking.
	if _, err := repo.AddEntry(ctx, uid, "book_2026", AddEntryInput{MediaItemID: "m1"}); !errors.Is(err, ErrItemTypeMismatch) {
		t.Fatalf("expected ErrItemTypeMismatch, got %v", err)
	}

	// Add two books to 2026 ranking.
	rk, err := repo.AddEntry(ctx, uid, "book_2026", AddEntryInput{MediaItemID: "b1", Note: "Mudou meu ano"})
	if err != nil {
		t.Fatalf("add b1: %v", err)
	}
	if len(rk.Entries) != 1 || rk.Entries[0].Position != 1 {
		t.Fatalf("unexpected ranking after b1: %+v", rk)
	}

	pos1 := 1
	rk, err = repo.AddEntry(ctx, uid, "book_2026", AddEntryInput{MediaItemID: "b2", Position: &pos1})
	if err != nil {
		t.Fatalf("add b2 at pos 1: %v", err)
	}
	if rk.Entries[0].MediaItemID != "b2" || rk.Entries[1].MediaItemID != "b1" {
		t.Fatalf("expected [b2, b1], got [%s, %s]", rk.Entries[0].MediaItemID, rk.Entries[1].MediaItemID)
	}

	// Verify denormalized rankSummary synced automatically.
	b1, _ := store.GetItem(uid, "b1")
	if b1.RankSummary == nil || len(b1.RankSummary.Years) != 1 || b1.RankSummary.Years[0].Position != 2 {
		t.Fatalf("expected b1 rankSummary #2 in 2026, got %+v", b1.RankSummary)
	}

	// Promote b1 from 2026 to all-time, carrying over the annual note.
	allTime, err := repo.PromoteToAllTime(ctx, uid, catalog.MediaTypeBook, PromoteInput{
		MediaItemID: "b1",
		SourceYear:  2026,
	})
	if err != nil {
		t.Fatalf("promote b1: %v", err)
	}
	if len(allTime.Entries) != 1 || allTime.Entries[0].SourceYear == nil || *allTime.Entries[0].SourceYear != 2026 {
		t.Fatalf("expected sourceYear 2026 on all-time entry, got %+v", allTime.Entries[0])
	}
	if allTime.Entries[0].Note != "Mudou meu ano" {
		t.Fatalf("expected note to carry over, got %q", allTime.Entries[0].Note)
	}

	// Removing from 2026 must NOT remove from all-time.
	if _, err := repo.RemoveEntry(ctx, uid, "book_2026", "b1"); err != nil {
		t.Fatalf("remove b1 from 2026: %v", err)
	}
	allTimeAfter, err := repo.Get(ctx, uid, "book_all_time")
	if err != nil || len(allTimeAfter.Entries) != 1 {
		t.Fatalf("expected b1 to remain in all_time, got %+v (err=%v)", allTimeAfter, err)
	}
	b1After, _ := store.GetItem(uid, "b1")
	if b1After.RankSummary == nil || b1After.RankSummary.AllTimePosition == nil || *b1After.RankSummary.AllTimePosition != 1 || len(b1After.RankSummary.Years) != 0 {
		t.Fatalf("expected only all-time #1 on b1, got %+v", b1After.RankSummary)
	}

	// Movie ranking stays completely separate.
	if _, err := repo.AddEntry(ctx, uid, "movie_2026", AddEntryInput{MediaItemID: "m1"}); err != nil {
		t.Fatalf("add m1: %v", err)
	}
	bookLists, _ := repo.List(ctx, uid, catalog.MediaTypeBook)
	movieLists, _ := repo.List(ctx, uid, catalog.MediaTypeMovie)
	if len(bookLists) != 2 || len(movieLists) != 1 {
		t.Fatalf("unexpected list counts: books=%d movies=%d", len(bookLists), len(movieLists))
	}
	if bookLists[0].Scope != ScopeAllTime {
		t.Fatalf("expected all_time first in list, got %s", bookLists[0].Scope)
	}

	// Reorder validation.
	if _, err := repo.Reorder(ctx, uid, "book_2026", ReorderInput{OrderedMediaItemIDs: []string{"wrong"}}); !errors.Is(err, ErrInvalidOrder) {
		t.Fatalf("expected ErrInvalidOrder, got %v", err)
	}

	// Deleting item cleans all rankings referencing it.
	repo.RemoveItemFromAllRankings(uid, "b1")
	allTimeEmpty, _ := repo.Get(ctx, uid, "book_all_time")
	if len(allTimeEmpty.Entries) != 0 {
		t.Fatalf("expected empty all_time after item deletion, got %+v", allTimeEmpty.Entries)
	}
}

func TestRankingsHandler(t *testing.T) {
	repo := NewMemoryRepository()
	store := newFakeItemStore()
	repo.SetItemStore(store)
	store.put("u1", ItemSnapshot{ID: "m1", Type: catalog.MediaTypeMovie, Status: catalog.StatusCompleted, Title: "Duna"})

	handler := NewHandler(repo)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/rankings", handler.List)
	mux.HandleFunc("GET /v1/rankings/{rankingId}", handler.Get)
	mux.HandleFunc("POST /v1/rankings/{rankingId}/entries", handler.AddEntry)

	body, _ := json.Marshal(map[string]any{"mediaItemId": "m1", "note": "Cinema absurdo"})
	req := httptest.NewRequest(http.MethodPost, "/v1/rankings/movie_2026/entries", bytes.NewReader(body))
	req = req.WithContext(httpapi.WithUserID(req.Context(), "u1"))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	getReq := httptest.NewRequest(http.MethodGet, "/v1/rankings/movie_2025", nil)
	getReq = getReq.WithContext(httpapi.WithUserID(getReq.Context(), "u1"))
	getRec := httptest.NewRecorder()
	mux.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for empty ranking, got %d: %s", getRec.Code, getRec.Body.String())
	}
}
