package linkpicker

import (
	"fmt"
	"strconv"
	"strings"

	"charm.land/lipgloss/v2"

	"github.com/gammons/slk/internal/bubbles/ansi"
	"github.com/gammons/slk/internal/bubbles/chrome"
)

// Box renders the fork's picker box at the width SetWidth and the height
// SetTermHeight gave, or "" when it is hidden. The App composites it
// over its background in place of upstream's View.
func (m *Model) Box() string {
	if !m.visible {
		return ""
	}
	return m.renderBox(m.width)
}

// checkbox renders row i's mark column, "" outside multi-select. The
// mark is the x itself; its accent color is decoration only.
func (m *Model) checkbox(i int) string {
	if !m.multiSelect {
		return ""
	}
	muted := m.styles.Chrome.Footer
	if !m.marked[i] {
		return muted.Render("[ ] ")
	}
	x := m.styles.Chrome.Marker.Render("x")
	return muted.Render("[") + x + muted.Render("] ")
}

// maxWindowRows caps the scroll window on a tall terminal. The app
// fetches a message preview per row in view, so it also bounds how many
// Slack calls opening the picker makes at once.
const maxWindowRows = 20

// boxChromeRows is every line of the box but the item rows (border,
// padding, title, filter line, blank, footer), plus one free terminal
// line above and below it.
const boxChromeRows = 10

// maxBoxWidth is how far widenForRows grows the box on a wide terminal.
const maxBoxWidth = 160

// widenForRows grows the box until the widest row fits, as far as
// maxBoxWidth and the terminal allow. It goes by the rows as they were
// at Open, so a preview landing never resizes the box.
func (m *Model) widenForRows(overlayWidth, termWidth int) int {
	need := 1 + lipgloss.Width(m.checkbox(0)) + m.rowWidth + lipgloss.Width(" [slk]") + 4
	return max(overlayWidth, min(need, maxBoxWidth, termWidth-2))
}

// The Side column takes a third of what a row has for its text and its
// Side, between sideMinWidth and sideMaxWidth cells. Under sideMinRoom
// cells for the two it is not drawn: the text matters more.
const (
	sideMinWidth = 16
	sideMaxWidth = 40
	sideMinRoom  = 40
	sideGap      = 2
)

// sideWidth depends only on what is fixed when the picker opens (the
// box, the labels, the checkbox), so the column is where it was when a
// preview lands.
func (m *Model) sideWidth(innerWidth int) int {
	label := 0
	for _, it := range m.items {
		label = max(label, lipgloss.Width(it.Label)+2)
	}
	room := innerWidth - 1 - lipgloss.Width(m.checkbox(0)) - label - lipgloss.Width(" [slk]")
	if room < sideMinRoom {
		return 0
	}
	return min(max(room/3, sideMinWidth), sideMaxWidth)
}

// drawnText is rowText, but for a row whose Side column is not drawn
// for want of room (sideWidth 0) and whose preview has not landed: its
// fallback text says when, and without its Side nothing says where.
func drawnText(it Item, sideWidth int) string {
	if it.Side != "" && !it.previewed && sideWidth == 0 {
		it.Display = it.Side + " \u00b7 " + it.Display
	}
	return rowText(it)
}

// sideColumn is the Side column of row it as drawn, gap included: ""
// for a row without a Side, whose text may run on to the badge. A row
// without the [slk] badge keeps the badge's cells empty, so the column
// lines up with the rows that have it. width is sideWidth's.
func (m *Model) sideColumn(it Item, width int) string {
	if it.Side == "" || width == 0 {
		return ""
	}
	side := ansi.Truncate(it.Side, width)
	if !it.InApp {
		width += lipgloss.Width(" [slk]")
	}
	side = strings.Repeat(" ", sideGap) + side + strings.Repeat(" ", max(width-lipgloss.Width(side), 0))
	return m.styles.Chrome.Footer.Render(side)
}

// withTitleStatus right-aligns on the rendered title line where the
// scroll window is ("7–18 of 46") when it does not hold every row, and
// an "N marked" counter once anything is marked. Under a filter the
// rows counted are its matches and the line says so ("4 matches",
// "1–14 of 15 matches"), also when they all fit; none is filterLine's
// "no matching rows".
func (m *Model) withTitleStatus(title string, innerWidth int, window []int) string {
	shown := m.filtered
	var parts []string
	position := ""
	if len(window) < len(shown) {
		position = fmt.Sprintf("%d–%d of ", m.top+1, m.top+len(window))
	}
	switch {
	case m.query == "":
		if position != "" {
			parts = append(parts, position+strconv.Itoa(len(shown)))
		}
	case len(shown) == 1:
		parts = append(parts, "1 match")
	case len(shown) > 1:
		parts = append(parts, fmt.Sprintf("%s%d matches", position, len(shown)))
	}
	if n := len(m.Marked()); n > 0 {
		parts = append(parts, fmt.Sprintf("%d marked", n))
	}
	if len(parts) == 0 {
		return title
	}
	style := m.styles.Chrome.Footer
	status := style.Render(strings.Join(parts, " · "))
	gap := innerWidth - lipgloss.Width(title) - lipgloss.Width(status)
	if gap < 1 {
		gap = 1
	}
	return title + style.Render(strings.Repeat(" ", gap)) + status
}

