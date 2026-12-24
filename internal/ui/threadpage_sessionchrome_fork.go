package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Claude in Chrome for a thread's next session (docs/fork.md, "The same
// tools as a terminal"):
//
//   - A thread that had no session starts with the reader's kept choice,
//     else the default: on where the claude host found Claude in Chrome,
//     unless [claude_code] says off (defaultChoice).
//   - A new session on a thread that had one starts with the default,
//     whatever that session ran with and whatever the thread's kept row
//     says: the owner asked for every new session to start with Chrome,
//     and neither says whether its "off" was his choice (a session that
//     started before slk knew the Mac has Chrome ran without it, and the
//     first choice of any option keeps all of them). His choice in the
//     row is for that start alone: held here (follows.chromeNext) and
//     written nowhere (withoutNextChrome, keptChrome), until the host
//     took a start or a continue of the thread's, or another slk's
//     session took the thread (chromeSpent). A start or a continue the
//     host refused spends nothing.
//   - Continue resumes a session with the setting it ran with, and its
//     card says so while a new session would start otherwise
//     (chromeNote). The row of a session that comes back is that
//     session's own, as before.
//   - Until the host has answered about (follows.chromeKnown), nothing
//     says whether this Mac has it: the row says slk is checking, and a
//     start or a choice of it is refused and asks again (chromeAsked).

// nextChrome is the Chrome setting a new session of k starts with; o is
// the thread's kept choice.
func (f *follows) nextChrome(k pinned.Key, o claudesession.Options) string {
	if f.byKey[k] == nil {
		return o.Chrome
	}
	if c, ok := f.chromeNext[k]; ok {
		return c
	}
	return f.defaultChoice().Chrome
}

// chooseNextChrome is the reader's choice of Chrome in the row of thread
// k, which had a session and has none running: held for its next new
// session. Nothing is written.
func (a *App) chooseNextChrome(k pinned.Key, name string) (tea.Cmd, pageOutcome) {
	f := &a.follows
	if f.chromeNext == nil {
		f.chromeNext = map[pinned.Key]string{}
	}
	f.chromeNext[k] = name
	a.followChanged()
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// chromeSpent forgets the reader's choice of Chrome for k's next new
// session: the host took the start it was for, or a continue, or a
// session slk did not hold took the thread.
func (a *App) chromeSpent(k pinned.Key) {
	if _, held := a.follows.chromeNext[k]; held {
		delete(a.follows.chromeNext, k)
		a.followChanged()
	}
}

// withoutNextChrome is the options o a start runs with as the thread's
// choice takes them: with the Chrome setting the choice had (was), not
// the start's.
func withoutNextChrome(o, was claudesession.Options) claudesession.Options {
	o.Chrome = was.Chrome
	return o
}

// keptChrome is the Chrome setting written with k's choice o as opt is
// kept: on a thread that had a session, none ("", the default) unless
// Chrome is the option chosen, since o's is then not a choice of his. A
// thread with a kept row gets opt's column alone either way
// (SaveSessionOption).
func (f *follows) keptChrome(k pinned.Key, opt claudesession.Option, o claudesession.Options) string {
	if opt != claudesession.OptionChrome && f.byKey[k] != nil {
		return ""
	}
	return o.Chrome
}

// askAboutAgain asks the host again whether this Mac has Claude in
// Chrome when it has not said: the ask as slk connected failed.
func (a *App) askAboutAgain() tea.Cmd {
	if a.follows.chromeKnown {
		return nil
	}
	return a.askAbout() // threadpage_sessionoptions_fork.go
}

// chromeNote is the stopped card's line when Continue resumes k's session
// with another Chrome setting (with's, as it ran) than a new session
// starts with; none where the row does not say On or Off.
func (f *follows) chromeNote(k pinned.Key, with claudesession.Options) []string {
	if !f.chromeKnown || !f.chrome || f.comesBack(k) || f.shownChoice(k).Chrome == with.Chrome {
		return nil
	}
	if with.Chrome == "on" {
		return []string{"Continue resumes it with Chrome, as it ran."}
	}
	return []string{"Continue resumes it without Chrome, as it ran."}
}

// chromeAsked refuses an act that needs to know whether this Mac has
// Claude in Chrome while the host has not said, and asks it again: what
// was not done, as the sentence's end ("nothing changed.").
func (a *App) chromeAsked(nothing string) (tea.Cmd, pageOutcome) {
	return a.askAbout(), refused("slk is still asking the claude host whether this Mac has Claude in Chrome, so " + nothing) // threadpage_sessionoptions_fork.go
}
