package ui

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// A thread with no Slack thread (docs/fork.md, "A thread with no Slack
// thread"), beside the bike shop's pinned Slack threads.

// noSlackThread is the thread with no Slack thread whose id is id, in T1.
func noSlackThread(id string) pinned.Key { return pinned.Key{Team: "T1", Thread: id} }

// noSlackService is the pins' store with groups and titles, as cmd/slk's
// is, and a record of every step that goes to Slack or to what slk
// cached of Slack: each cached thread asked for, each read, each
// question of membership.
type noSlackService struct {
	*groupsService
	titles *titleService
	smu    sync.Mutex
	slack  []string
}

func newNoSlackService() *noSlackService {
	g := newGroupsService()
	return &noSlackService{groupsService: g, titles: &titleService{fakePinnedService: g.fakePinnedService, claimedAt: map[pinned.Key]time.Time{}, failures: map[pinned.Key]int{}}}
}

func (s *noSlackService) step(what string, k pinned.Key) {
	s.smu.Lock()
	defer s.smu.Unlock()
	s.slack = append(s.slack, what+" "+k.Channel+"/"+k.Thread)
}

func (s *noSlackService) steps() []string {
	s.smu.Lock()
	defer s.smu.Unlock()
	return slices.Clone(s.slack)
}

// SavePin keeps what the cache keeps of a pin already stored: its group,
// its titles and its first prompt.
func (s *noSlackService) SavePin(p pinned.Pin) error {
	s.mu.Lock()
	if old, ok := s.pins[p.Key]; ok {
		p.ThreadGroup, p.AutoTitle, p.TypedTitle = old.ThreadGroup, old.AutoTitle, old.TypedTitle
		if old.FirstPrompt != "" {
			p.FirstPrompt = old.FirstPrompt
		}
	}
	s.mu.Unlock()
	return s.fakePinnedService.SavePin(p)
}

func (s *noSlackService) CachedThread(k pinned.Key) (CachedThread, error) {
	s.step("cached", k)
	return s.fakePinnedService.CachedThread(k)
}

func (s *noSlackService) ReadThread(ctx context.Context, k pinned.Key) (CachedThread, error) {
	s.step("read", k)
	return s.fakePinnedService.ReadThread(ctx, k)
}

func (s *noSlackService) Member(team, channel string) bool {
	s.step("member", pinned.Key{Team: team, Channel: channel})
	return true
}

func (s *noSlackService) ClaimTitle(k pinned.Key, now time.Time, wait, most time.Duration) (bool, error) {
	return s.titles.ClaimTitle(k, now, wait, most)
}
func (s *noSlackService) TitleFailed(k pinned.Key) error { return s.titles.TitleFailed(k) }
func (s *noSlackService) SaveAutoTitle(k pinned.Key, title string, asked bool) (bool, error) {
	return s.titles.SaveAutoTitle(k, title, asked)
}
func (s *noSlackService) SaveTypedTitle(k pinned.Key, typed string) error {
	return s.titles.SaveTypedTitle(k, typed)
}

// noSlackApp is an App in herdr with the judge and the titles' model
// installed, and svc's pins loaded as slk's start loads them.
func noSlackApp(t *testing.T, svc *noSlackService) (*App, *agentCallLog, *titleCalls, *time.Time) {
	t.Helper()
	a, _, _ := newAgentTestApp(t)
	log := recordAgentCalls(a)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	calls := &titleCalls{}
	a.SetPinnedTitler(func(k pinned.Key, transcript, fallbackID string, gen uint64, reviewOpen bool) {
		*calls = append(*calls, titleCall{k, transcript, fallbackID, gen, reviewOpen})
	})
	a.SetPinnedThreadService(svc)
	runPinned(a, reducePinnedOnly(a, loadPinnedThreadsFrom(svc, "T1")))
	waitPinnedWrites(a)
	return a, log, calls, &now
}

// noSlackPageApp is pageApp's App with svc's pins loaded as slk's start
// loads them, the page reading.
func noSlackPageApp(t *testing.T, svc *noSlackService) (*App, string) {
	t.Helper()
	a, _, pageURL := pageApp(t, nil)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	a.SetPinnedThreadService(svc)
	runPinned(a, reducePinnedOnly(a, loadPinnedThreadsFrom(svc, "T1")))
	a.Update(threadPageNoopMsg{})
	return a, pageURL
}

