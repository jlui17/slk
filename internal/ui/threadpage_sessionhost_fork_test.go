package ui

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// counted is a scenario the fake claude played, as today's host sends
// it: each event counted (n from 1) in the run run.
func counted(t *testing.T, name string, k pinned.Key, run string) []claudesession.Event {
	t.Helper()
	events := hostEvents(t, name, k)
	for i := range events {
		events[i].N = uint64(i + 1)
		if events[i].Started != nil {
			events[i].Started.Run = run
		}
	}
	return events
}

// welcome delivers the host's welcome to app and runs what it starts.
func welcome(app *App, sessions ...claudesession.HostSession) {
	runPinned(app, reducePinnedOnly(app, ClaudeWelcomeMsg{Welcome: claudesession.Welcome{Protocol: 2, HostID: "h1", Code: "c1", Sessions: sessions}}))
	waitPinnedWrites(app)
}

func panelOf(app *App, k pinned.Key) gui.SessionPanel {
	return app.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, pinClock)
}

// Losing the host stops nothing: the session runs on, the panel says slk
// is reconnecting, slk dials again with what it has, and the welcome
// that names the session ends the words.
func TestHostLost_TheSessionRunsOnWhileSlkReconnects(t *testing.T) {
	app, fakes, k, now := followStarted(t)
	events := counted(t, "plain", k, "r1")
	play(t, app, events[:4])
	app.Update(ClaudeHostLostMsg{})
	tr := app.followTranscript(k)
	if tr.State == pinned.StateStopped {
		t.Fatalf("the loss stopped it: %+v", tr.Exit)
	}
	if v := panelOf(app, k); v.HostNote != "Reconnecting to the claude host…" || v.Stopped != nil {
		t.Errorf("foot %q stopped %+v", v.HostNote, v.Stopped)
	}
	*now = now.Add(5 * time.Second)
	runPinned(app, reducePinnedOnly(app, claudeReconnectMsg{}))
	if len(fakes.connects) != 1 || fakes.connects[0][sessionKey(k)] != (claudesession.Since{Run: "r1", N: 4}) {
		t.Fatalf("connects %v", fakes.connects)
	}
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", N: 9, InTurn: true})
	if v := panelOf(app, k); v.HostNote != "" || tr.State == pinned.StateStopped {
		t.Errorf("after the welcome: foot %q state %s", v.HostNote, tr.State)
	}
	// The replay: what it had already changes nothing, the rest goes on.
	play(t, app, events[2:9])
	if tr.Seen != 9 {
		t.Errorf("seen %d", tr.Seen)
	}
}

// 30 s without the host: each session slk ran shows lost, not stopped
// (one in a turn reads Halted, with Continue), and so does one a welcome
// no longer names. A host that comes back with the session takes it up
// again, and the line that said it was lost goes.
func TestHostLost_After30sOrAWelcomeWithoutItTheSessionIsLost(t *testing.T) {
	app, fakes, k, now := followStarted(t)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	calls := len(fakes.host)
	app.Update(ClaudeHostLostMsg{})
	*now = now.Add(reconnectFor)
	runPinned(app, reducePinnedOnly(app, claudeReconnectMsg{}))
	tr := app.followTranscript(k)
	if tr.State != pinned.StateStopped || !tr.Halted() || tr.Exit != nil {
		t.Fatalf("%s lost %d %+v", tr.State, tr.Lost, tr.Exit)
	}
	if v := panelOf(app, k); v.HostNote != "Reconnecting to the claude host…" || v.Stopped != nil || v.Halted == nil || !v.ComesBack {
		t.Errorf("foot %q stopped %+v halted %+v", v.HostNote, v.Stopped, v.Halted)
	}
	if got := len(fakes.host); got != calls {
		t.Errorf("with no host slk asked it for something: %q", fakes.host[calls:])
	}
	// The host comes back after all: its welcome takes the session up
	// again, with what slk showed.
	items := len(tr.Items)
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: app.follows.records[k].SessionID, N: 9, InTurn: true})
	if tr := app.followTranscript(k); tr.State != pinned.StateWorking || len(tr.Items) != items-1 {
		t.Errorf("the host back: %s, %d items of %d", tr.State, len(tr.Items), items)
	}

	app, _, k, _ = followStarted(t)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	welcome(app)
	if tr := app.followTranscript(k); tr.State != pinned.StateStopped || !tr.Halted() {
		t.Errorf("a welcome without it: %s lost %d", tr.State, tr.Lost)
	}
	if v := panelOf(app, k); v.Halted == nil || v.Stopped != nil {
		t.Errorf("a welcome without it: stopped %+v halted %+v", v.Stopped, v.Halted)
	}
}