// filterLine is the line under the title: empty until / starts a
// filter, then "/text", with a block cursor while keys go to it.
func (m *Model) filterLine() string {
	if m.query == "" && !m.filtering {
		return ""
	}
	line := "/" + m.query
	if m.filtering {
		line += "\u2588"
	}
	line = m.styles.Chrome.Row.Render(line)
	if len(m.filtered) == 0 {
		line += m.styles.Chrome.Footer.Render("  no matching rows")
	}
	return line
}

// footerText is the key hints for the picker's state. The separators
// are two spaces, not upstream's three, and "j/k move" is dropped in
// multi-select, so the line fits the box an 80-column terminal gets; a
// narrower box cuts it rather than wrap it into a taller box.
func (m *Model) footerText(innerWidth int) string {
	text := "/ filter  j/k move  enter select  esc close"
	if m.multiSelect {
		text = "/ filter  space mark  a all  enter open  esc close"
	}
	if m.filtering {
		text = "\u2191/\u2193 move  tab to list  enter select  esc clear"
		if m.multiSelect {
			text = "\u2191/\u2193 move  tab mark rows  enter open  esc clear"
		}
	} else if m.query != "" {
		text = strings.Replace(text, "esc close", "esc clear", 1)
	}
	return ansi.Truncate(text, innerWidth)
}

// renderBox draws the picker: its title with the filter and scroll
// status, the filter line, the visible window of rows (checkbox, text,
// muted detail, side column, [slk] badge) and the footer. The fork's
// own layout inside the shared chrome box, where upstream lays its
// other modals out with chrome.Frame (#306): the window, filter, marks
// and side column are the fork's.
func (m *Model) renderBox(termWidth int) string {
	overlayWidth := termWidth * 6 / 10
	if overlayWidth < 40 {
		overlayWidth = 40
	}
	if overlayWidth > 80 {
		overlayWidth = 80
	}
	if overlayWidth > termWidth-2 {
		overlayWidth = termWidth - 2
	}
	overlayWidth = m.widenForRows(overlayWidth, termWidth)
	innerWidth := overlayWidth - 4 // border + padding

	s := m.styles.Chrome
	window := m.window()
	title := m.withTitleStatus(s.Title.Render(m.title), innerWidth, window)

	sideWidth := m.sideWidth(innerWidth)
	var rows []string
	for at, i := range window {
		it := m.items[i]
		text := drawnText(it, sideWidth)
		badge := ""
		if it.InApp {
			badge = " [slk]"
		}
		budget := innerWidth - 1 - lipgloss.Width(badge) // 1 = indicator column
		budget -= lipgloss.Width(m.checkbox(i))
		side := m.sideColumn(it, sideWidth)
		budget -= lipgloss.Width(side)
		if budget < 1 {
			budget = 1
		}
		if lipgloss.Width(text) > budget {
			text = ansi.Truncate(text, budget)
		}
		// Detail rides muted in whatever space the main text leaves;
		// dropped entirely when the row is too tight for it to help.
		detail := it.Detail
		detailBudget := budget - lipgloss.Width(text) - 2
		if detail != "" && detailBudget >= 4 {
			if lipgloss.Width(detail) > detailBudget {
				detail = ansi.Truncate(detail, detailBudget)
			}
		} else {
			detail = ""
		}
		mainStyle := s.Row
		indicator := " "
		if m.top+at == m.selected {
			mainStyle = s.RowSelected
			indicator = s.Marker.Render("\u258c")
		}
		indicator += m.checkbox(i)
		row := indicator + mainStyle.Render(text)
		used := lipgloss.Width(text)
		if detail != "" {
			row += s.Footer.Render("  " + detail)
			used += 2 + lipgloss.Width(detail)
		}
		if used < budget {
			row += mainStyle.Render(strings.Repeat(" ", budget-used))
		}
		rows = append(rows, row+side+m.styles.Badge.Render(badge))
	}

	footer := s.Footer.Render(m.footerText(innerWidth))
	content := title + "\n" + m.filterLine() + "\n" + strings.Join(rows, "\n") + "\n\n" + footer
	return chrome.Box(s, content, overlayWidth)
}