// placeOf is the sidebar's group that holds k, "" when none does.
func placeOf(a *App, k pinned.Key) string {
	s, _, _ := a.pinnedView(a.now())
	for _, g := range []struct {
		name string
		keys []pinned.Key
	}{{"needs", s.Top[:s.Needs]}, {"list", s.Top[s.Needs:]}, {"quiet", s.QuietBelow}, {"working", s.Working}, {"snoozed", s.Snoozed}, {"settled", s.Settled}} {
		if slices.Contains(g.keys, k) {
			return g.name
		}
	}
	return ""
}

// slk takes no Slack step for a thread with no Slack thread: at the
// load, in the round of reads, when it is made, when another slk made
// it, after the socket came back, and when titles and verdicts are
// asked, every step names the Slack thread beside it and none names it.
// It never reads "Checking", and its title is his first prompt.
func TestNoSlackThread_NoStepReachesSlack(t *testing.T) {
	svc := newNoSlackService()
	driver := agentPin(svc.fakePinnedService, 120, "bump the label driver", "on it")
	stored := noSlackThread("t-k3m9x2p7q1bz")
	svc.pins[stored] = pinned.Pin{Key: stored, PinnedAt: pinClock.Add(-time.Hour), FirstPrompt: "tidy the label printer's driver"}
	a, log, calls, _ := noSlackApp(t, svc)

	made := noSlackThread("t-b7w2c9d4f6gh")
	_, cmd, err := a.pinnedMove(pinned.MovePin, made, "")
	if err != nil {
		t.Fatalf("making a thread with no Slack thread: %v", err)
	}
	runPinned(a, cmd)
	waitPinnedWrites(a)
	if got := svc.stored(made); got.Key != made || got.PinnedAt.IsZero() {
		t.Errorf("the thread made is stored as %+v", got)
	}

	others := noSlackThread("t-z5y4x3w2v1u0")
	svc.mu.Lock()
	svc.pins[others] = pinned.Pin{Key: others, PinnedAt: pinClock, FirstPrompt: "which bikes are due a service?"}
	svc.version++
	version := svc.version
	svc.mu.Unlock()
	runPinned(a, reducePinnedOnly(a, PinnedVersionMsg{Version: version}))
	waitPinnedWrites(a)

	a.Update(ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateReconnecting)})
	runPinned(a, reducePinnedOnly(a, ConnectionStateMsg{TeamID: "T1", State: int(statusbar.StateConnected)}))
	a.Update(pinReply(driver, 2, "UBOT", "driver 4.2 is ready. Ship it with the kiosk build, or hold it?"))

	for _, k := range []pinned.Key{stored, made, others} {
		th := pinnedFacts(t, a, k)
		if !th.Facts.Checked {
			t.Errorf("%s reads Checking: there is nothing of it to read", k.Thread)
		}
		if th.Facts.Title != svc.stored(k).FirstPrompt {
			t.Errorf("%s is titled %q; want his first prompt %q", k.Thread, th.Facts.Title, svc.stored(k).FirstPrompt)
		}
		if got, want := placeOf(a, k), "list"; got != want {
			t.Errorf("%s is in %q; want %q", k.Thread, got, want)
		}
	}

	steps := svc.steps()
	for _, want := range []string{"cached C1/" + driver.Thread, "read C1/" + driver.Thread} {
		if !slices.Contains(steps, want) {
			t.Errorf("the Slack thread beside it had no %q: %v", want, steps)
		}
	}
	if n := len(slices.DeleteFunc(slices.Clone(steps), func(s string) bool { return s != "read C1/"+driver.Thread })); n < 2 {
		t.Errorf("the Slack thread was read %d times; want at the load and after the socket came back", n)
	}
	for _, s := range steps {
		if !strings.HasSuffix(s, " C1/"+driver.Thread) {
			t.Errorf("a step for a thread with no Slack thread: %q", s)
		}
	}
	if len(log.judged) == 0 || len(*calls) == 0 {
		t.Fatalf("the Slack thread beside it was judged %d times and asked a title %d times; want both", len(log.judged), len(*calls))
	}
	for _, j := range log.judged {
		if j.channelID != "C1" || j.threadTS != driver.Thread {
			t.Errorf("a verdict was asked for %s/%s", j.channelID, j.threadTS)
		}
	}
	for _, c := range *calls {
		if c.key != driver {
			t.Errorf("a title was asked for %+v", c.key)
		}
	}
	if got := svc.titles.claims; !slices.Equal(got, []pinned.Key{driver}) {
		t.Errorf("titles claimed for %+v; want the Slack thread's only", got)
	}
}

