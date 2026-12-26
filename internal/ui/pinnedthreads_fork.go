package ui

import (
	"sort"
	"strconv"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// Pinned threads in slk (docs/fork.md, "Pinned threads"): the threads
// the user pinned in the active workspace, tracked as the agent thread
// is, with what the user did to each (pinned.Pin) and what Slack says of
// it (pinned.Facts). internal/pinned decides every order and word; this
// file keeps the state it reads. The events that feed it are in
// pinnedthreads_events_fork.go, the user's moves and the store's writes
// in pinnedthreads_moves_fork.go.

// pinnedRecheckWithin is how long the order is held after slk loads the
// pins or its socket comes back while it reads each thread again: a
// thread that is never read must not hold every row still forever.
const pinnedRecheckWithin = 120 * time.Second

// pinnedRecheckEvery is the timer's longest wait: the pins are looked at
// at least this often, so a change no timer was armed for (an
// auto-settle that a later event moved) is done within it.
const pinnedRecheckEvery = time.Hour

// pinnedThreads is App's pinned-thread state (appFork.pinnedThreads).
type pinnedThreads struct {
	svc PinnedThreadService // pinnedthreads_service_fork.go

	// team is the workspace whose pins entries holds: the active one,
	// once its pins have loaded; "" before.
	team    string
	entries map[pinned.Key]*pinnedEntry
	// unpinned is the workspace's threads the sidebar lists without a
	// pin, the one listed last first (unpinnedthreads_fork.go).
	unpinned []unpinnedThread
	groups   []pinned.ThreadGroup // the workspace's thread groups (pinnedthreads_groups_fork.go)
	// groupsListFailed says the last read of the groups failed: groups is
	// none, and a group slk does not know may be there all the same
	// (pinnedGroupLeft).
	groupsListFailed bool
	// version is the store's version the entries were read at.
	version int64
	// gen moves with every change to a pin, a thread or the order:
	// pinnedView's third value.
	gen uint64

	// held is the open thread's slot, kept while slk's thread panel
	// shows it (pinned.HoldAt); viewOpen is the open pinned thread
	// pinnedView last saw, so it notices the panel leaving one.
	held     *pinned.Held
	viewOpen pinned.Key

	// frozen is an order kept while nothing may move: while the socket
	// is down (offline), and after a load or a socket gap until every
	// pinned thread with an agent is read again or holdUntil passes.
	frozen    *pinned.Sidebar
	holdUntil time.Time
	offline   bool
	offlineAt time.Time

	moves     []pinnedMoveRecord // the latest moves, for Undo
	lastMove  int
	edits     uint64                // counts the user's and slk's own changes to pins
	editedAt  map[pinned.Key]uint64 // the edit that last changed each key
	reloading bool                  // a reload of the pins is in flight
	reloadDue bool                  // the version moved again during it
	// missed is the newest version the poll reported while no pins were
	// loaded. The poll reports a version once, so the load that lands
	// reads the pins again when it read them before that version.
	missed int64
	// owed is the Cmds of the writes changePinned queued in the update
	// that is running (pinnedOwed).
	owed []tea.Cmd
	// changeRetryAt is the soonest the timer fires after the write of a
	// change slk made on its own failed, and changeRetry the wait that
	// set it (pinnedChangeFailed).
	changeRetryAt time.Time
	changeRetry   time.Duration

	// failedAsk is a verdict request that just failed and that nobody
	// has asked again: until one does, a track's claim on it is no
	// longer in flight (requestVerdictOnce).
	failedAsk verdictAsk

	// loadErr is the last read of the active workspace's pins, failed,
	// while none has worked; loadRetry the wait before the next
	// (pinnedthreads_loadretry_fork.go).
	loadErr   error
	loadRetry time.Duration

	tickGen uint64    // the armed timer's generation; older ticks are dropped
	tickAt  time.Time // when the armed timer fires, zero when none is
	after   tickFunc

	writer    *pinnedWriter
	herdrSent pinnedHerdrReport

	// users is what the store's user lookup said of each user pinned
	// threads met, looked up off the update loop; wantUsers is the ones
	// met since and not looked up yet (pinnedthreads_users_fork.go).
	users     map[string]pinnedUser
	wantUsers map[string]struct{}

	memo pinnedMemo
}

// pinnedEntry is one pinned thread: the stored pin, what slk read of
// the thread, and its agent's state.
type pinnedEntry struct {
	pin pinned.Pin
	// track reads the thread's agent as the tracked agent thread's is
	// read (agenttrack_fork.go); bot is "" when no bot is in the thread.
	track     agentTrack
	bot       string
	agentName string

	rootTS  string
	rootBy  string
	title   string
	replies []pinnedReply // every reply slk knows, oldest first
	// readThrough is the newest message the user has read (Slack's
	// last_read): a reply after it is unread.
	readThrough string
	checked     bool

	// groupBefore is the group the thread had when the verdict it
	// waits for was asked; verdictAt is when its newest verdict landed;
	// workingSince is when its agent started working.
	groupBefore  pinned.Group
	verdictAt    time.Time
	workingSince time.Time
	// sessionTurnEndAt is when the newest finished turn of its session
	// ended, as this slk saw it end (threadpage_unitstatus_fork.go):
	// the unit's activity counts it. sessionDoneAt is that time while
	// the thread has not been opened since: "Done". Both in memory only.
	sessionTurnEndAt, sessionDoneAt time.Time
}

// pinnedReply is one reply as the unread count reads it: counts says it
// is someone else's or a post of the user's Claude Code, and mention is
// set when it mentions the user.
type pinnedReply struct {
	ts      string
	counts  bool
	mention *pinned.Mention
}

// pinnedMemo is pinnedView's last answer, good while gen holds and until
// due, when a snooze may run out and the order move with the clock.
type pinnedMemo struct {
	gen     uint64
	due     time.Time
	sidebar pinned.Sidebar
	threads map[pinned.Key]pinned.Thread
	valid   bool
}

// changed records a change to the pinned threads: the view moves.
func (p *pinnedThreads) changed() { p.gen++ }

// active says the pinned threads are the active workspace's.
func (a *App) pinnedActive() bool {
	p := &a.pinnedThreads
	return p.svc != nil && p.team != "" && p.team == a.activeTeamID
}

// pinnedEntryFor is the pinned thread of an event tagged teamID ("" is
// the active workspace).
func (a *App) pinnedEntryFor(teamID, channelID, threadTS string) *pinnedEntry {
	if teamID == "" {
		teamID = a.activeTeamID
	}
	if !a.pinnedActive() || teamID != a.pinnedThreads.team {
		return nil
	}
	return a.pinnedThreads.entries[pinned.Key{Team: teamID, Channel: channelID, Thread: threadTS}]
}

// pinnedOpenKey is the pinned thread slk's thread panel shows, if any
// (closing the panel empties it).
func (a *App) pinnedOpenKey() pinned.Key {
	if !a.pinnedActive() {
		return pinned.Key{}
	}
	k := pinned.Key{Team: a.activeTeamID, Channel: a.threadPanel.ChannelID(), Thread: a.threadPanel.ThreadTS()}
	if _, ok := a.pinnedThreads.entries[k]; !ok {
		return pinned.Key{}
	}
	return k
}

// pinnedThreadList is every pinned thread of the active workspace, by
// key, and in key order.
func (a *App) pinnedThreadList() (map[pinned.Key]pinned.Thread, []pinned.Thread) {
	p := &a.pinnedThreads
	if !a.pinnedActive() {
		return nil, nil
	}
	byKey := make(map[pinned.Key]pinned.Thread, len(p.entries))
	list := make([]pinned.Thread, 0, len(p.entries))
	for k, e := range p.entries {
		t := a.pinnedThreadOf(e)
		byKey[k] = t
		list = append(list, t)
	}
	sort.Slice(list, func(i, j int) bool {
		a, b := list[i].Key, list[j].Key
		if a.Channel != b.Channel {
			return a.Channel < b.Channel
		}
		return a.Thread < b.Thread
	})
	return byKey, list
}

// pinnedView is the sidebar's order, every pinned thread of the active
// workspace by key, and a generation that moves with every change to
// either: the page's feeders key on it. It is cheap while nothing
// changed. It also notices what no hook reports: the thread panel
// leaving a pinned thread, which lets its row take its real place, and
// the hold after a load or a socket gap running out.
func (a *App) pinnedView(now time.Time) (pinned.Sidebar, map[pinned.Key]pinned.Thread, uint64) {
	p := &a.pinnedThreads
	if !a.pinnedActive() {
		return pinned.Sidebar{}, nil, p.gen
	}
	a.notePinnedPanel()
	a.endPinnedHold(now, false)
	if m := p.memo; m.valid && m.gen == p.gen && (m.due.IsZero() || now.Before(m.due)) {
		return m.sidebar, m.threads, p.gen
	}
	byKey, list := a.pinnedThreadList()
	s := a.pinnedOrder(list, now)
	p.memo = pinnedMemo{gen: p.gen, due: a.pinnedDue(list, now), sidebar: s, threads: byKey, valid: true}
	return s, byKey, p.gen
}

// pinnedOrder is the order the sidebar draws now: the frozen one while
// rows hold still, else pinned.Order with the open thread held.
func (a *App) pinnedOrder(list []pinned.Thread, now time.Time) pinned.Sidebar {
	p := &a.pinnedThreads
	if p.frozen != nil {
		return *p.frozen
	}
	var held *pinned.Held
	if p.held != nil && p.held.Key == a.pinnedOpenKey() {
		held = p.held
	}
	return pinned.Order(list, held, now, a.pinnedOptions())
}

// pinnedDue is when the order may next move with the clock alone: the
// soonest snooze to run out, or an auto-settle, or the hold's end.
func (a *App) pinnedDue(list []pinned.Thread, now time.Time) time.Time {
	p := &a.pinnedThreads
	due := pinned.NextDue(list, a.pinnedOpenKey(), now)
	if p.frozen != nil && !p.offline && !p.holdUntil.IsZero() && (due.IsZero() || p.holdUntil.Before(due)) {
		due = p.holdUntil
	}
	return due
}

// notePinnedPanel lets the open thread's row go when the thread panel
// no longer shows it.
func (a *App) notePinnedPanel() {
	p := &a.pinnedThreads
	open := a.pinnedOpenKey()
	if open == p.viewOpen {
		return
	}
	p.viewOpen = open
	if p.held != nil && p.held.Key != open {
		p.held = nil
	}
	p.changed()
}

// pinnedThread is k's thread when k is pinned in the active workspace.
func (a *App) pinnedThread(k pinned.Key) (pinned.Thread, bool) {
	if !a.pinnedActive() || k.Team != a.pinnedThreads.team {
		return pinned.Thread{}, false
	}
	e, ok := a.pinnedThreads.entries[k]
	if !ok {
		return pinned.Thread{}, false
	}
	return a.pinnedThreadOf(e), true
}

// pinnedOptions is the picks pinned's rules take (spec section 13).
func (a *App) pinnedOptions() pinned.Options { return pinned.DefaultOptions() }

// pinnedOffline is when the active workspace's socket dropped, while it
// is reconnecting: the sidebar's order is frozen from then.
func (a *App) pinnedOffline() (since time.Time, offline bool) {
	p := &a.pinnedThreads
	return p.offlineAt, p.offline && a.pinnedActive()
}

// freezePinned keeps the order the sidebar shows now until
// endPinnedHold lets it go.
func (a *App) freezePinned(now time.Time) {
	p := &a.pinnedThreads
	if p.frozen != nil {
		return
	}
	// The order as slk knew it: a thread slk has yet to read again sits
	// where its stored state puts it, though its word says "Checking".
	_, list := a.pinnedThreadList()
	for i := range list {
		list[i].Facts.Checked = true
	}
	s := a.pinnedOrder(list, now)
	p.frozen = &s
	p.changed()
}

// endPinnedHold lets a frozen order go once slk is online and has read
// every pinned thread with an agent again, or once the hold ran out
// (or at once with force).
func (a *App) endPinnedHold(now time.Time, force bool) {
	p := &a.pinnedThreads
	if p.frozen == nil || p.offline {
		return
	}
	if !force && now.Before(p.holdUntil) {
		for _, e := range p.entries {
			if e.bot != "" && !e.checked {
				return
			}
		}
	}
	p.frozen = nil
	p.holdUntil = time.Time{}
	p.changed()
}

// placeInFrozen moves k, in a frozen order, to where the live order puts
// it now, or out of it when it is no longer pinned: a move the user made
// takes its place at once, rows held or not.
func (a *App) placeInFrozen(k pinned.Key, now time.Time) {
	p := &a.pinnedThreads
	if p.frozen == nil {
		return
	}
	_, list := a.pinnedThreadList()
	live := pinned.Order(list, nil, now, a.pinnedOptions())
	s := sidebarWithout(*p.frozen, k)
	if h := pinned.HoldAt(live, k); h != nil {
		s = sidebarWith(s, *h)
	}
	p.frozen = &s
	p.changed()
}

// sidebarWithout is s without k.
func sidebarWithout(s pinned.Sidebar, k pinned.Key) pinned.Sidebar {
	drop := func(ks []pinned.Key) []pinned.Key {
		var out []pinned.Key
		for _, x := range ks {
			if x != k {
				out = append(out, x)
			}
		}
		return out
	}
	needs := drop(s.Top[:s.Needs])
	list := drop(s.Top[s.Needs:])
	return pinned.Sidebar{
		Top: append(needs, list...), Needs: len(needs), QuietBelow: drop(s.QuietBelow),
		Working: drop(s.Working), Snoozed: drop(s.Snoozed), Settled: drop(s.Settled),
	}
}

// sidebarWith is s with h's key at h's slot.
func sidebarWith(s pinned.Sidebar, h pinned.Held) pinned.Sidebar {
	insert := func(ks []pinned.Key, i int) []pinned.Key {
		i = min(max(i, 0), len(ks))
		return append(ks[:i:i], append([]pinned.Key{h.Key}, ks[i:]...)...)
	}
	needs := append([]pinned.Key(nil), s.Top[:s.Needs]...)
	list := append([]pinned.Key(nil), s.Top[s.Needs:]...)
	switch {
	case h.Group == pinned.Needs:
		needs = insert(needs, h.Index)
	case h.Group == pinned.Working:
		s.Working = insert(s.Working, h.Index)
	case h.Group == pinned.Snoozed:
		s.Snoozed = insert(s.Snoozed, h.Index)
	case h.Group == pinned.Settled:
		s.Settled = insert(s.Settled, h.Index)
	case h.Quiet:
		s.QuietBelow = insert(s.QuietBelow, h.Index)
	default:
		list = insert(list, h.Index)
	}
	s.Top, s.Needs = append(needs, list...), len(needs)
	return s
}

// notePinnedConnection freezes the order while the active workspace's
// socket is down, and when it comes back holds it until slk has read
// each pinned thread with an agent again, which a gap makes stale: it
// answers with that round of reads.
func (a *App) notePinnedConnection(teamID string, state statusbar.ConnectionState) tea.Cmd {
	p := &a.pinnedThreads
	if teamID == "" {
		teamID = a.activeTeamID
	}
	if !a.pinnedActive() || teamID != p.team {
		return nil
	}
	now := a.now()
	switch state {
	case statusbar.StateReconnecting, statusbar.StateDisconnected:
		if p.offline {
			return nil
		}
		a.freezePinned(now)
		p.offline, p.offlineAt = true, now
		p.changed()
	case statusbar.StateConnected:
		if !p.offline {
			return nil
		}
		p.offline, p.offlineAt = false, time.Time{}
		for _, e := range p.entries {
			e.checked = false
		}
		p.holdUntil = now.Add(pinnedRecheckWithin)
		p.changed()
		return tea.Batch(a.readPinnedThreads(), a.armPinnedTimer())
	}
	return nil
}

// pinnedWorkspaceActive starts reading the active workspace's pins when
// it becomes active, at start and on a switch; another workspace's are
// dropped (only the active workspace's threads are pinned threads).
func (a *App) pinnedWorkspaceActive() tea.Cmd {
	p := &a.pinnedThreads
	if p.svc == nil || a.activeTeamID == "" || p.team == a.activeTeamID {
		return nil
	}
	*p = pinnedThreads{svc: p.svc, after: p.after, gen: p.gen + 1, tickGen: p.tickGen + 1, writer: p.writer}
	return a.loadPinnedThreads(a.activeTeamID)
}

// pinnedTickMsg is the pinned threads' timer: a snooze that runs out, an
// auto-settle, the end of a hold, or the hourly look.
type pinnedTickMsg struct{ gen uint64 }

// armPinnedTimer arms the one timer at the soonest of those, unless one
// is armed for that time already.
func (a *App) armPinnedTimer() tea.Cmd {
	p := &a.pinnedThreads
	if !a.pinnedActive() {
		return nil
	}
	now := a.now()
	_, list := a.pinnedThreadList()
	at := now.Add(pinnedRecheckEvery)
	if due := a.pinnedDue(list, now); !due.IsZero() && due.Before(at) {
		at = due
	}
	if at.Before(p.changeRetryAt) {
		at = p.changeRetryAt // pinnedChangeFailed, pinnedthreads_moves_fork.go
	}
	if !p.tickAt.IsZero() && !at.Before(p.tickAt) {
		return nil
	}
	p.tickGen++
	p.tickAt = at
	gen := p.tickGen
	return p.after.Tick(max(at.Sub(now), 0), func(time.Time) tea.Msg { return pinnedTickMsg{gen: gen} })
}

// pinnedTick does what the clock made due: a snooze that ran out wakes
// its thread, which reads "Woke" from the time it was due; a thread
// quiet for seven days settles; a hold that ran out lets go.
func (a *App) pinnedTick(m pinnedTickMsg) tea.Cmd {
	p := &a.pinnedThreads
	if m.gen != p.tickGen || !a.pinnedActive() {
		return nil
	}
	p.tickAt = time.Time{}
	now := a.now()
	open := a.pinnedOpenKey()
	for _, k := range a.pinnedKeys() {
		e := p.entries[k]
		pin := e.pin
		if !pin.UntilWoken && !pin.SnoozeUntil.IsZero() && !now.Before(pin.SnoozeUntil) {
			pin.WokeAt, pin.SnoozeUntil = pin.SnoozeUntil, time.Time{}
		} else if pinned.AutoSettleDue(a.pinnedThreadOf(e), k == open, now) {
			pin.SettledAt, pin.AutoSettled = now, true
		} else {
			continue
		}
		a.changePinned(e, pin)
	}
	a.endPinnedHold(now, false)
	a.publishPinnedHerdr()
	return a.armPinnedTimer()
}

// pinnedKeys is every pinned key, in key order, so changes go to the
// store in an order a test can read.
func (a *App) pinnedKeys() []pinned.Key {
	keys := make([]pinned.Key, 0, len(a.pinnedThreads.entries))
	for k := range a.pinnedThreads.entries {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].Channel != keys[j].Channel {
			return keys[i].Channel < keys[j].Channel
		}
		return keys[i].Thread < keys[j].Thread
	})
	return keys
}

