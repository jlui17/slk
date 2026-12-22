package ui

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// Invented content only: a bike shop's kiosk app, its agent Claude
// (UBOT), the user (USELF) and a colleague (UHUMAN).

// pinClock is the tests' clock: Wednesday 8 December 2021, 10:00 AM. It
// is in the past on purpose: the wall clock is then always far past
// every hold and snooze the tests set up, so pinned code that reads the
// wall clock in place of slk's (a.now) fails them on any day.
var pinClock = time.Date(2021, 12, 8, 10, 0, 0, 0, time.UTC)

// pinnedAgo is the Slack timestamp of a message posted min minutes before
// pinClock.
func pinnedAgo(min int) string {
	return fmt.Sprintf("%d.000100", pinClock.Add(-time.Duration(min)*time.Minute).Unix())
}

// fakePinnedService is a PinnedThreadService over maps: the store's pins,
// the cache's threads, and a record of every write and Slack read.
type fakePinnedService struct {
	mu      sync.Mutex
	pins    map[pinned.Key]pinned.Pin
	threads map[pinned.Key]CachedThread
	version int64
	own     int64 // the version its latest write moved to (moved)
	writes  []string
	reads   []pinned.Key
	listed  int // calls of Pins

	// onLoop is set while App.Update runs (updateOffLoop); a user
	// lookup made then is recorded in looksOnLoop.
	onLoop      atomic.Bool
	looksOnLoop []string
}

func newFakePinned() *fakePinnedService {
	return &fakePinnedService{pins: map[pinned.Key]pinned.Pin{}, threads: map[pinned.Key]CachedThread{}}
}

func (s *fakePinnedService) Pins(team string) ([]pinned.Pin, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.listed++
	var out []pinned.Pin
	for _, p := range s.pins {
		if p.Team == team {
			out = append(out, p)
		}
	}
	return out, nil
}

func (s *fakePinnedService) SavePin(p pinned.Pin) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	// The store keeps whole seconds, and reads them back in Local.
	for _, t := range []*time.Time{&p.PinnedAt, &p.SettledAt, &p.UnsettledAt, &p.SnoozeUntil, &p.WokeAt} {
		if !t.IsZero() {
			*t = time.Unix(t.Unix(), 0)
		}
	}
	s.pins[p.Key] = p
	s.moved()
	s.writes = append(s.writes, "save "+p.Thread)
	return nil
}

// fakePinColumns is the columns ChangePin may write, each as the store
// keeps it.
var fakePinColumns = []struct {
	of  func(pinned.Pin) any
	set func(to *pinned.Pin, from pinned.Pin)
}{
	{func(p pinned.Pin) any { return p.SettledAt.Unix() }, func(to *pinned.Pin, from pinned.Pin) { to.SettledAt = from.SettledAt }},
	{func(p pinned.Pin) any { return p.AutoSettled }, func(to *pinned.Pin, from pinned.Pin) { to.AutoSettled = from.AutoSettled }},
	{func(p pinned.Pin) any { return p.UnsettledAt.Unix() }, func(to *pinned.Pin, from pinned.Pin) { to.UnsettledAt = from.UnsettledAt }},
	{func(p pinned.Pin) any { return p.SnoozeUntil.Unix() }, func(to *pinned.Pin, from pinned.Pin) { to.SnoozeUntil = from.SnoozeUntil }},
	{func(p pinned.Pin) any { return p.UntilWoken }, func(to *pinned.Pin, from pinned.Pin) { to.UntilWoken = from.UntilWoken }},
	{func(p pinned.Pin) any { return p.WokeAt.Unix() }, func(to *pinned.Pin, from pinned.Pin) { to.WokeAt = from.WokeAt }},
	{func(p pinned.Pin) any { return p.VerdictKey }, func(to *pinned.Pin, from pinned.Pin) { to.VerdictKey = from.VerdictKey }},
	{func(p pinned.Pin) any { return p.VerdictState }, func(to *pinned.Pin, from pinned.Pin) { to.VerdictState = from.VerdictState }},
}

// ChangePin writes as cache.ChangePinnedThread does: the columns in
// which now differs from was, while the thread is pinned as was has it
// and those columns hold what was holds.
func (s *fakePinnedService) ChangePin(was, now pinned.Pin) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	stored, ok := s.pins[was.Key]
	if !ok || stored.PinnedAt.Unix() != was.PinnedAt.Unix() {
		return nil
	}
	changed := false
	for _, c := range fakePinColumns {
		if c.of(was) == c.of(now) {
			continue
		}
		if c.of(stored) != c.of(was) {
			return nil
		}
		c.set(&stored, now)
		changed = true
	}
	if !changed {
		return nil
	}
	// The store keeps whole seconds, and reads them back in Local.
	for _, t := range []*time.Time{&stored.SettledAt, &stored.UnsettledAt, &stored.SnoozeUntil, &stored.WokeAt} {
		if !t.IsZero() {
			*t = time.Unix(t.Unix(), 0)
		}
	}
	s.pins[was.Key] = stored
	s.moved()
	s.writes = append(s.writes, "change "+was.Thread)
	return nil
}

func (s *fakePinnedService) Unpin(k pinned.Key) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.pins, k)
	s.moved()
	s.writes = append(s.writes, "unpin "+k.Thread)
	return nil
}

// moved moves the version for a write made through this service: this
// slk's own. A test moves version itself for another slk's write.
func (s *fakePinnedService) moved() {
	s.version++
	s.own = s.version
}

func (s *fakePinnedService) OwnVersion() int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.own
}

func (s *fakePinnedService) Version() (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.version, nil
}

func (s *fakePinnedService) CachedThread(k pinned.Key) (CachedThread, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.threads[k], nil
}

