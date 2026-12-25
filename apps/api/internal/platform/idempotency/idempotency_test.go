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
	now := time.Now().UTC()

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

func TestMemoryStoreExpiresAfterTTLAndPurgeUser(t *testing.T) {
	store := NewMemoryStore()
	expiredAt := time.Now().UTC().Add(-DefaultTTL - time.Minute)
	if err := store.Save("u1", "books.create", "expired-key", "h1", "b1", map[string]string{"id": "b1"}, expiredAt); err != nil {
		t.Fatalf("Save expired failed: %v", err)
	}

	rec, hit, err := store.Get("u1", "books.create", "expired-key", "h1")
	if err != nil || hit || rec != nil {
		t.Fatalf("expected expired record to miss, got rec=%v hit=%v err=%v", rec, hit, err)
	}

	now := time.Now().UTC()
	if err := store.Save("u1", "books.create", "live-1", "h1", "b1", map[string]string{"id": "b1"}, now); err != nil {
		t.Fatalf("Save live-1 failed: %v", err)
	}
	if err := store.Save("u2", "books.create", "live-2", "h2", "b2", map[string]string{"id": "b2"}, now); err != nil {
		t.Fatalf("Save live-2 failed: %v", err)
	}
	if purged := store.PurgeUser("u1"); purged != 1 {
		t.Fatalf("expected 1 purged record for u1, got %d", purged)
	}
	if _, hit, _ := store.Get("u2", "books.create", "live-2", "h2"); !hit {
		t.Fatalf("expected u2 record to remain after purging u1")
	}
}
