package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Bypass permissions is chosen for one session (docs/fork.md, "Bypass
// permissions is chosen for one session"). In it Claude Code asks for
// nothing, and the session reads a Slack thread other people wrote, so
// it runs only when the reader chose it for that session, in the panel:
//
//   - The choice is held here, in this slk, until the start or the
//     continue it was made for: one for the thread's next new session
//     (follows.bypassNext), one for the continue of the session whose
//     own row he chose it on (follows.bypassContinue). Chosen for one,
//     it does not arm the other. It is never written
//     to the thread's kept options nor to a stopped session's record, so
//     no later session, no other slk and no restart runs with it.
//   - It is withdrawn when the reader chooses another mode, when a
//     session this slk did not start comes to the thread, and when slk
//     continues the thread's lost turn by itself: that continue runs with
//     the record's options, never with the choice (resumeSession).
//   - [claude_code] cannot make it a default and a kept row cannot hold
//     it: a row that shows it from either refuses the start
//     (bypassRefusal).
//   - It goes to the host only in a start or a continue the reader
//     pressed, with the row still showing it as the request goes out, or
//     in the resume of a session that already ran in it and comes back
//     (threadpage_sessionlost_fork.go): at his message, or in slk's own
//     continue of a lost turn. A running session is never changed to it.
//   - A session's record holds it only once the session started in it:
//     Continue resumes that session as it ran, and its card says so
//     above the buttons. A new session started beside a stopped one does
//     not take it from the record: the row shows the thread's own mode,
//     and the new session starts in that (shownChoice).

// withoutBypass is o as a thread's kept options hold it: Bypass
// permissions gives way to to's mode.
func withoutBypass(o, to claudesession.Options) claudesession.Options {
	if o.Mode == claudesession.ModeBypass {
		o.Mode = to.Mode
	}
	return o
}

// bypassChosen says the reader chose Bypass permissions for k's next
// start or continue, here, since its last one.
func (f *follows) bypassChosen(k pinned.Key) bool { return f.bypassNext[k] }

// bypassForContinue says the reader chose Bypass permissions on the own
// row of k's session, for its continue, here, since it last ran.
func (f *follows) bypassForContinue(k pinned.Key) bool { return f.bypassContinue[k] }

// bypassSpent ends the reader's choice of Bypass permissions for k: the
// session it was made for started, another did, or the reader chose
// another mode.
func (f *follows) bypassSpent(k pinned.Key) {
	delete(f.bypassNext, k)
	delete(f.bypassContinue, k)
}

// bypassUnchosen withdraws the one choice the reader replaced with
// another mode: the session's own row's (own), or the new session's.
func (f *follows) bypassUnchosen(k pinned.Key, own bool) {
	if own {
		delete(f.bypassContinue, k)
	} else {
		delete(f.bypassNext, k)
	}
}

// chooseBypass is the reader's choice of Bypass permissions in the row of
// thread k, with no session running: held for k's next start, or for the
// Continue of its stopped session. Nothing is written: the thread's kept
// options and the session's record stay as they are.
func (a *App) chooseBypass(k pinned.Key, own bool) (tea.Cmd, pageOutcome) {
	f := &a.follows
	held := &f.bypassNext
	if own {
		held = &f.bypassContinue
	}
	if *held == nil {
		*held = map[pinned.Key]bool{}
	}
	(*held)[k] = true
	a.followChanged()
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// bypassRefusal is why a start of k is refused when its row shows Bypass
// permissions and the reader did not choose it for this session: the row
// shows it from [claude_code] or from the thread's kept options. "" when
// the start may go.
func (f *follows) bypassRefusal(k pinned.Key) string {
	switch {
	case f.shownChoice(k).Mode != claudesession.ModeBypass || f.bypassChosen(k):
		return ""
	case f.cfg.Defaults.Mode == claudesession.ModeBypass:
		return bypassNotDefault
	}
	return bypassNotKept
}

// bypassToChoose is the panel v of thread k with Bypass permissions not
// marked as the chosen mode when the row shows it and the reader did not
// choose it for the session ([claude_code] or a kept row names it). The
// start is refused then until the reader chooses a mode, and the page
// sends no choice of an item marked chosen: so the one the refusal asks
// for stays one a press can choose. A session that comes back, one slk
// has not heard about from the claude host yet, or a stopped one slk can
// continue, is as one that runs: its row is its own, and Bypass
// permissions there is the mode it started in, which the reader chose
// for it.
func (f *follows) bypassToChoose(k pinned.Key, v gui.SessionPanel) gui.SessionPanel {
	if v.Running || v.ComesBack || v.Connecting || f.bypassChosen(k) || (v.Stopped != nil && v.Message == gui.SessionMessageResumes) {
		return v
	}
	for i, r := range v.Options {
		if r.Option != string(claudesession.OptionMode) {
			continue
		}
		for j, c := range r.Choices {
			if c.Name == claudesession.ModeBypass {
				v.Options[i].Choices[j].Chosen = false
			}
		}
	}
	return v
}

// bypassWhileRunning refuses a change to Bypass permissions of a session
// that runs.
const bypassWhileRunning = "Bypass permissions is set when a session starts: stop this one, choose it, then start a new one."

// bypassNotDefault refuses a start whose row shows Bypass permissions
// because [claude_code]'s permission_mode names it.
const bypassNotDefault = "permission_mode in config.toml is bypassPermissions, which cannot be a default, so nothing was started. Choose a mode for this session in the mode's list (p), or set another default."

// bypassNotKept refuses a start whose row shows Bypass permissions
// because the thread's kept options name it (slk writes none).
const bypassNotKept = "This thread's kept options name Bypass permissions, which is never kept, so nothing was started. Choose a mode for this session in the mode's list (p)."