func (s *fakePinnedService) ReadThread(_ context.Context, k pinned.Key) (CachedThread, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.reads = append(s.reads, k)
	return s.threads[k], nil
}

func (s *fakePinnedService) Member(string, string) bool { return true }

func (s *fakePinnedService) UserInfo(id string) (string, bool, bool) {
	if s.onLoop.Load() {
		s.mu.Lock()
		s.looksOnLoop = append(s.looksOnLoop, id)
		s.mu.Unlock()
	}
	switch id {
	case "UNEW":
		return "Tobias Wren", false, true
	case "UBOT":
		return "Claude", true, true
	case "UHUMAN":
		return "Mei-Lin Castell", false, true
	case "USELF":
		return "Rowan Ashby", false, true
	}
	return "", false, false
}

func (s *fakePinnedService) saved() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.writes)
}

func (s *fakePinnedService) stored(k pinned.Key) pinned.Pin {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.pins[k]
}

// pinKey is thread id's key in C1 of T1.
func pinKey(id string) pinned.Key { return pinned.Key{Team: "T1", Channel: "C1", Thread: id} }

// agentPin is a thread in C1 where the user asked Claude for something
// rootMin minutes ago and Claude answered with answer (idle) a minute
// later; the user has read all of it.
func agentPin(svc *fakePinnedService, rootMin int, ask, answer string) pinned.Key {
	k := pinKey(pinnedAgo(rootMin))
	svc.pins[k] = pinned.Pin{Key: k, PinnedAt: pinClock.Add(-48 * time.Hour)}
	reply := pinnedAgo(rootMin - 1)
	svc.threads[k] = CachedThread{
		Root:     messages.MessageItem{TS: k.Thread, UserID: "USELF", Text: "<@UBOT> " + ask},
		Replies:  []messages.MessageItem{{TS: reply, ThreadTS: k.Thread, UserID: "UBOT", Text: answer}},
		LastRead: reply,
	}
	return k
}

// personPin is a thread with no agent, rooted by a colleague and read.
func personPin(svc *fakePinnedService, rootMin int, text string) pinned.Key {
	k := pinKey(pinnedAgo(rootMin))
	svc.pins[k] = pinned.Pin{Key: k, PinnedAt: pinClock.Add(-48 * time.Hour)}
	svc.threads[k] = CachedThread{Root: messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: text}, LastRead: k.Thread}
	return k
}

// pinTicks is the tests' timer seam: each armed tick, by when it fires.
type pinTicks struct {
	at []time.Time
	fn []func(time.Time) tea.Msg
}

// pinnedApp is an App in herdr with the judge installed, svc's pins
// loaded and every pinned thread read once from Slack.
func pinnedApp(t *testing.T, svc *fakePinnedService) (*App, *agentCallLog, *pinTicks, *time.Time) {
	t.Helper()
	a, _, _ := newAgentTestApp(t)
	log := recordAgentCalls(a)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	ticks := &pinTicks{}
	a.pinnedThreads.after = func(d time.Duration, fn func(time.Time) tea.Msg) tea.Cmd {
		ticks.at = append(ticks.at, now.Add(d))
		ticks.fn = append(ticks.fn, fn)
		return nil
	}
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.SetPinnedThreadService(svc)
	loadPins(t, a, svc)
	svc.mu.Lock()
	svc.reads = nil
	svc.mu.Unlock()
	return a, log, ticks, &now
}

// loadPins delivers svc's pins as slk's load does, and runs what the
// load answers with: the users' lookup and the round that reads each
// thread from Slack.
func loadPins(t *testing.T, a *App, svc *fakePinnedService) {
	t.Helper()
	pins, _ := svc.Pins("T1")
	runPinned(a, reducePinnedOnly(a, PinnedThreadsLoadedMsg{Team: "T1", Pins: pins, Threads: svc.threads, Version: svc.version}))
}

// loadPinsUnread delivers svc's pins as slk's load does, with the users
// they name, and leaves the round of reads it starts unanswered.
func loadPinsUnread(t *testing.T, a *App, svc *fakePinnedService) {
	t.Helper()
	pins, _ := svc.Pins("T1")
	for _, m := range drainCmds(reducePinnedOnly(a, PinnedThreadsLoadedMsg{Team: "T1", Pins: pins, Threads: svc.threads, Version: svc.version})) {
		if u, ok := m.(pinnedUsersMsg); ok {
			a.Update(u)
		}
	}
}

// waitPinnedWrites returns once every write slk queued has run.
func waitPinnedWrites(a *App) {
	a.pinnedThreads.writes().enqueue(func() tea.Msg { return nil })()
}

// sidebarText is the order as one line: each group's threads by the
// minute their root was posted ("m30" is 30 minutes before pinClock).
func sidebarText(a *App, now time.Time) string {
	s, _, _ := a.pinnedView(now)
	name := func(ks []pinned.Key) string {
		var out []string
		for _, k := range ks {
			out = append(out, fmt.Sprintf("m%d", int(pinClock.Sub(pinnedTSTime(k.Thread)).Round(time.Minute)/time.Minute)))
		}
		return strings.Join(out, " ")
	}
	return fmt.Sprintf("needs[%s] list[%s] working[%s] snoozed[%s] settled[%s]",
		name(s.Top[:s.Needs]), name(s.Top[s.Needs:]), name(s.Working), name(s.Snoozed), name(s.Settled))
}

func pinnedFacts(t *testing.T, a *App, k pinned.Key) pinned.Thread {
	t.Helper()
	th, ok := a.pinnedThread(k)
	if !ok {
		t.Fatalf("%s is not pinned", k.Thread)
	}
	return th
}

