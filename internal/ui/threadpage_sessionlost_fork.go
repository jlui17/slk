package ui

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A session comes back (docs/fork.md, "A session comes back when its
// thread is opened"). A session whose process is gone and that nobody
// ended is lost, not stopped: slk shows it as it was, and claude --resume
// brings it back with the id slk gave it, in its folder, with the options
// its row shows.
//
//   - One lost between turns shows Following, its box ready. Its process
//     starts at the reader's next message (pageWakeSession), never at
//     the open of its thread.
//   - One lost in a turn is continued by slk itself, with [claude_code]'s
//     continue_message, once the claude host answers again
//     (continueByItself): the one path where a process starts and a turn
//     runs with nobody pressing anything. claudesession.AfterLoss decides
//     it, and is the only thing that does.
//   - One lost at a question, or in a turn slk does not continue (the
//     setting off, and AfterLoss's other reasons), reads Halted: Continue
//     or the reader's next message carries on.
//   - One the reader ended (End session, an unpin) or Claude Code ended
//     stays ended, with Continue, as before.
//   - One whose claude host was stopped on request (tools/claude-host.sh
//     stop) is lost as the others are, and slk never continues it by
//     itself (lostToAskedStop, stoppedOnRequest).

// lostSessions is follows' part of the sessions whose process is gone.
type lostSessions struct {
	// undecided is each lost session slk has not decided about: it does
	// at the claude host's next welcome, which says that the session's
	// process is gone and that there is a host to start it again.
	undecided map[pinned.Key]bool
	// stopAsked marks each running session the reader ended (End session,
	// an unpin) whose exit the host has not sent yet: its record says he
	// ended it from the press on, so a slk that restarts before the exit
	// does not bring it back. It is for that session alone: a start or a
	// continue that fails ends it, and so does the thread's next start.
	stopAsked map[pinned.Key]bool
	// undoContinues is each session an Undo asked to continue
	// (continueOnUndo) until slk has: one whose stop is still on its way
	// to the host is continued once it reads stopped. Any continue of
	// the session spends the ask (resumeSession), so does his ending it
	// again, and it stands no longer than undoContinuesFor.
	undoContinues map[pinned.Key]undoAsk
	// hostBackAt is when the claude host last answered a dial: slk's
	// first welcome, or the first after it lost the host. A loss slk
	// finds long after is not continued by itself (Loss.Late).
	hostBackAt time.Time
}

// comesBack says no process runs k's session and nobody ended it.
func (f *follows) comesBack(k pinned.Key) bool {
	t := f.byKey[k]
	return t != nil && t.ComesBack()
}

// mark sets k in m, made on first use.
func mark(m *map[pinned.Key]bool, k pinned.Key) {
	if *m == nil {
		*m = map[pinned.Key]bool{}
	}
	(*m)[k] = true
}

// endedByReader keeps that the reader ended k's session: one that runs
// from his press on, before the host says claude exited; one that comes
// back at once, with no process to stop. A session that already ended
// stays as it is.
func (a *App) endedByReader(k pinned.Key) tea.Cmd {
	f := &a.follows
	t := f.byKey[k]
	delete(f.undoContinues, k) // he ended it again
	switch {
	case t == nil:
		return nil
	case t.ComesBack():
		return a.lostEndedByReader(k)
	case t.State != pinned.StateStopped:
		mark(&f.stopAsked, k)
		return a.keepSession(k)
	}
	return nil
}

// The host's refusals of a stop that say where the session is (host.py,
// Host.handle): it runs none for the key, or one whose process is still
// starting.
const (
	hostNoSession       = "no session for "
	hostSessionStarting = "the session is starting"
)

// stopFailed takes a stop of k's session that failed, and says whether
// the reader's End session stands all the same (the action is then done,
// not failed). End session is his from the press on, and no failed stop
// drops it:
//
//   - The host runs no session for the key, and none is on its way to
//     it: the process is gone (slk had not found the loss yet), and he
//     ended it.
//   - A start or a continue of the session is on its way to the host, or
//     the host is starting its process: his End stays asked, and the stop
//     goes once the host says it started (endAsked).
//   - Anything else did not reach a host that runs the session: no dial,
//     a timeout, or the bridge's own refusal (it found a host that speaks
//     another protocol or runs another claude executable; host.py itself
//     refuses a stop in the two ways above only). His End stays asked:
//     the host's next welcome ends the session as his when it is gone
//     (sessionLost), and sends the stop again when the host still runs it
//     (endAsked). The action failed, and says so.
func (a *App) stopFailed(k pinned.Key, err error) (cmd tea.Cmd, stands bool) {
	f := &a.follows
	t := f.byKey[k]
	if !f.stopAsked[k] || t.State == pinned.StateStopped {
		return nil, false
	}
	var refused claudesession.RefusedError
	_, launching := f.launching[k]
	switch {
	case !errors.As(err, &refused):
	case strings.HasPrefix(refused.Reason, hostSessionStarting), strings.HasPrefix(refused.Reason, hostNoSession) && launching:
		return nil, true
	case strings.HasPrefix(refused.Reason, hostNoSession):
		t.LoseNow(a.now())
		return a.lostEndedByReader(k), true
	}
	return nil, false
}

// endKept follows the failure of an End session whose press slk keeps
// (stopFailed): the session ends all the same, later.
const endKept = "slk ends the session once the claude host answers."

// endAsked sends the stop the reader asked for and the host did not get,
// now that the host runs k's session: his End session stands. One line
// where a welcome names a running session, and where a session starts.
// The thread may have no pin by then: an unpin, or the Undo of the pin
// a start made, that came before the host had the session's process. No
// session runs on a thread without a pin.
func (a *App) endAsked(k pinned.Key) tea.Cmd {
	f := &a.follows
	if !f.stopAsked[k] || f.host == nil {
		return nil
	}
	return a.sessionRequest("", k, "stop", func(ctx context.Context, h SessionHost, key string) error {
		return h.Stop(ctx, key)
	})
}

// endsOnUnpin says k's session runs at the host, so an unpin of its
// thread stops it, and the Undo of that unpin continues it
// (continueOnUndo). One that is stopped, or lost and waiting to come
// back, ran nothing the unpin ended.
func (f *follows) endsOnUnpin(k pinned.Key) bool {
	t := f.byKey[k]
	return t != nil && t.State != pinned.StateStopped
}

// continueOnUndo continues k's session, which the unpin this Undo takes
// back stopped: the thread is pinned as it was, so its session runs as it
// did, with what his Continue would send (continuePrompt). As a start
// and a Continue do, it waits for the store's answer to the write that
// pins the thread (pinStored, threadpage_sessionpin_fork.go; the Undo
// queued that write just before), so no session runs with its pin not
// stored. A session whose stop is still on its way to the host is
// continued once it reads stopped (continueUndone, one line where a
// session's state moves): the host runs one process a session. One slk
// cannot continue (no id yet, or Claude Code no longer has it) stays
// stopped, and its panel says why.
func (a *App) continueOnUndo(k pinned.Key) tea.Cmd {
	f := &a.follows
	if f.byKey[k] == nil {
		return nil
	}
	if f.undoContinues == nil {
		f.undoContinues = map[pinned.Key]undoAsk{}
	}
	f.undoContinues[k] = undoAsk{at: a.now()}
	stored := a.pinStored(k)
	return func() tea.Msg { return undoPinStoredMsg{key: k, stored: stored()} }
}

// undoAsk is an Undo's ask to continue a session: when he pressed it,
// and whether the store has answered that the thread is pinned again.
type undoAsk struct {
	at     time.Time
	stored bool
}

// undoContinuesFor is how long an Undo's ask to continue stands: long
// enough for a stop that is on its way to the host, and for slk to find
// the host again after it gave up on it (reconnectFor and the slow
// redials after). A session that ends later than that ends by itself,
// for what the Undo knew, and is not continued with nobody pressing. A
// fixed time, and not the life of a notice: the Undo's notice is gone
// at the press.
const undoContinuesFor = 2 * time.Minute

// undoPinStoredMsg is the store's answer to the write an Undo of an
// unpin pinned the thread with: stored says the thread is pinned there.
type undoPinStoredMsg struct {
	key    pinned.Key
	stored bool
}

// undoPinStored takes that answer: the Undo's ask stands from here, or
// goes when the store did not take the pin.
func (a *App) undoPinStored(m undoPinStoredMsg) tea.Cmd {
	f := &a.follows
	ask, asked := f.undoContinues[m.key]
	if !asked {
		return nil // he ended or continued it meanwhile
	}
	if !m.stored {
		delete(f.undoContinues, m.key)
		return nil
	}
	ask.stored = true
	f.undoContinues[m.key] = ask
	return a.continueUndone(m.key)
}

// undoNotInBypass is the transcript's line when an Undo did not continue
// the session its unpin stopped.
const undoNotInBypass = "slk did not continue it with the Undo: it ran in Bypass permissions, which runs only in a start or a continue you press. Continue runs it again."

// continueUndone continues k's session when an Undo asked for it
// (continueOnUndo), its pin is stored, the ask still stands
// (undoContinuesFor) and the session reads stopped now. It makes the checks his
// Continue makes (continueRefusal's), and one more in place of the
// options his Continue shows him: a session that would run in Bypass
// permissions is not continued, since that mode runs only in a start or
// a continue he presses with the panel saying so
// (threadpage_sessionbypass_fork.go). It stays stopped, with Continue,
// and a line says why.
func (a *App) continueUndone(k pinned.Key) tea.Cmd {
	f := &a.follows
	t := f.byKey[k]
	ask, asked := f.undoContinues[k]
	if !asked || !ask.stored || t == nil {
		return nil
	}
	if a.now().Sub(ask.at) > undoContinuesFor {
		delete(f.undoContinues, k)
		return nil
	}
	if t.State != pinned.StateStopped {
		return nil
	}
	delete(f.undoContinues, k)
	if a.resumeRefusal(k) != "" || t.AwaitsHost {
		return nil
	}
	if opts, _ := f.continueOptions(k); opts.Mode == claudesession.ModeBypass {
		t.Noted(undoNotInBypass, a.now())
		a.followChanged()
		return nil
	}
	return a.resumeSession(k, f.continuePrompt(k), false, "")
}

// continueAllUndone is continueUndone for every session an Undo asked
// to continue: one line where sessions stop with no event of their own,
// at the host's welcome. Not where slk gives the host up: a continue
// sent to a host it cannot reach fails and spends the ask, and the
// welcome of the host it finds again would have nothing to continue.
func (a *App) continueAllUndone() tea.Cmd {
	var cmds []tea.Cmd
	for k := range a.follows.undoContinues {
		cmds = append(cmds, a.continueUndone(k))
	}
	return tea.Batch(cmds...)
}

// lostEndedByReader ends k's lost session as the reader's: it reads
// Stopped by you, with Continue, and its record says so. The record is
// written here, not by keepSession, which leaves a restored session's
// record to the slk that runs it: nothing runs this one.
func (a *App) lostEndedByReader(k pinned.Key) tea.Cmd {
	f := &a.follows
	t, r := f.byKey[k], f.records[k]
	t.EndedWith(claudesession.Exit{ByStop: true, Reason: "stopped"})
	delete(f.undecided, k)
	delete(f.stopAsked, k)
	a.followChanged()
	if r.SessionID == "" {
		return nil
	}
	r.Ended, r.EndedBy, r.Question = stoppedWhy(t.Exit), claudesession.EndedByReader, ""
	f.records[k] = r
	return a.sessionWrite(func(s SessionRecordStore) error { return s.SaveSessionState(r) })
}

// sessionLost takes k's session, which ran here and whose process is now
// gone with nobody ending it (the transcript is lost already): it is the
// reader's end when he had asked for one; a session slk has no id for
// cannot come back and reads stopped with the host; one whose host was
// stopped on request (asked: the exit said so) is decided at once, and
// never continued by itself; any other waits for the host's next welcome
// to be decided (afterLoss).
func (a *App) sessionLost(k pinned.Key, asked bool) tea.Cmd {
	f := &a.follows
	t := f.byKey[k]
	switch {
	case f.stopAsked[k]:
		return a.lostEndedByReader(k)
	case !claudesession.ValidSessionID(f.records[k].SessionID):
		t.EndedWith(claudesession.Exit{Reason: hostStopped})
		return nil
	case asked:
		return tea.Batch(a.lostToAskedStop(k), a.afterLoss(k), a.keepSession(k))
	}
	mark(&f.undecided, k)
	return a.keepSession(k)
}

// lostToAskedStop keeps that k's lost session went with a claude host
// that was stopped on request: its record says so (EndedByHost), and
// AfterLoss never continues such a session by itself, now or after a
// restart of slk. The record is written here, as lostEndedByReader's is:
// no slk runs the session.
func (a *App) lostToAskedStop(k pinned.Key) tea.Cmd {
	f := &a.follows
	r := f.records[k]
	if r.Lost() == claudesession.NotLost || r.EndedBy == claudesession.EndedByHost {
		return nil
	}
	r.EndedBy = claudesession.EndedByHost
	f.records[k] = r
	return a.sessionWrite(func(s SessionRecordStore) error { return s.SaveSessionState(r) })
}

// stoppedOnRequest takes the welcome's list of the sessions a stop of
// the host that was asked for ended: each that slk shows lost, with the
// id the host names, is kept as lost to that stop (lostToAskedStop)
// before afterLosses decides about it. This is how slk learns of a stop
// whose exits it did not see: it was not running, or its connection
// went first. One line in sessionWelcomed.
func (a *App) stoppedOnRequest(stopped []claudesession.StoppedSession) tea.Cmd {
	f := &a.follows
	var cmds []tea.Cmd
	for _, s := range stopped {
		k, ok := keyOfSession(s.Key)
		if !ok || !f.comesBack(k) || f.records[k].SessionID != s.SessionID {
			continue
		}
		cmds = append(cmds, a.lostToAskedStop(k))
	}
	return tea.Batch(cmds...)
}

// restoredLost takes k's session as slk just restored it from its
// record; prev is what slk showed of it before, nil for nothing. One
// nobody ended waits for the host's welcome to be decided (afterLosses),
// showing as its record left it. With no claude host nothing will say, so
// it shows lost at once; and one slk had decided about already stays
// decided, with the reason it waits: the record's change is another slk's
// word on it, not a new loss.
func (a *App) restoredLost(k pinned.Key, prev *claudesession.Transcript) {
	f := &a.follows
	t := f.byKey[k]
	switch {
	case !t.ComesBack():
		delete(f.undecided, k)
	case f.host == nil || (prev != nil && !f.undecided[k]):
		t.HostSaid()
		// What this slk said of it stands where the record says nothing.
		if prev != nil && prev.Halted() && t.HaltWhy == "" {
			t.HaltedFor(prev.HaltWhy)
		}
	default:
		mark(&f.undecided, k)
	}
}

// hostSilent shows every restored session lost: the first dial found no
// claude host. They stay undecided, for the welcome of a host that
// answers later.
func (a *App) hostSilent() {
	changed := false
	for _, t := range a.follows.byKey {
		if t.AwaitsHost {
			t.HostSaid()
			changed = true
		}
	}
	if changed {
		a.followChanged()
	}
}

// afterLosses decides about every lost session slk has not decided
// about and that the host does not run (present lacks it), as the host's
// welcome comes. One line in sessionWelcomed.
func (a *App) afterLosses(present map[pinned.Key]bool) tea.Cmd {
	f := &a.follows
	var keys []pinned.Key
	for k := range f.undecided {
		keys = append(keys, k)
	}
	slices.SortFunc(keys, compareKeys)
	var cmds []tea.Cmd
	for _, k := range keys {
		t := f.byKey[k]
		switch {
		case t == nil || !t.ComesBack():
			delete(f.undecided, k)
		case !present[k]:
			delete(f.undecided, k)
			cmds = append(cmds, a.afterLoss(k))
		}
	}
	return tea.Batch(cmds...)
}

// helloForLosses says hello to the host again when slk read a lost
// session after the host's welcome (the welcome came before the records,
// or slk switched workspace): the welcome that answers says what the host
// runs now, and decides about it (afterLosses). Never by the last
// welcome's list, which is older than the record. Not while slk has no
// connection to the host: the welcome of its redial decides.
func (a *App) helloForLosses() tea.Cmd {
	f := &a.follows
	if !f.welcomedOnce || !f.lostAt.IsZero() || len(f.undecided) == 0 {
		return nil
	}
	return a.connectHost()
}

// afterLoss does what claudesession.AfterLoss decides for k's lost
// session, now that the host said it does not run it: it shows lost from
// here, and slk continues it by itself only when AfterLoss says so.
func (a *App) afterLoss(k pinned.Key) tea.Cmd {
	f := &a.follows
	t := f.byKey[k]
	t.HostSaid()
	then, why := claudesession.AfterLoss(a.lossOf(k))
	a.followChanged()
	switch then {
	case claudesession.ContinuesByItself:
		return a.continueByItself(k)
	case claudesession.Waits:
		return a.waits(k, why)
	}
	return nil
}

// waits keeps slk's decision not to continue k's lost session by itself:
// its card says why, and so does its record (HaltWhy), which AfterLoss
// reads first. A slk that starts later then finds the loss decided, and
// does not decide it again with a new clock or a snooze that ended. Two
// reasons are not kept: "" (a
// lost question) is decided by the record's state alone; and the setting
// being off is each slk's to say from its own setting, so that once the
// reader turns it on the slk that starts next decides the loss anew, and
// no card says the setting is off when it is on.
func (a *App) waits(k pinned.Key, why string) tea.Cmd {
	f := &a.follows
	f.byKey[k].HaltedFor(why)
	r := f.records[k]
	if why == "" || why == claudesession.SettingOff || r.HaltWhy == why || r.SessionID == "" {
		return nil
	}
	r.HaltWhy = why
	f.records[k] = r
	return a.sessionWrite(func(s SessionRecordStore) error { return s.SaveSessionContinued(r) })
}

// decisionOver ends what slk kept about k's lost turn, now that the host
// runs the session again: its record no longer says why slk left it
// waiting (HaltWhy) nor that a continue of slk's own is open, so its next
// loss is decided anew. A launch of this slk's clears both with the whole
// row (sessionStarted); this is for a session it found running: started
// from another slk, or from a continue of its own whose reply never came.
// One line where a welcome names a running session, and where a session
// starts.
func (a *App) decisionOver(k pinned.Key) tea.Cmd {
	f := &a.follows
	t, r := f.byKey[k], f.records[k]
	_, launching := f.launching[k]
	if t == nil || t.State == pinned.StateStopped || launching || (r.HaltWhy == "" && !r.AutoContinueOpen) {
		return nil
	}
	r.HaltWhy, r.AutoContinueOpen = "", false
	f.records[k] = r
	return a.sessionWrite(func(s SessionRecordStore) error { return s.SaveSessionContinued(r) })
}

// lossOf is what slk knows of k's lost session, for AfterLoss.
func (a *App) lossOf(k pinned.Key) claudesession.Loss {
	f := &a.follows
	l := claudesession.Loss{Record: f.records[k], Setting: f.cfg.ContinueAfterRestart, Now: a.now()}
	l.Late = l.Now.Sub(f.hostBackAt) > claudesession.ContinueWithin
	if t := f.byKey[k]; t != nil {
		l.Work = t.Lost == claudesession.LostWork
	}
	if th, ok := a.pinnedThread(k); ok {
		g := pinned.GroupOf(th, l.Now)
		l.Pinned, l.Parked = true, g == pinned.Snoozed || g == pinned.Settled
	}
	return l
}

// resumeRefusal is why k's session, which no process runs, cannot be
// brought back now, "" when it can.
func (a *App) resumeRefusal(k pinned.Key) string {
	f := &a.follows
	switch {
	case !a.followHost():
		return followNoHost
	case !a.sessionConfigured():
		return sessionUnset
	case f.starting[k] || f.running(k):
		return "Claude Code already follows this thread, so nothing was continued."
	case f.continuing[k]:
		return "slk is already continuing this thread's session, so nothing more was continued."
	case !f.canContinue(k):
		return "This thread has no session slk can continue. Start a new one."
	}
	return ""
}

// resumeSession asks the host to run k's session again (claude --resume,
// the id slk made), in its folder or worktree, with the options its row
// shows (continueOptions), and message as its prompt, "" for none. bySlk
// says slk sends the message by itself; id is the reader's action, "" for
// slk's own. The transcript runs again at once; a continue the host did
// not take puts it back (continueFailed).
//
// slk's own continue runs with what the record says the session ran with
// (recordOptions), never with a choice the reader holds on the row: a
// choice of Bypass permissions is for a start or a continue he presses,
// so it is withdrawn here and a line says so.
func (a *App) resumeSession(k pinned.Key, message string, bySlk bool, id string) tea.Cmd {
	f := &a.follows
	r, t, now := f.records[k], f.byKey[k], a.now()
	opts, notes := f.continueOptions(k)
	if bySlk {
		opts, notes = f.recordOptions(k)
		if f.bypassForContinue(k) {
			notes = append(notes, bypassNotTaken(opts.Mode))
		}
	}
	if f.beforeContinue == nil {
		f.beforeContinue = map[pinned.Key]shownBefore{}
	}
	before := shownBefore{t: *t, restored: f.restored[k], bySlk: bySlk}
	before.t.Items = slices.Clone(t.Items)
	f.beforeContinue[k] = before
	sent := t.Continued(message, bySlk, now) // with slk's note on what the lost process ran (claudesession.RestartNote)
	for _, n := range notes {
		t.Noted(n, now)
	}
	// The row names the mode slk asks for until the host's first event
	// does, as at a start (followLinked).
	t.Options.Mode = opts.Mode
	delete(f.restored, k)
	delete(f.undecided, k)
	delete(f.stopAsked, k)
	delete(f.undoContinues, k) // an Undo's ask was for the session as it stopped
	f.bypassSpent(k)           // threadpage_sessionbypass_fork.go
	r.Options = opts
	setRecord(&f.launching, k, r)
	a.followChanged()
	host, key, argv := f.host, sessionKey(k), slices.Clone(f.cfg.Argv)
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
		defer cancel()
		// Chrome only where the host finds it, as a start (pageStartSession).
		if chrome, _, err := host.About(ctx); err != nil || !chrome {
			opts.Chrome = "off"
		}
		return sessionReplyMsg{id: id, key: k, op: "continue", name: message, err: host.Resume(ctx, key, argv, r.Folder, sent, opts, r.Worktree, r.SessionID)}
	}
}

