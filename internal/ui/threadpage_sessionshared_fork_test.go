package ui

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A session several slk attach to at once (the app and its panes, on one
// host and one cache): what one does shows in the others, and the record
// says what runs whichever slk wrote last.

// optionRow is the value v's options row shows for opt.
func optionRow(v gui.SessionPanel, opt claudesession.Option) string {
	for _, r := range v.Options {
		if r.Option == string(opt) {
			return r.Value
		}
	}
	return ""
}

// The reader narrows the mode to Plan in slk B. The host tells every slk
// claude took it, and each writes that option alone: slk A's next state
// write leaves it, so Continue after a restart resumes in Plan, never
// the start's wider Auto.
func TestSharedSession_AModeNarrowedInOneSlkStaysNarrowInTheRecord(t *testing.T) {
	store := newFakeRecords()
	a, fa, k, urlA, _ := recordApp(t, store)
	if got := followAct(t, a, urlA, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	events := counted(t, "plain", k, "r1")
	sid := fa.ids[0]
	events[0].Started.SessionID = sid
	play(t, a, events[:3])
	if m := store.recs[k].Options.Mode; m != "auto" {
		t.Fatalf("the start's mode %q", m)
	}

	b, _, _, urlB, _ := recordApp(t, store)
	welcome(b, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: sid, Folder: "/src/kiosk", N: 3, InTurn: true,
		Options: map[string]string{"model": "opus", "effort": "default", "mode": "auto", "where": "folder", "chrome": "off"}})
	if got := followAct(t, b, urlB, gui.ActionSetSessionOption, "o1", k, `"option":"mode","value":"plan"`); got != "done " {
		t.Fatalf("B's set: %q", got)
	}
	took := claudesession.Event{Key: sessionKey(k), N: 4, Options: map[string]string{"mode": "plan"}, Names: map[string]string{"mode": "plan"}}
	play(t, b, []claudesession.Event{took})
	play(t, a, []claudesession.Event{took})
	if m := store.recs[k].Options.Mode; m != "plan" {
		t.Fatalf("after claude took it: record mode %q", m)
	}
	play(t, a, events[3:10]) // A's turn goes on and ends: A writes its state
	if r := store.recs[k]; r.Options.Mode != "plan" || r.State != pinned.StateFollowing {
		t.Fatalf("after A's state writes: record %s mode %q", r.State, r.Options.Mode)
	}

	c, fc, _, urlC, _ := recordApp(t, store)
	welcome(c)
	if got := optionRow(panelOf(c, k), claudesession.OptionMode); got != "Plan" {
		t.Errorf("the stopped session's row: mode %q", got)
	}
	if got := followAct(t, c, urlC, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	if got := fc.calls(); !strings.Contains(got, "opus/default/plan/") {
		t.Errorf("Continue asked %s", got)
	}
}

// After a restart, the welcome's options (a set made while this slk was
// away) are what the record and the row say.
func TestSharedSession_TheWelcomesOptionsGoToTheRecord(t *testing.T) {
	app, _, store, k, _ := restoredApp(t, pinned.StateWorking, claudesession.Options{Model: "opus", Effort: "high", Mode: "auto", Where: "folder", Chrome: "off"})
	r := store.recs[k]
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: r.SessionID, N: 3, InTurn: true,
		Options: map[string]string{"model": "opus", "effort": "high", "mode": "plan", "where": "folder", "chrome": "off"}})
	if m := store.recs[k].Options.Mode; m != "plan" {
		t.Errorf("record mode %q", m)
	}
	if got := optionRow(panelOf(app, k), claudesession.OptionMode); got != "Plan" {
		t.Errorf("row mode %q", got)
	}
}

