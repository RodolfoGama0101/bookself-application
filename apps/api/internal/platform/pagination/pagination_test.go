package pagination

import (
	"errors"
	"slices"
	"testing"
	"time"
)

func TestCursorRoundTripAndValidation(t *testing.T) {
	ts := time.Date(2026, 12, 4, 21, 30, 15, 123456789, time.UTC)
	filter := FilterHash("book", "in_progress", "agostinho")
	encoded := EncodeCursor(ts, "book-42", filter)
	if encoded == "" {
		t.Fatal("expected non-empty encoded cursor")
	}

	decoded, err := DecodeCursor(encoded, filter)
	if err != nil {
		t.Fatalf("DecodeCursor failed: %v", err)
	}
	if decoded.ID != "book-42" {
		t.Fatalf("ID = %q, want %q", decoded.ID, "book-42")
	}
	if !decoded.Time().Equal(ts.Truncate(time.Microsecond)) {
		t.Fatalf("Time = %v, want %v", decoded.Time(), ts.Truncate(time.Microsecond))
	}

	invalidCases := []struct {
		name   string
		raw    string
		filter string
	}{
		{name: "empty", raw: "", filter: filter},
		{name: "bad base64", raw: "!!!not-base64!!!", filter: filter},
		{name: "wrong filter", raw: encoded, filter: FilterHash("book", "completed", "agostinho")},
		{name: "invalid json", raw: "bm90LWpzb24", filter: filter},
		{name: "bad version", raw: "eyJ2IjoyLCJ1IjoxMDAwLCJpZCI6ImExIn0", filter: ""},
		{name: "bad id slash", raw: "eyJ2IjoxLCJ1IjoxMDAwLCJpZCI6ImEvMSJ9", filter: ""},
	}

	for _, tc := range invalidCases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := DecodeCursor(tc.raw, tc.filter); !errors.Is(err, ErrInvalidCursor) {
				t.Fatalf("err = %v, want ErrInvalidCursor", err)
			}
		})
	}
}

func TestIsAfterCursor(t *testing.T) {
	ts := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	cur := Cursor{
		V:         CursorVersion,
		UpdatedAt: ts.UnixNano(),
		ID:        "item-050",
	}

	if IsAfterCursor(ts.Add(time.Millisecond), "item-001", cur) {
		t.Fatal("newer timestamp should not be after cursor in DESC order")
	}
	if IsAfterCursor(ts, "item-050", cur) {
		t.Fatal("equal timestamp and equal ID should not be after cursor")
	}
	if IsAfterCursor(ts, "item-051", cur) {
		t.Fatal("equal timestamp and larger ID should not be after cursor in ID DESC order")
	}
	if !IsAfterCursor(ts, "item-049", cur) {
		t.Fatal("equal timestamp and smaller ID should be after cursor in ID DESC order")
	}
	if !IsAfterCursor(ts.Add(-time.Microsecond), "item-999", cur) {
		t.Fatal("older timestamp should be after cursor")
	}
}

func TestSearchTokensAndMatching(t *testing.T) {
	tokens := BuildSearchTokens("Confissões", "Agostinho de Hipona")
	for _, want := range []string{"c", "co", "conf", "confissoes", "agostinho", "hipona"} {
		if !slices.Contains(tokens, want) {
			t.Fatalf("missing expected token %q in %v", want, tokens)
		}
	}

	qTokens := TokenizeQuery("confissoes agost")
	if len(qTokens) != 2 {
		t.Fatalf("unexpected query tokens: %v", qTokens)
	}
	idxTok, exact := PrimaryIndexToken(qTokens)
	if idxTok != "confissoes" || exact {
		t.Fatalf("PrimaryIndexToken = (%q, %v), want (%q, false)", idxTok, exact, "confissoes")
	}

	singleTok, exactSingle := PrimaryIndexToken(TokenizeQuery("João"))
	if singleTok != "joao" || !exactSingle {
		t.Fatalf("PrimaryIndexToken single = (%q, %v), want (%q, true)", singleTok, exactSingle, "joao")
	}

	if !MatchesQuery(qTokens, "Confissões", "Agostinho de Hipona") {
		t.Fatal("expected query to match accented title and author prefix")
	}
	if MatchesQuery(TokenizeQuery("confissoes aquino"), "Confissões", "Agostinho de Hipona") {
		t.Fatal("expected multi-token AND search to reject partial match")
	}
}
