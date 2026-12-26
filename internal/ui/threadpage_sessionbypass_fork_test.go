package ui

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// bypassApp is followApp's App, configured, with both stores: the
// threads' kept options and the sessions' records, read as at slk's
// start.
func bypassApp(t *testing.T, options *fakeOptionsStore, records *fakeRecordStore) (*App, *followFakes, pinned.Key, string) {
	t.Helper()
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	app.SetSessionOptionsStore(options)
	app.SetSessionRecordStore(records)
	runPinned(app, app.readSessionRecords())
	return app, fakes, k, pageURL
}

func newFakeOptions() *fakeOptionsStore {
	return &fakeOptionsStore{rows: map[string]claudesession.Options{}}
}

// bypassRun is what the host sends of a session it started in Bypass
// permissions: its start, claude's init naming the mode, and with ended
// its exit by the reader's stop.
func bypassRun(k pinned.Key, ended bool) []claudesession.Event {
	key := sessionKey(k)
	evs := []claudesession.Event{
		{Key: key, N: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Run: "r1", Options: map[string]string{"model": "opus", "effort": "default", "mode": "bypassPermissions", "where": "folder", "chrome": "off"}}},
		{Key: key, N: 2, Line: []byte(`{"type":"system","subtype":"init","model":"fake-opus","permissionMode":"bypassPermissions","mcp_servers":[]}`)},
		{Key: key, N: 3, Line: []byte(`{"type":"result","subtype":"success","is_error":false,"duration_ms":10}`)},
	}
	if ended {
		evs = append(evs, claudesession.Event{Key: key, N: 4, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}})
	}
	return evs
}

// bypassPlain is the fake claude's "plain" scenario as the host sends it
// of a session started in Bypass permissions: the start's options and
// claude's init name the mode (tools/claude-host/test_host.py,
// test_bypass_permissions_starts_only_as_the_mode_flag, holds the host
// and the fake to both). It is started on Fable at high effort in fast
// mode too, the widest the model's button reads, and its claude says so
// as a real one does: the model's id where the fake says "fake-model",
// and fast mode on in its answer to the host's initialize request
// (test_bypass_permissions_and_fast_mode_together_change_one_word_each).
// It is started with Chrome on, as the row before it shows, and its init
// lists Claude in Chrome's server, as a claude started with --chrome does.
// Its folder is the one the start asked for, in the host's word and in
// claude's init, as the rows before and after the run show.
func bypassPlain(t *testing.T, k pinned.Key) []claudesession.Event {
	t.Helper()
	events := counted(t, "plain", k, "r1")
	init, answer, servers, cwd := []byte(`"permissionMode": "auto"`), []byte(`"response": {}`), []byte(`"mcp_servers": []`), []byte(`"cwd": "/work/project"`)
	if events[0].Started == nil || !bytes.Contains(events[1].Line, answer) || !bytes.Contains(events[2].Line, init) || !bytes.Contains(events[2].Line, servers) || !bytes.Contains(events[2].Line, cwd) {
		t.Fatal("plain.jsonl no longer starts with its start, claude's answer to initialize and its init")
	}
	for name, value := range map[string]string{"mode": claudesession.ModeBypass, "model": "fable", "effort": "high", "fast": "on", "chrome": "on"} {
		events[0].Started.Options[name] = value
	}
	events[1].Line = bytes.Replace(events[1].Line, answer, []byte(`"response": {"fast_mode_state": "on"}`), 1)
	events[2].Line = bytes.Replace(events[2].Line, init, []byte(`"permissionMode": "bypassPermissions"`), 1)
	events[2].Line = bytes.Replace(events[2].Line, servers, []byte(`"mcp_servers": [{"name": "claude-in-chrome", "status": "connected"}]`), 1)
	events[0].Started.Folder = testSessionConfig.Folder
	events[2].Line = bytes.Replace(events[2].Line, cwd, []byte(`"cwd": "`+testSessionConfig.Folder+`"`), 1)
	for i := range events {
		events[i].Line = bytes.ReplaceAll(events[i].Line, []byte(`"fake-model"`), []byte(`"claude-fable-5-2"`))
	}
	return events
}

// bypassSteps is the panel of one thread at each step of the reader's
// use of Bypass permissions, for the page's fixtures
// (threadpage_sessionpanel_fork_test.go): chosen before Start; the
// session running with it, after its first turn; after a restart, the
// stored session stopped, with Continue; and the thread's next panel once
// that record is gone, which reads the thread's kept options. The thread's
// choice is Fable at high effort in fast mode, as Claude Code lists its
// models in the fixtures: the widest the row gets, and the next panel
// keeps all of it but the mode.
type bypassSteps struct {
	picked, running, stored, next, byConfig gui.SessionPanel
	runningT, storedT                       *claudesession.Transcript
}

