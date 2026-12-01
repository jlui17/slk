package linkpicker

import (
	"slices"
	"strings"

	"charm.land/lipgloss/v2"

	"github.com/gammons/slk/internal/bubbles/chrome"
)

// SetDisplay replaces row index's Display text in place (async
// preview fill). Out-of-range indexes are ignored.
func (m *Model) SetDisplay(index int, display string) {
	if index >= 0 && index < len(m.items) {
		m.items[index].Display = display
		m.items[index].previewed = true
	}
}

// SetSide replaces row index's Side in place (async preview fill).
// Out-of-range indexes are ignored.
func (m *Model) SetSide(index int, side string) {
	if index >= 0 && index < len(m.items) {
		m.items[index].Side = side
	}
}

// SetMultiSelect turns row marking on for the picker Open just showed.
// Open and Close turn it back off.
func (m *Model) SetMultiSelect(on bool) { m.multiSelect = on }

// MultiSelect reports whether rows can be marked.
func (m *Model) MultiSelect() bool { return m.multiSelect }

// ToggleMark flips the mark on the highlighted row.
func (m *Model) ToggleMark() {
	if len(m.filtered) == 0 {
		return
	}
	if m.marked == nil {
		m.marked = make(map[int]bool)
	}
	i := m.filtered[m.selected]
	m.marked[i] = !m.marked[i]
}

// ToggleMarkAll clears the mark of every row the filter shows when all
// of them are marked, and marks them all otherwise. Marks on rows the
// filter hides stay.
func (m *Model) ToggleMarkAll() {
	mark := false
	for _, i := range m.filtered {
		mark = mark || !m.marked[i]
	}
	if m.marked == nil {
		m.marked = make(map[int]bool, len(m.filtered))
	}
	for _, i := range m.filtered {
		m.marked[i] = mark
	}
}

// Marked returns the marked rows in list order, hidden ones included.
func (m *Model) Marked() []Item {
	var out []Item
	for i, it := range m.items {
		if m.marked[i] {
			out = append(out, it)
		}
	}
	return out
}

// resetFork is the fork's half of Open and Close. Open calls it before
// it filters, so FilterText is set when the filter first reads it.
func (m *Model) resetFork() {
	m.multiSelect = false
	m.marked = nil
	m.top = 0
	m.rowWidth = 0
	for i, it := range m.items {
		m.rowWidth = max(m.rowWidth, lipgloss.Width(rowText(it))+2+lipgloss.Width(it.Detail))
		if it.FilterText == "" {
			m.items[i].FilterText = rowText(it)
		}
		if it.Side != "" {
			m.rowWidth = maxBoxWidth // a preview of unknown length will land here
		}
	}
}

// SetTermHeight tells the picker how tall the terminal is before its
// first draw, so ItemsInView is right as soon as Open returns. Every
// draw sets it again.
func (m *Model) SetTermHeight(h int) { m.termHeight = h }

// ItemsInView returns the rows the scroll window shows.
func (m *Model) ItemsInView() []Item {
	var out []Item
	for _, i := range m.window() {
		out = append(out, m.items[i])
	}
	return out
}

// rowText is the row's main text.
func rowText(it Item) string {
	var parts []string
	if it.Label != "" {
		parts = append(parts, it.Label)
	}
	switch {
	case it.Display != "":
		parts = append(parts, it.Display)
	case it.URL != "" && it.URL != it.Label:
		parts = append(parts, it.URL)
	}
	return strings.Join(parts, "  ")
}

// window returns the indexes of the rows to draw: as many of the rows
// the filter shows as the terminal has room for, scrolled just far
// enough to hold the highlighted row.
func (m *Model) window() []int {
	shown := m.filtered
	if len(shown) == 0 {
		return nil
	}
	rows := min(len(shown), maxWindowRows)
	if m.termHeight > 0 {
		rows = min(rows, max(m.termHeight-boxChromeRows, 1))
	}
	m.top = max(min(m.top, m.selected, len(shown)-rows), m.selected-rows+1, 0)
	return shown[m.top : m.top+rows]
}

// setFilter replaces the filter text and keeps the highlight on its row
// while the filter still shows it, else on the first row it shows,
// where upstream's setQuery always goes to the first.
func (m *Model) setFilter(query string) {
	keep := -1
	if m.selected < len(m.filtered) {
		keep = m.filtered[m.selected]
	}
	m.query = query
	m.filter()
	m.selected = max(slices.Index(m.filtered, keep), 0)
}

// handleForkKey takes the fork's keys of the filter. While it is being
// typed every key but enter and the arrows belongs to it: ctrl+n and
// ctrl+p move too, tab hands the keys back to the list with the filter
// kept, so a and space can mark what it shows, and esc drops the filter
// keeping the highlight on its row. Back in the list, esc drops a kept
// filter before a second esc closes the picker.
func (m *Model) handleForkKey(key string) bool {
	if m.filtering {
		switch key {
		case "enter", "down", "up":
			return false
		case "esc":
			m.filtering = false
			m.setFilter("")
		case "tab":
			m.filtering = false
		case "ctrl+n":
			m.move(1)
		case "ctrl+p":
			m.move(-1)
		default:
			if query, ok := chrome.EditFilter(m.query, key); ok {
				m.setFilter(query)
			}
		}
		return true
	}
	if key == "esc" && m.query != "" {
		m.setFilter("")
		return true
	}
	return false
}
