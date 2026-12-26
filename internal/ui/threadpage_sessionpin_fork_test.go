package ui

import (
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A session needs a pin: a start or a continue on a thread the sidebar
// lists without one pins it first, the request goes to the claude host
// only once the store took the pin, and every unpin stops the session,
// the one that keeps the thread listed too.

// gatedPins is the pinned service over a cache whose SavePin waits for
// gate when there is one, and answers fail when that is set.
type gatedPins struct {
	*cachePinnedService
	gate chan struct{}
	fail error
	// notMember: he has not joined the conversations.
	notMember bool
}

func (s *gatedPins) SavePin(p pinned.Pin) error {
	if s.gate != nil {
		<-s.gate
	}
	if s.fail != nil {
		return s.fail
	}
	return s.cachePinnedService.SavePin(p)
}

// Member is the embedded service's, until notMember says he has not
// joined the thread's conversation.
func (s *gatedPins) Member(team, channel string) bool { return !s.notMember }

// listedFollowApp is recordApp's App with its pins kept in a cache file,
// where its thread k has no pin, and k listed without one.
func listedFollowApp(t *testing.T) (*App, *followFakes, *gatedPins, pinned.Key, string) {
	t.Helper()
	app, fakes, k, pageURL, _ := recordApp(t, newFakeRecords())
	db, err := cache.New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	svc := &gatedPins{cachePinnedService: &cachePinnedService{db: db}}
	app.SetPinnedThreadService(svc)
	runPinned(app, app.loadPinnedThreads("T1"))
	welcome(app)
	runPinned(app, app.showUnpinnedThread(k))
	waitPinnedWrites(app)
	if _, pinnedNow := app.pinnedThread(k); pinnedNow || app.unpinnedIndex(k) < 0 {
		t.Fatalf("the thread is pinned (%t) or not listed (%d)", pinnedNow, app.unpinnedIndex(k))
	}
	return app, fakes, svc, k, pageURL
}

// whereIs says where k is, here and in the store: "pinned", "listed",
// "both" or "neither", as "here/store".
func whereIs(t *testing.T, app *App, svc *gatedPins, k pinned.Key) string {
	t.Helper()
	word := func(pinnedNow, listed bool) string {
		switch {
		case pinnedNow && listed:
			return "both"
		case pinnedNow:
			return "pinned"
		case listed:
			return "listed"
		}
		return "neither"
	}
	_, here := app.pinnedThread(k)
	pins, list, err := svc.db.PinnedAndUnpinnedThreads(k.Team)
	if err != nil {
		t.Fatal(err)
	}
	return word(here, app.unpinnedIndex(k) >= 0) + "/" + word(
		slices.ContainsFunc(pins, func(p pinned.Pin) bool { return p.Key == k }),
		slices.ContainsFunc(list, func(u pinned.Unpinned) bool { return u.Key == k }))
}

// hostAsked is the host's requests of op.
func hostAsked(fakes *followFakes, op string) []string {
	fakes.mu.Lock()
	defer fakes.mu.Unlock()
	var out []string
	for _, c := range fakes.host {
		if strings.HasPrefix(c, op+" ") {
			out = append(out, c)
		}
	}
	return out
}

// s on a thread listed without a pin pins it and starts the session:
// the thread is pinned here and in the store and listed in neither, and
// the notice says it was pinned for its session, with Undo. Undo unpins
// it and stops the session it started: the thread is listed again.
func TestStartSession_OnAListedThreadPinsItFirst(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("after the start the thread is %s; want pinned, here and in the store", got)
	}
	if n := app.threadPage.pinned.notice; n == nil || n.What != pinned.PinnedForSession || !n.Undo || n.Ring != gui.PinnedKey(k) {
		t.Errorf("the notice is %+v; want %q on the thread, with Undo", n, pinned.PinnedForSession)
	}
	if got := hostAsked(fakes, "start"); len(got) != 1 || !strings.HasPrefix(got[0], "start "+sessionKey(k)+" ") {
		t.Fatalf("the host's starts: %q; want one, of the thread", got)
	}
	play(t, app, counted(t, "plain", k, "r1")[:4])

	if got := undoLast(t, app, pageURL, "z1", k); got != "done " {
		t.Fatalf("undo: %q", got)
	}
	if got := whereIs(t, app, svc, k); got != "listed/listed" {
		t.Errorf("after Undo the thread is %s; want listed, here and in the store", got)
	}
	if got := hostAsked(fakes, "stop"); len(got) != 1 || got[0] != "stop "+sessionKey(k) {
		t.Errorf("the host's stops: %q; want one, of the session the start started", got)
	}
}