// reducePinnedThreads takes the messages that feed pinned threads, and
// looks up the users they met along the way.
var reducePinnedThreads reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	cmd, ok := reducePinnedMsg(a, msg)
	if !ok {
		cmd, ok = reducePinnedTitleMsg(a, msg) // pinnedthreads_titles_fork.go
	}
	if !ok {
		return nil, false
	}
	return tea.Batch(cmd, a.pinnedWantedUsers(),
		a.askPinnedTitle()), true // pinnedthreads_titles_fork.go
}

func reducePinnedMsg(a *App, msg tea.Msg) (tea.Cmd, bool) {
	switch m := msg.(type) {
	case pinnedUsersMsg:
		return a.pinnedUsersLooked(m), true
	case PinnedThreadsLoadedMsg:
		return a.pinnedLoaded(m), true
	case PinnedThreadReadMsg:
		return a.pinnedRead(m), true
	case PinnedVersionMsg:
		return tea.Batch(a.pinnedVersionMoved(m.Version), a.rereadChoices(), a.readSessionRecords()), true // rereadChoices: threadpage_sessionoptions_fork.go; readSessionRecords: threadpage_sessionrecord_fork.go
	case pinnedReloadedMsg:
		return a.pinnedReloaded(m), true
	case pinnedSeededMsg:
		return a.pinnedSeeded(m), true
	case pinnedTickMsg:
		return a.pinnedTick(m), true
	case pinnedLoadRetryMsg:
		return a.pinnedLoadRetry(m), true // pinnedthreads_loadretry_fork.go
	case pinnedWroteMsg:
		a.threadPage.pinnedWriteEnded(m.action, nil) // threadpage_pinnedwrites_fork.go
		return nil, true
	case pinnedWriteFailedMsg:
		a.threadPage.pinnedWriteEnded(m.action, m.err)
		return tea.Batch(toastWithClear(a, pinnedWriteFailure(m.err), 4*time.Second),
			a.pinnedVersionMoved(-1)), true
	case pinnedChangeFailedMsg:
		return a.pinnedChangeFailed(), true // pinnedthreads_moves_fork.go
	}
	return nil, false
}

