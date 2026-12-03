package store

import (
	"path/filepath"
	"testing"
)

type sampleSnapshot struct {
	Count int    `json:"count"`
	Name  string `json:"name"`
}

func TestFileStoreRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "data.json")
	fs := NewFileStore[sampleSnapshot](path)

	_, found, err := fs.Load()
	if err != nil {
		t.Fatalf("unexpected load error on missing file: %v", err)
	}
	if found {
		t.Fatalf("expected found=false for non-existent file")
	}

	want := sampleSnapshot{Count: 42, Name: "bookself"}
	if err := fs.Save(want); err != nil {
		t.Fatalf("save failed: %v", err)
	}

	got, found, err := fs.Load()
	if err != nil {
		t.Fatalf("load after save failed: %v", err)
	}
	if !found {
		t.Fatalf("expected found=true after save")
	}
	if got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}
