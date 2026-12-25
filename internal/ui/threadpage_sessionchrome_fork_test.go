package ui

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// stoppedApp is an App after a restart, on a Mac that has Claude in
// Chrome and whose host answered, with its thread's session stopped by
// the reader after it ran with the options ran; kept is the thread's kept
// options, nil for none.
func stoppedApp(t *testing.T, ran claudesession.Options, kept *claudesession.Options) (*App, *followFakes, *fakeOptionsStore, *fakeRecordStore, pinned.Key, string) {
	t.Helper()
	options, records := newFakeOptions(), newFakeRecords()
	k := pinKey(pinnedAgo(300)) // followApp's pinned thread
	if kept != nil {
		options.rows[k.Team+"/"+k.Channel+"/"+k.Thread] = *kept
	}
	records.recs[k] = claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: claudesession.NewSessionID(),
		Folder: "/src/kiosk", Options: ran, StartedAt: pinClock.Add(-time.Hour), State: pinned.StateFollowing, StateAt: pinClock.Add(-time.Minute),
		Ended: stoppedByReader, EndedBy: claudesession.EndedByReader}
	app, fakes, _, pageURL := bypassApp(t, options, records)
	fakes.chrome = true
	welcome(app)
	return app, fakes, options, records, k, pageURL
}

// newChoiceOf is the options a new session of k starts with, as its
// panel names them: the part's own row's, or beside a stopped session slk
// can continue, the row's of the new session's panel.
func newChoiceOf(app *App, k pinned.Key) string {
	v := panelOf(app, k)
	if v.New != nil {
		return v.New.Choice
	}
	return v.Choice
}

// chromeRowOf is the Chrome row a new session of k starts with.
func chromeRowOf(app *App, k pinned.Key) gui.SessionOptionRow {
	return rowOf(app, k)["chrome"] // threadpage_sessionoptions_fork_test.go
}

var ranWithoutChrome = claudesession.Options{Model: "sonnet", Effort: "high", Mode: "plan", Where: "folder", Chrome: "off"}

// A new session on a thread whose stopped session ran without Chrome
// starts with Chrome on a Mac that has it, and so with a kept row that
// says off beside that session; Continue resumes the session as it ran,
// which that session's own row says.
func TestSessionChrome_ANewSessionStartsWithChromeWhateverTheStoppedOneRanWith(t *testing.T) {
	for name, kept := range map[string]*claudesession.Options{"no kept options": nil, "kept options that say off": &ranWithoutChrome} {
		t.Run(name, func(t *testing.T) {
			app, fakes, _, _, k, pageURL := stoppedApp(t, ranWithoutChrome, kept)
			p := panelOf(app, k)
			if got := newChoiceOf(app, k); got != "sonnet/high/plan/folder/on" || p.Continues != "sonnet/high/plan/folder/off" {
				t.Fatalf("a new session starts with %q, Continue resumes with %q", got, p.Continues)
			}
			if r := chromeRowOf(app, k); r.Fixed || r.Value != "On" {
				t.Errorf("a new session's Chrome row: %+v", r)
			}
			if r := rowsOf(p)["chrome"]; p.Stopped == nil || !r.Fixed || r.Value != "Off" {
				t.Errorf("the stopped session's row does not say what Continue resumes with: %+v, %+v", p.Stopped, r)
			}
			if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
				t.Fatalf("the new session: %q", got)
			}
			if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasPrefix(calls[0], "start ") || !strings.HasSuffix(calls[0], " chrome") {
				t.Errorf("the new session: %v", calls)
			}
		})
	}
}

// Continue resumes the stopped session with the Chrome setting it ran
// with, on or off, whatever a new session would start with.
func TestSessionChrome_ContinueResumesAsItRan(t *testing.T) {
	for _, ran := range []claudesession.Options{ranWith, ranWithoutChrome} {
		app, fakes, _, _, k, pageURL := stoppedApp(t, ran, nil)
		if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
			t.Fatalf("continue: %q", got)
		}
		if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasPrefix(calls[0], "resume ") || !strings.Contains(calls[0], " sonnet/high/plan/"+ran.Chrome+" ") {
			t.Errorf("a session that ran with Chrome %s: %v", ran.Chrome, calls)
		}
	}
}

