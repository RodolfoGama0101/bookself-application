package users

import (
	"context"
	"fmt"
	"sync/atomic"
	"time"

	"cloud.google.com/go/firestore"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/bible"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/books"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/reading"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// ReadingSummaryProvider loads aggregated reading stats and recent activity for the dashboard.
type ReadingSummaryProvider interface {
	DashboardSummary(ctx context.Context, uid string) (reading.DashboardSummary, error)
}

// SummaryReader loads the aggregated dashboard summary for a user.
type SummaryReader interface {
	ReadSummary(ctx context.Context, uid string) (DashboardSummary, error)
}

// FirestoreSummaryReader loads users/{uid}/stats/summary in strictly one Firestore read.
type FirestoreSummaryReader struct {
	client    *firestore.Client
	now       func() time.Time
	readCount atomic.Int64
}

func NewFirestoreSummaryReader(client *firestore.Client) *FirestoreSummaryReader {
	return &FirestoreSummaryReader{
		client: client,
		now:    time.Now,
	}
}

func (r *FirestoreSummaryReader) ReadCount() int64 {
	return r.readCount.Load()
}

func (r *FirestoreSummaryReader) ResetReadCount() {
	r.readCount.Store(0)
}

func (r *FirestoreSummaryReader) ReadSummary(ctx context.Context, uid string) (DashboardSummary, error) {
	now := r.now().UTC()
	r.readCount.Add(1)

	snap, err := r.client.Collection("users").Doc(uid).Collection("stats").Doc("summary").Get(ctx)
	if err != nil {
		if status.Code(err) == codes.NotFound {
			return DashboardSummary{
				Books:     books.Summary{},
				Media:     catalog.Summary{},
				Bible:     bible.EmptySummary(now, bible.DefaultTimezone),
				Reading:   reading.EmptyDashboardSummary(now, reading.DefaultTimezone),
				UpdatedAt: now,
			}, nil
		}
		return DashboardSummary{}, fmt.Errorf("read dashboard summary: %w", err)
	}

	var raw struct {
		Books     *books.Summary   `firestore:"books"`
		Media     *catalog.Summary `firestore:"media"`
		UpdatedAt *time.Time       `firestore:"updatedAt"`
	}
	if err := snap.DataTo(&raw); err != nil {
		return DashboardSummary{}, fmt.Errorf("decode dashboard summary: %w", err)
	}

	bibleSummary, _, err := bible.DecodeFirestoreSummary(snap, now)
	if err != nil {
		return DashboardSummary{}, err
	}

	readingSummary, _, err := reading.DecodeFirestoreSummary(snap, now)
	if err != nil {
		return DashboardSummary{}, err
	}

	booksSummary := books.Summary{}
	if raw.Books != nil {
		booksSummary = *raw.Books
	}

	mediaSummary := catalog.Summary{}
	if raw.Media != nil {
		mediaSummary = *raw.Media
	}

	updatedAt := now
	if raw.UpdatedAt != nil && !raw.UpdatedAt.IsZero() {
		updatedAt = raw.UpdatedAt.UTC()
	}

	return DashboardSummary{
		Books:     booksSummary,
		Media:     mediaSummary,
		Bible:     bibleSummary,
		Reading:   readingSummary,
		UpdatedAt: updatedAt,
	}, nil
}

// CompositeSummaryReader aggregates dashboard summary from repositories (used in memory/file backends).
type CompositeSummaryReader struct {
	booksRepo       books.Repository
	bibleRepo       bible.Repository
	mediaRepo       catalog.Repository
	readingProvider ReadingSummaryProvider
	now             func() time.Time
}

func NewCompositeSummaryReader(
	booksRepo books.Repository,
	bibleRepo bible.Repository,
	mediaRepo catalog.Repository,
	readingProvider ...ReadingSummaryProvider,
) *CompositeSummaryReader {
	var provider ReadingSummaryProvider
	if len(readingProvider) > 0 {
		provider = readingProvider[0]
	}
	return &CompositeSummaryReader{
		booksRepo:       booksRepo,
		bibleRepo:       bibleRepo,
		mediaRepo:       mediaRepo,
		readingProvider: provider,
		now:             time.Now,
	}
}

func (r *CompositeSummaryReader) ReadSummary(ctx context.Context, uid string) (DashboardSummary, error) {
	now := r.now().UTC()

	var booksSummary books.Summary
	if r.booksRepo != nil {
		var err error
		booksSummary, err = r.booksRepo.Summary(ctx, uid)
		if err != nil {
			return DashboardSummary{}, fmt.Errorf("load books summary: %w", err)
		}
	}

	var mediaSummary catalog.Summary
	if r.mediaRepo != nil {
		var err error
		mediaSummary, err = r.mediaRepo.Summary(ctx, uid)
		if err != nil {
			return DashboardSummary{}, fmt.Errorf("load media summary: %w", err)
		}
	}

	bibleSummary := bible.EmptySummary(now, bible.DefaultTimezone)
	if r.bibleRepo != nil {
		var err error
		bibleSummary, err = r.bibleRepo.ActiveSummary(ctx, uid)
		if err != nil {
			return DashboardSummary{}, fmt.Errorf("load bible summary: %w", err)
		}
	}

	readingSummary := reading.EmptyDashboardSummary(now, reading.DefaultTimezone)
	if r.readingProvider != nil {
		var err error
		readingSummary, err = r.readingProvider.DashboardSummary(ctx, uid)
		if err != nil {
			return DashboardSummary{}, fmt.Errorf("load reading summary: %w", err)
		}
	}

	return DashboardSummary{
		Books:     booksSummary,
		Media:     mediaSummary,
		Bible:     bibleSummary,
		Reading:   readingSummary,
		UpdatedAt: now,
	}, nil
}
