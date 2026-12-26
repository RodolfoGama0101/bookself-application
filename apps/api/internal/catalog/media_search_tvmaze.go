package catalog

import (
	"context"
	"fmt"
	"net/url"
	"sort"
	"strings"
)

type tvMazeSearchEntry struct {
	Show *tvMazeShow `json:"show"`
}

type tvMazeShow struct {
	ID             int           `json:"id"`
	Name           string        `json:"name"`
	Premiered      string        `json:"premiered"`
	AverageRuntime *int          `json:"averageRuntime"`
	Runtime        *int          `json:"runtime"`
	Genres         []string      `json:"genres"`
	Summary        string        `json:"summary"`
	Weight         float64       `json:"weight"`
	Rating         *tvMazeRating `json:"rating"`
	Image          *tvMazeImage  `json:"image"`
	Network        *tvMazeOrg    `json:"network"`
	WebChannel     *tvMazeOrg    `json:"webChannel"`
}

type tvMazeRating struct {
	Average *float64 `json:"average"`
}

type tvMazeImage struct {
	Medium   string `json:"medium"`
	Original string `json:"original"`
}

type tvMazeOrg struct {
	Name string `json:"name"`
}

func (c *ExternalMediaClient) discoverTVMaze(ctx context.Context, limit int) ([]MediaSearchSuggestion, error) {
	var shows []tvMazeShow
	if err := c.fetchProviderJSON(ctx, "tvmaze", c.tvmazeBaseURL+"/shows?page=0", "", &shows); err != nil {
		return nil, err
	}

	sort.Slice(shows, func(i, j int) bool {
		if shows[i].Weight != shows[j].Weight {
			return shows[i].Weight > shows[j].Weight
		}
		var avgI, avgJ float64
		if shows[i].Rating != nil && shows[i].Rating.Average != nil {
			avgI = *shows[i].Rating.Average
		}
		if shows[j].Rating != nil && shows[j].Rating.Average != nil {
			avgJ = *shows[j].Rating.Average
		}
		return avgI > avgJ
	})

	items := make([]MediaSearchSuggestion, 0, min(limit, len(shows)))
	for i := range shows {
		if suggestion, ok := normalizeTVMazeShow(&shows[i]); ok {
			items = append(items, suggestion)
		}
		if len(items) >= limit {
			break
		}
	}
	return items, nil
}

func (c *ExternalMediaClient) searchTVMaze(ctx context.Context, query string, limit int) ([]MediaSearchSuggestion, error) {
	params := url.Values{"q": {query}}
	var payload []tvMazeSearchEntry
	if err := c.fetchProviderJSON(ctx, "tvmaze", c.tvmazeBaseURL+"/search/shows?"+params.Encode(), "", &payload); err != nil {
		return nil, err
	}

	items := make([]MediaSearchSuggestion, 0, min(limit, len(payload)))
	for _, entry := range payload {
		if entry.Show == nil {
			continue
		}
		if suggestion, ok := normalizeTVMazeShow(entry.Show); ok {
			items = append(items, suggestion)
		}
		if len(items) >= limit {
			break
		}
	}

	return items, nil
}

func normalizeTVMazeShow(show *tvMazeShow) (MediaSearchSuggestion, bool) {
	if show == nil {
		return MediaSearchSuggestion{}, false
	}
	title := strings.TrimSpace(show.Name)
	if title == "" {
		return MediaSearchSuggestion{}, false
	}

	var creator *string
	if show.Network != nil && strings.TrimSpace(show.Network.Name) != "" {
		creator = trimmedStringPtr(show.Network.Name)
	} else if show.WebChannel != nil && strings.TrimSpace(show.WebChannel.Name) != "" {
		creator = trimmedStringPtr(show.WebChannel.Name)
	}

	var runtimeMinutes *int
	if show.AverageRuntime != nil && *show.AverageRuntime > 0 {
		val := *show.AverageRuntime
		runtimeMinutes = &val
	} else if show.Runtime != nil && *show.Runtime > 0 {
		val := *show.Runtime
		runtimeMinutes = &val
	}

	var coverURL *string
	if show.Image != nil {
		coverURL = normalizeExternalCoverURL(show.Image.Original)
		if coverURL == nil {
			coverURL = normalizeExternalCoverURL(show.Image.Medium)
		}
	}

	var externalRating *float64
	if show.Rating != nil && show.Rating.Average != nil {
		externalRating = roundRating(*show.Rating.Average)
	}

	return MediaSearchSuggestion{
		ID:             fmt.Sprintf("tvmaze-show-%d", show.ID),
		Type:           MediaTypeSeries,
		Kind:           "series",
		Source:         "tvmaze",
		Title:          title,
		Creator:        creator,
		ReleaseYear:    extractReleaseYear(show.Premiered),
		RuntimeMinutes: runtimeMinutes,
		TotalEpisodes:  nil,
		Genres:         normalizeGenres(show.Genres),
		Description:    cleanMediaDescription(show.Summary),
		CoverURL:       coverURL,
		ExternalRating: externalRating,
	}, true
}
