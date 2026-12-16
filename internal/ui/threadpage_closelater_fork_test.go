package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// uploadingPageApp is pageApp with a file in the thread's box and an
// upload that answers at once.
func uploadingPageApp(t *testing.T) (*App, string) {
	t.Helper()
	app, _, pageURL := pageApp(t, nil)
	noToastTimers(t)
	app.setUploaderForTest(func(string, string, string, []core.PendingAttachment) tea.Cmd {
		return func() tea.Msg { return UploadResultMsg{} }
	})
	update(app, pageActOnly(t, app, attach("a1", "one.txt", "1", false)))
	return app, pageURL
}

// slackDeletesTheParent is Slack's delete of the open thread's parent
// while slk uploads, then the upload's answers, held: the thread closes
// in a commit of no one's, after the upload's own, from whoever sent the
// file.
func slackDeletesTheParent(t *testing.T, app *App, pageURL string, held []tea.Msg, sender string) {
	t.Helper()
	if !app.threadCompose.Uploading() {
		t.Fatal("set-up: slk is not uploading")
	}
	v, place := app.threadPage.store.Version(), app.threadPage.placeGen
	app.Update(WSMessageDeletedMsg{TeamID: "T1", ChannelID: "C1", TS: "1.0"})
	if !app.threadVisible || !app.threadCloseAfterUpload {
		t.Fatalf("set-up: Slack's delete during the upload: thread open %v, close put off %v", app.threadVisible, app.threadCloseAfterUpload)
	}
	runCaused(app, held)
	if app.threadVisible {
		t.Fatal("the thread is still open after the upload")
	}
	movers := placeMovers(fetchCommits(t, pageURL, v).Commits, place)
	if len(movers) == 0 {
		t.Fatal("no commit moved slk's place")
	}
	for _, m := range movers {
		if !strings.HasSuffix(m, `:""`) {
			t.Errorf("the close Slack's delete asked for moved slk's place in %s, sent by %s: want no one's", m, sender)
		}
	}
}

// A reply with a file from the page: while slk uploads it, Slack deletes
// the thread's parent. The close slk puts off to the upload's end is not
// the reply's.
func TestSlacksDeleteDuringThePagesUploadClosesAsNoOnes(t *testing.T) {
	app, pageURL := uploadingPageApp(t)
	act := reply("the receipts")
	replyArgs(&act).Files = []gui.BoxFile{{Name: "one.txt", Size: 1}}
	slackDeletesTheParent(t, app, pageURL, heldAnswers(app, act), "the page's reply")
	if got := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(got, "done") {
		t.Errorf("the reply's outcome %q, want done", got)
	}
}

// The same file sent with Enter in slk's box: the close is not the
// terminal's.
func TestSlacksDeleteDuringTheTerminalsUploadClosesAsNoOnes(t *testing.T) {
	app, pageURL := uploadingPageApp(t)
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	_ = app.threadCompose.Focus()
	app.threadCompose.SetValue("the receipts")
	_, cmd := app.Update(keyCode(tea.KeyEnter))
	slackDeletesTheParent(t, app, pageURL, drainCaused(cmd), "Enter in the terminal")
}

// The close put off waits for no one's update only while a page reads;
// with no page, the upload's answer closes the thread, as upstream has
// it.
func TestSlacksDeleteDuringAnUploadWithNoPageClosesInTheUploadsAnswer(t *testing.T) {
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	openTestThread(app, "looking")
	app.threadCompose.SetUploading(true)
	app.Update(WSMessageDeletedMsg{TeamID: "T1", ChannelID: app.threadPanel.ChannelID(), TS: app.threadPanel.ThreadTS()})
	if !app.threadVisible || !app.threadCloseAfterUpload {
		t.Fatalf("set-up: thread open %v, close put off %v", app.threadVisible, app.threadCloseAfterUpload)
	}
	app.Update(UploadResultMsg{})
	if app.threadVisible {
		t.Error("the upload's answer left the thread open")
	}
}
