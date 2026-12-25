package gui

import (
	"strings"
	"testing"
)

// A theme's name shows in Settings, in the question before its file is
// removed and in what slk says of it: a file whose name holds a control
// character, or one that changes the direction of text or does not
// show, is refused, and says why.
func TestParseThemeRefusesANameWithHiddenCharacters(t *testing.T) {
	file := func(name string) []byte {
		return []byte(`{"name":` + name + `,"appearance":"dark","canvas":"#202020","accent":"#74a7fb"}`)
	}
	want := "Its name holds a character that does not show: a control character, or one that turns the direction of the text."
	for _, name := range []string{
		`"a\u0000b"`,
		`"two\nlines"`,
		`"a tab\there"`,
		`"\u202egnp.exe"`,
		`"night\u200b"`,
		`"left\u2066right\u2069"`,
		`"line\u2028break"`,
		`"a\u0000b\n\u202egnp.exe\u200b"`,
	} {
		if _, why := parseTheme("a-theme", file(name)); why != want {
			t.Errorf("name %s: %q, want %q", name, why, want)
		}
	}
	for _, name := range []string{`"Harbor Night"`, `"Café Noir"`, `"夜の港"`, `"Tide & Table (dark)"`, `"  Padded  "`} {
		theme, why := parseTheme("a-theme", file(name))
		if why != "" {
			t.Errorf("name %s is refused: %s", name, why)
		} else if theme.Name != strings.TrimSpace(strings.Trim(name, `"`)) {
			t.Errorf("name %s reads as %q", name, theme.Name)
		}
	}
}