// After a restart slk connects once its records are read, naming what
// its kept items hold; the welcome takes the session up again where it
// is, with the events slk missed, and nothing ran or resumed.
func TestRestart_TheWelcomeTakesUpTheSessionThatRanOn(t *testing.T) {
	store := newFakeRecords()
	app, _, k, pageURL, _ := recordApp(t, store)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	events := counted(t, "plain", k, "r1")
	play(t, app, events[:10]) // its first turn ended: items kept at n 10

	again, fakes, _, _, _ := recordApp(t, store)
	if len(fakes.connects) != 1 || fakes.connects[0][sessionKey(k)] != (claudesession.Since{Run: "r1", N: 10}) {
		t.Fatalf("connects %v", fakes.connects)
	}
	tr := again.followTranscript(k)
	if tr.State != pinned.StateStopped || !tr.AwaitsHost {
		t.Fatalf("before the welcome: %s awaits %t", tr.State, tr.AwaitsHost)
	}
	r := store.recs[k]
	welcome(again, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: r.SessionID, N: 16, InTurn: true})
	tr = again.followTranscript(k)
	if tr.State != pinned.StateWorking || tr.Exit != nil {
		t.Fatalf("after the welcome: %s %+v", tr.State, tr.Exit)
	}
	before := len(tr.Items)
	play(t, again, events[8:16])
	if tr.Seen != 16 || len(tr.Items) <= before {
		t.Errorf("seen %d items %d -> %d", tr.Seen, before, len(tr.Items))
	}
	if got := fakes.calls(); got != "permalink [] host []" {
		t.Errorf("the restart asked %s", got)
	}
	if v := panelOf(again, k); v.Stopped != nil || !v.Running {
		t.Errorf("panel %+v", v.Stopped)
	}
	// Its record says it runs again; slk's next restart asks after n 16.
	if got := store.writes("record"); got[len(got)-1] != "record working" {
		t.Errorf("record writes %q", got)
	}
}

// A session another slk started is taken up from the welcome, or from
// its started event while this slk is connected, with its open ask.
func TestWelcome_TakesUpASessionAnotherSlkStarted(t *testing.T) {
	app, _, k, _, _ := followApp(t, true, true)
	ask := json.RawMessage(`{"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"make build"}}}`)
	sid := claudesession.NewSessionID()
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r9", SessionID: sid, Folder: "/src/kiosk", N: 5, InTurn: true,
		Options: map[string]string{"model": "opus", "mode": "auto"}, Asks: []json.RawMessage{ask}})
	tr := app.followTranscript(k)
	if tr == nil || tr.State != pinned.StateAsks || tr.OpenAsk().Detail != "make build" {
		t.Fatalf("%+v", tr)
	}
	if r := app.follows.records[k]; r.SessionID != sid || r.Options.Model != "opus" {
		t.Errorf("record %+v", r)
	}
	// One for a thread not pinned here is not.
	other := pinned.Key{Team: k.Team, Channel: "C9", Thread: "1.000900"}
	welcome(app, claudesession.HostSession{Key: sessionKey(other), Run: "r8", SessionID: claudesession.NewSessionID(), N: 2})
	if app.followTranscript(other) != nil {
		t.Error("took up a session of a thread not pinned here")
	}

	app, _, k, _, _ = followApp(t, true, true)
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: sessionKey(k), N: 1,
		Started: &claudesession.Started{Folder: "/src/kiosk", SessionID: sid, Run: "r7", Options: map[string]string{"model": "sonnet"}}}})
	if tr := app.followTranscript(k); tr == nil || tr.State == pinned.StateStopped || tr.Run != "r7" || tr.Seen != 1 {
		t.Fatalf("from its started event: %+v", tr)
	}
}

// A host whose file changed on disk since it started (its welcome's
// stale) says so in the foot while a session runs.
func TestWelcome_AHostWithOlderCodeSaysSo(t *testing.T) {
	app, _, k, _ := followStarted(t)
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1"})
	if v := panelOf(app, k); v.HostNote != "" {
		t.Errorf("foot of a current host %q", v.HostNote)
	}
	runPinned(app, reducePinnedOnly(app, ClaudeWelcomeMsg{Welcome: claudesession.Welcome{Stale: true, Sessions: []claudesession.HostSession{{Key: sessionKey(k), Run: "r1"}}}}))
	if v := panelOf(app, k); !strings.Contains(v.HostNote, "runs older code") {
		t.Errorf("foot %q", v.HostNote)
	}
}
