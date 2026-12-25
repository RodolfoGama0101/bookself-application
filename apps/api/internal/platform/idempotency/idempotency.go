package idempotency

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"cloud.google.com/go/firestore"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

var ErrConflict = errors.New("idempotency key already used with a different request payload")

const DefaultTTL = 24 * time.Hour

type Record struct {
	Key          string    `firestore:"key"`
	Operation    string    `firestore:"operation"`
	RequestHash  string    `firestore:"requestHash"`
	ResourceID   string    `firestore:"resourceId,omitempty"`
	ResponseJSON []byte    `firestore:"responseJson,omitempty"`
	CreatedAt    time.Time `firestore:"createdAt"`
	ExpiresAt    time.Time `firestore:"expiresAt"`
}

func DocID(operation, key string) string {
	sum := sha256.Sum256([]byte(operation + "\x00" + key))
	return hex.EncodeToString(sum[:])
}

func HashPayload(v any) (string, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return "", fmt.Errorf("marshal idempotency payload: %w", err)
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:]), nil
}

func Collection(client *firestore.Client, uid string) *firestore.CollectionRef {
	return client.Collection("users").Doc(uid).Collection("idempotencyKeys")
}

func CheckSnapshot(snap *firestore.DocumentSnapshot, requestHash string) (*Record, bool, error) {
	if snap == nil || !snap.Exists() {
		return nil, false, nil
	}

	var rec Record
	if err := snap.DataTo(&rec); err != nil {
		return nil, false, fmt.Errorf("decode idempotency record: %w", err)
	}
	if rec.RequestHash != requestHash {
		return nil, false, ErrConflict
	}
	if !rec.ExpiresAt.IsZero() && time.Now().UTC().After(rec.ExpiresAt) {
		return nil, false, nil
	}
	return &rec, true, nil
}

func CheckInTx(tx *firestore.Transaction, ref *firestore.DocumentRef, requestHash string) (*Record, bool, error) {
	snap, err := tx.Get(ref)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return nil, false, nil
		}
		return nil, false, fmt.Errorf("read idempotency record: %w", err)
	}

	return CheckSnapshot(snap, requestHash)
}

func SaveInTx(
	tx *firestore.Transaction,
	ref *firestore.DocumentRef,
	key, operation, requestHash, resourceID string,
	response any,
	now time.Time,
) error {
	var encoded []byte
	if response != nil {
		raw, err := json.Marshal(response)
		if err != nil {
			return fmt.Errorf("marshal idempotency response: %w", err)
		}
		encoded = raw
	}

	rec := Record{
		Key:          key,
		Operation:    operation,
		RequestHash:  requestHash,
		ResourceID:   resourceID,
		ResponseJSON: encoded,
		CreatedAt:    now,
		ExpiresAt:    now.Add(DefaultTTL),
	}
	if err := tx.Set(ref, rec); err != nil {
		return fmt.Errorf("write idempotency record: %w", err)
	}
	return nil
}

func DecodeResponse[T any](rec *Record) (T, error) {
	var out T
	if rec == nil || len(rec.ResponseJSON) == 0 {
		return out, errors.New("empty idempotency response")
	}
	if err := json.Unmarshal(rec.ResponseJSON, &out); err != nil {
		return out, fmt.Errorf("decode idempotency response: %w", err)
	}
	return out, nil
}

type MemoryStore struct {
	mu      sync.Mutex
	records map[string]Record
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		records: make(map[string]Record),
	}
}

func (s *MemoryStore) key(uid, operation, idempotencyKey string) string {
	return uid + "\x00" + DocID(operation, idempotencyKey)
}

func (s *MemoryStore) Get(uid, operation, idempotencyKey, requestHash string) (*Record, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	mapKey := s.key(uid, operation, idempotencyKey)
	rec, ok := s.records[mapKey]
	if !ok {
		return nil, false, nil
	}
	if !rec.ExpiresAt.IsZero() && time.Now().UTC().After(rec.ExpiresAt) {
		delete(s.records, mapKey)
		return nil, false, nil
	}
	if rec.RequestHash != requestHash {
		return nil, false, ErrConflict
	}
	cloned := rec
	cloned.ResponseJSON = append([]byte(nil), rec.ResponseJSON...)
	return &cloned, true, nil
}

func (s *MemoryStore) Save(
	uid, operation, idempotencyKey, requestHash, resourceID string,
	response any,
	now time.Time,
) error {
	var encoded []byte
	if response != nil {
		raw, err := json.Marshal(response)
		if err != nil {
			return fmt.Errorf("marshal idempotency response: %w", err)
		}
		encoded = raw
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.records[s.key(uid, operation, idempotencyKey)] = Record{
		Key:          idempotencyKey,
		Operation:    operation,
		RequestHash:  requestHash,
		ResourceID:   resourceID,
		ResponseJSON: encoded,
		CreatedAt:    now,
		ExpiresAt:    now.Add(DefaultTTL),
	}
	return nil
}

func (s *MemoryStore) PurgeUser(uid string) int {
	if s == nil || uid == "" {
		return 0
	}
	prefix := uid + "\x00"
	s.mu.Lock()
	defer s.mu.Unlock()
	deleted := 0
	for k := range s.records {
		if strings.HasPrefix(k, prefix) {
			delete(s.records, k)
			deleted++
		}
	}
	return deleted
}
