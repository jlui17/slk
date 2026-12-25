package ui

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// lostRecord is the record of a session nobody ended, last seen in state.
func lostRecord(k pinned.Key, state pinned.SessionState, opts claudesession.Options) claudesession.Record {
	r := claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: claudesession.NewSessionID(),
		Folder: "/src/kiosk", Options: opts, StartedAt: pinClock.Add(-time.Hour), State: state, StateAt: pinClock.Add(-time.Minute)}
	if state == pinned.StateAsks {
		r.Question = "May it run Bash: ls?"
	}
	return r
}

// lostApp is an App after a restart whose thread's session nobody ended:
// slk last saw it in state, with opts, and has read its record and dialed
// the host, whose welcome has not come. auto is [claude_code]
// continue_after_restart.
func lostApp(t *testing.T, state pinned.SessionState, opts claudesession.Options, auto bool) (*App, *followFakes, *fakeRecordStore, pinned.Key, string) {
	t.Helper()
	store := newFakeRecords()
	k := pinKey(pinnedAgo(300)) // followApp's pinned thread
	store.recs[k] = lostRecord(k, state, opts)
	app, fakes, pageURL := restartOn(t, store, auto)
	return app, fakes, store, k, pageURL
}

// restartOn is a slk that starts on store: it has read its records and
// dialed the host.
func restartOn(t *testing.T, store *fakeRecordStore, auto bool) (*App, *followFakes, string) {
	t.Helper()
	app, fakes, _, pageURL, _ := recordApp(t, store)
	app.follows.cfg.ContinueAfterRestart = auto
	return app, fakes, pageURL
}

// noHostCalls says the host was asked nothing but to connect.
const noHostCalls = "permalink [] host []"

// sendTo is the reader's message to k's session, as the page sends it to
// one that comes back: with what the row shows.
func sendTo(t *testing.T, app *App, pageURL, id string, k pinned.Key, text string) string {
	t.Helper()
	return followAct(t, app, pageURL, gui.ActionSendToSession, id, k, fmt.Sprintf(`"text":%q,"shown":%q`, text, panelOf(app, k).Continues))
}

func itemTexts(tr *claudesession.Transcript) string {
	var out []string
	for _, it := range tr.Items {
		text := it.Text
		if it.BySlk {
			text = "[slk] " + text
		}
		out = append(out, text)
	}
	return strings.Join(out, " | ")
}

// Until the host says whether a restored session still runs, slk draws
// nothing it does not know: the session's word is "Connecting", grey with
// a dotted ring, on the panel, the thread's chip and the sessions line,
// whatever its record says it was doing; the panel has what slk kept of
// the transcript, with no line that says slk lost it, no card and nothing
// to press, and its box alone says slk is connecting. The thread's row
// still goes by the record's state, so it does not jump. slk asks the
// host for nothing; when the dial finds no host the session shows lost.
func TestLost_UntilTheHostSaysItShowsAsItWas(t *testing.T) {
	for state, lost := range map[pinned.SessionState]string{pinned.StateFollowing: "Following", pinned.StateWorking: "Halted", pinned.StateAsks: "Halted"} {
		app, fakes, _, k, pageURL := lostApp(t, state, ranWith, true)
		v := panelOf(app, k)
		connecting := pinned.Word{Kind: pinned.KindConnecting, Text: "Connecting", Shape: pinned.ShapeDottedRing, Tone: pinned.ToneGrey, Weight: 500}
		if v.Word != connecting || !v.Connecting || v.Running || v.ComesBack || v.Stopped != nil || v.Halted != nil || v.Ask != nil ||
			v.Placeholder != "Connecting to the claude host…" || v.HostNote != "" || v.OptionsNext {
			t.Errorf("%s: word %+v connecting %t running %t comes back %t stopped %v halted %v placeholder %q note %q next %t",
				state, v.Word, v.Connecting, v.Running, v.ComesBack, v.Stopped, v.Halted, v.Placeholder, v.HostNote, v.OptionsNext)
		}
		for _, it := range v.Items {
			if it.Kind == gui.SessionItemLost {
				t.Errorf("%s: the panel says slk lost it before the host said so: %q", state, it.Text)
			}
		}
		if s := app.followSession(k); s.State != state || !s.Connecting {
			t.Errorf("%s: the thread's session %+v", state, s)
		}
		if _, w := app.followControl(app.followSession(k), pinClock); w != connecting {
			t.Errorf("%s: the thread's chip reads %+v", state, w)
		}
		if _, w := pinned.SessionsLine([]pinned.Session{app.followSession(k)}, pinClock); w != connecting {
			t.Errorf("%s: the sessions line reads %+v", state, w)
		}
		if got := sendTo(t, app, pageURL, "s1", k, "go on"); !strings.HasPrefix(got, "refused slk is still connecting to the claude host") {
			t.Errorf("%s: a message before the host said: %q", state, got)
		}
		if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); !strings.HasPrefix(got, "refused slk is still connecting to the claude host") {
			t.Errorf("%s: a continue before the host said: %q", state, got)
		}
		if got := fakes.calls(); got != noHostCalls {
			t.Errorf("%s: the host was asked %s", state, got)
		}
		// The dial failed: nothing will say, so it shows lost.
		runPinned(app, reducePinnedOnly(app, claudeDialedMsg{err: errors.New("no host")}))
		if v := panelOf(app, k); !v.ComesBack || v.Connecting || v.HostNote != "" || !strings.HasPrefix(v.Word.Text, lost) || app.followSession(k).Connecting {
			t.Errorf("%s: after a failed dial: comes back %t connecting %t word %q note %q", state, v.ComesBack, v.Connecting, v.Word.Text, v.HostNote)
		} else if n := len(v.Items); (lost == "Halted") != (n > 0 && v.Items[n-1].Kind == gui.SessionItemLost) {
			t.Errorf("%s: after a failed dial the transcript ends %+v", state, v.Items[n-1])
		}
	}
}

// A session that was between turns when its process went comes back
// ready: it reads Following, its box takes his message, no Stopped card
// is in the way, and nothing starts until he sends one. His message
// resumes the session the record names, in its folder, with its options,
// as its prompt.
func TestLost_AnIdleSessionComesBackAtHisMessage(t *testing.T) {
	app, fakes, store, k, pageURL := lostApp(t, pinned.StateFollowing, ranWith, true)
	id := store.recs[k].SessionID
	welcome(app)
	v := panelOf(app, k)
	if v.Word.Text != "Following" || v.Running || !v.ComesBack || v.Stopped != nil || v.Halted != nil || v.Placeholder != "Tell it what to do on this computer" || v.OptionsNext {
		t.Fatalf("word %q running %t comes back %t stopped %v halted %v placeholder %q next %t", v.Word.Text, v.Running, v.ComesBack, v.Stopped, v.Halted, v.Placeholder, v.OptionsNext)
	}
	if s := app.followSession(k); s.State != pinned.StateFollowing {
		t.Errorf("the thread's row reads %s", s.State)
	}
	// Opening the thread, and every redraw of its panel, starts nothing.
	for range 3 {
		panelOf(app, k)
	}
	if got := fakes.calls(); got != noHostCalls {
		t.Fatalf("before his message the host was asked %s", got)
	}
	if got := sendTo(t, app, pageURL, "s1", k, "what changed since?"); got != "done " {
		t.Fatalf("send: %q", got)
	}
	want := fmt.Sprintf(`permalink [] host [resume %s %s ["claude" "--name" "kiosk"] /src/kiosk "what changed since?" sonnet/high/plan/off ""]`, sessionKey(k), id)
	if got := fakes.calls(); got != want {
		t.Errorf("calls\n got %s\nwant %s", got, want)
	}
	tr := app.followTranscript(k)
	if tr.State != pinned.StateWorking || itemTexts(tr) != "what changed since?" {
		t.Errorf("state %s items %s", tr.State, itemTexts(tr))
	}
	// The host says it started: the record runs again, same session.
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: id, Folder: "/src/kiosk"}}})
	if r := store.recs[k]; r.SessionID != id || r.State != pinned.StateWorking || r.Ended != "" || r.EndedBy != "" {
		t.Errorf("record %+v", r)
	}
	if v := panelOf(app, k); !v.Running || v.ComesBack {
		t.Errorf("after the start: running %t comes back %t", v.Running, v.ComesBack)
	}
}

// His message starts a session that comes back only with the options he
// saw: one that names other options than the row shows, or none, sends
// nothing.
func TestLost_HisMessageNamesWhatTheRowShowed(t *testing.T) {
	app, fakes, _, k, pageURL := lostApp(t, pinned.StateFollowing, ranWith, true)
	welcome(app)
	for name, extra := range map[string]string{"no options": `"text":"go"`, "other options": `"text":"go","shown":"opus/high/auto/folder"`} {
		if got := followAct(t, app, pageURL, gui.ActionSendToSession, "s-"+name, k, extra); !strings.HasPrefix(got, "refused The session's options changed as you sent that") {
			t.Errorf("%s: %q", name, got)
		}
	}
	if got := followAct(t, app, pageURL, gui.ActionSendToSession, "s-empty", k, fmt.Sprintf(`"text":"  ","shown":%q`, app.follows.shownChoice(k).String())); got != "refused There is nothing to send." {
		t.Errorf("empty: %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionSendToSession, "s-stripped", k, fmt.Sprintf(`"text":"\u001d","shown":%q`, app.follows.shownChoice(k).String())); got != "refused There is nothing to send." {
		t.Errorf("only a separator the host strips: %q", got)
	}
	if got := fakes.calls(); got != noHostCalls {
		t.Errorf("the host was asked %s", got)
	}
	if !app.followTranscript(k).Asleep() {
		t.Error("a refused message changed the session")
	}
}

// Every resume runs where the record says the session ran, its folder
// and its worktree, not in [claude_code]'s folder as it is set now:
// slk's own continue, his Continue and his message.
func TestLost_AResumeRunsInTheRecordsFolder(t *testing.T) {
	const folder, worktree = "/src/elsewhere", "/src/elsewhere-wt"
	app := func(state pinned.SessionState, auto bool) (*App, *followFakes, pinned.Key, string) {
		store := newFakeRecords()
		k := pinKey(pinnedAgo(300))
		r := lostRecord(k, state, ranWith)
		r.Folder, r.Worktree = folder, worktree
		store.recs[k] = r
		a, fakes, pageURL := restartOn(t, store, auto)
		if a.follows.cfg.Folder == folder {
			t.Fatalf("[claude_code]'s folder is the record's: %q", folder)
		}
		welcome(a)
		return a, fakes, k, pageURL
	}
	resumed := func(how string, fakes *followFakes, k pinned.Key) {
		t.Helper()
		got := fakes.host
		if len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" ") || !strings.Contains(got[0], "] "+folder+" ") || !strings.HasSuffix(got[0], fmt.Sprintf(" %q", worktree)) {
			t.Errorf("%s: the host was asked %q, want one resume in %s with worktree %s", how, got, folder, worktree)
		}
	}
	_, fakes, k, _ := app(pinned.StateWorking, true)
	resumed("slk's own continue", fakes, k)

	a, fakes, k, pageURL := app(pinned.StateWorking, false)
	if got := followAct(t, a, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Errorf("Continue: %q", got)
	}
	resumed("his Continue", fakes, k)

	a, fakes, k, pageURL = app(pinned.StateFollowing, true)
	if got := sendTo(t, a, pageURL, "s1", k, "go on"); got != "done " {
		t.Errorf("his message: %q", got)
	}
	resumed("his message", fakes, k)
}