// A choice made in the row while the session is stopped is what
// Continue runs with: it goes to the record, and every slk shows it.
// Continue sent from a row that showed other options runs nothing.
func TestContinueSession_RunsWithWhatTheRowShows(t *testing.T) {
	app, fakes, store, k, pageURL := restoredApp(t, pinned.StateWorking, ranWith) // plan
	if got := followAct(t, app, pageURL, gui.ActionSetSessionOption, "o1", k, `"option":"mode","value":"default"`); got != "done " {
		t.Fatalf("set: %q", got)
	}
	waitPinnedWrites(app)
	if m := store.recs[k].Options.Mode; m != "default" {
		t.Errorf("record mode %q", m)
	}
	if got := optionRow(panelOf(app, k), claudesession.OptionMode); got != "Ask first" {
		t.Errorf("row mode %q", got)
	}
	other, _, _, _, _ := recordApp(t, store)
	if got := optionRow(panelOf(other, k), claudesession.OptionMode); got != "Ask first" {
		t.Errorf("another slk's row: mode %q", got)
	}
	got := followAct(t, app, pageURL, gui.ActionContinueSession, "c0", k, `"shown":"sonnet/high/plan/folder/on"`)
	if !strings.HasPrefix(got, "refused The session's options changed as you pressed Continue") {
		t.Errorf("a continue from the row before the change: %q", got)
	}
	// The page says the same sentence of a continue it refuses itself.
	if want := `const continueChanged = "` + strings.TrimPrefix(got, "refused ") + `";`; !strings.Contains(sessionScript(t), want) {
		t.Errorf("session.js has no %s", want)
	}
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	if got := fakes.calls(); strings.Count(got, "resume") != 1 || !strings.Contains(got, "sonnet/high/default/off") {
		t.Errorf("Continue asked %s", got)
	}
}

// A permission mode slk no longer offers falls to the narrowest, Ask
// first, never a wider one; the card says so before the press, and the
// row shows it.
func TestContinueSession_AModeNoLongerOfferedFallsToAskFirstAndTheCardSaysSo(t *testing.T) {
	gone := ranWith
	gone.Mode = "dontAsk"
	app, fakes, _, k, pageURL := restoredApp(t, pinned.StateWorking, gone)
	v := panelOf(app, k)
	if v.Stopped == nil || !slices.Equal(v.Stopped.Notes, []string{"slk no longer offers its permission mode, so it continues with Ask first."}) {
		t.Errorf("card %+v", v.Stopped)
	}
	if got := optionRow(v, claudesession.OptionMode); got != "Ask first" {
		t.Errorf("row mode %q", got)
	}
	followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k)
	if got := fakes.calls(); !strings.Contains(got, "sonnet/high/default/off") {
		t.Errorf("Continue asked %s", got)
	}
}

// Another slk continued the session (a new run) while this one's
// connection was down: the welcome names the new run, and slk takes it
// up from its first event, its open ask too.
func TestSharedSession_ANewRunOnATranscriptThatStillRunsIsTakenUp(t *testing.T) {
	app, fakes, k, _ := followStarted(t)
	play(t, app, counted(t, "plain", k, "r1")[:8])
	tr := app.followTranscript(k)
	items := len(tr.Items)
	app.Update(ClaudeHostLostMsg{})
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r2", SessionID: fakes.ids[0], N: 6, InTurn: true})
	second := counted(t, "allow", k, "r2")
	asks := slices.ContainsFunc(second[:8], isAskEvent)
	play(t, app, second[:8])
	tr = app.followTranscript(k)
	if tr.Run != "r2" || len(tr.Items) <= items || (asks && tr.OpenAsk() == nil) {
		t.Errorf("run %q items %d -> %d, open ask %v (one among them %v)", tr.Run, items, len(tr.Items), tr.OpenAsk() != nil, asks)
	}
}