func playBypassSteps(t *testing.T) bypassSteps {
	t.Helper()
	options, records := newFakeOptions(), newFakeRecords()
	app, fakes, k, pageURL := bypassApp(t, options, records)
	fakes.mu.Lock()
	fakes.chrome, fakes.models = true, fixtureModels
	fakes.mu.Unlock()
	readOptions(t, app, pageURL, k)
	var out bypassSteps
	for _, c := range [][2]string{{"model", "fable"}, {"effort", "high"}, {"fast", "on"}, {"mode", "bypassPermissions"}} {
		if got := setOption(t, app, pageURL, "o-"+c[0], k, c[0], c[1]); got != "done " {
			t.Fatalf("the choice of %s: %q", c[0], got)
		}
	}
	out.picked = panelOf(app, k)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	events := bypassPlain(t, k)
	play(t, app, events[:10])
	running := *app.followTranscript(k) // as it is now: the session goes on
	out.running, out.runningT = panelOf(app, k), &running
	play(t, app, events[10:])
	again, _, _, _ := bypassApp(t, options, records)
	again.follows.chrome = true // as the host's about says once slk asks it
	again.modelsListed(fixtureModels)
	out.stored, out.storedT = panelOf(again, k), again.followTranscript(k)
	gone, goneFakes, _, goneURL := bypassApp(t, options, newFakeRecords())
	goneFakes.mu.Lock()
	goneFakes.chrome, goneFakes.models = true, fixtureModels
	goneFakes.mu.Unlock()
	readOptions(t, gone, goneURL, k)
	out.next = panelOf(gone, k)
	// A thread with no kept options where [claude_code] names the mode as
	// the default: the row shows it, and the reader has not chosen it.
	conf, confFakes, _, confURL := bypassApp(t, newFakeOptions(), newFakeRecords())
	confFakes.mu.Lock()
	confFakes.chrome, confFakes.models = true, fixtureModels
	confFakes.mu.Unlock()
	c := testSessionConfig
	c.Defaults.Mode = claudesession.ModeBypass
	conf.SetSessionHost(fakeSessionHost{confFakes}, c)
	readOptions(t, conf, confURL, k)
	out.byConfig = panelOf(conf, k)
	return out
}

// The steps the page's fixtures draw are what their names say.
func TestBypass_TheFixturesSteps(t *testing.T) {
	s := playBypassSteps(t)
	mode := func(v gui.SessionPanel) gui.SessionOptionRow {
		for _, r := range v.Options {
			if r.Option == "mode" {
				return r
			}
		}
		return gui.SessionOptionRow{}
	}
	if r := mode(s.picked); !s.picked.Prestart || !r.Warn || s.picked.Choice != "fable/high/bypassPermissions/folder/on/fast" {
		t.Errorf("picked: %+v %q", r, s.picked.Choice)
	}
	if r := mode(s.running); !s.running.Running || !r.Warn || r.Value != "Bypass permissions" {
		t.Errorf("running: %+v", r)
	}
	if r := mode(s.stored); s.stored.Stopped == nil || !s.stored.Stopped.Continue || s.stored.Stopped.Why != "Stopped by you." || !s.stored.Stopped.ByReader || !r.Warn || r.Value != "Bypass permissions" ||
		s.stored.Continues != "fable/high/bypassPermissions/folder/on/fast" || s.stored.New == nil || s.stored.New.Choice != "fable/high/auto/folder/on/fast" || mode(*s.stored.New).Warn {
		t.Errorf("stored: %+v %+v, Continue %q, a new one %+v", s.stored.Stopped, r, s.stored.Continues, s.stored.New)
	}
	if r := mode(s.next); !s.next.Prestart || r.Warn || r.Value != "Auto" || s.next.Choice != "fable/high/auto/folder/on/fast" {
		t.Errorf("next: %+v %q", r, s.next.Choice)
	}
	if r := mode(s.byConfig); !s.byConfig.Prestart || !r.Warn || r.Value != "Bypass permissions" || strings.Contains(menuOf(r), "*") {
		t.Errorf("by config: %+v, menu %s", r, menuOf(r))
	}
}

// modeRow is the mode's row of k's panel.
func modeRow(app *App, k pinned.Key) gui.SessionOptionRow {
	return rowOf(app, k)["mode"]
}

// menuOf is a row's menu: each name, the chosen one marked.
func menuOf(r gui.SessionOptionRow) string {
	var out []string
	for _, c := range r.Choices {
		name := c.Name
		if c.Chosen {
			name += "*"
		}
		out = append(out, name)
	}
	return strings.Join(out, " ")
}

// savedModes is every mode a write to the kept options carried.
func savedModes(s *fakeOptionsStore) string {
	return strings.Join(s.writes(), " | ")
}

