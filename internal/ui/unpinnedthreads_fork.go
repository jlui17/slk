package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Unpinned threads (docs/fork.md, "Open threads show in the sidebar"):
// a thread he opens in the page's thread view is listed in the sidebar
// without a pin, until he closes it or five newer ones push it out. It
// has a row and a title, and nothing else a pinned thread has: slk
// reads no agent in it, asks no verdict of it, and it is in no order,
// shelf or group.
//
// It has no Claude Code session either: a session needs a pin (docs/
// fork.md, "A session needs a pin"). A start or a continue on a listed
// thread pins it first (pinForSession), an unpin stops the session
// whether or not the thread stays listed, and nothing here stops or
// keeps one: the welcome and the pins' poll treat a listed thread as
// any thread that is not pinned.
//
// The list is the store's (unpinned_threads), written through the pins'
// writer and read again with the pins when their version moves, so every
// slk on the cache shows the same list.

// UnpinnedThreadService is the store of the threads listed without a
// pin. cmd/slk's pinnedThreadService implements it beside
// PinnedThreadService; a service that does not lists none, and every
// action on one is refused. Every method may block. Each write moves the
// pins' version.
type UnpinnedThreadService interface {
	// PinsAndUnpinned is team's pins (PinnedThreadService.Pins) and its
	// threads listed without one, the one listed last first, both as one
	// write left them: a thread another slk moves from one to the other
	// meanwhile is in one of the two.
	PinsAndUnpinned(team string) ([]pinned.Pin, []pinned.Unpinned, error)
	// ShowUnpinned lists u's thread, which he opened, or keeps one
	// listed where it is with u's OpenedAt; a pinned thread is left as
	// it is. The store keeps pinned.UnpinnedKept: with one more, the one
	// opened longest ago goes.
	ShowUnpinned(u pinned.Unpinned) error
	// PutUnpinnedBack is the Undo of a close: u is listed again where it
	// was, and no other thread goes.
	PutUnpinnedBack(u pinned.Unpinned) error
	// CloseUnpinned takes k out of the list, and nothing else.
	CloseUnpinned(k pinned.Key) error
	// UnpinInPlace unpins u's thread and lists it as u has it in the
	// same write, as ShowUnpinned lists one; its session's record is
	// written as an unpin writes it.
	UnpinInPlace(u pinned.Unpinned) error
	// UndoPinOfUnpinned is the Undo of a pin of a thread that was
	// listed: UnpinInPlace with u where it was, and no other thread goes.
	UndoPinOfUnpinned(u pinned.Unpinned) error
}

// unpinnedThread is one thread listed without a pin: where it is in the
// list, and its root as one line, "" until slk has read it.
type unpinnedThread struct {
	pinned.Unpinned
	title string
}

// unpinnedService is the store's list, nil when it keeps none.
func (a *App) unpinnedService() UnpinnedThreadService {
	u, _ := a.pinnedThreads.svc.(UnpinnedThreadService)
	return u
}

// readPinsAndUnpinned is team's pins and its threads listed without
// one, read off the update loop in the store's one read of both
// (PinsAndUnpinned), so slk never shows a thread another slk is pinning
// in neither. listRead is false for a store that keeps no list: its
// pins alone are read, and the list slk shows stays as it is. A read
// that failed answers err and nothing, and its caller changes nothing.
func readPinsAndUnpinned(svc PinnedThreadService, team string) (pins []pinned.Pin, list []pinned.Unpinned, listRead bool, err error) {
	u, has := svc.(UnpinnedThreadService)
	if !has {
		pins, err = svc.Pins(team)
		return pins, nil, false, err
	}
	if pins, list, err = u.PinsAndUnpinned(team); err != nil {
		debuglog.General("pinned threads: pins and unpinned threads of %s: %v", team, err)
		return nil, nil, false, err
	}
	return pins, list, true, nil
}

// cacheUnpinnedThreads puts the cached thread of each of list not in
// known in threads, read off the update loop: its root is its row's
// title.
func cacheUnpinnedThreads(svc PinnedThreadService, list []pinned.Unpinned, known map[pinned.Key]bool, threads map[pinned.Key]CachedThread) {
	for _, t := range list {
		if known[t.Key] {
			continue
		}
		if th, err := svc.CachedThread(t.Key); err == nil {
			threads[t.Key] = th
		}
	}
}

// unpinnedIndex is where k is in the list, -1 when it is not listed.
func (a *App) unpinnedIndex(k pinned.Key) int {
	if !a.pinnedActive() || k.Team != a.pinnedThreads.team {
		return -1
	}
	return slices.IndexFunc(a.pinnedThreads.unpinned, func(t unpinnedThread) bool { return t.Key == k })
}

// inSidebar says k has a row in the active workspace's sidebar: it is
// pinned, or listed without a pin.
func (a *App) inSidebar(k pinned.Key) bool {
	if _, ok := a.pinnedThread(k); ok {
		return true
	}
	return a.unpinnedIndex(k) >= 0
}

