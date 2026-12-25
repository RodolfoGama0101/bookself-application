package books

import (
	"strings"
	"unicode"
)

// normalizeISBN returns the canonical ISBN-13 for a valid ISBN-10 or ISBN-13.
func normalizeISBN(value string) (string, bool) {
	digits := strings.Map(func(char rune) rune {
		if char == '-' || unicode.IsSpace(char) {
			return -1
		}
		return unicode.ToUpper(char)
	}, value)

	switch len(digits) {
	case 10:
		total := 0
		for i := range 10 {
			value := int(digits[i]) - '0'
			if i == 9 && digits[i] == 'X' {
				value = 10
			} else if value < 0 || value > 9 {
				return "", false
			}
			total += (10 - i) * value
		}
		if total%11 != 0 {
			return "", false
		}
		prefix := "978" + digits[:9]
		return prefix + string('0'+byte(isbn13CheckDigit(prefix))), true //nolint:gosec // check digit is in 0..9
	case 13:
		if !strings.HasPrefix(digits, "978") && !strings.HasPrefix(digits, "979") {
			return "", false
		}
		for _, char := range digits {
			if char < '0' || char > '9' {
				return "", false
			}
		}
		return digits, isbn13CheckDigit(digits[:12]) == int(digits[12]-'0')
	default:
		return "", false
	}
}

func isbn13CheckDigit(prefix string) int {
	sum := 0
	for i, digit := range prefix {
		sum += int(digit-'0') * (1 + 2*(i%2))
	}
	return (10 - sum%10) % 10
}
