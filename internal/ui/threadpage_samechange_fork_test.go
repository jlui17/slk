package ui

import (
	"bytes"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// The same change once: an action posted again under another id, before
// Slack answered the first, makes no second call. Each case runs twice:
// once posted once, once posted twice, and the calls slk made outside
// itself must be the same.

// postUnanswered is act, with what the action's command answers handed
// back unrun: Slack has not answered it yet.
func (w *parityWorld) postUnanswered(typ string, target gui.Target, args any) (string, []tea.Msg) {
	w.t.Helper()
	w.seq++
	id := fmt.Sprintf("p%d", w.seq)
	b := actionBody(w.t, typ, id, w.app.threadPage.placeCounter(), target, args)
	u, _ := url.Parse(w.url)
	req, _ := http.NewRequest(http.MethodPost, w.url+"action", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+u.Host)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		w.t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		w.t.Fatalf("the page's %s was not taken: %d", typ, resp.StatusCode)
	}
	var got gui.Action
	select {
	case got = <-w.app.threadPage.server.Actions():
	case <-time.After(3 * time.Second):
		w.t.Fatalf("the page's %s never reached slk", typ)
	}
	w.noteType(id, typ)
	return id, w.run(w.update(threadPageActionMsg{act: got}))
}

// answer hands msgs back to slk, and what they answer, to the end.
func (w *parityWorld) answer(msgs []tea.Msg) {
	w.t.Helper()
	for n := 0; len(msgs) > 0; n++ {
		if n > 2000 {
			w.t.Fatalf("never settled: %T", msgs[0])
		}
		m := msgs[0]
		msgs = msgs[1:]
		if _, ok := m.(threadPageReaderMsg); ok {
			continue
		}
		msgs = append(msgs, w.run(w.update(m))...)
	}
}

func TestPageSameChangeOnce(t *testing.T) {
	noToastTimers(t)
	press := func(i int) func(w *parityWorld) (string, gui.Target, any) {
		return func(w *parityWorld) (string, gui.Target, any) {
			m, _ := w.app.pageMessage(onChannelOf("7.0"))
			b := gui.Buttons(m)[i]
			return gui.ActionPress, onChannelOf("7.0"), &gui.Press{Index: i, Block: b.Block, Action: b.Action, Drawn: gui.ButtonsDrawn(m), Confirmed: b.Confirm != nil}
		}
	}
	plain := func(typ string, target gui.Target, args any) func(*parityWorld) (string, gui.Target, any) {
		return func(*parityWorld) (string, gui.Target, any) { return typ, target, args }
	}
	for _, c := range []struct {
		name  string
		setup func(w *parityWorld)
		act   func(w *parityWorld) (string, gui.Target, any)
		again bool // a second post is one the reader meant, and slk makes it
	}{
		{name: "press a button", act: press(0)},
		{name: "press a button that asks first, confirmed", act: press(1)},
		{name: "delete your message", act: plain(gui.ActionDelete, onChannelOf("5.0"), &gui.Delete{})},
		{name: "edit your message", act: plain(gui.ActionEdit, onChannelOf("5.0"), &gui.Edit{Text: "changed"})},
		{name: "open a link in a herdr tab", act: plain(gui.ActionOpenLinkIn, onChannelOf("1.0"), &gui.OpenLinkIn{URL: parityLaunchLink, In: gui.InHerdrTab})},
		{name: "join a mentioned channel", act: plain(gui.ActionOpenMentionedChannel, onChannelOf("6.0"), &gui.OpenMentionedChannel{Channel: "C4", Join: true, Name: "browse-only"})},
		{name: "jump to a channel to join",
			setup: func(w *parityWorld) { w.act(gui.ActionJumpList, theTeam, &struct{}{}) },
			act:   plain(gui.ActionJump, gui.Target{TeamID: "T1", ChannelID: "C4"}, &gui.JumpTo{})},
		{name: "react: added, then taken off", act: plain(gui.ActionReact, onChannelOf("1.0"), &gui.React{Emoji: "tada"}), again: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			calls := func(times int) ([]string, []gui.Outcome) {
				w := parityApp(t, &parityOutside{})
				if c.setup != nil {
					c.setup(w)
				}
				w.out.forget()
				var ids []string
				var held []tea.Msg
				for range times {
					typ, target, args := c.act(w)
					id, msgs := w.postUnanswered(typ, target, args)
					ids = append(ids, id)
					held = append(held, msgs...)
				}
				var outs []gui.Outcome
				for _, id := range ids {
					outs = append(outs, w.outcome(id))
				}
				w.answer(held)
				return w.out.calls(), outs
			}
			once, first := calls(1)
			twice, outs := calls(2)
			if first[0].State != gui.Pending {
				t.Fatalf("posted once it is %v, not waiting for Slack: the case tests nothing", first[0])
			}
			switch {
			case c.again && len(twice) <= len(once):
				t.Errorf("posted twice slk called %q, posted once %q: the second was meant", twice, once)
			case !c.again && !slices.Equal(once, twice):
				t.Errorf("posted twice slk called %q, posted once %q", twice, once)
			case !c.again && (outs[1].State != gui.Refused || outs[1].Reason != sameChangeWaits):
				t.Errorf("the second post's outcome is %+v", outs[1])
			}
		})
	}
}