// A session lost in a turn is continued by slk itself, once, when the
// host's welcome says it is gone: the lost line, then the continue
// message marked as slk's, to the session the record names with its
// options. slk keeps that it did before it asks the host.
func TestLost_ATurnIsContinuedBySlkItself(t *testing.T) {
	app, fakes, store, k, _ := lostApp(t, pinned.StateWorking, ranWith, true)
	id := store.recs[k].SessionID
	if got := fakes.calls(); got != noHostCalls {
		t.Fatalf("before the welcome the host was asked %s", got)
	}
	welcome(app)
	want := fmt.Sprintf(`permalink [] host [resume %s %s ["claude" "--name" "kiosk"] /src/kiosk "Continue." sonnet/high/plan/off ""]`, sessionKey(k), id)
	if got := fakes.calls(); got != want {
		t.Fatalf("calls\n got %s\nwant %s", got, want)
	}
	tr := app.followTranscript(k)
	if got := itemTexts(tr); got != "slk lost the session here. What it did after this is not shown. | [slk] Continue." {
		t.Errorf("items %s", got)
	}
	if tr.State != pinned.StateWorking {
		t.Errorf("state %s", tr.State)
	}
	if r := store.recs[k]; !r.AutoContinueOpen || r.AutoContinued[claudesession.AutoContinueCap-1] != pinClock.Unix() {
		t.Errorf("record %+v: the continue is not kept", r)
	}
	if got := store.writes("continued"); len(got) != 1 || got[0] != "continued open=true" {
		t.Errorf("continue writes %q", got)
	}
	// A second welcome sends nothing more: the session launches.
	welcome(app)
	if got := fakes.calls(); got != want {
		t.Errorf("after a second welcome: %s", got)
	}
	// It started: the continue is no longer open.
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: id, Folder: "/src/kiosk"}}})
	if r := store.recs[k]; r.AutoContinueOpen || r.State != pinned.StateWorking {
		t.Errorf("after the start: record %+v", r)
	}
}

// The host is asked only once the record says slk continues it: a write
// that fails sends nothing, and the session waits Halted with why.
func TestLost_NoContinueGoesOutBeforeItIsKept(t *testing.T) {
	app, fakes, store, k, _ := lostApp(t, pinned.StateWorking, ranWith, true)
	store.failContinued = errors.New("disk full")
	welcome(app)
	if got := fakes.calls(); got != noHostCalls {
		t.Fatalf("the host was asked %s", got)
	}
	v := panelOf(app, k)
	if v.Halted == nil || !strings.Contains(v.Halted.Why, "could not keep") || v.Word.Text[:6] != "Halted" {
		t.Errorf("halted %+v word %q", v.Halted, v.Word.Text)
	}
}

// A slk that restarts before the continued turn started sends no second
// message: the session waits Halted and says so. Once the continue
// started and that turn is lost too, it is a new lost turn and is
// continued again; after three in five minutes slk stops trying.
func TestLost_NeverTwiceForTheSameLostTurnAndNotForEver(t *testing.T) {
	app, fakes, store, k, _ := lostApp(t, pinned.StateWorking, ranWith, true)
	id := store.recs[k].SessionID
	welcome(app)
	if got := len(fakes.host); got != 1 {
		t.Fatalf("%d host calls, want the one resume", got)
	}

	// slk restarts right after, the host gone again: no second message.
	again, fakes2, _ := restartOn(t, store, true)
	welcome(again)
	if got := fakes2.calls(); got != noHostCalls {
		t.Fatalf("the restarted slk asked %s", got)
	}
	if v := panelOf(again, k); v.Halted == nil || !strings.Contains(v.Halted.Why, "did not see the session start") {
		t.Errorf("halted %+v", v.Halted)
	}

	// The continue started, and the host went again: a new lost turn.
	started := []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: id, Folder: "/src/kiosk"}}}
	play(t, app, started)
	sent := 1
	for n := 2; n <= claudesession.AutoContinueCap; n++ {
		next, f, _ := restartOn(t, store, true)
		welcome(next)
		if got := len(f.host); got != 1 {
			t.Fatalf("lost turn %d: %d host calls, want one resume", n, got)
		}
		play(t, next, started)
		sent++
	}
	last, f, _ := restartOn(t, store, true)
	welcome(last)
	if got := f.calls(); got != noHostCalls {
		t.Fatalf("after %d continues in five minutes slk asked %s", sent, got)
	}
	if v := panelOf(last, k); v.Halted == nil || !strings.Contains(v.Halted.Why, "3 times in 5 minutes") {
		t.Errorf("halted %+v", v.Halted)
	}
}

// slk never continues by itself a session the reader ended, one Claude
// Code ended, one that was between turns, one that waited for an answer,
// one whose thread is snoozed, nor any with the setting off: after the
// welcome the host was asked nothing.
func TestLost_WhatSlkNeverContinuesByItself(t *testing.T) {
	type shows struct {
		stopped, halted, comesBack bool
	}
	for _, c := range []struct {
		name  string
		rec   func(r *claudesession.Record)
		auto  bool
		setup func(app *App, k pinned.Key)
		want  shows
	}{
		{"the reader ended it", func(r *claudesession.Record) { r.Ended, r.EndedBy = stoppedByReader, claudesession.EndedByReader }, true, nil, shows{stopped: true}},
		{"an older slk wrote that he ended it", func(r *claudesession.Record) { r.Ended = stoppedByReader }, true, nil, shows{stopped: true}},
		{"Claude Code ended it", func(r *claudesession.Record) {
			r.Ended, r.EndedBy = "Claude Code exited with code 1.", claudesession.EndedByClaude
		}, true, nil, shows{stopped: true}},
		{"it was between turns", func(r *claudesession.Record) { r.State = pinned.StateFollowing }, true, nil, shows{comesBack: true}},
		{"it waited for an answer", func(r *claudesession.Record) { r.State, r.Question = pinned.StateAsks, "May it run Bash: ls?" }, true, nil, shows{halted: true, comesBack: true}},
		{"the setting is off", nil, false, nil, shows{halted: true, comesBack: true}},
		{"its thread is snoozed", nil, true, func(app *App, k pinned.Key) {
			e := app.pinnedThreads.entries[k]
			e.pin.UntilWoken = true
			app.pinnedThreads.entries[k] = e
		}, shows{halted: true, comesBack: true}},
	} {
		store := newFakeRecords()
		k := pinKey(pinnedAgo(300))
		r := lostRecord(k, pinned.StateWorking, ranWith)
		if c.rec != nil {
			c.rec(&r)
		}
		store.recs[k] = r
		app, fakes, _ := restartOn(t, store, c.auto)
		if c.setup != nil {
			c.setup(app, k)
		}
		welcome(app)
		if got := fakes.calls(); got != noHostCalls {
			t.Errorf("%s: the host was asked %s", c.name, got)
		}
		v := panelOf(app, k)
		if got := (shows{v.Stopped != nil, v.Halted != nil, v.ComesBack}); got != c.want {
			t.Errorf("%s: shows %+v, want %+v", c.name, got, c.want)
		}
		if v.Stopped != nil && !v.Stopped.Continue {
			t.Errorf("%s: no Continue on its card", c.name)
		}
	}
}

// A lost turn is decided once. When slk decides not to continue it, the
// record keeps why, and a slk that starts later on the same cache finds
// it decided: it asks the host nothing and shows the same words, though
// what made the first slk wait no longer holds for it (the five minutes
// passed, it found the loss as it started, the snooze ended). Continue
// carries the session on, and its start clears the decision.
func TestLost_ADecisionToWaitStandsForASlkThatStartsLater(t *testing.T) {
	recent := [claudesession.AutoContinueCap]int64{pinClock.Add(-3 * time.Minute).Unix(), pinClock.Add(-2 * time.Minute).Unix(), pinClock.Add(-time.Minute).Unix()}
	snooze := func(app *App, k pinned.Key, on bool) {
		e := app.pinnedThreads.entries[k]
		e.pin.UntilWoken = on
		app.pinnedThreads.entries[k] = e
	}
	for _, c := range []struct {
		name  string
		first func(t *testing.T, store *fakeRecordStore, k pinned.Key) // the slk that decides to wait
		why   string
	}{
		{"3 continues in 5 minutes", func(t *testing.T, store *fakeRecordStore, k pinned.Key) {
			r := store.recs[k]
			r.AutoContinued = recent
			store.recs[k] = r
			app, _, _ := restartOn(t, store, true)
			welcome(app)
		}, "3 times in 5 minutes"},
		{"found long after the host answered", func(t *testing.T, store *fakeRecordStore, k pinned.Key) {
			r := store.recs[k]
			delete(store.recs, k)
			app, _, _, _, now := recordApp(t, store)
			app.follows.cfg.ContinueAfterRestart = true
			welcome(app)
			*now = now.Add(claudesession.ContinueWithin + time.Second)
			store.recs[k] = r
			runPinned(app, app.readSessionRecords())
			waitPinnedWrites(app)
			welcome(app)
		}, "only when it read this workspace"},
		{"its thread was snoozed", func(t *testing.T, store *fakeRecordStore, k pinned.Key) {
			app, _, _ := restartOn(t, store, true)
			snooze(app, k, true)
			welcome(app)
		}, "snoozed or settled"},
	} {
		store := newFakeRecords()
		k := pinKey(pinnedAgo(300))
		store.recs[k] = lostRecord(k, pinned.StateWorking, ranWith)
		id := store.recs[k].SessionID
		c.first(t, store, k)
		kept := store.recs[k].HaltWhy
		if !strings.Contains(kept, c.why) {
			t.Errorf("%s: the record keeps %q, want words with %q", c.name, kept, c.why)
			continue
		}
		// A slk that starts two days later: the setting on, the thread
		// not snoozed, the loss found as it starts.
		later, fakes, _, pageURL, now := recordApp(t, store)
		later.follows.cfg.ContinueAfterRestart = true
		*now = pinClock.Add(48 * time.Hour)
		welcome(later)
		if got := fakes.calls(); got != noHostCalls {
			t.Errorf("%s: the slk that started later asked %s", c.name, got)
		}
		if v := panelOf(later, k); v.Halted == nil || v.Halted.Why != kept {
			t.Errorf("%s: the slk that started later shows %+v, want halted with %q", c.name, v.Halted, kept)
		}
		// His Continue carries it on, and the start clears the decision.
		if got := followAct(t, later, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
			t.Errorf("%s: continue: %q", c.name, got)
		}
		play(t, later, []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: id, Folder: "/src/kiosk"}}})
		if r := store.recs[k]; r.HaltWhy != "" || len(fakes.host) != 1 {
			t.Errorf("%s: after his continue started: the record keeps %q, host calls %q", c.name, r.HaltWhy, fakes.host)
		}
	}
}

