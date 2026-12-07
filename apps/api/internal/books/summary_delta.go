package books

import "github.com/rodolfo/bookself-aplication/apps/api/internal/catalog"

type summaryDelta struct {
	Total          int
	Planned        int
	InProgress     int
	Completed      int
	PagesReadTotal int
}

func (d summaryDelta) isZero() bool {
	return d.Total == 0 &&
		d.Planned == 0 &&
		d.InProgress == 0 &&
		d.Completed == 0 &&
		d.PagesReadTotal == 0
}

func addStatusCount(d *summaryDelta, status catalog.MediaStatus, sign int) {
	switch status {
	case catalog.StatusPlanned:
		d.Planned += sign
	case catalog.StatusInProgress:
		d.InProgress += sign
	case catalog.StatusCompleted:
		d.Completed += sign
	}
}

func deltaForCreate(status catalog.MediaStatus, currentPage int) summaryDelta {
	d := summaryDelta{
		Total:          1,
		PagesReadTotal: currentPage,
	}
	addStatusCount(&d, status, 1)
	return d
}

func deltaForUpdate(oldStatus catalog.MediaStatus, oldPage int, newStatus catalog.MediaStatus, newPage int) summaryDelta {
	var d summaryDelta
	if oldStatus != newStatus {
		addStatusCount(&d, oldStatus, -1)
		addStatusCount(&d, newStatus, 1)
	}
	d.PagesReadTotal = newPage - oldPage
	return d
}

func deltaForDelete(status catalog.MediaStatus, currentPage int) summaryDelta {
	d := summaryDelta{
		Total:          -1,
		PagesReadTotal: -currentPage,
	}
	addStatusCount(&d, status, -1)
	return d
}

func applySummaryDelta(base Summary, d summaryDelta) Summary {
	next := Summary{
		Total:          base.Total + d.Total,
		Planned:        base.Planned + d.Planned,
		InProgress:     base.InProgress + d.InProgress,
		Completed:      base.Completed + d.Completed,
		PagesReadTotal: base.PagesReadTotal + d.PagesReadTotal,
	}
	if next.Total < 0 {
		next.Total = 0
	}
	if next.Planned < 0 {
		next.Planned = 0
	}
	if next.InProgress < 0 {
		next.InProgress = 0
	}
	if next.Completed < 0 {
		next.Completed = 0
	}
	if next.PagesReadTotal < 0 {
		next.PagesReadTotal = 0
	}
	return next
}

// IsZero reports whether the delta leaves all summary counters unchanged.
func (d summaryDelta) IsZero() bool {
	return d.isZero()
}

// DeltaForUpdate computes the books summary delta between two book states.
func DeltaForUpdate(oldStatus catalog.MediaStatus, oldPage int, newStatus catalog.MediaStatus, newPage int) summaryDelta {
	return deltaForUpdate(oldStatus, oldPage, newStatus, newPage)
}

// ApplySummaryDelta applies a delta to a books Summary without going negative.
func ApplySummaryDelta(base Summary, d summaryDelta) Summary {
	return applySummaryDelta(base, d)
}
