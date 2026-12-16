package ui

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/apphome"
	"github.com/gammons/slk/internal/ui/messages"
)

// homeWithLink is Colony's Home with its link button (open_review)
// pointed at link.
func homeWithLink(t *testing.T, link string) []byte {
	t.Helper()
	var v map[string]any
	if err := json.Unmarshal(colonyHomeView(t), &v); err != nil {
		t.Fatal(err)
	}
	b := v["blocks"].([]any)[3].(map[string]any)
	b["accessory"].(map[string]any)["url"] = link
	raw, _ := json.Marshal(v)
	return raw
}

// homeLinkStop is the Home's link button as the page draws it.
func homeLinkStop(t *testing.T, a *App) (string, apphome.PageStop) {
	t.Helper()
	view, bs := a.appHome.model.Page()
	for _, b := range bs {
		for _, s := range b.Stops {
			if s.ActionID == "open_review" {
				return view, s
			}
		}
	}
	t.Fatal("the Home has no link button")
	return "", apphome.PageStop{}
}

// A press of a link button on an app's Home from the page opens the link
// as Enter does in the terminal. A permalink into a parent with replies
// in this workspace moves slk's place in the press's own update (the
// navigation it sets up), the conversation switch and the thread, all
// under the press's id, and the press settles done in the last. A link
// into another workspace opens in the browser, as Enter's does: slk does
// not move, and the press settles done when Slack has taken the click.
func TestPageHomeLinkButtonMovesAsThePress(t *testing.T) {
	noToastTimers(t)
	old := parityHistory["C2"]
	parityHistory["C2"] = append(append([]messages.MessageItem(nil), old...), messages.MessageItem{TS: "1700000000.000300", UserID: "U9", UserName: "Nadia", Text: "release notes", ReplyCount: 2})
	t.Cleanup(func() { parityHistory["C2"] = old })

	press := func(t *testing.T, link string) (*parityWorld, string, []int, int) {
		t.Helper()
		w := parityApp(t, &parityOutside{})
		w.app.SetAppHomeService(parityHome{o: w.out, view: homeWithLink(t, link)})
		w.drain(func() tea.Msg { return ChannelSelectedMsg{ID: "D5", Name: "Pilot", Type: "app"} })
		w.app.focusedPanel = PanelMessages
		view, s := homeLinkStop(t, w.app)
		if s.URL != link {
			t.Fatalf("set-up: the button links to %q, want %q", s.URL, link)
		}
		w.steps = nil
		id := w.act(gui.ActionAppHomePress, theHomeDM, &gui.AppHomePress{View: view, Block: s.BlockID, Action: s.ActionID, Drawn: s.Drawn})
		settledAt, moves := -1, []int{}
		for i, st := range w.steps {
			for _, o := range st.settled {
				if strings.HasPrefix(o, id+" ") && settledAt < 0 {
					settledAt = i
				}
			}
			if st.moved {
				if st.by != id {
					t.Errorf("step %d (%s) moved slk's place by %q, want %s", i, st.msg, st.by, id)
				}
				moves = append(moves, i)
			}
		}
		if settledAt < 0 {
			t.Fatalf("%s never settled", id)
		}
		if st := w.steps[settledAt]; !slices.Contains(st.settled, id+" done") {
			t.Errorf("%s settled %q, want done", id, st.settled)
		}
		return w, id, moves, settledAt
	}

	t.Run("a permalink in this workspace", func(t *testing.T) {
		w, id, moves, settledAt := press(t, "https://acme.slack.com/archives/C2/p1700000000000300")
		if w.app.activeChannelID != "C2" || !w.app.threadVisible || w.app.threadPanel.ThreadTS() != "1700000000.000300" {
			t.Errorf("slk is in %s, thread %v %s; want the parent's thread open in C2", w.app.activeChannelID, w.app.threadVisible, w.app.threadPanel.ThreadTS())
		}
		if len(moves) < 3 || settledAt != moves[len(moves)-1] {
			t.Errorf("%s moved slk's place in steps %v and settled in step %d; want three moves or more, settled with the last", id, moves, settledAt)
		}
	})

	t.Run("a permalink in another workspace", func(t *testing.T) {
		link := "https://birch.slack.com/archives/C9/p1700000000000300"
		w, id, moves, _ := press(t, link)
		if len(moves) != 0 {
			t.Errorf("%s moved slk's place in steps %v, want none", id, moves)
		}
		if w.app.view != ViewAppHome || w.app.activeChannelID != "D5" {
			t.Errorf("slk shows view %v of %s, want the Home of D5", w.app.view, w.app.activeChannelID)
		}
		if !slices.Contains(w.out.calls(), "browser "+link) {
			t.Errorf("slk's calls %q, want the link opened in the browser", w.out.calls())
		}
	})
}
