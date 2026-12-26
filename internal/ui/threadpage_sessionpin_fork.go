package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// A session needs a pin (docs/fork.md, "A session needs a pin"): every
// slk on the cache, an older one too, stops a session whose thread has
// no pin, at its pins' poll and at the claude host's welcome. So a
// thread the sidebar lists without a pin (unpinnedthreads_fork.go) has
// no session, and a start (the follow, or his first message) or a
// continue (Continue, or his message to the stopped session) on one pins
// it first, in the same act.

// sessionPinNotStored is why a start or a continue that pinned its
// thread first did nothing: the store did not take the pin.
const sessionPinNotStored = "slk could not save the thread's pin, and a session needs one, so nothing was started."

// pinForSession pins k for the start or the continue of its session
// that he pressed, when the sidebar lists it without a pin; a pinned
// thread needs nothing, and cmd and stored are nil. The pin is a pin: one
// slk refuses to f (refusePin: a conversation he has not joined) is
// refused here in the same words (why), and nothing is started. The
// notice says the thread was pinned for its session and offers Undo,
// which unpins it and stops the session (undoPinnedMove).
//
// stored waits for the store's answer to the pin's write and says the
// thread is pinned there (pinStored). The request goes to the host only
// after it: no slk on the cache, whenever it reads the pins, meets the
// session with its thread not pinned.
//
// The pin is for the session: when the session is then not started or
// not continued, unpinForSession takes it back. slk holds it as one to
// take back (pinnedFor) until the claude host took the request.
func (a *App) pinForSession(k pinned.Key) (cmd tea.Cmd, stored func() bool, why string) {
	if _, ok := a.pinnedThread(k); ok {
		return nil, nil, ""
	}
	if why := a.refusePin(k); why != "" { // threadpage_picker_fork.go
		return nil, nil, why
	}
	notice, cmd, err := a.pinnedMove(pinned.MovePin, k, "")
	if err != nil {
		return nil, nil, pinnedRefusal(err)
	}
	notice.What = pinned.PinnedForSession
	a.showPinnedNotice(notice)
	f := &a.follows
	if f.pinnedFor == nil {
		f.pinnedFor = map[pinned.Key]int{}
	}
	f.pinnedFor[k] = notice.ID
	return cmd, a.pinStored(k), ""
}

// unpinForSession takes back the pin pinForSession made for k's
// session, which was then not started or not continued (Slack gave no
// link, the options changed as he pressed, the host did not take it):
// the thread is as it was, listed without a pin, and the pin's notice
// goes, as its Undo leaves both. A pin that is no longer as the start made it (he undid
// it, or moved the thread since) is left as it is.
func (a *App) unpinForSession(k pinned.Key) tea.Cmd {
	id, ok := a.follows.pinnedFor[k]
	if !ok {
		return nil
	}
	delete(a.follows.pinnedFor, k)
	cmd, err := a.undoPinnedMove(id)
	if err != nil {
		return nil
	}
	a.dropPinnedNotice(id)
	return cmd
}

// pinStored answers a function that waits for the store's answers to
// the pins' writes queued so far, the one that pins k among them, and
// says k is pinned there. It waits behind them in the pins' writer,
// which runs one job at a time, and reads what the store holds. Every
// start or continue of a session whose pin was just written waits for
// it: his start, his Continue, and the Undo of an unpin.
func (a *App) pinStored(k pinned.Key) func() bool {
	svc := a.pinnedThreads.svc
	wait := a.pinnedThreads.writes().enqueue(func() tea.Msg {
		pins, err := svc.Pins(k.Team)
		return err == nil && slices.ContainsFunc(pins, func(p pinned.Pin) bool { return p.Key == k })
	})
	return func() bool { ok, _ := wait().(bool); return ok }
}

// continuesOncePinned notes that k's continue waits for the store's
// answer to the pin it made first (follows.continuing), until
// continuePinned takes that answer.
func (f *follows) continuesOncePinned(k pinned.Key) {
	if f.continuing == nil {
		f.continuing = map[pinned.Key]bool{}
	}
	f.continuing[k] = true
}

// sessionPinStoredMsg is the store's answer to the pin a Continue made
// first, or his message to a stopped session (pageWakeSession): stored
// says the thread is pinned there. shown is the options the session's
// panel showed as he pressed, and text his message, nil for a Continue.
type sessionPinStoredMsg struct {
	id     string // the action's
	key    pinned.Key
	stored bool
	shown  string
	text   *string
}

// continuePinned continues the session whose thread a Continue, or his
// message to it, pinned first, now that the store answered the pin's
// write: only when it took the pin, the thread is still pinned (his Undo
// of the pin is an unpin) and the continue would still run as he pressed
// it (continueRefusal, or wakeRefusal for his message).
func (a *App) continuePinned(m sessionPinStoredMsg) tea.Cmd {
	delete(a.follows.continuing, m.key)
	why := ""
	switch {
	case !m.stored:
		why = sessionPinNotStored
	case m.key.Team != a.activeTeamID:
		why = "slk has switched to another workspace, so nothing was continued."
	case !a.followPinned(m.key):
		why = "That thread is not pinned, so nothing was continued."
	case m.text != nil:
		why = a.wakeRefusal(m.key, *m.text, m.shown) // threadpage_sessionlost_fork.go
	default:
		why = a.continueRefusal(m.key, m.shown) // threadpage_sessionrecord_fork.go
	}
	if why != "" {
		a.threadPage.settleOutcome(m.id, why)
		return a.unpinForSession(m.key)
	}
	if m.text != nil {
		return a.wakeSession(m.key, *m.text, m.id) // threadpage_sessionlost_fork.go
	}
	return a.resumeSession(m.key, a.follows.continuePrompt(m.key), false, m.id)
}

// startPinStoredMsg is the store's answer to the pin his first message
// made first (pageStartSession): stored says the thread is pinned
// there. first is his message, and opts the options its row showed.
type startPinStoredMsg struct {
	id     string // the action's
	key    pinned.Key
	stored bool
	first  string
	opts   claudesession.Options
}

// startPinned starts the session his first message asked for on a
// thread that start pinned first, now that the store answered the pin's
// write: only when it took the pin, and startSession makes the start's
// own checks again. A start that does not happen takes the pin back.
func (a *App) startPinned(m startPinStoredMsg) tea.Cmd {
	delete(a.follows.starting, m.key)
	var cmd tea.Cmd
	why := sessionPinNotStored
	if m.stored {
		cmd, why = a.startSession(m.id, m.key, m.first, m.opts) // threadpage_session_fork.go
	}
	if why != "" {
		a.threadPage.settleOutcome(m.id, why)
		return a.unpinForSession(m.key)
	}
	return cmd
}