// His choice of Off in the row of a thread with a stopped session is for
// the next new session alone: nothing is kept, the stopped session's
// record, its row and Continue stay as they were, and the new session
// after that one starts with Chrome again.
func TestSessionChrome_OffInTheRowIsForThatStartAlone(t *testing.T) {
	app, fakes, options, records, k, pageURL := stoppedApp(t, ranWith, nil)
	if p := panelOf(app, k); newChoiceOf(app, k) != "sonnet/high/plan/folder/on" || len(p.Stopped.Notes) != 0 {
		t.Fatalf("before his choice: %q, notes %v", newChoiceOf(app, k), p.Stopped.Notes)
	}
	if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
		t.Fatalf("choosing Off: %q", got)
	}
	waitPinnedWrites(app)
	if w := options.writes(); len(w) != 0 {
		t.Errorf("the choice was kept: %v", w)
	}
	if w := records.writes("option"); len(w) != 0 {
		t.Errorf("the stopped session's record changed: %v", w)
	}
	p := panelOf(app, k)
	if got := newChoiceOf(app, k); got != "sonnet/high/plan/folder/off" || p.Continues != "sonnet/high/plan/folder/on" {
		t.Fatalf("after his choice a new session starts with %q, Continue resumes with %q", got, p.Continues)
	}
	if r := rowsOf(p)["chrome"]; !r.Fixed || r.Value != "On" {
		t.Errorf("the stopped session's row does not say what Continue resumes with: %+v", r)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("the new session: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasPrefix(calls[0], "start ") || strings.Contains(calls[0], " chrome") {
		t.Fatalf("the new session: %v", calls)
	}
	// It runs, he ends it: the next new session starts with Chrome.
	key := sessionKey(k)
	play(t, app, []claudesession.Event{
		{Key: key, N: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Run: "r1", Options: map[string]string{"model": "sonnet", "effort": "high", "mode": "plan", "where": "folder", "chrome": "off"}}},
		{Key: key, N: 2, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}},
	})
	if got := newChoiceOf(app, k); !strings.HasSuffix(got, "/on") {
		t.Errorf("the session after that one would start with %q", got)
	}
}