// Each move the page makes on a pinned Slack thread it makes on a thread
// with no Slack thread, through the same actions, and leaves it where it
// leaves the Slack thread: settled, back, snoozed, woken, in a group and
// out of it, renamed and back to his first prompt, removed, and back
// with Undo.
func TestNoSlackThread_ThePagesMovesAreAPinnedSlackThreads(t *testing.T) {
	svc := newNoSlackService()
	keys := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	thread := noSlackThread("t-k3m9x2p7q1bz")
	svc.pins[thread] = pinned.Pin{Key: thread, PinnedAt: pinClock.Add(-time.Hour), FirstPrompt: "tidy the label printer's driver"}
	a, pageURL := noSlackPageApp(t, svc)
	n := 0
	both := func(typ, fields, place string) {
		t.Helper()
		for _, k := range []pinned.Key{keys, thread} {
			n++
			if state, why := postPinned(t, a, pageURL, fmt.Sprintf("m%d", n), typ, "T1", k, fields); state != "done" {
				t.Fatalf("%s on %s%s: %s %q", typ, k.Channel, k.Thread, state, why)
			}
		}
		if got, want := placeOf(a, thread), placeOf(a, keys); got != want || got != place {
			t.Errorf("after %s: the thread with no Slack thread is in %q, the Slack thread in %q; want both in %q", typ, got, want, place)
		}
	}
	both(gui.ActionSettleThread, ``, "settled")
	if got := svc.stored(thread); got.SettledAt.IsZero() || got.FirstPrompt == "" {
		t.Errorf("settled, it is stored as %+v", got)
	}
	both(gui.ActionUnsettleThread, ``, "list")
	both(gui.ActionSnoozeThread, `,"until":"1h"`, "snoozed")
	both(gui.ActionWakeThread, ``, "list")

	both(gui.ActionNewThreadGroup, `,"name":"Printers"`, "list")
	group := pinnedFacts(t, a, thread).ThreadGroup
	if group == 0 || pinnedFacts(t, a, keys).ThreadGroup != group || svc.stored(thread).ThreadGroup != group {
		t.Fatalf("after the new group: %d here, %d stored, the Slack thread in %d", group, svc.stored(thread).ThreadGroup, pinnedFacts(t, a, keys).ThreadGroup)
	}
	// The Slack thread leaves: the group lives on with the thread with no
	// Slack thread alone in it, and takes the Slack thread back.
	for i, to := range []int64{0, group} {
		if state, why := postPinned(t, a, pageURL, fmt.Sprintf("g%d", i), gui.ActionSetThreadGroup, "T1", keys, fmt.Sprintf(`,"group":%d`, to)); state != "done" {
			t.Fatalf("the Slack thread to group %d: %s %q", to, state, why)
		}
		if _, ok := a.pinnedGroup(group); !ok || pinnedFacts(t, a, thread).ThreadGroup != group {
			t.Fatalf("with the Slack thread in group %d, the group is gone or lost its other thread", to)
		}
	}
	if state, why := postPinned(t, a, pageURL, "ungroup", gui.ActionUngroupThreads, "T1", pinned.Key{}, fmt.Sprintf(`,"group":%d`, group)); state != "done" {
		t.Fatalf("ungroup: %s %q", state, why)
	}
	if got := pinnedFacts(t, a, thread).ThreadGroup + svc.stored(thread).ThreadGroup; got != 0 {
		t.Errorf("after Ungroup it is still in a group")
	}

	both(gui.ActionRenameThread, `,"title":"Printer driver"`, "list")
	if got := pinnedFacts(t, a, thread).Facts.Title; got != "Printer driver" || svc.stored(thread).TypedTitle != got {
		t.Errorf("renamed, it is titled %q and stored as %+v", got, svc.stored(thread))
	}
	both(gui.ActionRenameThread, `,"title":""`, "list")
	if got := pinnedFacts(t, a, thread).Facts.Title; got != "tidy the label printer's driver" {
		t.Errorf("with the typed title taken away it is titled %q; want his first prompt", got)
	}

	before := svc.stored(thread)
	both(gui.ActionUnpinThread, ``, "")
	if _, ok := a.pinnedThread(thread); ok || svc.stored(thread) != (pinned.Pin{}) {
		t.Fatalf("removed, it is still a thread: stored %+v", svc.stored(thread))
	}
	cmd, err := a.undoPinnedMove(a.pinnedThreads.lastMove)
	if err != nil {
		t.Fatalf("undo of the removal: %v", err)
	}
	runPinned(a, cmd)
	waitPinnedWrites(a)
	if got := svc.stored(thread); !samePin(got, before) || placeOf(a, thread) != "list" {
		t.Errorf("after Undo it is stored as %+v in %q; want %+v in the list", got, placeOf(a, thread), before)
	}
	for _, s := range svc.steps() {
		if !strings.HasSuffix(s, " C1/"+keys.Thread) {
			t.Errorf("a step for the thread with no Slack thread: %q", s)
		}
	}
}