// The setting is not a decision slk keeps. While continue_after_restart
// is off, each slk says so of a lost turn from its own setting and writes
// nothing; once he turns it on, the slk that starts next decides the loss
// anew, so the card never says the setting is off when it is on.
func TestLost_ATurnThatWaitedForTheSettingIsDecidedAgainOnceItIsOn(t *testing.T) {
	app, fakes, store, k, _ := lostApp(t, pinned.StateWorking, ranWith, false)
	welcome(app)
	if v := panelOf(app, k); v.Halted == nil || v.Halted.Why != claudesession.SettingOff || store.recs[k].HaltWhy != "" || len(fakes.host) != 0 {
		t.Fatalf("the setting off: halted %+v, the record keeps %q, host calls %q", v.Halted, store.recs[k].HaltWhy, fakes.host)
	}
	still, fakes, _ := restartOn(t, store, false)
	welcome(still)
	if v := panelOf(still, k); v.Halted == nil || v.Halted.Why != claudesession.SettingOff || len(fakes.host) != 0 {
		t.Errorf("a slk that starts with it still off: halted %+v, host calls %q", v.Halted, fakes.host)
	}
	on, fakes, _ := restartOn(t, store, true)
	welcome(on)
	if got := resumeCalls(fakes.host); len(got) != 1 || !strings.Contains(got[0], `"Continue."`) {
		t.Errorf("a slk that starts with it on asked the host %q, want its continue", fakes.host)
	}
	if v := panelOf(on, k); v.Halted != nil {
		t.Errorf("a slk that starts with it on still shows %+v", v.Halted)
	}
}

// A session lost at a question reads Halted with the question's words;
// Continue sends the continue message as the reader's press, and his own
// message goes in its place when he writes one.
func TestLost_AHaltedSessionWaitsForContinueOrHisMessage(t *testing.T) {
	app, fakes, store, k, pageURL := lostApp(t, pinned.StateAsks, ranWith, true)
	id := store.recs[k].SessionID
	welcome(app)
	v := panelOf(app, k)
	if v.Halted == nil || v.Halted.Asked != "May it run Bash: ls?" || v.Halted.Why != "" || !strings.HasPrefix(v.Word.Text, "Halted") || v.Placeholder != "Write what it should do, or press Continue" {
		t.Fatalf("halted %+v word %q placeholder %q", v.Halted, v.Word.Text, v.Placeholder)
	}
	if s := app.followSession(k); s.State != pinned.StateHalted || s.HaltSentence != "slk lost its session while it waited for your answer." {
		t.Errorf("the thread's session %+v", s)
	}
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	want := fmt.Sprintf(`permalink [] host [resume %s %s ["claude" "--name" "kiosk"] /src/kiosk "Continue." sonnet/high/plan/off ""]`, sessionKey(k), id)
	if got := fakes.calls(); got != want {
		t.Errorf("calls\n got %s\nwant %s", got, want)
	}
	if got := itemTexts(app.followTranscript(k)); got != "slk lost the session here. | Continue." {
		t.Errorf("items %s", got)
	}
	if r := store.recs[k]; r.AutoContinueOpen || r.AutoContinued != [claudesession.AutoContinueCap]int64{} {
		t.Errorf("his own Continue counted as slk's: %+v", r)
	}

	app, fakes, store, k, pageURL = lostApp(t, pinned.StateWorking, ranWith, false)
	welcome(app)
	if got := sendTo(t, app, pageURL, "s1", k, "stop, do the other thing"); got != "done " {
		t.Fatalf("send: %q", got)
	}
	if got := fakes.calls(); !strings.Contains(got, `"stop, do the other thing" sonnet/high/plan/off`) || strings.Contains(got, `"Continue."`) {
		t.Errorf("calls %s", got)
	}
}

// A session slk ran whose host went is lost, not stopped: with the host
// back and the session gone, a turn that was running is continued by slk;
// with the setting off it reads Halted. The host's own end, which sends
// an exit, is the same loss and not the reader's stop.
func TestLost_TheHostGoingLosesTheSessionsItRan(t *testing.T) {
	for _, auto := range []bool{true, false} {
		for _, byExit := range []bool{true, false} {
			store := newFakeRecords()
			app, fakes, k, pageURL, now := recordApp(t, store)
			app.follows.cfg.ContinueAfterRestart = auto
			welcome(app)
			followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
			play(t, app, counted(t, "plain", k, "r1")[:4]) // working on its first turn
			// Long after slk's first welcome: the host answering again is
			// what counts.
			*now = now.Add(10 * time.Minute)
			id := store.recs[k].SessionID
			calls := len(fakes.host)
			if byExit {
				play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 99, Exit: &claudesession.Exit{ByHost: true, Reason: "the claude host stopped"}}})
				if got := len(fakes.host); got != calls {
					t.Fatalf("auto %t: the exit alone asked the host for something", auto)
				}
			}
			app.Update(ClaudeHostLostMsg{})
			welcome(app) // a new host, which runs nothing
			tr := app.followTranscript(k)
			if r := store.recs[k]; r.Ended != "" || r.EndedBy != "" {
				t.Errorf("auto %t exit %t: the record says it ended: %q by %q", auto, byExit, r.Ended, r.EndedBy)
			}
			resumes := fakes.host[calls:]
			if auto {
				if len(resumes) != 1 || !strings.HasPrefix(resumes[0], "resume "+sessionKey(k)+" "+id+" ") || !strings.Contains(resumes[0], `"Continue."`) {
					t.Errorf("exit %t: host calls %q, want one resume with the continue message", byExit, resumes)
				}
				if tr.State != pinned.StateWorking || !strings.HasSuffix(itemTexts(tr), "| [slk] Continue.") {
					t.Errorf("exit %t: state %s items %s", byExit, tr.State, itemTexts(tr))
				}
				continue
			}
			if len(resumes) != 0 {
				t.Errorf("exit %t: with the setting off the host was asked %q", byExit, resumes)
			}
			if v := panelOf(app, k); v.Halted == nil || v.Stopped != nil || !v.ComesBack {
				t.Errorf("exit %t: halted %v stopped %v", byExit, v.Halted, v.Stopped)
			}
		}
	}
}

// welcomeStopped is the welcome of a host that runs nothing and names
// stopped as what a stop that was asked for ended.
func welcomeStopped(app *App, stopped ...claudesession.StoppedSession) {
	runPinned(app, reducePinnedOnly(app, ClaudeWelcomeMsg{Welcome: claudesession.Welcome{Protocol: 2, HostID: "h2", Code: "c1", Stopped: stopped}}))
	waitPinnedWrites(app)
}

// haltedByHostStop says k's session reads Halted with the asked stop as
// the reason, and its record keeps that.
func haltedByHostStop(t *testing.T, when string, app *App, store *fakeRecordStore, k pinned.Key) {
	t.Helper()
	if v := panelOf(app, k); v.Halted == nil || v.Halted.Why != "slk did not continue it by itself, because you stopped the claude host." || !v.ComesBack || v.Stopped != nil {
		t.Errorf("%s: halted %+v stopped %+v comes back %t", when, v.Halted, v.Stopped, v.ComesBack)
	}
	if r := store.recs[k]; r.Ended != "" || r.EndedBy != claudesession.EndedByHost {
		t.Errorf("%s: the record says %q by %q", when, r.Ended, r.EndedBy)
	}
}

// tools/claude-host.sh stop is the one switch that stops sessions: a turn
// that went with a host stopped on request is not continued by slk, at the
// exit, when a host answers again, or after a restart of slk. It reads
// Halted with "slk did not continue it by itself, because you stopped the claude host.", and Continue carries on.
func TestLost_AHostStoppedOnRequestContinuesNothingByItself(t *testing.T) {
	store := newFakeRecords()
	app, fakes, k, pageURL, now := recordApp(t, store)
	app.follows.cfg.ContinueAfterRestart = true
	welcome(app)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4]) // working on its first turn
	*now = now.Add(10 * time.Minute)
	id := store.recs[k].SessionID
	calls := len(fakes.host)
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 99, Exit: &claudesession.Exit{ByHost: true, ByRequest: true, Reason: "the claude host was stopped"}}})
	haltedByHostStop(t, "at the exit", app, store, k)
	// slk dials again, its bridge starts a host, and that host answers.
	app.Update(ClaudeHostLostMsg{})
	welcomeStopped(app, claudesession.StoppedSession{Key: sessionKey(k), SessionID: id})
	haltedByHostStop(t, "a host answers again", app, store, k)
	if got := fakes.host[calls:]; len(got) != 0 {
		t.Fatalf("the host was asked %q", got)
	}
	// A slk that starts later finds it the same, with or without the
	// host's list.
	for _, stopped := range [][]claudesession.StoppedSession{nil, {{Key: sessionKey(k), SessionID: id}}} {
		again, f, _ := restartOn(t, store, true)
		welcomeStopped(again, stopped...)
		haltedByHostStop(t, "after a restart of slk", again, store, k)
		if got := f.calls(); got != noHostCalls {
			t.Errorf("the restarted slk asked %s", got)
		}
	}
	// Continue carries it on, and the session that runs again is nobody's
	// stop any more.
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	if got := fakes.host[calls:]; len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+id+" ") || !strings.Contains(got[0], `"Continue."`) {
		t.Fatalf("host calls %q", got)
	}
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: id, Folder: "/src/kiosk"}}})
	if r := store.recs[k]; r.EndedBy != "" || r.Ended != "" {
		t.Errorf("after the continue the record says %q by %q", r.Ended, r.EndedBy)
	}
}

// slk did not see the asked stop's exits (its connection went first, or
// it was not running): the next host's welcome names what the stop ended,
// and slk continues none of those by itself. A session the list names
// with another id is not the one slk shows, and one that was between
// turns comes back ready as any other.
func TestLost_TheWelcomeNamesWhatAnAskedStopEnded(t *testing.T) {
	// The connection went before the exits came.
	store := newFakeRecords()
	app, fakes, k, pageURL, now := recordApp(t, store)
	app.follows.cfg.ContinueAfterRestart = true
	welcome(app)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	*now = now.Add(10 * time.Minute)
	calls := len(fakes.host)
	app.Update(ClaudeHostLostMsg{})
	welcomeStopped(app, claudesession.StoppedSession{Key: sessionKey(k), SessionID: store.recs[k].SessionID})
	haltedByHostStop(t, "the connection went first", app, store, k)
	if got := fakes.host[calls:]; len(got) != 0 {
		t.Errorf("the connection went first: the host was asked %q", got)
	}

	// slk was not running.
	app, fakes, store, k, _ = lostApp(t, pinned.StateWorking, ranWith, true)
	welcomeStopped(app, claudesession.StoppedSession{Key: sessionKey(k), SessionID: store.recs[k].SessionID})
	haltedByHostStop(t, "slk was not running", app, store, k)
	if got := fakes.calls(); got != noHostCalls {
		t.Errorf("slk was not running: the host was asked %s", got)
	}

	// The list names an earlier session of the thread: this one is a
	// plain loss, and is continued.
	app, fakes, store, k, _ = lostApp(t, pinned.StateWorking, ranWith, true)
	welcomeStopped(app, claudesession.StoppedSession{Key: sessionKey(k), SessionID: claudesession.NewSessionID()})
	if got := fakes.host; len(got) != 1 || !strings.HasPrefix(got[0], "resume "+sessionKey(k)+" "+store.recs[k].SessionID+" ") {
		t.Errorf("another session's stop: host calls %q", got)
	}
	if r := store.recs[k]; r.EndedBy != "" {
		t.Errorf("another session's stop: the record is ended by %q", r.EndedBy)
	}

	// Between turns: it comes back ready, and his message resumes it.
	app, fakes, store, k, pageURL = lostApp(t, pinned.StateFollowing, ranWith, true)
	welcomeStopped(app, claudesession.StoppedSession{Key: sessionKey(k), SessionID: store.recs[k].SessionID})
	if v := panelOf(app, k); v.Word.Text != "Following" || !v.ComesBack || v.Halted != nil || v.Stopped != nil {
		t.Errorf("between turns: word %q comes back %t halted %v stopped %v", v.Word.Text, v.ComesBack, v.Halted, v.Stopped)
	}
	if got := fakes.calls(); got != noHostCalls {
		t.Errorf("between turns: the host was asked %s", got)
	}
	if got := sendTo(t, app, pageURL, "s1", k, "go on"); got != "done " {
		t.Errorf("between turns: his message: %q", got)
	}
	if got := fakes.host; len(got) != 1 || !strings.Contains(got[0], `"go on"`) {
		t.Errorf("between turns: host calls %q", got)
	}
}

