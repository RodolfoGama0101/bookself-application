package catalog

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func strPtr(s string) *string     { return &s }
func floatPtr(f float64) *float64 { return &f }
func intPtr(i int) *int           { return &i }

func TestRankAndFilterMediaSearch(t *testing.T) {
	t.Run("Duna 2 matches Duna: Parte Dois and drops unrelated sequels", func(t *testing.T) {
		items := []MediaSearchSuggestion{
			{
				ID:             "tmdb-movie-1",
				Type:           MediaTypeMovie,
				Title:          "Férias Frustradas II",
				OriginalTitle:  strPtr("National Lampoon's European Vacation"),
				Description:    strPtr("Férias na Europa."),
				CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/a.jpg"),
				ExternalRating: floatPtr(6.2),
			},
			{
				ID:             "tmdb-movie-2",
				Type:           MediaTypeMovie,
				Title:          "As Namoradas do Papai",
				OriginalTitle:  strPtr("It Takes Two"),
				Description:    strPtr("Amanda é órfã."),
				CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/b.jpg"),
				ExternalRating: floatPtr(6.5),
			},
			{
				ID:             "tmdb-movie-693134",
				Type:           MediaTypeMovie,
				Title:          "Duna: Parte Dois",
				OriginalTitle:  strPtr("Dune: Part Two"),
				Description:    strPtr("A jornada de Paul Atreides continua."),
				CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/c.jpg"),
				ExternalRating: floatPtr(8.1),
			},
		}
		meta := map[string]mediaRankMeta{
			"tmdb-movie-693134": {popularity: 180, voteCount: 6000},
		}

		got := rankAndFilterMediaSearch(items, meta, "Duna 2", 5)
		if len(got) != 1 || got[0].ID != "tmdb-movie-693134" {
			t.Fatalf("got %+v, want only tmdb-movie-693134", got)
		}
	})

	t.Run("Breaking Bad ranks main series first, demotes extras, and drops unrelated series", func(t *testing.T) {
		items := []MediaSearchSuggestion{
			{
				ID:             "tmdb-tv-noise",
				Type:           MediaTypeSeries,
				Title:          "Breaking the Deal with My Hockey Bad Boy",
				CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/n.jpg"),
				ExternalRating: nil,
			},
			{
				ID:             "tmdb-tv-minisodes",
				Type:           MediaTypeSeries,
				Title:          "Breaking Bad: Original Minisodes",
				CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/m.jpg"),
				ExternalRating: floatPtr(6.0),
			},
			{
				ID:             "tmdb-tv-1396",
				Type:           MediaTypeSeries,
				Title:          "Breaking Bad",
				Description:    strPtr("Ao saber que tem câncer, um professor passa a fabricar metanfetamina."),
				CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/bb.jpg"),
				ExternalRating: floatPtr(9.0),
			},
		}
		meta := map[string]mediaRankMeta{
			"tmdb-tv-1396":      {popularity: 400, voteCount: 15000},
			"tmdb-tv-minisodes": {popularity: 20, voteCount: 120},
		}

		got := rankAndFilterMediaSearch(items, meta, "Breaking Bad", 5)
		if len(got) != 2 || got[0].ID != "tmdb-tv-1396" || got[1].ID != "tmdb-tv-minisodes" {
			t.Fatalf("unexpected ranking: %+v", got)
		}
	})

	t.Run("Parasita ranks popular complete movie ahead of empty homonym", func(t *testing.T) {
		items := []MediaSearchSuggestion{
			{
				ID:            "tmdb-movie-empty",
				Type:          MediaTypeMovie,
				Title:         "Tipologias de Gentileza",
				OriginalTitle: strPtr("Parasita"),
				CoverURL:      strPtr("https://image.tmdb.org/t/p/w500/e.jpg"),
			},
			{
				ID:             "tmdb-movie-496243",
				Type:           MediaTypeMovie,
				Title:          "Parasita",
				OriginalTitle:  strPtr("기생충"),
				Description:    strPtr("A família de Ki-taek..."),
				CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/p.jpg"),
				ExternalRating: floatPtr(8.5),
			},
		}
		meta := map[string]mediaRankMeta{
			"tmdb-movie-496243": {popularity: 120, voteCount: 18000},
		}

		got := rankAndFilterMediaSearch(items, meta, "Parasita", 5)
		if len(got) != 2 || got[0].ID != "tmdb-movie-496243" {
			t.Fatalf("want tmdb-movie-496243 first, got %+v", got)
		}
	})
}