// An unpin's stop that does not reach the host is sent again at the
// next welcome, which stops every session whose thread is pinned
// nowhere; an unpin stops a session slk shows stopped too.
func TestUnpin_AStopThatFailedIsSentAgainAtTheWelcome(t *testing.T) {
	app, fakes, k, pageURL, _ := recordApp(t, newFakeRecords())
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	app.Update(ClaudeHostLostMsg{})
	fakes.mu.Lock()
	fakes.fail["stop"] = errors.New("reach the claude host: connection refused")
	fakes.mu.Unlock()
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	fakes.mu.Lock()
	delete(fakes.fail, "stop")
	fakes.mu.Unlock()
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: fakes.ids[0], N: 9, InTurn: true})
	if stops := strings.Count(fakes.calls(), "stop "+sessionKey(k)); stops != 2 {
		t.Errorf("stops %d: %s", stops, fakes.calls())
	}

	app, fakes, _, k, pageURL = restoredApp(t, pinned.StateWorking, ranWith)
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	if !strings.Contains(fakes.calls(), "stop "+sessionKey(k)) {
		t.Errorf("an unpin of a session shown stopped: %s", fakes.calls())
	}
	// A welcome stops nothing whose thread is pinned.
	app, fakes, k, _ = followStarted(t)
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: fakes.ids[0], N: 1, InTurn: true})
	if strings.Contains(fakes.calls(), "stop") {
		t.Errorf("stopped a pinned thread's session: %s", fakes.calls())
	}
}

// A slk on another cache.db attached to the same host knows neither the
// pins nor the records of the sessions it runs for the first cache: its
// welcome stops none of them.
func TestWelcome_StopsNoSessionOfAnotherCache(t *testing.T) {
	app, fakes, _, _, _ := recordApp(t, newFakeRecords())
	welcome(app,
		claudesession.HostSession{Key: "T1/C9/1700000000.000100", Run: "r1", SessionID: claudesession.NewSessionID(), N: 3, InTurn: true},
		claudesession.HostSession{Key: "T7/C1/1700000000.000200", Run: "r2", SessionID: claudesession.NewSessionID(), N: 3})
	if strings.Contains(fakes.calls(), "stop") {
		t.Errorf("a stranger's welcome asked %s", fakes.calls())
	}
}

// Undo of a pin unpins the thread, and stops its session as every other
// unpin does.
func TestUndoOfAPin_StopsTheThreadsSession(t *testing.T) {
	svc := newFakePinned()
	personPin(svc, 300, "who has the van keys?")
	a, _, _, _ := pinnedApp(t, svc)
	a.SetAgentThreadMarks(fakeAgentMarks{})
	fakes := &followFakes{fail: map[string]error{}}
	a.SetSessionHost(fakeSessionHost{fakes}, testSessionConfig)
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "100.0"}
	a.setThreadPanel(markParent, markReplies, k.Channel, k.Thread)
	runPinned(a, executeCommand(a, "agent")) // pins it, with Undo
	waitPinnedWrites(a)
	n := a.threadPage.pinned.notice
	if n == nil || !n.Undo || !strings.HasPrefix(n.What, "Pinned") {
		t.Fatalf("notice %+v", n)
	}
	a.follows.byKey = map[pinned.Key]*claudesession.Transcript{k: claudesession.NewTranscript(sessionKey(k), "/src/kiosk", "hi", pinClock)}
	cmd, err := a.undoPinnedMove(n.ID)
	if err != nil {
		t.Fatalf("undo: %v", err)
	}
	runPinned(a, cmd)
	waitPinnedWrites(a)
	if _, ok := svc.pins[k]; ok {
		t.Error("still pinned in the store")
	}
	if got := fakes.calls(); !strings.Contains(got, "stop "+sessionKey(k)) {
		t.Errorf("Undo of the pin asked %s", got)
	}
}