// The reader chooses Bypass permissions before Start: the row shows it
// with its warning, the start carries it, and nothing keeps it. The
// thread's kept options, in slk and in the cache, stay as they were.
func TestBypass_ChosenBeforeStartRunsThatSessionWithIt(t *testing.T) {
	options, records := newFakeOptions(), newFakeRecords()
	app, fakes, k, pageURL := bypassApp(t, options, records)
	readOptions(t, app, pageURL, k)
	if r := modeRow(app, k); r.Value != "Auto" || r.Warn || menuOf(r) != "default acceptEdits plan auto* bypassPermissions" {
		t.Fatalf("before the choice: %+v", r)
	}
	if got := setOption(t, app, pageURL, "o1", k, "mode", "bypassPermissions"); got != "done " {
		t.Fatalf("the choice: %q", got)
	}
	if r := modeRow(app, k); r.Value != "Bypass permissions" || !r.Warn || menuOf(r) != "default acceptEdits plan auto bypassPermissions*" {
		t.Errorf("after the choice: %+v", r)
	}
	if got := prestartPanel(app, k).Choice; got != "opus/default/bypassPermissions/folder/off" {
		t.Errorf("the row names %q", got)
	}
	if got := app.follows.choiceOf(k).Mode; got != "auto" || len(options.writes()) != 0 || len(options.rows) != 0 {
		t.Errorf("the choice was kept: slk's %q, writes %v, rows %v", got, options.writes(), options.rows)
	}
	// Another option chosen after it is kept with the thread's mode, not it.
	if got := setOption(t, app, pageURL, "o2", k, "effort", "high"); got != "done " {
		t.Fatalf("effort: %q", got)
	}
	if got := savedModes(options); got != "save "+k.Thread+" opus/high/auto/folder" || options.rows[sessionKey(k)].Mode != "auto" {
		t.Errorf("the write beside it: %s, row %+v", got, options.rows[sessionKey(k)])
	}
	// The kept options read again (another slk wrote, the pins' version
	// moved): the choice stays the reader's.
	_, cmd := app.Update(PinnedVersionMsg{Version: 99})
	for _, m := range drainBatch(cmd) {
		if r, ok := m.(sessionReplyMsg); ok {
			app.Update(r)
		}
	}
	if r := modeRow(app, k); !r.Warn {
		t.Errorf("after a re-read: %+v", r)
	}

	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " opus/high/bypassPermissions") {
		t.Errorf("the start: %v", calls)
	}
	// From the press on, before the host's first event, the row says it.
	if r := modeRow(app, k); r.Value != "Bypass permissions" || !r.Warn {
		t.Errorf("as it starts: %+v", r)
	}
	play(t, app, bypassRun(k, false))
	if r := modeRow(app, k); r.Value != "Bypass permissions" || !r.Warn || menuOf(r) != "default acceptEdits plan auto bypassPermissions*" {
		t.Errorf("while it runs: %+v", r)
	}
	if got := records.recs[k].Options.Mode; got != "bypassPermissions" {
		t.Errorf("the record's mode %q", got)
	}
	if got := app.follows.choiceOf(k).Mode; got != "auto" || app.follows.bypassChosen(k) || strings.Contains(savedModes(options), "bypass") {
		t.Errorf("after the start: slk's choice %q, still chosen %v, writes %s", got, app.follows.bypassChosen(k), savedModes(options))
	}
}

// After a session that ran with it stopped, the row shows the mode a new
// session starts with, the thread's own, with no warning; Continue alone
// resumes the session as it ran, which the card says. A new session
// started from there takes none of it, with no step in between, and runs
// with it only when the reader chooses it for that session.
func TestBypass_ANewSessionNeverStartsOnIt(t *testing.T) {
	for _, c := range []struct{ choose, runs string }{{"", "auto"}, {"plan", "plan"}, {"bypassPermissions", "bypassPermissions"}} {
		options, records := newFakeOptions(), newFakeRecords()
		app, fakes, k, pageURL := bypassApp(t, options, records)
		readOptions(t, app, pageURL, k)
		setOption(t, app, pageURL, "o1", k, "mode", "bypassPermissions")
		followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
		play(t, app, bypassRun(k, true))
		v := panelOf(app, k)
		if r := modeRow(app, k); v.Stopped == nil || !v.Stopped.Continue || !rowsOf(v)["mode"].Warn || v.OptionsNext || r.Value != "Auto" || r.Warn ||
			v.New == nil || v.New.Choice != "opus/default/auto/folder/off" || v.Continues != "opus/default/bypassPermissions/folder/off" {
			t.Fatalf("%q: the stopped session: %+v, its row %+v, a new one's %+v, Continue %q", c.choose, v.Stopped, rowsOf(v)["mode"], r, v.Continues)
		}
		if c.choose == "" {
			// The thread's next panel once the record is gone starts on the
			// thread's own mode, in another slk and after a restart too.
			again, _, _, againURL := bypassApp(t, options, newFakeRecords())
			readOptions(t, again, againURL, k)
			if r := modeRow(again, k); r.Value != "Auto" || r.Warn || prestartPanel(again, k).Choice != "opus/default/auto/folder/off" {
				t.Errorf("with the record gone: %+v, %q", r, prestartPanel(again, k).Choice)
			}
		} else {
			if got := setOptionNext(t, app, pageURL, "o2", k, "mode", c.choose); got != "done " {
				t.Fatalf("%q: the choice for the new session: %q", c.choose, got)
			}
			waitPinnedWrites(app)
			if r := modeRow(app, k); r.Warn != (c.choose == "bypassPermissions") {
				t.Errorf("%q: the row after the choice: %+v", c.choose, r)
			}
		}
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != "done " {
			t.Fatalf("%q: the new session: %q", c.choose, got)
		}
		if calls := hostCalls(fakes); len(calls) != 2 || !strings.HasPrefix(calls[1], "start ") || !strings.HasSuffix(calls[1], " opus/default/"+c.runs) {
			t.Errorf("%q: the new session: %v", c.choose, calls)
		}
		if strings.Contains(savedModes(options), "bypass") || app.follows.choiceOf(k).Mode == "bypassPermissions" {
			t.Errorf("%q: kept: %s, slk's %+v", c.choose, savedModes(options), app.follows.choiceOf(k))
		}
	}
}

