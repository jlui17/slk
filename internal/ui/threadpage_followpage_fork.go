package ui

import (
	"time"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Following with Claude Code on the page (docs/fork.md, "Follow with
// Claude Code, the page"): the open thread's header control and the line
// above its box, and the sessions line at the sidebar's foot, from the
// sessions threadpage_session_fork.go keeps. slk words it all; the
// page draws it and sends start-session.

// followControl is the Claude Code control in the header of a pinned
// open thread whose session is s (followControlOf).
func (a *App) followControl(s pinned.Session, now time.Time) (gui.Follow, pinned.Word) {
	return followControlOf(a.followHost(), a.sessionConfigured(), s, now)
}

// followControlOf is the control: none with no claude host, where slk
// can start no session; the session's chip with its word once slk
// started one for the thread; else the button that opens the panel, or,
// where slk cannot run a session ([claude_code] has no command or no
// folder: sessionConfigured), the button that says so. A first_message
// is not asked for: his own first message needs none.
func followControlOf(hasHost, configured bool, s pinned.Session, now time.Time) (gui.Follow, pinned.Word) {
	switch {
	case !hasHost:
		return gui.FollowNone, pinned.Word{}
	case s.State != pinned.NoSession:
		return gui.FollowChip, pinned.SessionWord(s, now)
	case !configured:
		return gui.FollowUnset, pinned.Word{}
	}
	return gui.FollowStart, pinned.Word{}
}

// pinnedSessionsOf is the sessions line and its list for the pinned
// threads threads (pinnedSessionsFrom).
func (a *App) pinnedSessionsOf(threads map[pinned.Key]pinned.Thread, now time.Time) gui.PinnedSessions {
	return pinnedSessionsFrom(a.followSessions(), threads, now)
}

// pinnedSessionsFrom is the sessions line and its list: the follows
// rows, in their order (followSessions: the one that needs him most
// first), each with its pinned thread's title. A follow whose thread was
// unpinned since is left out: unpinning stopped it.
func pinnedSessionsFrom(rows []followRow, threads map[pinned.Key]pinned.Thread, now time.Time) gui.PinnedSessions {
	var v gui.PinnedSessions
	var ss []pinned.Session
	for _, r := range rows {
		t, ok := threads[r.Key]
		if !ok {
			continue
		}
		ss = append(ss, r.Session)
		v.Rows = append(v.Rows, gui.PinnedSessionRow{
			Key: r.Key, Title: t.Facts.Title, Folder: r.Session.Folder,
			Started: pinned.SessionStarted(r.Session, now), Word: pinned.SessionWord(r.Session, now),
		})
	}
	v.Line, v.Word = pinned.SessionsLine(ss, now)
	return v
}