// pinnedLoaded seeds the active workspace's pins from slk's cache, and
// holds their order as the cache gives it while slk reads each thread
// again (pinnedRecheckWithin).
func (a *App) pinnedLoaded(m PinnedThreadsLoadedMsg) tea.Cmd {
	p := &a.pinnedThreads
	if p.svc == nil || m.Team != a.activeTeamID {
		return nil
	}
	if m.Err != nil {
		return a.pinnedLoadFailed(m) // pinnedthreads_loadretry_fork.go
	}
	threads := make([]CachedThread, 0, len(m.Threads))
	for _, th := range m.Threads {
		threads = append(threads, th)
	}
	if wait := a.waitForPinnedUsers(m, threads...); wait != nil {
		return wait
	}
	p.team, p.version, p.groups, p.groupsListFailed = m.Team, m.Version, m.Groups, m.GroupsListFailed
	missed := p.missed
	p.missed = 0
	p.loadErr, p.loadRetry = nil, 0
	p.entries = make(map[pinned.Key]*pinnedEntry, len(m.Pins))
	for _, pin := range m.Pins {
		if pin.Team != m.Team {
			continue
		}
		e := &pinnedEntry{pin: pin}
		p.entries[pin.Key] = e
		if th, ok := m.Threads[pin.Key]; ok {
			a.seedPinned(e, th, false)
		}
	}
	a.unpinnedLoaded(m.Unpinned, m.Threads) // unpinnedthreads_fork.go
	p.held, p.viewOpen, p.frozen = nil, pinned.Key{}, nil
	now := a.now()
	if k := a.pinnedOpenKey(); k != (pinned.Key{}) {
		a.holdPinned(k, now)
	}
	a.freezePinned(now)
	p.holdUntil = now.Add(pinnedRecheckWithin)
	a.endPinnedHold(now, false)
	p.changed()
	a.publishPinnedHerdr()
	var reread tea.Cmd
	if missed > m.Version {
		reread = a.pinnedVersionMoved(missed)
	}
	return tea.Batch(a.armPinnedTimer(), a.readPinnedThreads(), a.readSessionRecords(), reread) // readSessionRecords: threadpage_sessionrecord_fork.go
}