// End session is the reader's from the press on: a slk that restarts
// before the host said claude exited shows the session Stopped by him and
// brings nothing back, and so does a host that goes before the exit.
func TestLost_ASessionHeEndedStaysEnded(t *testing.T) {
	store := newFakeRecords()
	app, fakes, k, pageURL, _ := recordApp(t, store)
	app.follows.cfg.ContinueAfterRestart = true
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
		t.Fatalf("stop: %q", got)
	}
	if r := store.recs[k]; r.EndedBy != claudesession.EndedByReader || r.Ended != stoppedByReader {
		t.Fatalf("at the press the record says %q by %q", r.Ended, r.EndedBy)
	}
	calls := len(fakes.host)
	// The host goes before it sent the exit: his end, not a loss.
	app.Update(ClaudeHostLostMsg{})
	welcome(app)
	if got := fakes.host[calls:]; len(got) != 0 {
		t.Errorf("the host was asked %q", got)
	}
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Why != stoppedByReader || !v.Stopped.Continue || v.ComesBack {
		t.Errorf("panel stopped %+v comes back %t", v.Stopped, v.ComesBack)
	}
	// And after a restart.
	again, f, _ := restartOn(t, store, true)
	welcome(again)
	if got := f.calls(); got != noHostCalls {
		t.Errorf("the restarted slk asked %s", got)
	}
	if v := panelOf(again, k); v.Stopped == nil || v.Stopped.Why != stoppedByReader || !v.Stopped.Continue {
		t.Errorf("after the restart: %+v", v.Stopped)
	}
}

// A stop the bridge refused did not reach a host that runs the session:
// the bridge found a host that runs another claude executable (or speaks
// another protocol) and answers every request in its own words
// (tools/host-bridge.py, refuse_requests). The action fails and End
// session stays asked: once a host answers, a session it still runs is
// sent the stop, and one that is gone is ended as his, never continued.
func TestLost_AStopTheBridgeRefusedKeepsEndSession(t *testing.T) {
	const bridgeSays = "The claude host for this role runs /a/claude, not /b/claude. Stop it with tools/claude-host.sh stop (its sessions stop, each until you continue it or write to it)."
	for _, runs := range []bool{true, false} {
		when := fmt.Sprintf("the next host runs it: %t", runs)
		app, fakes, store, k, pageURL := runningApp(t)
		app.Update(ClaudeHostLostMsg{})
		fakes.fail["stop"] = claudesession.RefusedError{Reason: bridgeSays}
		// The action failed, and its words say the press is kept.
		if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); !strings.HasPrefix(got, "failed ") || !strings.HasSuffix(got, " "+endKept) {
			t.Fatalf("%s: stop: %q", when, got)
		}
		delete(fakes.fail, "stop")
		waitPinnedWrites(app)
		if r := store.recs[k]; r.EndedBy != claudesession.EndedByReader {
			t.Errorf("%s: after the press the record is ended by %q", when, r.EndedBy)
		}
		calls := len(fakes.host)
		if !runs {
			welcome(app)
			endedAsHis(t, when, app, fakes, store, k, calls)
			continue
		}
		welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: fakes.ids[0], N: 4, InTurn: true})
		if got := fakes.host[calls:]; len(got) != 1 || got[0] != "stop "+sessionKey(k) {
			t.Errorf("%s: host calls %q, want the stop he asked for", when, got)
		}
	}
}

// runningApp is a slk whose thread's session works on its first turn,
// with the setting on, long after its first welcome.
func runningApp(t *testing.T) (*App, *followFakes, *fakeRecordStore, pinned.Key, string) {
	t.Helper()
	store := newFakeRecords()
	app, fakes, k, pageURL, now := recordApp(t, store)
	app.follows.cfg.ContinueAfterRestart = true
	welcome(app)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	*now = now.Add(10 * time.Minute)
	return app, fakes, store, k, pageURL
}

// endedAsHis says k's session reads Stopped by the reader, its record
// says so, and the host was asked for no resume since calls.
func endedAsHis(t *testing.T, when string, app *App, fakes *followFakes, store *fakeRecordStore, k pinned.Key, calls int) {
	t.Helper()
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Why != stoppedByReader || v.ComesBack {
		t.Errorf("%s: stopped %+v comes back %t", when, v.Stopped, v.ComesBack)
	}
	if r := store.recs[k]; r.Ended != stoppedByReader || r.EndedBy != claudesession.EndedByReader {
		t.Errorf("%s: the record says %q by %q", when, r.Ended, r.EndedBy)
	}
	for _, c := range fakes.host[calls:] {
		if strings.HasPrefix(c, "resume ") {
			t.Errorf("%s: slk continued the session he ended: %s", when, c)
		}
	}
}

// End session pressed while slk cannot reach the session stands. The
// host died in a turn and the panel says "Reconnecting…": a stop that
// reaches the new host, which runs nothing, ends the session as his at
// once; a stop whose dial fails keeps his End, and the next welcome ends
// the session as his when it is gone, or sends the stop again when the
// host still runs it. slk continues none of them by itself.
func TestLost_EndSessionWhileSlkCannotReachTheHostStands(t *testing.T) {
	// The stop reaches a new host, which runs no such session.
	app, fakes, store, k, pageURL := runningApp(t)
	calls := len(fakes.host)
	app.Update(ClaudeHostLostMsg{})
	fakes.fail["stop"] = claudesession.RefusedError{Reason: "no session for " + sessionKey(k)}
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
		t.Errorf("the new host runs nothing: stop: %q", got)
	}
	waitPinnedWrites(app)
	endedAsHis(t, "the new host runs nothing, at the stop", app, fakes, store, k, calls)
	delete(fakes.fail, "stop")
	welcome(app)
	endedAsHis(t, "the new host runs nothing, at its welcome", app, fakes, store, k, calls)

	// The stop's dial fails, and the host that answers later runs nothing.
	app, fakes, store, k, pageURL = runningApp(t)
	calls = len(fakes.host)
	app.Update(ClaudeHostLostMsg{})
	fakes.fail["stop"] = errors.New("reach the claude host: connection refused")
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); !strings.HasPrefix(got, "failed ") {
		t.Errorf("the dial fails: stop: %q", got)
	}
	waitPinnedWrites(app)
	if r := store.recs[k]; r.EndedBy != claudesession.EndedByReader {
		t.Errorf("the dial fails: the record is ended by %q", r.EndedBy)
	}
	delete(fakes.fail, "stop")
	welcome(app)
	endedAsHis(t, "the dial fails, then a host that runs nothing", app, fakes, store, k, calls)

	// The stop's dial fails, and the host still runs the session: the stop
	// goes again at its welcome.
	app, fakes, store, k, pageURL = runningApp(t)
	app.Update(ClaudeHostLostMsg{})
	fakes.fail["stop"] = errors.New("reach the claude host: connection refused")
	followAct(t, app, pageURL, gui.ActionStopSession, "x1", k)
	delete(fakes.fail, "stop")
	calls = len(fakes.host)
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: fakes.ids[0], N: 4, InTurn: true})
	if got := fakes.host[calls:]; len(got) != 1 || got[0] != "stop "+sessionKey(k) {
		t.Errorf("the dial fails, then the host still runs it: host calls %q, want the stop again", got)
	}
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 5, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}}})
	endedAsHis(t, "the dial fails, then the host still runs it", app, fakes, store, k, calls)
}

// End session pressed while slk's own continue is on its way to the host
// stands: the host has not started the session yet and answers the stop
// "no session"; the stop goes once the host says the session started, and
// the record says he ended it throughout.
func TestLost_EndSessionWhileSlksContinueIsOnItsWayStands(t *testing.T) {
	app, fakes, store, k, pageURL := lostApp(t, pinned.StateWorking, ranWith, true)
	id := store.recs[k].SessionID
	// The welcome: the record is written, and the resume is held back.
	var resume []func()
	for _, m := range drainCmds(reducePinnedOnly(app, ClaudeWelcomeMsg{Welcome: claudesession.Welcome{Protocol: 2, HostID: "h1", Code: "c1"}})) {
		if _, ok := m.(continueKeptMsg); ok {
			cmd := reducePinnedOnly(app, m)
			resume = append(resume, func() { runPinned(app, cmd) })
			continue
		}
		runPinned(app, reducePinnedOnly(app, m))
	}
	if tr := app.followTranscript(k); len(resume) != 1 || tr.State != pinned.StateWorking || len(fakes.host) != 0 {
		t.Fatalf("setup: resumes %d state %s host %q", len(resume), tr.State, fakes.host)
	}
	fakes.fail["stop"] = claudesession.RefusedError{Reason: "no session for " + sessionKey(k)}
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
		t.Errorf("stop: %q", got)
	}
	delete(fakes.fail, "stop")
	resume[0]()
	calls := len(fakes.host)
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: id, Folder: "/src/kiosk"}}})
	if got := fakes.host[calls:]; len(got) != 1 || got[0] != "stop "+sessionKey(k) {
		t.Errorf("at the start: host calls %q, want the stop", got)
	}
	if r := store.recs[k]; r.EndedBy != claudesession.EndedByReader {
		t.Errorf("at the start: the record is ended by %q", r.EndedBy)
	}
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 2, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}}})
	endedAsHis(t, "after the stop", app, fakes, store, k, calls)

	// The same, and the host then does not take slk's continue: nothing
	// started, and the session is ended as his.
	app, fakes, store, k, pageURL = lostApp(t, pinned.StateWorking, ranWith, true)
	resume = nil
	for _, m := range drainCmds(reducePinnedOnly(app, ClaudeWelcomeMsg{Welcome: claudesession.Welcome{Protocol: 2, HostID: "h1", Code: "c1"}})) {
		if _, ok := m.(continueKeptMsg); ok {
			cmd := reducePinnedOnly(app, m)
			resume = append(resume, func() { runPinned(app, cmd) })
			continue
		}
		runPinned(app, reducePinnedOnly(app, m))
	}
	fakes.fail["stop"] = claudesession.RefusedError{Reason: "no session for " + sessionKey(k)}
	followAct(t, app, pageURL, gui.ActionStopSession, "x1", k)
	fakes.fail["resume"] = claudesession.RefusedError{Reason: "8 sessions run already; stop one first."}
	resume[0]()
	waitPinnedWrites(app)
	endedAsHis(t, "the continue was not taken", app, fakes, store, k, len(fakes.host))
}