// An ask another slk answered closes here; a prompt another slk sent
// shows here, and this slk's own shows once; one the host did not take
// is not mistaken for another slk's later one.
func TestSharedSession_AnAnswerOrAPromptOfAnotherSlkShowsHere(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	events := counted(t, "allow", k, "r1")
	ask := slices.IndexFunc(events, isAskEvent)
	play(t, app, events[:ask+1])
	tr := app.followTranscript(k)
	var l struct {
		RequestID string `json:"request_id"`
	}
	json.Unmarshal(events[ask].Line, &l)
	n := events[ask].N
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: n + 1, Answered: &claudesession.Answered{RequestID: l.RequestID, Allow: true}}})
	if tr.OpenAsk() != nil || tr.State != pinned.StateWorking {
		t.Fatalf("after another slk's answer: %s, open ask %v", tr.State, tr.OpenAsk() != nil)
	}

	prompts := func(text string) int {
		c := 0
		for _, it := range tr.Items {
			if it.Kind == claudesession.ItemPrompt && it.Text == text {
				c++
			}
		}
		return c
	}
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: n + 2, Prompt: &claudesession.Prompt{Text: "try the tests"}}})
	if prompts("try the tests") != 1 {
		t.Errorf("another slk's prompt shows %d times", prompts("try the tests"))
	}
	followAct(t, app, pageURL, gui.ActionSendToSession, "p1", k, `"text":"and the lint"`)
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: n + 3, Prompt: &claudesession.Prompt{Text: "and the lint"}}})
	if prompts("and the lint") != 1 {
		t.Errorf("this slk's own prompt shows %d times", prompts("and the lint"))
	}
	fakes.mu.Lock()
	fakes.fail["send"] = errors.New("reach the claude host: connection refused")
	fakes.mu.Unlock()
	followAct(t, app, pageURL, gui.ActionSendToSession, "p2", k, `"text":"ship it"`)
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: n + 4, Prompt: &claudesession.Prompt{Text: "ship it"}}})
	if prompts("ship it") != 2 {
		t.Errorf("a prompt not sent here, then sent elsewhere, shows %d times", prompts("ship it"))
	}
}

// A session of a workspace that was not the active one at the hello is
// taken up once the reader switches to it: its records read, slk says
// hello again, and the welcome takes it up.
func TestWelcome_ASessionOfAnotherWorkspaceIsTakenUpAfterTheSwitch(t *testing.T) {
	store := newFakeRecords()
	k2 := pinned.Key{Team: "T2", Channel: "C1", Thread: "1638939600.000200"}
	sid := claudesession.NewSessionID()
	store.recs[k2] = claudesession.Record{Team: "T2", Channel: "C1", Thread: k2.Thread, SessionID: sid, Folder: "/src/kiosk",
		Options:   claudesession.Options{Model: "opus", Effort: "default", Mode: "auto", Where: "folder", Chrome: "off"},
		StartedAt: pinClock, State: pinned.StateWorking, StateAt: pinClock}
	app, fakes, _, _, _ := recordApp(t, store) // active workspace T1
	svc := app.pinnedThreads.svc.(*fakePinnedService)
	svc.pins[k2] = pinned.Pin{Key: k2, PinnedAt: pinClock}
	running := claudesession.HostSession{Key: sessionKey(k2), Run: "r1", SessionID: sid, Folder: "/src/kiosk", N: 40, InTurn: true}
	welcome(app, running)
	app.activeTeamID = "T2"
	runPinned(app, app.applyActiveConnState())
	pins, _ := svc.Pins("T2")
	runPinned(app, reducePinnedOnly(app, PinnedThreadsLoadedMsg{Team: "T2", Pins: pins, Threads: svc.threads, Version: svc.version}))
	waitPinnedWrites(app)
	if len(fakes.connects) < 2 {
		t.Fatalf("no hello after the switch: hellos %d", len(fakes.connects))
	}
	welcome(app, running)
	if tr := app.followTranscript(k2); tr == nil || tr.State != pinned.StateWorking {
		t.Errorf("after the switch: %+v", tr)
	}
}