// Undo of the pin a start made, pressed before the host has the
// session's process: the host refuses the stop ("the session is
// starting"), slk keeps that he ended it, and the stop goes once the
// host says the session started, though its thread has no pin by then.
// No session runs on a thread listed without a pin.
func TestStartSession_UndoBeforeTheHostStartedStopsTheSessionOnceItHas(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	fakes.mu.Lock()
	fakes.fail["stop"] = claudesession.RefusedError{Reason: hostSessionStarting}
	fakes.mu.Unlock()
	if got := undoLast(t, app, pageURL, "z1", k); got != "done " {
		t.Fatalf("undo: %q", got)
	}
	if got := whereIs(t, app, svc, k); got != "listed/listed" {
		t.Fatalf("after Undo the thread is %s; want listed, here and in the store", got)
	}
	refused := len(hostAsked(fakes, "stop"))
	fakes.mu.Lock()
	delete(fakes.fail, "stop")
	fakes.mu.Unlock()
	events := counted(t, "plain", k, "r1")
	started := slices.IndexFunc(events, func(e claudesession.Event) bool { return e.Started != nil })
	play(t, app, events[:started+1])
	if got := hostAsked(fakes, "stop"); len(got) != refused+1 || got[len(got)-1] != "stop "+sessionKey(k) {
		t.Errorf("once the host said the session started, its stops are %q (%d before); want one more, of the session on the thread with no pin", got, refused)
	}
}

// Undo of an unpin continues the session only once the store answered
// the write that pins the thread again: while that write waits the host
// is asked for nothing, whichever of the Undo's commands runs first,
// and a pin the store refuses continues nothing.
func TestUndo_OfAnUnpinContinuesOnlyOnceThePinIsStored(t *testing.T) {
	unpinned := func(t *testing.T) (*App, *followFakes, *gatedPins, pinned.Key) {
		t.Helper()
		app, fakes, svc, k, pageURL := listedFollowApp(t)
		followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
		play(t, app, counted(t, "plain", k, "r1")[:4])
		_, cmd, err := app.pinnedMove(pinned.MoveUnpinInPlace, k, "")
		if err != nil {
			t.Fatal(err)
		}
		runPinned(app, cmd)
		waitPinnedWrites(app)
		play(t, app, stoppedEvent(k, 5))
		return app, fakes, svc, k
	}
	undo := func(app *App, k pinned.Key) tea.Cmd {
		cmd, out := app.pageUndoThreadMove(gui.Action{Type: gui.ActionUndoThreadMove, ID: "z1",
			Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &gui.UndoThreadMove{Move: app.pinnedThreads.lastMove}})
		if out.State != gui.Done {
			t.Fatalf("the Undo answered %+v; want done", out)
		}
		return cmd
	}

	app, fakes, svc, k := unpinned(t)
	calls := len(fakes.host)
	svc.gate = make(chan struct{})
	drained := make(chan []tea.Msg, 1)
	cmd := undo(app, k)
	go func() { drained <- drainWorstOrder(cmd) }()
	time.Sleep(150 * time.Millisecond)
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Errorf("with the pin's write still waiting the host was asked: %q", got)
	}
	close(svc.gate)
	settleMoves(app, <-drained)
	waitPinnedWrites(app)
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("the thread is %s; want pinned, here and in the store", got)
	}
	if got := resumesSince(fakes, calls); len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+fakes.ids[0]+" ") {
		t.Errorf("once the pin was stored the host's resumes are %q; want one, of the session", got)
	}

	app, fakes, svc, k = unpinned(t)
	calls = len(fakes.host)
	svc.fail = errors.New("disk full")
	settleMoves(app, drainWorstOrder(undo(app, k)))
	waitPinnedWrites(app)
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Errorf("the store refused the pin and the host was asked all the same: %q", got)
	}
}

