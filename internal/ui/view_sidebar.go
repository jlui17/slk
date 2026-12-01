// internal/ui/view_sidebar.go
//
// Sidebar renderer for App.View (Phase 6f).
//
// Renders the channel-list sidebar with its rounded border and
// SidebarBackground panel color. Background matters: themes with
// a distinct dark sidebar (e.g. Slack Default) need both the
// rounded border's own background AND the right-padding fill to
// match the sidebar's panel color rather than the message pane's
// -- otherwise the seam between sidebar and message pane shows a
// jarring color band.
//
// SetFocused MUST run BEFORE the panel-cache hit-check: it bumps
// the sidebar's Version on a focus flip, and the cache key
// includes Version. Without this ordering, a focus change would
// be silently dropped by a stale cache hit.
//
// Layout key mixes themeVer << 4 with the border width (0 in compact,
// else 2) and the filter-mode and focused bits so a theme swap, a
// :compact toggle, a focus flip or opening the `/` filter invalidates
// the cached output; no other inputs affect the rendered string (the
// filter text itself bumps the sidebar's Version).
package ui

import (
	"charm.land/lipgloss/v2"

	bubblesansi "github.com/gammons/slk/internal/bubbles/ansi"
	"github.com/gammons/slk/internal/bubbles/chrome"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/styles"
)

// renderSidebar returns the composed sidebar panel string,
// reading-or-storing through the panel-render cache. Caller is
// responsible for gating on a.sidebarVisible before invoking;
// this helper does not check visibility.
//
// As a side effect, pushes the resolved sidebar height back into
// a.layout (used by panelAt for mouse hit-testing).
func (a *App) renderSidebar(sidebarWidth, sidebarBorder, contentHeight int, themeVer int64) string {
	sbFocused := a.focusedPanel == PanelSidebar && a.mode != ModeInsert
	// Push focus into the sidebar so the cursor "▌" glyph dims
	// when the panel is unfocused. MUST happen BEFORE the
	// panelCache hit-check below: SetFocused bumps Version on a
	// flip and the cache key includes that version.
	a.sidebar.SetFocused(sbFocused)
	filtering := a.mode == ModeSidebarFilter
	sbLayoutKey := themeVer<<4 | int64(sidebarBorder)<<2 | boolToInt(filtering)<<1 | boolToInt(sbFocused) // fork: border width, for the kept-border shortcut
	listHeight := contentHeight - 2
	if filtering {
		listHeight-- // the filter line under the list
	}
	a.layout.SetSidebarHeight(listHeight)

	c := &a.renderCache.sidebar
	if c.hit(a.sidebar.Version(), sidebarWidth, contentHeight, sbLayoutKey) {
		return c.output
	}
	sidebarView := a.sidebar.View(listHeight, sidebarWidth)
	if filtering {
		sidebarView += "\n" + sidebarFilterLine(a.sidebar.Filter(), sidebarWidth)
	}
	// A version bump that leaves every row as it was -- a message in
	// a channel the sidebar already shows as unread re-reads the read
	// state and invalidates it -- keeps the bordered output, skipping
	// the border render and exactSizeBg pass that re-measure every
	// cell of the panel.
	if c.hit(c.panelVersion, sidebarWidth, contentHeight, sbLayoutKey) && sidebarView == a.renderCache.sidebarView {
		c.store(c.output, a.sidebar.Version(), sidebarWidth, contentHeight, sbLayoutKey)
		return c.output
	}

	borderStyle := lipgloss.NewStyle().
		BorderStyle(lipgloss.RoundedBorder()).
		BorderForeground(styles.Border).
		BorderBackground(styles.SidebarBackground).
		Background(styles.SidebarBackground).
		Width(sidebarWidth)
	if sbFocused {
		borderStyle = styles.FocusedBorder. // fork: the focus_border role, as the other panes
							BorderBackground(styles.SidebarBackground).
							Background(styles.SidebarBackground).
							Width(sidebarWidth)
	}
	out := exactSizeBg(borderStyle.Render(sidebarView), sidebarWidth+sidebarBorder, contentHeight, styles.SidebarBackground)
	c.store(out, a.sidebar.Version(), sidebarWidth, contentHeight, sbLayoutKey)
	a.renderCache.sidebarView = sidebarView
	return out
}

// sidebarFilterLine is the `/` filter's input line, drawn under the
// channel list on the sidebar's background. A query wider than the
// line shows its end, where the user is typing.
func sidebarFilterLine(query string, width int) string {
	s := messages.ChromeStyles()
	s.Input = s.Input.Background(styles.SidebarBackground).BorderBackground(styles.SidebarBackground)
	s.Placeholder = s.Placeholder.Background(styles.SidebarBackground)
	// The ▌ border, its padding and the cursor take three columns.
	return chrome.FilterInput(s, bubblesansi.TruncateLeft(query, width-3), "Filter channels")
}