// bypassNotTaken is the transcript's line when slk continued a session by
// itself in mode, the one it ran in, while the reader held a choice of
// Bypass permissions on its row: the choice is withdrawn, not used.
func bypassNotTaken(mode string) string {
	return "slk continued it in " + claudesession.LabelOf(claudesession.OptionMode, mode) + ", the mode it ran in. Bypass permissions runs only in a start or a continue you press."
}

// sessionStoppedAsSent refuses a message the page sent to a running
// session that had stopped by the time slk got it: it would continue the
// session, which he did not ask for.
const sessionStoppedAsSent = "This thread's Claude Code session has stopped, so nothing was sent. Look, then send it again."

// pageWakeSession is the reader's message to a session no process runs,
// one that comes back or a stopped one slk can continue:
// slk asks the host to run it again with the message as its prompt, only
// if continueOptions are still what its panel showed as he sent it (the
// page names the part's data-continues, as Continue does). The process starts here, at his
// message, never at the open of the thread.
func (a *App) pageWakeSession(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	args := act.Args.(*gui.SessionPrompt)
	text := trimPrompt(args.Text) // threadpage_session_fork.go
	if why := a.wakeRefusal(k, text, args.Shown); why != "" {
		return nil, refused(why)
	}
	pending := pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
	// A thread listed without a pin is pinned first, as his Continue pins
	// it, and the session wakes once the store took the pin
	// (continuePinned, threadpage_sessionpin_fork.go).
	pin, pinStored, why := a.pinForSession(k)
	switch {
	case why != "":
		return nil, refused(why)
	case pinStored != nil:
		id, shown := act.ID, args.Shown
		a.follows.continuesOncePinned(k) // threadpage_sessionpin_fork.go
		return tea.Batch(pin, func() tea.Msg {
			return sessionPinStoredMsg{id: id, key: k, stored: pinStored(), shown: shown, text: &text}
		}), pending
	}
	return a.wakeSession(k, text, act.ID), pending
}

