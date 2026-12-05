package catalog

import "testing"

func TestMediaSummaryDeltaTransitions(t *testing.T) {
	tests := []struct {
		name  string
		base  Summary
		delta summaryDelta
		want  Summary
	}{
		{
			name:  "create movie planned",
			base:  Summary{},
			delta: deltaForCreate(MediaTypeMovie, StatusPlanned),
			want:  Summary{Total: 1, Movies: 1, Planned: 1},
		},
		{
			name:  "create series in progress",
			base:  Summary{Total: 1, Movies: 1, Planned: 1},
			delta: deltaForCreate(MediaTypeSeries, StatusInProgress),
			want:  Summary{Total: 2, Movies: 1, Series: 1, Planned: 1, InProgress: 1},
		},
		{
			name:  "create music completed",
			base:  Summary{Total: 2, Movies: 1, Series: 1, Planned: 1, InProgress: 1},
			delta: deltaForCreate(MediaTypeMusic, StatusCompleted),
			want:  Summary{Total: 3, Movies: 1, Series: 1, Music: 1, Planned: 1, InProgress: 1, Completed: 1},
		},
		{
			name:  "update status from in_progress to completed",
			base:  Summary{Total: 3, Movies: 1, Series: 1, Music: 1, Planned: 1, InProgress: 1, Completed: 1},
			delta: deltaForUpdate(StatusInProgress, StatusCompleted),
			want:  Summary{Total: 3, Movies: 1, Series: 1, Music: 1, Planned: 1, InProgress: 0, Completed: 2},
		},
		{
			name:  "update status to paused removes active bucket",
			base:  Summary{Total: 3, Movies: 1, Series: 1, Music: 1, Planned: 1, Completed: 2},
			delta: deltaForUpdate(StatusPlanned, StatusPaused),
			want:  Summary{Total: 3, Movies: 1, Series: 1, Music: 1, Planned: 0, Completed: 2},
		},
		{
			name:  "delete series completed",
			base:  Summary{Total: 3, Movies: 1, Series: 1, Music: 1, Completed: 2},
			delta: deltaForDelete(MediaTypeSeries, StatusCompleted),
			want:  Summary{Total: 2, Movies: 1, Series: 0, Music: 1, Completed: 1},
		},
		{
			name:  "clamps negative values at zero",
			base:  Summary{Total: 0, Movies: 0, Planned: 0},
			delta: deltaForDelete(MediaTypeMovie, StatusPlanned),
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

	if !deltaForUpdate(StatusPaused, StatusDropped).isZero() {
		t.Fatalf("expected paused->dropped to have zero delta")
	}
}
