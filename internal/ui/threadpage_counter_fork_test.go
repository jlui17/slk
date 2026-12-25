package ui

import (
	"fmt"
	"maps"
	"slices"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// counterExempt is every row of pageActions that takes any counter, as
// its anyCounter says why.
var counterExempt = []string{gui.ActionAddTheme, gui.ActionCompleteList, gui.ActionDraft, gui.ActionDraftPreview, gui.ActionFoldRulePreview, gui.ActionMoveFoldRule, gui.ActionRemoveFoldRule, gui.ActionRemoveTheme, gui.ActionResetSetting, gui.ActionSaveFoldRule, gui.ActionSetFoldRuleOn, gui.ActionSetSetting, gui.ActionShowPane, gui.ActionUndoFoldRule}

// Every action of the page's names slk's place counter, and slk refuses
// one that names another (an old one, another slk's, or none) at its one
// entry for actions, before any other check: its own code never runs,
// and its outcome says "slk moved; nothing was sent." Only the rows in
// counterExempt take any counter, each with its reason. The target the
// page names here is another workspace's, which every row's target
// check refuses, so a refusal that is not the counter's shows.
func TestEveryPageActionNamesSlksCounter(t *testing.T) {
	var exempt []string
	for _, typ := range slices.Sorted(maps.Keys(pageActions)) {
		if pageActions[typ].anyCounter != "" {
			exempt = append(exempt, typ)
		}
	}
	if !slices.Equal(exempt, counterExempt) {
		t.Errorf("rows that take any counter: %q, want %q", exempt, counterExempt)
	}
	app, _, _ := pageApp(t, nil)
	p := &app.threadPage
	p.placeGen = 7
	present := p.placeCounter()
	wrong := []struct {
		name string
		c    gui.PlaceCounter
	}{
		{"an old one", gui.PlaceCounterAt(6)},
		{"one ahead", gui.PlaceCounterAt(8)},
		{"another slk's", gui.PlaceCounter{Process: "0000000000000000", N: 7}},
		{"none", gui.PlaceCounter{}},
		{"its number, no id", gui.PlaceCounter{N: 7}},
		{"its id, no number", gui.PlaceCounter{Process: present.Process}},
	}
	n := 0
	for _, typ := range slices.Sorted(maps.Keys(pageActions)) {
		row := pageActions[typ]
		ran := 0
		counting := row
		counting.do = func(*App, gui.Action) (tea.Cmd, pageOutcome) {
			ran++
			return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
		}
		pageActions[typ] = counting
		for _, w := range wrong {
			name := w.name
			n++
			id := fmt.Sprintf("c%d", n)
			app.reducePageAction(gui.Action{Type: typ, ID: id, PlaceCounter: w.c, Target: gui.Target{TeamID: "T9", ChannelID: "C9", ThreadTS: "9.0", MessageTS: "9.0"}, Args: &struct{}{}})
			o, kept := keptOutcome(p, id)
			switch {
			case row.anyCounter != "":
				if kept && o.Reason == slkMoved {
					t.Errorf("%s, exempt (%s), refused %s as slk's move", typ, row.anyCounter, name)
				}
			case ran != 0:
				t.Errorf("%s with %s: its own code ran", typ, name)
			case row.quiet && kept:
				t.Errorf("%s with %s: a quiet action kept an outcome %+v", typ, name, o)
			case !row.quiet && (!kept || o.State != gui.Refused || o.Reason != slkMoved):
				t.Errorf("%s with %s: outcome %+v (kept %v), want refused %q", typ, name, o.Outcome, kept, slkMoved)
			}
			ran = 0
		}
		pageActions[typ] = row
		if why := p.refuseOldCounter(gui.Action{Type: typ, PlaceCounter: present}, row); why != "" {
			t.Errorf("%s with slk's present counter: refused %q", typ, why)
		}
	}
}

// keptOutcome is the outcome slk keeps for the page's action id.
func keptOutcome(p *threadPage, id string) (pageOutcome, bool) {
	i := slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.ID == id })
	if i < 0 {
		return pageOutcome{}, false
	}
	return p.outcomes[i], true
}

// A reply the page chose where slk was, before a commit moved slk's
// place, is refused, and Slack hears nothing of it.
func TestPageReplyFromBeforeAMoveSendsNothing(t *testing.T) {
	app, posted, pageURL := pageApp(t, nil)
	old := app.threadPage.placeCounter()
	app.threadPage.placeGen++ // a commit moved slk's place since the page chose
	act := reply("from before the move")
	act.PlaceCounter = old
	pageWriteFor(app, act)
	_, cmd := app.Update(threadPageActionMsg{act: act})
	update(app, drainCmds(cmd))
	if len(*posted) != 0 {
		t.Errorf("Slack was sent %+v", *posted)
	}
	if got := pageOutcomeOf(t, pageURL, "p1"); got != "refused "+slkMoved {
		t.Errorf("outcome %q, want refused %q", got, slkMoved)
	}
}