// wakeRefusal is why slk will not wake k's session with his message
// text, "" when it will: slk can resume it (resumeRefusal), it does not
// still wait for the host, the message is one to send, and the session's
// options are still what its panel showed as he sent it (shown).
func (a *App) wakeRefusal(k pinned.Key, text, shown string) string {
	f := &a.follows
	switch why := a.resumeRefusal(k); {
	case why != "":
		return why
	case f.byKey[k].AwaitsHost:
		return "slk is still connecting to the claude host, so nothing was sent. Look, then send it again."
	case text == "":
		return "There is nothing to send."
	case len([]rune(text)) > maxPrompt:
		return "That prompt is too long to send."
	}
	// A message that names no options was sent to a session that ran (the
	// page names them only to one no process runs): it stopped as he sent.
	if shown == "" && !f.comesBack(k) {
		return sessionStoppedAsSent
	}
	if opts, _ := f.continueOptions(k); shown != opts.String() {
		return "The session's options changed as you sent that, so nothing was sent. Look at them, then send it again."
	}
	return ""
}

// wakeSession resumes k's session with his message text as its prompt,
// for the action id.
func (a *App) wakeSession(k pinned.Key, text, id string) tea.Cmd {
	f := &a.follows
	cmd := a.resumeSession(k, text, false, id)
	before := f.beforeContinue[k]
	before.typed = true
	f.beforeContinue[k] = before
	return cmd
}

