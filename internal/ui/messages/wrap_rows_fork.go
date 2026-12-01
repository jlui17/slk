package messages

import (
	"image/color"
	"strings"
	"unicode/utf8"

	"charm.land/lipgloss/v2"
)

// lipglossFill is fillLines through lipgloss, for content its direct
// assembly would not reproduce byte for byte: a row wider than width
// (overflow, which fillLines has measured; lipgloss pads every row to
// the widest), no width at all, invalid UTF-8, or a control character
// other than newline and ESC (lipgloss rewrites a tab, a carriage
// return and the C1 controls). wrap_rows_oracle_test.go holds WrapRows
// to the lipgloss passes.
func lipglossFill(content string, width int, bg color.Color, overflow bool) ([]string, bool) {
	if !overflow && !needsLipglossFill(content, width) {
		return nil, false
	}
	st := lipgloss.NewStyle().Width(width)
	if bg != nil && !isNoColor(bg) {
		st = st.Background(bg)
	}
	return strings.Split(st.Render(content), "\n"), true
}

func needsLipglossFill(content string, width int) bool {
	if width <= 0 || !utf8.ValidString(content) {
		return true
	}
	for _, r := range content {
		if (r < 0x20 && r != '\n' && r != 0x1b) || (r >= 0x7f && r <= 0x9f) {
			return true
		}
	}
	return false
}
