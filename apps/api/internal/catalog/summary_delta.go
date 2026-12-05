package catalog

type summaryDelta struct {
	Total      int
	Movies     int
	Series     int
	Music      int
	Planned    int
	InProgress int
	Completed  int
}

func (d summaryDelta) isZero() bool {
	return d.Total == 0 &&
		d.Movies == 0 &&
		d.Series == 0 &&
		d.Music == 0 &&
		d.Planned == 0 &&
		d.InProgress == 0 &&
		d.Completed == 0
}

func addMediaTypeCount(d *summaryDelta, mediaType MediaType, sign int) {
	switch mediaType {
	case MediaTypeMovie:
		d.Movies += sign
	case MediaTypeSeries:
		d.Series += sign
	case MediaTypeMusic:
		d.Music += sign
	}
}

func addMediaStatusCount(d *summaryDelta, status MediaStatus, sign int) {
	switch status {
	case StatusPlanned:
		d.Planned += sign
	case StatusInProgress:
		d.InProgress += sign
	case StatusCompleted:
		d.Completed += sign
	}
}

func deltaForCreate(mediaType MediaType, status MediaStatus) summaryDelta {
	d := summaryDelta{Total: 1}
	addMediaTypeCount(&d, mediaType, 1)
	addMediaStatusCount(&d, status, 1)
	return d
}

func deltaForUpdate(oldStatus, newStatus MediaStatus) summaryDelta {
	var d summaryDelta
	if oldStatus != newStatus {
		addMediaStatusCount(&d, oldStatus, -1)
		addMediaStatusCount(&d, newStatus, 1)
	}
	return d
}

func deltaForDelete(mediaType MediaType, status MediaStatus) summaryDelta {
	d := summaryDelta{Total: -1}
	addMediaTypeCount(&d, mediaType, -1)
	addMediaStatusCount(&d, status, -1)
	return d
}

func applySummaryDelta(base Summary, d summaryDelta) Summary {
	next := Summary{
		Total:      max(0, base.Total+d.Total),
		Movies:     max(0, base.Movies+d.Movies),
		Series:     max(0, base.Series+d.Series),
		Music:      max(0, base.Music+d.Music),
		Planned:    max(0, base.Planned+d.Planned),
		InProgress: max(0, base.InProgress+d.InProgress),
		Completed:  max(0, base.Completed+d.Completed),
	}
	return next
}
