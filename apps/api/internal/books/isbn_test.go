package books

import "testing"

func TestNormalizeISBN(t *testing.T) {
	for _, tc := range []struct {
		input string
		want  string
	}{
		{"0-306-40615-2", "9780306406157"},
		{"0-8044-2957-x", "9780804429573"},
		{"978 0 306 40615 7", "9780306406157"},
		{"9791090636071", "9791090636071"},
		{"9780306406158", ""},
		{"0306406150", ""},
		{"4006381333931", ""},
		{"Some book title", ""},
	} {
		t.Run(tc.input, func(t *testing.T) {
			got, ok := normalizeISBN(tc.input)
			if ok != (tc.want != "") || (ok && got != tc.want) {
				t.Fatalf("normalizeISBN(%q) = %q, %t; want %q", tc.input, got, ok, tc.want)
			}
		})
	}
}