// The start goes to Slack and to the host only once the store answered
// the pin's write: while the write waits, nothing is asked of either,
// whichever of the act's commands runs first.
func TestStartSession_OnAListedThreadWaitsForThePinsWrite(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	readOptions(t, app, pageURL, k)
	asked := func() int {
		starts := len(hostAsked(fakes, "start"))
		fakes.mu.Lock()
		defer fakes.mu.Unlock()
		return len(fakes.asked) + starts
	}
	before := asked()
	svc.gate = make(chan struct{})
	cmd, out := app.pageStartSession(gui.Action{Type: gui.ActionStartSession, ID: "f1",
		Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &gui.SessionStart{Shown: app.follows.choiceOf(k).String()}})
	if out.State != gui.Pending {
		t.Fatalf("the start answered %+v; want pending", out)
	}
	drained := make(chan []tea.Msg, 1)
	go func() { drained <- drainWorstOrder(cmd) }()
	time.Sleep(150 * time.Millisecond)
	if got := asked(); got != before {
		t.Errorf("with the pin's write still waiting, %d requests went to Slack or the host", got-before)
	}
	close(svc.gate)
	settleMoves(app, <-drained)
	waitPinnedWrites(app)
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("the thread is %s; want pinned, here and in the store", got)
	}
	if got := hostAsked(fakes, "start"); len(got) != 1 {
		t.Errorf("the host's starts once the write was made: %q; want one", got)
	}
}

// A pin the store refuses starts nothing: the action fails and says the
// pin was not saved, the host is asked for nothing, and the thread is
// listed without a pin as it was.
func TestStartSession_APinTheStoreRefusesStartsNothing(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	svc.fail = errors.New("disk full")
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "failed "+sessionPinNotStored {
		t.Errorf("start: %q; want it failed, saying the pin was not saved", got)
	}
	waitPinnedWrites(app)
	if got := hostAsked(fakes, "start"); len(got) != 0 {
		t.Errorf("the host's starts: %q; want none", got)
	}
	if got := whereIs(t, app, svc, k); got != "listed/listed" {
		t.Errorf("the thread is %s; want listed, as it was", got)
	}
	if app.follows.starting[k] {
		t.Error("slk still shows a start on its way")
	}
}

// Unpinning the thread he is in stops its session as any unpin does and
// keeps the thread listed; Continue on it, listed, pins it again first
// and resumes the session once the store took the pin; and the Undo of
// the unpin in place does the same by itself.
func TestUnpinInPlace_StopsTheSessionAndContinuePinsFirst(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])

	unpinInPlace := func() {
		t.Helper()
		n, cmd, err := app.pinnedMove(pinned.MoveUnpinInPlace, k, "")
		if err != nil {
			t.Fatalf("the unpin in place: %v", err)
		}
		runPinned(app, cmd)
		waitPinnedWrites(app)
		if n.What != "Unpinned. Its Claude Code session stopped." || !n.Undo {
			t.Errorf("the notice is %+v; want an unpin's words, with Undo", n)
		}
	}
	unpinInPlace()
	if got := whereIs(t, app, svc, k); got != "listed/listed" {
		t.Fatalf("after the unpin in place the thread is %s; want listed, here and in the store", got)
	}
	if got := hostAsked(fakes, "stop"); len(got) != 1 || got[0] != "stop "+sessionKey(k) {
		t.Fatalf("the host's stops: %q; want one, of its session", got)
	}
	play(t, app, stoppedEvent(k, 5))
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Why != stoppedByReader {
		t.Fatalf("the session reads %+v; want stopped by him", v.Stopped)
	}

	// Continue, on the listed thread.
	calls := len(fakes.host)
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("Continue: %q", got)
	}
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("after Continue the thread is %s; want pinned, here and in the store", got)
	}
	if n := app.threadPage.pinned.notice; n == nil || n.What != pinned.PinnedForSession || !n.Undo {
		t.Errorf("the notice is %+v; want %q, with Undo", n, pinned.PinnedForSession)
	}
	if got := resumesSince(fakes, calls); len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+fakes.ids[0]+" ") {
		t.Fatalf("Continue's calls to the host: %q; want one resume of the session", got)
	}
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 6, Started: &claudesession.Started{Run: "r2", SessionID: fakes.ids[0], Folder: "/src/kiosk"}}})

	// The unpin in place again, and its Undo.
	unpinInPlace()
	play(t, app, stoppedEvent(k, 7))
	calls = len(fakes.host)
	if got := undoLast(t, app, pageURL, "z1", k); got != "done " {
		t.Fatalf("undo: %q", got)
	}
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("after Undo the thread is %s; want pinned, here and in the store", got)
	}
	if got := resumesSince(fakes, calls); len(got) != 1 {
		t.Errorf("Undo's calls to the host: %q; want one resume of the session", got)
	}
}