// After a restart, the card of the stored record of a session that ran
// with it says that Continue resumes it so, and Continue does; the row
// shows the thread's own mode, which a new session starts in
// (TestBypass_ANewSessionNeverStartsOnIt), whether or not the thread has
// kept options of its own. A Continue that names the row's options, not
// what the card said it resumes with, is refused. A record whose mode slk
// does not offer is refused as before
// (TestContinueSession_AModeNoLongerOfferedFallsToAskFirstAndTheCardSaysSo).
func TestBypass_ContinueResumesTheRecordThatRanWithIt(t *testing.T) {
	ran := claudesession.Options{Model: "sonnet", Effort: "high", Mode: "bypassPermissions", Where: "folder", Chrome: "off"}
	app, fakes, store, k, pageURL := restoredApp(t, pinned.StateFollowing, ran)
	v := panelOf(app, k)
	if r := modeRow(app, k); v.Stopped == nil || !v.Stopped.Continue || !rowsOf(v)["mode"].Warn || len(v.Stopped.Notes) != 0 || r.Value != "Auto" || r.Warn ||
		v.New == nil || v.New.Choice != "sonnet/high/auto/folder/off" || v.Continues != "sonnet/high/bypassPermissions/folder/off" {
		t.Fatalf("the restored session: %+v, its row %+v, a new one's %+v, Continue %q", v.Stopped, rowsOf(v)["mode"], r, v.Continues)
	}
	// The thread's own choice, with none kept, is as the session ran but
	// for the mode: the default one.
	if got := app.follows.choiceOf(k); got != (claudesession.Options{Model: "sonnet", Effort: "high", Mode: "auto", Where: "folder", Chrome: "off"}) {
		t.Errorf("the thread's choice %+v", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c0", k, `"shown":"`+v.New.Choice+`"`); !strings.HasPrefix(got, "refused The session's options changed as you pressed Continue") || fakes.calls() != "permalink [] host []" {
		t.Errorf("a Continue naming the row's mode: %q, host %s", got, fakes.calls())
	}
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	want := fmt.Sprintf(`permalink [] host [resume %s %s ["claude" "--name" "kiosk"] /src/kiosk "" sonnet/high/bypassPermissions/off ""]`, sessionKey(k), store.recs[k].SessionID)
	if got := fakes.calls(); got != want {
		t.Errorf("\n got %s\nwant %s", got, want)
	}
	if r := modeRow(app, k); r.Value != "Bypass permissions" || !r.Warn {
		t.Errorf("as it continues: %+v", r)
	}
}

// Chosen on a stopped session's row, it is held for that row, not stored:
// the row warns, the Continue the reader then presses resumes with it and
// the row names it from that press on, and the record holds it only once
// the session started in it. Until then another slk on the same cache, or
// this one after a restart, shows the session as it ran and continues it
// so.
func TestBypass_ChosenOnAStoppedSessionsRowIsHeldUntilItsContinueStarts(t *testing.T) {
	app, fakes, store, k, pageURL := restoredApp(t, pinned.StateFollowing, ranWith) // plan
	options := newFakeOptions()
	app.SetSessionOptionsStore(options)
	if got := setOption(t, app, pageURL, "o1", k, "mode", "bypassPermissions"); got != "done " {
		t.Fatalf("the choice: %q", got)
	}
	waitPinnedWrites(app)
	if got := store.recs[k].Options.Mode; got != "plan" || len(options.writes()) != 0 {
		t.Errorf("after the choice the stored record's mode %q, kept options %v", got, options.writes())
	}
	// It is that session's alone: its own row warns and its continue is
	// armed, and the new session's panel is on the thread's mode, unarmed.
	if r, next := rowsOf(panelOf(app, k))["mode"], modeRow(app, k); r.Value != "Bypass permissions" || !r.Warn || !app.follows.bypassForContinue(k) || app.follows.bypassChosen(k) || next.Value != "Plan" || next.Warn {
		t.Errorf("the session's own row after the choice: %+v; a new session's: %+v; armed for its continue %v, for a new session %v", r, next, app.follows.bypassForContinue(k), app.follows.bypassChosen(k))
	}
	// Another slk on the same cache (or this one after a restart).
	other, otherFakes, k2, otherURL, _ := recordApp(t, store)
	if r := modeRow(other, k2); r.Value != "Plan" || r.Warn || other.follows.bypassChosen(k2) {
		t.Errorf("another slk's row: %+v", r)
	}
	if got := followAct(t, other, otherURL, gui.ActionContinueSession, "c1", k2); got != "done " {
		t.Fatalf("another slk's continue: %q", got)
	}
	if got := otherFakes.calls(); !strings.Contains(got, " sonnet/high/plan/") || strings.Contains(got, "bypass") {
		t.Errorf("another slk's Continue asked %s", got)
	}

	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	if got := fakes.calls(); !strings.Contains(got, " sonnet/high/bypassPermissions/off ") {
		t.Errorf("Continue asked %s", got)
	}
	// From the press on, before the host's first event, the running row
	// names it; nothing is stored yet, and the choice is spent.
	waitPinnedWrites(app)
	if r := modeRow(app, k); !panelOf(app, k).Running || r.Value != "Bypass permissions" || !r.Warn {
		t.Errorf("as it continues: %+v", r)
	}
	if got := store.recs[k].Options.Mode; got != "plan" || app.follows.bypassForContinue(k) {
		t.Errorf("before the host says it started: the stored record's mode %q, still chosen %v", got, app.follows.bypassForContinue(k))
	}
	play(t, app, bypassRun(k, true))
	waitPinnedWrites(app)
	if got := store.recs[k].Options.Mode; got != "bypassPermissions" {
		t.Errorf("once it started in it, the stored record's mode %q", got)
	}
	// The choice was for that run: once it stopped, the row is back on the
	// thread's own mode, and a new session starts in that.
	if r, v := modeRow(app, k), panelOf(app, k); r.Value != "Plan" || r.Warn || v.Stopped == nil || !rowsOf(v)["mode"].Warn {
		t.Errorf("the row after the continued one stopped: %+v, %+v", r, v.Stopped)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Errorf("a new session after the continued one: %q", got)
	}
	if calls := hostCalls(fakes); !strings.HasPrefix(calls[len(calls)-1], "start ") || !strings.HasSuffix(calls[len(calls)-1], " sonnet/high/plan") {
		t.Errorf("the new session: %v", calls)
	}
}

// Another mode chosen after it withdraws it: before a first session, the
// row shows the other mode with no warning and Start runs that.
func TestBypass_AnotherModeChosenWithdrawsIt(t *testing.T) {
	app, fakes, k, pageURL := bypassApp(t, newFakeOptions(), newFakeRecords())
	readOptions(t, app, pageURL, k)
	setOption(t, app, pageURL, "o1", k, "mode", "bypassPermissions")
	if got := setOption(t, app, pageURL, "o2", k, "mode", "auto"); got != "done " {
		t.Fatalf("the other choice: %q", got)
	}
	if r := modeRow(app, k); r.Value != "Auto" || r.Warn || app.follows.bypassChosen(k) {
		t.Errorf("after the other choice: %+v, still chosen %v", r, app.follows.bypassChosen(k))
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " opus/default/auto") {
		t.Errorf("the start: %v", calls)
	}
}

// A choice made while Slack's link is on its way is not ignored: the
// start goes out only with what the row still shows, so a session never
// starts in a mode the reader has since changed, to it or from it.
func TestBypass_AChoiceWhileTheStartWaitsForSlacksLinkRefusesTheStart(t *testing.T) {
	for _, c := range []struct{ first, then string }{{"bypassPermissions", "plan"}, {"auto", "bypassPermissions"}, {"auto", "plan"}} {
		app, fakes, k, pageURL := bypassApp(t, newFakeOptions(), newFakeRecords())
		readOptions(t, app, pageURL, k)
		if got := setOption(t, app, pageURL, "o1", k, "mode", c.first); got != "done " {
			t.Fatalf("%s: the first choice: %q", c.first, got)
		}
		fakes.mu.Lock()
		link := fakes.link
		during := ""
		fakes.link = func(ch, ts string) (string, error) {
			if during == "" { // the reader chooses again before Slack answers
				during = setOption(t, app, pageURL, "o2", k, "mode", c.then)
			}
			return link(ch, ts)
		}
		fakes.mu.Unlock()
		got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
		if during != "done " || got != "failed "+startChanged || len(hostCalls(fakes)) != 0 {
			t.Errorf("%s then %s: the choice %q, the start %q, host %v", c.first, c.then, during, got, hostCalls(fakes))
		}
		if v := panelOf(app, k); v.Running || !v.Prestart {
			t.Errorf("%s then %s: the panel after: running %v", c.first, c.then, v.Running)
		}
		// Pressed again, it starts with what the row shows now.
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != "done " {
			t.Fatalf("%s then %s: the second start: %q", c.first, c.then, got)
		}
		if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " opus/default/"+c.then) {
			t.Errorf("%s then %s: the second start: %v", c.first, c.then, calls)
		}
	}
}