func pinReply(k pinned.Key, min int, user, text string) NewMessageMsg {
	return NewMessageMsg{ChannelID: k.Channel, Message: messages.MessageItem{TS: pinnedAgo(min), ThreadTS: k.Thread, UserID: user, Text: text}}
}

// A colleague's reply in a pinned thread that is not open raises its
// unread count and moves it once, to the top of the list; nothing else
// moves, and a second look moves nothing more.
func TestPinnedThreads_AReplyRaisesUnreadAndMovesTheRowOnce(t *testing.T) {
	svc := newFakePinned()
	labels := personPin(svc, 300, "who has the van keys?")
	printer := personPin(svc, 200, "the label printer jams on wide labels")
	a, _, _, now := pinnedApp(t, svc)
	before := sidebarText(a, *now)
	if before != "needs[] list[m200 m300] working[] snoozed[] settled[]" {
		t.Fatalf("before: %s", before)
	}
	_, _, gen := a.pinnedView(*now)
	a.Update(pinReply(labels, 5, "UHUMAN", "found them, they were in the till"))
	if got := pinnedFacts(t, a, labels).Facts.Unread; got != 1 {
		t.Errorf("unread %d; want 1", got)
	}
	after := sidebarText(a, *now)
	if after != "needs[] list[m300 m200] working[] snoozed[] settled[]" {
		t.Errorf("after the reply: %s; want m300 at the top", after)
	}
	_, _, gen2 := a.pinnedView(*now)
	if gen2 == gen {
		t.Error("the view's generation did not move with the reply")
	}
	if again := sidebarText(a, *now); again != after {
		t.Errorf("a second look moved it: %s", again)
	}
	_ = printer
}

// Claude's post in a pinned thread reads "1 new" and keeps its group
// until the fake verdict lands; then it moves once, to Needs, reading
// "Waits for you" with the question as its third line.
func TestPinnedThreads_AnAgentPostReadsOneNewUntilItsVerdict(t *testing.T) {
	svc := newFakePinned()
	k := agentPin(svc, 120, "bump the label driver", "on it")
	other := personPin(svc, 60, "lunch order at noon")
	a, log, _, now := pinnedApp(t, svc)
	if got := sidebarText(a, *now); got != "needs[] list[m60 m120] working[] snoozed[] settled[]" {
		t.Fatalf("before: %s", got)
	}
	asked := len(log.judged)
	a.Update(pinReply(k, 2, "UBOT", "driver 4.2 is ready. Ship it with the kiosk build, or hold it?"))
	th := pinnedFacts(t, a, k)
	if w := pinned.WordOf(th, *now); w.Kind != pinned.KindPending || w.Text != "1 new" {
		t.Errorf("word %+v; want 1 new", w)
	}
	if got := sidebarText(a, *now); got != "needs[] list[m60 m120] working[] snoozed[] settled[]" {
		t.Errorf("while the verdict is out: %s; want it to stay put", got)
	}
	if len(log.judged) != asked+1 {
		t.Fatalf("judge asked %d times; want once", len(log.judged)-asked)
	}
	a.Update(log.answer(t, len(log.judged)-1, AgentBlocked))
	th = pinnedFacts(t, a, k)
	if w := pinned.WordOf(th, *now); w.Kind != pinned.KindAgentWaits {
		t.Errorf("word %+v; want Waits for you", w)
	}
	if got := sidebarText(a, *now); got != "needs[m120] list[m60] working[] snoozed[] settled[]" {
		t.Errorf("after the verdict: %s", got)
	}
	if third := pinned.ThirdLineOf(th, *now); !strings.Contains(third.Text, "Ship it with the kiosk build") {
		t.Errorf("third line %+v", third)
	}
	waitPinnedWrites(a)
	if p := svc.stored(k); p.VerdictKey == "" || p.VerdictState != pinned.AgentBlocked {
		t.Errorf("stored verdict %q %q; want the key and blocked", p.VerdictKey, p.VerdictState)
	}
	_ = other
}

// A thread open in slk's panel is the tracked agent thread and also
// pinned: Claude's post in it asks the judge once, and the one verdict
// lands on both. A failed verdict is asked again once, not twice.
func TestPinnedThreads_TheTrackedAndPinnedCopyAskTheJudgeOnce(t *testing.T) {
	svc := newFakePinned()
	k := agentPin(svc, 120, "bump the label driver", "on it")
	a, log, _, now := pinnedApp(t, svc)
	th := svc.threads[k]
	a.setThreadPanel(th.Root, th.Replies, k.Channel, k.Thread)
	a.threadVisible = true
	if !a.agentSidebar.thread.active || a.agentSidebar.thread.threadTS != k.Thread {
		t.Fatalf("the open thread is not tracked")
	}
	asked := len(log.judged)
	a.Update(pinReply(k, 2, "UBOT", "driver 4.2 is ready. Ship it?"))
	if got := len(log.judged) - asked; got != 1 {
		t.Fatalf("judge asked %d times for one post; want once: %v", got, log.judged[asked:])
	}
	a.Update(failureFor(t, &log.judged, len(log.judged)-1))
	if got := len(log.judged) - asked; got != 2 {
		t.Fatalf("after a failure the judge was asked %d times in all; want 2 (once more)", got)
	}
	a.Update(log.answer(t, len(log.judged)-1, AgentBlocked))
	if got := a.agentSidebar.effectiveState(); got != AgentBlocked {
		t.Errorf("tracked thread reads %s; want blocked", got)
	}
	if w := pinned.WordOf(pinnedFacts(t, a, k), *now); w.Kind != pinned.KindAgentWaits {
		t.Errorf("pinned row reads %+v; want Waits for you", w)
	}
}

