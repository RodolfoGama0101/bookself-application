package catalog

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
)

func TestTranslateGenreToPT(t *testing.T) {
	tests := []struct {
		in   string
		want string
	}{
		{"Action", "Ação"},
		{"Adventure", "Aventura"},
		{"Sci-Fi", "Ficção científica"},
		{"Science-Fiction", "Ficção científica"},
		{"Thriller", "Suspense"},
		{"Horror", "Terror"},
		{"Comedy", "Comédia"},
		{"Drama", "Drama"},
		{"CustomGenre", "CustomGenre"},
		{"  ", ""},
	}
	for _, tc := range tests {
		if got := translateGenreToPT(tc.in); got != tc.want {
			t.Errorf("translateGenreToPT(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestPickBestPTBRTitle(t *testing.T) {
	tests := []struct {
		name     string
		entry    wikidataTitleEntry
		original string
		query    string
		want     string
	}{
		{
			name: "prefers direct pt-br label over alt and pt",
			entry: wikidataTitleEntry{
				labelPTBR: []string{"Vingadores: Ultimato"},
				altPTBR:   []string{"Vingadores 4"},
				labelPT:   []string{"Vingadores: Endgame"},
			},
			original: "Avengers: Endgame",
			query:    "Vingadores",
			want:     "Vingadores: Ultimato",
		},
		{
			name: "picks matching colon subtitle over sequel digit in altPTBR",
			entry: wikidataTitleEntry{
				altPTBR: []string{"Os Vingadores 2", "Vingadores: Era de Ultron"},
			},
			original: "Avengers: Age of Ultron",
			query:    "Vingadores",
			want:     "Vingadores: Era de Ultron",
		},
		{
			name: "falls back to pt label when pt-br absent",
			entry: wikidataTitleEntry{
				labelPT: []string{"La casa de papel"},
			},
			original: "Money Heist",
			query:    "La Casa de Papel",
			want:     "La casa de papel",
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := pickBestPTBRTitle(tc.entry, tc.original, tc.query); got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestCinemetaWikidataLocalizationAndCaching(t *testing.T) {
	var wikidataCalls atomic.Int32

	cinemetaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/catalog/movie/top/search=Vingadores.json":
			_, _ = w.Write([]byte(`{
				"metas": [
					{"id": "tt4154796", "imdb_id": "tt4154796", "name": "Avengers: Endgame", "releaseInfo": "2019", "genres": ["Action", "Adventure", "Sci-Fi"]},
					{"id": "tt2395427", "imdb_id": "tt2395427", "name": "Avengers: Age of Ultron", "releaseInfo": "2015", "genres": ["Action", "Sci-Fi"]}
				]
			}`))
		case "/meta/movie/tt4154796.json":
			_, _ = w.Write([]byte(`{"meta": {"id": "tt4154796", "name": "Avengers: Endgame", "year": "2019", "runtime": "181 min", "imdbRating": "8.4", "director": ["Anthony Russo", "Joe Russo"], "genres": ["Action", "Adventure", "Sci-Fi"], "description": "After the devastating events..."}}`))
		case "/meta/movie/tt2395427.json":
			_, _ = w.Write([]byte(`{"meta": {"id": "tt2395427", "name": "Avengers: Age of Ultron", "year": "2015", "runtime": "141 min", "imdbRating": "7.3", "director": ["Joss Whedon"], "genres": ["Action", "Sci-Fi"]}}`))
		case "/catalog/series/top/search=La Casa de Papel.json":
			_, _ = w.Write([]byte(`{
				"metas": [
					{"id": "tt6468322", "imdb_id": "tt6468322", "name": "Money Heist", "releaseInfo": "2017", "genres": ["Action", "Crime", "Drama"]}
				]
			}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer cinemetaServer.Close()

	wikidataServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		wikidataCalls.Add(1)
		if ua := r.Header.Get("User-Agent"); !strings.Contains(ua, "BookselfAPI") {
			t.Errorf("expected BookselfAPI User-Agent, got %q", ua)
		}
		q := r.URL.Query().Get("query")
		w.Header().Set("Content-Type", "application/sparql-results+json")
		if strings.Contains(q, "tt6468322") {
			_, _ = w.Write([]byte(`{
				"results": {
					"bindings": [
						{"imdb": {"value": "tt6468322"}, "labelPT": {"value": "La casa de papel"}}
					]
				}
			}`))
			return
		}
		_, _ = w.Write([]byte(`{
			"results": {
				"bindings": [
					{"imdb": {"value": "tt4154796"}, "labelPTBR": {"value": "Vingadores: Ultimato"}, "labelPT": {"value": "Vingadores: Endgame"}},
					{"imdb": {"value": "tt2395427"}, "altPTBR": {"value": "Os Vingadores 2"}},
					{"imdb": {"value": "tt2395427"}, "altPTBR": {"value": "Vingadores: Era de Ultron"}}
				]
			}
		}`))
	}))
	defer wikidataServer.Close()

	client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		CinemetaBaseURL: cinemetaServer.URL,
		WikidataBaseURL: wikidataServer.URL,
		IMDbBaseURL:     cinemetaServer.URL,
		ITunesBaseURL:   cinemetaServer.URL,
		TVMazeBaseURL:   cinemetaServer.URL,
	}, cinemetaServer.Client())

	movies, err := client.Search(t.Context(), MediaTypeMovie, "Vingadores", 4)
	if err != nil {
		t.Fatalf("search movies: %v", err)
	}
	if len(movies) != 2 {
		t.Fatalf("got %d movies, want 2", len(movies))
	}
	if movies[0].Title != "Vingadores: Ultimato" || movies[0].OriginalTitle == nil || *movies[0].OriginalTitle != "Avengers: Endgame" {
		t.Fatalf("movie[0] unexpected title=%q orig=%v", movies[0].Title, movies[0].OriginalTitle)
	}
	if movies[1].Title != "Vingadores: Era de Ultron" || movies[1].OriginalTitle == nil || *movies[1].OriginalTitle != "Avengers: Age of Ultron" {
		t.Fatalf("movie[1] unexpected title=%q orig=%v", movies[1].Title, movies[1].OriginalTitle)
	}
	if !slices.Equal(movies[0].Genres, []string{"Ação", "Aventura", "Ficção científica"}) {
		t.Fatalf("movie[0] genres not translated: %v", movies[0].Genres)
	}

	series, err := client.Search(t.Context(), MediaTypeSeries, "La Casa de Papel", 4)
	if err != nil {
		t.Fatalf("search series: %v", err)
	}
	if len(series) != 1 || series[0].Title != "La casa de papel" || series[0].OriginalTitle == nil || *series[0].OriginalTitle != "Money Heist" {
		t.Fatalf("unexpected series: %+v", series)
	}

	// Second movie search hits cache; no extra Wikidata call.
	before := wikidataCalls.Load()
	if _, err := client.Search(t.Context(), MediaTypeMovie, "Vingadores", 4); err != nil {
		t.Fatalf("cached search movies: %v", err)
	}
	if wikidataCalls.Load() != before {
		t.Fatalf("expected no extra wikidata call on cache hit, got +%d", wikidataCalls.Load()-before)
	}
}

func TestWikidataFailureFailsOpenAndOriginalTitleIsSearchable(t *testing.T) {
	cinemetaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/catalog/movie/top/search=Vingadores.json":
			_, _ = w.Write([]byte(`{"metas": [{"id": "tt4154796", "imdb_id": "tt4154796", "name": "Avengers: Endgame", "genres": ["Action"]}]}`))
		case "/meta/movie/tt4154796.json":
			_, _ = w.Write([]byte(`{"meta": {"id": "tt4154796", "name": "Avengers: Endgame", "genres": ["Action"]}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer cinemetaServer.Close()

	wikidataFail := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer wikidataFail.Close()

	client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		CinemetaBaseURL: cinemetaServer.URL,
		WikidataBaseURL: wikidataFail.URL,
	}, cinemetaServer.Client())

	movies, err := client.Search(t.Context(), MediaTypeMovie, "Vingadores", 4)
	if err != nil {
		t.Fatalf("expected fail-open, got err=%v", err)
	}
	if len(movies) != 1 || movies[0].Title != "Avengers: Endgame" {
		t.Fatalf("unexpected fail-open movies: %+v", movies)
	}
	if !slices.Equal(movies[0].Genres, []string{"Ação"}) {
		t.Fatalf("expected translated genres even when wikidata fails, got %v", movies[0].Genres)
	}

	// Verify MemoryRepository indexes both localized title and originalTitle.
	repo := NewMemoryRepository()
	orig := "Avengers: Endgame"
	created, err := repo.Create(t.Context(), "u1", CreateMediaInput{
		Title:         "Vingadores: Ultimato",
		OriginalTitle: &orig,
		Type:          MediaTypeMovie,
		Status:        StatusPlanned,
	})
	if err != nil {
		t.Fatalf("create media: %v", err)
	}
	if created.Details.OriginalTitle == nil || *created.Details.OriginalTitle != orig {
		t.Fatalf("expected originalTitle persisted, got %v", created.Details.OriginalTitle)
	}

	for _, q := range []string{"Vingadores", "Ultimato", "Avengers", "Endgame"} {
		res, err := repo.List(t.Context(), "u1", ListParams{Query: q})
		if err != nil {
			t.Fatalf("list(%q): %v", q, err)
		}
		if len(res.Items) != 1 || res.Items[0].ID != created.ID {
			raw, _ := json.Marshal(res.Items)
			t.Fatalf("list(%q) = %s, want item %s", q, raw, created.ID)
		}
	}
}