// [claude_code] chrome = false wins for a new session beside a stopped
// one that ran with Chrome.
func TestSessionChrome_ConfigOffWinsForANewSession(t *testing.T) {
	app, fakes, _, _, k, pageURL := stoppedApp(t, ranWith, nil)
	c := testSessionConfig
	c.Defaults.Chrome = "off"
	app.SetSessionHost(fakeSessionHost{fakes}, c)
	app.followChanged()
	if got := newChoiceOf(app, k); got != "sonnet/high/plan/folder/off" {
		t.Fatalf("with chrome = false a new session starts with %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("the new session: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || strings.Contains(calls[0], " chrome") {
		t.Errorf("the new session: %v", calls)
	}
}

// Until the host has answered whether this Mac has Claude in Chrome, the
// row says it is checking, not that the Mac has none, and a start is
// refused and asks again: no session starts without Chrome because the
// answer had not come, or had failed.
func TestSessionChrome_NothingStartsBeforeTheHostAnswered(t *testing.T) {
	app, fakes, k, pageURL := unansweredApp(t)

	const asking = "refused slk is still asking the claude host whether this Mac has Claude in Chrome, so nothing was started. Start again in a moment."
	if r := chromeRowOf(app, k); !r.Fixed || r.Value != "Checking…" || len(r.Choices) != 0 {
		t.Errorf("the Chrome row before the host answered: %+v", r)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != asking {
		t.Errorf("a start before the host answered: %q", got)
	}
	// That start asked again, and the host answers now.
	delete(fakes.fail, "about")
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != asking {
		t.Errorf("a start as slk asks again: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 0 {
		t.Fatalf("something started before the host answered: %v", calls)
	}
	if r := chromeRowOf(app, k); r.Fixed || r.Value != "On" {
		t.Errorf("the Chrome row once the host answered: %+v", r)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f3", k); got != "done " {
		t.Fatalf("the start once the host answered: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " chrome") {
		t.Errorf("the new session: %v", calls)
	}
}

// A start or a Continue the host refuses spends nothing: his Off for the
// next new session still stands in the row, and the start after it runs
// without Chrome.
func TestSessionChrome_ARefusedStartOrContinueKeepsHisChoice(t *testing.T) {
	refused := errors.New("the claude host refused: 8 sessions run already; stop one first.")
	t.Run("start", func(t *testing.T) {
		app, fakes, _, _, k, pageURL := stoppedApp(t, ranWith, nil)
		if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
			t.Fatalf("choosing Off: %q", got)
		}
		fakes.fail["start"] = refused
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); !strings.Contains(got, "8 sessions run already") {
			t.Fatalf("the refused start: %q", got)
		}
		delete(fakes.fail, "start")
		if r := chromeRowOf(app, k); r.Fixed || r.Value != "Off" {
			t.Errorf("the Chrome row after the refused start: %+v", r)
		}
		if got := newChoiceOf(app, k); got != "sonnet/high/plan/folder/off" {
			t.Errorf("after the refused start a new session starts with %q", got)
		}
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != "done " {
			t.Fatalf("the start after it: %q", got)
		}
		if calls := hostCalls(fakes); len(calls) != 2 || strings.Contains(calls[1], " chrome") {
			t.Errorf("the start after the refused one: %v", calls)
		}
	})
	// A start with his own first message is the same start
	// (startSession): refused, it spends nothing either.
	t.Run("start with his first message", func(t *testing.T) {
		app, fakes, _, _, k, pageURL := stoppedApp(t, ranWith, nil)
		if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
			t.Fatalf("choosing Off: %q", got)
		}
		fakes.fail["start"] = refused
		if got := startWith(t, app, pageURL, "m1", k, "Print the return label"); !strings.Contains(got, "8 sessions run already") {
			t.Fatalf("the refused start: %q", got)
		}
		delete(fakes.fail, "start")
		if r := chromeRowOf(app, k); r.Fixed || r.Value != "Off" {
			t.Errorf("the Chrome row after the refused start: %+v", r)
		}
		if got := startWith(t, app, pageURL, "m2", k, "Print the return label"); got != "done " {
			t.Fatalf("the start after it: %q", got)
		}
		if calls := hostCalls(fakes); len(calls) != 2 || strings.Contains(calls[1], " chrome") {
			t.Errorf("the start after the refused one: %v", calls)
		}
		if _, held := app.follows.chromeNext[k]; held {
			t.Errorf("the start the host took did not spend his choice: %v", app.follows.chromeNext)
		}
	})
	t.Run("continue", func(t *testing.T) {
		app, fakes, _, _, k, pageURL := stoppedApp(t, ranWith, nil)
		if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
			t.Fatalf("choosing Off: %q", got)
		}
		fakes.fail["resume"] = refused
		if got := followAct(t, app, pageURL, gui.ActionContinueSession, "k1", k); !strings.Contains(got, "8 sessions run already") {
			t.Fatalf("the refused continue: %q", got)
		}
		if p := panelOf(app, k); newChoiceOf(app, k) != "sonnet/high/plan/folder/off" || p.Continues != "sonnet/high/plan/folder/on" {
			t.Errorf("after the refused continue a new session starts with %q, Continue resumes with %q", newChoiceOf(app, k), p.Continues)
		}
	})
}

// A Continue the host took spends his choice for the next new session:
// it was made beside the session that now runs again.
func TestSessionChrome_AContinueSpendsHisChoice(t *testing.T) {
	app, _, _, _, k, pageURL := stoppedApp(t, ranWith, nil)
	if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
		t.Fatalf("choosing Off: %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "k1", k); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	if _, held := app.follows.chromeNext[k]; held {
		t.Errorf("his choice is still held after the continue: %v", app.follows.chromeNext)
	}
}

// His Off for one start is written nowhere but in the record of the
// session that ran with it: the thread's choice keeps its own Chrome, and
// the kept row, which the next choice of another option writes whole,
// gets no Chrome setting; so after a restart of slk too, where the
// thread's choice is read from that record.
func TestSessionChrome_HisChoiceForOneStartIsNotKeptWithAnotherOption(t *testing.T) {
	for _, when := range []string{"while it runs", "after it stopped", "after slk restarted"} {
		t.Run(when, func(t *testing.T) {
			app, _, options, records, k, pageURL := stoppedApp(t, ranWith, nil)
			if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
				t.Fatalf("choosing Off: %q", got)
			}
			if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
				t.Fatalf("the new session: %q", got)
			}
			if got := app.follows.choice[k].Chrome; got != "on" {
				t.Errorf("the thread's choice took the start's Chrome: %q", got)
			}
			key := sessionKey(k)
			evs := []claudesession.Event{{Key: key, N: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Run: "r1", Options: map[string]string{"model": "sonnet", "effort": "high", "mode": "plan", "where": "folder", "chrome": "off"}}}}
			if when != "while it runs" {
				evs = append(evs, claudesession.Event{Key: key, N: 2, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}})
			}
			play(t, app, evs)
			if when == "after slk restarted" {
				waitPinnedWrites(app)
				if got := records.recs[k].Options.Chrome; got != "off" {
					t.Fatalf("the record of the session that ran without Chrome says %q", got)
				}
				var fakes *followFakes
				app, fakes, _, pageURL = bypassApp(t, options, records)
				fakes.chrome = true
				welcome(app)
			}
			if got := setOptionNext(t, app, pageURL, "c2", k, "effort", "low"); got != "done " {
				t.Fatalf("choosing an effort: %q", got)
			}
			waitPinnedWrites(app)
			row, ok := options.rows[k.Team+"/"+k.Channel+"/"+k.Thread]
			if !ok || row.Effort != "low" || row.Chrome != "" {
				t.Errorf("the kept row (kept %t): %+v", ok, row)
			}
		})
	}
}