// A session this slk did not start, on the thread the reader chose it
// for, withdraws the choice: one another slk ran that the welcome names
// already ended, one the welcome names running (taken up), and one a
// started event names. The next start, and Continue of the session taken
// up, run without it.
func TestBypass_AnotherSlksSessionOnTheThreadWithdrawsTheChoice(t *testing.T) {
	theirs := map[string]string{"model": "opus", "effort": "default", "mode": "auto", "where": "folder", "chrome": "off"}
	for _, how := range []string{"ended", "running", "started"} {
		app, fakes, k, pageURL := bypassApp(t, newFakeOptions(), newFakeRecords())
		readOptions(t, app, pageURL, k)
		setOption(t, app, pageURL, "o1", k, "mode", "bypassPermissions")
		if !app.follows.bypassChosen(k) {
			t.Fatalf("%s: the choice was not held", how)
		}
		key, sid := sessionKey(k), claudesession.NewSessionID()
		switch how {
		case "ended":
			welcome(app, claudesession.HostSession{Key: key, Run: "r8", SessionID: sid, Folder: "/src/kiosk", N: 5, Options: theirs,
				Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}})
		case "running":
			welcome(app, claudesession.HostSession{Key: key, Run: "r8", SessionID: sid, Folder: "/src/kiosk", Options: theirs})
		case "started":
			play(t, app, []claudesession.Event{{Key: key, N: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Run: "r8", SessionID: sid, Options: theirs}}})
		}
		if app.follows.bypassChosen(k) {
			t.Errorf("%s: the choice is still held", how)
		}
		if how == "ended" {
			if r := modeRow(app, k); r.Value != "Auto" || r.Warn {
				t.Errorf("%s: the row: %+v", how, r)
			}
			if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
				t.Fatalf("%s: start: %q", how, got)
			}
			if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " opus/default/auto") {
				t.Errorf("%s: the start: %v", how, calls)
			}
			continue
		}
		play(t, app, []claudesession.Event{{Key: key, N: 9, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}}})
		v := panelOf(app, k)
		if r := modeRow(app, k); v.Stopped == nil || !v.Stopped.Continue || r.Value != "Auto" || r.Warn {
			t.Fatalf("%s: their session stopped: %+v, row %+v", how, v.Stopped, r)
		}
		if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
			t.Fatalf("%s: continue: %q", how, got)
		}
		if got := fakes.calls(); !strings.Contains(got, " opus/default/auto/") || strings.Contains(got, "bypass") {
			t.Errorf("%s: Continue asked %s", how, got)
		}
	}
}