// continueByItself continues k's session, whose turn was lost, with
// nobody pressing anything: only from afterLoss, when AfterLoss said so.
// slk keeps that it does before it asks the host (the record's
// AutoContinued and AutoContinueOpen), so a slk that restarts in between
// sends no second message; the host is asked once that is written
// (continueKept). A session slk cannot bring back now waits Halted with
// the reason.
//
// AfterLoss decided from this slk's copy of the record, which another slk
// on the cache may have passed: the reader pressed End session there, or
// it decided to wait, or it continues the session itself. So the write
// goes through only while the cache's row still reads lost and undecided
// (SaveSessionContinuedIfUndecided), and a write that did not go through
// sends nothing (decidedElsewhere).
func (a *App) continueByItself(k pinned.Key) tea.Cmd {
	f := &a.follows
	if why := a.resumeRefusal(k); why != "" {
		return a.waits(k, notContinuedHere(why))
	}
	r := f.records[k].ContinuedByItself(a.now())
	f.records[k] = r
	if f.recordStore == nil {
		return func() tea.Msg { return continueKeptMsg{key: k, kept: true} }
	}
	kept := false
	return a.sessionWriteThen(func(s SessionRecordStore) (err error) { kept, err = s.SaveSessionContinuedIfUndecided(r); return err },
		func(err error) tea.Msg { return continueKeptMsg{key: k, kept: kept, err: err} })
}

