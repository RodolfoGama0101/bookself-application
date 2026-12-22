package catalog

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
)

func TestExternalMediaSearchHandlerAndClient(t *testing.T) {
	var itunesCalls atomic.Int32
	var tvmazeCalls atomic.Int32
	var deezerCalls atomic.Int32

	itunesUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		itunesCalls.Add(1)
		q := r.URL.Query()
		term := q.Get("term")
		entity := q.Get("entity")
		country := q.Get("country")

		if term == "upstream-fail" {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		if term == "Inception" && entity == "movie" {
			if country == "BR" {
				_, _ = w.Write([]byte(`{"results":[]}`))
				return
			}
			_, _ = w.Write([]byte(`{
				"results": [{
					"wrapperType": "track",
					"kind": "feature-movie",
					"trackId": 400763833,
					"trackName": "Inception",
					"artistName": "Christopher Nolan",
					"releaseDate": "2010-07-16T07:00:00Z",
					"trackTimeMillis": 8880000,
					"primaryGenreName": "Sci-Fi & Fantasy",
					"longDescription": "<p>Dom Cobb é um <b>ladrão</b> de sonhos.</p>",
					"artworkUrl100": "http://is1-ssl.mzstatic.com/image/thumb/Video/100x100bb.jpg"
				}]
			}`))
			return
		}

		_, _ = w.Write([]byte(`{"results":[]}`))
	}))
	defer itunesUpstream.Close()

	deezerUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		deezerCalls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/chart":
			_, _ = w.Write([]byte(`{
				"albums": {
					"data": [{
						"id": 1001,
						"title": "Top Album BR",
						"cover_big": "https://cdn.deezer.com/album-500.jpg",
						"nb_tracks": 12,
						"artist": {"name": "Artista Top"}
					}]
				},
				"tracks": {
					"data": [{
						"id": 2002,
						"title": "Faixa Viral",
						"preview": "http://cdn.deezer.com/preview.mp3",
						"artist": {"name": "Cantor Top"},
						"album": {"title": "Single", "cover_big": "https://cdn.deezer.com/track-500.jpg"}
					}]
				}
			}`))
		case "/search/album":
			if r.URL.Query().Get("q") == "Messiah" {
				_, _ = w.Write([]byte(`{
					"data": [{
						"id": 5566,
						"title": "Handel: Messiah",
						"cover_big": "https://cdn.deezer.com/messiah-500.jpg",
						"nb_tracks": 53,
						"release_date": "2006-01-01",
						"artist": {"name": "London Symphony Orchestra"}
					}]
				}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":[]}`))
		case "/search/track":
			if r.URL.Query().Get("q") == "Messiah" {
				_, _ = w.Write([]byte(`{
					"data": [{
						"id": 7788,
						"title": "Hallelujah Chorus",
						"preview": "https://cdn.deezer.com/hallelujah.mp3",
						"artist": {"name": "Georg Friedrich Händel"},
						"album": {"title": "Handel: Messiah", "cover_big": "https://cdn.deezer.com/messiah-500.jpg"}
					}]
				}`))
				return
			}
			_, _ = w.Write([]byte(`{"data":[]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer deezerUpstream.Close()

	tvmazeUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tvmazeCalls.Add(1)
		if r.URL.Query().Get("q") == "upstream-fail" {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/shows" {
			_, _ = w.Write([]byte(`[
				{"id": 1, "name": "Low Weight", "weight": 30, "rating": {"average": 8.0}},
				{"id": 2, "name": "The Chosen", "weight": 99, "premiered": "2019-04-21", "averageRuntime": 54, "genres": ["Drama"], "rating": {"average": 9.1}, "webChannel": {"name": "Angel Studios"}, "image": {"original": "http://static.tvmaze.com/chosen.jpg"}}
			]`))
			return
		}
		_, _ = w.Write([]byte(`[
			{
				"show": {
					"id": 42191,
					"name": "The Chosen",
					"premiered": "2019-04-21",
					"averageRuntime": 54,
					"genres": ["Drama", "History"],
					"summary": "<p>Historical drama series.</p>",
					"rating": {"average": 9.1},
					"image": {
						"medium": "http://static.tvmaze.com/uploads/images/medium/1.jpg",
						"original": "http://static.tvmaze.com/uploads/images/original/1.jpg"
					},
					"webChannel": {"name": "Angel Studios"}
				}
			}
		]`))
	}))
	defer tvmazeUpstream.Close()

	cinemetaFail := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer cinemetaFail.Close()

	imdbFail := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer imdbFail.Close()

	client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		CinemetaBaseURL: cinemetaFail.URL,
		IMDbBaseURL:     imdbFail.URL,
		DeezerBaseURL:   deezerUpstream.URL,
		ITunesBaseURL:   itunesUpstream.URL,
		TVMazeBaseURL:   tvmazeUpstream.URL,
	}, itunesUpstream.Client())
	handler := NewHandlerWithSearcher(NewMemoryRepository(), client)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/media/discover", handler.Discover)
	mux.HandleFunc("GET /v1/media/search", handler.Search)
	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	t.Run("rejects unauthenticated search and discover", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=movie&q=Inception", nil)
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("search status = %d, want %d", rec.Code, http.StatusUnauthorized)
		}

		discReq := httptest.NewRequest(http.MethodGet, "/v1/media/discover?type=movie", nil)
		discRec := httptest.NewRecorder()
		authRouter.ServeHTTP(discRec, discReq)
		if discRec.Code != http.StatusUnauthorized {
			t.Fatalf("discover status = %d, want %d", discRec.Code, http.StatusUnauthorized)
		}
	})

	t.Run("validates type, short query and invalid limit", func(t *testing.T) {
		badType := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=book&q=Test", nil)
		badType.Header.Set("Authorization", "Bearer dev:user-1")
		badTypeRec := httptest.NewRecorder()
		authRouter.ServeHTTP(badTypeRec, badType)
		if badTypeRec.Code != http.StatusBadRequest {
			t.Fatalf("bad type status = %d, want %d", badTypeRec.Code, http.StatusBadRequest)
		}

		shortQ := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=movie&q=a", nil)
		shortQ.Header.Set("Authorization", "Bearer dev:user-1")
		shortQRec := httptest.NewRecorder()
		authRouter.ServeHTTP(shortQRec, shortQ)
		if shortQRec.Code != http.StatusBadRequest {
			t.Fatalf("short q status = %d, want %d", shortQRec.Code, http.StatusBadRequest)
		}

		badLimit := httptest.NewRequest(http.MethodGet, "/v1/media/discover?type=music&limit=50", nil)
		badLimit.Header.Set("Authorization", "Bearer dev:user-1")
		badLimitRec := httptest.NewRecorder()
		authRouter.ServeHTTP(badLimitRec, badLimit)
		if badLimitRec.Code != http.StatusBadRequest {
			t.Fatalf("bad limit status = %d, want %d", badLimitRec.Code, http.StatusBadRequest)
		}
	})

	t.Run("falls back BR to US for movies and caches second request", func(t *testing.T) {
		beforeCalls := itunesCalls.Load()
		for attempt := 0; attempt < 2; attempt++ {
			req := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=movie&q=Inception&limit=4", nil)
			req.Header.Set("Authorization", "Bearer dev:user-1")
			rec := httptest.NewRecorder()
			authRouter.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("attempt %d status = %d, want %d (%s)", attempt, rec.Code, http.StatusOK, rec.Body.String())
			}

			var payload searchMediaResponse
			if err := json.NewDecoder(rec.Body).Decode(&payload); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if len(payload.Items) != 1 {
				t.Fatalf("len(items) = %d, want 1", len(payload.Items))
			}
			item := payload.Items[0]
			if item.RuntimeMinutes == nil || *item.RuntimeMinutes != 148 {
				t.Fatalf("unexpected RuntimeMinutes = %v", item.RuntimeMinutes)
			}
			if item.ReleaseYear == nil || *item.ReleaseYear != 2010 {
				t.Fatalf("unexpected ReleaseYear = %v", item.ReleaseYear)
			}
			if item.CoverURL == nil || *item.CoverURL != "https://is1-ssl.mzstatic.com/image/thumb/Video/600x600bb.jpg" {
				t.Fatalf("unexpected CoverURL = %v", item.CoverURL)
			}
		}

		if diff := itunesCalls.Load() - beforeCalls; diff != 2 {
			t.Fatalf("expected 2 itunes calls (BR fallback to US, then cache hit), got %d", diff)
		}
	})

	t.Run("discovers and searches music via Deezer with 30s previewUrl", func(t *testing.T) {
		for attempt := 0; attempt < 2; attempt++ {
			discReq := httptest.NewRequest(http.MethodGet, "/v1/media/discover?type=music&limit=4", nil)
			discReq.Header.Set("Authorization", "Bearer dev:user-1")
			discRec := httptest.NewRecorder()
			authRouter.ServeHTTP(discRec, discReq)
			if discRec.Code != http.StatusOK {
				t.Fatalf("discover music status = %d, want %d", discRec.Code, http.StatusOK)
			}
			var discPayload searchMediaResponse
			if err := json.NewDecoder(discRec.Body).Decode(&discPayload); err != nil {
				t.Fatalf("decode discover music: %v", err)
			}
			if len(discPayload.Items) != 2 || discPayload.Items[0].Source != "deezer" {
				t.Fatalf("unexpected discover music items: %+v", discPayload.Items)
			}
			if discPayload.Items[1].PreviewURL == nil || *discPayload.Items[1].PreviewURL != "https://cdn.deezer.com/preview.mp3" {
				t.Fatalf("expected https previewUrl, got %v", discPayload.Items[1].PreviewURL)
			}
		}
		if deezerCalls.Load() != 1 {
			t.Fatalf("expected 1 deezer /chart call due to discover cache, got %d", deezerCalls.Load())
		}

		req := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=music&q=Messiah&limit=6", nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("search music status = %d, want %d", rec.Code, http.StatusOK)
		}
		var payload searchMediaResponse
		if err := json.NewDecoder(rec.Body).Decode(&payload); err != nil {
			t.Fatalf("decode music response: %v", err)
		}
		if len(payload.Items) != 2 || payload.Items[0].Kind != "album" || payload.Items[1].Kind != "song" {
			t.Fatalf("unexpected music items: %+v", payload.Items)
		}
		if payload.Items[0].TotalTracks == nil || *payload.Items[0].TotalTracks != 53 {
			t.Fatalf("unexpected TotalTracks = %v", payload.Items[0].TotalTracks)
		}
	})

	t.Run("discovers and searches series via TVMaze", func(t *testing.T) {
		discReq := httptest.NewRequest(http.MethodGet, "/v1/media/discover?type=series&limit=2", nil)
		discReq.Header.Set("Authorization", "Bearer dev:user-1")
		discRec := httptest.NewRecorder()
		authRouter.ServeHTTP(discRec, discReq)
		if discRec.Code != http.StatusOK {
			t.Fatalf("discover series status = %d, want %d", discRec.Code, http.StatusOK)
		}
		var discPayload searchMediaResponse
		if err := json.NewDecoder(discRec.Body).Decode(&discPayload); err != nil {
			t.Fatalf("decode discover series: %v", err)
		}
		if len(discPayload.Items) != 2 || discPayload.Items[0].ID != "tvmaze-show-2" {
			t.Fatalf("expected highest weight show first, got %+v", discPayload.Items)
		}

		req := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=series&q=Chosen&limit=4", nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d (%s)", rec.Code, http.StatusOK, rec.Body.String())
		}
		var payload searchMediaResponse
		if err := json.NewDecoder(rec.Body).Decode(&payload); err != nil {
			t.Fatalf("decode series response: %v", err)
		}
		if len(payload.Items) != 1 || payload.Items[0].Source != "tvmaze" {
			t.Fatalf("unexpected series items: %+v", payload.Items)
		}
		if payload.Items[0].ExternalRating == nil || *payload.Items[0].ExternalRating != 9.1 {
			t.Fatalf("expected ExternalRating 9.1, got %v", payload.Items[0].ExternalRating)
		}
	})

	t.Run("returns 502 when upstream fails", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=movie&q=upstream-fail", nil)
		req.Header.Set("Authorization", "Bearer dev:user-1")
		rec := httptest.NewRecorder()
		authRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadGateway {
			t.Fatalf("status = %d, want %d", rec.Code, http.StatusBadGateway)
		}
	})
}

func TestTMDBDiscoverMoviesAndSeriesWithAPIKeyAndBearer(t *testing.T) {
	var authHeaderSeen string
	var queryKeySeen string

	tmdbServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeaderSeen = r.Header.Get("Authorization")
		queryKeySeen = r.URL.Query().Get("api_key")
		w.Header().Set("Content-Type", "application/json")

		switch r.URL.Path {
		case "/trending/movie/week":
			_, _ = w.Write([]byte(`{
				"results": [{
					"id": 999,
					"title": "Duna: Parte Dois",
					"release_date": "2024-02-27",
					"overview": "Paul Atreides se une aos Fremen.",
					"poster_path": "/duna2.jpg",
					"genre_ids": [878, 12],
					"vote_average": 8.24
				}]
			}`))
		case "/trending/tv/week":
			_, _ = w.Write([]byte(`{
				"results": [{
					"id": 777,
					"name": "O Urso",
					"first_air_date": "2022-06-23",
					"overview": "Um chef jovem assume a lanchonete da família.",
					"poster_path": "/bear.jpg",
					"genre_ids": [18, 35],
					"vote_average": 8.6
				}]
			}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer tmdbServer.Close()

	// v3 short key uses ?api_key=
	clientV3 := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		TMDBBaseURL: tmdbServer.URL,
		TMDBAPIKey:  "short-v3-key",
	}, tmdbServer.Client())

	movies, err := clientV3.Discover(t.Context(), MediaTypeMovie, 5)
	if err != nil {
		t.Fatalf("discover tmdb movies: %v", err)
	}
	if queryKeySeen != "short-v3-key" || authHeaderSeen != "" {
		t.Fatalf("expected v3 api_key query auth, got key=%q auth=%q", queryKeySeen, authHeaderSeen)
	}
	if len(movies) != 1 || movies[0].Source != "tmdb" || movies[0].CoverURL == nil || *movies[0].CoverURL != "https://image.tmdb.org/t/p/w500/duna2.jpg" {
		t.Fatalf("unexpected tmdb movies: %+v", movies)
	}

	// v4 long/JWT token uses Authorization: Bearer
	clientV4 := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		TMDBBaseURL: tmdbServer.URL,
		TMDBAPIKey:  "eyJhbGciOiJIUzI1NiJ9.payload.signature-token-v4",
	}, tmdbServer.Client())

	series, err := clientV4.Discover(t.Context(), MediaTypeSeries, 5)
	if err != nil {
		t.Fatalf("discover tmdb series: %v", err)
	}
	if authHeaderSeen != "Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature-token-v4" {
		t.Fatalf("expected Bearer auth header, got %q", authHeaderSeen)
	}
	if len(series) != 1 || series[0].Title != "O Urso" || series[0].Source != "tmdb" {
		t.Fatalf("unexpected tmdb series: %+v", series)
	}
}