// refuseSidebarTarget says why slk will not act on t as a thread of the
// sidebar, or "": t is pinned in the active workspace or listed there
// without a pin.
func (a *App) refuseSidebarTarget(t gui.Target) string {
	if why := a.refuseWorkspaceTarget(t); why != "" {
		return why
	}
	if !a.inSidebar(pinnedKeyOf(t)) {
		return "That thread is not in your sidebar, so nothing was done."
	}
	return ""
}

// refuseSidebarSlackTarget is refuseSidebarTarget for an action that
// reads Slack by the thread's key (refusePinnedSlackTarget).
func (a *App) refuseSidebarSlackTarget(t gui.Target) string {
	if why := a.refuseSidebarTarget(t); why != "" {
		return why
	}
	if !pinnedKeyOf(t).HasSlack() {
		return "That thread has no Slack thread, so nothing was done."
	}
	return ""
}

// listUnpinned puts u in the list where its ListedAt puts it, the one
// listed last first, with title; one listed already takes u.
func (a *App) listUnpinned(u pinned.Unpinned, title string) {
	p := &a.pinnedThreads
	if i := a.unpinnedIndex(u.Key); i >= 0 {
		p.unpinned[i].Unpinned = u
		if title != "" {
			p.unpinned[i].title = title
		}
	} else {
		p.unpinned = append(p.unpinned, unpinnedThread{Unpinned: u, title: title})
	}
	slices.SortStableFunc(p.unpinned, func(x, y unpinnedThread) int {
		if c := y.ListedAt.Compare(x.ListedAt); c != 0 {
			return c
		}
		if x.Channel != y.Channel {
			return cmpStrings(x.Channel, y.Channel)
		}
		return cmpStrings(x.Thread, y.Thread)
	})
	p.changed()
}

func cmpStrings(x, y string) int {
	switch {
	case x < y:
		return -1
	case x > y:
		return 1
	}
	return 0
}

// unlistUnpinned takes k out of the list slk shows, and answers what it
// was listed as; ok is false when it was not listed.
func (a *App) unlistUnpinned(k pinned.Key) (was unpinnedThread, ok bool) {
	p := &a.pinnedThreads
	i := a.unpinnedIndex(k)
	if i < 0 {
		return unpinnedThread{}, false
	}
	was = p.unpinned[i]
	p.unpinned = slices.Delete(p.unpinned, i, i+1)
	p.changed()
	return was, true
}

// rootLine is th's root as the one line a row shows.
func (a *App) rootLine(th CachedThread) string {
	return a.flattenWith(a.pinnedUserInfo, th.Root.Text)
}

// screenRootLine is k's root as one line when slk's thread panel shows
// k, else "".
func (a *App) screenRootLine(k pinned.Key) string {
	if a.threadPanel.ChannelID() != k.Channel || a.threadPanel.ThreadTS() != k.Thread {
		return ""
	}
	return a.flattenWith(a.pinnedUserInfo, a.threadPanel.ParentMsg().Text)
}

// unpinnedLoaded takes the list a load of the workspace's pins read.
func (a *App) unpinnedLoaded(list []pinned.Unpinned, threads map[pinned.Key]CachedThread) {
	p := &a.pinnedThreads
	p.unpinned = nil
	for _, u := range list {
		if u.Team == p.team {
			a.listUnpinned(u, a.rootLine(threads[u.Key]))
		}
	}
}

// unpinnedReloaded takes the list a read of the store found after the
// change numbered stamp: a thread another slk listed joins and one it
// closed or pinned leaves; a thread this slk changed after the read was
// queued keeps its own (pinnedReloaded reads once more). It stops no
// session: a listed thread has none.
func (a *App) unpinnedReloaded(list []pinned.Unpinned, threads map[pinned.Key]CachedThread, stamp uint64) {
	p := &a.pinnedThreads
	stored := make(map[pinned.Key]pinned.Unpinned, len(list))
	for _, u := range list {
		if u.Team == p.team {
			stored[u.Key] = u
		}
	}
	for _, t := range slices.Clone(p.unpinned) {
		if _, ok := stored[t.Key]; ok || p.editedAt[t.Key] > stamp {
			continue
		}
		a.unlistUnpinned(t.Key)
	}
	for k, u := range stored {
		if p.editedAt[k] > stamp {
			continue
		}
		if _, pinnedNow := p.entries[k]; pinnedNow {
			continue
		}
		i := a.unpinnedIndex(k)
		if i >= 0 && p.unpinned[i].Unpinned == u {
			continue
		}
		title := ""
		if th, ok := threads[k]; ok {
			title = a.rootLine(th)
		}
		a.listUnpinned(u, title)
	}
}

// showUnpinnedThread lists k, which the page's thread view shows and
// which is not pinned, or keeps it where it is listed, opened now, and
// queues the write. With one more than the list keeps, the store says
// which went: slk reads the list again after the write.
func (a *App) showUnpinnedThread(k pinned.Key) tea.Cmd {
	p := &a.pinnedThreads
	now := a.now()
	u := pinned.Unpinned{Key: k, ListedAt: now, OpenedAt: now}
	if i := a.unpinnedIndex(k); i >= 0 {
		u.ListedAt = p.unpinned[i].ListedAt
	}
	a.listUnpinned(u, a.screenRootLine(k))
	return a.writeUnpinned(k, func(s UnpinnedThreadService) error { return s.ShowUnpinned(u) })
}

