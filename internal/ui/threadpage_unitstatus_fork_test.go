package ui

import (
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A pinned thread and its Claude Code session show one status
// (pinned.UnitKind; docs/fork.md, "A thread and its session show one
// status"). The rule is internal/pinned's; here, that the page's row
// follows the session's turns.

// pinnedRowAt is where the pinned part draws k's row: its word's kind
// and the shelf it sits on, "" for the list.
func pinnedRowAt(t *testing.T, a *App, k pinned.Key) (kind, shelf string) {
	t.Helper()
	html, _ := pinnedHTML(a)
	m := regexp.MustCompile(`<div class="pn-row pn-stop" role="button" data-key="` + regexp.QuoteMeta(gui.PinnedKey(k)) + `"[^>]* data-kind="([^"]*)"`).FindStringSubmatchIndex(html)
	if m == nil {
		t.Fatalf("the pinned part has no row for %s:\n%s", k.Thread, html)
	}
	before := html[:m[0]]
	if i := strings.LastIndex(before, `<section class="pn-shelf" data-shelf="`); i >= 0 && !strings.Contains(before[i:], `</section>`) {
		shelf = between(before[i:], `data-shelf="`, `"`)
	}
	return html[m[2]:m[3]], shelf
}

// A turn starting and a turn ending each redraw the thread's row at
// once, through the feed a session's start and stop already use
// (followChanged). The thread is the open one, so its row keeps its
// slot in the list (pinned.Held) and he sees each turn end: it reads
// Working while the session works its turn, and the Slack thread's own
// word between turns and once claude exited.
func TestUnitStatus_ATurnStartingAndEndingRedrawsTheRow(t *testing.T) {
	app, _, k, pageURL, now := followApp(t, true, true)
	if state, reason := postPinned(t, app, pageURL, "o1", gui.ActionOpenPinnedThread, "T1", k, ``); state != "done" {
		t.Fatalf("open: %s %q", state, reason)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	alone := pinnedFacts(t, app, k)
	alone.Session = pinned.Session{}
	quiet := string(pinned.WordOf(alone, *now).Kind)
	var drawn []string
	for _, e := range hostEvents(t, "plain", k) {
		app.Update(ClaudeEventMsg{Event: e})
		kind, shelf := pinnedRowAt(t, app, k)
		want := quiet
		if app.followSession(k).State == pinned.StateWorking {
			want = "working"
		}
		if kind != want || shelf != "" {
			t.Fatalf("session %s: the row reads %q on the shelf %q, want %q in its slot in the list", app.followSession(k).State, kind, shelf, want)
		}
		if len(drawn) == 0 || drawn[len(drawn)-1] != kind {
			drawn = append(drawn, kind)
		}
	}
	// The scenario's two turns, each drawn as it starts and as it ends.
	if got, want := strings.Join(drawn, " "), "working "+quiet+" working "+quiet; got != want {
		t.Errorf("the row was drawn %s, want %s", got, want)
	}
}

// A turn that ends while the thread is not the open one reads "Done" in
// the list, as a thread whose Slack agent finished does, until he opens
// the thread; the next turn reads Working again. Run without the mark
// kept at the turn's end (sessionMoved), the row goes from Working
// straight back to its old word.
func TestUnitStatus_ATurnThatEndedUnseenReadsDoneUntilHeOpensTheThread(t *testing.T) {
	app, _, k, pageURL, now := followApp(t, true, true)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	if open := app.pinnedOpenKey(); open == k {
		t.Fatal("the thread is open before the test opens it")
	}
	var drawn []string
	for _, e := range hostEvents(t, "plain", k) {
		app.Update(ClaudeEventMsg{Event: e})
		kind, shelf := pinnedRowAt(t, app, k)
		if at := kind + "/" + shelf; len(drawn) == 0 || drawn[len(drawn)-1] != at {
			drawn = append(drawn, at)
		}
	}
	if got, want := strings.Join(drawn, " "), "working/working done/ working/working done/"; got != want {
		t.Fatalf("the row was drawn %s, want %s", got, want)
	}
	th := pinnedFacts(t, app, k)
	if s := pinned.SentenceOf(th, *now, pinned.Options{}); s.Word.Text != "Done." || !strings.HasPrefix(s.Text, "Your Claude Code session finished ") {
		t.Errorf("the sentence is %+v", s)
	}
	if html, _ := pinnedHTML(app); !regexp.MustCompile(`data-key="` + regexp.QuoteMeta(gui.PinnedKey(k)) + `"[^>]* data-rank="news"`).MatchString(html) {
		t.Errorf("the Done row does not rank with the rows that have news:\n%s", html)
	}

	if state, reason := postPinned(t, app, pageURL, "o1", gui.ActionOpenPinnedThread, "T1", k, ``); state != "done" {
		t.Fatalf("open: %s %q", state, reason)
	}
	alone := pinnedFacts(t, app, k)
	alone.Session = pinned.Session{}
	if kind, shelf := pinnedRowAt(t, app, k); kind != string(pinned.WordOf(alone, *now).Kind) || shelf != "" {
		t.Errorf("once opened, the row reads %q on the shelf %q, want the Slack thread's own word in the list", kind, shelf)
	}
}

// A session's ask brings a parked thread back, as the question of
// Slack's agent does (pinned.Returns): the snooze or the settle is
// lifted in the store, and the row waits for him among the rows that
// need him. An ask of the replay after the host's welcome, one the
// session made before, lifts nothing. Run without the hook in
// claudeEvent, the thread stays on its shelf while its session waits.
func TestUnitStatus_ASessionsAskBringsAParkedThreadBack(t *testing.T) {
	for _, c := range []struct {
		name, action, fields, shelf string
		replay                      bool
	}{
		{"snoozed", gui.ActionSnoozeThread, `,"until":"1h"`, "snoozed", false},
		{"settled", gui.ActionSettleThread, ``, "settled", false},
		{"snoozed, the ask replayed", gui.ActionSnoozeThread, `,"until":"1h"`, "snoozed", true},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, _, k, pageURL, _ := followApp(t, true, true)
			if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
				t.Fatalf("start: %q", got)
			}
			if state, reason := postPinned(t, app, pageURL, "p1", c.action, "T1", k, c.fields); state != "done" {
				t.Fatalf("%s: %s %q", c.action, state, reason)
			}
			if _, shelf := pinnedRowAt(t, app, k); shelf != c.shelf {
				t.Fatalf("parked, the row is on the shelf %q", shelf)
			}
			events := hostEvents(t, "allow", k)
			asked := false
			for i, e := range events {
				e.N = uint64(i + 1) // the host numbers a run's events
				if c.replay {
					// The host's welcome named the session with every one
					// of these events behind it.
					app.follows.welcomed = []claudesession.HostSession{{Key: sessionKey(k), Run: app.followTranscript(k).Run, N: uint64(len(events))}}
				}
				app.Update(ClaudeEventMsg{Event: e})
				waitPinnedWrites(app)
				if app.followSession(k).State != pinned.StateAsks {
					continue
				}
				asked = true
				kind, shelf := pinnedRowAt(t, app, k)
				stored := app.pinnedThreads.entries[k].pin
				parked := !stored.SnoozeUntil.IsZero() || stored.UntilWoken || !stored.SettledAt.IsZero()
				if c.replay {
					if shelf != c.shelf || !parked {
						t.Fatalf("a replayed ask moved the thread: %q on the shelf %q, stored %+v", kind, shelf, stored)
					}
				} else if kind != "session-waits" || shelf != "" || parked {
					t.Fatalf("while its session asks, the row reads %q on the shelf %q, stored %+v", kind, shelf, stored)
				}
				break
			}
			if !asked {
				t.Fatal("the scenario never asked")
			}
		})
	}
}