func TestCinemetaDiscoverSearchEnrichAndIMDbFallback(t *testing.T) {
	var metaCalls atomic.Int32
	var imdbCalls atomic.Int32

	cinemetaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/catalog/movie/top.json":
			_, _ = w.Write([]byte(`{
				"metas": [{
					"id": "tt45368240",
					"imdb_id": "tt45368240",
					"name": "You Can See Everything",
					"director": ["Nathan Fielder", "Lance Oppenheim"],
					"year": "2026",
					"runtime": "175 min",
					"imdbRating": "7.9",
					"genres": ["Documentary", "Biography"],
					"description": "Portrait of Elizabeth Holmes.",
					"poster": "http://images.metahub.space/poster/small/tt45368240/img"
				}]
			}`))
		case "/catalog/movie/top/search=Matrix.json":
			_, _ = w.Write([]byte(`{
				"metas": [{
					"id": "tt0133093",
					"imdb_id": "tt0133093",
					"name": "The Matrix",
					"releaseInfo": "1999",
					"poster": "https://images.metahub.space/poster/small/tt0133093/img"
				}]
			}`))
		case "/meta/movie/tt0133093.json":
			metaCalls.Add(1)
			_, _ = w.Write([]byte(`{
				"meta": {
					"id": "tt0133093",
					"name": "The Matrix",
					"year": "1999",
					"runtime": "136 min",
					"imdbRating": "8.7",
					"director": ["Lana Wachowski", "Lilly Wachowski"],
					"genres": ["Action", "Sci-Fi"],
					"description": "Welcome to the Real World.",
					"poster": "https://images.metahub.space/poster/small/tt0133093/img"
				}
			}`))
		default:
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))
	defer cinemetaServer.Close()

	imdbServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		imdbCalls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"d": [
				{
					"id": "tt0816692",
					"l": "Interstellar",
					"qid": "movie",
					"y": 2014,
					"s": "Matthew McConaughey, Anne Hathaway",
					"i": {"imageUrl": "https://m.media-amazon.com/images/M/interstellar.jpg"}
				},
				{
					"id": "tt9999999",
					"l": "Interstellar Special",
					"qid": "tvSpecial",
					"y": 2015
				}
			]
		}`))
	}))
	defer imdbServer.Close()

	client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		CinemetaBaseURL: cinemetaServer.URL,
		IMDbBaseURL:     imdbServer.URL,
	}, cinemetaServer.Client())

	discovered, err := client.Discover(t.Context(), MediaTypeMovie, 4)
	if err != nil {
		t.Fatalf("discover cinemeta movies: %v", err)
	}
	if len(discovered) != 1 || discovered[0].Source != "cinemeta" {
		t.Fatalf("unexpected discovered movies: %+v", discovered)
	}
	if discovered[0].CoverURL == nil || *discovered[0].CoverURL != "https://images.metahub.space/poster/medium/tt45368240/img" {
		t.Fatalf("expected upgraded poster URL, got %v", discovered[0].CoverURL)
	}

	searched, err := client.Search(t.Context(), MediaTypeMovie, "Matrix", 4)
	if err != nil {
		t.Fatalf("search cinemeta movies: %v", err)
	}
	if len(searched) != 1 || metaCalls.Load() != 1 {
		t.Fatalf("expected 1 enriched movie (metaCalls=%d), got %+v", metaCalls.Load(), searched)
	}
	if searched[0].Creator == nil || *searched[0].Creator != "Lana Wachowski, Lilly Wachowski" {
		t.Fatalf("expected enriched directors, got %v", searched[0].Creator)
	}
	if searched[0].RuntimeMinutes == nil || *searched[0].RuntimeMinutes != 136 {
		t.Fatalf("expected enriched runtime 136, got %v", searched[0].RuntimeMinutes)
	}
	if searched[0].ExternalRating == nil || *searched[0].ExternalRating != 8.7 {
		t.Fatalf("expected enriched rating 8.7, got %v", searched[0].ExternalRating)
	}

	// When Cinemeta search fails, falls back to IMDb Suggestions
	fallbackClient := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		CinemetaBaseURL: cinemetaServer.URL, // returns 500 on /search=Interestelar.json
		IMDbBaseURL:     imdbServer.URL,
	}, cinemetaServer.Client())
	imdbFallback, err := fallbackClient.Search(t.Context(), MediaTypeMovie, "Interestelar", 4)
	if err != nil {
		t.Fatalf("fallback imdb search: %v", err)
	}
	if len(imdbFallback) != 1 || imdbFallback[0].Source != "imdb" || imdbCalls.Load() != 1 {
		t.Fatalf("expected 1 imdb fallback movie, got %+v", imdbFallback)
	}
}

func TestTMDBClientRedactsAPIKeyOnTransportError(t *testing.T) {
	const secretKey = "tmdb_v3_super_secret_key"
	client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		TMDBBaseURL: "http://127.0.0.1:1",
		TMDBAPIKey:  secretKey,
	}, &http.Client{})

	_, err := client.doTMDBRequest(t.Context(), "/search/movie", nil)
	if err == nil {
		t.Fatalf("expected transport error")
	}
	if strings.Contains(err.Error(), secretKey) {
		t.Fatalf("tmdb error leaked API key: %v", err)
	}
}

func TestCinemetaMetaCacheAndCacheControlHeaders(t *testing.T) {
	var metaCalls atomic.Int32
	cinemetaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/catalog/movie/top/search=Matrix.json", "/catalog/movie/top/search=Matrix Reloaded.json", "/catalog/movie/top/search=Matrix+Reloaded.json":
			_, _ = w.Write([]byte(`{
				"metas": [{
					"id": "tt0133093",
					"imdb_id": "tt0133093",
					"name": "The Matrix",
					"releaseInfo": "1999"
				}]
			}`))
		case "/meta/movie/tt0133093.json":
			metaCalls.Add(1)
			_, _ = w.Write([]byte(`{
				"meta": {
					"id": "tt0133093",
					"name": "The Matrix",
					"year": "1999",
					"runtime": "136 min",
					"imdbRating": "8.7",
					"director": ["Lana Wachowski"],
					"description": "Neo wakes up.",
					"poster": "https://images.metahub.space/poster/small/tt0133093/img"
				}
			}`))
		case "/catalog/movie/top.json":
			_, _ = w.Write([]byte(`{
				"metas": [
					{"id": "tt1", "name": "Movie 1"},
					{"id": "tt2", "name": "Movie 2"},
					{"id": "tt3", "name": "Movie 3"}
				]
			}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer cinemetaServer.Close()

	client := NewExternalMediaClientWithProviders(ExternalMediaProvidersConfig{
		CinemetaBaseURL: cinemetaServer.URL,
		IMDbBaseURL:     cinemetaServer.URL,
		ITunesBaseURL:   cinemetaServer.URL,
	}, cinemetaServer.Client())

	if _, err := client.Search(t.Context(), MediaTypeMovie, "Matrix", 4); err != nil {
		t.Fatalf("first search failed: %v", err)
	}
	res2, err := client.Search(t.Context(), MediaTypeMovie, "Matrix Reloaded", 4)
	if err != nil {
		t.Fatalf("second search failed: %v", err)
	}
	if metaCalls.Load() != 1 {
		t.Fatalf("metaCalls = %d, want 1 (second query should reuse cached movie metadata)", metaCalls.Load())
	}
	if len(res2) != 1 || res2[0].RuntimeMinutes == nil || *res2[0].RuntimeMinutes != 136 {
		t.Fatalf("expected cached enriched runtime 136, got %+v", res2)
	}

	handler := NewHandlerWithSearcher(NewMemoryRepository(), client)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/media/discover", handler.Discover)
	mux.HandleFunc("GET /v1/media/search", handler.Search)
	authRouter := httpapi.Auth(httpapi.DevTokenVerifier{AllowDevTokens: true})(mux)

	discReq := httptest.NewRequest(http.MethodGet, "/v1/media/discover?type=movie&limit=2", nil)
	discReq.Header.Set("Authorization", "Bearer dev:user-1")
	discRec := httptest.NewRecorder()
	authRouter.ServeHTTP(discRec, discReq)
	if discRec.Code != http.StatusOK {
		t.Fatalf("discover status = %d, want 200", discRec.Code)
	}
	if cc := discRec.Header().Get("Cache-Control"); cc != "private, max-age=300, stale-while-revalidate=600" {
		t.Fatalf("discover Cache-Control = %q", cc)
	}

	searchReq := httptest.NewRequest(http.MethodGet, "/v1/media/search?type=movie&q=Matrix&limit=4", nil)
	searchReq.Header.Set("Authorization", "Bearer dev:user-1")
	searchRec := httptest.NewRecorder()
	authRouter.ServeHTTP(searchRec, searchReq)
	if searchRec.Code != http.StatusOK {
		t.Fatalf("search status = %d, want 200", searchRec.Code)
	}
	if cc := searchRec.Header().Get("Cache-Control"); cc != "private, max-age=180" {
		t.Fatalf("search Cache-Control = %q", cc)
	}
}