// A shortcut run posted again before its form opened runs once.
func TestPageShortcutRunOnce(t *testing.T) {
	page, svc, pageURL, _ := shortcutPageApp(t)
	runAll(page, pageHTTPAct(t, page, pageURL, shortcutList("l1")))
	m1 := pageHTTPAct(t, page, pageURL, shortcutRun("r1", "A00000APP01", "10000000000001"))
	m2 := pageHTTPAct(t, page, pageURL, shortcutRun("r2", "A00000APP01", "10000000000001"))
	runAll(page, append(m1, m2...))
	if len(svc.runs) != 1 || !strings.HasPrefix(pageOutcomeOf(t, pageURL, "r2"), "refused ") {
		t.Errorf("%d runs; r1 %q, r2 %q", len(svc.runs), pageOutcomeOf(t, pageURL, "r1"), pageOutcomeOf(t, pageURL, "r2"))
	}
}

// Every action in slk's table makes the same change once, but the ones
// marked again: each row's do is swapped for one that only counts and
// waits for Slack, and the same action reaches slk twice under two ids.
// An action posted again with other arguments, or after the first one's
// answer, still reaches do.
func TestEveryPageActionMakesTheSameChangeOnce(t *testing.T) {
	app, _, _ := pageApp(t, nil)
	saved := pageActions
	t.Cleanup(func() { pageActions = saved })
	pageActions = map[string]pageAction{}
	var again []string
	for typ, h := range saved {
		if h.again {
			again = append(again, typ)
		}
	}
	slices.Sort(again)
	if want := []string{gui.ActionAttach, gui.ActionReact, gui.ActionReply, gui.ActionSend}; !slices.Equal(again, want) {
		t.Errorf("the rows that may come again are %q, want %q", again, want)
	}
	n := 0
	for typ, h := range saved {
		if h.quiet {
			continue
		}
		calls := 0
		row := h
		row.targets = draftTargets // any target passes
		row.do = func(*App, gui.Action) (tea.Cmd, pageOutcome) {
			calls++
			return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: "never"}
		}
		pageActions[typ] = row
		// reaches says whether posting arg reached do.
		reaches := func(arg string) bool {
			n++
			before := calls
			app.reducePageAction(gui.Action{Type: typ, ID: fmt.Sprintf("a%d", n), PlaceCounter: app.threadPage.placeCounter(), Target: gui.Target{TeamID: "T1", ChannelID: "C1"}, Args: &gui.React{Emoji: arg}})
			return calls > before
		}
		reaches("same")
		if again := reaches("same"); again != h.again {
			t.Errorf("%s posted again while the first waits: reached do %v, want %v", typ, again, h.again)
		}
		if !reaches("other") {
			t.Errorf("%s with other arguments did not reach do", typ)
		}
		app.threadPage.outcomes = nil // Slack answered them all
		if !reaches("same") {
			t.Errorf("%s after the answer did not reach do", typ)
		}
	}
}

// A presence row that ignores the minutes is the same change whatever
// minutes a post carries; Snooze custom reads them, so other minutes are
// another change.
func TestPagePresenceChangeIgnoresMinutesARowIgnores(t *testing.T) {
	app, pageURL, calls := presencePageApp(t)
	pageHTTPAct(t, app, pageURL, choose("a1", "T1", "away", "Away", 0))
	pageHTTPAct(t, app, pageURL, choose("a2", "T1", "away", "Away", 30))
	pageHTTPAct(t, app, pageURL, choose("c1", "T1", "snooze-custom", "Snooze custom...", 45))
	pageHTTPAct(t, app, pageURL, choose("c2", "T1", "snooze-custom", "Snooze custom...", 50))
	if len(calls.set) != 3 || pageOutcomeOf(t, pageURL, "a2") != "refused "+sameChangeWaits || pageOutcomeOf(t, pageURL, "c2") != "pending " {
		t.Errorf("%d presence calls; Away again with 30 minutes %q, Snooze custom with 50 %q", len(calls.set), pageOutcomeOf(t, pageURL, "a2"), pageOutcomeOf(t, pageURL, "c2"))
	}
}