// A Continue whose pin the store refuses continues nothing.
func TestContinueSession_APinTheStoreRefusesContinuesNothing(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	_, cmd, err := app.pinnedMove(pinned.MoveUnpinInPlace, k, "")
	if err != nil {
		t.Fatal(err)
	}
	runPinned(app, cmd)
	waitPinnedWrites(app)
	play(t, app, stoppedEvent(k, 5))
	calls := len(fakes.host)
	svc.fail = errors.New("disk full")
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "failed "+sessionPinNotStored {
		t.Errorf("Continue: %q; want it failed, saying the pin was not saved", got)
	}
	waitPinnedWrites(app)
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Errorf("the host's resumes: %q; want none", got)
	}
	if got := whereIs(t, app, svc, k); got != "listed/listed" {
		t.Errorf("the thread is %s; want listed, as it was", got)
	}
	if tr := app.followTranscript(k); tr.State != pinned.StateStopped {
		t.Errorf("the session reads %s; want stopped, as it was", tr.State)
	}
}

// The Claude Code panel of a thread listed without a pin is the box
// before a session, as a pinned thread's is: s shows it, and it takes
// his first message, which starts the session.
func TestSessionPanel_AListedThreadHasTheBoxBeforeASession(t *testing.T) {
	app, _, _, k, pageURL := listedFollowApp(t)
	readOptions(t, app, pageURL, k)
	if v := panelOf(app, k); !v.Prestart || v.Message != gui.SessionMessageStarts || !v.CanFollow || v.Loading {
		t.Errorf("the listed thread's panel: prestart %t, message %q, can follow %t, loading %t; want the box that starts a session, with the follow, read", v.Prestart, v.Message, v.CanFollow, v.Loading)
	}
}

// His first message on a listed thread pins it first, as the follow
// does: the start goes to the host only once the store answered the
// pin's write, with his words as its first prompt, and the notice says
// the thread was pinned for its session.
func TestStartSession_WithAFirstMessageOnAListedThreadPinsItFirst(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	readOptions(t, app, pageURL, k)
	svc.gate = make(chan struct{})
	text := "Add a rain warning"
	cmd, out := app.pageStartSession(gui.Action{Type: gui.ActionStartSession, ID: "f1",
		Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &gui.SessionStart{Shown: app.follows.shownChoice(k).String(), Text: &text}})
	if out.State != gui.Pending {
		t.Fatalf("the start answered %+v; want pending", out)
	}
	drained := make(chan []tea.Msg, 1)
	go func() { drained <- drainWorstOrder(cmd) }()
	time.Sleep(150 * time.Millisecond)
	if got := hostAsked(fakes, "start"); len(got) != 0 {
		t.Errorf("with the pin's write still waiting, the host's starts: %q; want none", got)
	}
	if !app.follows.starting[k] {
		t.Error("while the pin's write waits slk does not hold the thread as starting: a second first message would start a second session")
	}
	close(svc.gate)
	settleMoves(app, <-drained)
	waitPinnedWrites(app)
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("the thread is %s; want pinned, here and in the store", got)
	}
	if n := app.threadPage.pinned.notice; n == nil || n.What != pinned.PinnedForSession || !n.Undo {
		t.Errorf("the notice is %+v; want %q, with Undo", n, pinned.PinnedForSession)
	}
	if got := hostAsked(fakes, "start"); len(got) != 1 || !strings.HasPrefix(got[0], "start "+sessionKey(k)+" ") || !strings.Contains(got[0], `"Add a rain warning"`) {
		t.Errorf("the host's starts once the write was made: %q; want one, of the thread, with his words", got)
	}
	if app.follows.starting[k] {
		t.Error("slk still holds the thread as starting")
	}
}

