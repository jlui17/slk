package pinned

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// MaxTitle is the most runes a pinned thread's title holds, typed or
// the model's.
const MaxTitle = 80

// TitleOf is the title a pinned thread shows: the one he typed, else the
// model's, else its root's line.
func TitleOf(p Pin, root string) string {
	switch {
	case p.TypedTitle != "":
		return p.TypedTitle
	case p.AutoTitle != "":
		return p.AutoTitle
	}
	return root
}

// dropsFromTitle is a character no title keeps, typed or the model's:
// a bidi embedding, override or isolate (U+202A–202E, U+2066–2069)
// would turn the rest of the row around, and a line or paragraph
// separator (U+2028, U+2029) would break it. The reader cannot see them
// in the field, so his title loses them as the model's does.
func dropsFromTitle(r rune) bool {
	return '\u202a' <= r && r <= '\u202e' || '\u2066' <= r && r <= '\u2069' || r == '\u2028' || r == '\u2029'
}

// visible says s has a character that draws: a letter, a digit, a mark of
// punctuation or a symbol (an emoji). A title of only spaces, zero-width
// characters or combining marks is no title: the row shows the next one.
func visible(s string) bool {
	return strings.ContainsFunc(s, func(r rune) bool { return unicode.In(r, unicode.L, unicode.N, unicode.P, unicode.S) })
}

// CleanTitle is a model's title as a row may show it: its first line,
// with every control character and every character dropsFromTitle names
// dropped, its spaces collapsed, cut to MaxTitle runes. "" means there is
// nothing to show, a title with no visible character too.
func CleanTitle(s string) string {
	s, _, _ = strings.Cut(s, "\n")
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == utf8.RuneError || dropsFromTitle(r) {
			return -1
		}
		return r
	}, s)
	s = strings.Join(strings.Fields(s), " ")
	if !visible(s) {
		return ""
	}
	if utf8.RuneCountInString(s) > MaxTitle {
		s = strings.TrimSpace(string([]rune(s)[:MaxTitle-1])) + "…"
	}
	return s
}

// TypedTitle is the title he typed as slk keeps it, or why it may not:
// one line with no control character, the characters dropsFromTitle
// names dropped, its ends trimmed, at most MaxTitle runes. A title with
// no visible character is "", which takes his title away.
func TypedTitle(typed string) (title, refusal string) {
	switch {
	case !utf8.ValidString(typed):
		return "", "That title is not text"
	case strings.ContainsFunc(typed, unicode.IsControl):
		return "", "That title holds a line break or a control character"
	}
	title = strings.TrimSpace(strings.Map(func(r rune) rune {
		if dropsFromTitle(r) {
			return -1
		}
		return r
	}, typed))
	if !visible(title) {
		return "", ""
	}
	if utf8.RuneCountInString(title) > MaxTitle {
		return "", "That title is longer than 80 characters"
	}
	return title, ""
}
