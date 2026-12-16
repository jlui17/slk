package ui

import (
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/peerstatus"
)

// pageStatuses is what slk draws after the name of each author among
// parent and msgs (messages.AuthorStatusSuffix: the huddle's headphones
// or the status emoji), with its words, for the page's thread or
// conversation; nil when none has one. It reads the statuses the panes
// draw from (presenceController.peers), whose every change invalidates
// the authors' messages in those panes, so the parts that call it
// render again when a mark changes.
func (a *App) pageStatuses(parent core.MessageItem, msgs []core.MessageItem) map[string]gui.PersonStatus {
	peers := a.presence.peers
	if len(peers) == 0 {
		return nil
	}
	now := time.Now()
	var out map[string]gui.PersonStatus
	add := func(m core.MessageItem) {
		st, ok := peers[m.UserID]
		if !ok {
			return
		}
		if g := st.Glyph(now); g != "" {
			if out == nil {
				out = map[string]gui.PersonStatus{}
			}
			out[m.UserID] = gui.PersonStatus{Glyph: g, Words: peerstatus.PageWords(st, now)}
		}
	}
	if parent.UserID != "" {
		add(parent)
	}
	for _, m := range msgs {
		add(m)
	}
	return out
}