// End session on a session that comes back ends it with no process to
// stop: it reads Stopped by him, with Continue, and stays so.
func TestLost_EndSessionEndsOneThatComesBack(t *testing.T) {
	app, fakes, store, k, pageURL := lostApp(t, pinned.StateFollowing, ranWith, true)
	welcome(app)
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
		t.Fatalf("stop: %q", got)
	}
	waitPinnedWrites(app)
	if got := fakes.calls(); got != noHostCalls {
		t.Errorf("the host was asked %s", got)
	}
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Why != stoppedByReader || !v.Stopped.Continue || v.ComesBack {
		t.Errorf("panel stopped %+v comes back %t", v.Stopped, v.ComesBack)
	}
	if r := store.recs[k]; r.EndedBy != claudesession.EndedByReader {
		t.Errorf("record %+v", r)
	}
	// It stays ended until he continues it himself: with Continue, or with
	// a message, which resumes it as its prompt.
	if got := sendTo(t, app, pageURL, "s1", k, "hello?"); got != "done " {
		t.Errorf("a message to the ended session: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasPrefix(calls[0], "resume "+sessionKey(k)+" ") || !strings.Contains(calls[0], `"hello?"`) {
		t.Errorf("the host was asked %v; want the one resume with his message", calls)
	}
}

// An unpin ends the thread's session as the reader's, lost or running:
// pinned again, it reads Stopped with Continue and nothing brings it
// back.
func TestLost_AnUnpinEndsItAndPinningAgainBringsNothingBack(t *testing.T) {
	app, fakes, store, k, pageURL := lostApp(t, pinned.StateWorking, ranWith, false)
	welcome(app)
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	waitPinnedWrites(app)
	if r := store.recs[k]; r.EndedBy != claudesession.EndedByReader || r.Ended != stoppedByReader {
		t.Fatalf("after the unpin the record says %q by %q", r.Ended, r.EndedBy)
	}
	if tr := app.followTranscript(k); tr.ComesBack() || tr.Exit == nil || !tr.Exit.ByStop {
		t.Errorf("after the unpin: %+v", tr.Exit)
	}
	// Pinned again, in a slk that starts with the setting on.
	again, f, _ := restartOn(t, store, true)
	welcome(again)
	if got := f.calls(); got != noHostCalls {
		t.Errorf("the restarted slk asked %s", got)
	}
	if v := panelOf(again, k); v.Stopped == nil || !v.Stopped.Continue || v.ComesBack {
		t.Errorf("pinned again: stopped %+v comes back %t", v.Stopped, v.ComesBack)
	}
	_ = fakes
}

// A thread that is not pinned here has nothing continued by itself.
func TestLost_AThreadNotPinnedHereIsNotContinued(t *testing.T) {
	store := newFakeRecords()
	other := pinned.Key{Team: "T1", Channel: "C9", Thread: "9.000100"}
	store.recs[other] = lostRecord(other, pinned.StateWorking, ranWith)
	app, fakes, _ := restartOn(t, store, true)
	welcome(app)
	if got := fakes.calls(); got != noHostCalls {
		t.Errorf("the host was asked %s", got)
	}
}

// A continue of slk's own that the host does not take (its eight
// sessions run already) leaves the session Halted with the host's words,
// and slk does not try again; a message of the reader's that the host
// does not take leaves it as it was, says why, and fails so the page
// gives his words back.
func TestLost_AResumeTheHostDoesNotTake(t *testing.T) {
	app, fakes, store, k, _ := lostApp(t, pinned.StateWorking, ranWith, true)
	fakes.fail["resume"] = claudesession.RefusedError{Reason: "8 sessions run already; stop one first."}
	welcome(app)
	v := panelOf(app, k)
	if v.Halted == nil || v.Halted.Why != "slk did not continue it by itself, because the claude host already runs 8 sessions. Stop one first." || !v.ComesBack {
		t.Fatalf("halted %+v", v.Halted)
	}
	if got := itemTexts(app.followTranscript(k)); strings.Contains(got, "[slk]") {
		t.Errorf("the message that did not go is still shown: %s", got)
	}
	welcome(app)
	if got := len(fakes.host); got != 1 {
		t.Errorf("%d host calls: slk tried again", got)
	}
	if r := store.recs[k]; r.Ended != "" || r.EndedBy != "" || !r.AutoContinueOpen {
		t.Errorf("record %+v", r)
	}

	app, fakes, _, k, pageURL := lostApp(t, pinned.StateFollowing, ranWith, true)
	welcome(app)
	fakes.fail["resume"] = claudesession.RefusedError{Reason: "8 sessions run already; stop one first."}
	if got := sendTo(t, app, pageURL, "s1", k, "go on"); got != "failed The claude host did not take it: 8 sessions run already; stop one first.." && !strings.HasPrefix(got, "failed ") {
		t.Fatalf("send: %q", got)
	}
	tr := app.followTranscript(k)
	if !tr.Asleep() || !strings.Contains(itemTexts(tr), "Not continued. The claude host did not continue it: 8 sessions run already; stop one first.") || strings.Contains(itemTexts(tr), "go on") {
		t.Errorf("asleep %t items %s", tr.Asleep(), itemTexts(tr))
	}
}

// His message to a session slk shows as coming back, which the host still
// runs: the host refuses the resume, so his words reached nobody. The
// action fails, which is how the page gives them back in the box, and slk
// says hello to take the running session up; sent again, they go to it.
func TestLost_HisMessageToASessionTheHostStillRunsIsGivenBack(t *testing.T) {
	app, fakes, store, k, pageURL := lostApp(t, pinned.StateFollowing, ranWith, true)
	welcome(app)
	fakes.fail["resume"] = claudesession.RefusedError{Reason: hostAlreadyRuns + sessionKey(k)}
	hellos := len(fakes.connects)
	if got := sendTo(t, app, pageURL, "s1", k, "deploy the kiosk fix"); got != "failed The session still runs, so your message was not sent. Send it again." {
		t.Errorf("the send: %q", got)
	}
	tr := app.followTranscript(k)
	if strings.Contains(itemTexts(tr), "deploy the kiosk fix") || len(fakes.connects) != hellos+1 {
		t.Fatalf("after the refusal: items %s, hellos %d -> %d", itemTexts(tr), hellos, len(fakes.connects))
	}
	delete(fakes.fail, "resume")
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: store.recs[k].SessionID, N: 9})
	calls := len(fakes.host)
	if got := sendTo(t, app, pageURL, "s2", k, "deploy the kiosk fix"); got != "done " {
		t.Errorf("sent again: %q", got)
	}
	if got := fakes.host[calls:]; len(got) != 1 || got[0] != "send "+sessionKey(k)+` "deploy the kiosk fix"` {
		t.Errorf("sent again, the host was asked %q", got)
	}
}

// Why slk's own continue did not go, when the claude host did not take
// it: the host's cap in slk's words, any other refusal and a failed dial
// with the host's, each in the one form every reason has.
func TestLost_WhyTheHostDidNotTakeSlksContinue(t *testing.T) {
	for _, c := range []struct {
		err  error
		want string
	}{
		{claudesession.RefusedError{Reason: "8 sessions run already; stop one first."}, "slk did not continue it by itself, because the claude host already runs 8 sessions. Stop one first."},
		{claudesession.RefusedError{Reason: "the folder /src/kiosk is not a folder."}, "slk did not continue it by itself, because the claude host did not take it: the folder /src/kiosk is not a folder."},
		{errors.New("dial unix: no such file"), "slk did not continue it by itself, because the claude host did not take it: dial unix: no such file."},
	} {
		if got := hostDidNotContinue(c.err); got != c.want {
			t.Errorf("%v:\n got %q\nwant %q", c.err, got, c.want)
		}
	}
}

// Another slk continued it first: the host says the session already
// runs, slk shows it as before its own continue, and the next welcome
// takes the running session up.
func TestLost_AnotherSlkContinuedItFirst(t *testing.T) {
	app, fakes, store, k, _ := lostApp(t, pinned.StateWorking, ranWith, true)
	fakes.fail["resume"] = claudesession.RefusedError{Reason: hostAlreadyRuns + sessionKey(k)}
	welcome(app)
	if got := len(fakes.connects); got != 2 {
		t.Fatalf("%d connects, want a hello after the refusal", got)
	}
	if r := store.recs[k]; r.AutoContinueOpen {
		t.Errorf("the record still says slk's continue is open, though the session runs: %+v", r)
	}
	tr := app.followTranscript(k)
	if !tr.Halted() || strings.Contains(itemTexts(tr), "[slk]") {
		t.Fatalf("before the welcome: halted %t items %s", tr.Halted(), itemTexts(tr))
	}
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r2", SessionID: store.recs[k].SessionID, N: 3, InTurn: true})
	tr = app.followTranscript(k)
	if tr.State != pinned.StateWorking || strings.Contains(itemTexts(tr), "slk lost the session") {
		t.Errorf("after the welcome: %s items %s", tr.State, itemTexts(tr))
	}
	if got := len(fakes.host); got != 1 {
		t.Errorf("%d host calls", got)
	}
}

// A session that started in Bypass permissions comes back in it: its row
// shows the mode, with the warning, before he sends, as the mode chosen
// in its menu (the row is this session's own, where a stopped session's
// shows a new session's mode), and both his message and slk's own
// continue resume it with that mode.
func TestLost_BypassCarriesOnTheSameSession(t *testing.T) {
	bypass := ranWith
	bypass.Mode = claudesession.ModeBypass
	app, fakes, _, k, pageURL := lostApp(t, pinned.StateFollowing, bypass, true)
	welcome(app)
	v := panelOf(app, k)
	var mode gui.SessionOptionRow
	for _, r := range v.Options {
		if r.Option == "mode" {
			mode = r
		}
	}
	if mode.Value != "Bypass permissions" || !mode.Warn || !v.ComesBack {
		t.Fatalf("mode row %+v comes back %t", mode, v.ComesBack)
	}
	for _, c := range mode.Choices {
		if c.Chosen != (c.Name == claudesession.ModeBypass) {
			t.Errorf("the mode's menu marks %s chosen: %t", c.Name, c.Chosen)
		}
	}
	if want := "sonnet/high/bypassPermissions/folder/on"; v.Continues != want || v.Choice != want {
		t.Errorf("the panel says his message resumes it with %q and its row shows %q, want %q", v.Continues, v.Choice, want)
	}
	if got := sendTo(t, app, pageURL, "s1", k, "go on"); got != "done " {
		t.Fatalf("send: %q", got)
	}
	if got := fakes.calls(); !strings.Contains(got, `"go on" sonnet/high/bypassPermissions/off`) {
		t.Errorf("calls %s", got)
	}

	app, fakes, _, _, _ = lostApp(t, pinned.StateWorking, bypass, true)
	welcome(app)
	if got := fakes.calls(); !strings.Contains(got, `"Continue." sonnet/high/bypassPermissions/off`) {
		t.Errorf("slk's own continue: %s", got)
	}
}

