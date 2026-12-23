package ui

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"slices"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// What the check of two slks found (pinnedthreads_twoslks_fork_test.go),
// each as its shortest order of steps, on two real Apps that each hold
// their own handle of one cache file.

// cachePinnedService is the pinned service over one handle of a cache:
// each method one call of the cache's, as cmd/slk's pinnedThreadService
// makes them. It reads no thread.
type cachePinnedService struct {
	db *cache.DB
	// afterWrite runs once, after the next SavePin or ChangePin: another
	// slk's write that lands before the job that wrote goes on.
	afterWrite func()
}

func (s *cachePinnedService) Pins(team string) ([]pinned.Pin, error) { return s.db.PinnedThreads(team) }
func (s *cachePinnedService) SavePin(p pinned.Pin) error {
	defer s.wrote()
	return s.db.SavePinnedThread(p)
}
func (s *cachePinnedService) ChangePin(was, now pinned.Pin) error {
	defer s.wrote()
	return s.db.ChangePinnedThread(was, now)
}
func (s *cachePinnedService) wrote() {
	if after := s.afterWrite; after != nil {
		s.afterWrite = nil
		after()
	}
}
func (s *cachePinnedService) Unpin(k pinned.Key) error {
	return s.db.UnpinThread(k.Team, k.Channel, k.Thread)
}
func (s *cachePinnedService) Version() (int64, error) { return s.db.PinnedThreadsVersion() }
func (s *cachePinnedService) OwnVersion() int64       { return s.db.PinnedThreadsOwnVersion() }
func (s *cachePinnedService) CachedThread(pinned.Key) (CachedThread, error) {
	return CachedThread{}, nil
}
func (s *cachePinnedService) ReadThread(context.Context, pinned.Key) (CachedThread, error) {
	return CachedThread{}, nil
}
func (s *cachePinnedService) Member(string, string) bool           { return true }
func (s *cachePinnedService) UserInfo(string) (string, bool, bool) { return "", false, false }
func (s *cachePinnedService) ThreadGroups(team string) ([]pinned.ThreadGroup, error) {
	return s.db.PinnedThreadGroups(team)
}
func (s *cachePinnedService) PlaceThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	return s.db.PlacePinnedThread(k, group, at, room...)
}
func (s *cachePinnedService) PlaceThreadBack(k pinned.Key, group pinned.ThreadGroup, at time.Time, room ...pinned.Place) error {
	return s.db.PlacePinnedThreadBack(k, group, at, time.Now(), room...)
}
func (s *cachePinnedService) PlaceThreadGroup(team string, group int64, at time.Time, room ...pinned.Place) error {
	return s.db.PlacePinnedThreadGroup(team, group, at, room...)
}
func (s *cachePinnedService) NewThreadGroup(k pinned.Key, name string) error {
	_, err := s.db.NewPinnedThreadGroup(k, name, time.Now())
	return err
}
func (s *cachePinnedService) EditThreadGroup(g pinned.ThreadGroup) error {
	return s.db.EditPinnedThreadGroup(g)
}
func (s *cachePinnedService) Ungroup(team string, group int64) error {
	return s.db.UngroupPinnedThreads(team, group)
}

// slkOnCache is one slk: an App and its own handle of the cache.
type slkOnCache struct {
	t    *testing.T
	path string // the cache file
	app  *App
	svc  *cachePinnedService
}

// twoSlksOnOneCache is two slks on one cache file that holds pins, each
// with the pins loaded.
func twoSlksOnOneCache(t *testing.T, pins ...pinned.Pin) (one, two *slkOnCache) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "cache.db")
	slks := make([]*slkOnCache, 2)
	for i := range slks {
		slks[i] = newSlkOnCache(t, path)
		if i == 0 {
			for _, p := range pins {
				if err := slks[i].svc.db.SavePinnedThread(p); err != nil {
					t.Fatal(err)
				}
			}
		}
		slks[i].starts()
	}
	return slks[0], slks[1]
}