// A session another slk starts on the thread withdraws his choice for the
// next new session, which was not made beside it.
func TestSessionChrome_ASessionStartedElsewhereWithdrawsHisChoice(t *testing.T) {
	app, _, _, _, k, pageURL := stoppedApp(t, ranWith, nil)
	if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
		t.Fatalf("choosing Off: %q", got)
	}
	key := sessionKey(k)
	play(t, app, []claudesession.Event{
		{Key: key, N: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Run: "r9", SessionID: claudesession.NewSessionID(), Options: map[string]string{"model": "sonnet", "effort": "high", "mode": "plan", "where": "folder", "chrome": "on"}}},
		{Key: key, N: 2, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}},
	})
	if got := newChoiceOf(app, k); !strings.HasSuffix(got, "/on") {
		t.Errorf("after the session started elsewhere a new session starts with %q (held %v)", got, app.follows.chromeNext)
	}
}

// unansweredApp is an App after a restart, its thread's session stopped
// by the reader, whose host has Claude in Chrome and failed the about
// slk asked as it connected.
func unansweredApp(t *testing.T) (*App, *followFakes, pinned.Key, string) {
	t.Helper()
	records := newFakeRecords()
	app, fakes, k, pageURL, _ := followApp(t, false, true) // no host yet
	records.recs[k] = claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: claudesession.NewSessionID(),
		Folder: "/src/kiosk", Options: ranWith, StartedAt: pinClock.Add(-time.Hour), State: pinned.StateFollowing, StateAt: pinClock.Add(-time.Minute),
		Ended: stoppedByReader, EndedBy: claudesession.EndedByReader}
	fakes.chrome = true
	fakes.fail["about"] = errors.New("the claude host did not answer")
	app.SetSessionHost(fakeSessionHost{fakes}, testSessionConfig)
	app.SetSessionRecordStore(records)
	runPinned(app, app.readSessionRecords())
	welcome(app) // its about fails
	return app, fakes, k, pageURL
}

// A choice of Chrome before the host answered is refused, holds nothing,
// and asks the host again.
func TestSessionChrome_AChoiceBeforeTheHostAnsweredIsRefusedAndAsksAgain(t *testing.T) {
	app, fakes, k, pageURL := unansweredApp(t)
	delete(fakes.fail, "about")
	if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "refused slk is still asking the claude host whether this Mac has Claude in Chrome, so nothing changed." {
		t.Errorf("a choice before the host answered: %q", got)
	}
	if len(app.follows.chromeNext) != 0 {
		t.Errorf("the refused choice is held: %v", app.follows.chromeNext)
	}
	if r := chromeRowOf(app, k); r.Fixed || r.Value != "On" {
		t.Errorf("the Chrome row once that choice asked again: %+v", r)
	}
}

// An about that failed is asked again when a panel reads its thread's
// options, of a thread whose options slk holds already too.
func TestSessionChrome_AReadOfAThreadsOptionsAsksAgain(t *testing.T) {
	app, fakes, k, pageURL := unansweredApp(t)
	delete(fakes.fail, "about")
	readOptions(t, app, pageURL, k)
	if r := chromeRowOf(app, k); r.Fixed || r.Value != "On" {
		t.Errorf("the Chrome row after a read of the thread's options: %+v", r)
	}
}

// The row of a session that comes back is that session's own: his choice
// of Chrome there is kept in its record, as before, and is what his
// message to it resumes with; nothing is held for a new session.
func TestSessionChrome_TheRowOfASessionThatComesBackIsItsOwn(t *testing.T) {
	app, fakes, store, k, pageURL := lostApp(t, pinned.StateFollowing, ranWith, false)
	fakes.chrome = true
	welcome(app)
	if !app.follows.comesBack(k) {
		t.Fatalf("the session does not come back: %+v", app.followTranscript(k))
	}
	if got := setOptionNext(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
		t.Fatalf("choosing Off: %q", got)
	}
	waitPinnedWrites(app)
	if w := store.writes("option"); !slices.Contains(w, "option chrome off") {
		t.Errorf("the record's writes: %v", w)
	}
	if len(app.follows.chromeNext) != 0 {
		t.Errorf("a choice is held for a new session: %v", app.follows.chromeNext)
	}
	if p := panelOf(app, k); p.Continues != "sonnet/high/plan/folder/off" {
		t.Errorf("his message resumes it with %q", p.Continues)
	}
	if r := chromeRowOf(app, k); r.Fixed || r.Value != "Off" {
		t.Errorf("its Chrome row after his choice: %+v", r)
	}
}
