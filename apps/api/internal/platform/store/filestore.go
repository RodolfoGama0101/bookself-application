package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

// FileStore provides thread-safe atomic JSON persistence for local development.
type FileStore[T any] struct {
	mu   sync.Mutex
	path string
}

func NewFileStore[T any](path string) *FileStore[T] {
	return &FileStore[T]{path: path}
}

func (s *FileStore[T]) Load() (T, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var zero T
	raw, err := os.ReadFile(s.path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return zero, false, nil
		}
		return zero, false, fmt.Errorf("read store file %q: %w", s.path, err)
	}

	var data T
	if err := json.Unmarshal(raw, &data); err != nil {
		return zero, false, fmt.Errorf("decode store file %q: %w", s.path, err)
	}

	return data, true, nil
}

func (s *FileStore[T]) Save(data T) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	dir := filepath.Dir(s.path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create store directory %q: %w", dir, err)
	}

	encoded, err := json.MarshalIndent(data, "", "  ")
	if err != nil {
		return fmt.Errorf("encode store snapshot: %w", err)
	}

	tmpFile, err := os.CreateTemp(dir, ".bookself-*.tmp")
	if err != nil {
		return fmt.Errorf("create temp file in %q: %w", dir, err)
	}
	tmpPath := tmpFile.Name()

	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if _, err := tmpFile.Write(encoded); err != nil {
		_ = tmpFile.Close()
		return fmt.Errorf("write temp store file: %w", err)
	}
	if err := tmpFile.Close(); err != nil {
		return fmt.Errorf("close temp store file: %w", err)
	}

	if err := os.Rename(tmpPath, s.path); err != nil {
		return fmt.Errorf("replace store file %q: %w", s.path, err)
	}

	cleanup = false
	return nil
}
