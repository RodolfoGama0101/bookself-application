package catalog

func validateSeriesProgress(mediaType MediaType, progress *SeriesProgress) error {
	if progress == nil {
		return nil
	}
	if mediaType != MediaTypeSeries || progress.Season < 0 || progress.Season > 5000 ||
		progress.Episode < 1 || progress.Episode > 5000 {
		return ErrInvalidSeriesProgress
	}
	return nil
}