// pinnedRead lands one read of a pinned thread from Slack: the thread is
// what Slack says, and no longer "Checking". A read that failed (a 429
// after the round's tries, or any other error) also ends "Checking": the
// row shows what slk knew from its cache and the events since, as it
// would have with no read at all, rather than "Checking" until the next
// round, which may be hours away.
func (a *App) pinnedRead(m PinnedThreadReadMsg) tea.Cmd {
	e := a.pinnedEntryFor(m.Key.Team, m.Key.Channel, m.Key.Thread)
	if e == nil {
		return nil
	}
	if m.Err != nil {
		debuglog.General("pinned threads: read %s/%s: %v", m.Key.Channel, m.Key.Thread, m.Err)
		e.checked = true
		a.pinnedThreads.changed()
		a.endPinnedHold(a.now(), false)
		a.publishPinnedHerdr()
		return nil
	}
	if wait := a.waitForPinnedUsers(m, m.Thread); wait != nil {
		return wait
	}
	a.seedPinned(e, m.Thread, true)
	a.pinnedThreads.changed()
	a.endPinnedHold(a.now(), false)
	a.publishPinnedHerdr()
	return a.armPinnedTimer()
}

// pinnedTSTime is a Slack timestamp's time, zero when it is not one.
func pinnedTSTime(ts string) time.Time {
	sec, frac, _ := strings.Cut(ts, ".")
	s, err := strconv.ParseInt(sec, 10, 64)
	if err != nil || ts == "" {
		return time.Time{}
	}
	var us int64
	if frac != "" {
		frac = (frac + "000000")[:6]
		us, _ = strconv.ParseInt(frac, 10, 64)
	}
	return time.Unix(s, us*1000)
}

