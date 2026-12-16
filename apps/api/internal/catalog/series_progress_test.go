package catalog

import (
	"context"
	"errors"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestSeriesProgressCoexistsWithLegacyCounter(t *testing.T) {
	ctx := context.Background()
	repo := NewMemoryRepository()
	episode := 15
	series, err := repo.Create(ctx, "reader", CreateMediaInput{
		Title: "Example series", Type: MediaTypeSeries, Status: StatusInProgress, CurrentEpisode: &episode,
	})
	if err != nil {
		t.Fatal(err)
	}
	progress := SeriesProgress{Season: 2, Episode: 4}
	changed, err := repo.Update(ctx, "reader", series.ID, UpdateMediaInput{
		SeriesProgress: httpapi.Some(progress),
	})
	if err != nil {
		t.Fatal(err)
	}
	if changed.Details.SeriesProgress == nil || *changed.Details.SeriesProgress != progress ||
		changed.Details.CurrentEpisode == nil || *changed.Details.CurrentEpisode != episode {
		t.Fatalf("unexpected progress: %+v", changed.Details)
	}
	stored, err := repo.GetByID(ctx, "reader", series.ID)
	if err != nil || stored.Details.SeriesProgress == nil || *stored.Details.SeriesProgress != progress {
		t.Fatalf("cannot load saved position: %+v, %v", stored.Details, err)
	}
	legacy, err := repo.Update(ctx, "reader", series.ID, UpdateMediaInput{
		CurrentEpisode: httpapi.Some(16),
	})
	if err != nil || legacy.Details.SeriesProgress != nil {
		t.Fatalf("legacy update must clear the old position: %+v, %v", legacy.Details, err)
	}
	if err := validateSeriesProgress(MediaTypeMovie, &progress); !errors.Is(err, ErrInvalidSeriesProgress) {
		t.Fatalf("movie progress error = %v", err)
	}

	combinedEpisode := 17
	combinedProgress := SeriesProgress{Season: 2, Episode: 5}
	combined, err := repo.Update(ctx, "reader", series.ID, UpdateMediaInput{
		CurrentEpisode: httpapi.Some(combinedEpisode),
		SeriesProgress: httpapi.Some(combinedProgress),
	})
	if err != nil {
		t.Fatal(err)
	}
	if combined.Details.CurrentEpisode == nil || *combined.Details.CurrentEpisode != combinedEpisode ||
		combined.Details.SeriesProgress == nil || *combined.Details.SeriesProgress != combinedProgress {
		t.Fatalf("combined update did not preserve both counters: %+v", combined.Details)
	}

	movie, err := repo.Create(ctx, "reader", CreateMediaInput{
		Title: "Example movie", Type: MediaTypeMovie, Status: StatusPlanned,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Update(ctx, "reader", movie.ID, UpdateMediaInput{
		SeriesProgress: httpapi.Some(combinedProgress),
	}); !errors.Is(err, ErrInvalidSeriesProgress) {
		t.Fatalf("movie update progress error = %v", err)
	}
	if gotMovie, err := repo.GetByID(ctx, "reader", movie.ID); err != nil || gotMovie.ID != movie.ID {
		t.Fatalf("repository mutex remained locked after movie validation failure: %+v, %v", gotMovie, err)
	}
}
