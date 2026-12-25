package ui

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A stopped session slk can continue is the thread's session still
// (docs/fork.md, "A session he ended has no card"): its row is its own,
// and the new session he may start in its place has a panel of its own.

// rowsOf is v's options' rows, by option.
func rowsOf(v gui.SessionPanel) map[string]gui.SessionOptionRow {
	out := map[string]gui.SessionOptionRow{}
	for _, r := range v.Options {
		out[r.Option] = r
	}
	return out
}

// A session he ended, which ran in Bypass permissions and without
// Chrome: the panel says he ended it, with no "Next session", and its row
// shows what his message or Continue resumes it with, as it ran: Bypass
// permissions with its warning, marked as chosen, and where it runs and
// Chrome as set. The new session he may start in its place is a panel of
// its own, in the thread's own mode and with Chrome.
func TestSessionPanel_ASessionHeEndedShowsWhatItContinuesWith(t *testing.T) {
	ran := claudesession.Options{Model: "sonnet", Effort: "high", Mode: "bypassPermissions", Where: "folder", Chrome: "off"}
	app, _, _, _, k, _ := stoppedApp(t, ran, nil)
	v := panelOf(app, k)
	if v.Stopped == nil || !v.Stopped.ByReader || !v.Stopped.Continue || v.Stopped.Failed || len(v.Stopped.Notes) != 0 || v.OptionsNext || v.Message != gui.SessionMessageResumes {
		t.Fatalf("the session he ended: %+v, next %v, message %q; want it ended by him, to continue, with no \"Next session\" and no note", v.Stopped, v.OptionsNext, v.Message)
	}
	if w := v.Word; w.Text != "Stopped" || w.Shape != pinned.ShapeSquare || w.Tone != pinned.ToneGrey {
		t.Errorf("its word in the panel's header: %+v; want Stopped with the grey square", w)
	}
	if w := app.buildThreadState(threadStateFed{ch: k.Channel, ts: k.Thread}, pinClock).Session; w != v.Word {
		t.Errorf("the thread header's chip says %+v; want the panel's word, the grey square's, %+v", w, v.Word)
	}
	rows := rowsOf(v)
	if r := rows["mode"]; r.Value != "Bypass permissions" || !r.Warn || menuOf(r) != "default acceptEdits plan auto bypassPermissions*" {
		t.Errorf("its mode: %+v, menu %s; want Bypass permissions, as it ran, chosen", r, menuOf(r))
	}
	if r := rows["chrome"]; !r.Fixed || r.Value != "Off" || len(r.Choices) != 0 {
		t.Errorf("its Chrome: %+v; want Off, set", r)
	}
	if r := rows["where"]; !r.Fixed || r.Value != "In the folder" {
		t.Errorf("where it runs: %+v; want the folder, set", r)
	}
	if v.Choice != "sonnet/high/bypassPermissions/folder/off" || v.Continues != v.Choice {
		t.Errorf("its row %q, Continue %q; want both as it ran", v.Choice, v.Continues)
	}
	n := v.New
	if n == nil || !n.Prestart || n.Loading || n.Message != gui.SessionMessageStarts || n.Choice != "sonnet/high/auto/folder/on" || !n.CanFollow || n.Placeholder != sessionPlaceholder(pinned.StateFollowing) {
		t.Fatalf("the new session's panel: %+v", n)
	}
	rows = rowsOf(*n)
	if r := rows["mode"]; r.Value != "Auto" || r.Warn || strings.Contains(menuOf(r), "bypassPermissions*") {
		t.Errorf("a new session's mode: %+v, menu %s; want the thread's own", r, menuOf(r))
	}
	if r := rows["chrome"]; r.Fixed || r.Value != "On" {
		t.Errorf("a new session's Chrome: %+v; want On, to choose", r)
	}
	if r := rows["where"]; r.Fixed {
		t.Errorf("where a new session runs: %+v; want it to choose", r)
	}
}

