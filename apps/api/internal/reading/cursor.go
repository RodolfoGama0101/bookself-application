package reading

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"strings"
	"time"

	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/httpapi"
	"github.com/rodolfo/bookself-aplication/apps/api/internal/platform/pagination"
)

const cursorVersion = 1

type Cursor struct {
	V          int    `json:"v"`
	LoggedDate string `json:"d"`
	CreatedAt  int64  `json:"c"`
	ID         string `json:"id"`
	Filter     string `json:"f,omitempty"`
}

func (c Cursor) Time() time.Time {
	return time.Unix(0, c.CreatedAt).UTC()
}

func SessionsFilterHash(params ListSessionsParams) string {
	kind := ""
	if params.Kind != nil {
		kind = string(*params.Kind)
	}
	return pagination.FilterHash(
		"reading_sessions",
		strings.TrimSpace(params.BookID),
		strings.TrimSpace(params.From),
		strings.TrimSpace(params.To),
		kind,
	)
}

func EncodeCursor(loggedDate string, createdAt time.Time, id, filterHash string) string {
	payload := Cursor{
		V:          cursorVersion,
		LoggedDate: loggedDate,
		CreatedAt:  createdAt.UTC().Truncate(time.Microsecond).UnixNano(),
		ID:         id,
		Filter:     filterHash,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString(raw)
}

func DecodeCursor(raw, expectedFilterHash string) (Cursor, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return Cursor{}, ErrInvalidCursor
	}
	decoded, err := base64.RawURLEncoding.DecodeString(trimmed)
	if err != nil {
		return Cursor{}, ErrInvalidCursor
	}

	var cur Cursor
	dec := json.NewDecoder(bytes.NewReader(decoded))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&cur); err != nil {
		return Cursor{}, ErrInvalidCursor
	}
	var trailing any
	if err := dec.Decode(&trailing); err != io.EOF {
		return Cursor{}, ErrInvalidCursor
	}

	if cur.V != cursorVersion || cur.CreatedAt <= 0 {
		return Cursor{}, ErrInvalidCursor
	}
	if _, err := ParseCivilDate(cur.LoggedDate); err != nil {
		return Cursor{}, ErrInvalidCursor
	}
	if cur.ID != strings.TrimSpace(cur.ID) || !httpapi.ValidateResourceID(cur.ID, 128) {
		return Cursor{}, ErrInvalidCursor
	}
	if cur.Filter != expectedFilterHash {
		return Cursor{}, ErrInvalidCursor
	}
	return cur, nil
}

func IsAfterCursor(loggedDate string, createdAt time.Time, id string, c Cursor) bool {
	if loggedDate < c.LoggedDate {
		return true
	}
	if loggedDate > c.LoggedDate {
		return false
	}
	u := createdAt.UTC().Truncate(time.Microsecond)
	cTime := c.Time()
	if u.Before(cTime) {
		return true
	}
	if u.Equal(cTime) && id < c.ID {
		return true
	}
	return false
}
