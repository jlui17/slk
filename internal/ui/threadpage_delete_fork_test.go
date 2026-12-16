package ui

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

func deleteOf(id, ts string) gui.Action {
	return onMessage(gui.ActionDelete, id, ts, &gui.Delete{})
}

// A delete from the page calls slk's delete with the message the page
// names, opens no prompt in the terminal, and stays pending until Slack's
// echo of the delete takes the message off the page.
func TestPageDelete_DeletesThroughSlksDelete(t *testing.T) {
	app, calls, pageURL := ownPageApp(t, nil)
	app.threadCompose.SetValue("half typed")
	before := terminalOf(app)
	update(app, pageAct(t, app, deleteOf("d1", "3.0")))
	if want := (messageCall{"delete", "C1", "3.0", ""}); len(*calls) != 1 || (*calls)[0] != want {
		t.Fatalf("called %+v, want [%+v]", *calls, want)
	}
	if app.mode == ModeConfirm || app.confirmPrompt.IsVisible() {
		t.Errorf("the page's delete opened slk's prompt")
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}
	if o := pageOutcomeOf(t, pageURL, "d1"); o != "pending " {
		t.Errorf("before the echo: %q, want pending", o)
	}
	app.Update(WSMessageDeletedMsg{TeamID: "T1", ChannelID: "C1", TS: "3.0"})
	if o := pageOutcomeOf(t, pageURL, "d1"); o != "done " {
		t.Errorf("after the echo: %q, want done", o)
	}
	if page := fetchPart(t, pageURL, "thread"); strings.Contains(page, `id="m-3.0"`) {
		t.Errorf("the deleted message is still on the page:\n%s", page)
	}
	if gone := fetchPart(t, pageURL, "gone"); gone != `<div></div>` {
		t.Errorf("a deleted reply says the thread is gone: %q", gone)
	}
}

// A delete Slack refuses ends as failed, with Slack's reason in words,
// and the message stays.
func TestPageDelete_FailureSaysWhy(t *testing.T) {
	app, _, pageURL := ownPageApp(t, func(c messageCall) tea.Msg {
		return MessageDeletedMsg{ChannelID: c.channel, TS: c.ts, Err: errors.New("cant_delete_message")}
	})
	update(app, pageAct(t, app, deleteOf("d1", "3.0")))
	if o := pageOutcomeOf(t, pageURL, "d1"); o != "failed Slack did not delete the message (cant_delete_message)." {
		t.Errorf("outcome %q", o)
	}
	if page := fetchPart(t, pageURL, "thread"); !strings.Contains(page, `id="m-3.0"`) {
		t.Errorf("the message left the page")
	}
}

// Deleting the thread's first message deletes the thread: slk closes it,
// and the page says the thread was deleted in place of "No thread is
// open" until slk opens another thread.
func TestPageDelete_FirstMessageLeavesAGoneThread(t *testing.T) {
	app, calls, pageURL := ownPageApp(t, nil)
	parent := app.threadPanel.ParentMsg()
	parent.UserID = "U1"
	app.threadPanel.SetThread(parent, app.threadPanel.Replies(), "C1", "1.0")
	update(app, pageAct(t, app, deleteOf("d1", "1.0")))
	if len(*calls) != 1 || (*calls)[0].ts != "1.0" {
		t.Fatalf("called %+v", *calls)
	}
	if gone := fetchPart(t, pageURL, "gone"); gone != `<div></div>` {
		t.Errorf("gone before Slack's echo: %q", gone)
	}
	app.Update(WSMessageDeletedMsg{TeamID: "T1", ChannelID: "C1", TS: "1.0"})
	if app.threadVisible {
		t.Fatal("slk kept the thread open")
	}
	if page := fetchPart(t, pageURL, "thread"); !strings.Contains(page, `data-thread=""`) {
		t.Errorf("the page still shows the thread:\n%s", page)
	}
	if gone := fetchPart(t, pageURL, "gone"); !strings.Contains(gone, "This thread was deleted.") {
		t.Errorf("the page does not say the thread was deleted: %q", gone)
	}
	// A reload still says so.
	readThreadPage(t, app, pageURL)
	if gone := fetchPart(t, pageURL, "gone"); !strings.Contains(gone, "This thread was deleted.") {
		t.Errorf("after a reload: %q", gone)
	}
	app.threadPanel.SetThread(messages.MessageItem{TS: "7.0", UserName: "Nadia", Text: "another thread"}, nil, "C1", "7.0")
	app.threadVisible = true
	app.Update(threadPageNoopMsg{})
	if gone := fetchPart(t, pageURL, "gone"); gone != `<div></div>` {
		t.Errorf("another thread open, the page still says gone: %q", gone)
	}
}

// The echo of a delete in another workspace, or of a thread the page no
// longer shows, says nothing about the page's thread.
func TestPageDelete_OnlyTheShownThreadGoes(t *testing.T) {
	for name, msg := range map[string]WSMessageDeletedMsg{
		"another workspace": {TeamID: "T2", ChannelID: "C1", TS: "1.0"},
		"another channel":   {TeamID: "T1", ChannelID: "C9", TS: "1.0"},
		"a reply":           {TeamID: "T1", ChannelID: "C1", TS: "2.0"},
	} {
		t.Run(name, func(t *testing.T) {
			app, _, pageURL := ownPageApp(t, nil)
			app.Update(msg)
			if gone := fetchPart(t, pageURL, "gone"); gone != `<div></div>` {
				t.Errorf("gone: %q", gone)
			}
		})
	}
}

// The page's confirmed delete runs D's: the same call to Slack as D,
// then y, in slk's prompt.
func TestPageDeleteMatchesTheDKey(t *testing.T) {
	run := func(viaPage bool) []messageCall {
		app, calls, _ := ownPageApp(t, nil)
		if viaPage {
			update(app, pageAct(t, app, onMessage(gui.ActionDelete, "d1", "3.0", &gui.Delete{})))
		} else {
			app.threadPanel.SelectByTS("3.0")
			pressKey(t, app, keyPress('D'))
			if app.mode != ModeConfirm {
				t.Fatalf("D opened no prompt")
			}
			pressKey(t, app, keyPress('y')) // runs the prompt's DeleteMessageMsg

		}
		return *calls
	}
	key, page := run(false), run(true)
	if len(key) != 1 || !reflect.DeepEqual(page, key) {
		t.Errorf("page %+v, D %+v; want one and the same call", page, key)
	}
}