// writeUnpinned queues a write of his to the list, which changed k, as
// pinnedWrite queues one to the pins.
func (a *App) writeUnpinned(k pinned.Key, write func(UnpinnedThreadService) error) tea.Cmd {
	p := &a.pinnedThreads
	a.notePinnedEdit(k)
	cmd := a.pinnedWrite(func(s PinnedThreadService) error { return write(s.(UnpinnedThreadService)) })
	if len(p.unpinned) > pinned.UnpinnedKept {
		cmd = tea.Batch(cmd, a.pinnedVersionMoved(-1))
	}
	return cmd
}

// unpinnedThreadOf is t as internal/pinned reads a thread, for a
// notice's title and the open thread's Claude Code control. Its session
// is one that ended (the unpin that listed it stopped it), or none.
func (a *App) unpinnedThreadOf(t unpinnedThread) pinned.Thread {
	return pinned.Thread{
		Pin:     pinned.Pin{Key: t.Key},
		Facts:   pinned.Facts{Checked: true, Title: a.unpinnedTitle(t), Root: t.title},
		Session: a.followSession(t.Key),
	}
}

// unpinnedTitle is the title t's row shows: its root's line, read from
// the thread panel while that shows it, and where it is while slk has
// read nothing of it.
func (a *App) unpinnedTitle(t unpinnedThread) string {
	if line := a.screenRootLine(t.Key); line != "" {
		return line
	}
	if t.title != "" {
		return t.title
	}
	name, _ := a.pinnedChannel(t.Channel)
	return "Thread in " + name
}

// unpinnedRows is the sidebar's rows of the threads listed without a
// pin.
func (a *App) unpinnedRows() []gui.UnpinnedRow {
	p := &a.pinnedThreads
	rows := make([]gui.UnpinnedRow, 0, len(p.unpinned))
	for _, t := range p.unpinned {
		name, kind := a.pinnedChannel(t.Channel)
		rows = append(rows, gui.UnpinnedRow{Key: t.Key, Glyph: pinnedGlyph(kind), Where: name, Title: a.unpinnedTitle(t)})
	}
	return rows
}

// pageShowThreadFull is the page's thread view taking the thread slk
// shows (t in the Slack view): one that is not pinned is listed in the
// sidebar without a pin, and one listed already keeps its row's place
// and is opened now, which the list's five count by. A pinned thread
// has its row already.
func (a *App) pageShowThreadFull(act gui.Action) (tea.Cmd, pageOutcome) {
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	k := pinnedKeyOf(act.Target)
	switch {
	case !a.pinnedActive():
		return nil, refused(pinnedRefusal(a.pinnedNotLoaded())) // pinnedthreads_loadretry_fork.go
	case a.unpinnedService() == nil:
		return nil, refused(pinnedRefusal(errPinnedNoService))
	}
	if _, ok := a.pinnedThread(k); ok {
		return nil, done
	}
	return a.showUnpinnedThread(k), done
}

// pageCloseUnpinnedThread takes a thread listed without a pin out of
// the sidebar (its row's Close thread, and q on the thread, which the
// page sends beside close-thread): its row goes, the notice says so and
// offers Undo, and nothing else changes. It leaves slk's thread panel as
// it is: closing the thread is close-thread's.
func (a *App) pageCloseUnpinnedThread(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	i := a.unpinnedIndex(k)
	if i < 0 {
		// Not listed (the page's q came before slk listed it, or
		// another slk closed it): nothing is left to take out.
		return nil, done
	}
	t := a.pinnedThreads.unpinned[i]
	a.unlistUnpinned(k)
	a.lastMoveRecord(pinnedMoveRecord{move: pinned.MoveClose, key: k, unpinnedBefore: &t})
	what, title := pinned.Notice(pinned.MoveClose, a.unpinnedThreadOf(t), pinned.List, a.now())
	a.showPinnedNotice(gui.PinnedNotice{ID: a.pinnedThreads.lastMove, What: what, Title: title, Ring: gui.PinnedKey(k), Undo: true})
	return a.writeUnpinned(k, func(s UnpinnedThreadService) error { return s.CloseUnpinned(k) }), done
}

// undoUnpinnedClose takes back the close r: the thread is listed again
// where it was, unless it is in the sidebar already (he opened it again,
// or pinned it). No other thread goes for it: the list may hold one more
// than it keeps until he opens the next.
func (a *App) undoUnpinnedClose(r pinnedMoveRecord) (tea.Cmd, error) {
	if a.inSidebar(r.key) {
		return nil, errPinnedUndoMoved
	}
	if a.unpinnedService() == nil {
		return nil, errPinnedNoService
	}
	was := *r.unpinnedBefore
	a.listUnpinned(was.Unpinned, was.title)
	return a.writeUnpinned(r.key, func(s UnpinnedThreadService) error { return s.PutUnpinnedBack(was.Unpinned) }), nil
}
