package ui

import (
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// The page's features where they meet: a draft the page's box writes and
// the Drafts view, Jump and the box's shared draft, a look report and
// the views, Activity's read marks and the look rule.

// draftsTick runs slk's draft tick twice (the first waits for typing in
// a visible box to stop), running what each saves.
func draftsTick(app *App) {
	now := app.now()
	for range 2 {
		for _, c := range app.syncDrafts(now) {
			app.Update(c())
		}
		now = now.Add(draftTickInterval)
	}
}

// pagePairsDrafts is viewsApp with its drafts loaded and a draft service
// that saves under the id DrPage and records deletes.
func pagePairsDrafts(t *testing.T) (*App, *[]string, string) {
	t.Helper()
	app, _, pageURL := viewsApp(t)
	deletes := &[]string{}
	app.setDraftServiceForTest(core.DraftServiceFuncs{
		Save: func(k core.DraftKey, text string, _ time.Time, _ func() bool) (core.DraftSaveResult, error) {
			return core.DraftSaveResult{Draft: core.Draft{ID: "DrPage", Key: k, Text: text, Updated: app.now()}}, nil
		},
		Delete: func(_, id string) error {
			*deletes = append(*deletes, id)
			return nil
		},
	})
	app.Update(draftsLoadedMsg{teamID: "T1", drafts: listDrafts()})
	return app, deletes, pageURL
}

// A draft written in the page's box is slk's draft: once slk saves it to
// Slack it is a row of the Drafts view on the page, and Enter on that
// row opens its conversation with the text in both boxes.
func TestPagePairs_ADraftFromThePageShowsInDraftsAndOpensFromThere(t *testing.T) {
	app, _, pageURL := pagePairsDrafts(t)
	write(app, chanKey, testPage, 0, "", "the kiosk labels are fixed")
	draftsTick(app)

	showView(app, "drafts")
	if view := pageParts(t, pageURL, "view-drafts"); !strings.Contains(view, `data-key="DrPage"`) || !strings.Contains(view, "the kiosk labels are fixed") {
		t.Fatalf("the Drafts view on the page has no row for the page's draft:\n%s", view)
	}
	act := viewAct(gui.ActionDraftsOpen, &gui.DraftsOpen{Draft: "DrPage"})
	update(app, pageAct(t, app, act))
	if got := pageOutcomeOf(t, pageURL, "v1"); got != "done " {
		t.Fatalf("drafts-open: %q", got)
	}
	if app.view != ViewChannels || app.activeChannelID != "C1" || app.compose.Value() != "the kiosk labels are fixed" {
		t.Errorf("slk shows view %v channel %s, its box %q", app.view, app.activeChannelID, app.compose.Value())
	}
	if box := pageParts(t, pageURL, "channel-box"); !strings.Contains(box, `data-draft="the kiosk labels are fixed"`) {
		t.Errorf("the page's box does not hold the draft:\n%s", box)
	}
}

// Deleting a draft from the Drafts view on the page takes its text out
// of slk's box for that conversation, which is the page's box: back in
// the conversation, both are empty.
func TestPagePairs_DraftsDeleteEmptiesThePagesBox(t *testing.T) {
	app, deletes, pageURL := pagePairsDrafts(t)
	write(app, chanKey, testPage, 0, "", "drop this one")
	draftsTick(app)
	showView(app, "drafts")
	update(app, pageAct(t, app, draftsDelete(app, "DrPage")))
	if !slices.Equal(*deletes, []string{"DrPage"}) {
		t.Fatalf("Slack was asked to delete %v", *deletes)
	}
	if text, _ := app.pageDraftText(chanKey); text != "" {
		t.Errorf("slk's slot for the conversation still holds %q", text)
	}
	app.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel", KeepFocus: true})
	app.Update(threadPageNoopMsg{})
	if box := pageParts(t, pageURL, "channel-box"); !strings.Contains(box, `data-draft=""`) {
		t.Errorf("the page's box still holds a draft:\n%s", box)
	}
}

// A delete from the Drafts view on the page, of the draft of the box the
// terminal is writing in, is refused: it would empty that box under the
// typer. slk's own d works only in normal mode.
func TestPagePairs_DraftsDeleteLeavesTheTerminalsTyping(t *testing.T) {
	app, deletes, pageURL := pagePairsDrafts(t)
	openTestThread(app, "a reply")
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	write(app, threadKey, testPage, 0, "", "saved-earlier")
	draftsTick(app)
	app.Update(DraftsViewActivatedMsg{KeepFocus: true})
	app.Update(threadPageNoopMsg{})
	if app.view != ViewDrafts || !app.threadVisible {
		t.Fatalf("setup: view %v thread %v", app.view, app.threadVisible)
	}
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	app.threadCompose.Focus()
	for _, r := range "+typed-in-terminal" {
		app.Update(tea.KeyPressMsg{Code: r, Text: string(r)})
	}
	before := app.threadCompose.Value()
	if before != "saved-earlier+typed-in-terminal" {
		t.Fatalf("setup: the terminal's box holds %q", before)
	}

	update(app, pageAct(t, app, draftsDelete(app, "DrPage")))
	if app.threadCompose.Value() != before || len(*deletes) != 0 {
		t.Errorf("the terminal's box went from %q to %q; Slack was asked to delete %v", before, app.threadCompose.Value(), *deletes)
	}
	if got, want := pageOutcomeOf(t, pageURL, "v1"), "refused slk is writing a message in the terminal. Send it or press Esc there first."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
}

// Jump to another conversation and back carries the box's text as slk's
// own switch does: what the page typed stays slk's draft for the
// conversation it was typed in, and shows in both boxes on the way back.
func TestPagePairs_JumpCarriesTheSharedDraft(t *testing.T) {
	app, pageURL, _ := jumpApp(t)
	key := core.DraftKey{TeamID: "T1", ChannelID: "C1"}
	app.compose.SetDraftContext("T1", "C1", "")
	write(app, key, testPage, 0, "", "half a thought")
	if app.compose.Value() != "half a thought" {
		t.Fatalf("slk's box holds %q", app.compose.Value())
	}
	update(app, pageAct(t, app, jumpTo("j1", "T1", "C2")))
	if app.activeChannelID != "C2" || app.compose.Value() != "" {
		t.Fatalf("after the jump slk shows %s with %q in its box", app.activeChannelID, app.compose.Value())
	}
	if text, _ := app.pageDraftText(key); text != "half a thought" {
		t.Errorf("the draft for #kiosk-app is %q", text)
	}
	update(app, pageAct(t, app, jumpTo("j2", "T1", "C1")))
	app.Update(threadPageNoopMsg{})
	if app.compose.Value() != "half a thought" {
		t.Errorf("back in #kiosk-app slk's box holds %q", app.compose.Value())
	}
	if box := pageParts(t, pageURL, "channel-box"); !strings.Contains(box, `data-draft="half a thought"`) {
		t.Errorf("the page's box does not hold the draft:\n%s", box)
	}
}

// A look report counts only for the conversation the page draws: while
// slk shows Threads, Drafts or Activity in its place, a report naming
// the conversation (one a page sent just before, or a crafted one) marks
// nothing that arrives there, and Activity's own read marks are what
// they were.
func TestPagePairs_ALookInAViewMarksNothing(t *testing.T) {
	for _, view := range []string{"threads", "drafts", "activity"} {
		t.Run(view, func(t *testing.T) {
			app, calls, _ := lookApp(t)
			app.setDraftServiceForTest(core.DraftServiceFuncs{})
			showView(app, view)
			if app.shownPageView() == nil {
				t.Fatalf("slk does not show %s", view)
			}
			report(t, app, look("p1", "C1/"))
			arriveSeen(t, app, "9.0", false)
			wantMarks(t, calls)
		})
	}
}

// Activity's U and the look rule meet in one workspace and stay apart:
// the page marking an Activity item read calls Slack's activity API
// once, a look report in the Activity view marks no conversation, and
// back in the conversation the look counts again.
func TestPagePairs_ActivityReadAndLooksStayApart(t *testing.T) {
	app, calls, _ := lookApp(t)
	var setReads []string
	app.SetActivityService(core.NewActivityService(core.ActivityServiceFuncs{SetRead: func(_ ids.TeamID, it core.ActivityItem, read bool) core.Msg {
		setReads = append(setReads, it.Key)
		return ActivityReadSetMsg{TeamID: "T1", Key: it.Key, Read: read}
	}}))
	showView(app, "activity")
	report(t, app, look("p1", "C1/"))
	update(app, pageAct(t, app, viewAct(gui.ActionActivityRead, &gui.ActivityRead{Key: "a1", Read: true})))
	arriveSeen(t, app, "9.0", false)
	if !slices.Equal(setReads, []string{"a1"}) {
		t.Errorf("Slack's activity API was asked %v", setReads)
	}
	wantMarks(t, calls)

	// What arrived under Activity staged nothing (withoutCoveredPanes).
	// Entering the conversation, its cache fresh, marks it read to its
	// newest (9.0), as slk's entry does; the look then marks what arrives.
	fns := channelFuncsForTest(app)
	fns.ReadCache = func(ids.ChannelID) []messages.MessageItem {
		return append(channelMessages(), messages.MessageItem{TS: "9.0", UserID: "U2", UserName: "Nadia", Text: "one more"})
	}
	fns.SyncedAt = func(ids.ChannelID) int64 { return time.Now().Unix() }
	setChannelFuncsForTest(app, fns)
	_, entry := app.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel", KeepFocus: true})
	feed(t, app, entry, 0)
	app.Update(threadPageNoopMsg{})
	wantMarks(t, calls, "ch:C1/9.0")
	report(t, app, look("p1", "C1/"))
	arriveSeen(t, app, "10.0", false)
	wantMarks(t, calls, "ch:C1/9.0", "ch:C1/10.0")
}