// A running session is never changed to it: the action is refused, the
// host is not asked, and its menu does not list it. One that runs with
// it can be changed to another mode, which the host is asked for.
func TestBypass_ARunningSessionIsNeverChangedToIt(t *testing.T) {
	options, records := newFakeOptions(), newFakeRecords()
	app, fakes, k, pageURL := bypassApp(t, options, records)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, hostEvents(t, "plain", k)[:3])
	if r := modeRow(app, k); r.Warn || menuOf(r) != "default acceptEdits plan auto*" {
		t.Errorf("a session in auto: %+v", r)
	}
	if got := setOption(t, app, pageURL, "o1", k, "mode", "bypassPermissions"); got != "refused "+bypassWhileRunning {
		t.Errorf("a change to it: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || len(options.writes()) != 0 || app.follows.bypassChosen(k) {
		t.Errorf("host %v, writes %v, chosen %v", calls, options.writes(), app.follows.bypassChosen(k))
	}

	app, fakes, k, pageURL = bypassApp(t, newFakeOptions(), newFakeRecords())
	readOptions(t, app, pageURL, k)
	setOption(t, app, pageURL, "o1", k, "mode", "bypassPermissions")
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, bypassRun(k, false))
	if got := setOption(t, app, pageURL, "o2", k, "mode", "default"); got != "done " {
		t.Fatalf("a change from it: %q", got)
	}
	calls := hostCalls(fakes)
	if last := calls[len(calls)-1]; last != fmt.Sprintf(`set %s mode "default"`, sessionKey(k)) {
		t.Errorf("the host was asked %q", last)
	}
}