// slk's own continue never runs in Bypass permissions the session did not
// run in. The reader's choice of it on the row is held for a start or a
// continue he presses: when slk continues the lost turn by itself, the
// options are the record's, the choice is withdrawn, and a line says so.
// Chosen before the host's welcome, and chosen on a session that reads
// Halted after slk gave the host up; his own Continue with the choice
// still goes out in it.
func TestLost_SlksOwnContinueNeverTakesAChoiceOfBypass(t *testing.T) {
	// Before the welcome, on a session that ran in plan mode.
	app, fakes, _, k, pageURL := lostApp(t, pinned.StateWorking, ranWith, true)
	if got := setOption(t, app, pageURL, "o1", k, "mode", claudesession.ModeBypass); got != "done " {
		t.Fatalf("choosing Bypass permissions: %q", got)
	}
	welcome(app)
	if got := fakes.host; len(got) != 1 || !strings.Contains(got[0], `"Continue." sonnet/high/plan/off`) {
		t.Errorf("before the welcome: host calls %q, want one resume in plan", got)
	}
	if app.follows.bypassChosen(k) {
		t.Errorf("before the welcome: the choice is still held")
	}
	if got := itemTexts(app.followTranscript(k)); !strings.Contains(got, "Bypass permissions runs only in a start or a continue you press.") {
		t.Errorf("before the welcome: no line says the choice was not used: %s", got)
	}

	// On a session that started in auto and reads Halted once slk gave the
	// host up; then the host comes back.
	store := newFakeRecords()
	app, fakes, k, pageURL, now := recordApp(t, store)
	app.follows.cfg.ContinueAfterRestart = true
	welcome(app)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	calls := len(fakes.host)
	app.Update(ClaudeHostLostMsg{})
	*now = now.Add(31 * time.Second)
	runPinned(app, reducePinnedOnly(app, claudeReconnectMsg{}))
	if tr := app.followTranscript(k); !tr.Halted() {
		t.Fatalf("after 31 s without the host: halted %t state %s", tr.Halted(), tr.State)
	}
	if got := setOption(t, app, pageURL, "o2", k, "mode", claudesession.ModeBypass); got != "done " {
		t.Fatalf("choosing Bypass permissions on the halted row: %q", got)
	}
	welcome(app)
	if got := fakes.host[calls:]; len(got) != 1 || !strings.Contains(got[0], `"Continue." opus/default/auto/off`) {
		t.Errorf("after the host went: host calls %q, want one resume in auto", got)
	}

	// His own Continue with the choice goes out in it, as before.
	app, fakes, _, k, pageURL = lostApp(t, pinned.StateWorking, ranWith, false)
	welcome(app)
	setOption(t, app, pageURL, "o3", k, "mode", claudesession.ModeBypass)
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("his continue: %q", got)
	}
	if got := fakes.host; len(got) != 1 || !strings.Contains(got[0], `"Continue." sonnet/high/bypassPermissions/off`) {
		t.Errorf("his continue: host calls %q", got)
	}
}

// A session this slk shows lost that another slk ended is shown ended,
// as the cache says: slk brings it back by nothing of its own, and his
// message continues it, as it does any session he ended.
func TestLost_EndedInAnotherSlkItShowsEnded(t *testing.T) {
	app, _, store, k, pageURL := lostApp(t, pinned.StateFollowing, ranWith, true)
	welcome(app)
	r := store.recs[k]
	r.Ended, r.EndedBy = stoppedByReader, claudesession.EndedByReader
	store.recs[k] = r
	runPinned(app, app.readSessionRecords())
	if v := panelOf(app, k); v.Stopped == nil || v.ComesBack {
		t.Fatalf("stopped %v comes back %t", v.Stopped, v.ComesBack)
	}
	if v := panelOf(app, k); v.Message != gui.SessionMessageResumes {
		t.Errorf("his message %q; want it to resume the ended session", v.Message)
	}
	if got := sendTo(t, app, pageURL, "s1", k, "hello?"); got != "done " {
		t.Errorf("a message: %q", got)
	}
}

// A lost session of a workspace slk switches to after the host's welcome
// is decided as its records are read.
func TestLost_ReadAfterTheWelcomeItIsDecidedThen(t *testing.T) {
	store := newFakeRecords()
	app, fakes, _ := restartOn(t, store, true)
	welcome(app)
	k := pinKey(pinnedAgo(300))
	store.recs[k] = lostRecord(k, pinned.StateWorking, ranWith)
	runPinned(app, app.readSessionRecords())
	waitPinnedWrites(app)
	// The read asks the host again; nothing is decided by the old welcome.
	if got := len(fakes.connects); got != 2 || len(fakes.host) != 0 {
		t.Fatalf("%d connects and host calls %q, want a second hello and nothing else", got, fakes.host)
	}
	welcome(app)
	if got := len(fakes.host); got != 1 || !strings.Contains(fakes.host[0], `"Continue."`) {
		t.Errorf("host calls %q, want the one continue", fakes.host)
	}
}

// A loss slk finds long after the host answered (it read the session's
// workspace later) is not continued by itself: it waits Halted, with why.
func TestLost_FoundLongAfterTheHostAnsweredItWaits(t *testing.T) {
	store := newFakeRecords()
	app, fakes, _, _, now := recordApp(t, store)
	app.follows.cfg.ContinueAfterRestart = true
	welcome(app)
	*now = now.Add(claudesession.ContinueWithin + time.Second)
	k := pinKey(pinnedAgo(300))
	store.recs[k] = lostRecord(k, pinned.StateWorking, ranWith)
	runPinned(app, app.readSessionRecords())
	waitPinnedWrites(app)
	welcome(app)
	tr := app.followTranscript(k)
	if len(fakes.host) != 0 || !tr.Halted() || !strings.Contains(tr.HaltWhy, "only when it read this workspace") {
		t.Errorf("host calls %q, halted %t, why %q", fakes.host, tr.Halted(), tr.HaltWhy)
	}
}

// The host runs it after all (another slk started it since the last
// welcome): the hello's welcome names it, and nothing is continued.
func TestLost_ReadAfterTheWelcomeARunningOneIsTakenUp(t *testing.T) {
	store := newFakeRecords()
	app, fakes, _ := restartOn(t, store, true)
	welcome(app)
	k := pinKey(pinnedAgo(300))
	store.recs[k] = lostRecord(k, pinned.StateWorking, ranWith)
	runPinned(app, app.readSessionRecords())
	waitPinnedWrites(app)
	welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: store.recs[k].SessionID, N: 3, InTurn: true})
	if tr := app.followTranscript(k); len(fakes.host) != 0 || tr.State != pinned.StateWorking || tr.ComesBack() {
		t.Errorf("host calls %q, state %s, comes back %t", fakes.host, tr.State, tr.ComesBack())
	}
}

// The session the page shows is the one of the thread openThread names,
// and of no other: open on another thread, the part is that thread's;
// open on the session's thread, the part is its session, ready; closed,
// the part is empty.
func TestLost_ThePanelShowsTheSessionOfTheOpenThread(t *testing.T) {
	app, fakes, _, k, pageURL := lostApp(t, pinned.StateFollowing, claudesession.Options{}, true)
	welcome(app)
	part := func() string {
		app.Update(threadPageNoopMsg{})
		return pageParts(t, pageURL, "session")
	}
	other, ok := app.openThread()
	if !ok || other == k {
		t.Fatalf("the app starts with openThread = %v %v, want another thread than %v", other, ok, k)
	}
	if got := part(); !strings.Contains(got, `data-thread="`+other.Channel+"/"+other.Thread+`"`) || strings.Contains(got, `data-resumes="true"`) {
		t.Errorf("another thread shows this thread's session:\n%.300s", got)
	}
	app.threadPanel.SetThread(messages.MessageItem{TS: k.Thread, UserName: "Nadia", Text: "who has the van keys?"}, nil, k.Channel, k.Thread)
	if open, ok := app.openThread(); !ok || open != k {
		t.Fatalf("openThread = %v %v, want %v", open, ok, k)
	}
	if got := part(); !strings.Contains(got, `data-thread="`+k.Channel+"/"+k.Thread+`"`) || !strings.Contains(got, `data-resumes="true"`) {
		t.Errorf("the open thread's session is not the part, ready:\n%.300s", got)
	}
	app.threadVisible = false
	if open, ok := app.openThread(); ok {
		t.Fatalf("no thread is open, yet openThread says %v", open)
	}
	if got := part(); strings.Contains(got, `data-thread="`+k.Channel) {
		t.Errorf("a closed thread still shows a session:\n%.300s", got)
	}
	// Opening it, showing it and closing it asked the host nothing.
	if got := fakes.calls(); got != noHostCalls {
		t.Errorf("the host was asked %s", got)
	}
}

// A record from before slk could bring a session back reads ended (the
// cache reads every such row so, and writes none): nothing is continued
// for it. When the host still runs its session, the welcome takes it up and
// its record says it runs again, so a later loss brings it back.
func TestLost_ASessionFromBeforeStaysEndedUnlessTheHostRunsIt(t *testing.T) {
	for _, runs := range []bool{false, true} {
		store := newFakeRecords()
		k := pinKey(pinnedAgo(300))
		r := lostRecord(k, pinned.StateWorking, ranWith)
		r.Ended, r.EndedBy = "Stopped while slk was away.", claudesession.EndedByClaude
		store.recs[k] = r
		app, fakes, _ := restartOn(t, store, true)
		if !runs {
			welcome(app)
			if v := panelOf(app, k); len(fakes.host) != 0 || v.Stopped == nil || v.Stopped.Why != "Stopped while slk was away." || !v.Stopped.Continue || v.ComesBack {
				t.Errorf("host calls %q, panel stopped %+v comes back %t", fakes.host, v.Stopped, v.ComesBack)
			}
			continue
		}
		welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: r.SessionID, N: 3, InTurn: true})
		if got := store.recs[k]; got.Ended != "" || got.EndedBy != "" || len(fakes.host) != 0 {
			t.Errorf("the host runs it, yet its record says ended %q by %q; host calls %q", got.Ended, got.EndedBy, fakes.host)
		}
	}
}

// The reader ends the session between slk keeping that it continues it
// and the host being asked: his end stands, and slk's continue does not
// go out.
func TestLost_HisEndBeforeSlksContinueGoesOutStands(t *testing.T) {
	app, fakes, store, k, pageURL := lostApp(t, pinned.StateWorking, ranWith, true)
	kept := reducePinnedOnly(app, ClaudeWelcomeMsg{Welcome: claudesession.Welcome{Protocol: 2, HostID: "h1", Code: "c1"}})
	if tr := app.followTranscript(k); !tr.Halted() || len(fakes.host) != 0 {
		t.Fatalf("before the record is written: halted %t, host calls %q", tr.Halted(), fakes.host)
	}
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
		t.Fatalf("stop: %q", got)
	}
	runPinned(app, kept)
	waitPinnedWrites(app)
	if got := fakes.calls(); got != noHostCalls {
		t.Errorf("the host was asked %s", got)
	}
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Why != stoppedByReader || v.ComesBack {
		t.Errorf("panel stopped %+v comes back %t", v.Stopped, v.ComesBack)
	}
	if r := store.recs[k]; r.EndedBy != claudesession.EndedByReader {
		t.Errorf("record %+v", r)
	}
}