// An action that reads Slack by the thread's key (opening it in slk's
// thread panel, starting a session with its link, Auto rename from its
// text) is refused for a thread with no Slack thread, in words that say
// why, and asks Slack nothing; on the Slack thread beside it the same
// action is not refused for that.
func TestNoSlackThread_ActionsThatReadSlackAreRefused(t *testing.T) {
	svc := newNoSlackService()
	keys := personPin(svc.fakePinnedService, 300, "who has the van keys?")
	thread := noSlackThread("t-k3m9x2p7q1bz")
	svc.pins[thread] = pinned.Pin{Key: thread, PinnedAt: pinClock.Add(-time.Hour)}
	a, pageURL := noSlackPageApp(t, svc)
	fakes := &followFakes{fail: map[string]error{}}
	a.SetSessionHost(fakeSessionHost{fakes}, testSessionConfig)
	const why = "That thread has no Slack thread, so nothing was done."
	for i, typ := range []string{gui.ActionOpenPinnedThread, gui.ActionStartSession, gui.ActionAutoRenameThread} {
		if state, reason := postPinned(t, a, pageURL, fmt.Sprintf("n%d", i), typ, "T1", thread, ``); state != "refused" || reason != why {
			t.Errorf("%s on the thread with no Slack thread: %s %q; want refused %q", typ, state, reason, why)
		}
		if state, reason := postPinned(t, a, pageURL, fmt.Sprintf("s%d", i), typ, "T1", keys, ``); state == "" || reason == why {
			t.Errorf("%s on the Slack thread: %s %q", typ, state, reason)
		}
	}
	if got := fakes.calls(); strings.Contains(got, thread.Thread) {
		t.Errorf("the host was asked %s", got)
	}
	for _, s := range svc.steps() {
		if !strings.HasSuffix(s, " C1/"+keys.Thread) {
			t.Errorf("a step for the thread with no Slack thread: %q", s)
		}
	}
	if got := a.threadPanel.ChannelID() + "/" + a.threadPanel.ThreadTS(); strings.Contains(got, thread.Thread) {
		t.Errorf("the thread panel shows %s", got)
	}
}

// The judge is never asked about a thread with no Slack thread, even
// when an agent's post arrives under its key as a Slack message does
// (which nothing sends today): the same post in the Slack thread beside
// it is judged.
func TestNoSlackThread_TheJudgeIsNeverAsked(t *testing.T) {
	svc := newNoSlackService()
	driver := agentPin(svc.fakePinnedService, 120, "bump the label driver", "on it")
	thread := noSlackThread("t-k3m9x2p7q1bz")
	svc.pins[thread] = pinned.Pin{Key: thread, PinnedAt: pinClock.Add(-time.Hour)}
	a, log, _, _ := noSlackApp(t, svc)
	before := len(log.judged)
	for _, k := range []pinned.Key{thread, driver} {
		a.Update(pinReply(k, 2, "UBOT", "driver 4.2 is ready. Ship it with the kiosk build, or hold it?"))
	}
	if e := a.pinnedThreads.entries[thread]; e.bot != "UBOT" || e.track.lastMsg.ts != pinnedAgo(2) {
		t.Fatalf("the post did not reach the thread's track: bot %q, newest %q", e.bot, e.track.lastMsg.ts)
	}
	asked := log.judged[before:]
	if len(asked) != 1 || asked[0].channelID != "C1" || asked[0].threadTS != driver.Thread {
		t.Errorf("the judge was asked %+v; want once, about the Slack thread", asked)
	}
}