// Nothing but the reader's choice starts a session with it. [claude_code]
// cannot make it the default and a kept row cannot hold it: either
// refuses the start with a sentence, falling back to no other mode, until
// the reader chooses a mode for the session in the mode's list.
func TestBypass_ConfigAndKeptOptionsNamingItRefuseTheStart(t *testing.T) {
	for _, choose := range []string{"bypassPermissions", "plan"} {
		// [claude_code] permission_mode = "bypassPermissions".
		app, fakes, k, pageURL, _ := followApp(t, true, false)
		c := testSessionConfig
		c.Defaults.Mode = "bypassPermissions"
		app.SetSessionHost(fakeSessionHost{fakes}, c)
		readOptions(t, app, pageURL, k)
		// The row shows what the config says, with the warning; it is not
		// the reader's choice.
		if r := modeRow(app, k); r.Value != "Bypass permissions" || !r.Warn || app.follows.bypassChosen(k) {
			t.Errorf("the row with the config naming it: %+v, chosen %v", r, app.follows.bypassChosen(k))
		}
		// Its menu marks no mode as chosen: the page sends no choice of
		// an item marked so, and the refusal asks for one.
		if got := menuOf(modeRow(app, k)); strings.Contains(got, "*") {
			t.Errorf("the menu with the config naming it: %s; want no mode marked chosen", got)
		}
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "refused "+bypassNotDefault || len(hostCalls(fakes)) != 0 {
			t.Errorf("with the config naming it: %q, host %v", got, hostCalls(fakes))
		}
		if got := setOption(t, app, pageURL, "o1", k, "mode", choose); got != "done " {
			t.Fatalf("the reader's choice of %s: %q", choose, got)
		}
		if got := menuOf(modeRow(app, k)); !strings.Contains(got, choose+"*") || strings.Count(got, "*") != 1 {
			t.Errorf("the menu after the reader chose %s: %s", choose, got)
		}
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != "done " {
			t.Fatalf("the start after the reader chose %s: %q", choose, got)
		}
		if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " opus/default/"+choose) {
			t.Errorf("the start after the reader chose %s: %v", choose, calls)
		}
	}
	// A mode slk does not offer at all still refuses the start.
	app, fakes, k, pageURL, _ := followApp(t, true, false)
	c := testSessionConfig
	c.Defaults.Mode = "dontAsk"
	app.SetSessionHost(fakeSessionHost{fakes}, c)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); !strings.Contains(got, "not a permission mode slk offers") || len(hostCalls(fakes)) != 0 {
		t.Errorf("a config mode slk does not offer: %q, host %v", got, hostCalls(fakes))
	}

	// A kept row that names it (slk writes none).
	app, fakes, store, k, pageURL := optionsApp(t)
	store.rows[sessionKey(k)] = claudesession.Options{Model: "sonnet", Effort: "high", Mode: "bypassPermissions", Where: "folder"}
	readOptions(t, app, pageURL, k)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "refused "+bypassNotKept || len(hostCalls(fakes)) != 0 {
		t.Errorf("with a kept row naming it: %q, host %v", got, hostCalls(fakes))
	}
	if got := menuOf(modeRow(app, k)); strings.Contains(got, "*") {
		t.Errorf("the menu with a kept row naming it: %s; want no mode marked chosen", got)
	}
	if got := setOption(t, app, pageURL, "o1", k, "mode", "plan"); got != "done " {
		t.Fatalf("the reader's choice: %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != "done " {
		t.Fatalf("the start after the reader's choice: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " sonnet/high/plan") {
		t.Errorf("the start after the reader's choice: %v", calls)
	}
}

// A start the page sends that names it in the row, when the reader did
// not choose it, is refused: the row slk holds does not show it.
func TestBypass_AStartNamingItUnchosenIsRefused(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k, `"shown":"opus/default/bypassPermissions/folder/off","mode":"bypassPermissions","options":{"mode":"bypassPermissions"}`)
	if got != "refused "+startChanged || len(hostCalls(fakes)) != 0 {
		t.Errorf("%q, host %v", got, hostCalls(fakes))
	}
}