// newSlkOnCache is a slk with its own handle of the cache file at path,
// which has not loaded its pins yet.
func newSlkOnCache(t *testing.T, path string) *slkOnCache {
	t.Helper()
	db, err := cache.New(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	a, _, _ := newAgentTestApp(t)
	a.SetNowFunc(func() time.Time { return pinClock })
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	svc := &cachePinnedService{db: db}
	a.SetPinnedThreadService(svc)
	return &slkOnCache{t: t, path: path, app: a, svc: svc}
}

// starts loads the pins, as a slk that starts does.
func (s *slkOnCache) starts() {
	runPinned(s.app, s.app.loadPinnedThreads("T1"))
}

// moves makes his move m on k and waits for its write.
func (s *slkOnCache) moves(m pinned.Move, k pinned.Key) {
	s.t.Helper()
	_, cmd, err := s.app.pinnedMove(m, k, pinned.Snooze1h)
	if err != nil {
		s.t.Fatalf("the move %q: %v", m, err)
	}
	runPinned(s.app, cmd)
	waitPinnedWrites(s.app)
}

// verdict lands the judge's verdict on k's newest message, named name,
// and waits for its write: a change slk makes on its own.
func (s *slkOnCache) verdict(k pinned.Key, name string) {
	s.t.Helper()
	e := s.app.pinnedThreads.entries[k]
	if e == nil {
		s.t.Fatalf("%s is not pinned in this slk", k.Thread)
	}
	e.bot, e.track.lastMsg = "UBOT", twoSlkLast(name)
	s.app.notePinnedVerdict(AgentWorkingVerdictMsg{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread,
		Key: workingJudgeKey(e.track.lastMsg), State: AgentIdle})
	waitPinnedWrites(s.app)
}

// mention is a message that mentions him arriving on k, and the write
// of what it brings back: a change slk makes on its own.
func (s *slkOnCache) mention(k pinned.Key) {
	s.t.Helper()
	s.app.pinnedReturns(s.app.pinnedThreads.entries[k], pinned.MentionArrived, pinClock)
	waitPinnedWrites(s.app)
}

// opens is him opening k in the thread panel, and the write of "Woke"
// cleared: a change slk makes on its own.
func (s *slkOnCache) opens(k pinned.Key) {
	s.t.Helper()
	s.app.notePinnedOpen(messages.MessageItem{}, nil, k.Channel, k.Thread)
	waitPinnedWrites(s.app)
}

// ticks is the pinned timer firing once every thread has been read
// again, and the writes of what it wakes or settles: changes slk makes
// on its own.
func (s *slkOnCache) ticks() {
	s.t.Helper()
	for _, e := range s.app.pinnedThreads.entries {
		e.checked = true
	}
	s.app.pinnedTick(pinnedTickMsg{gen: s.app.pinnedThreads.tickGen})
	waitPinnedWrites(s.app)
}

// polls is the version poll reporting the cache's version, and
// everything slk does about it.
func (s *slkOnCache) polls() {
	s.t.Helper()
	v, err := s.svc.db.PinnedThreadsVersion()
	if err != nil {
		s.t.Fatal(err)
	}
	runPinned(s.app, reducePinnedOnly(s.app, PinnedVersionMsg{Version: v}))
	waitPinnedWrites(s.app)
}

// stored is k's pin in the cache.
func (s *slkOnCache) stored(k pinned.Key) (pinned.Pin, bool) {
	s.t.Helper()
	pins, err := s.svc.db.PinnedThreads(k.Team)
	if err != nil {
		s.t.Fatal(err)
	}
	for _, p := range pins {
		if p.Key == k {
			return p, true
		}
	}
	return pinned.Pin{}, false
}

// shown is k's pin as this slk shows it.
func (s *slkOnCache) shown(k pinned.Key) (pinned.Pin, bool) {
	e, ok := s.app.pinnedThreads.entries[k]
	if !ok {
		return pinned.Pin{}, false
	}
	return e.pin, true
}

func twoSlkPin() pinned.Pin {
	return pinned.Pin{Key: twoSlkX, PinnedAt: pinClock.Add(-time.Hour),
		VerdictKey: workingJudgeKey(twoSlkLast("m1")), VerdictState: pinned.AgentIdle}
}

const twoSlkOwnChange = "A change slk makes on its own (notePinnedVerdict, pinnedTick, pinnedReturns, notePinnedOpen) goes through changePinned, which writes only the columns it changes, on a thread still pinned: savePinned writes the whole pin as this slk holds it, which may be two seconds old, and is for a move of his."

// He settles a thread in one slk. Within the two seconds before the
// other slk reads that, a verdict lands there: the settle stays.
func TestPinnedTwoSlks_ASettleOutlivesAVerdictInTheOtherSlk(t *testing.T) {
	one, two := twoSlksOnOneCache(t, twoSlkPin())
	one.moves(pinned.MoveSettle, twoSlkX)
	two.verdict(twoSlkX, "m2")
	one.polls()
	two.polls()
	stored, _ := one.stored(twoSlkX)
	if stored.SettledAt.IsZero() {
		t.Errorf("he settled the thread in one slk, a verdict landed in the other, and the store holds it not settled: %s. %s", twoSlkPinText(stored), twoSlkOwnChange)
	}
	if stored.VerdictKey != workingJudgeKey(twoSlkLast("m2")) {
		t.Errorf("the store holds the verdict %q; want the one that landed", stored.VerdictKey)
	}
	for i, s := range []*slkOnCache{one, two} {
		if shown, _ := s.shown(twoSlkX); !samePin(shown, stored) {
			t.Errorf("slk %d shows %s where the store holds %s", i+1, twoSlkPinText(shown), twoSlkPinText(stored))
		}
	}
}

// The same with the other slk's timer: it wakes its copy of a thread
// whose snooze ran out, which he has just settled.
func TestPinnedTwoSlks_ASettleOutlivesTheOtherSlksTimer(t *testing.T) {
	snoozed := twoSlkPin()
	snoozed.SnoozeUntil = pinClock.Add(-time.Minute)
	one, two := twoSlksOnOneCache(t, snoozed)
	one.moves(pinned.MoveSettle, twoSlkX)
	two.app.pinnedTick(pinnedTickMsg{gen: two.app.pinnedThreads.tickGen})
	waitPinnedWrites(two.app)
	one.polls()
	two.polls()
	stored, _ := one.stored(twoSlkX)
	if stored.SettledAt.IsZero() || !stored.WokeAt.IsZero() {
		t.Errorf("he settled the thread in one slk, the other's timer woke its copy, and the store holds %s; want it settled and not woken. %s", twoSlkPinText(stored), twoSlkOwnChange)
	}
	for i, s := range []*slkOnCache{one, two} {
		if shown, _ := s.shown(twoSlkX); !samePin(shown, stored) {
			t.Errorf("slk %d shows %s where the store holds %s", i+1, twoSlkPinText(shown), twoSlkPinText(stored))
		}
	}
}

// He unpins a thread in one slk. A verdict that lands in the other
// before it reads that does not pin the thread again.
func TestPinnedTwoSlks_AnUnpinnedThreadStaysGoneWhenAVerdictLandsInTheOtherSlk(t *testing.T) {
	one, two := twoSlksOnOneCache(t, twoSlkPin())
	one.moves(pinned.MoveUnpin, twoSlkX)
	two.verdict(twoSlkX, "m2")
	one.polls()
	two.polls()
	if stored, ok := one.stored(twoSlkX); ok {
		t.Errorf("he unpinned the thread in one slk, a verdict landed in the other, and the store holds it again: %s. %s", twoSlkPinText(stored), twoSlkOwnChange)
	}
	for i, s := range []*slkOnCache{one, two} {
		if shown, ok := s.shown(twoSlkX); ok {
			t.Errorf("slk %d shows the unpinned thread: %s", i+1, twoSlkPinText(shown))
		}
	}
}

// A slk's write changes nothing (the verdict the pin holds already),
// and the other slk's settle lands right after it: the version moved by
// one around this slk's write, by the other's. The slk reads it.
func TestPinnedTwoSlks_AnothersWriteDuringASaveThatChangesNothingIsRead(t *testing.T) {
	one, two := twoSlksOnOneCache(t, twoSlkPin())
	two.svc.afterWrite = func() { one.moves(pinned.MoveSettle, twoSlkX) }
	two.verdict(twoSlkX, "m1")
	two.polls()
	stored, _ := one.stored(twoSlkX)
	if stored.SettledAt.IsZero() {
		t.Fatalf("the settle is not in the store: %s", twoSlkPinText(stored))
	}
	if shown, _ := two.shown(twoSlkX); !samePin(shown, stored) {
		t.Errorf("the other slk's settle landed between this slk's two reads of the version, around a save of its own that changed nothing, and this slk still shows %s where the store holds %s: it took the other's write for its own and read nothing. A version is this slk's own only when its own write moved the store to it: pinnedWrite asks the service's OwnVersion, which the write's transaction set, and never works it out from the version read before and after.", twoSlkPinText(shown), twoSlkPinText(stored))
	}
}

// A slk starts: its load reads the pins, the other slk writes, and the
// poll reports the new version before the load lands. The slk reads the
// pins again once it has them.
func TestPinnedTwoSlks_AVersionReportedWhileTheLoadIsOnItsWayIsRead(t *testing.T) {
	one, _ := twoSlksOnOneCache(t, twoSlkPin())
	starting := newSlkOnCache(t, one.path)
	loaded := starting.app.loadPinnedThreads("T1")() // its load reads the pins
	one.moves(pinned.MoveSettle, twoSlkX)            // the other slk writes
	starting.polls()                                 // its poll reports that, with no pins loaded yet
	runPinned(starting.app, reducePinnedOnly(starting.app, loaded))
	waitPinnedWrites(starting.app)
	stored, _ := one.stored(twoSlkX)
	if shown, _ := starting.shown(twoSlkX); !samePin(shown, stored) {
		t.Errorf("the poll reported the other slk's write while this slk's load was on its way, and it shows %s where the store holds %s: pinnedVersionMoved dropped the version (no pins were loaded), and the poll reports a version once. A version reported before the load lands must be read once it has.", twoSlkPinText(shown), twoSlkPinText(stored))
	}
}

// A read of the pins is on its way when a verdict lands, on a thread he
// has just unpinned in the other slk: the store refuses the verdict's
// write, and the read, made before the verdict, leaves alone a thread
// this slk changed since. The slk reads again, and the thread is gone.
func TestPinnedTwoSlks_AReadOvertakenByAChangeTheStoreRefusedIsMadeAgain(t *testing.T) {
	one, two := twoSlksOnOneCache(t, twoSlkPin())
	one.moves(pinned.MoveUnpin, twoSlkX)
	v, err := two.svc.db.PinnedThreadsVersion()
	if err != nil {
		t.Fatal(err)
	}
	read := reducePinnedOnly(two.app, PinnedVersionMsg{Version: v}) // its poll reports the unpin: a read is queued
	waitPinnedWrites(two.app)
	two.verdict(twoSlkX, "m2") // lands before the read does
	runPinned(two.app, read)
	waitPinnedWrites(two.app)
	if shown, ok := two.shown(twoSlkX); ok {
		t.Errorf("he unpinned the thread in the other slk, and this one still shows it: %s. Its read of the pins was queued before a change of its own to the thread, so the read left the thread alone (pinnedReloaded), and the store refused the change's write, so no version moved to read again. A read that a change of this slk overtook must be made again.", twoSlkPinText(shown))
	}
}

// A thread a build from before pinned_at marked is stored with
// pinned_at 0, and every slk reads its marked_at as the time it was
// pinned. A verdict that lands on it in one slk must reach the store,
// and so the other slk.
func TestPinnedTwoSlks_AVerdictLandsOnAThreadAnOlderBuildMarked(t *testing.T) {
	one, two := twoSlksOnOneCache(t)
	older, err := sql.Open("sqlite", one.path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer older.Close()
	if _, err := older.Exec(`INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at) VALUES (?, ?, ?, ?)`,
		twoSlkX.Team, twoSlkX.Channel, twoSlkX.Thread, pinClock.Add(-time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}
	one.starts()
	two.starts()
	if _, ok := one.shown(twoSlkX); !ok {
		t.Fatal("slk 1 does not show the older build's mark")
	}
	one.verdict(twoSlkX, "m2")
	one.polls()
	two.polls()
	stored, _ := one.stored(twoSlkX)
	if stored.VerdictKey != workingJudgeKey(twoSlkLast("m2")) {
		t.Errorf("a verdict landed in slk 1 on a thread an older build marked, and the store holds %s: the row's pinned_at is 0, which a reader takes as marked_at, and ChangePinnedThread (internal/cache) must compare the pin time the same way", twoSlkPinText(stored))
	}
	for i, s := range []*slkOnCache{one, two} {
		if shown, _ := s.shown(twoSlkX); !samePin(shown, stored) {
			t.Errorf("slk %d shows %s where the store holds %s", i+1, twoSlkPinText(shown), twoSlkPinText(stored))
		}
	}
}

// The three changes slk makes on its own that write the columns his
// moves write, each beside a move of his in the other slk, made in the
// two seconds before this one reads it.

// A thread is snoozed until woken. He snoozes it for an hour in one
// slk, and a mention arrives in the other, which still holds it snoozed
// until woken and wakes it.
func TestPinnedTwoSlks_ASnoozeOutlivesAMentionInTheOtherSlk(t *testing.T) {
	snoozed := twoSlkPin()
	snoozed.UntilWoken = true
	one, two := twoSlksOnOneCache(t, snoozed)
	one.moves(pinned.MoveSnooze, twoSlkX)
	two.mention(twoSlkX)
	one.polls()
	two.polls()
	stored, _ := one.stored(twoSlkX)
	if want := pinClock.Add(time.Hour); !stored.SnoozeUntil.Equal(want) || stored.UntilWoken {
		t.Errorf("he snoozed the thread for an hour in one slk, a mention woke the other's copy, and the store holds %s; want it snoozed until %s. %s", twoSlkPinText(stored), want.Format(time.TimeOnly), twoSlkOwnChange)
	}
	for i, s := range []*slkOnCache{one, two} {
		if shown, _ := s.shown(twoSlkX); !samePin(shown, stored) {
			t.Errorf("slk %d shows %s where the store holds %s", i+1, twoSlkPinText(shown), twoSlkPinText(stored))
		}
	}
}

// A thread reads "Woke". He settles it in one slk and opens it in the
// other, which still holds it not settled and clears "Woke".
func TestPinnedTwoSlks_ASettleOutlivesAnOpenInTheOtherSlk(t *testing.T) {
	woke := twoSlkPin()
	woke.WokeAt = pinClock.Add(-time.Minute)
	one, two := twoSlksOnOneCache(t, woke)
	one.moves(pinned.MoveSettle, twoSlkX)
	two.opens(twoSlkX)
	one.polls()
	two.polls()
	stored, _ := one.stored(twoSlkX)
	if stored.SettledAt.IsZero() {
		t.Errorf("he settled the thread in one slk and opened it in the other, and the store holds it not settled: %s. %s", twoSlkPinText(stored), twoSlkOwnChange)
	}
	if !stored.WokeAt.IsZero() {
		t.Errorf("he opened the thread and the store still holds it woken: %s", twoSlkPinText(stored))
	}
	for i, s := range []*slkOnCache{one, two} {
		if shown, _ := s.shown(twoSlkX); !samePin(shown, stored) {
			t.Errorf("slk %d shows %s where the store holds %s", i+1, twoSlkPinText(shown), twoSlkPinText(stored))
		}
	}
}

// A thread has been quiet for eight days. He snoozes it in one slk, and
// the other's timer, which still holds it in the list, settles it.
func TestPinnedTwoSlks_ASnoozeOutlivesTheOtherSlksAutoSettle(t *testing.T) {
	quiet := pinned.Pin{Key: twoSlkX, PinnedAt: pinClock.Add(-8 * 24 * time.Hour)}
	one, two := twoSlksOnOneCache(t, quiet)
	one.moves(pinned.MoveSnooze, twoSlkX)
	two.ticks()
	if shown, _ := two.shown(twoSlkX); !shown.AutoSettled {
		t.Fatalf("slk 2's timer did not settle the quiet thread: it shows %s", twoSlkPinText(shown))
	}
	one.polls()
	two.polls()
	stored, _ := one.stored(twoSlkX)
	if want := pinClock.Add(time.Hour); !stored.SnoozeUntil.Equal(want) {
		t.Errorf("he snoozed the thread for an hour in one slk, the other's timer settled its copy, and the store holds %s; want it snoozed until %s. %s", twoSlkPinText(stored), want.Format(time.TimeOnly), twoSlkOwnChange)
	}
	for i, s := range []*slkOnCache{one, two} {
		if shown, _ := s.shown(twoSlkX); !samePin(shown, stored) {
			t.Errorf("slk %d shows %s where the store holds %s", i+1, twoSlkPinText(shown), twoSlkPinText(stored))
		}
	}
}

// failsOnce is a pinned service whose next ChangePin fails, as a write
// does that waited out the cache's busy timeout.
type failsOnce struct {
	*cachePinnedService
	fail bool
}

func (s *failsOnce) ChangePin(was, now pinned.Pin) error {
	if s.fail {
		s.fail = false
		return errors.New("database is locked (SQLITE_BUSY)")
	}
	return s.cachePinnedService.ChangePin(was, now)
}

// verdictArrives is the judge's verdict on k's newest message, named
// name, arriving at the update loop, and everything slk does about it.
func (s *slkOnCache) verdictArrives(k pinned.Key, name string, state AgentState) {
	s.t.Helper()
	e := s.app.pinnedThreads.entries[k]
	e.bot, e.track.lastMsg = "UBOT", twoSlkLast(name)
	runPinned(s.app, reducePinnedOnly(s.app, AgentWorkingVerdictMsg{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread,
		Key: workingJudgeKey(e.track.lastMsg), State: state}))
	waitPinnedWrites(s.app)
}

// The write of a change slk made on its own fails once. Slk then holds
// a pin the store does not, and every later change of its own is made
// on that pin, which the store refuses: so it reads the pins again, as
// it does when the write of a move of his fails.
func TestPinnedTwoSlks_AfterAFailedWriteOfItsOwnChangeSlkReadsThePinsAgain(t *testing.T) {
	one, _ := twoSlksOnOneCache(t, twoSlkPin())
	one.app.SetPinnedThreadService(&failsOnce{cachePinnedService: one.svc, fail: true})
	one.verdictArrives(twoSlkX, "m2", AgentIdle) // its write fails
	stored, _ := one.stored(twoSlkX)
	if shown, _ := one.shown(twoSlkX); !samePin(shown, stored) {
		t.Errorf("the write of a verdict failed, and slk shows %s where the store holds %s: a change slk makes on its own whose write fails must read the pins again (pinnedVersionMoved), as a failed move does; changePinned's callers have no Cmd, so its write's Cmd goes out with the update's (pinnedOwed)", twoSlkPinText(shown), twoSlkPinText(stored))
	}
	one.verdictArrives(twoSlkX, "m3", AgentBlocked)
	stored, _ = one.stored(twoSlkX)
	if stored.VerdictKey != workingJudgeKey(twoSlkLast("m3")) || stored.VerdictState != pinned.AgentBlocked {
		t.Errorf("one write failed, and the next verdict (m3, blocked) never reached the store, which holds %s: it was made on a pin the store does not hold and refused", twoSlkPinText(stored))
	}
}

// failsEveryWrite is a pinned service that refuses every write of a
// pin at once, as a cache does on a full disk or a file that became
// read-only, and counts the changes slk tried to write.
type failsEveryWrite struct {
	*cachePinnedService
	changes int
}

var errCacheFull = errors.New("database or disk is full (SQLITE_FULL)")

func (s *failsEveryWrite) SavePin(pinned.Pin) error { return errCacheFull }
func (s *failsEveryWrite) Unpin(pinned.Key) error   { return errCacheFull }
func (s *failsEveryWrite) ChangePin(was, now pinned.Pin) error {
	s.changes++
	return errCacheFull
}

// A snooze has run out and the store refuses every write. The timer
// wakes the thread, the write fails and slk reads the pins again, which
// hold the thread snoozed and due as before. Slk must wait before the
// timer tries again, each time twice as long: armed for the time the
// thread was due, which is past, it would try again at once, for good.
func TestPinnedTwoSlks_AStoreThatFailsEveryWriteIsTriedAgainAfterAWait(t *testing.T) {
	snoozed := twoSlkPin()
	snoozed.SnoozeUntil = pinClock.Add(-time.Minute)
	one, _ := twoSlksOnOneCache(t, snoozed)
	svc := &failsEveryWrite{cachePinnedService: one.svc}
	a := one.app
	a.SetPinnedThreadService(svc)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	// The timer as armed last: how long it waits and what it sends. A
	// timer armed for at once fires at once, up to a count that shows
	// the spin without following it for good.
	var wait time.Duration
	var fire func(time.Time) tea.Msg
	atOnce := 0
	a.pinnedThreads.after = func(d time.Duration, fn func(time.Time) tea.Msg) tea.Cmd {
		wait, fire = d, fn
		if d > 0 || atOnce >= 10 {
			return nil
		}
		atOnce++
		return func() tea.Msg { return fn(now) }
	}
	tick := func(m tea.Msg) {
		runPinned(a, reducePinnedOnly(a, m))
		waitPinnedWrites(a)
	}
	tick(pinnedTickMsg{gen: a.pinnedThreads.tickGen})
	var waits []time.Duration
	for round := 1; round <= 7; round++ {
		if svc.changes != round || atOnce > 0 {
			t.Fatalf("after %d firings of the timer slk has tried the wake %d times, %d of them from a timer armed for at once: a store that refuses the write at once makes slk spin (fail, read the pins, the thread is due, try again). After a failed write of its own change the timer must wait (pinnedChangeFailed, armPinnedTimer)", round, svc.changes, atOnce)
		}
		if shown, _ := one.shown(twoSlkX); shown.SnoozeUntil.IsZero() {
			t.Fatalf("the wake could not be written and slk shows the thread woken: %s", twoSlkPinText(shown))
		}
		waits = append(waits, wait)
		now = now.Add(wait)
		tick(fire(now))
	}
	want := []time.Duration{2 * time.Second, 4 * time.Second, 8 * time.Second, 16 * time.Second, 32 * time.Second, time.Minute, time.Minute}
	if !slices.Equal(waits, want) {
		t.Errorf("the timer waited %v between tries; want %v, the waits of a load that fails (pinnedLoadRetryFirst, doubling to pinnedLoadRetryMost)", waits, want)
	}
}
