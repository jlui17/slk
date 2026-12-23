package ui

import (
	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// A pinned thread and its Claude Code session show one status
// (pinned.UnitKind; docs/fork.md, "A thread and its session show one
// status"). The rule is internal/pinned's. Here is what slk keeps for it
// when a session's state moves: an ask brings a parked thread back, as
// the question of Slack's agent does; the end of a turn is the unit's
// newest activity (pinned.ActivityAt), and one that ends while the
// thread is not the open one reads "Done" until he opens it.

// sessionMoved takes thread k's session leaving the state prev by the
// event e (one line in claudeEvent). Only news moves anything: an event
// of the replay that follows the host's welcome is one the session made
// before, which he may have answered, or seen, in another slk.
func (a *App) sessionMoved(k pinned.Key, prev pinned.SessionState, e claudesession.Event) {
	pe, t := a.pinnedThreads.entries[k], a.follows.byKey[k]
	if pe == nil || t == nil || t.State == prev || a.follows.replayed(k, t.Run, e) {
		return
	}
	inTurn := prev == pinned.StateWorking || prev == pinned.StateAsks
	switch {
	case t.State == pinned.StateAsks:
		a.pinnedReturns(pe, pinned.SessionAsked, a.now())
	case t.State == pinned.StateFollowing && inTurn:
		pe.sessionTurnEndAt = a.now()
		if k != a.pinnedOpenKey() {
			pe.sessionDoneAt = pe.sessionTurnEndAt
		}
	}
}

// replayed says e is an event thread k's session, on its run, made
// before the host's last welcome: the welcome names how many it had.
func (f *follows) replayed(k pinned.Key, run string, e claudesession.Event) bool {
	for _, s := range f.welcomed {
		if s.Key == sessionKey(k) && s.Run == run {
			return e.N != 0 && e.N <= s.N
		}
	}
	return false
}

// unitSession is e's session as the rules read it with its thread: the
// session, when its newest turn ended, and that again while he has not
// opened the thread since.
func (a *App) unitSession(e *pinnedEntry) pinned.Session {
	s := a.followSession(e.pin.Key)
	s.TurnEndAt, s.DoneAt = e.sessionTurnEndAt, e.sessionDoneAt
	return s
}
