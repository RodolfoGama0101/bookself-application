package bible

import "testing"

func TestCatalogARCIntegrity(t *testing.T) {
	if len(BookChapters) != 66 {
		t.Fatalf("len(BookChapters) = %d, want 66", len(BookChapters))
	}

	otCount, ntCount := 0, 0
	otChapters, ntChapters := 0, 0
	for code, chapters := range BookChapters {
		if chapters <= 0 {
			t.Fatalf("book %s has non-positive chapter count %d", code, chapters)
		}
		if IsOldTestament(code) {
			otCount++
			otChapters += chapters
		} else {
			ntCount++
			ntChapters += chapters
		}
	}

	if otCount != 39 || ntCount != 27 {
		t.Fatalf("OT/NT book counts = (%d, %d), want (39, 27)", otCount, ntCount)
	}
	if otChapters != TotalOldTestamentChapters || ntChapters != TotalNewTestamentChapters {
		t.Fatalf("OT/NT chapters = (%d, %d), want (%d, %d)", otChapters, ntChapters, TotalOldTestamentChapters, TotalNewTestamentChapters)
	}
	if otChapters+ntChapters != TotalBibleChapters {
		t.Fatalf("total chapters = %d, want %d", otChapters+ntChapters, TotalBibleChapters)
	}

	expectedCritical := map[string]int{
		"JOL": 3,
		"MAL": 4,
		"SNG": 8,
		"PSA": 150,
	}
	for code, want := range expectedCritical {
		if got := BookChapters[code]; got != want {
			t.Fatalf("BookChapters[%s] = %d, want %d", code, got, want)
		}
	}
}