// His first message whose pin the store refuses starts nothing, and the
// thread is listed as it was.
func TestStartSession_WithAFirstMessage_APinTheStoreRefusesStartsNothing(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	readOptions(t, app, pageURL, k)
	svc.fail = errors.New("disk full")
	if got := startWith(t, app, pageURL, "f1", k, "Add a rain warning"); got != "failed "+sessionPinNotStored {
		t.Errorf("start: %q; want it failed, saying the pin was not saved", got)
	}
	waitPinnedWrites(app)
	if got := hostAsked(fakes, "start"); len(got) != 0 {
		t.Errorf("the host's starts: %q; want none", got)
	}
	if got := whereIs(t, app, svc, k); got != "listed/listed" {
		t.Errorf("the thread is %s; want listed, as it was", got)
	}
	if app.follows.starting[k] || app.followTranscript(k) != nil {
		t.Error("slk still shows a start on its way, or a session")
	}
}

// His message to the stopped session of a listed thread continues it as
// Continue does: the thread is pinned first, and the session is resumed
// with his words once the store took the pin. One whose pin the store
// refuses continues nothing.
func TestSendToSession_OnAListedThreadsStoppedSessionPinsItFirst(t *testing.T) {
	stopped, send := listedStoppedSession, sendToStopped
	t.Run("pins first", func(t *testing.T) {
		app, fakes, svc, k, pageURL := stopped(t)
		calls := len(fakes.host)
		if got := send(t, app, pageURL, k); got != "done " {
			t.Fatalf("his message: %q", got)
		}
		if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
			t.Errorf("after his message the thread is %s; want pinned, here and in the store", got)
		}
		if n := app.threadPage.pinned.notice; n == nil || n.What != pinned.PinnedForSession || !n.Undo {
			t.Errorf("the notice is %+v; want %q, with Undo", n, pinned.PinnedForSession)
		}
		if got := resumesSince(fakes, calls); len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+fakes.ids[0]+" ") || !strings.Contains(got[0], `"try the other way"`) {
			t.Errorf("his message's calls to the host: %q; want one resume of the session, with his words", got)
		}
	})
	t.Run("a pin the store refuses", func(t *testing.T) {
		app, fakes, svc, k, pageURL := stopped(t)
		calls := len(fakes.host)
		svc.fail = errors.New("disk full")
		if got := send(t, app, pageURL, k); got != "failed "+sessionPinNotStored {
			t.Errorf("his message: %q; want it failed, saying the pin was not saved", got)
		}
		waitPinnedWrites(app)
		if got := resumesSince(fakes, calls); len(got) != 0 {
			t.Errorf("the host's resumes: %q; want none", got)
		}
		if got := whereIs(t, app, svc, k); got != "listed/listed" {
			t.Errorf("the thread is %s; want listed, as it was", got)
		}
	})
}

// listedStoppedSession is listedFollowApp's App with a session on its
// thread that an unpin in place stopped: the thread is listed without a
// pin, and its session is one Continue or his message resumes.
func listedStoppedSession(t *testing.T) (*App, *followFakes, *gatedPins, pinned.Key, string) {
	t.Helper()
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	_, cmd, err := app.pinnedMove(pinned.MoveUnpinInPlace, k, "")
	if err != nil {
		t.Fatal(err)
	}
	runPinned(app, cmd)
	waitPinnedWrites(app)
	play(t, app, stoppedEvent(k, 5))
	if v := panelOf(app, k); v.Message != gui.SessionMessageResumes || whereIs(t, app, svc, k) != "listed/listed" {
		t.Fatalf("the listed thread's stopped session: message %q, the thread %s; want a box whose message resumes it, on a listed thread", v.Message, whereIs(t, app, svc, k))
	}
	return app, fakes, svc, k, pageURL
}

