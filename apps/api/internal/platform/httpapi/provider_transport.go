package httpapi

import (
	"log/slog"
	"net/http"
	"time"
)

// ProviderTransport logs only bounded provider names and outcomes. URLs and headers
// can contain search terms and API keys, so they are excluded from the event.
type ProviderTransport struct {
	Logger *slog.Logger
	Base   http.RoundTripper
}

func (t ProviderTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	start := time.Now()
	response, err := t.Base.RoundTrip(request)
	provider := providerName(request.URL.Hostname())
	status := 0
	if response != nil {
		status = response.StatusCode
	}
	if provider != "" {
		requestID, _ := request.Context().Value(requestIDContextKey).(string)
		t.Logger.InfoContext(request.Context(), "catalog provider request",
			"provider", provider, "request_id", requestID, "status", status,
			"failed", err != nil || status >= 400, "duration_ms", time.Since(start).Milliseconds())
	}
	return response, err
}

func providerName(host string) string {
	switch host {
	case "www.googleapis.com", "books.googleapis.com":
		return "google_books"
	case "openlibrary.org":
		return "open_library"
	case "api.themoviedb.org":
		return "tmdb"
	case "v3-cinemeta.strem.io":
		return "cinemeta"
	case "v3.sg.media-imdb.com", "sg.media-imdb.com":
		return "imdb"
	case "api.deezer.com":
		return "deezer"
	case "itunes.apple.com":
		return "itunes"
	case "api.tvmaze.com":
		return "tvmaze"
	default:
		return ""
	}
}
