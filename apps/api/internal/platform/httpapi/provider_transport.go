package httpapi

import (
	"log/slog"
	"net/http"
	"time"
)

// NewPooledTransport clones http.DefaultTransport with higher per-host idle connection pooling
// so concurrent catalog requests reuse TLS connections across external providers.
func NewPooledTransport() *http.Transport {
	if base, ok := http.DefaultTransport.(*http.Transport); ok {
		t := base.Clone()
		t.MaxIdleConns = 100
		t.MaxIdleConnsPerHost = 20
		t.MaxConnsPerHost = 32
		t.IdleConnTimeout = 90 * time.Second
		t.ForceAttemptHTTP2 = true
		return t
	}
	return &http.Transport{
		MaxIdleConns:        100,
		MaxIdleConnsPerHost: 20,
		MaxConnsPerHost:     32,
		IdleConnTimeout:     90 * time.Second,
		ForceAttemptHTTP2:   true,
	}
}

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