// sendToStopped is his message to that stopped session.
func sendToStopped(t *testing.T, app *App, pageURL string, k pinned.Key) string {
	t.Helper()
	return followAct(t, app, pageURL, gui.ActionSendToSession, "s1", k, fmt.Sprintf(`"text":"try the other way","shown":%q`, panelOf(app, k).Continues))
}

// A Continue, or his message to the stopped session, that the claude
// host does not take leaves the thread as it was: listed without a pin,
// here and in the store, with no notice of a pin, and its session
// stopped. The pin was for the session, as a start's is.
func TestContinueSession_AContinueTheHostRefusesTakesItsPinBack(t *testing.T) {
	for _, c := range []struct {
		name string
		act  func(t *testing.T, app *App, pageURL string, k pinned.Key) string
	}{
		{"Continue", func(t *testing.T, app *App, pageURL string, k pinned.Key) string {
			return followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k)
		}},
		{"his message", sendToStopped},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, fakes, svc, k, pageURL := listedStoppedSession(t)
			fakes.mu.Lock()
			fakes.fail["resume"] = errors.New("the claude host refused: no room")
			fakes.mu.Unlock()
			got := c.act(t, app, pageURL, k)
			if !strings.HasPrefix(got, "failed ") || !strings.Contains(got, "no room") {
				t.Fatalf("%s: %q; want it failed, with the host's words", c.name, got)
			}
			waitPinnedWrites(app)
			if got := whereIs(t, app, svc, k); got != "listed/listed" {
				t.Errorf("the thread is %s; want listed, as it was before", got)
			}
			if n := app.threadPage.pinned.notice; n != nil {
				t.Errorf("a notice shows: %+v; want none, the pin was taken back", n)
			}
			if _, kept := app.follows.pinnedFor[k]; kept {
				t.Error("slk still holds the pin as one to take back")
			}
			if tr := app.followTranscript(k); tr.State != pinned.StateStopped || app.follows.running(k) {
				t.Errorf("the session reads %s (running %t); want stopped, as it was", tr.State, app.follows.running(k))
			}
		})
	}
}

// A continue the host took keeps its pin and the notice's Undo.
func TestContinueSession_AContinueThatHappenedKeepsItsPinsUndo(t *testing.T) {
	app, _, svc, k, pageURL := listedStoppedSession(t)
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("Continue: %q", got)
	}
	if _, kept := app.follows.pinnedFor[k]; kept {
		t.Error("slk still holds the pin as one to take back, after the session continued")
	}
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("the thread is %s; want pinned", got)
	}
	if n := app.threadPage.pinned.notice; n == nil || n.What != pinned.PinnedForSession || !n.Undo {
		t.Errorf("the notice is %+v; want %q, with Undo", n, pinned.PinnedForSession)
	}
}

// slk writes on the new pin by itself between his press and the host's
// refusal (the judge's verdict on the thread's newest message): that is
// no move of his, and the pin is taken back all the same.
func TestStartSession_ARefusedStartTakesItsPinBackOverAVerdict(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	readOptions(t, app, pageURL, k)
	fakes.mu.Lock()
	fakes.fail["start"] = errors.New("the claude host refused: no room")
	fakes.mu.Unlock()
	cmd, out := app.pageStartSession(gui.Action{Type: gui.ActionStartSession, ID: "f1",
		Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &gui.SessionStart{Shown: app.follows.choiceOf(k).String()}})
	if out.State != gui.Pending {
		t.Fatalf("the start answered %+v; want pending", out)
	}
	e := app.pinnedThreads.entries[k]
	if e == nil {
		t.Fatal("the start pinned nothing")
	}
	pin := e.pin
	pin.VerdictKey, pin.VerdictState = "judged-1", pinned.AgentState(AgentBlocked)
	app.changePinned(e, pin)
	settleMoves(app, drainWorstOrder(cmd))
	waitPinnedWrites(app)
	if got := whereIs(t, app, svc, k); got != "listed/listed" {
		t.Errorf("the thread is %s; want listed, as it was before the start", got)
	}
	if n := app.threadPage.pinned.notice; n != nil {
		t.Errorf("a notice shows: %+v; want none, the pin was taken back", n)
	}
	if app.follows.running(k) {
		t.Error("a session runs on a thread listed without a pin")
	}
}

