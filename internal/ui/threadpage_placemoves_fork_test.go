package ui

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/gui"
)

// An action not marked moves never changes slk's place (pagePlace):
// every row of the parity table is done on the page with real
// arguments, every action is posted bare, and a send and a reply are
// sent with slash commands and with text that only looks like one; each
// step that moved the place must be authored by a request sent as one
// that may move it (pageActionMoves). The marked actions no step here
// moved, and the actions no row posts with real arguments, are logged.
func TestPageActionsNotMarkedMovesLeaveThePlace(t *testing.T) {
	noToastTimers(t)
	moved, posted := map[string]bool{}, map[string]bool{}
	check := func(t *testing.T, w *parityWorld) {
		t.Helper()
		for _, s := range w.steps {
			if !s.moved {
				continue
			}
			typ, ok := w.types[s.by]
			if !ok {
				t.Errorf("slk's place moved in %s, by %q, which is no request of the page's", s.msg, s.by)
				continue
			}
			moved[typ] = true
			if !s.mayMove {
				t.Errorf("%s (%s), not sent as one that may move, moved slk's place in %s", typ, s.by, s.msg)
			}
		}
	}
	for _, group := range parityTable() {
		for _, r := range group.rows {
			t.Run(group.name+"/"+r.name, func(t *testing.T) {
				w := parityApp(t, &parityOutside{fail: r.fail})
				if r.setup != nil {
					r.setup(w)
				}
				w.steps, w.types = nil, nil
				r.page(w)
				check(t, w)
				settlesWhereItMoves(t, w)
				for _, typ := range w.types {
					posted[typ] = true
				}
			})
		}
	}
	for _, typ := range slices.Sorted(maps.Keys(pageActions)) {
		if typ == gui.ActionAttach {
			continue // a file comes only by upload: the page's door refuses a bare one
		}
		t.Run("bare/"+typ, func(t *testing.T) {
			w := parityApp(t, &parityOutside{})
			w.otherLists()
			w.steps = nil
			_, answers := w.postUnanswered(typ, bareTarget(pageActions[typ].targets), &struct{}{})
			w.answer(answers)
			check(t, w)
		})
	}
	for _, text := range []string{"/open #random", "/join #random", "/msg @Nadia got a minute?", "/dm @Nadia", "/deploy now", "/away", "/usr/bin is where it lives", " /open #random", "//open #random"} {
		for _, thread := range []bool{false, true} {
			t.Run(fmt.Sprintf("slash/%q thread %v", text, thread), func(t *testing.T) {
				w := parityApp(t, &parityOutside{})
				w.steps, w.types = nil, nil
				var id string
				if thread {
					w.write(theThread, text)
					id = w.act(gui.ActionReply, theThread, &gui.Reply{Text: text})
				} else {
					w.write(theChannel, text)
					id = w.act(gui.ActionSend, theChannel, &gui.ChannelMessage{Text: text})
				}
				check(t, w)
				settlesWhereItMoves(t, w)
				// A /msg and a /dm open Nadia's direct message, D2, as
				// Slack answers the open, and settle done there.
				if strings.HasPrefix(text, "/msg ") || strings.HasPrefix(text, "/dm ") {
					moved := slices.ContainsFunc(w.steps, func(s parityStep) bool { return s.moved && s.by == id })
					if o := w.outcome(id); !moved || w.app.activeChannelID != "D2" || o.State != gui.Done {
						t.Errorf("moved %v, in %s, outcome %s %q; want a move to D2, done", moved, w.app.activeChannelID, o.State, o.Reason)
					}
				}
			})
		}
	}
	var unmoved, unposted []string
	for _, typ := range slices.Sorted(maps.Keys(pageActions)) {
		if pageActions[typ].moves && !moved[typ] {
			unmoved = append(unmoved, typ)
		}
		if !posted[typ] {
			unposted = append(unposted, typ)
		}
	}
	t.Logf("marked moves, moved nowhere here: %q", unmoved)
	t.Logf("posted bare only, never with real arguments: %q", unposted)
}

// settlesWhereItMoves holds each of the page's actions that moved slk's
// place to settle in the step of its last move, so the page sees its
// outcome with the move that ends it: an action whose switch lands in a
// later step, or whose link's navigation ends later still, stays pending
// until then (landsLater, settleNavLanded).
func settlesWhereItMoves(t *testing.T, w *parityWorld) {
	t.Helper()
	moved, settled := map[string]int{}, map[string]int{}
	for i, s := range w.steps {
		if s.moved {
			moved[s.by] = i
		}
		for _, o := range s.settled {
			id := strings.Fields(o)[0]
			if _, ok := settled[id]; !ok {
				settled[id] = i
			}
		}
	}
	for id, at := range moved {
		typ, ok := w.types[id]
		if !ok {
			continue
		}
		if got, ok := settled[id]; !ok || got != at {
			t.Errorf("%s (%s) moved slk's place in step %d (%s) but settled in step %d (found %v)", typ, id, at, w.steps[at].msg, got, ok)
		}
	}
}

// A /msg whose open Slack never answers moves slk's place in its own
// step, as the open is then in flight, and waits: the page's outcome
// stays pending, and the terminal's /msg waits alike, with no switch and
// no toast on either side. slk sets no bound on the open (its HTTP
// client has no timeout); this holds what the reader sees until one is
// decided.
func TestPageMsgWhoseOpenSlackNeverAnswersStaysPending(t *testing.T) {
	noToastTimers(t)
	const text = "/msg @Nadia got a minute?"
	never := map[string]string{"conversations.open": "Slack never answers"}
	k := parityApp(t, &parityOutside{fail: never})
	p := parityApp(t, &parityOutside{fail: never})
	k.writeIn(false, text)
	k.key(kEnter)
	p.write(theChannel, text)
	p.steps, p.types = nil, nil
	id := p.act(gui.ActionSend, theChannel, &gui.ChannelMessage{Text: text})

	if !slices.ContainsFunc(p.steps, func(s parityStep) bool { return s.moved && s.by == id }) {
		t.Errorf("the send did not move slk's place: the open in flight is not in it")
	}
	if o := p.outcome(id); o.State != gui.Pending || o.Reason != "" {
		t.Errorf("outcome %s %q, want pending with no words", o.State, o.Reason)
	}
	for _, w := range []struct {
		side string
		w    *parityWorld
	}{{"the key", k}, {"the page", p}} {
		a := w.w.app
		if !a.openingConversation() || a.activeChannelID != "C1" || a.statusbar.Toast() != "" {
			t.Errorf("%s: opening %v, in %s, toast %q; want the open waiting in C1, no toast", w.side, a.openingConversation(), a.activeChannelID, a.statusbar.Toast())
		}
	}
}
