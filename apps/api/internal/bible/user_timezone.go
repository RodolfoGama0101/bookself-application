package bible

import (
	"context"
	"fmt"

	"cloud.google.com/go/firestore"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

func (r *MemoryRepository) UserTimezone(_ context.Context, uid string) (string, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return accountLocation(r.timezones[uid]).String(), nil
}

func (r *MemoryRepository) SetUserTimezone(_ context.Context, uid, timezone string) error {
	if _, err := timezoneLocation(timezone); err != nil {
		return err
	}
	r.mu.Lock()
	r.timezones[uid] = timezone
	r.mu.Unlock()
	r.notifyChange()
	return nil
}

func (r *FirestoreRepository) UserTimezone(ctx context.Context, uid string) (string, error) {
	snap, err := r.userDoc(uid).Get(ctx)
	if status.Code(err) == codes.NotFound {
		return DefaultTimezone, nil
	}
	if err != nil {
		return "", fmt.Errorf("read user timezone: %w", err)
	}
	timezone, _ := snap.Data()["timezone"].(string)
	return accountLocation(timezone).String(), nil
}

func (r *FirestoreRepository) SetUserTimezone(ctx context.Context, uid, timezone string) error {
	if _, err := timezoneLocation(timezone); err != nil {
		return err
	}
	data := map[string]any{"timezone": timezone, "updatedAt": firestore.ServerTimestamp}
	batch := r.client.Batch()
	batch.Set(r.userDoc(uid), data, firestore.MergeAll)
	batch.Set(r.summaryDoc(uid), data, firestore.MergeAll)
	if _, err := batch.Commit(ctx); err != nil {
		return fmt.Errorf("save user timezone: %w", err)
	}
	return nil
}
