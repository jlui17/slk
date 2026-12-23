package ui

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// pinsPageApp is pinsApp's App on C1 #checkout, with the pin's message
// and a newer one loaded, the thread fetcher answering nothing, and the
// page reading it.
func pinsPageApp(t *testing.T) (*App, *fakePinsBookmarks, *string, string) {
	t.Helper()
	a, f, opened := pinsApp(t)
	openChannel(t, a, "C1", "checkout")
	a.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{
		{TS: pinTS, Text: "Rollback steps are here", ReplyCount: 3}, {TS: "1700000900.000000", Text: "newer"},
	}})
	a.setThreadFetcherForTest(func(ids.ChannelID, ids.ThreadTS) core.Msg { return nil })
	calls := installThreadPagePane(t, a)
	pressKey(t, a, keyPress('W'))
	pageURL := calls.opens[0].url
	readThreadPage(t, a, pageURL)
	return a, f, opened, pageURL
}

func pinsList(id string) gui.Action {
	return gui.Action{Type: gui.ActionPinsList, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1"}, Args: &struct{}{}}
}

func pinsOpen(id, list string, i int, key, in string) gui.Action {
	return gui.Action{Type: gui.ActionPinsOpen, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1"},
		Args: &gui.PinsOpen{List: list, Index: i, Key: key, In: in}}
}

// pinsPageAct hands act to the App and settles every list read it
// starts, as the program loop would.
func pinsPageAct(t *testing.T, a *App, act gui.Action) []tea.Msg {
	t.Helper()
	_, cmd := a.Update(pageActionMsg(a, act))
	var out []tea.Msg
	for _, m := range drainCmds(cmd) {
		switch m.(type) {
		case threadPageReaderMsg:
		case pinsBookmarksLoadedMsg:
			_, next := a.Update(m)
			settle(t, a, next)
		default:
			out = append(out, m)
		}
	}
	return out
}

// The page's ask reads both lists as the dialog's open does, one call
// each to Slack, and the pins part lists the dialog's rows: slk's dialog
// never opens and its mode stays.
func TestPagePinsListReadsWhatTheDialogReads(t *testing.T) {
	a, f, _, pageURL := pinsPageApp(t)
	before := len(f.Calls())
	pinsPageAct(t, a, pinsList("p1"))
	if got := f.Calls()[before:]; !slices.Contains(got, "pins C1") || !slices.Contains(got, "bookmarks C1") || len(got) != 2 {
		t.Errorf("Slack calls %v, want pins C1 and bookmarks C1 once each", got)
	}
	if a.mode != ModeNormal || a.pinsBookmarks.model.IsVisible() {
		t.Errorf("mode %v, dialog %v: the page's ask opened slk's dialog", a.mode, a.pinsBookmarks.model.IsVisible())
	}
	part := pageParts(t, pageURL, "pins")
	for _, want := range []string{
		`data-channel="C1" data-name="#checkout"`,
		`data-list="pins" data-state="ready"`, `Pins <span class="pcount">2</span>`,
		`data-key="` + pinTS + `"`, "Rollback steps are here", "In a thread", ">sam<",
		`data-list="bookmarks" data-state="ready"`,
		`data-key="https://wiki.acme.com/runbook" data-href="https://wiki.acme.com/runbook"`,
		`data-key="https://acme.slack.com/archives/C2/p1700000000000100" data-href="" data-app`,
		`data-key="https://acme.slack.com/docs/T1/F07QK2M9HD1" data-href="https://acme.slack.com/docs/T1/F07QK2M9HD1"`,
	} {
		if !strings.Contains(part, want) {
			t.Errorf("the pins part lacks %q:\n%s", want, part)
		}
	}
	if got := pageOutcomeOf(t, pageURL, "p1"); got != "done " {
		t.Errorf("outcome %q, want done", got)
	}
}

// A list Slack refuses says so in the dialog's words, and the next ask
// reads it again.
func TestPagePinsListSaysWhyAListFailed(t *testing.T) {
	a, f, _, pageURL := pinsPageApp(t)
	f.pinsErr = fmt.Errorf("channel_not_found")
	pinsPageAct(t, a, pinsList("p1"))
	part := pageParts(t, pageURL, "pins")
	if !strings.Contains(part, `data-list="pins" data-state="failed"`) || !strings.Contains(part, "Loading failed: channel_not_found. Press r to retry.") {
		t.Errorf("a failed pins read:\n%s", part)
	}
	f.pinsErr = nil
	pinsPageAct(t, a, pinsList("p2"))
	if part := pageParts(t, pageURL, "pins"); !strings.Contains(part, `data-list="pins" data-state="ready"`) {
		t.Errorf("asked again, the pins still read failed:\n%s", part)
	}
}

// pinsOpenState is what opening a row leaves in slk that the dialog's
// Enter and the page's open must agree on.
func pinsOpenState(a *App) string {
	sel, _ := a.messagepane.SelectedMessage()
	reply := ""
	if r := a.threadPanel.SelectedReply(); r != nil {
		reply = r.TS
	}
	return fmt.Sprintf("channel %s thread %v %s selected %s reply %s mode %v dialog %v",
		a.activeChannelID, a.threadVisible, a.threadPanel.ThreadTS(), sel.TS, reply, a.mode, a.pinsBookmarks.model.IsVisible())
}

// settleAll hands every message back to the app as the program loop
// does, the pins reads and the moves alike.
func settleAll(a *App, msgs []tea.Msg) {
	settleMoves(a, msgs)
}

// Opening a row from the page leaves slk where Enter on the same row of
// slk's dialog leaves it: a pin on its message, a pinned reply in its
// thread with the reply selected, a bookmark to a message of this
// workspace in its conversation. slk's focus stays where it was.
func TestPagePinsOpenMatchesTheDialogsEnter(t *testing.T) {
	for _, c := range []struct {
		name  string
		key   rune
		downs int
		list  string
		row   int
		rowID string
		// lands is the message whose conversation's messages end the
		// navigation when they land, "" for a row that ends at once.
		lands string
	}{
		{"a pin", 'p', 0, gui.ListPins, 0, pinTS, ""},
		{"a pinned reply", 'p', 1, gui.ListPins, 1, pinReplyTS, ""},
		{"a bookmark to a message", 'B', 1, gui.ListBookmarks, 1, "https://acme.slack.com/archives/C2/p1700000000000100", "1700000000.000100"},
		{"a bookmark to a channel", 'B', 2, gui.ListBookmarks, 2, "https://acme.slack.com/archives/C2", ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			replies := ThreadRepliesLoadedMsg{ThreadTS: pinThreadTS, Replies: []messages.MessageItem{
				{TS: "1700000450.000000", Text: "first"}, {TS: pinReplyTS, Text: "Root cause: the pool ran dry"},
			}}
			term, _, _, _ := pinsPageApp(t)
			term.focusedPanel = PanelSidebar
			_, cmd := term.Update(keyPress(c.key))
			for _, m := range drainCmds(cmd) { // openDialog, with the page reading
				switch m.(type) {
				case pinsBookmarksLoadedMsg, pinsReadDueMsg, PinCountMsg:
					_, next := term.Update(m)
					settle(t, term, next)
				}
			}
			for range c.downs {
				term.Update(keyPress('j'))
			}
			settleAll(term, pressKey(t, term, keyCode(tea.KeyEnter)))
			settleAll(term, []tea.Msg{replies})

			page, _, _, pageURL := pinsPageApp(t)
			page.focusedPanel = PanelSidebar
			pinsPageAct(t, page, pinsList("p1"))
			settleAll(page, pinsPageAct(t, page, pinsOpen("p2", c.list, c.row, c.rowID, "")))
			settleAll(page, []tea.Msg{replies})

			if c.lands != "" {
				if got := pageOutcomeOf(t, pageURL, "p2"); got != "pending " {
					t.Errorf("outcome %q before the messages land", got)
				}
				if term.pendingLinkNav == nil || page.pendingLinkNav == nil {
					t.Errorf("a navigation ended before the messages landed: the dialog's on %v, the page's on %v", term.pendingLinkNav != nil, page.pendingLinkNav != nil)
				}
				// C2's messages land holding the message: the dialog's
				// navigation and the page's end in that step.
				loaded := MessagesLoadedMsg{ChannelID: "C2", Messages: []messages.MessageItem{{TS: c.lands, UserName: "Nadia", Text: "the plan"}}}
				term.Update(loaded)
				page.Update(loaded)
				if term.pendingLinkNav != nil || page.pendingLinkNav != nil {
					t.Errorf("the messages landed and a navigation goes on: the dialog's %v, the page's %v", term.pendingLinkNav != nil, page.pendingLinkNav != nil)
				}
			}
			if got, want := pinsOpenState(page), pinsOpenState(term); got != want {
				t.Errorf("the page left\n  %s\nthe dialog's Enter\n  %s", got, want)
			}
			if page.focusedPanel != PanelSidebar {
				t.Errorf("the page moved slk's focus to %v", page.focusedPanel)
			}
			if got := pageOutcomeOf(t, pageURL, "p2"); got != "done " {
				t.Errorf("outcome %q, want done", got)
			}
		})
	}
}