// twoSlks is two slks on one cache and one claude host (the app and a
// pane), each following the thread's session in its first turn, with the
// setting on. Each has its own fake host, so a test plays what the one
// host says to both.
func twoSlks(t *testing.T) (a, b *App, fa, fb *followFakes, store *fakeRecordStore, k pinned.Key, pageURL string) {
	t.Helper()
	store = newFakeRecords()
	a, fa, k, pageURL, _ = recordApp(t, store)
	a.follows.cfg.ContinueAfterRestart = true
	welcome(a)
	followAct(t, a, pageURL, gui.ActionStartSession, "f1", k)
	play(t, a, counted(t, "plain", k, "r1")[:4])
	b, fb, _, _, _ = recordApp(t, store)
	b.follows.cfg.ContinueAfterRestart = true
	welcome(b, claudesession.HostSession{Key: sessionKey(k), Run: "r1", SessionID: fa.ids[0], N: 4, InTurn: true})
	for name, app := range map[string]*App{"the first": a, "the second": b} {
		if tr := app.followTranscript(k); tr == nil || tr.State != pinned.StateWorking {
			t.Fatalf("setup: %s slk does not follow the session: %+v", name, tr)
		}
	}
	return a, b, fa, fb, store, k, pageURL
}

// resumeCalls is the resumes among a fake host's calls.
func resumeCalls(calls []string) []string {
	var out []string
	for _, c := range calls {
		if strings.HasPrefix(c, "resume ") {
			out = append(out, c)
		}
	}
	return out
}

// End session in one slk stands in another on the same cache and host.
// The host died in a turn and both say "Reconnecting…"; he presses End
// session in one, whose stop finds no session, so it ends it as his. The
// other still holds its own copy of the record, which says nobody ended
// it: its continue is kept only while the cache's row says so too, so it
// asks the host nothing and shows the session as the cache has it,
// whether or not it read the cache before the host's welcome.
func TestLost_EndSessionInOneSlkStandsInAnotherOnTheSameCache(t *testing.T) {
	for _, read := range []bool{true, false} {
		when := fmt.Sprintf("the other slk read the cache first: %t", read)
		a, b, fa, fb, store, k, pageURL := twoSlks(t)
		a.Update(ClaudeHostLostMsg{})
		b.Update(ClaudeHostLostMsg{})
		fa.fail["stop"] = claudesession.RefusedError{Reason: "no session for " + sessionKey(k)}
		if got := followAct(t, a, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
			t.Fatalf("%s: stop: %q", when, got)
		}
		waitPinnedWrites(a)
		if read {
			runPinned(b, b.readSessionRecords())
			waitPinnedWrites(b)
		}
		calls := len(fb.host)
		welcome(b)
		endedAsHis(t, when, b, fb, store, k, calls)
		if r := store.recs[k]; r.AutoContinueOpen || r.AutoContinued != [claudesession.AutoContinueCap]int64{} {
			t.Errorf("%s: the cache says slk continued it: open %t at %v", when, r.AutoContinueOpen, r.AutoContinued)
		}
	}
}

// The other order: the other slk's welcome comes before his End session.
// Both slks decide to continue the lost turn, each from its own copy, and
// one continue goes out: the second finds the cache's row taken and asks
// the host nothing. When the session starts both follow it, and End
// session in the slk that did not send the continue ends it.
func TestLost_TwoSlksOnOneCacheSendOneContinueAndEndSessionStillStands(t *testing.T) {
	a, b, fa, fb, store, k, pageURL := twoSlks(t)
	id := store.recs[k].SessionID
	a.Update(ClaudeHostLostMsg{})
	b.Update(ClaudeHostLostMsg{})
	ca, cb := len(fa.host), len(fb.host)
	welcome(b)
	welcome(a)
	if got := fb.host[cb:]; len(got) != 1 || len(resumeCalls(got)) != 1 || !strings.Contains(got[0], `"Continue."`) {
		t.Fatalf("the slk whose welcome came first asked the host %q, want one continue", got)
	}
	if got := fa.host[ca:]; len(got) != 0 {
		t.Errorf("the second slk asked the host %q on top of the first's continue", got)
	}
	if r := store.recs[k]; !r.AutoContinueOpen || r.AutoContinued[claudesession.AutoContinueCap-2] != 0 {
		t.Errorf("the cache says open %t at %v, want one open continue", r.AutoContinueOpen, r.AutoContinued)
	}
	if v := panelOf(a, k); v.Halted == nil || v.Stopped != nil {
		t.Errorf("the second slk shows halted %+v stopped %+v while the first's continue is on its way", v.Halted, v.Stopped)
	}
	started := []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: id, Folder: "/src/kiosk"}}}
	play(t, b, started)
	play(t, a, started)
	if tr := a.followTranscript(k); tr.State == pinned.StateStopped {
		t.Fatalf("the second slk did not take the continued session up: %s", tr.State)
	}
	ca, cb = len(fa.host), len(fb.host)
	if got := followAct(t, a, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
		t.Fatalf("stop: %q", got)
	}
	exit := []claudesession.Event{{Key: sessionKey(k), N: 2, Exit: &claudesession.Exit{ByStop: true, Reason: "stopped"}}}
	play(t, a, exit)
	play(t, b, exit)
	endedAsHis(t, "where he pressed", a, fa, store, k, ca)
	endedAsHis(t, "in the other slk", b, fb, store, k, cb)
}

// foundLate is AfterLoss's reason for a lost turn slk found long after
// the host answered: a decision to wait that the record keeps.
func foundLate(r claudesession.Record) string {
	_, why := claudesession.AfterLoss(claudesession.Loss{Record: r, Setting: true, Pinned: true, Late: true, Now: pinClock})
	return why
}

// A decision to leave a lost turn waiting, made in one slk, stands in
// another whose copy of the record is older: it asks the host nothing
// and shows the reason the cache keeps.
func TestLost_ADecisionToWaitInOneSlkStandsInAnotherOnTheSameCache(t *testing.T) {
	_, b, _, fb, store, k, _ := twoSlks(t)
	b.Update(ClaudeHostLostMsg{})
	// The first slk's decision, as its write leaves the row.
	r := store.recs[k]
	r.HaltWhy = foundLate(r)
	store.recs[k] = r
	calls := len(fb.host)
	welcome(b)
	if got := fb.host[calls:]; len(got) != 0 {
		t.Errorf("the other slk asked the host %q", got)
	}
	if v := panelOf(b, k); v.Halted == nil || v.Halted.Why != r.HaltWhy {
		t.Errorf("the other slk shows halted %+v, want the reason the cache keeps", v.Halted)
	}
	if got := store.recs[k]; got.AutoContinueOpen || got.HaltWhy != r.HaltWhy {
		t.Errorf("the cache says open %t, %q", got.AutoContinueOpen, got.HaltWhy)
	}
}

// stopCalls is the stops among a fake host's calls.
func stopCalls(calls []string) []string {
	var out []string
	for _, c := range calls {
		if strings.HasPrefix(c, "stop ") {
			out = append(out, c)
		}
	}
	return out
}

// End session pressed while a start is on its way is for that start. The
// host then refuses the start: nothing ran, the press ends there, and the
// session he starts next on the thread is sent no stop.
func TestLost_AnEndPressedOnAStartThatFailedDoesNotStopTheNextSession(t *testing.T) {
	store := newFakeRecords()
	app, fakes, k, pageURL, _ := recordApp(t, store)
	welcome(app)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if _, on := app.follows.launching[k]; !on {
		t.Fatal("setup: the start is not on its way")
	}
	fakes.fail["stop"] = claudesession.RefusedError{Reason: "no session for " + sessionKey(k)}
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
		t.Fatalf("stop: %q", got)
	}
	delete(fakes.fail, "stop")
	runPinned(app, reducePinnedOnly(app, sessionReplyMsg{key: k, op: "start", err: claudesession.RefusedError{Reason: "the folder '/src/kiosk' does not exist"}}))
	waitPinnedWrites(app)
	if tr := app.followTranscript(k); tr.State != pinned.StateStopped || app.follows.stopAsked[k] {
		t.Errorf("after the start failed: state %s, End session still asked %t", tr.State, app.follows.stopAsked[k])
	}
	calls := len(fakes.host)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != "done " {
		t.Fatalf("the next start: %q", got)
	}
	play(t, app, counted(t, "plain", k, "r1")[:4])
	if got := stopCalls(fakes.host[calls:]); len(got) != 0 {
		t.Errorf("the session he started next was sent a stop he did not press for it: %q", got)
	}
	if tr, r := app.followTranscript(k), store.recs[k]; tr.State != pinned.StateWorking || r.EndedBy != "" {
		t.Errorf("the next session: state %s, record ended by %q", tr.State, r.EndedBy)
	}

	// However a press was left asked, a new start of the thread does not
	// take it over.
	store = newFakeRecords()
	app, fakes, k, pageURL, _ = recordApp(t, store)
	welcome(app)
	mark(&app.follows.stopAsked, k)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "plain", k, "r1")[:4])
	if got := stopCalls(fakes.host); len(got) != 0 || app.follows.stopAsked[k] {
		t.Errorf("a start took over an End session asked before it: stops %q, still asked %t", got, app.follows.stopAsked[k])
	}
}

// The same for a continue. A session that reads Stopped by you: he
// presses Continue, then End session while the continue is on its way,
// and the host refuses the continue. It stays ended and the press ends
// there: when the session later starts from another slk, this one sends
// it no stop.
func TestLost_AnEndPressedOnAContinueThatFailedDoesNotStopALaterRun(t *testing.T) {
	store := newFakeRecords()
	k := pinKey(pinnedAgo(300))
	r := lostRecord(k, pinned.StateFollowing, ranWith)
	r.Ended, r.EndedBy = stoppedByReader, claudesession.EndedByReader
	store.recs[k] = r
	app, fakes, pageURL := restartOn(t, store, true)
	welcome(app)
	resume := app.resumeSession(k, "", false, "c1")
	fakes.fail["stop"] = claudesession.RefusedError{Reason: "no session for " + sessionKey(k)}
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x1", k); got != "done " {
		t.Fatalf("stop: %q", got)
	}
	delete(fakes.fail, "stop")
	fakes.fail["resume"] = claudesession.RefusedError{Reason: "8 sessions run already; stop one first."}
	runPinned(app, resume)
	delete(fakes.fail, "resume")
	waitPinnedWrites(app)
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Why != stoppedByReader || app.follows.stopAsked[k] {
		t.Errorf("after the continue failed: stopped %+v, End session still asked %t", v.Stopped, app.follows.stopAsked[k])
	}
	calls := len(fakes.host)
	play(t, app, []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: r.SessionID, Folder: "/src/kiosk"}}})
	if got := stopCalls(fakes.host[calls:]); len(got) != 0 {
		t.Errorf("a run started from another slk was sent a stop from an End session pressed on a continue that never started: %q", got)
	}
}