// A colleague's reply in a snoozed thread leaves it snoozed; a mention
// of the user wakes it into Needs at once.
func TestPinnedThreads_ASnoozedThreadWakesOnAMentionAndNotOnAReply(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	personPin(svc, 200, "the label printer jams")
	a, _, _, now := pinnedApp(t, svc)
	if _, _, err := a.pinnedMove(pinned.MoveSnooze, k, pinned.SnoozeTomorrow); err != nil {
		t.Fatal(err)
	}
	if got := sidebarText(a, *now); got != "needs[] list[m200] working[] snoozed[m300] settled[]" {
		t.Fatalf("snoozed: %s", got)
	}
	a.Update(pinReply(k, 5, "UHUMAN", "found them"))
	if got := sidebarText(a, *now); got != "needs[] list[m200] working[] snoozed[m300] settled[]" {
		t.Errorf("after a reply: %s; want it still snoozed", got)
	}
	a.Update(pinReply(k, 4, "UHUMAN", "<@USELF> can you drive the van at 3?"))
	if got := sidebarText(a, *now); got != "needs[m300] list[m200] working[] snoozed[] settled[]" {
		t.Errorf("after a mention: %s; want it in Needs", got)
	}
	th := pinnedFacts(t, a, k)
	if th.Facts.Mention == nil || th.Facts.Mention.Name != "Mei-Lin Castell" || th.Facts.Mention.Text != "can you drive the van at 3?" {
		t.Errorf("mention %+v", th.Facts.Mention)
	}
	waitPinnedWrites(a)
	if p := svc.stored(k); !p.SnoozeUntil.IsZero() || p.UntilWoken {
		t.Errorf("stored pin still snoozed: %+v", p)
	}
}

// The timer fires at the snooze's stored time and the thread wakes: it
// reads "Woke", comes back to the top of the list, and the store has it.
func TestPinnedThreads_TheClockWakesASnoozeAtItsTime(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	personPin(svc, 200, "the label printer jams")
	a, _, ticks, now := pinnedApp(t, svc)
	_, cmd, err := a.pinnedMove(pinned.MoveSnooze, k, pinned.Snooze1h)
	if err != nil {
		t.Fatal(err)
	}
	drainCmds(cmd)
	wake := pinClock.Add(time.Hour)
	if n := len(ticks.at); n == 0 || !ticks.at[n-1].Equal(wake) {
		t.Fatalf("timer armed for %v; want %v", ticks.at, wake)
	}
	*now = wake
	fire := ticks.fn[len(ticks.fn)-1]
	a.Update(fire(wake))
	th := pinnedFacts(t, a, k)
	if w := pinned.WordOf(th, *now); w.Kind != pinned.KindWoke {
		t.Errorf("word %+v; want Woke", w)
	}
	if got := sidebarText(a, *now); got != "needs[] list[m300 m200] working[] snoozed[] settled[]" {
		t.Errorf("after the wake: %s", got)
	}
	waitPinnedWrites(a)
	if p := svc.stored(k); !p.SnoozeUntil.IsZero() || !p.WokeAt.Equal(wake) {
		t.Errorf("stored %+v; want woken at %v", p, wake)
	}
}

// A tick of the clock alone changes nothing, except where a snooze ends
// and where a thread quiet for seven days settles.
func TestPinnedThreads_TimeAloneMovesOnlyASnoozeThatEndsAndAnAutoSettle(t *testing.T) {
	svc := newFakePinned()
	quiet := personPin(svc, 6*24*60, "spring stock list") // quiet for six days
	svc.pins[quiet] = pinned.Pin{Key: quiet, PinnedAt: pinnedTSTime(quiet.Thread)}
	snoozed := personPin(svc, 300, "who has the van keys?")
	busy := personPin(svc, 30, "the label printer jams")
	a, _, ticks, now := pinnedApp(t, svc)
	if _, cmd, err := a.pinnedMove(pinned.MoveSnooze, snoozed, pinned.SnoozeTomorrow); err != nil {
		t.Fatal(err)
	} else {
		drainCmds(cmd)
	}
	start := sidebarText(a, *now)
	if start != "needs[] list[m30 m8640] working[] snoozed[m300] settled[]" {
		t.Fatalf("start: %s", start)
	}
	wake := time.Date(2021, 12, 9, 9, 0, 0, 0, time.UTC)
	settle := pinnedTSTime(quiet.Thread).Add(pinned.AutoSettleAfter)
	// Step the clock an hour at a time for two days, firing every tick
	// that is due, and record each change of order.
	var changes []string
	last := start
	for step := pinClock; step.Before(pinClock.Add(48 * time.Hour)); step = step.Add(time.Hour) {
		*now = step
		for i := 0; i < len(ticks.at); i++ {
			if fn := ticks.fn[i]; fn != nil && !ticks.at[i].After(step) {
				ticks.fn[i] = nil
				a.Update(fn(step))
			}
		}
		if got := sidebarText(a, step); got != last {
			changes = append(changes, step.Format("Jan 2 15:04")+" "+got)
			last = got
		}
	}
	want := []string{
		wake.Format("Jan 2 15:04") + " needs[] list[m300 m30 m8640] working[] snoozed[] settled[]",
		settle.Truncate(time.Hour).Add(time.Hour).Format("Jan 2 15:04") + " needs[] list[m300 m30] working[] snoozed[] settled[m8640]",
	}
	if !slices.Equal(changes, want) {
		t.Errorf("the order changed:\n%s\nwant:\n%s", strings.Join(changes, "\n"), strings.Join(want, "\n"))
	}
	waitPinnedWrites(a)
	if p := svc.stored(quiet); p.SettledAt.IsZero() || !p.AutoSettled {
		t.Errorf("quiet thread stored %+v; want auto-settled", p)
	}
	_ = busy
}