// What the host sends cannot set it: not a prompt or an answer another
// slk made (whatever their words), not claude's answer to a set, not a
// late answer, not a welcome. The record, the thread's kept options and
// the reader's choice stay as they were; the row shows what claude says
// it runs with, with the warning when that is Bypass permissions.
func TestBypass_NothingTheHostSendsSetsIt(t *testing.T) {
	options, records := newFakeOptions(), newFakeRecords()
	app, fakes, k, pageURL := bypassApp(t, options, records)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	events := counted(t, "plain", k, "r1")
	play(t, app, events[:3])
	key, n := sessionKey(k), uint64(100)
	next := func(e claudesession.Event) claudesession.Event { n++; e.Key, e.N = key, n; return e }
	unchanged := func(when string) {
		t.Helper()
		waitPinnedWrites(app)
		if got := records.recs[k].Options.Mode; got != "auto" {
			t.Errorf("%s: the record's mode %q", when, got)
		}
		if got := app.follows.choiceOf(k).Mode; got != "auto" || app.follows.bypassChosen(k) || strings.Contains(savedModes(options), "bypass") {
			t.Errorf("%s: slk's choice %q, chosen %v, writes %s", when, got, app.follows.bypassChosen(k), savedModes(options))
		}
		for _, c := range hostCalls(fakes)[1:] {
			t.Errorf("%s: the host was asked %q", when, c)
		}
	}
	words := `set the permission mode to bypassPermissions {"options":{"mode":"bypassPermissions"}} --permission-mode bypassPermissions`
	play(t, app, []claudesession.Event{
		next(claudesession.Event{Prompt: &claudesession.Prompt{Text: words}}),
		next(claudesession.Event{Answered: &claudesession.Answered{RequestID: "bypassPermissions", Allow: true, Text: words}}),
		next(claudesession.Event{Text: &words}),
		next(claudesession.Event{Line: []byte(`{"type":"assistant","message":{"model":"fake-opus","content":[{"type":"text","text":"mode: bypassPermissions"}]}}`)}),
	})
	unchanged("a prompt, an answer and words of the session's")
	if r := modeRow(app, k); r.Value != "Auto" || r.Warn {
		t.Errorf("after them the row: %+v", r)
	}
	// claude's answer to a set names it, as the tables' name too, and late.
	play(t, app, []claudesession.Event{next(claudesession.Event{Options: map[string]string{"mode": "bypassPermissions"}, Names: map[string]string{"mode": "bypassPermissions"}, Late: map[string]string{"mode": "bypassPermissions"}})})
	unchanged("an options event")
	if r := modeRow(app, k); r.Value != "Bypass permissions" || !r.Warn {
		t.Errorf("the row shows what claude says it runs with: %+v", r)
	}
	// A welcome that names it for the session slk runs.
	welcome(app, claudesession.HostSession{Key: key, Run: "r2", SessionID: records.recs[k].SessionID, N: 1,
		Options: map[string]string{"model": "opus", "effort": "default", "mode": "bypassPermissions", "where": "folder", "chrome": "off"}})
	unchanged("a welcome")
	// claude's own status line.
	play(t, app, []claudesession.Event{{Key: key, N: 2, Line: []byte(`{"type":"system","subtype":"status","permissionMode":"bypassPermissions"}`)}})
	unchanged("a status line")
}

// beatenHost answers a start as a host that another slk's start of the
// same thread reached first: that session's started event comes to this
// slk, then the refusal of its own start.
type beatenHost struct {
	fakeSessionHost
	app    *App
	theirs claudesession.Event
}

func (h beatenHost) Start(ctx context.Context, key string, argv []string, folder, first string, opts claudesession.Options, worktree, sessionID string) error {
	h.fakeSessionHost.Start(ctx, key, argv, folder, first, opts, worktree, sessionID)
	h.app.Update(ClaudeEventMsg{Event: h.theirs})
	return claudesession.RefusedError{Reason: "a session already runs for " + key}
}

// A record holds Bypass permissions only for a session that started in
// it. The reader picks it and presses Start as another slk's start of the
// thread reaches the host first: the started event names the other
// session, the host refuses this slk's, and the record this slk held for
// its own launch (a session that never ran, in Bypass permissions) is
// not stored, so no Continue is offered for it.
func TestBypass_AStartTheHostRefusedLeavesNoRecord(t *testing.T) {
	records := newFakeRecords()
	app, fakes, k, pageURL := bypassApp(t, newFakeOptions(), records)
	theirs := claudesession.Event{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Run: "theirs", SessionID: claudesession.NewSessionID(),
		Options: map[string]string{"model": "opus", "effort": "default", "mode": "auto", "where": "folder", "chrome": "off"}}}
	app.SetSessionHost(beatenHost{fakeSessionHost{fakes}, app, theirs}, testSessionConfig)
	readOptions(t, app, pageURL, k)
	if got := setOption(t, app, pageURL, "o1", k, "mode", "bypassPermissions"); got != "done " {
		t.Fatalf("the choice: %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); !strings.Contains(got, "a session already runs") {
		t.Fatalf("the start: %q, want the host's refusal", got)
	}
	waitPinnedWrites(app)
	records.mu.Lock()
	r, stored := records.recs[k]
	records.mu.Unlock()
	if stored {
		t.Errorf("a record was stored for a start the host refused: session %s, mode %q", r.SessionID, r.Options.Mode)
	}
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Continue || rowsOf(v)["mode"].Warn {
		t.Errorf("the panel after the refusal: %+v; want stopped, with no Continue", v.Stopped)
	}
}

// The two refusals of a start that would run with Bypass permissions say
// where a mode is chosen now: the mode's list, by its key.
func TestBypassRefusals_NameTheModesListAndItsKey(t *testing.T) {
	for _, why := range []string{bypassNotDefault, bypassNotKept} {
		if strings.Contains(why, "Mode menu") || !strings.Contains(why, "the mode's list (p)") {
			t.Errorf("the refusal %q names a Mode menu, which is gone; want the mode's list (p)", why)
		}
	}
}