// A pin the page opens in the conversation is selected on the page once
// it shows (the landing part), and the page's window of the conversation
// widens to hold it when it is older than the newest 200 slk holds.
func TestPagePinsOpenLandsOnThePin(t *testing.T) {
	a, _, _, pageURL := pinsPageApp(t)
	var msgs []messages.MessageItem
	msgs = append(msgs, messages.MessageItem{TS: pinTS, Text: "Rollback steps are here"})
	for i := range 450 {
		msgs = append(msgs, messages.MessageItem{TS: fmt.Sprintf("1700001%03d.000000", i), Text: "later"})
	}
	a.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: msgs})
	if strings.Contains(pageParts(t, pageURL, "channel"), `id="c-`+pinTS+`"`) {
		t.Fatal("the pin is in the page's first window; the test needs it older")
	}
	pinsPageAct(t, a, pinsList("p1"))
	settleAll(a, pinsPageAct(t, a, pinsOpen("p2", gui.ListPins, 0, pinTS, "")))
	if got := pageParts(t, pageURL, "landing"); !strings.Contains(got, `data-place="T1 C1/" data-ts="`+pinTS+`"`) {
		t.Errorf("landing part %q, want the pin in C1", got)
	}
	if !strings.Contains(pageParts(t, pageURL, "channel"), `id="c-`+pinTS+`"`) {
		t.Error("the page's window of the conversation does not hold the pin it went to")
	}
}

