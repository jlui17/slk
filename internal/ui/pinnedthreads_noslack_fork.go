package ui

import (
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A thread with no Slack thread (docs/fork.md, "A thread with no Slack
// thread"): a pinned thread whose key has no channel (pinned.Key.HasSlack).
// slk keeps it, orders it and words it as it does a pinned Slack thread,
// and takes no Slack step for it. Its reads (the load's cached thread,
// a round's, a new pin's, another slk's pin) ask HasSlack where they
// start, one line each in the pinned threads' files, and the actions
// that read Slack by the thread's key refuse it (pinnedSlackTargets).
// No message of it ever arrives, so it has no track; judgePinned asks
// no verdict for one whatever its track holds. The model's title is
// asked only for a thread whose root slk has read, which it never has.

// noSlackThreadOf is e, a thread with no Slack thread, as internal/pinned
// reads it: its pin, its session, and no fact from Slack. It is never
// "Checking": there is nothing to read again. Its title falls back to
// his first prompt where a Slack thread's falls back to its root.
func (a *App) noSlackThreadOf(e *pinnedEntry) pinned.Thread {
	root := e.pin.FirstPrompt
	return pinned.Thread{
		Pin:     a.pinnedKnownGroup(e.pin),
		Facts:   pinned.Facts{Checked: true, Title: pinned.TitleOf(e.pin, root), Root: root},
		Session: a.followSession(e.pin.Key), // threadpage_session_fork.go
	}
}

// refusePinnedSlackTarget says why slk will not act on t as a pinned
// Slack thread, or "": an action that reads Slack by the thread's key
// (opening it in the thread panel, its permalink for a session's start,
// its text for Auto rename) has nothing to read for a thread with none.
func (a *App) refusePinnedSlackTarget(t gui.Target) string {
	if why := a.refusePinnedTarget(t); why != "" {
		return why
	}
	if !pinnedKeyOf(t).HasSlack() {
		return "That thread has no Slack thread, so nothing was done."
	}
	return ""
}
