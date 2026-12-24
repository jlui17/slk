package ui

import (
	"reflect"
	"time"

	tea "charm.land/bubbletea/v2"
)

// A change slk makes because of a key or a click in its terminal is the
// terminal's even when it lands in a later update: an answer of the
// key's commands (a conversation switch, a view opening, a workspace
// switch) comes back as terminalCausedMsg, down the chain of answers, for
// pageCauseLasts, and the commit it makes names gui.Terminal as its
// author, with how long after the key slk made it (pageAuthor). Only an
// update that handles the terminal's own key or mouse message starts a
// chain: a timer, Slack's socket and the page's requests never do. It
// runs only while a page reads, as the page's own chain does
// (pageCausedMsg), and ends where that one ends, at bubbletea's own
// messages (a tea.Sequence among them), and at a timer (isTimer): a
// text cursor's blink would otherwise carry the key along for as long as
// the chain lasts.

// terminalCause is the key or click a chain of answers started from: when
// App.Update took it, before any reducer ran, on slk's own clock.
type terminalCause struct {
	at  time.Time
	now func() time.Time
}

func (c terminalCause) age() time.Duration { return c.now().Sub(c.at) }

// terminalCausedMsg is a message a command of the terminal's key or
// click answered with, held for reduceTerminalCaused.
type terminalCausedMsg struct {
	msg   tea.Msg
	cause terminalCause
}

// terminalCaused is cmd, the commands of the update that handled msg,
// with its answers held as the terminal's when msg is the terminal's own
// key or click and a page reads. App.Update calls it (pageAnswers).
func (a *App) terminalCaused(msg tea.Msg, cmd tea.Cmd) tea.Cmd {
	if p := &a.threadPage; p.server == nil || !p.store.Reading() {
		return cmd
	}
	switch msg.(type) {
	case tea.KeyMsg, tea.MouseMsg:
		return terminalCausedBy(cmd, terminalCause{at: a.threadPage.updateAt, now: a.now})
	}
	return cmd
}

// reduceTerminalCaused takes the message m holds as slk takes any
// message, and holds what it answers with as the same key's.
func (a *App) reduceTerminalCaused(m terminalCausedMsg) tea.Cmd {
	return terminalCausedBy(takeMsg(a, m.msg), m.cause)
}

// terminalCausedBy is cmd with its message held as the cause's answer,
// every command of a batch too, until pageCauseLasts has passed, asked
// when cmd is handed on and again when it answers, as causedBy asks.
func terminalCausedBy(cmd tea.Cmd, c terminalCause) tea.Cmd {
	if cmd == nil || c.age() > pageCauseLasts || isTimer(cmd) {
		return cmd
	}
	return func() tea.Msg {
		msg := cmd()
		if c.age() > pageCauseLasts {
			return msg
		}
		if b, ok := msg.(tea.BatchMsg); ok {
			out := make(tea.BatchMsg, len(b))
			for i, each := range b {
				out[i] = terminalCausedBy(each, c)
			}
			return out
		}
		if msg == nil {
			return nil
		}
		t := reflect.TypeOf(msg)
		for t.Kind() == reflect.Pointer {
			t = t.Elem()
		}
		if t.PkgPath() == teaPkg {
			return msg
		}
		return terminalCausedMsg{msg: msg, cause: c}
	}
}

// terminalCausedInner is the message msg holds for the terminal's key,
// or msg.
func terminalCausedInner(msg tea.Msg) tea.Msg {
	if m, ok := msg.(terminalCausedMsg); ok {
		return m.msg
	}
	return msg
}
