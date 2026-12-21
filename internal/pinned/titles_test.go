package pinned

import (
	"strings"
	"testing"
	"unicode/utf8"
)

// The typed title wins over the model's, which wins over the root.
func TestTitleOfPrefersTypedThenModelThenRoot(t *testing.T) {
	for _, c := range []struct {
		pin  Pin
		want string
	}{
		{Pin{}, "who has the van keys?"},
		{Pin{AutoTitle: "van keys"}, "van keys"},
		{Pin{AutoTitle: "van keys", TypedTitle: "Keys for Tuesday"}, "Keys for Tuesday"},
		{Pin{TypedTitle: "Keys for Tuesday"}, "Keys for Tuesday"},
	} {
		if got := TitleOf(c.pin, "who has the van keys?"); got != c.want {
			t.Errorf("TitleOf(%+v) = %q, want %q", c.pin, got, c.want)
		}
	}
}

// A model's title is one line with no control character, its spaces
// collapsed, cut to 80 runes; markup, quotes, emoji and right-to-left
// text pass as text (the page escapes them).
func TestCleanTitleIsOneShortLine(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"  label   printer  ", "label printer"},
		{"label printer\nsecond line", "label printer"},
		{"van\tkeys\x00\x1b[31m", "vankeys[31m"},
		{`<b>"wide" & labels</b> 🖨`, `<b>"wide" & labels</b> 🖨`},
		{"ספירת מלאי ‮abc", "ספירת מלאי abc"},
		{"", ""},
		// Isolates and line separators go too, and a title with no
		// visible character is none.
		{"\u2066van\u2069 keys\u2028list\u2029", "van keyslist"},
		{"\u200b\u200b\u200b", ""},
		{"\ufeff \u200f\u061c", ""},
		{"\u0300\u0300\u0300", ""},
	} {
		if got := CleanTitle(c.in); got != c.want {
			t.Errorf("CleanTitle(%q) = %q, want %q", c.in, got, c.want)
		}
	}
	long := CleanTitle(strings.Repeat("ab ", 40))
	if n := utf8.RuneCountInString(long); n > MaxTitle || !strings.HasSuffix(long, "…") {
		t.Errorf("a long title: %d runes %q", n, long)
	}
}

// A typed title is refused with a line break, a control character or
// past 80 runes (80 runes of emoji are fine); it loses what no title
// keeps (bidi overrides and isolates, line separators), and one with no
// visible character is "", which takes his title away.
func TestTypedTitle(t *testing.T) {
	for _, c := range []struct {
		in, want string
		ok       bool
	}{
		{"", "", true},
		{` Van <keys> & "Tuesday" `, `Van <keys> & "Tuesday"`, true},
		{strings.Repeat("🚐", 80), strings.Repeat("🚐", 80), true},
		{strings.Repeat("🚐", 81), "", false},
		{"two\nlines", "", false},
		{"tab\there", "", false},
		{"bad \xff byte", "", false},
		{"Van \u202eatored", "Van atored", true},
		{"\u2066x\u2069 and \u2028y\u2029", "x and y", true},
		{"\u200b\u200b", "", true},
		{"\u0300\u0300\u0300", "", true},
	} {
		got, why := TypedTitle(c.in)
		if (why == "") != c.ok || got != c.want {
			t.Errorf("TypedTitle(%q) = %q, %q; want %q, ok=%v", c.in, got, why, c.want, c.ok)
		}
	}
}
