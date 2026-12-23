package ui

import (
	"testing"

	"github.com/gammons/slk/internal/core"
)

// goneDraftApp is an App that shows T1/C1 with Slack's draft "one" of
// it in the box, as a list of the drafts put it there.
func goneDraftApp(t *testing.T) (*App, *[]draftCall) {
	t.Helper()
	a, calls, _ := draftSyncApp(t, nil)
	a.Update(draftsLoadedMsg{teamID: "T1", drafts: []core.Draft{{ID: "Dr1", Key: core.DraftKey{TeamID: "T1", ChannelID: "C1"}, Text: "one"}}})
	if a.compose.Value() != "one" {
		t.Fatalf("the box on screen holds %q after the list, want Slack's draft", a.compose.Value())
	}
	return a, calls
}

// The draft was sent or deleted somewhere else: the next list does not
// show it, and the text leaves the box on screen. Enter there would
// send it a second time.
func TestDraftsLoaded_GoneDraftLeavesTheBoxOnScreen(t *testing.T) {
	a, calls := goneDraftApp(t)
	a.Update(draftsLoadedMsg{teamID: "T1"})
	if a.compose.Value() != "" {
		t.Errorf("the box on screen holds %q once Slack lists no draft of it, want it empty", a.compose.Value())
	}
	tick(t, a)
	tick(t, a)
	if len(*calls) != 0 {
		t.Errorf("slk called Slack about a draft that was already gone: %s", ops(*calls))
	}
}

func TestDraftsLoaded_GoneDraftStaysInTheBoxHeTypesIn(t *testing.T) {
	a, _ := goneDraftApp(t)
	a.SetMode(ModeInsert)
	a.Update(draftsLoadedMsg{teamID: "T1"})
	if a.compose.Value() != "one" {
		t.Errorf("the box he types in holds %q once Slack lists no draft of it, want it left alone", a.compose.Value())
	}
}

func TestDraftsLoaded_GoneDraftHeTypedOnStays(t *testing.T) {
	a, _ := goneDraftApp(t)
	a.compose.SetValue("one more")
	a.Update(draftsLoadedMsg{teamID: "T1"})
	if a.compose.Value() != "one more" {
		t.Errorf("the box holds %q, want what he typed since kept", a.compose.Value())
	}
}

// While he edits a message in the box, the draft is put aside: the
// draft put aside goes, and the edit's text stays.
func TestDraftsLoaded_GoneDraftPutAsideForAnEditGoes(t *testing.T) {
	a, _ := goneDraftApp(t)
	a.editing.Begin("C1", "1.0", PanelMessages, a.compose.Value())
	a.compose.SetValue("text of a sent message")
	a.SetMode(ModeInsert)
	a.Update(draftsLoadedMsg{teamID: "T1"})
	if a.compose.Value() != "text of a sent message" {
		t.Errorf("the edit's text is %q, want it left alone", a.compose.Value())
	}
	if a.editing.StashedDraft() != "" {
		t.Errorf("the draft put aside is %q once Slack lists no draft of it, want it gone", a.editing.StashedDraft())
	}
}
