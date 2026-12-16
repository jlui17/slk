package pinned

import (
	"fmt"
	"time"
)

// The sessions line at the sidebar's foot and the list it opens (spec
// 7.5): how many Claude Code sessions follow pinned threads, and how
// much the one that needs him most needs him.

// sessionRank orders sessions by how much they need him, as the
// sessions list does: halted, asks, working, catching up, reading,
// following, stopped.
var sessionRank = map[SessionState]int{
	StateHalted: 0, StateAsks: 1, StateWorking: 2, StateCatchingUp: 3,
	StateReading: 4, StateFollowing: 5, StateStopped: 6,
}

// SessionsLine is the sessions line for the sessions ss: how many run
// ("1 session", "3 sessions") and the word of the one that needs him
// most, or, with none running, how many stopped ("1 stopped session"),
// which says their word already, so top is zero. Both are zero with no
// session, and the line is not drawn.
func SessionsLine(ss []Session, now time.Time) (text string, top Word) {
	live, stopped, most := 0, 0, -1
	for i, s := range ss {
		if s.State == NoSession {
			continue
		}
		if s.State == StateStopped {
			stopped++
		} else {
			live++
		}
		if most < 0 || sessionRank[s.State] < sessionRank[ss[most].State] {
			most = i
		}
	}
	switch {
	case live == 1:
		text = "1 session"
	case live > 1:
		text = fmt.Sprintf("%d sessions", live)
	case stopped == 1:
		return "1 stopped session", Word{}
	case stopped > 1:
		return fmt.Sprintf("%d stopped sessions", stopped), Word{}
	default:
		return "", Word{}
	}
	return text, SessionWord(ss[most], now)
}

// SessionStarted is a session's age in the sessions list, "started 3 h
// ago"; "" when slk does not know when it started (a pane found again
// after slk restarted has no start time).
func SessionStarted(s Session, now time.Time) string {
	if s.StartedAt.IsZero() {
		return ""
	}
	return "started " + ageWords(s.StartedAt, now) + " ago"
}