// slk gave the host up after 30 s, but the host and the session ran on.
// slk dials on, slowly; and a Continue the host refuses because the
// session runs takes the session up instead of ending it.
func TestHostLost_AfterGivingUpSlkDialsOnAndContinueTakesARunningSessionUp(t *testing.T) {
	app, fakes, k, pageURL, now := followApp(t, true, true)
	app.SetSessionRecordStore(newFakeRecords())
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	events := counted(t, "plain", k, "r1")
	events[0].Started.SessionID = fakes.ids[0]
	play(t, app, events[:4])
	app.Update(ClaudeHostLostMsg{})
	*now = now.Add(reconnectFor)
	runPinned(app, reducePinnedOnly(app, claudeReconnectMsg{}))
	tr := app.followTranscript(k)
	if tr.State != pinned.StateStopped {
		t.Fatalf("after 30 s: %s", tr.State)
	}
	dials := len(fakes.connects)
	*now = now.Add(time.Minute)
	runPinned(app, reducePinnedOnly(app, claudeReconnectMsg{}))
	if len(fakes.connects) != dials+1 || app.claudeDialed(claudeDialedMsg{err: errors.New("no host")}) == nil {
		t.Fatalf("after giving up: dials %d -> %d", dials, len(fakes.connects))
	}

	fakes.mu.Lock()
	fakes.fail["resume"] = claudesession.RefusedError{Reason: hostAlreadyRuns + sessionKey(k)}
	fakes.mu.Unlock()
	dials = len(fakes.connects)
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Errorf("continue: %q", got)
	}
	tr = app.followTranscript(k)
	if v := panelOf(app, k); tr.State != pinned.StateStopped || !tr.Halted() || v.Halted == nil || len(fakes.connects) != dials+1 {
		t.Fatalf("after the refusal: %s halted %+v, hellos %d -> %d", tr.State, v.Halted, dials, len(fakes.connects))
	}
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: fakes.ids[0], N: 9, InTurn: true})
	if tr = app.followTranscript(k); tr.State != pinned.StateWorking {
		t.Errorf("after the welcome: %s", tr.State)
	}
}

// Continue on a thread no longer pinned is refused and asks the host
// for nothing; a session id or folder the page adds reaches nothing.
func TestContinueSession_TheRecordsIDOnAPinnedThreadOnly(t *testing.T) {
	app, fakes, store, k, pageURL := restoredApp(t, pinned.StateWorking, ranWith)
	forged := "11111111-1111-4111-8111-111111111111"
	with, _ := app.follows.continueOptions(k) // what the part says Continue resumes with
	followAct(t, app, pageURL, gui.ActionContinueSession, "c0", k, `"shown":"`+with.String()+`","session_id":"`+forged+`","folder":"/etc","mode":"bypassPermissions"`)
	if got := fakes.calls(); strings.Contains(got, forged) || strings.Contains(got, "/etc") || strings.Contains(got, "bypass") || !strings.Contains(got, store.recs[k].SessionID) {
		t.Errorf("continue with forged fields asked %s", got)
	}

	app, fakes, _, k, pageURL = restoredApp(t, pinned.StateWorking, ranWith)
	followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k)
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); !strings.HasPrefix(got, "refused") || strings.Contains(fakes.calls(), "resume") {
		t.Errorf("continue on the unpinned thread: %q, asked %s", got, fakes.calls())
	}
}

// Each read of the records deletes first those nothing shows any more:
// a thread unpinned past Undo, a session idle 30 days. A session shown
// stopped whose record went is no longer shown.
func TestSessionRecord_AReadDeletesWhatNothingShows(t *testing.T) {
	store := newFakeRecords()
	k := pinKey(pinnedAgo(300))
	store.recs[k] = claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: claudesession.NewSessionID(),
		Folder: "/src/kiosk", Options: ranWith, StartedAt: pinClock.Add(-40 * 24 * time.Hour), State: pinned.StateFollowing, StateAt: pinClock.Add(-31 * 24 * time.Hour)}
	app, _, _, _, _ := recordApp(t, store)
	if len(store.prunes) != 1 || !store.prunes[0][0].Equal(pinClock.Add(-time.Hour)) || !store.prunes[0][1].Equal(pinClock.Add(-30*24*time.Hour)) {
		t.Errorf("prunes %v", store.prunes)
	}
	if app.followTranscript(k) != nil {
		t.Error("shows a session idle 31 days")
	}

	app, _, store, k, _ = restoredApp(t, pinned.StateWorking, ranWith)
	if app.followTranscript(k) == nil {
		t.Fatal("not restored")
	}
	delete(store.recs, k) // another slk's read deleted it
	runPinned(app, app.readSessionRecords())
	if app.followTranscript(k) != nil {
		t.Error("still shows a session whose record went")
	}
}