func TestRankDiscoverMedia(t *testing.T) {
	items := []MediaSearchSuggestion{
		{
			ID:             "future",
			Type:           MediaTypeSeries,
			Title:          "Future Show",
			ReleaseYear:    intPtr(2028),
			CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/f.jpg"),
			Description:    strPtr("Ainda não estreou."),
			ExternalRating: floatPtr(8.0),
		},
		{
			ID:             "no-desc",
			Type:           MediaTypeSeries,
			Title:          "Eşref Tek",
			ReleaseYear:    intPtr(2026),
			CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/n.jpg"),
			ExternalRating: floatPtr(8.8),
		},
		{
			ID:             "complete",
			Type:           MediaTypeSeries,
			Title:          "Dexter: Ressurreição",
			ReleaseYear:    intPtr(2025),
			CoverURL:       strPtr("https://image.tmdb.org/t/p/w500/d.jpg"),
			Description:    strPtr("Dexter Morgan acorda do coma."),
			ExternalRating: floatPtr(8.6),
		},
	}

	got := rankDiscoverMedia(items, nil, 2026, 3)
	if len(got) != 3 || got[0].ID != "complete" || got[1].ID != "no-desc" || got[2].ID != "future" {
		t.Fatalf("unexpected discover order: %+v", got)
	}
}

func TestCinemetaSeriesSearchEnrichment(t *testing.T) {
	var seriesMetaCalls atomic.Int32

	cinemetaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/catalog/series/top/search=Breaking Bad.json":
			_, _ = w.Write([]byte(`{
				"metas": [{
					"id": "tt0903747",
					"imdb_id": "tt0903747",
					"name": "Breaking Bad",
					"releaseInfo": "2008"
				}]
			}`))
		case "/meta/series/tt0903747.json":
			seriesMetaCalls.Add(1)
			_, _ = w.Write([]byte(`{
				"meta": {
					"id": "tt0903747",
					"name": "Breaking Bad",
					"year": "2008",
					"runtime": "47 min",
					"imdbRating": "9.5",
					"genres": ["Crime", "Drama"],
					"description": "A chemistry teacher diagnosed with cancer.",
					"poster": "https://images.metahub.space/poster/small/tt0903747/img"
				}
			}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer cinemetaServer.Close()

	client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		CinemetaBaseURL: cinemetaServer.URL,
		TVMazeBaseURL:   cinemetaServer.URL,
	}, cinemetaServer.Client())

	results, err := client.Search(t.Context(), MediaTypeSeries, "Breaking Bad", 4)
	if err != nil {
		t.Fatalf("search series: %v", err)
	}
	if len(results) != 1 || seriesMetaCalls.Load() != 1 {
		t.Fatalf("expected 1 enriched series (calls=%d), got %+v", seriesMetaCalls.Load(), results)
	}
	if results[0].ExternalRating == nil || *results[0].ExternalRating != 9.5 {
		t.Fatalf("expected enriched rating 9.5, got %v", results[0].ExternalRating)
	}
	if results[0].RuntimeMinutes == nil || *results[0].RuntimeMinutes != 47 {
		t.Fatalf("expected enriched runtime 47, got %v", results[0].RuntimeMinutes)
	}
	if results[0].Description == nil || *results[0].Description == "" {
		t.Fatalf("expected enriched description")
	}
}