// pinnedThreadOf is e as internal/pinned reads it.
func (a *App) pinnedThreadOf(e *pinnedEntry) pinned.Thread {
	if !e.pin.HasSlack() {
		return a.withGroupPlace(a.noSlackThreadOf(e)) // pinnedthreads_noslack_fork.go, pinnedthreads_place_fork.go
	}
	judge := a.agentSidebar.requestVerdict != nil
	f := pinned.Facts{
		Checked:     e.checked,
		Title:       pinned.TitleOf(e.pin, e.title), // titles.go
		Root:        e.title,
		AgentName:   e.agentName,
		VerdictAt:   e.verdictAt,
		GroupBefore: e.groupBefore,
	}
	f.ChannelName, f.ChannelKind = a.pinnedChannel(e.pin.Channel)
	newest := e.rootTS
	for _, r := range e.replies {
		newest = max(newest, r.ts)
		if r.ts <= e.readThrough || !r.counts {
			continue
		}
		f.Unread++
		if f.Mention == nil && r.mention != nil {
			mention := *r.mention
			f.Mention = &mention
		}
	}
	last := e.track.lastMsg
	if e.bot != "" {
		state := e.track.effectiveState(judge)
		f.Agent = pinned.AgentState(state)
		if state == AgentWorking {
			f.AgentSince = e.workingSince
		}
		if a.pinnedAwaitsVerdict(e) {
			f.VerdictPending, f.PendingAt = true, pinnedTSTime(last.ts)
		}
		if state == AgentBlocked && !f.VerdictPending {
			f.AgentAsk, f.AgentAskAt = a.flattenWith(a.pinnedUserInfo, last.text), pinnedTSTime(last.ts)
		}
		// "Done": the agent's side spoke last, it is idle, and the user
		// has not read it.
		if state == AgentIdle && !last.human && last.ts > e.readThrough {
			f.AgentDoneAt = pinnedTSTime(last.ts)
		}
	}
	// The newest message by anyone, leaving out one that waits for its
	// verdict: that one moves the row when its verdict lands.
	if f.VerdictPending && newest == last.ts {
		newest = e.rootTS
		for _, r := range e.replies {
			if r.ts != last.ts {
				newest = max(newest, r.ts)
			}
		}
	}
	f.NewestAt = pinnedTSTime(newest)
	return a.withGroupPlace(pinned.Thread{Pin: a.pinnedKnownGroup(e.pin), Facts: f, Session: a.unitSession(e)}) // threadpage_unitstatus_fork.go
}

