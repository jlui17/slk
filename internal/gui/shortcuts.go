package gui

import (
	"strconv"
	"strings"
)

// ActionShortcutList asks slk for the workspace's message shortcuts, as
// the terminal's `.` does: slk loads them once per workspace and shows
// them in the shortcuts part. Its target names the message the page's
// picker opened on.
const ActionShortcutList = "shortcut-list"

// ActionShortcutRun runs one of those shortcuts on the message its
// target names. The app's form, if it opens one, opens on the page.
const ActionShortcutRun = "shortcut-run"

// ShortcutRun is a run's own fields: the shortcut, by its app and its
// action, as the shortcuts part lists it.
type ShortcutRun struct {
	App    string `json:"app"`
	Action string `json:"action"`
}

// Shortcuts is the workspace's message shortcuts as slk holds them.
type Shortcuts struct {
	TeamID string
	// State is "" (the page has not asked), "loading", "failed" or
	// "ready".
	State string
	// Gen moves with every change, so the page knows the list it shows
	// is the latest.
	Gen  uint64
	Rows []Shortcut
}

// Shortcut is one message shortcut of an app.
type Shortcut struct {
	AppID, AppName, ActionID, Name string
}

const partShortcuts = "shortcuts"

// SetShortcuts renders sh into the shortcuts part and keeps it when it
// differs from the one held.
func (s *Store) SetShortcuts(sh Shortcuts) {
	emptied := s.since()
	s.keep(emptied, s.render(partShortcuts, "the message shortcuts", func() (string, map[string]imageRef) { return renderShortcuts(sh), nil }))
}

// renderShortcuts is the shortcuts part: one row for each shortcut, its
// name and its app's, or what the terminal's menu says in their place.
// Every name came from Slack and is escaped.
func renderShortcuts(sh Shortcuts) string {
	if sh.State == "" {
		return ""
	}
	var b strings.Builder
	b.WriteString(`<div class="shortcuts" data-team="` + esc(sh.TeamID) + `" data-state="` + esc(sh.State) + `" data-gen="` + strconv.FormatUint(sh.Gen, 10) + `">`)
	switch {
	case sh.State == "loading":
		b.WriteString(`<p class="sc-none">Loading shortcuts…</p>`)
	case sh.State == "failed":
		b.WriteString(`<p class="sc-none">Could not load shortcuts</p>`)
	case len(sh.Rows) == 0:
		b.WriteString(`<p class="sc-none">No app shortcuts in this workspace</p>`)
	}
	for _, r := range sh.Rows {
		b.WriteString(`<button type="button" class="sc-row" role="menuitem" tabindex="-1" data-app="` + esc(r.AppID) + `" data-action="` + esc(r.ActionID) + `" data-app-name="` + esc(r.AppName) + `">`)
		b.WriteString(`<span class="sc-name">` + esc(r.Name) + `</span><span class="sc-app">` + esc(r.AppName) + `</span></button>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}