// The open thread's row keeps its slot while its replies would move it,
// and takes its real place when the user leaves it.
func TestPinnedThreads_TheOpenThreadKeepsItsPlaceUntilLeft(t *testing.T) {
	svc := newFakePinned()
	old := personPin(svc, 300, "who has the van keys?")
	personPin(svc, 200, "the label printer jams")
	personPin(svc, 100, "spring stock list")
	a, _, _, now := pinnedApp(t, svc)
	if got := sidebarText(a, *now); got != "needs[] list[m100 m200 m300] working[] snoozed[] settled[]" {
		t.Fatalf("start: %s", got)
	}
	th := svc.threads[old]
	a.setThreadPanel(th.Root, th.Replies, old.Channel, old.Thread)
	a.threadVisible = true
	a.Update(pinReply(old, 5, "UHUMAN", "found them"))
	a.Update(pinReply(old, 4, "UHUMAN", "<@USELF> can you drive at 3?"))
	if got := sidebarText(a, *now); got != "needs[] list[m100 m200 m300] working[] snoozed[] settled[]" {
		t.Errorf("while open: %s; want it held in its slot", got)
	}
	if w := pinned.WordOf(pinnedFacts(t, a, old), *now); w.Kind != pinned.KindMentioned {
		t.Errorf("its word %+v; want Mentioned you, in place", w)
	}
	other := svc.threads[pinKey(pinnedAgo(100))]
	a.setThreadPanel(other.Root, other.Replies, "C1", other.Root.TS)
	if got := sidebarText(a, *now); got != "needs[m300] list[m100 m200] working[] snoozed[] settled[]" {
		t.Errorf("after leaving it: %s; want it in Needs", got)
	}
}

// After a load the rows keep the order the cache gives until each
// pinned thread with an agent is read again: a thread whose agent asked
// the user stays in Needs while it reads "Checking".
func TestPinnedThreads_RowsHoldStillUntilReadAgainAfterALoad(t *testing.T) {
	svc := newFakePinned()
	k := agentPin(svc, 120, "bump the label driver", "Ship it with the kiosk build, or hold it?")
	personPin(svc, 60, "lunch order at noon")
	svc.pins[k] = pinned.Pin{Key: k, PinnedAt: pinClock.Add(-48 * time.Hour),
		VerdictKey: workingJudgeKey(agentLastMsg{ts: pinnedAgo(119), authorID: "UBOT", text: "Ship it with the kiosk build, or hold it?"}), VerdictState: pinned.AgentBlocked}
	a, _, _ := newAgentTestApp(t)
	withWorkingJudge(a)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.SetPinnedThreadService(svc)
	loadPinsUnread(t, a, svc)
	if got := sidebarText(a, now); got != "needs[m120] list[m60] working[] snoozed[] settled[]" {
		t.Fatalf("after the load: %s; want the stored verdict to keep it in Needs", got)
	}
	if w := pinned.WordOf(pinnedFacts(t, a, k), now); w.Kind != pinned.KindChecking {
		t.Errorf("word %+v; want Checking", w)
	}
	a.Update(PinnedThreadReadMsg{Key: k, Thread: svc.threads[k]})
	if w := pinned.WordOf(pinnedFacts(t, a, k), now); w.Kind != pinned.KindAgentWaits {
		t.Errorf("after the read: %+v; want Waits for you", w)
	}
	if got := sidebarText(a, now); got != "needs[m120] list[m60] working[] snoozed[] settled[]" {
		t.Errorf("after the read: %s", got)
	}
}

// While the socket is down nothing moves and slk says since when; when
// it is back, the rows hold until slk read each agent thread again.
func TestPinnedThreads_NothingMovesWhileOffline(t *testing.T) {
	svc := newFakePinned()
	old := personPin(svc, 300, "who has the van keys?")
	personPin(svc, 200, "the label printer jams")
	a, _, _, now := pinnedApp(t, svc)
	a.Update(ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateReconnecting)})
	if since, offline := a.pinnedOffline(); !offline || !since.Equal(*now) {
		t.Errorf("offline %v since %v; want offline since %v", offline, since, *now)
	}
	a.Update(pinReply(old, 5, "UHUMAN", "<@USELF> found them"))
	if got := sidebarText(a, *now); got != "needs[] list[m200 m300] working[] snoozed[] settled[]" {
		t.Errorf("offline: %s; want nothing moved", got)
	}
	a.Update(ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateConnected)})
	if _, offline := a.pinnedOffline(); offline {
		t.Error("still offline after reconnecting")
	}
	// No pinned thread has an agent to read again, so the rows take
	// their places at once: the mention that came while offline moves.
	if got := sidebarText(a, *now); got != "needs[m300] list[m200] working[] snoozed[] settled[]" {
		t.Errorf("back online: %s; want the mentioned thread in Needs", got)
	}
}