// olderKeyOfSession is keyOfSession as main has it at b1fd950b
// (internal/ui/threadpage_session_fork.go:112), verbatim: the only way
// an older slk turns a host's key into a thread. Its four callers there
// (sessionWelcomed, sessionsUnpinned, welcomedUntaken, claudeEvent) each
// drop a key it refuses.
func olderKeyOfSession(s string) (pinned.Key, bool) {
	parts := strings.Split(s, "/")
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return pinned.Key{}, false
	}
	return pinned.Key{Team: parts[0], Channel: parts[1], Thread: parts[2]}, true
}

// The host names a thread with no Slack thread "<team>//<id>". This slk
// reads that key back as the thread; an older slk's keyOfSession refuses
// it, so an older slk on the same host neither takes the session up nor
// stops it. A key with no channel that is no thread's id is nobody's.
func TestKeyOfSession_AThreadWithNoSlackThread(t *testing.T) {
	k := noSlackThread("t-k3m9x2p7q1bz")
	key := sessionKey(k)
	if key != "T1//t-k3m9x2p7q1bz" {
		t.Fatalf("the host's key is %q", key)
	}
	if got, ok := keyOfSession(key); !ok || got != k {
		t.Errorf("keyOfSession(%q) = %+v, %v; want the thread", key, got, ok)
	}
	if got, ok := olderKeyOfSession(key); ok {
		t.Errorf("an older slk reads %q as %+v; want it refused", key, got)
	}
	slack := pinKey("1638950000.000100")
	for _, f := range []func(string) (pinned.Key, bool){keyOfSession, olderKeyOfSession} {
		if got, ok := f(sessionKey(slack)); !ok || got != slack {
			t.Errorf("a Slack thread's key reads as %+v, %v", got, ok)
		}
	}
	for _, bad := range []string{"T1//1638950000.000100", "T1//t-short", "T1//", "//t-k3m9x2p7q1bz", "T1/t-k3m9x2p7q1bz"} {
		if got, ok := keyOfSession(bad); ok {
			t.Errorf("keyOfSession(%q) = %+v; want it refused", bad, got)
		}
	}
}

// A session the host runs for a thread with no Slack thread is taken up
// from the welcome and runs on: its thread is among the pins, so it is
// not one "pinned nowhere". The same session with its thread removed is
// stopped, as a Slack thread's is.
func TestWelcome_ASessionOfAThreadWithNoSlackThreadIsTakenUpAndRunsOn(t *testing.T) {
	k := noSlackThread("t-k3m9x2p7q1bz")
	sid := claudesession.NewSessionID()
	running := claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: sid, Folder: "/src/kiosk", N: 40, InTurn: true}
	app := func(pinnedHere bool) (*App, *followFakes) {
		store := newFakeRecords()
		store.recs[k] = claudesession.Record{Team: k.Team, Thread: k.Thread, SessionID: sid, Folder: "/src/kiosk", Options: ranWith,
			StartedAt: pinClock.Add(-time.Hour), State: pinned.StateWorking, StateAt: pinClock.Add(-time.Minute)}
		a, fakes, _, _, _ := recordApp(t, store)
		if pinnedHere {
			svc := a.pinnedThreads.svc.(*fakePinnedService)
			svc.pins[k] = pinned.Pin{Key: k, PinnedAt: pinClock}
			loadPins(t, a, svc)
		}
		welcome(a, running)
		return a, fakes
	}

	a, fakes := app(true)
	if tr := a.followTranscript(k); tr == nil || tr.State != pinned.StateWorking {
		t.Fatalf("the session was not taken up: %+v", tr)
	}
	if got := pinnedFacts(t, a, k).Session.State; got != pinned.StateWorking {
		t.Errorf("its thread carries a session in state %q", got)
	}
	if got := fakes.calls(); strings.Contains(got, "stop") {
		t.Errorf("the host was asked %s", got)
	}

	_, fakes = app(false)
	if got := fakes.calls(); !strings.Contains(got, "stop "+sessionKey(k)) {
		t.Errorf("with its thread removed the host was asked %s; want its session stopped", got)
	}
}