// What slk kept about a lost turn ends when the host runs the session
// again, however slk learns it: not only at the answer to its own launch,
// but at a started event or a welcome for a continue whose reply never
// came. The record then keeps no reason to wait and no open continue, so
// the next lost turn is decided anew.
func TestLost_WhatSlkKeptAboutALostTurnEndsWhenTheSessionIsFoundRunning(t *testing.T) {
	for _, c := range []struct {
		name          string
		own, welcomed bool
	}{{"his Continue, then a started event", false, false}, {"his Continue, then a welcome", false, true}, {"slk's own continue, then a started event", true, false}} {
		store := newFakeRecords()
		k := pinKey(pinnedAgo(300))
		r := lostRecord(k, pinned.StateWorking, ranWith)
		if !c.own {
			r.HaltWhy = foundLate(r) // a slk before this one decided to wait
		}
		store.recs[k] = r
		id := r.SessionID
		app, fakes, pageURL := restartOn(t, store, true)
		fakes.fail["resume"] = errors.New("context deadline exceeded")
		welcome(app)
		if !c.own {
			followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k)
		}
		delete(fakes.fail, "resume")
		if r := store.recs[k]; (r.HaltWhy == "") == !c.own || r.AutoContinueOpen != c.own || app.followTranscript(k).State != pinned.StateStopped {
			t.Fatalf("%s: setup: the cache keeps %q, open %t", c.name, r.HaltWhy, r.AutoContinueOpen)
		}
		events := counted(t, "plain", k, "r2")[:4]
		events[0].Started.SessionID = id
		if c.welcomed {
			welcome(app, claudesession.HostSession{Key: sessionKey(k), Run: "r2", SessionID: id, N: 4, InTurn: true})
		} else {
			play(t, app, events)
		}
		if tr, r := app.followTranscript(k), store.recs[k]; tr.State != pinned.StateWorking || r.HaltWhy != "" || r.AutoContinueOpen {
			t.Errorf("%s: it runs (state %s), and the cache keeps %q, open %t", c.name, tr.State, r.HaltWhy, r.AutoContinueOpen)
		}
		calls := len(fakes.host)
		app.Update(ClaudeHostLostMsg{})
		welcome(app)
		if got := resumeCalls(fakes.host[calls:]); len(got) != 1 {
			t.Errorf("%s: its next lost turn got the continues %q, halted %+v", c.name, got, panelOf(app, k).Halted)
		}
	}
}

// What a lost session ran in the background (docs/fork.md, "What a lost
// session ran in the background"). A new process has none of the old
// one's background work, and the transcript it resumes says that work
// runs: so slk tells it, in a note after the message that resumes it,
// and shows the reader the same on the line of the loss.

// lostItem is the panel's line of the loss, and the message after it.
func lostItem(t *testing.T, v gui.SessionPanel) (lost gui.SessionItem, after []gui.SessionItem) {
	t.Helper()
	for i, it := range v.Items {
		if it.Kind == gui.SessionItemLost {
			return it, v.Items[i+1:]
		}
	}
	t.Fatalf("no line of the loss in %+v", v.Items)
	return lost, nil
}

func workNames(work []gui.SessionWork) string {
	var out []string
	for _, w := range work {
		out = append(out, w.Kind+" "+w.What)
	}
	return strings.Join(out, "; ")
}

const twoAgentsLost = "agent Review the cache code; agent Write the cache tests"

// agentsBetweenTurns is a store whose session's turn ended with two
// agents running in the background, as a slk that has since gone kept it.
func agentsBetweenTurns(t *testing.T) (*fakeRecordStore, pinned.Key) {
	t.Helper()
	store := newFakeRecords()
	app, _, k, pageURL, _ := recordApp(t, store)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, counted(t, "agents", k, "r1")[:15])
	if v := panelOf(app, k); len(v.Work) != 2 {
		t.Fatalf("before the restart: %+v", v.Work)
	}
	if _, kept, _, _ := claudesession.DecodeItems(store.items[k]); len(kept.Tasks) != 2 {
		t.Fatalf("the work slk kept: %+v", kept)
	}
	return store, k
}

// A session lost between turns while slk saw background work of it
// running is continued by slk itself, as a lost turn is: the work's end
// would have started its next turn. The message is slk's words for a
// loss between turns, which say nothing of a turn cut short, with slk's
// note after them, which names the work; the line of the loss
// shows the reader the same work; and the new process runs none of it
// until it says what it runs.
func TestLost_ASessionWithBackgroundWorkIsContinuedAndToldWhatRan(t *testing.T) {
	store, k := agentsBetweenTurns(t)
	again, fakes, _ := restartOn(t, store, true)
	if v := panelOf(again, k); !v.Connecting || len(v.Work) != 0 {
		t.Fatalf("before the welcome: connecting %t, work %+v", v.Connecting, v.Work)
	}
	for _, it := range panelOf(again, k).Items {
		if it.Kind == gui.SessionItemLost {
			t.Fatalf("before the welcome the panel says slk lost it: %+v", it)
		}
	}
	welcome(again) // the host runs nothing
	if len(fakes.resumed) != 1 {
		t.Fatalf("slk resumed it %d times: %s", len(fakes.resumed), fakes.calls())
	}
	note := "Note from slk, the app that runs this session, not from the user: the process that ran this session ended, and a new process continues it. " +
		"Nothing the old process ran in the background (a background command, a subagent, a monitor) can be reached from here, and no output of it will arrive, so do not wait for any. " +
		"slk saw these running in the background:\n- agent: Review the cache code\n- agent: Write the cache tests\n" +
		"Start again what you still need. A background command can outlive the process that started it, so before you start one again, check that it is not still running (a port it holds, a lock, its process)."
	// No turn of it was cut, so the message says none was: slk's own
	// words for a loss between turns, not continue_message's.
	if got, want := fakes.resumed[0], "Continue where you left off.\n\n"+note; got != want {
		t.Fatalf("the session got\n%s\nwant\n%s", got, want)
	}
	v := panelOf(again, k)
	lost, after := lostItem(t, v)
	if lost.Text != "slk lost the session here." || workNames(lost.Work) != twoAgentsLost || lost.WorkUnknown {
		t.Errorf("the line of the loss: %q, work %s, not known %t", lost.Text, workNames(lost.Work), lost.WorkUnknown)
	}
	if len(after) != 1 || !after[0].BySlk || after[0].Text != "Continue where you left off." || after[0].Note != note {
		t.Errorf("after the line: %+v", after)
	}
	if !v.Running || len(v.Work) != 0 || v.WorkUnknown {
		t.Errorf("continued: running %t with work %+v, not known %t", v.Running, v.Work, v.WorkUnknown)
	}
	if r := store.recs[k]; !r.AutoContinueOpen {
		t.Errorf("record %+v: the continue is not kept", r)
	}
	events := counted(t, "agents", k, "r2")
	play(t, again, []claudesession.Event{{Key: sessionKey(k), N: 1, Started: &claudesession.Started{Run: "r2", SessionID: store.recs[k].SessionID, Folder: "/src/kiosk"}},
		{Key: sessionKey(k), N: 2, Prompt: &claudesession.Prompt{Text: fakes.resumed[0]}}})
	if v := panelOf(again, k); !v.Running || len(v.Work) != 0 || v.WorkUnknown {
		t.Errorf("started: running %t with work %+v, not known %t", v.Running, v.Work, v.WorkUnknown)
	}
	if _, after := lostItem(t, panelOf(again, k)); len(after) != 1 {
		t.Errorf("the host's echo of the prompt added a message: %+v", after)
	}
	set := events[19] // the new process names what it runs: one agent
	set.N = 3
	play(t, again, []claudesession.Event{set})
	if v := panelOf(again, k); len(v.Work) != 1 || v.Work[0].What != "Write the cache tests" {
		t.Errorf("after its set: %+v", v.Work)
	}
	if lost, _ := lostItem(t, panelOf(again, k)); workNames(lost.Work) != twoAgentsLost {
		t.Errorf("the line of the loss no longer holds the work: %+v", lost)
	}
}

// With continue_after_restart off, such a session reads Halted with its
// own sentence and the work on the line, and slk asks the host nothing.
// Continue sends the same words slk's own continue would, with the note;
// so does a slk that starts later on what this one kept.
func TestLost_ASessionWithBackgroundWorkWaitsHaltedWhenSlkDoesNotContinue(t *testing.T) {
	store, k := agentsBetweenTurns(t)
	app, fakes, _ := restartOn(t, store, false)
	welcome(app)
	if got := fakes.calls(); got != noHostCalls {
		t.Fatalf("the host was asked %s", got)
	}
	v := panelOf(app, k)
	if v.Halted == nil || !v.Halted.Work || v.Halted.Why != claudesession.SettingOff {
		t.Fatalf("halted %+v", v.Halted)
	}
	if lost, _ := lostItem(t, v); workNames(lost.Work) != twoAgentsLost {
		t.Errorf("the line of the loss: %+v", lost)
	}
	if s := app.followTranscript(k).Session(); s.HaltSentence != "slk lost its session while it ran work in the background." {
		t.Errorf("its row says %q", s.HaltSentence)
	}
	waitPinnedWrites(app)
	later, laterFakes, laterURL := restartOn(t, store, false)
	welcome(later)
	if v := panelOf(later, k); v.Halted == nil || !v.Halted.Work {
		t.Fatalf("a slk that starts later: halted %+v", v.Halted)
	}
	if got := followAct(t, later, laterURL, gui.ActionContinueSession, "c1", k, fmt.Sprintf(`"shown":%q`, panelOf(later, k).Continues)); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	if len(laterFakes.resumed) != 1 || !strings.HasPrefix(laterFakes.resumed[0], "Continue where you left off.\n\nNote from slk") || !strings.Contains(laterFakes.resumed[0], "- agent: Write the cache tests\n") {
		t.Errorf("Continue sent %q", laterFakes.resumed)
	}
}

// His own message to a session that was lost between turns carries the
// note after his words, and shows as his message with slk's note under
// it; what the box gets back when the host refuses is his words alone.
func TestLost_HisMessageCarriesTheNoteAndShowsItAsSlks(t *testing.T) {
	app, fakes, _, k, pageURL := lostApp(t, pinned.StateFollowing, ranWith, true)
	welcome(app)
	if got := sendTo(t, app, pageURL, "s1", k, "what changed since?"); got != "done " {
		t.Fatalf("send: %q", got)
	}
	if len(fakes.resumed) != 1 || fakes.resumed[0] != "what changed since?\n\n"+plainRestartNote {
		t.Fatalf("the session got %q", fakes.resumed)
	}
	items := panelOf(app, k).Items
	last := items[len(items)-1]
	if last.Kind != gui.SessionItemYou || last.BySlk || last.Text != "what changed since?" || last.Note != plainRestartNote {
		t.Errorf("his message: %+v", last)
	}
}

// Lost while slk runs: the work goes onto the line as the host's welcome
// says the session is gone, and the live line shows none.
func TestLost_WhileSlkRunsTheWorkGoesOntoTheLine(t *testing.T) {
	live, fakes, k, liveURL, _ := recordApp(t, newFakeRecords())
	live.follows.cfg.ContinueAfterRestart = true
	welcome(live)
	followAct(t, live, liveURL, gui.ActionStartSession, "f2", k)
	play(t, live, counted(t, "agents", k, "r1")[:15])
	live.Update(ClaudeHostLostMsg{})
	welcome(live) // a new host, which runs nothing
	tr := live.followTranscript(k)
	if len(tr.Work.Tasks) != 0 || tr.Work.Unknown {
		t.Errorf("lost while slk ran: live work %+v", tr.Work)
	}
	v := panelOf(live, k)
	if lost, _ := lostItem(t, v); workNames(lost.Work) != twoAgentsLost {
		t.Errorf("the line of the loss: %+v", lost)
	}
	if len(v.Work) != 0 || v.WorkUnknown {
		t.Errorf("the panel's live line shows %+v, not known %t", v.Work, v.WorkUnknown)
	}
	if len(fakes.resumed) != 1 || !strings.Contains(fakes.resumed[0], "- agent: Review the cache code\n") {
		t.Errorf("slk resumed it with %q", fakes.resumed)
	}
}