// herdr shows the most urgent pinned thread while one needs the user,
// over the tracked thread's state; when none does, the tracked thread's
// report comes back as before.
func TestPinnedThreads_HerdrShowsTheMostUrgentPinnedThread(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, log, _, _ := pinnedApp(t, svc)
	openAgentThread(a, "<@UBOT> please fix the ingest retries")
	from := len(log.lines)
	a.Update(pinReply(k, 4, "UHUMAN", "<@USELF> can you drive the van at 3?"))
	a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "101.0", ThreadTS: "100.0", UserID: "UHUMAN", Text: "and the label printer"}})
	a.Update(ThreadMarkedRemoteMsg{ChannelID: k.Channel, ThreadTS: k.Thread, LastRead: pinnedAgo(4), Read: true})
	want := []string{
		`report slack-claude @Claude "#kiosk-app @Claude please fix the ingest retries" blocked "Mentioned you: who has the van keys?"`,
		`report slack-claude @Claude "#kiosk-app @Claude please fix the ingest retries" working ""`,
	}
	if got := log.lines[from:]; !slices.Equal(got, want) {
		t.Errorf("herdr got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// With pinned threads loaded and none pinned, slk sends herdr and the
// judge exactly what it sent before pinned threads.
func TestPinnedThreads_WithNoPinsAgentReportsAreUnchanged(t *testing.T) {
	a, _, _ := newAgentTestApp(t)
	log := recordAgentCalls(a)
	a.SetPinnedThreadService(newFakePinned())
	a.Update(PinnedThreadsLoadedMsg{Team: "T1", Version: 1})
	if !a.pinnedActive() {
		t.Fatal("the empty pins did not load")
	}
	playAgentThreadDay(t, a, log)
	if got, want := strings.Join(log.lines, "\n"), strings.Join(agentThreadDayCalls, "\n"); got != want {
		t.Errorf("calls differ from the recording.\ngot:\n%s\n\nwant:\n%s", got, want)
	}
}

// Undo takes back each kind of move: the thread is as it was, in the
// slot it had, and the store holds what it held.
func TestPinnedThreads_UndoTakesBackEachMove(t *testing.T) {
	for _, c := range []struct {
		move   pinned.Move
		choice pinned.SnoozeChoice
		setup  []pinned.Move // moves made before, so this one applies
	}{
		{move: pinned.MovePin},
		{move: pinned.MoveUnpin},
		{move: pinned.MoveSettle},
		{move: pinned.MoveUnsettle, setup: []pinned.Move{pinned.MoveSettle}},
		{move: pinned.MoveSnooze, choice: pinned.Snooze3h},
		{move: pinned.MoveWake, setup: []pinned.Move{pinned.MoveSnooze}},
	} {
		t.Run(string(c.move), func(t *testing.T) {
			svc := newFakePinned()
			k := personPin(svc, 300, "who has the van keys?")
			personPin(svc, 200, "the label printer jams")
			personPin(svc, 100, "spring stock list")
			if c.move == pinned.MovePin {
				delete(svc.pins, k)
			}
			a, _, _, now := pinnedApp(t, svc)
			for _, m := range c.setup {
				if _, cmd, err := a.pinnedMove(m, k, pinned.SnoozeWoken); err != nil {
					t.Fatal(err)
				} else {
					drainCmds(cmd)
				}
				*now = now.Add(time.Minute)
			}
			before := sidebarText(a, *now)
			stored := svc.stored(k)
			notice, cmd, err := a.pinnedMove(c.move, k, c.choice)
			if err != nil {
				t.Fatal(err)
			}
			drainCmds(cmd)
			if notice.What == "" || !notice.Undo || notice.Ring != "C1/"+k.Thread {
				t.Errorf("notice %+v", notice)
			}
			moved := sidebarText(a, *now)
			if moved == before {
				t.Errorf("%s moved nothing: %s", c.move, moved)
			}
			*now = now.Add(time.Minute)
			cmd, err = a.undoPinnedMove(notice.ID)
			if err != nil {
				t.Fatal(err)
			}
			drainCmds(cmd)
			if got := sidebarText(a, *now); got != before {
				t.Errorf("after undo: %s; want %s", got, before)
			}
			if got := svc.stored(k); !samePin(got, stored) {
				t.Errorf("stored after undo %+v; want %+v", got, stored)
			}
			if _, err := a.undoPinnedMove(notice.ID); err == nil {
				t.Error("a second undo of the same move was taken")
			}
		})
	}
}

// Undo leaves a row alone that changed after the move.
func TestPinnedThreads_UndoRefusesARowThatChangedSince(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, _, _, _ := pinnedApp(t, svc)
	notice, _, err := a.pinnedMove(pinned.MoveSnooze, k, pinned.Snooze3h)
	if err != nil {
		t.Fatal(err)
	}
	a.Update(pinReply(k, 4, "UHUMAN", "<@USELF> can you drive the van at 3?"))
	if _, err := a.undoPinnedMove(notice.ID); err == nil {
		t.Error("undo took back a snooze the mention had already ended")
	}
}

// With no agent thread tracked, herdr's row names the pinned thread that
// needs the user, and reads idle once the user read it. herdr counts that
// blocked→idle edge as a finished turn and may light its done dot once.
func TestPinnedThreads_HerdrNamesThePinnedThreadWithNoneTracked(t *testing.T) {
	svc := newFakePinned()
	k := agentPin(svc, 120, "bump the label driver", "on it")
	a, log, _, _ := pinnedApp(t, svc)
	from := len(log.lines)
	a.Update(pinReply(k, 4, "UHUMAN", "<@USELF> the kiosk build is waiting on you"))
	a.Update(ThreadMarkedRemoteMsg{ChannelID: k.Channel, ThreadTS: k.Thread, LastRead: pinnedAgo(4), Read: true})
	want := []string{
		`report slack-claude @Claude "#kiosk-app @Claude bump the label driver" blocked "Mentioned you: @Claude bump the label driver"`,
		`report slack-claude @Claude "#kiosk-app @Claude bump the label driver" idle ""`,
	}
	if got := log.lines[from:]; !slices.Equal(got, want) {
		t.Errorf("herdr got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// When the store's version moves, slk reads the pins again: a thread
// another slk pinned joins (and is read from Slack), one it unpinned
// leaves, and one it snoozed is snoozed here too.
func TestPinnedThreads_AnotherSlksChangesArrive(t *testing.T) {
	svc := newFakePinned()
	keys := personPin(svc, 300, "who has the van keys?")
	printer := personPin(svc, 200, "the label printer jams")
	a, _, _, now := pinnedApp(t, svc)
	stock := personPin(svc, 100, "spring stock list")
	delete(svc.pins, printer)
	p := svc.pins[keys]
	p.SnoozeUntil = pinClock.Add(3 * time.Hour)
	svc.pins[keys] = p
	svc.version = 7
	runPinned(a, reducePinnedOnly(a, PinnedVersionMsg{Version: 7}))
	if got := sidebarText(a, *now); got != "needs[] list[m100] working[] snoozed[m300] settled[]" {
		t.Errorf("after the other slk's changes: %s", got)
	}
	if !slices.Contains(svc.reads, stock) {
		t.Errorf("the new pin was not read from Slack: %v", svc.reads)
	}
	if cmd := reducePinnedOnly(a, PinnedVersionMsg{Version: 7}); cmd != nil {
		t.Error("an unchanged version read the pins again")
	}
}

// runPinned runs cmd, feeds its messages to App.Update, and so on until
// nothing more comes back.
func runPinned(a *App, cmd tea.Cmd) {
	for msgs := drainCmds(cmd); len(msgs) > 0; {
		m := msgs[0]
		msgs = append(msgs[1:], drainCmds(reducePinnedOnly(a, m))...)
	}
}

// reducePinnedOnly runs msg through App.Update and answers its Cmd.
func reducePinnedOnly(a *App, msg tea.Msg) tea.Cmd {
	_, cmd := a.Update(msg)
	return cmd
}

// Another workspace's pins are not pinned threads here: a switch drops
// them, and every action on one is refused.
func TestPinnedThreads_ASwitchOfWorkspaceDropsThePins(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, _, _, now := pinnedApp(t, svc)
	a.activeTeamID = "T2"
	a.applyActiveConnState()
	if _, ok := a.pinnedThread(k); ok {
		t.Error("T1's pin is still a pinned thread in T2")
	}
	if s, threads, _ := a.pinnedView(*now); len(s.Top) != 0 || len(threads) != 0 {
		t.Errorf("T2's view holds %v", s)
	}
	if _, _, err := a.pinnedMove(pinned.MoveSettle, k, ""); err == nil {
		t.Error("settled a thread of another workspace")
	}
}

// The round of reads a load starts goes open thread first, then the
// sidebar's order: needs, list, working, snoozed, settled.
func TestPinnedThreads_ALoadReadsEachThreadInTheSidebarsOrder(t *testing.T) {
	svc := newFakePinned()
	working := agentPin(svc, 500, "rebuild the price cache", "Rebuilding it now")
	p := svc.pins[working]
	p.VerdictKey = workingJudgeKey(agentLastMsg{ts: pinnedAgo(499), authorID: "UBOT", text: "Rebuilding it now"})
	p.VerdictState = pinned.AgentState(AgentWorking)
	svc.pins[working] = p
	needs := personPin(svc, 400, "who has the van keys?")
	th := svc.threads[needs]
	th.Replies = []messages.MessageItem{{TS: pinnedAgo(390), ThreadTS: needs.Thread, UserID: "UHUMAN", Text: "<@USELF> can you drive at 3?"}}
	svc.threads[needs] = th
	list := personPin(svc, 300, "the label printer jams")
	snoozed := personPin(svc, 250, "spring stock list")
	p = svc.pins[snoozed]
	p.SnoozeUntil = pinClock.Add(2 * time.Hour)
	svc.pins[snoozed] = p
	settled := personPin(svc, 200, "lunch order at noon")
	p = svc.pins[settled]
	p.SettledAt = pinClock.Add(-time.Hour)
	svc.pins[settled] = p
	open := personPin(svc, 100, "the shop's opening hours")

	a, _, _ := newAgentTestApp(t)
	withWorkingJudge(a)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.SetPinnedThreadService(svc)
	o := svc.threads[open]
	a.setThreadPanel(o.Root, o.Replies, open.Channel, open.Thread)
	loadPins(t, a, svc)

	want := []pinned.Key{open, needs, list, working, snoozed, settled}
	if !slices.Equal(svc.reads, want) {
		t.Errorf("read %v; want %v (open, needs, list, working, snoozed, settled)", svc.reads, want)
	}
	if got := sidebarText(a, now); got != "needs[m400] list[m100 m300] working[m500] snoozed[m250] settled[m200]" {
		t.Errorf("sidebar %s", got)
	}
}

// The socket coming back after a gap starts a round of reads; a socket
// that was never down does not.
func TestPinnedThreads_TheSocketBackReadsEachThreadAgain(t *testing.T) {
	svc := newFakePinned()
	k := agentPin(svc, 120, "bump the label driver", "Done, driver 4.2 is in")
	a, _, _, _ := pinnedApp(t, svc)
	runPinned(a, reducePinnedOnly(a, ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateConnected)}))
	if len(svc.reads) != 0 {
		t.Fatalf("read %v with no gap", svc.reads)
	}
	a.Update(ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateReconnecting)}) // its Cmd is the statusbar's countdown
	runPinned(a, reducePinnedOnly(a, ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateConnected)}))
	if !slices.Equal(svc.reads, []pinned.Key{k}) {
		t.Errorf("after the gap read %v; want [%v]", svc.reads, k)
	}
}

