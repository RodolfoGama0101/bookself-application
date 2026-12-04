package httpapi

import (
	"errors"
	"net/url"
	"regexp"
)

var (
	bearerSecretRe = regexp.MustCompile(`(?i)\bBearer\s+[A-Za-z0-9\-._~+/]+=*`)
	querySecretRe  = regexp.MustCompile(`(?i)([?&](?:key|api_key|apikey|token|access_token)=)[^&\s"']+`)
	emailRe        = regexp.MustCompile(`\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b`)
)

// SanitizeText redacts bearer tokens, secret query parameters, and email addresses
// before text is written to logs or error responses.
func SanitizeText(raw string) string {
	if raw == "" {
		return ""
	}
	redacted := bearerSecretRe.ReplaceAllString(raw, "Bearer [REDACTED]")
	redacted = querySecretRe.ReplaceAllString(redacted, "${1}[REDACTED]")
	redacted = emailRe.ReplaceAllString(redacted, "[REDACTED_EMAIL]")
	return redacted
}

// SanitizeURLError strips userinfo and query parameters from url.Error values
// so upstream API keys (e.g., ?key= or ?api_key=) never appear in error strings.
func SanitizeURLError(err error) string {
	if err == nil {
		return ""
	}
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		safeURL := urlErr.URL
		if parsed, parseErr := url.Parse(urlErr.URL); parseErr == nil {
			parsed.User = nil
			if parsed.RawQuery != "" {
				parsed.RawQuery = "[REDACTED]"
			}
			parsed.Fragment = ""
			safeURL = parsed.String()
		} else {
			safeURL = SanitizeText(safeURL)
		}
		errDetail := ""
		if urlErr.Err != nil {
			errDetail = SanitizeText(urlErr.Err.Error())
		}
		return urlErr.Op + ` "` + safeURL + `": ` + errDetail
	}
	return SanitizeText(err.Error())
}
