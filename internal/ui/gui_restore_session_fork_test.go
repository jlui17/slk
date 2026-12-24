package ui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// slk gui that restarts on a saved place opens its thread by itself
// (savedPlaceBoot). When that thread had a Claude Code session beside it
// that nobody ended, the page has the session beside it again with
// nothing pressed: what slk kept of its transcript, and its box taking
// his message, which starts it again. Until the claude host answers the
// panel says Connecting; coming back asks the host for nothing and sends
// Slack no read mark.
func TestGUIRestore_TheSessionIsBackBesideTheThreadSlkOpens(t *testing.T) {
	app, marks, _ := savedPlaceBoot(t, true, false)
	pageURL := app.threadPage.server.URL()
	k := pinned.Key{Team: "T1", Channel: "C2", Thread: "100.0"}

	app.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	svc := newFakePinned()
	svc.pins[k] = pinned.Pin{Key: k, PinnedAt: time.Now().Add(-48 * time.Hour)}
	svc.threads[k] = CachedThread{Root: messages.MessageItem{TS: k.Thread, UserID: "U1", Text: "the receipt total is wrong"}, LastRead: k.Thread}
	app.SetPinnedThreadService(svc)
	loadPins(t, app, svc)
	fakes := &followFakes{fail: map[string]error{}}
	app.SetSessionHost(fakeSessionHost{fakes}, testSessionConfig)
	store := newFakeRecords()
	r := lostRecord(k, pinned.StateFollowing, ranWith)
	r.StartedAt, r.StateAt = time.Now().Add(-time.Hour), time.Now().Add(-time.Minute)
	store.recs[k] = r
	kept, err := claudesession.EncodeItems(replayed(t, "plain", k, 10).Items, claudesession.WorkState{}, 7)
	if err != nil {
		t.Fatal(err)
	}
	store.items[k] = kept
	app.SetSessionRecordStore(store)
	runPinned(app, app.readSessionRecords())

	session := func() string {
		app.Update(threadPageNoopMsg{}) // an update feeds the page and commits it
		html, _, _ := app.threadPage.store.Part("session")
		return html
	}
	if !app.threadVisible || app.threadPanel.ThreadTS() != k.Thread {
		t.Fatalf("the thread is not open after the restart: %v %q", app.threadVisible, app.threadPanel.ThreadTS())
	}
	before := session()
	for _, want := range []string{`data-thread="C2/100.0"`, `data-connecting="true"`, `data-placeholder="Connecting to the claude host…"`} {
		if !strings.Contains(before, want) {
			t.Errorf("before the host answered the session part has no %s:\n%s", want, before)
		}
	}

	welcome(app)
	got := session()
	// The count of his prompts goes on from what slk kept: the page tells
	// by it that slk has a message he sent before the restart.
	for _, want := range []string{`data-thread="C2/100.0"`, `data-state="following"`, `data-running="false"`, `data-resumes="true"`, `data-connecting="false"`, `data-prompts="7"`,
		`data-placeholder="Tell it what to do on this computer"`, `data-continues="sonnet/high/plan/folder/on"`, `<div class="sp-card" data-slot="card"></div>`, "Reading the thread first."} {
		if !strings.Contains(got, want) {
			t.Errorf("after the host answered the session part has no %s:\n%s", want, got)
		}
	}
	if calls := fakes.calls(); calls != noHostCalls || len(*marks) != 0 {
		t.Errorf("coming back asked the host %s and sent Slack the marks %v; want nothing", calls, *marks)
	}

	if out := followAct(t, app, pageURL, gui.ActionSendToSession, "s1", k, `"text":"go on","shown":"sonnet/high/plan/folder/on"`); out != "done " {
		t.Fatalf("his message: %q", out)
	}
	if calls := fakes.calls(); !strings.Contains(calls, `"go on" sonnet/high/plan/off`) || !strings.Contains(calls, r.SessionID) {
		t.Errorf("his message did not resume the session: %s", calls)
	}
	if got := session(); !strings.Contains(got, `data-state="session-working"`) || !strings.Contains(got, `data-running="true"`) {
		t.Errorf("after his message the session part does not read working:\n%s", got)
	}
}