// A read that failed (a 429 after the round's tries) ends "Checking":
// the row shows what slk knew.
func TestPinnedThreads_AFailedReadEndsChecking(t *testing.T) {
	svc := newFakePinned()
	k := agentPin(svc, 120, "bump the label driver", "Done, driver 4.2 is in")
	a, _, _ := newAgentTestApp(t)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.SetPinnedThreadService(svc)
	loadPinsUnread(t, a, svc)
	if w := pinned.WordOf(pinnedFacts(t, a, k), now); w.Kind != pinned.KindChecking {
		t.Fatalf("before the read: %+v; want Checking", w)
	}
	a.Update(PinnedThreadReadMsg{Key: k, Err: &core.RateLimitedError{}})
	if w := pinned.WordOf(pinnedFacts(t, a, k), now); w.Kind == pinned.KindChecking {
		t.Errorf("after a failed read: %+v; want what slk knew", w)
	}
}

// This slk's own writes come back as a version; that echo reads nothing.
// Another slk's write does.
func TestPinnedThreads_TheEchoOfItsOwnWriteReadsNothing(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, _, _, _ := pinnedApp(t, svc)
	_, cmd, err := a.pinnedMove(pinned.MoveSettle, k, "")
	if err != nil {
		t.Fatal(err)
	}
	runPinned(a, cmd)
	waitPinnedWrites(a)
	listed := svc.listed
	if cmd := reducePinnedOnly(a, PinnedVersionMsg{Version: svc.version}); cmd != nil {
		runPinned(a, cmd)
	}
	if svc.listed != listed {
		t.Errorf("its own write's echo read the pins %d more times", svc.listed-listed)
	}
	svc.mu.Lock()
	svc.version++
	svc.mu.Unlock()
	runPinned(a, reducePinnedOnly(a, PinnedVersionMsg{Version: svc.version}))
	if svc.listed != listed+1 {
		t.Errorf("another slk's write read the pins %d times; want once", svc.listed-listed)
	}
}