// decidedElsewhere takes k's lost session, which this slk was about to
// continue by itself, as the cache has it: its row no longer reads lost
// and undecided, so another slk on the cache has the newer word. slk
// asks the host nothing, and shows the session from the cache from here
// (restored), read again now.
func (a *App) decidedElsewhere(k pinned.Key) tea.Cmd {
	mark(&a.follows.restored, k)
	return a.readSessionRecords()
}

// notContinuedHere is slk's reason when it decided to continue a lost
// turn and then could not bring the session back (resumeRefusal's why).
func notContinuedHere(why string) string {
	return claudesession.NotContinued("it cannot here. " + why)
}

// continueKeptMsg says slk kept that it continues key's session by
// itself (kept), that the cache's row was no longer lost and undecided
// (neither kept nor err), or that the write failed (err).
type continueKeptMsg struct {
	key  pinned.Key
	kept bool
	err  error
}

// continueKept sends the continue slk kept: the host is asked to resume
// the session with its continue message (continueMessage), marked in the
// transcript as slk's. Not when the record could not be written, not
// when the cache's row was decided elsewhere, and not when the session
// is no longer lost in a turn (the reader wrote to it or ended it
// meanwhile, or another slk continued it).
func (a *App) continueKept(m continueKeptMsg) tea.Cmd {
	f := &a.follows
	t := f.byKey[m.key]
	if t == nil || !t.Halted() {
		return nil
	}
	if m.err == nil && !m.kept {
		return a.decidedElsewhere(m.key)
	}
	if m.err != nil {
		kept := a.waits(m.key, claudesession.NotContinued("it could not keep in its cache that it does."))
		a.followChanged()
		return kept
	}
	if why := a.resumeRefusal(m.key); why != "" {
		kept := a.waits(m.key, notContinuedHere(why))
		a.followChanged()
		return kept
	}
	return a.resumeSession(m.key, f.continueMessage(m.key), true, "")
}

// continueBetweenTurns continues a session lost between turns while it
// ran work in the background. No turn of it was cut, so it gets none of
// continue_message's words about one: slk's note after it says what went
// (claudesession.RestartNote).
const continueBetweenTurns = "Continue where you left off."

// continueMessage is the prompt that continues k's lost session, from slk
// itself or from Continue: [claude_code]'s continue_message for one lost
// in a turn, continueBetweenTurns for one lost between turns with work
// in the background.
func (f *follows) continueMessage(k pinned.Key) string {
	if t := f.byKey[k]; t != nil && t.Lost == claudesession.LostWork {
		return continueBetweenTurns
	}
	return f.cfg.ContinueMessage
}
