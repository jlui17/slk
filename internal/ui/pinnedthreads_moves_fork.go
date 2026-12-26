package ui

import (
	"context"
	"errors"
	"sync"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// The user's moves on pinned threads (pin, unpin, settle, un-settle,
// snooze, wake), their Undo, and every write to the store, which go out
// one at a time in the order slk made them (pinnedWriter).

// pinnedMovesKept is how many moves Undo can still take back.
const pinnedMovesKept = 20

// pinnedWriter runs the store's reads and writes off the update loop,
// one at a time, in the order slk queued them: a move and its Undo, or
// a wake and the read of the version it moved, can never land swapped,
// as two tea.Cmds can.
type pinnedWriter struct {
	mu      sync.Mutex
	queue   []func()
	running bool
	// own is each store version a write of this slk moved to, so their
	// echo (PinnedVersionMsg) reads nothing (pinnedVersionMoved).
	own map[int64]bool
}

// wrote records that a write of this slk moved the store's version to
// v, which the write's transaction says (OwnVersion); 0: it has made
// none.
func (w *pinnedWriter) wrote(v int64) {
	if v == 0 {
		return
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.own == nil {
		w.own = map[int64]bool{}
	}
	w.own[v] = true
}

// echoes says every version after from, up to to, is one this slk's own
// writes moved to. Either way it forgets those up to to: slk has seen
// the store at to.
func (w *pinnedWriter) echoes(from, to int64) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	own := to > from
	for v := from + 1; v <= to && own; v++ {
		own = w.own[v]
	}
	for v := range w.own {
		if v <= to {
			delete(w.own, v)
		}
	}
	return own
}

// writes is p's writer, made on first use.
func (p *pinnedThreads) writes() *pinnedWriter {
	if p.writer == nil {
		p.writer = &pinnedWriter{}
	}
	return p.writer
}

// enqueue queues job now, in order, and answers a tea.Cmd that waits for
// it and returns its message.
func (w *pinnedWriter) enqueue(job func() tea.Msg) tea.Cmd {
	done := make(chan tea.Msg, 1)
	w.mu.Lock()
	w.queue = append(w.queue, func() { done <- job() })
	start := !w.running
	w.running = true
	w.mu.Unlock()
	if start {
		go w.drain()
	}
	return func() tea.Msg { return <-done }
}

func (w *pinnedWriter) drain() {
	for {
		w.mu.Lock()
		if len(w.queue) == 0 {
			w.running = false
			w.mu.Unlock()
			return
		}
		job := w.queue[0]
		w.queue = w.queue[1:]
		w.mu.Unlock()
		job()
	}
}

// pinnedWriteFailedMsg says a write to the store failed: slk tells the
// user and reads the pins again, so what it shows is what is stored.
// action is the page action that queued it, "" for none.
type pinnedWriteFailedMsg struct {
	err    error
	action string
}

// pinnedWrite queues a write of a move of his to the store and answers
// the Cmd that reports how it ended. Made in a page action's do, the
// action's outcome waits for it (doPageAction,
// threadpage_pinnedwrites_fork.go), so a caller hands the Cmd on: the
// outcome stays Pending for a Cmd that is dropped.
func (a *App) pinnedWrite(write func(PinnedThreadService) error) tea.Cmd {
	return a.queuePinnedWrite(a.threadPage.pinnedWrites.queue(), write)
}

// queuePinnedWrite queues a write to the store and answers the Cmd that
// reports its failure, and for a write the page action action waits on
// ("": none) that the store took it. The version the write moved the
// store to is this slk's own: its echo reads nothing.
func (a *App) queuePinnedWrite(action string, write func(PinnedThreadService) error) tea.Cmd {
	svc, w := a.pinnedThreads.svc, a.pinnedThreads.writes()
	return w.enqueue(func() tea.Msg {
		if err := write(svc); err != nil {
			debuglog.General("pinned threads: write: %v", err)
			return pinnedWriteFailedMsg{err: err, action: action}
		}
		w.wrote(svc.OwnVersion())
		if action == "" {
			return nil
		}
		return pinnedWroteMsg{action}
	})
}

// savePinned makes pin e's pin and queues its write, the whole pin: a
// move of his, which stands as the slk he made it in showed it.
func (a *App) savePinned(e *pinnedEntry, pin pinned.Pin) tea.Cmd {
	p := &a.pinnedThreads
	pin = pinnedWholeSeconds(pin)
	pin = withTitlesOf(pin, e.pin) // pinnedthreads_titles_fork.go
	e.pin = pin
	a.notePinnedEdit(pin.Key)
	cmd := a.pinnedWrite(func(s PinnedThreadService) error { return s.SavePin(pin) })
	p.changed()
	return cmd
}

// changePinned makes pin e's pin and queues the write of the columns it
// changed: a change slk makes on its own (a wake, an auto-settle, a
// verdict). Slk makes it on the pin as it last read it, which another
// slk sharing the cache may have changed or unpinned in the two seconds
// since, so the store takes it only while the thread is still pinned
// and those columns hold what this slk read (ChangePin). When it does
// not, the other slk's write moved the version, and the read of it
// puts right what this slk shows. Its callers have no Cmd to answer
// with, so the write's goes out with the update's (pinnedOwed). No page
// action waits on it: made while one's do runs, it is still slk's own.
func (a *App) changePinned(e *pinnedEntry, pin pinned.Pin) {
	p := &a.pinnedThreads
	was := e.pin
	pin = withTitlesOf(pinnedWholeSeconds(pin), was) // pinnedthreads_titles_fork.go
	e.pin = pin
	a.notePinnedEdit(pin.Key)
	write := a.queuePinnedWrite("", func(s PinnedThreadService) error { return s.ChangePin(was, pin) })
	p.owed = append(p.owed, func() tea.Msg {
		if _, failed := write().(pinnedWriteFailedMsg); failed {
			return pinnedChangeFailedMsg{}
		}
		return nil
	})
	p.changed()
}

// pinnedChangeFailedMsg says the write of a change slk made on its own
// failed. Slk holds a pin the store does not, and the store would
// refuse every later change made on it (ChangePin), so slk reads the
// pins again. He made no move, so no toast tells him; pinnedWrite logs
// it.
type pinnedChangeFailedMsg struct{}

// pinnedChangeFailed reads the pins again, and holds the timer back:
// the store still holds what the timer changed (a snooze that ran out,
// a thread due to settle), so armed for that time, which is past, it
// would write again at once, and a store that refuses every write (a
// full disk, a read-only file) would have slk spin. The timer waits as
// a failed load does: pinnedLoadRetryFirst, doubled by each failure
// that follows within pinnedLoadRetryMost of the last wait's end.
func (a *App) pinnedChangeFailed() tea.Cmd {
	p := &a.pinnedThreads
	now := a.now()
	if now.After(p.changeRetryAt.Add(pinnedLoadRetryMost)) {
		p.changeRetry = 0
	}
	p.changeRetry = min(max(2*p.changeRetry, pinnedLoadRetryFirst), pinnedLoadRetryMost) // pinnedthreads_loadretry_fork.go
	p.changeRetryAt = now.Add(p.changeRetry)
	p.tickAt = time.Time{} // a timer armed sooner is armed again, for no sooner than the wait
	return tea.Batch(a.pinnedVersionMoved(-1), a.armPinnedTimer())
}

// pinnedOwed is cmd, the Cmd of the update that just ran, with the
// Cmds of the writes changePinned queued during it. App.Update calls
// it.
func (a *App) pinnedOwed(cmd tea.Cmd) tea.Cmd {
	p := &a.pinnedThreads
	if len(p.owed) == 0 {
		return cmd
	}
	owed := append([]tea.Cmd{cmd}, p.owed...)
	p.owed = nil
	return tea.Batch(owed...)
}

// pinnedWholeSeconds is pin with its times in whole seconds, as the
// store keeps them, so a pin slk wrote equals the pin it reads back.
func pinnedWholeSeconds(pin pinned.Pin) pinned.Pin {
	for _, t := range []*time.Time{&pin.PinnedAt, &pin.SettledAt, &pin.UnsettledAt, &pin.SnoozeUntil, &pin.WokeAt} {
		*t = t.Truncate(time.Second)
	}
	return pin
}

// withVerdictOf is pin with the judge's verdict of held: slk writes it on
// the pin by itself (notePinnedVerdict), and it is no move of his, so an
// Undo compares the pin without it.
func withVerdictOf(pin, held pinned.Pin) pinned.Pin {
	pin.VerdictKey, pin.VerdictState = held.VerdictKey, held.VerdictState
	return pin
}

// samePin says a and b are the same pin, their times compared as
// instants (the store's come back in another location).
func samePin(a, b pinned.Pin) bool {
	at := []time.Time{a.PinnedAt, a.SettledAt, a.UnsettledAt, a.SnoozeUntil, a.WokeAt, a.PlaceAt}
	bt := []time.Time{b.PinnedAt, b.SettledAt, b.UnsettledAt, b.SnoozeUntil, b.WokeAt, b.PlaceAt}
	for i := range at {
		if !at[i].Equal(bt[i]) {
			return false
		}
	}
	a.PinnedAt, a.SettledAt, a.UnsettledAt, a.SnoozeUntil, a.WokeAt, a.PlaceAt = b.PinnedAt, b.SettledAt, b.UnsettledAt, b.SnoozeUntil, b.WokeAt, b.PlaceAt
	return a == b
}

// notePinnedEdit records that this slk changed k, so a read of the store
// queued before the change does not undo it (pinnedReloaded).
func (a *App) notePinnedEdit(k pinned.Key) {
	p := &a.pinnedThreads
	p.edits++
	if p.editedAt == nil {
		p.editedAt = map[pinned.Key]uint64{}
	}
	p.editedAt[k] = p.edits
}

// pinnedMoveRecord is a move Undo can take back: the thread as it was
// before and as the move left it.
type pinnedMoveRecord struct {
	id     int
	move   pinned.Move
	key    pinned.Key
	before *pinnedEntry // nil: not pinned before (a pin)
	after  pinned.Pin   // zero: not pinned after (an unpin)
	// beforeGroup is the group a place or an unpin took the thread out
	// of, as slk knew it then (none for a group slk did not know, which
	// it drew the thread out of), and emptiedGroup says the move took the
	// last thread out of it (pinnedGroupLeft): Undo makes such a group
	// again when its row is gone.
	beforeGroup  pinned.ThreadGroup
	emptiedGroup bool
	// newGroup says the move put the thread in a group the store names
	// when it answers (new-thread-group): after holds any group.
	newGroup bool
	// group is the thread group a place was given, 0 for a move of a
	// thread; groupBefore and groupAfter are its place around the move,
	// and key its first row, which the notice rings
	// (pinnedthreads_place_fork.go).
	group                   int64
	groupBefore, groupAfter time.Time
	// room is the entries a place moved to make room, as it left them,
	// and roomBefore the same entries as they were (pinned.MakeRoom).
	room, roomBefore []pinned.Place
	// unpinnedBefore is the thread as the sidebar listed it without a pin
	// before a pin or a close, nil for one that was not listed: Undo
	// lists it again where it was (unpinnedthreads_fork.go).
	unpinnedBefore *unpinnedThread
	// endedSession says the move, an unpin, stopped the thread's running
	// session: Undo continues it (continueOnUndo,
	// threadpage_sessionlost_fork.go).
	endedSession bool
}

var (
	errPinnedNoService      = errors.New("slk has no store for pinned threads")
	errPinnedOtherTeam      = errors.New("that thread is not in the active workspace")
	errPinnedNotPinned      = errors.New("that thread is not pinned")
	errPinnedPinned         = errors.New("that thread is pinned already")
	errPinnedNotSnoozed     = errors.New("that thread is not snoozed")
	errPinnedNotSettled     = errors.New("that thread is not settled")
	errPinnedSettled        = errors.New("that thread is settled already")
	errPinnedSnoozeWhen     = errors.New("slk does not know that snooze")
	errPinnedMoveUnknown    = errors.New("slk does not know that move")
	errPinnedUndoGone       = errors.New("that move can no longer be undone")
	errPinnedUndoMoved      = errors.New("that thread changed since, so the move was not undone")
	errPinnedUndoGroupMoved = errors.New("that group changed since, so the move was not undone")
	errPinnedUndoGroupGone  = errors.New("that group is gone, so the move was not undone")
	errPinnedMoveGroupGone  = errors.New("that group is gone, so the thread was not moved")
)

// pinnedMove makes the user's move m on k (choice is the snooze menu's item,
// for MoveSnooze only), stores it through the service, and answers with
// the notice that confirms it. The notice's ID names the move for
// undoPinnedMove. A move puts the thread in its new place at once, even
// while it is open or rows hold still.
func (a *App) pinnedMove(m pinned.Move, k pinned.Key, choice pinned.SnoozeChoice) (gui.PinnedNotice, tea.Cmd, error) {
	p := &a.pinnedThreads
	switch {
	case p.svc == nil:
		return gui.PinnedNotice{}, nil, errPinnedNoService
	case k.Team != a.activeTeamID:
		return gui.PinnedNotice{}, nil, errPinnedOtherTeam
	case !a.pinnedActive():
		return gui.PinnedNotice{}, nil, a.pinnedNotLoaded() // pinnedthreads_loadretry_fork.go
	}
	now := a.now()
	e, pinnedNow := p.entries[k]
	var (
		cmds   []tea.Cmd
		before *pinnedEntry
		after  pinned.Pin
		notice pinned.Thread
		// unpinnedBefore is the thread as it was listed without a pin
		// before a pin.
		unpinnedBefore *unpinnedThread
		// endedSession: an unpin stopped the thread's running session.
		endedSession bool
	)
	if pinnedNow {
		copied := *e
		before = &copied
	}
	switch m {
	case pinned.MovePin:
		if pinnedNow {
			return gui.PinnedNotice{}, nil, errPinnedPinned
		}
		e = &pinnedEntry{pin: pinned.Pin{Key: k, PinnedAt: now}}
		p.entries[k] = e
		a.seedFromScreen(e)
		// A thread listed without a pin takes its pin where it is: the
		// store takes it out of that list in the pin's write.
		if was, listed := a.unlistUnpinned(k); listed { // unpinnedthreads_fork.go
			unpinnedBefore = &was
			if e.title == "" {
				e.title = was.title
			}
		}
		cmds = append(cmds, a.savePinned(e, e.pin), a.readNewPin(k))
	case pinned.MoveUnpin:
		if !pinnedNow {
			return gui.PinnedNotice{}, nil, errPinnedNotPinned
		}
		notice = a.pinnedThreadOf(e)
		delete(p.entries, k)
		a.notePinnedEdit(k)
		cmds = append(cmds, a.pinnedWrite(func(s PinnedThreadService) error { return s.Unpin(k) }))
		endedSession = a.follows.endsOnUnpin(k)     // threadpage_sessionlost_fork.go
		cmds = append(cmds, a.stopFollowOnUnpin(k)) // threadpage_session_fork.go
		p.changed()
	case pinned.MoveUnpinInPlace:
		// The thread he is in: it stays in the sidebar, listed without a
		// pin (unpinnedthreads_fork.go). Its session stops as at any
		// unpin: a session needs a pin.
		switch {
		case !pinnedNow:
			return gui.PinnedNotice{}, nil, errPinnedNotPinned
		case !k.HasSlack() || a.unpinnedService() == nil:
			return gui.PinnedNotice{}, nil, errPinnedMoveUnknown
		}
		notice = a.pinnedThreadOf(e)
		delete(p.entries, k)
		u := pinned.Unpinned{Key: k, ListedAt: now, OpenedAt: now}
		a.listUnpinned(u, e.title)
		cmds = append(cmds, a.writeUnpinned(k, func(s UnpinnedThreadService) error { return s.UnpinInPlace(u) }))
		endedSession = a.follows.endsOnUnpin(k)     // threadpage_sessionlost_fork.go
		cmds = append(cmds, a.stopFollowOnUnpin(k)) // threadpage_session_fork.go
	default:
		if !pinnedNow {
			return gui.PinnedNotice{}, nil, errPinnedNotPinned
		}
		pin, err := pinnedMoved(e.pin, m, choice, now)
		if err != nil {
			return gui.PinnedNotice{}, nil, err
		}
		cmds = append(cmds, a.savePinned(e, pin))
	}
	unpins := m == pinned.MoveUnpin || m == pinned.MoveUnpinInPlace
	if !unpins {
		after = e.pin
		notice = a.pinnedThreadOf(e)
	}
	a.placeMoved(k, now)
	r := pinnedMoveRecord{move: m, key: k, before: before, after: after, unpinnedBefore: unpinnedBefore, endedSession: endedSession}
	if unpins {
		r.beforeGroup, r.emptiedGroup = a.pinnedGroupLeft(k, before.pin.ThreadGroup) // pinnedthreads_groups_fork.go
	}
	a.lastMoveRecord(r)
	what, title := pinned.Notice(m, notice, pinned.GroupOf(notice, now), now)
	a.publishPinnedHerdr()
	cmds = append(cmds, a.armPinnedTimer(), a.pinnedWantedUsers())
	return gui.PinnedNotice{ID: p.lastMove, What: what, Title: title, Ring: gui.PinnedKey(k), Undo: true}, tea.Batch(cmds...), nil
}

// pinnedMoved is pin after move m.
func pinnedMoved(pin pinned.Pin, m pinned.Move, choice pinned.SnoozeChoice, now time.Time) (pinned.Pin, error) {
	snoozed := pin.UntilWoken || !pin.SnoozeUntil.IsZero()
	switch m {
	case pinned.MoveSettle:
		if !pin.SettledAt.IsZero() && !snoozed {
			return pin, errPinnedSettled
		}
		pin.SettledAt, pin.AutoSettled = now, false
		pin.SnoozeUntil, pin.UntilWoken = time.Time{}, false
	case pinned.MoveUnsettle:
		if pin.SettledAt.IsZero() {
			return pin, errPinnedNotSettled
		}
		pin.SettledAt, pin.AutoSettled, pin.UnsettledAt = time.Time{}, false, now
	case pinned.MoveSnooze:
		until, woken := pinned.SnoozeUntil(choice, now)
		if until.IsZero() && !woken {
			return pin, errPinnedSnoozeWhen
		}
		pin.SnoozeUntil, pin.UntilWoken, pin.WokeAt = until, woken, time.Time{}
		pin.SettledAt, pin.AutoSettled = time.Time{}, false
	case pinned.MoveWake:
		if !snoozed {
			return pin, errPinnedNotSnoozed
		}
		pin.SnoozeUntil, pin.UntilWoken, pin.WokeAt = time.Time{}, false, now
	default:
		return pin, errPinnedMoveUnknown
	}
	return pin, nil
}

// placeMoved puts k, which the user just moved, in its real place: out
// of the open thread's hold, and in a frozen order where the live order
// puts it.
func (a *App) placeMoved(k pinned.Key, now time.Time) {
	p := &a.pinnedThreads
	if p.held != nil && p.held.Key == k {
		p.held = nil
		if _, ok := p.entries[k]; ok && a.pinnedOpenKey() == k {
			_, list := a.pinnedThreadList()
			p.held = pinned.HoldAt(pinned.Order(list, nil, now, a.pinnedOptions()), k)
		}
	}
	a.placeInFrozen(k, now)
	p.changed()
}

// lastMoveRecord keeps r for Undo under the next move id.
func (a *App) lastMoveRecord(r pinnedMoveRecord) {
	p := &a.pinnedThreads
	p.lastMove++
	r.id = p.lastMove
	p.moves = append(p.moves, r)
	if len(p.moves) > pinnedMovesKept {
		p.moves = p.moves[len(p.moves)-pinnedMovesKept:]
	}
}

// undoPinnedMove takes back the move whose notice had id, when its row
// is still as the move left it: the thread is as it was before, in the
// slot it had (an unpinned thread comes back with what slk knew of it).
// A move out of a group that kept a thread, and that slk knows no thread
// in any more, is refused: the group was ungrouped since, or emptied by
// a later move, and Undo makes no such group again. A group the move
// itself emptied is made again when its row is gone (undoPinnedPlace,
// and below for an unpin).
func (a *App) undoPinnedMove(id int) (tea.Cmd, error) {
	p := &a.pinnedThreads
	i := -1
	for j, r := range p.moves {
		if r.id == id {
			i = j
		}
	}
	if i < 0 || !a.pinnedActive() || p.moves[i].key.Team != p.team {
		return nil, errPinnedUndoGone
	}
	r := p.moves[i]
	if r.group != 0 {
		cmd, err := a.undoPinnedGroupPlace(r) // pinnedthreads_place_fork.go
		if err == nil {
			p.moves = append(p.moves[:i], p.moves[i+1:]...)
		}
		return cmd, err
	}
	if r.move == pinned.MoveClose {
		cmd, err := a.undoUnpinnedClose(r) // unpinnedthreads_fork.go
		if err == nil {
			p.moves = append(p.moves[:i], p.moves[i+1:]...)
		}
		return cmd, err
	}
	e, ok := p.entries[r.key]
	if ok && r.newGroup {
		r.after.ThreadGroup = e.pin.ThreadGroup
	}
	// What slk writes on a pin by itself is no move of his: a title, and
	// the judge's verdict on the thread's newest message.
	if ok != (r.after != pinned.Pin{}) || ok && !samePin(e.pin, withVerdictOf(withTitlesOf(r.after, e.pin), e.pin)) {
		return nil, errPinnedUndoMoved
	}
	if ok && r.before != nil && r.move == pinned.MovePlace {
		if g := r.beforeGroup.ID; g != 0 && !r.emptiedGroup && !a.pinnedGroupHeld(g) { // pinnedthreads_groups_fork.go
			return nil, errPinnedUndoGroupGone
		}
	}
	p.moves = append(p.moves[:i], p.moves[i+1:]...)
	now := a.now()
	var cmd tea.Cmd
	switch {
	case r.before == nil && r.unpinnedBefore != nil:
		// The pin of a thread that was listed without one (his, or the
		// one a start of its session made): it is listed again where it
		// was, and the session it has since stops, as at any unpin.
		delete(p.entries, r.key)
		was := *r.unpinnedBefore
		a.listUnpinned(was.Unpinned, was.title) // unpinnedthreads_fork.go
		cmd = tea.Batch(a.writeUnpinned(r.key, func(s UnpinnedThreadService) error { return s.UndoPinOfUnpinned(was.Unpinned) }),
			a.stopFollowOnUnpin(r.key)) // threadpage_session_fork.go
	case r.before == nil:
		delete(p.entries, r.key)
		a.notePinnedEdit(r.key)
		cmd = tea.Batch(a.pinnedWrite(func(s PinnedThreadService) error { return s.Unpin(r.key) }), a.stopFollowOnUnpin(r.key)) // threadpage_session_fork.go
		p.changed()
	case !ok:
		restored := *r.before
		p.entries[r.key] = &restored
		// An unpin in place listed it without a pin: the pin's write
		// takes it out of that list.
		a.unlistUnpinned(r.key) // unpinnedthreads_fork.go
		cmd = a.savePinned(&restored, restored.pin)
		if r.endedSession {
			cmd = tea.Batch(cmd, a.continueOnUndo(r.key)) // threadpage_sessionlost_fork.go
		}
		if r.emptiedGroup {
			// The save puts the group's id back on the row; the group's
			// own row may be gone since, and this write, queued after
			// the save, makes it again.
			group, at := r.beforeGroup, restored.pin.PlaceAt
			cmd = tea.Batch(cmd, a.pinnedGroupWrite(func(g PinnedThreadGroupService) error {
				return groupGoneSays(g.PlaceThreadBack(r.key, group, at), errPinnedUndoGroupGone) // threadpage_pinnedwrites_fork.go
			}))
		}
	case r.move == pinned.MovePlace:
		cmd = a.undoPinnedPlace(e, r) // pinnedthreads_place_fork.go
	default:
		cmd = a.savePinned(e, r.before.pin)
	}
	a.placeMoved(r.key, now)
	a.publishPinnedHerdr()
	return tea.Batch(cmd, a.armPinnedTimer(), a.pinnedWantedUsers()), nil
}

// seedFromScreen fills a thread just pinned from what slk shows of it:
// the thread panel's read of it, or its root in the conversation, so the
// notice and the row have its title at once.
func (a *App) seedFromScreen(e *pinnedEntry) {
	k := e.pin.Key
	if a.threadPanel.ChannelID() == k.Channel && a.threadPanel.ThreadTS() == k.Thread {
		a.seedPinnedMessages(e, a.threadPanel.ParentMsg(), a.threadPanel.Replies())
		return
	}
	if a.activeChannelID != k.Channel {
		return
	}
	for _, m := range a.messagepane.Messages() {
		if m.TS == k.Thread {
			a.seedPinnedMessages(e, m, nil)
			return
		}
	}
}

// readNewPin reads a thread just pinned, from the cache and then from
// Slack, so its row has its replies and stops reading "Checking".
func (a *App) readNewPin(k pinned.Key) tea.Cmd {
	if !k.HasSlack() { // pinnedthreads_noslack_fork.go
		return nil
	}
	svc := a.pinnedThreads.svc
	return func() tea.Msg {
		th, err := svc.ReadThread(context.Background(), k)
		if err != nil {
			if cached, cerr := svc.CachedThread(k); cerr == nil {
				return pinnedSeededMsg{key: k, thread: cached}
			}
		}
		return PinnedThreadReadMsg{Key: k, Thread: th, Err: err}
	}
}

// pinnedSeededMsg is a thread just pinned as slk's cache has it, when
// Slack could not be read.
type pinnedSeededMsg struct {
	key    pinned.Key
	thread CachedThread
}

// pinnedVersionMoved reads the pins again when another slk sharing the
// cache, or this one, wrote one (v < 0: whatever the version). One read
// runs at a time; a version that moves during it reads once more after.
func (a *App) pinnedVersionMoved(v int64) tea.Cmd {
	p := &a.pinnedThreads
	if !a.pinnedActive() {
		p.missed = max(p.missed, v) // pinnedLoaded reads it
		return nil
	}
	if v >= 0 && v == p.version {
		return nil
	}
	if v >= 0 && p.writes().echoes(p.version, v) {
		p.version = v
		return nil
	}
	if v >= 0 {
		p.version = v
	}
	if p.reloading {
		p.reloadDue = true
		return nil
	}
	p.reloading = true
	svc, team, stamp := p.svc, p.team, p.edits
	known := make(map[pinned.Key]bool, len(p.entries))
	for k := range p.entries {
		known[k] = true
	}
	listed := make(map[pinned.Key]bool, len(p.unpinned))
	for _, t := range p.unpinned {
		listed[t.Key] = true
	}
	return p.writes().enqueue(func() tea.Msg {
		pins, unpinned, listRead, err := readPinsAndUnpinned(svc, team) // unpinnedthreads_fork.go
		m := pinnedReloadedMsg{team: team, stamp: stamp, pins: pins, unpinned: unpinned, unpinnedRead: listRead, err: err, threads: map[pinned.Key]CachedThread{}}
		m.groups, m.groupsListFailed = loadThreadGroups(svc, team)
		for _, pin := range pins {
			if !known[pin.Key] && pin.HasSlack() { // pinnedthreads_noslack_fork.go
				if th, err := svc.CachedThread(pin.Key); err == nil {
					m.threads[pin.Key] = th
				}
			}
		}
		cacheUnpinnedThreads(svc, unpinned, listed, m.threads) // unpinnedthreads_fork.go
		return m
	})
}

// pinnedReloadedMsg is the pins as the store has them, read after the
// change numbered stamp.
type pinnedReloadedMsg struct {
	team    string
	stamp   uint64
	pins    []pinned.Pin
	threads map[pinned.Key]CachedThread
	groups  []pinned.ThreadGroup
	// groupsListFailed says the read of the groups failed: groups is none.
	groupsListFailed bool
	// unpinned is the threads listed without a pin, read with pins in
	// one read (readPinsAndUnpinned, unpinnedthreads_fork.go), and
	// unpinnedRead says the store keeps such a list.
	unpinned     []pinned.Unpinned
	unpinnedRead bool
	err          error
}

// pinnedReloaded takes the store's pins: a thread another slk pinned
// joins, one it unpinned leaves, and one it changed takes the change;
// a thread this slk changed after the read was queued keeps its own,
// and the pins are read once more.
func (a *App) pinnedReloaded(m pinnedReloadedMsg) tea.Cmd {
	p := &a.pinnedThreads
	threads := make([]CachedThread, 0, len(m.threads))
	for _, th := range m.threads {
		threads = append(threads, th)
	}
	if wait := a.waitForPinnedUsers(m, threads...); wait != nil {
		return wait
	}
	p.reloading = false
	if m.team != p.team || !a.pinnedActive() {
		return nil
	}
	var cmds []tea.Cmd
	if m.err != nil {
		debuglog.General("pinned threads: reload %s: %v", m.team, m.err)
	} else {
		now := a.now()
		a.pinnedGroupsReloaded(m.groups, m.groupsListFailed)
		stored := make(map[pinned.Key]pinned.Pin, len(m.pins))
		for _, pin := range m.pins {
			if pin.Team == p.team {
				stored[pin.Key] = pin
			}
		}
		for k := range p.entries {
			if _, ok := stored[k]; !ok && p.editedAt[k] <= m.stamp {
				delete(p.entries, k)
				a.placeInFrozen(k, now)
				p.changed()
				// Another slk unpinned it: its session stops here too.
				cmds = append(cmds, a.stopFollowOnUnpin(k)) // threadpage_session_fork.go
			}
		}
		for k, pin := range stored {
			if p.editedAt[k] > m.stamp {
				continue
			}
			e, ok := p.entries[k]
			switch {
			case !ok:
				e = &pinnedEntry{pin: pin}
				p.entries[k] = e
				if th, ok := m.threads[k]; ok {
					a.seedPinned(e, th, false)
				}
				cmds = append(cmds, a.readNewPin(k))
			case !samePin(e.pin, pin):
				e.pin = pin
			default:
				continue
			}
			a.placeInFrozen(k, now)
			p.changed()
		}
		if m.unpinnedRead {
			a.unpinnedReloaded(m.unpinned, m.threads, m.stamp) // unpinnedthreads_fork.go
		}
		a.publishPinnedHerdr()
	}
	// A read that a change of this slk overtook is made again: it left
	// the changed thread alone, and holds the rest (the groups) as they
	// were before the change, whose own echo reads nothing.
	if p.reloadDue || p.edits > m.stamp {
		p.reloadDue = false
		cmds = append(cmds, a.pinnedVersionMoved(-1))
	}
	return tea.Batch(append(cmds, a.armPinnedTimer())...)
}

// pinnedSeeded lands a just-pinned thread's cached read.
func (a *App) pinnedSeeded(m pinnedSeededMsg) tea.Cmd {
	e := a.pinnedEntryFor(m.key.Team, m.key.Channel, m.key.Thread)
	if e == nil {
		return nil
	}
	if wait := a.waitForPinnedUsers(m, m.thread); wait != nil {
		return wait
	}
	a.seedPinned(e, m.thread, false)
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
	return a.armPinnedTimer()
}