// Two Continues of one stopped session, the second while the first
// waits for the store's answer to the pin it made: the second is
// refused, and so is a start, the host is asked to resume once, only
// after the pin is stored, and the thread stays pinned with its session
// running.
func TestContinueSession_ASecondContinueWhileThePinIsWrittenIsRefused(t *testing.T) {
	app, fakes, svc, k, _ := listedStoppedSession(t)
	calls := len(fakes.host)
	shown, _ := app.follows.continueOptions(k)
	press := func(id string) (tea.Cmd, pageOutcome) {
		return app.pageContinueSession(gui.Action{Type: gui.ActionContinueSession, ID: id,
			Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &gui.SessionStart{Shown: shown.String()}})
	}
	svc.gate = make(chan struct{})
	first, out := press("c1")
	if out.State != gui.Pending {
		t.Fatalf("the first Continue answered %+v; want pending", out)
	}
	drained := make(chan []tea.Msg, 1)
	go func() { drained <- drainWorstOrder(first) }()
	time.Sleep(150 * time.Millisecond)
	second, out := press("c2")
	if out.State != gui.Refused {
		t.Errorf("the second Continue, with the first's pin not stored yet, answered %+v; want refused", out)
	}
	if _, out := app.pageStartSession(gui.Action{Type: gui.ActionStartSession, ID: "f2",
		Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &gui.SessionStart{Shown: app.follows.choiceOf(k).String()}}); out.State != gui.Refused || !strings.Contains(out.Reason, "continuing") {
		t.Errorf("a start, with the continue's pin not stored yet, answered %+v; want refused, saying slk is continuing the session", out)
	}
	if got := resumesSince(fakes, calls); len(got) != 0 {
		t.Errorf("with the pin's write still waiting, the host was asked to resume: %q", got)
	}
	close(svc.gate)
	settleMoves(app, <-drained)
	settleMoves(app, drainWorstOrder(second))
	waitPinnedWrites(app)
	if got := resumesSince(fakes, calls); len(got) != 1 {
		t.Errorf("the host's resumes: %q; want one", got)
	}
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("the thread is %s; want pinned, here and in the store", got)
	}
	if !app.follows.running(k) {
		t.Error("the session does not run after the Continue")
	}
	if got := hostAsked(fakes, "stop"); len(got) != 1 {
		t.Errorf("the host's stops: %q; want the one of the unpin in place, and none since", got)
	}
}

// The read of the pins and the list that fails changes nothing and
// stops nothing: a slk that cannot read keeps what it shows.
func TestPinsPoll_AFailedReadStopsNoSessionAndTakesNoRowOut(t *testing.T) {
	one, two := twoSlksOnOneCache(t, twoSlkPin())
	two.opensFull(twoSlkY)
	one.polls()
	fakes := &followFakes{fail: map[string]error{}}
	one.app.SetSessionHost(fakeSessionHost{fakes}, testSessionConfig)
	one.session(twoSlkX, pinned.StateWorking)
	one.app.SetPinnedThreadService(&failingRead{cachePinnedService: one.svc})
	two.moves(pinned.MoveUnpin, twoSlkX)
	if err := two.svc.db.CloseUnpinnedThread(twoSlkY); err != nil {
		t.Fatal(err)
	}
	one.polls()
	if _, ok := one.shown(twoSlkX); !ok || one.listed() != "200" {
		t.Errorf("after a read that failed slk shows the pin %t and lists %q; want both as they were", ok, one.listed())
	}
	if one.stopped(twoSlkX) || strings.Contains(fakes.calls(), "stop") {
		t.Errorf("a read that failed stopped a session: %s", fakes.calls())
	}
}