// pinnedChannel is a conversation's name and kind as slk's sidebar has
// them.
func (a *App) pinnedChannel(id string) (string, pinned.ChannelKind) {
	name := a.channelNames[id]
	item, ok := a.sidebarItem(id)
	if !ok {
		if name == "" {
			name = id
		}
		return name, pinned.Public
	}
	if name == "" {
		name = item.Name
	}
	switch item.Type {
	case "private":
		return name, pinned.Private
	case "dm", "group_dm", "app":
		return item.Name, pinned.Direct
	}
	return name, pinned.Public
}

// pinnedSide is e's agent.
func (a *App) pinnedSide(e *pinnedEntry) agentSide {
	return agentSide{bot: e.bot, userInfo: a.pinnedUserInfo}
}

// seedPinned reads e's thread from what the cache or Slack has of it:
// its agent, its title, its replies and what the user has read. read
// says Slack answered just now, so the thread is no longer "Checking".
func (a *App) seedPinned(e *pinnedEntry, th CachedThread, read bool) {
	root := th.Root
	if root.TS == "" {
		root.TS = e.pin.Thread
	}
	replies := make([]messages.MessageItem, 0, len(th.Replies))
	for _, r := range th.Replies {
		if r.TS != root.TS && !r.Ephemeral {
			replies = append(replies, r)
		}
	}
	sort.SliceStable(replies, func(i, j int) bool { return replies[i].TS < replies[j].TS })
	a.seedPinnedMessages(e, root, replies)
	// Slack's read state. A read keeps a newer mark this slk already
	// took (the read events move it both ways). A thread with no read
	// state at all (one the user never followed) counts as read: slk
	// cannot tell what is new in it.
	switch {
	case th.LastRead == "":
		if e.readThrough == "" {
			e.readThrough = root.TS
			if n := len(replies); n > 0 {
				e.readThrough = replies[n-1].TS
			}
		}
	case read:
		e.readThrough = max(e.readThrough, th.LastRead)
	default:
		e.readThrough = th.LastRead
	}
	if read {
		e.checked = true
	}
}