// A session that stopped by itself and slk can continue has the same row,
// and its card: nothing says he ended it. It failed, so its word in the
// panel's header has the amber triangle of what needs him, as its card's
// line has. One slk cannot continue has the next session's row, under
// "Next session", and no panel of a new one: its own box starts it.
func TestSessionPanel_ASessionThatStoppedByItself(t *testing.T) {
	options, records := newFakeOptions(), newFakeRecords()
	k := pinKey(pinnedAgo(300)) // followApp's pinned thread
	records.recs[k] = claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: claudesession.NewSessionID(),
		Folder: "/src/kiosk", Options: ranWithoutChrome, StartedAt: pinClock.Add(-time.Hour), State: pinned.StateFollowing, StateAt: pinClock.Add(-time.Minute),
		Ended: "Claude Code exited with code 3.", EndedBy: claudesession.EndedByClaude}
	app, fakes, _, _ := bypassApp(t, options, records)
	fakes.chrome = true
	welcome(app)
	v := panelOf(app, k)
	if v.Stopped == nil || v.Stopped.ByReader || !v.Stopped.Continue || !v.Stopped.Failed || v.OptionsNext || v.New == nil {
		t.Fatalf("stopped by itself: %+v, next %v, new %v; want a failed card with Continue, its own row and a new session's panel", v.Stopped, v.OptionsNext, v.New != nil)
	}
	if r := rowsOf(v)["chrome"]; !r.Fixed || r.Value != "Off" {
		t.Errorf("its Chrome: %+v; want Off, set", r)
	}
	if w := v.Word; w.Kind != pinned.KindStopped || w.Text != "Stopped" || w.Shape != pinned.ShapeTriangle || w.Tone != pinned.ToneAmber {
		t.Errorf("its word in the panel's header: %+v; want Stopped with the amber triangle", w)
	}
	// The thread header's chip has the header's sign: the amber triangle.
	if w := app.buildThreadState(threadStateFed{ch: k.Channel, ts: k.Thread}, pinClock).Session; w != v.Word {
		t.Errorf("the thread header's chip says %+v; want the panel's word, %+v", w, v.Word)
	}
	rec := app.follows.records[k]
	rec.SessionID = ""
	app.follows.records[k] = rec
	v = panelOf(app, k)
	if v.Stopped == nil || v.Stopped.Continue || !v.OptionsNext || v.New != nil || v.Message != gui.SessionMessageStarts {
		t.Errorf("one slk cannot continue: %+v, next %v, new %v, message %q; want the next session's row and no other panel", v.Stopped, v.OptionsNext, v.New != nil, v.Message)
	}
}

