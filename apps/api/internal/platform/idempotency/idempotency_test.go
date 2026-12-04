package idempotency

import (
	"errors"
	"testing"
	"time"
)

func TestDocIDAndHashPayload(t *testing.T) {
	id1 := DocID("books.create", "req-1")
	id2 := DocID("books.create", "req-1")
	id3 := DocID("books.update:b1", "req-1")

	if id1 == "" || id1 != id2 {
		t.Fatalf("DocID should be deterministic, got %q and %q", id1, id2)
	}
	if id1 == id3 {
		t.Fatalf("DocID should differ across operations")
	}

	h1, err := HashPayload(map[string]any{"title": "Livro", "pages": 120})
	if err != nil {
		t.Fatalf("HashPayload failed: %v", err)
	}
	h2, err := HashPayload(map[string]any{"pages": 120, "title": "Livro"})
	if err != nil {
		t.Fatalf("HashPayload failed: %v", err)
	}
	if h1 != h2 {
		t.Fatalf("HashPayload should normalize map key ordering")
	}
}

func TestMemoryStoreHitMissAndConflict(t *testing.T) {
	store := NewMemoryStore()
	now := time.Date(2026, 12, 4, 18, 0, 0, 0, time.UTC)

	rec, hit, err := store.Get("u1", "books.create", "k1", "hash-1")
	if err != nil || hit || rec != nil {
		t.Fatalf("expected miss, got rec=%v hit=%v err=%v", rec, hit, err)
	}

	type sampleResp struct {
		ID    string `json:"id"`
		Title string `json:"title"`
	}
	if err := store.Save("u1", "books.create", "k1", "hash-1", "book-1", sampleResp{ID: "book-1", Title: "Confissões"}, now); err != nil {
		t.Fatalf("Save failed: %v", err)
	}

	rec, hit, err = store.Get("u1", "books.create", "k1", "hash-1")
	if err != nil || !hit || rec == nil {
		t.Fatalf("expected hit, got rec=%v hit=%v err=%v", rec, hit, err)
	}
	decoded, err := DecodeResponse[sampleResp](rec)
	if err != nil {
		t.Fatalf("DecodeResponse failed: %v", err)
	}
	if decoded.ID != "book-1" || decoded.Title != "Confissões" {
		t.Fatalf("unexpected decoded response: %+v", decoded)
	}

	if _, _, err := store.Get("u1", "books.create", "k1", "hash-other"); !errors.Is(err, ErrConflict) {
		t.Fatalf("expected ErrConflict, got %v", err)
	}
}