// A move made at a time with a fraction of a second can still be undone
// after the store gives the pin back in whole seconds.
func TestPinnedThreads_UndoAfterTheStoreGivesThePinBack(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	other := personPin(svc, 200, "the label printer jams")
	a, _, _, now := pinnedApp(t, svc)
	*now = now.Add(300 * time.Millisecond)
	notice, cmd, err := a.pinnedMove(pinned.MoveSettle, k, "")
	if err != nil {
		t.Fatal(err)
	}
	runPinned(a, cmd)
	waitPinnedWrites(a)
	svc.mu.Lock()
	p := svc.pins[other]
	p.SettledAt = time.Unix(pinClock.Unix(), 0)
	svc.pins[other] = p
	svc.version++
	svc.mu.Unlock()
	runPinned(a, reducePinnedOnly(a, PinnedVersionMsg{Version: svc.version}))
	if _, err := a.undoPinnedMove(notice.ID); err != nil {
		t.Errorf("undo after the store gave the pin back: %v", err)
	}
}

// A read of a workspace that is no longer active changes nothing.
func TestPinnedThreads_AReadOfAnotherWorkspaceIsIgnored(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, _, _, _ := pinnedApp(t, svc)
	a.activeTeamID = "T2"
	a.applyActiveConnState()
	gen := a.pinnedThreads.gen
	runPinned(a, reducePinnedOnly(a, PinnedThreadReadMsg{Key: k, Thread: svc.threads[k]}))
	if a.pinnedThreads.gen != gen || len(a.pinnedThreads.entries) != 0 {
		t.Errorf("a read of T1 in T2 changed the pins: gen %d to %d, %d entries", gen, a.pinnedThreads.gen, len(a.pinnedThreads.entries))
	}
}

// slk never looks a user up in Update: a load waits for the users it
// names, and a user met in a live event reads by id until the next Cmd
// looks them up.
func TestPinnedThreads_UsersAreLookedUpOffTheUpdateLoop(t *testing.T) {
	svc := newFakePinned()
	agent := agentPin(svc, 300, "bump the label driver", "Done, driver 4.2 is in")
	k := personPin(svc, 200, "who has the van keys?")
	a, _, _ := newAgentTestApp(t)
	withWorkingJudge(a)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.SetPinnedThreadService(svc)
	update := func(msg tea.Msg) tea.Cmd {
		svc.onLoop.Store(true)
		defer svc.onLoop.Store(false)
		_, cmd := a.Update(msg)
		return cmd
	}
	run := func(cmd tea.Cmd) {
		for msgs := drainCmds(cmd); len(msgs) > 0; {
			m := msgs[0]
			msgs = append(msgs[1:], drainCmds(update(m))...)
		}
	}
	pins, _ := svc.Pins("T1")
	run(update(PinnedThreadsLoadedMsg{Team: "T1", Pins: pins, Threads: svc.threads, Version: svc.version}))
	if f := pinnedFacts(t, a, agent); f.Facts.AgentName != "Claude" {
		t.Errorf("the agent thread's agent %q; want Claude, found before the load was taken", f.Facts.AgentName)
	}
	cmd := update(pinReply(k, 5, "UNEW", "<@USELF> the keys are on the hook"))
	if f := pinnedFacts(t, a, k); f.Facts.Mention == nil || f.Facts.Mention.Name != "UNEW" {
		t.Errorf("before the lookup, mention %+v; want it by id", f.Facts.Mention)
	}
	svc.onLoop.Store(true)
	_, cmd2, err := a.pinnedMove(pinned.MoveSnooze, agent, pinned.SnoozeWoken)
	svc.onLoop.Store(false)
	if err != nil {
		t.Fatal(err)
	}
	run(tea.Batch(cmd, cmd2))
	if f := pinnedFacts(t, a, k); f.Facts.Mention == nil || f.Facts.Mention.Name != "Tobias Wren" {
		t.Errorf("after the lookup, mention %+v; want Tobias Wren", f.Facts.Mention)
	}
	if len(svc.looksOnLoop) != 0 {
		t.Errorf("looked up %v in Update", svc.looksOnLoop)
	}
}