// seedPinnedMessages is seedPinned's read of the messages, also what the
// thread panel's read of a pinned thread gives (notePinnedOpen).
func (a *App) seedPinnedMessages(e *pinnedEntry, root messages.MessageItem, replies []messages.MessageItem) {
	if e.bot == "" {
		e.bot, e.agentName, _ = threadBotWith(a.pinnedUserInfo, root, replies)
	}
	e.rootTS, e.rootBy = root.TS, root.UserID
	if root.Text != "" || e.title == "" {
		e.title = a.flattenWith(a.pinnedUserInfo, root.Text)
	}
	e.replies = nil
	for _, r := range replies {
		e.replies = append(e.replies, a.pinnedReplyOf(r))
	}
	if e.bot == "" {
		return
	}
	judge := a.agentSidebar.requestVerdict != nil
	prev := e.track.effectiveState(judge)
	held := e.track.derivedState(judge)
	e.track.snapshot(a.pinnedSide(e), append([]messages.MessageItem{root}, replies...))
	if k := workingJudgeKey(e.track.lastMsg); e.pin.VerdictKey == k && e.pin.VerdictState != "" {
		e.track.workingJudge.judgedKey, e.track.workingJudge.state = k, AgentState(e.pin.VerdictState)
	}
	a.judgePinned(e, held)
	a.notePinnedWorking(e, prev)
}
