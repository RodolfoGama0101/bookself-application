package catalog

import (
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"
	"unicode/utf8"
)

var sourceProviderPattern = regexp.MustCompile("^[a-z][a-z0-9-]{1,31}$")

func validExternalMediaSource(source ExternalMediaSource) bool {
	return sourceProviderPattern.MatchString(source.Provider) &&
		source.ID == strings.TrimSpace(source.ID) && source.ID != "" &&
		utf8.RuneCountInString(source.ID) <= 200 && !strings.ContainsAny(source.ID, "\r\n\x00")
}

func externalMediaID(mediaType MediaType, source ExternalMediaSource) string {
	digest := sha256.Sum256([]byte(string(mediaType) + ":" + source.Provider + ":" + source.ID))
	return "catalog-" + hex.EncodeToString(digest[:])
}
