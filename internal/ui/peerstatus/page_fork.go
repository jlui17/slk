package peerstatus

import (
	"strings"
	"time"
)

// PageWords is what st.Glyph(now) stands for, in words, for slk's web
// page, which gives them as the glyph's label: "In a huddle" for the
// headphones, else the status text, else the status emoji's name. ""
// when Glyph(now) is "".
func PageWords(st Status, now time.Time) string {
	switch {
	case st.InHuddle(now):
		return "In a huddle"
	case !st.HasStatus(now):
		return ""
	case st.Text != "":
		return st.Text
	}
	return strings.Trim(st.Emoji, ":")
}
