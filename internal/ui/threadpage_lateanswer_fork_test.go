package ui

import (
	"fmt"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// An answer that comes later than pageCauseLasts is no one's, though slk
// handed its command on in time: the chain's time is asked when the
// answer comes, not only when its command is handed on. So the commit a
// late answer makes names no one, where one in time names the page's
// request or the terminal.
func TestALateAnswerIsNoOnes(t *testing.T) {
	noToastTimers(t)
	w := parityApp(t, &parityOutside{})
	store := w.app.threadPage.store
	n := 0
	fromSlack := func() tea.Msg {
		n++
		return NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: fmt.Sprintf("9%d.0", n), UserID: "U9", UserName: "Nadia", Text: "anyone?"}}
	}
	commitOf := func(name string, msg tea.Msg) gui.Commit {
		t.Helper()
		v := store.Version()
		w.drain(w.update(msg))
		got := fetchCommits(t, w.url, v)
		if len(got.Commits) == 0 {
			t.Fatalf("%s: no commit", name)
		}
		return got.Commits[0]
	}

	// The page's chain reads the clock itself. Its command is handed on
	// with 300 ms of its time left, and answers at once or 400 ms later.
	const left = 300 * time.Millisecond
	nearItsEnd := func() pageCause { return pageCause{id: "p1", at: time.Now().Add(left - pageCauseLasts)} }
	if c := commitOf("the page's answer in time", causedBy(fromSlack, nearItsEnd())()); c.By != "p1" {
		t.Errorf("the page's answer in time: by %q, want p1", c.By)
	}
	slow := causedBy(func() tea.Msg { time.Sleep(left + 100*time.Millisecond); return fromSlack() }, nearItsEnd())
	if c := commitOf("the page's late answer", slow()); c.By != "" {
		t.Errorf("the page's late answer: by %q, want no one", c.By)
	}

	// The terminal's chain reads the clock it is given.
	t0 := time.Now()
	now := t0
	key := terminalCause{at: t0, now: func() time.Time { return now }}
	if c := commitOf("the terminal's answer in time", terminalCausedBy(fromSlack, key)()); c.By != gui.Terminal {
		t.Errorf("the terminal's answer in time: by %q, want %s", c.By, gui.Terminal)
	}
	slow = terminalCausedBy(func() tea.Msg { now = t0.Add(pageCauseLasts + time.Second); return fromSlack() }, key)
	if c := commitOf("the terminal's late answer", slow()); c.By != "" {
		t.Errorf("the terminal's late answer: by %q, want no one", c.By)
	}
}

// A toast slk says in the step of a late answer stays in the terminal;
// one in time is the page's.
func TestALateAnswersToastStaysInTheTerminal(t *testing.T) {
	keepToasts(t)
	app, _, pageURL := pageApp(t, nil)
	const left = 300 * time.Millisecond
	nearItsEnd := func() pageCause {
		return pageCause{id: "p1", kind: gui.ActionCommandLine, at: time.Now().Add(left - pageCauseLasts)}
	}
	app.Update(causedBy(func() tea.Msg { return ToastMsg{Text: "In time"} }, nearItsEnd())())
	app.Update(causedBy(func() tea.Msg { time.Sleep(left + 100*time.Millisecond); return ToastMsg{Text: "Late"} }, nearItsEnd())())
	if got := pageToastsOf(t, pageURL); len(got) != 1 || got[0] != "In time." {
		t.Errorf("the page's toasts %q, want only the one in time", got)
	}
	if toast := app.statusbar.Toast(); toast != "Late" {
		t.Errorf("the terminal's toast %q, want the late one", toast)
	}
}