// The stopped session's own row and the new session's panel hold two
// choices: a choice names the panel it was made in and changes that one
// alone. Bypass permissions chosen for a new session does not arm the
// stopped session's continue, nor the reverse, and the record changes
// only by a choice on the session's own row.
func TestSessionOption_TheTwoPanelsHoldTwoChoices(t *testing.T) {
	app, _, store, k, pageURL := restoredApp(t, pinned.StateFollowing, ranWith) // sonnet, high, plan
	options := newFakeOptions()
	app.SetSessionOptionsStore(options)
	v := panelOf(app, k)
	if v.For == "" || v.For == gui.SessionForNew || v.For != v.Began || v.New == nil || v.New.For != gui.SessionForNew {
		t.Fatalf("the stopped session's row is for %q (began %q), its new panel %+v; want the session's own name and a new one", v.For, v.Began, v.New)
	}
	own := v.For
	f := &app.follows
	modes := func() (cont, next, kept string) {
		waitPinnedWrites(app)
		c, _ := f.continueOptions(k)
		return c.Mode, f.shownChoice(k).Mode, store.recs[k].Options.Mode
	}
	pick := func(id, option, value, panel string) {
		t.Helper()
		if got := setOptionFor(t, app, pageURL, id, k, option, value, panel); got != "done " {
			t.Fatalf("%s %s for %q: %q", option, value, panel, got)
		}
	}
	// The thread has no kept options row yet: a choice on the session's own
	// row first keeps the thread's choice as it stands, so the record it
	// changes is never read as the new session's.
	key := k.Team + "/" + k.Channel + "/" + k.Thread
	if _, ok := options.rows[key]; ok {
		t.Fatalf("the thread has a kept options row before any choice: %+v", options.rows[key])
	}
	stood := f.shownChoice(k)
	pick("o0", "effort", "low", own)
	waitPinnedWrites(app)
	if row, ok := options.rows[key]; !ok || row.Model != stood.Model || row.Effort != stood.Effort || row.Mode != stood.Mode {
		t.Errorf("Low chosen on the session's own row with no kept row: the thread's kept row %+v (kept %v); want the choice as it stood, %s", row, ok, stood)
	}
	if c, _ := f.continueOptions(k); c.Effort != "low" || f.shownChoice(k).Effort != stood.Effort || store.recs[k].Options.Effort != "low" {
		t.Errorf("Low chosen on the session's own row: its continue %q, the new session %q, the record %q; want low, %s, low", c.Effort, f.shownChoice(k).Effort, store.recs[k].Options.Effort, stood.Effort)
	}
	// Bypass permissions for the new session arms the new session alone.
	pick("n1", "mode", claudesession.ModeBypass, gui.SessionForNew)
	if c, n, r := modes(); c != "plan" || n != claudesession.ModeBypass || r != "plan" {
		t.Errorf("Bypass chosen for the new session: its continue %q, the new session %q, the record %q; want plan, bypassPermissions, plan", c, n, r)
	}
	// Another mode for it withdraws that, and leaves the record alone.
	pick("n2", "mode", "acceptEdits", gui.SessionForNew)
	if c, n, r := modes(); c != "plan" || n != "acceptEdits" || r != "plan" {
		t.Errorf("Accept edits chosen for the new session: its continue %q, the new session %q, the record %q; want plan, acceptEdits, plan", c, n, r)
	}
	// Bypass permissions on the session's own row arms its continue alone,
	// and is held, not written.
	pick("o1", "mode", claudesession.ModeBypass, own)
	if c, n, r := modes(); c != claudesession.ModeBypass || n != "acceptEdits" || r != "plan" {
		t.Errorf("Bypass chosen on the session's own row: its continue %q, the new session %q, the record %q; want bypassPermissions, acceptEdits, plan", c, n, r)
	}
	// Another mode there withdraws it and is the record's.
	pick("o2", "mode", "auto", own)
	if c, n, r := modes(); c != "auto" || n != "acceptEdits" || r != "auto" {
		t.Errorf("Auto chosen on the session's own row: its continue %q, the new session %q, the record %q; want auto, acceptEdits, auto", c, n, r)
	}
	// A model, each way.
	pick("o3", "model", "opus", own)
	pick("n3", "model", "haiku", gui.SessionForNew)
	waitPinnedWrites(app)
	if c, _ := f.continueOptions(k); c.Model != "opus" || f.shownChoice(k).Model != "haiku" || store.recs[k].Options.Model != "opus" {
		t.Errorf("Opus on its own row, Haiku for the new session: its continue %q, the new session %q, the record %q", c.Model, f.shownChoice(k).Model, store.recs[k].Options.Model)
	}
	// A name the panel does not have, or none, changes nothing.
	for _, panel := range []string{"", "1", own + "0"} {
		if got := setOptionFor(t, app, pageURL, "x"+panel, k, "mode", "plan", panel); !strings.HasPrefix(got, "refused The panel changed as you chose") {
			t.Errorf("a choice for the panel %q: %q; want it refused", panel, got)
		}
	}
	// Where it runs, and its Chrome, are not the stopped session's to change.
	for _, opt := range []string{"where", "chrome"} {
		if got := setOptionFor(t, app, pageURL, "f"+opt, k, opt, map[string]string{"where": "worktree", "chrome": "off"}[opt], own); !strings.HasPrefix(got, "refused ") {
			t.Errorf("%s chosen on the stopped session's own row: %q; want it refused", opt, got)
		}
	}
}

