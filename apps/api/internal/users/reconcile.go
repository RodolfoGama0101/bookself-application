package users

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"google.golang.org/api/iterator"
)

type BooksReconciler interface {
	ReconcileSummary(ctx context.Context, uid string) (books.Summary, error)
}

type BibleReconciler interface {
	ReconcileSummary(ctx context.Context, uid string) (bible.Summary, error)
}

type MediaReconciler interface {
	ReconcileSummary(ctx context.Context, uid string) (catalog.Summary, error)
}

type ReconcileResult struct {
	UID   string          `json:"uid"`
	Books books.Summary   `json:"books"`
	Media catalog.Summary `json:"media"`
	Bible bible.Summary   `json:"bible"`
}

func ReconcileUserSummary(
	ctx context.Context,
	uid string,
	booksRepo BooksReconciler,
	bibleRepo BibleReconciler,
	mediaRepo ...MediaReconciler,
) (ReconcileResult, error) {
	uid = strings.TrimSpace(uid)
	if uid == "" {
		return ReconcileResult{}, fmt.Errorf("uid must not be empty")
	}

	booksSummary, err := booksRepo.ReconcileSummary(ctx, uid)
	if err != nil {
		return ReconcileResult{}, fmt.Errorf("reconcile books summary for %s: %w", uid, err)
	}

	var mediaSummary catalog.Summary
	if len(mediaRepo) > 0 && mediaRepo[0] != nil {
		mediaSummary, err = mediaRepo[0].ReconcileSummary(ctx, uid)
		if err != nil {
			return ReconcileResult{}, fmt.Errorf("reconcile media summary for %s: %w", uid, err)
		}
	}

	bibleSummary, err := bibleRepo.ReconcileSummary(ctx, uid)
	if err != nil {
		return ReconcileResult{}, fmt.Errorf("reconcile bible summary for %s: %w", uid, err)
	}

	return ReconcileResult{
		UID:   uid,
		Books: booksSummary,
		Media: mediaSummary,
		Bible: bibleSummary,
	}, nil
}

func ReconcileAllUserSummaries(
	ctx context.Context,
	client *firestore.Client,
	booksRepo BooksReconciler,
	bibleRepo BibleReconciler,
	mediaRepo ...MediaReconciler,
) ([]ReconcileResult, error) {
	iter := client.Collection("users").DocumentRefs(ctx)
	results := make([]ReconcileResult, 0)

	for {
		ref, err := iter.Next()
		if errors.Is(err, iterator.Done) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("list user document refs: %w", err)
		}

		res, err := ReconcileUserSummary(ctx, ref.ID, booksRepo, bibleRepo, mediaRepo...)
		if err != nil {
			return nil, err
		}
		results = append(results, res)
	}

	return results, nil
}