// failingRead is a pinned service whose read of the pins and the list
// fails.
type failingRead struct{ *cachePinnedService }

func (failingRead) PinsAndUnpinned(string) ([]pinned.Pin, []pinned.Unpinned, error) {
	return nil, nil, errors.New("the cache is locked")
}

// A session's pin is a pin: in a conversation he has not joined, where f
// on the listed thread is refused, s is refused in f's words. Nothing is
// pinned, no notice shows, and Slack and the host are asked for nothing.
func TestStartSession_OnAListedThreadIsRefusedWhereItsPinIs(t *testing.T) {
	app, fakes, svc, k, pageURL := listedFollowApp(t)
	svc.notMember = true
	_, pin := app.pagePinThreadInPlace(gui.Action{Type: gui.ActionPinThreadInPlace, Args: &struct{}{},
		Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}})
	if pin.State != gui.Refused || !strings.HasPrefix(pin.Reason, "Join #") {
		t.Fatalf("f answered %s %q; want it refused, saying to join the channel first", pin.State, pin.Reason)
	}
	before := fakes.calls()
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "refused "+pin.Reason {
		t.Errorf("start: %q; want it refused in f's words, %q", got, pin.Reason)
	}
	waitPinnedWrites(app)
	if got := whereIs(t, app, svc, k); got != "listed/listed" {
		t.Errorf("the thread is %s; want listed, as it was", got)
	}
	if n := app.threadPage.pinned.notice; n != nil {
		t.Errorf("a notice shows: %+v; want none, nothing was pinned", n)
	}
	if got := fakes.calls(); got != before {
		t.Errorf("Slack and the host were asked: %s; before the start: %s", got, before)
	}
	if app.follows.starting[k] {
		t.Error("slk shows a start on its way")
	}
}

// A start that pinned its thread first and is then refused leaves the
// thread as it was: listed without a pin, here and in the store, with no
// notice of a pin. Slack gives no link; the claude host does not take
// the start.
func TestStartSession_ARefusedStartTakesItsPinBack(t *testing.T) {
	for _, c := range []struct {
		name   string
		break_ func(*followFakes)
		says   string
	}{
		{"Slack gives no link", func(f *followFakes) {
			f.link = func(string, string) (string, error) { return "", errors.New("thread_not_found") }
		}, "Slack gave no link for this thread"},
		{"the host does not take the start", func(f *followFakes) {
			f.fail = map[string]error{"start": errors.New("the claude host refused: no room")}
		}, "The claude host did not take it"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, fakes, svc, k, pageURL := listedFollowApp(t)
			fakes.mu.Lock()
			c.break_(fakes)
			fakes.mu.Unlock()
			got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
			if !strings.Contains(got, c.says) || strings.HasPrefix(got, "done") {
				t.Fatalf("start: %q; want it refused or failed, saying %q", got, c.says)
			}
			waitPinnedWrites(app)
			if got := whereIs(t, app, svc, k); got != "listed/listed" {
				t.Errorf("the thread is %s; want listed, as it was before the start", got)
			}
			if n := app.threadPage.pinned.notice; n != nil {
				t.Errorf("a notice shows: %+v; want none, the pin was taken back", n)
			}
			if app.follows.running(k) {
				t.Error("a session runs on a thread listed without a pin")
			}
		})
	}
}

// A start that pinned its thread and started its session keeps the pin
// and its notice: only a start that did not happen takes its pin back.
func TestStartSession_AStartThatHappenedKeepsItsPinsUndo(t *testing.T) {
	app, _, svc, k, pageURL := listedFollowApp(t)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	if _, kept := app.follows.pinnedFor[k]; kept {
		t.Error("slk still holds the pin as one to take back, after the session started")
	}
	if got := whereIs(t, app, svc, k); got != "pinned/pinned" {
		t.Errorf("the thread is %s; want pinned", got)
	}
}