// What slk does not show as the page showed it is refused, and nothing
// moves: a row that changed, a list slk has not read, a conversation slk
// left, O outside herdr, a link slk does not open itself, a busy
// terminal.
func TestPagePinsOpenRefusesAndMovesNothing(t *testing.T) {
	for _, c := range []struct {
		name string
		prep func(a *App)
		act  gui.Action
		why  string
	}{
		{"a row that changed", nil, pinsOpen("x", gui.ListPins, 0, pinReplyTS, ""), "That pin is no longer in the list. Open the pins again."},
		{"a bookmark that changed", nil, pinsOpen("x", gui.ListBookmarks, 1, "https://acme.slack.com/archives/C2", ""), "That bookmark is no longer in the list. Open the bookmarks again."},
		{"a row past the end", nil, pinsOpen("x", gui.ListBookmarks, 9, "https://wiki.acme.com/runbook", ""), "That bookmark is no longer in the list. Open the bookmarks again."},
		{"another conversation", nil, gui.Action{Type: gui.ActionPinsOpen, ID: "x", Target: gui.Target{TeamID: "T1", ChannelID: "C2"}, Args: &gui.PinsOpen{List: gui.ListPins, Key: pinTS}}, "This conversation is no longer open in slk, so nothing was sent."},
		{"another workspace", nil, gui.Action{Type: gui.ActionPinsOpen, ID: "x", Target: gui.Target{TeamID: "T2", ChannelID: "C1"}, Args: &gui.PinsOpen{List: gui.ListPins, Key: pinTS}}, "slk has switched to another workspace, so nothing was sent."},
		{"O outside herdr", nil, pinsOpen("x", gui.ListPins, 0, pinTS, "tab"), "slk is not running in herdr, so it cannot open this in a new tab or pane."},
		{"a link to the web", nil, pinsOpen("x", gui.ListBookmarks, 0, "https://wiki.acme.com/runbook", ""), "slk does not open this link itself, so the page opens it."},
		{"text typed in the terminal", func(a *App) {
			a.SetMode(ModeInsert)
			a.compose.Focus() // insert mode has the cursor in its box
			a.compose.SetValue("half a thought")
		}, pinsOpen("x", gui.ListPins, 1, pinReplyTS, ""), "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"a picker open in the terminal", func(a *App) { a.SetMode(ModeReactionPicker) }, pinsOpen("x", gui.ListPins, 0, pinTS, ""), "slk has a prompt or picker open. Close it there first."},
	} {
		t.Run(c.name, func(t *testing.T) {
			a, _, opened, pageURL := pinsPageApp(t)
			pinsPageAct(t, a, pinsList("p1"))
			if c.prep != nil {
				c.prep(a)
			}
			before, mode, text := pinsOpenState(a), a.mode, a.compose.Value()
			out := pinsPageAct(t, a, c.act)
			if got := pageOutcomeOf(t, pageURL, "x"); got != "refused "+c.why {
				t.Errorf("outcome %q, want refused %q", got, c.why)
			}
			if len(out) != 0 || pinsOpenState(a) != before || a.mode != mode || a.compose.Value() != text || *opened != "" {
				t.Errorf("a refused open did something: %v, %s, browser %q", out, pinsOpenState(a), *opened)
			}
		})
	}
}

// O and Alt+O from the page open the row in a new slk in herdr, as in
// slk's dialog, whatever the terminal is doing: they move nothing here.
func TestPagePinsOpenInHerdr(t *testing.T) {
	a, _, _, pageURL := pinsPageApp(t)
	var got string
	a.SetHerdrTabOpener(func(url, _ string, _ bool) error {
		got = url
		return nil
	})
	pinsPageAct(t, a, pinsList("p1"))
	a.SetMode(ModeInsert)
	a.compose.SetValue("still typing")
	before := pinsOpenState(a)
	settleAll(a, pinsPageAct(t, a, pinsOpen("p2", gui.ListPins, 0, pinTS, "tab")))
	if got != "https://acme.slack.com/archives/C1/p1700000000000100" {
		t.Errorf("herdr tab opened %q, want the pin's permalink", got)
	}
	if pinsOpenState(a) != before || a.compose.Value() != "still typing" {
		t.Errorf("O moved slk: %s", pinsOpenState(a))
	}
	if out := pageOutcomeOf(t, pageURL, "p2"); out != "done " {
		t.Errorf("outcome %q", out)
	}
}

// The pins part follows slk: it empties when slk shows another
// conversation, and a page never asked feeds nothing.
func TestPagePinsPartFollowsSlk(t *testing.T) {
	a, _, _, pageURL := pinsPageApp(t)
	if got := pageParts(t, pageURL, "pins"); strings.Contains(got, "<div") {
		t.Errorf("before any ask the pins part is %q", got)
	}
	pinsPageAct(t, a, pinsList("p1"))
	visitChannel(t, a, "C2", "payments")
	if got := pageParts(t, pageURL, "pins"); got != "" {
		t.Errorf("after slk moved to C2 the pins part still shows C1's:\n%s", got)
	}
}
