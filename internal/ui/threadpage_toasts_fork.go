package ui

import (
	"reflect"
	"slices"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// What slk says in its status bar because of an action the page sent
// reaches the page (toasts.js), unless the page says it already. A toast
// is the page's when slk set it in a step the action caused: the
// action's own step, or one whose message the action's commands answered
// with, down the chain of answers (pageCausedMsg), for pageCauseLasts
// and up to a timer. A
// toast set in any other step (a key in the terminal, a message from
// Slack) is the terminal's own and stays there. The page says it already
// when the action was refused or failed (the outcome's reason says why,
// where the user acted), when its outcome's reason is slk's toast (the
// commands' toastOf), and for the actions whose script shows what they
// did (pageSaysDone).

// pageSaysDone is the actions whose script shows what they did where the
// user acted ("Copied the text", the reply in the thread, the card's
// "Copied the email", the search bar's "Search wrapped"), so slk's toast
// for them would say it twice. A command is named "command <name>".
var pageSaysDone = map[string]bool{
	gui.ActionReply:                           true,
	gui.ActionSend:                            true,
	gui.ActionCopy:                            true,
	gui.ActionOpenLinkIn:                      true,
	gui.ActionForward:                         true,
	gui.ActionRemovePreview:                   true,
	gui.ActionCopyProfile:                     true,
	gui.ActionSearchStep:                      true,
	gui.ActionCommand + " " + gui.CommandSave: true,
}

// pageCauseLasts is how long the answers to a page's action count as
// its own: long enough for Slack to answer it, short enough that a loop
// it started (reload's connections) stops counting.
const pageCauseLasts = 10 * time.Second

// pageToastsKept is how many toasts slk keeps for the page.
const pageToastsKept = 4

// pageCause is the page's action a step answers: its outcome id, its
// kind (its type, and a command's name), when slk took it, and whether
// it was sent as one that may move slk's place (pageActionMoves).
type pageCause struct {
	id, kind string
	own      bool // the action's own step
	moves    bool
	at       time.Time
}

func causeOf(act gui.Action) pageCause {
	kind := act.Type
	if c, ok := act.Args.(*gui.Command); ok {
		kind += " " + c.Name
	}
	return pageCause{id: act.ID, kind: kind, own: true, moves: pageActionMoves(act), at: time.Now()}
}

// pageCausedMsg is a message a command of the page's action answered
// with, held for reducePageCaused.
type pageCausedMsg struct {
	msg   tea.Msg
	cause pageCause
}

// teaPkg is bubbletea's package: its own messages (a sequence, quit,
// exec) go to it as they are, and end the chain.
var teaPkg = reflect.TypeFor[tea.BatchMsg]().PkgPath()

// causedBy is cmd with its message held as the cause's answer, every
// command of a batch too, until pageCauseLasts has passed. A timer
// (isTimer) ends the chain, as it ends the terminal's: what it leads to
// comes later than any answer, and is no one's. The time is asked when
// cmd is handed on and again when it answers: an answer Slack kept back
// past pageCauseLasts is no one's either, though its command went out
// in time.
func causedBy(cmd tea.Cmd, c pageCause) tea.Cmd {
	if cmd == nil || time.Since(c.at) > pageCauseLasts || isTimer(cmd) {
		return cmd
	}
	c.own = false
	return func() tea.Msg {
		msg := cmd()
		if time.Since(c.at) > pageCauseLasts {
			return msg
		}
		if b, ok := msg.(tea.BatchMsg); ok {
			out := make(tea.BatchMsg, len(b))
			for i, each := range b {
				out[i] = causedBy(each, c)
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
		return pageCausedMsg{msg: msg, cause: c}
	}
}

// reducePageCaused takes the message m holds as slk takes any message,
// and holds what it answers with as the same action's.
func (a *App) reducePageCaused(m pageCausedMsg) tea.Cmd {
	a.threadPage.toasts.cause = &m.cause
	return causedBy(takeMsg(a, m.msg), m.cause)
}

// takeMsg is App.update, set in init: reduceThreadPage, which update
// runs, takes the held message to it.
var takeMsg func(a *App, msg tea.Msg) tea.Cmd

func init() {
	takeMsg = func(a *App, msg tea.Msg) tea.Cmd {
		_, cmd := a.update(msg)
		return cmd
	}
}

// pageCausedInner is the message msg holds for the page's action, or msg.
func pageCausedInner(msg tea.Msg) tea.Msg {
	if m, ok := msg.(pageCausedMsg); ok {
		return m.msg
	}
	return msg
}

// pageToasts is the toasts slk keeps for the page, the status bar's
// toast as the last step left it, and the cause of this step.
type pageToasts struct {
	cause   *pageCause
	seq     uint64
	kept    []gui.Toast
	next    uint64
	keptGen uint64 // moves with every toast kept
}

// notePageToast runs after every step while the page's server runs. It
// returns at once unless the status bar's toast moved.
func (a *App) notePageToast() {
	t := &a.threadPage.toasts
	cause := t.cause
	t.cause = nil
	seq := a.statusbar.ToastSeq()
	if seq == t.seq {
		return
	}
	t.seq = seq
	said := sentence(a.statusbar.Toast())
	if cause == nil || said == "" || pageSaysDone[cause.kind] {
		return
	}
	outs := a.threadPage.outcomes
	if i := slices.IndexFunc(outs, func(o pageOutcome) bool { return o.ID == cause.id }); i >= 0 {
		o := outs[i]
		if o.State == gui.Refused || o.State == gui.Failed || o.Reason == said || (cause.own && o.Reason != "") {
			return
		}
	}
	t.say(said)
}

// say keeps said as a toast for the page.
func (t *pageToasts) say(said string) {
	t.next++
	t.kept = append(t.kept, gui.Toast{ID: t.next, Text: pageSafeText(said)})
	if len(t.kept) > pageToastsKept {
		t.kept = slices.Delete(t.kept, 0, 1)
	}
	t.keptGen++
}

// toastsPart feeds the toasts kept for the page.
type toastsPart struct{ fed uint64 } // the keptGen it last fed, plus one; 0: none

func (t *toastsPart) forget() { t.fed = 0 }

func (t *toastsPart) feed(a *App) {
	k := &a.threadPage.toasts
	if t.fed == k.keptGen+1 {
		return
	}
	t.fed = k.keptGen + 1
	a.threadPage.store.SetToasts(k.kept)
}

// pageCaused marks this step as act's own and holds what cmd answers
// with as act's.
func (a *App) pageCaused(cmd tea.Cmd, act gui.Action) tea.Cmd {
	c := causeOf(act)
	a.threadPage.toasts.cause = &c
	return causedBy(cmd, c)
}
