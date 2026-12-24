package ui

import (
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// sessionWorkOf fills v with what t runs in the background at now
// (docs/fork.md, "What the session runs in the background"): each task
// with its age in the foot's words, or that slk does not know. A stopped
// session runs nothing: a copy slk restored keeps the work it had, which
// shows again only if the host still runs the session.
func sessionWorkOf(v gui.SessionPanel, t *claudesession.Transcript, now time.Time) gui.SessionPanel {
	if t.State == pinned.StateStopped {
		return v
	}
	v.WorkUnknown = t.Work.Unknown
	for _, w := range t.Work.Running() {
		v.Work = append(v.Work, gui.SessionWork{ID: w.ID, Kind: string(w.Kind), What: w.What, Started: pinned.SessionStarted(pinned.Session{StartedAt: w.Since}, now)})
	}
	return v
}