// restartedOn is a slk started on the cache store and options are: it
// reads the thread's kept options, then the records.
func restartedOn(t *testing.T, store *fakeRecordStore, options *fakeOptionsStore) (*App, *followFakes, string) {
	t.Helper()
	app, fakes, _, pageURL, _ := followApp(t, true, true)
	app.SetSessionOptionsStore(options)
	app.SetSessionRecordStore(store)
	runPinned(app, app.readSessionRecords())
	return app, fakes, pageURL
}

// What the new session's panel shows is the same before and after a
// restart of slk, and in a second slk on the same cache: a choice made on
// the stopped session's own row never changes it. On a thread with no
// kept options row a restart reads the record's options as the thread's
// choice, so such a choice, which changes the record, would start the
// next new session with it.
func TestSessionOption_AChoiceOnTheStoppedSessionsRowNeverReachesANewSessionAfterARestart(t *testing.T) {
	_, _, store, k, _ := restoredApp(t, pinned.StateFollowing, ranWith) // sonnet, high, plan; no kept options row
	options := newFakeOptions()
	app, _, pageURL := restartedOn(t, store, options)
	before := app.follows.shownChoice(k)
	own := panelOf(app, k).For
	for i, c := range [][2]string{{"mode", "auto"}, {"model", "opus"}, {"effort", "low"}} {
		if got := setOptionFor(t, app, pageURL, fmt.Sprintf("o%d", i), k, c[0], c[1], own); got != "done " {
			t.Fatalf("%s %s on the stopped session's own row: %q", c[0], c[1], got)
		}
	}
	waitPinnedWrites(app)
	if c, _ := app.follows.continueOptions(k); c.Mode != "auto" || c.Model != "opus" || c.Effort != "low" {
		t.Fatalf("the choices did not reach the session's own continue: %s", c)
	}
	if got := app.follows.shownChoice(k); got != before {
		t.Errorf("in the slk he chose in, the new session's panel shows %s; want it as it was, %s", got, before)
	}
	// slk restarts, and a second slk reads the same cache: each shows the
	// new session as it was, and starts it so.
	for _, who := range []string{"after a restart", "in a second slk"} {
		again, fakes, againURL := restartedOn(t, store, options)
		if got := again.follows.shownChoice(k); got != before {
			t.Errorf("%s the new session's panel shows %s; want it as it was, %s", who, got, before)
		}
		if got := followAct(t, again, againURL, gui.ActionStartSession, "s1", k); got != "done " {
			t.Fatalf("%s: a new session's start: %q", who, got)
		}
		if calls := fakes.calls(); !strings.Contains(calls, " "+before.Model+"/"+before.Effort+"/"+before.Mode) || strings.Contains(calls, "opus") {
			t.Errorf("%s a new session started with\n%s\nwant its options %s", who, calls, before)
		}
	}
}

// A follow's start waits for Slack's link before anything launches, and
// slk draws the thread again at once: the stopped session cannot be
// continued meanwhile, and the new session's panel, where he pressed
// Follow, is still in the part, so the page shows it until the session
// is drawn.
func TestSessionPanel_AStartThatWaitsForSlacksLinkKeepsTheNewSessionsPanel(t *testing.T) {
	app, _, _, k, _ := restoredApp(t, pinned.StateFollowing, ranWith)
	before := panelOf(app, k)
	if before.New == nil || before.Stopped == nil || !before.Stopped.Continue {
		t.Fatalf("the stopped session before the press: its new panel %v, stopped %+v", before.New != nil, before.Stopped)
	}
	app.follows.starting = map[pinned.Key]bool{k: true}
	v := panelOf(app, k)
	if app.follows.canContinue(k) || v.Stopped == nil || v.Stopped.Continue || v.Continues != "" {
		t.Errorf("while the start waits the stopped session can be continued: stopped %+v, continues %q", v.Stopped, v.Continues)
	}
	if v.New == nil || v.Began != before.Began || v.Running {
		t.Errorf("while the start waits: the new session's panel is in the part %v, began %q (was %q), running %v; want the panel kept beside the same stopped session", v.New != nil, v.Began, before.Began, v.Running)
	}
}
