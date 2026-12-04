package users

import (
	"context"
	"fmt"
	"strings"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"google.golang.org/api/iterator"
)

type BooksReconciler interface {
	ReconcileSummary(ctx context.Context, uid string) (books.Summary, error)
}

type BibleReconciler interface {
	ReconcileSummary(ctx context.Context, uid string) (bible.Summary, error)
}

type ReconcileResult struct {
	UID   string        `json:"uid"`
	Books books.Summary `json:"books"`
	Bible bible.Summary `json:"bible"`
}

func ReconcileUserSummary(
	ctx context.Context,
	uid string,
	booksRepo BooksReconciler,
	bibleRepo BibleReconciler,
) (ReconcileResult, error) {
	uid = strings.TrimSpace(uid)
	if uid == "" {
		return ReconcileResult{}, fmt.Errorf("uid must not be empty")
	}

	booksSummary, err := booksRepo.ReconcileSummary(ctx, uid)
	if err != nil {
		return ReconcileResult{}, fmt.Errorf("reconcile books summary for %s: %w", uid, err)
	}

	bibleSummary, err := bibleRepo.ReconcileSummary(ctx, uid)
	if err != nil {
		return ReconcileResult{}, fmt.Errorf("reconcile bible summary for %s: %w", uid, err)
	}

	return ReconcileResult{
		UID:   uid,
		Books: booksSummary,
		Bible: bibleSummary,
	}, nil
}

func ReconcileAllUserSummaries(
	ctx context.Context,
	client *firestore.Client,
	booksRepo BooksReconciler,
	bibleRepo BibleReconciler,
) ([]ReconcileResult, error) {
	iter := client.Collection("users").DocumentRefs(ctx)
	results := make([]ReconcileResult, 0)

	for {
		ref, err := iter.Next()
		if err == iterator.Done {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("list user document refs: %w", err)
		}

		res, err := ReconcileUserSummary(ctx, ref.ID, booksRepo, bibleRepo)
		if err != nil {
			return nil, err
		}
		results = append(results, res)
	}

	return results, nil
}
