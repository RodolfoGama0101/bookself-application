package httpapi

import (
	"bytes"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func TestProviderTransportRecordsFailureWithoutURL(t *testing.T) {
	var output bytes.Buffer
	cause := errors.New("request failed for key=secret")
	transport := ProviderTransport{
		Logger: slog.New(slog.NewJSONHandler(&output, nil)),
		Base: roundTripFunc(func(*http.Request) (*http.Response, error) {
			return nil, cause
		}),
	}
	request, err := http.NewRequest(http.MethodGet, "https://api.themoviedb.org/3/search?key=secret", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := transport.RoundTrip(request); !errors.Is(err, cause) {
		t.Fatalf("RoundTrip error = %v, want %v", err, cause)
	}
	log := output.String()
	if !strings.Contains(log, `"provider":"tmdb"`) || !strings.Contains(log, `"failed":true`) || strings.Contains(log, "secret") {
		t.Fatalf("unexpected log fields: %s", log)
	}
}
