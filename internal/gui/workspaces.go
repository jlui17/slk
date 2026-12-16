package gui

import (
	"fmt"
	"strings"
)

// ActionSwitchWorkspace switches slk to the workspace To, as its number
// key or a click on its rail does in slk. The target names the
// workspace the page shows.
const ActionSwitchWorkspace = "switch-workspace"

// SwitchWorkspace is the workspace to switch to, by its team id.
type SwitchWorkspace struct {
	To string `json:"to"`
}

// Workspace is one workspace slk is signed in to, as slk's rail shows it.
type Workspace struct {
	ID, Name, Initials string
	// Unread says another workspace has unread messages; the rail never
	// marks the active one, whose unread show in the list.
	Unread bool
	// Active is the workspace slk shows.
	Active bool
}

const partWorkspaces = "workspaces"

// SetWorkspaces renders ws, in the rail's order, into the workspaces
// part and keeps it when it differs from the one held. With one
// workspace or none the part is empty: there is nothing to switch to.
func (s *Store) SetWorkspaces(ws []Workspace) {
	emptied := s.since()
	s.keep(emptied, s.render(partWorkspaces, "the workspaces", func() (string, map[string]imageRef) { return renderWorkspaces(ws), nil }))
}

// renderWorkspaces is the workspaces part: one row per workspace, which
// the page's switcher (workspaces.js) draws at the top of the list. The
// key of the first nine is its place, as slk's number keys count.
func renderWorkspaces(ws []Workspace) string {
	if len(ws) < 2 {
		return ""
	}
	var b strings.Builder
	b.WriteString(`<div class="wss">`)
	for i, w := range ws {
		class := "wsrow"
		if w.Unread && !w.Active {
			class += " unread"
		}
		attrs := ""
		if w.Active {
			attrs = ` aria-current="true"`
		}
		key := ""
		if i < 9 {
			key = fmt.Sprint(i + 1)
		}
		name := w.Name
		if name == "" {
			name = w.ID
		}
		fmt.Fprintf(&b, `<button type="button" class="%s" tabindex="-1" data-team="%s" data-key="%s"%s><span class="ini" aria-hidden="true">%s</span><span class="nm">%s</span>`,
			class, esc(w.ID), key, attrs, esc(w.Initials), esc(name))
		if w.Unread && !w.Active {
			b.WriteString(`<span class="dot" role="img" aria-label="unread"></span>`)
		}
		if w.Active {
			b.WriteString(`<span class="cur" role="img" aria-label="current"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg></span>`)
		}
		if key != "" {
			fmt.Fprintf(&b, `<kbd>%s</kbd>`, key)
		}
		b.WriteString(`</button>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}
