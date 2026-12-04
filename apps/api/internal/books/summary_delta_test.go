package books

import (
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"
)

func TestSummaryDeltaTransitions(t *testing.T) {
	tests := []struct {
		name  string
		base  Summary
		delta summaryDelta
		want  Summary
	}{
		{
			name:  "create planned book with 0 pages",
			base:  Summary{},
			delta: deltaForCreate(catalog.StatusPlanned, 0),
			want:  Summary{Total: 1, Planned: 1},
		},
		{
			name:  "create in_progress book with 45 pages",
			base:  Summary{Total: 1, Planned: 1},
			delta: deltaForCreate(catalog.StatusInProgress, 45),
			want:  Summary{Total: 2, Planned: 1, InProgress: 1, PagesReadTotal: 45},
		},
		{
			name:  "update from planned to in_progress and advance pages",
			base:  Summary{Total: 2, Planned: 1, InProgress: 1, PagesReadTotal: 45},
			delta: deltaForUpdate(catalog.StatusPlanned, 0, catalog.StatusInProgress, 120),
			want:  Summary{Total: 2, Planned: 0, InProgress: 2, PagesReadTotal: 165},
		},
		{
			name:  "update from in_progress to completed",
			base:  Summary{Total: 2, InProgress: 2, PagesReadTotal: 120},
			delta: deltaForUpdate(catalog.StatusInProgress, 120, catalog.StatusCompleted, 300),
			want:  Summary{Total: 2, InProgress: 1, Completed: 1, PagesReadTotal: 300},
		},
		{
			name:  "update to paused removes in_progress bucket without adding tracked bucket",
			base:  Summary{Total: 2, InProgress: 1, Completed: 1, PagesReadTotal: 300},
			delta: deltaForUpdate(catalog.StatusInProgress, 50, catalog.StatusPaused, 50),
			want:  Summary{Total: 2, InProgress: 0, Completed: 1, PagesReadTotal: 300},
		},
		{
			name:  "update from paused to dropped keeps zero delta when pages unchanged",
			base:  Summary{Total: 2, Completed: 1, PagesReadTotal: 300},
			delta: deltaForUpdate(catalog.StatusPaused, 50, catalog.StatusDropped, 50),
			want:  Summary{Total: 2, Completed: 1, PagesReadTotal: 300},
		},
		{
			name:  "delete completed book decrements total, completed and pages",
			base:  Summary{Total: 2, Completed: 1, PagesReadTotal: 300},
			delta: deltaForDelete(catalog.StatusCompleted, 250),
			want:  Summary{Total: 1, Completed: 0, PagesReadTotal: 50},
		},
		{
			name:  "clamps negative values at zero",
			base:  Summary{Total: 0, Planned: 0, InProgress: 0, Completed: 0, PagesReadTotal: 10},
			delta: deltaForDelete(catalog.StatusPlanned, 50),
			want:  Summary{},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := applySummaryDelta(tc.base, tc.delta)
			if got != tc.want {
				t.Fatalf("got %+v, want %+v", got, tc.want)
			}
		})
	}

	if !deltaForUpdate(catalog.StatusPaused, 10, catalog.StatusDropped, 10).isZero() {
		t.Fatalf("expected paused->dropped with same pages to have zero delta")
	}
}
