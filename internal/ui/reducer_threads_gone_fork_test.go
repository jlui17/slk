package ui

import (
	"slices"
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
)

// A fetch that says Slack has no such thread closes the open thread, as
// the delete's own event does: the thread's first message was deleted
// while slk did not hear of it, and a saved place that names it comes
// back in the conversation with no thread. Nothing is marked read, and
// the place slk records next has no thread. A fetch that failed any
// other way (nil replies) leaves the thread as it is, and one for a
// thread that is no longer the open one changes nothing.
func TestThreadGone_ClosesTheOpenThread(t *testing.T) {
	open := func() (*App, *[]string, *[]string) {
		app, calls := markCapture(t)
		app.activeTeamID, app.activeChannelID = "T1", "C1"
		app.threadPanel.SetThread(messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong"}, nil, "C1", "1.0")
		app.threadVisible = true
		app.focusedPanel = PanelThread
		var places []string
		app.SetPaneStateRecorder(func(teamID, channelID, threadTS string) {
			places = append(places, teamID+"/"+channelID+"/"+threadTS)
		})
		return app, calls, &places
	}

	app, calls, places := open()
	_, cmd := app.Update(ThreadRepliesLoadedMsg{ThreadTS: "1.0", Gone: true})
	feed(t, app, cmd, 0)
	if app.threadVisible || app.focusedPanel != PanelMessages {
		t.Errorf("thread open %v, focus %v after Slack said the thread is gone; want it closed and the conversation in front", app.threadVisible, app.focusedPanel)
	}
	if !slices.Equal(*places, []string{"T1/C1/"}) {
		t.Errorf("recorded places %v, want the conversation with no thread", *places)
	}
	if len(*calls) != 0 || app.pendingThreadMark.ts != "" {
		t.Errorf("marks %v, staged %+v; want none for a thread that is gone", *calls, app.pendingThreadMark)
	}

	app, _, places = open()
	app.Update(ThreadRepliesLoadedMsg{ThreadTS: "1.0"}) // a fetch that failed
	if !app.threadVisible || len(*places) != 0 {
		t.Errorf("a failed fetch closed the thread (%v) or moved the place (%v)", !app.threadVisible, *places)
	}

	app, _, places = open()
	app.Update(ThreadRepliesLoadedMsg{ThreadTS: "9.0", Gone: true}) // another thread's answer
	if !app.threadVisible || len(*places) != 0 {
		t.Errorf("another thread's answer closed the open one (%v) or moved the place (%v)", !app.threadVisible, *places)
	}
}