// The end of a session's turn is the unit's newest activity
// (pinned.ActivityAt): the row's age and the sentence count from it
// once the turn ended, in the thread he has open as in any other. A
// turn's end that the host replays after its welcome is one this slk
// did not see end, so the thread's own time stands. Run without the
// time kept at the turn's end (sessionMoved), the thread reads as old
// as its newest message minutes after its session finished.
func TestUnitStatus_TheEndOfATurnIsTheUnitsNewestActivity(t *testing.T) {
	for _, replay := range []bool{false, true} {
		app, _, k, pageURL, now := followApp(t, true, true)
		if state, reason := postPinned(t, app, pageURL, "o1", gui.ActionOpenPinnedThread, "T1", k, ``); state != "done" {
			t.Fatalf("open: %s %q", state, reason)
		}
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
			t.Fatalf("start: %q", got)
		}
		alone := pinnedFacts(t, app, k)
		alone.Session = pinned.Session{}
		*now = now.Add(time.Hour) // the turns run an hour after the thread's newest activity
		events := hostEvents(t, "plain", k)
		for i, e := range events {
			e.N = uint64(i + 1)
			if replay {
				app.follows.welcomed = []claudesession.HostSession{{Key: sessionKey(k), Run: app.followTranscript(k).Run, N: uint64(len(events))}}
			}
			app.Update(ClaudeEventMsg{Event: e})
		}
		th := pinnedFacts(t, app, k)
		// The scenario ends with claude's exit: a stopped session keeps
		// the end of its last turn.
		if th.Session.State != pinned.StateStopped {
			t.Fatalf("the scenario left the session %s", th.Session.State)
		}
		sentence := pinned.SentenceOf(th, *now, pinned.Options{})
		if replay {
			if !th.Session.TurnEndAt.IsZero() || !pinned.ActivityAt(th).Equal(pinned.ActivityAt(alone)) || sentence != pinned.SentenceOf(alone, *now, pinned.Options{}) {
				t.Errorf("replayed: the turn's end is %v, activity %v, sentence %+v; want the thread's own %v", th.Session.TurnEndAt, pinned.ActivityAt(th), sentence, pinned.ActivityAt(alone))
			}
			continue
		}
		if !pinned.ActivityAt(th).Equal(*now) || !pinned.ActivityAt(alone).Before(*now) {
			t.Errorf("the unit's activity is %v, want the turn's end %v (the thread's own is %v)", pinned.ActivityAt(th), *now, pinned.ActivityAt(alone))
		}
		// A folded group's header speaks for its member with the newest
		// activity, which it reads from the row: the unit's there too.
		if at := pinnedRowOf(th, pinned.List, *now).ActivityAt; !at.Equal(*now) {
			t.Errorf("the row hands its group's header %v, want the turn's end %v", at, *now)
		}
		if sentence.Word.Text != "" || !strings.HasPrefix(sentence.Text, "Your Claude Code session finished a turn ") {
			t.Errorf("the sentence is %+v", sentence)
		}
		if w, old := pinned.WordOf(th, *now), pinned.WordOf(alone, *now); w.Kind != pinned.KindTime || w.Text == old.Text {
			t.Errorf("the row reads %q, as old as the thread's newest message (%q)", w.Text, old.Text)
		}
	}
}
