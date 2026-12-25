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
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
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

type ReadingReconciler interface {
	ReconcileSummary(ctx context.Context, uid string) (reading.DashboardSummary, error)
}

type ReconcileResult struct {
	UID     string                   `json:"uid"`
	Books   books.Summary            `json:"books"`
	Media   catalog.Summary          `json:"media"`
	Bible   bible.Summary            `json:"bible"`
	Reading reading.DashboardSummary `json:"reading"`
}

func ReconcileUserSummary(
	ctx context.Context,
	uid string,
	booksRepo BooksReconciler,
	bibleRepo BibleReconciler,
	mediaRepo ...MediaReconciler,
) (ReconcileResult, error) {
	return ReconcileUserSummaryWithReading(ctx, uid, booksRepo, bibleRepo, firstMediaReconciler(mediaRepo), nil)
}

func ReconcileUserSummaryWithReading(
	ctx context.Context,
	uid string,
	booksRepo BooksReconciler,
	bibleRepo BibleReconciler,
	mediaRepo MediaReconciler,
	readingRepo ReadingReconciler,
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
	if mediaRepo != nil {
		mediaSummary, err = mediaRepo.ReconcileSummary(ctx, uid)
		if err != nil {
			return ReconcileResult{}, fmt.Errorf("reconcile media summary for %s: %w", uid, err)
		}
	}

	bibleSummary, err := bibleRepo.ReconcileSummary(ctx, uid)
	if err != nil {
		return ReconcileResult{}, fmt.Errorf("reconcile bible summary for %s: %w", uid, err)
	}

	var readingSummary reading.DashboardSummary
	if readingRepo != nil {
		readingSummary, err = readingRepo.ReconcileSummary(ctx, uid)
		if err != nil {
			return ReconcileResult{}, fmt.Errorf("reconcile reading summary for %s: %w", uid, err)
		}
	}

	return ReconcileResult{
		UID:     uid,
		Books:   booksSummary,
		Media:   mediaSummary,
		Bible:   bibleSummary,
		Reading: readingSummary,
	}, nil
}

func firstMediaReconciler(list []MediaReconciler) MediaReconciler {
	if len(list) > 0 {
		return list[0]
	}
	return nil
}

func ReconcileAllUserSummaries(
	ctx context.Context,
	client *firestore.Client,
	booksRepo BooksReconciler,
	bibleRepo BibleReconciler,
	mediaRepo ...MediaReconciler,
) ([]ReconcileResult, error) {
	return ReconcileAllUserSummariesWithReading(ctx, client, booksRepo, bibleRepo, firstMediaReconciler(mediaRepo), nil)
}

func ReconcileAllUserSummariesWithReading(
	ctx context.Context,
	client *firestore.Client,
	booksRepo BooksReconciler,
	bibleRepo BibleReconciler,
	mediaRepo MediaReconciler,
	readingRepo ReadingReconciler,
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

		res, err := ReconcileUserSummaryWithReading(ctx, ref.ID, booksRepo, bibleRepo, mediaRepo, readingRepo)
		if err != nil {
			return nil, err
		}
		results = append(results, res)
	}

	return results, nil
}
