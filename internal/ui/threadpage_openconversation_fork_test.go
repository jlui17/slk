package ui

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

func openConversation(id, team, channel string) gui.Action {
	return gui.Action{Type: gui.ActionOpenConversation, ID: id, Target: gui.Target{TeamID: team, ChannelID: channel}, Args: &gui.OpenConversation{}}
}

// Opening a conversation from the page selects it in slk through the
// sidebar's own message, in the step that checked the terminal was not
// busy: the channel slk shows changes, the open thread closes as a
// switch from the sidebar closes it, slk's sidebar cursor goes to the
// row, and slk's mode and focus stay where they were.
func TestPageOpenConversation_SelectsItInSlk(t *testing.T) {
	app, pageURL := listApp(t, &listReads{state: map[string]core.ReadState{}}, listItems...)
	app.focusedPanel = PanelMessages
	msgs := pageAct(t, app, openConversation("o1", "T1", "D1"))
	if app.activeChannelID != "D1" || app.threadVisible || app.mode != ModeNormal || app.focusedPanel != PanelMessages || app.sidebar.SelectedID() != "D1" {
		t.Errorf("in the action's step: active %q, thread open %v, mode %v, focus %v, sidebar on %q", app.activeChannelID, app.threadVisible, app.mode, app.focusedPanel, app.sidebar.SelectedID())
	}
	for _, m := range msgs {
		if _, ok := m.(ChannelSelectedMsg); ok {
			t.Errorf("the switch was left for a later step: %+v", m)
		}
	}
	update(app, msgs)
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "done " {
		t.Errorf("outcome %q", got)
	}
	if html, _ := pageListHTML(t, app); !strings.Contains(html, `data-id="D1" aria-current="page"`) {
		t.Errorf("the list's open row did not follow slk:\n%s", html)
	}
}

// A click on a row of the page's list shows that conversation on the
// page, the whole way through slk: the list's open row, the channel
// column's header, its messages once slk's fetch lands, and its box all
// name the conversation clicked, and the thread column empties.
func TestPageOpenConversation_ThePageShowsIt(t *testing.T) {
	app, pageURL := listApp(t, &listReads{state: map[string]core.ReadState{}}, listItems...)
	app.focusedPanel = PanelMessages
	update(app, pageAct(t, app, openConversation("o1", "T1", "C2")))
	app.Update(MessagesLoadedMsg{ChannelID: "C2", Messages: []messages.MessageItem{
		{TS: "4.0", UserID: "U2", UserName: "Owen", Text: "checklist is ready"},
	}})
	if html, _ := pageListHTML(t, app); !strings.Contains(html, `data-id="C2" aria-current="page"`) {
		t.Errorf("the list's open row is not C2:\n%s", html)
	}
	page := pageParts(t, pageURL, "channel-head", "channel", "channel-box", "thread")
	for _, want := range []string{
		`data-title="#launch-checklist"`,
		`data-thread="C2/"`,
		`id="c-4.0"`,
		"checklist is ready",
		`<div data-team="T1" data-thread="C2/"`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the page lacks %s:\n%s", want, page)
		}
	}
	if strings.Contains(page, "looking") {
		t.Errorf("the page still shows the thread that was open:\n%s", page)
	}
}

// A conversation slk does not have in the workspace the page names, or
// a workspace slk has left, is refused with a reason, and slk selects
// nothing.
func TestPageOpenConversation_RefusesWhatSlkDoesNotHave(t *testing.T) {
	for _, c := range []struct{ team, channel, why string }{
		{"T2", "D1", "slk has switched to another workspace, so nothing was opened."},
		{"T1", "C404", "slk has no such conversation in this workspace, so nothing was opened."},
		{"T1", "", "slk has no such conversation in this workspace, so nothing was opened."},
	} {
		t.Run(c.team+"/"+c.channel, func(t *testing.T) {
			app, pageURL := listApp(t, &listReads{state: map[string]core.ReadState{}}, listItems...)
			cursor := app.sidebar.SelectedID()
			msgs := pageAct(t, app, openConversation("o1", c.team, c.channel))
			if len(msgs) != 0 {
				t.Errorf("a refused open sent %v", msgs)
			}
			if app.activeChannelID != "C1" || !app.threadVisible || app.sidebar.SelectedID() != cursor {
				t.Errorf("slk moved: active %q, thread open %v, sidebar on %q", app.activeChannelID, app.threadVisible, app.sidebar.SelectedID())
			}
			if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
		})
	}
}

// While slk is writing a message in the terminal, or has a picker or a
// prompt open there, the page opens nothing: the mode, the focus and the
// text typed in the terminal stay as they were.
func TestPageOpenConversation_LeavesTheTerminalAlone(t *testing.T) {
	for _, c := range []struct {
		name  string
		setup func(*App)
		why   string
	}{
		{"writing", func(a *App) {
			a.focusedPanel = PanelMessages
			a.SetMode(ModeInsert)
			a.compose.Focus() // insert mode has the cursor in its box
			a.compose.SetValue("half a thought")
		}, "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"picker", func(a *App) { a.SetMode(ModeChannelFinder) }, "slk has a prompt or picker open. Close it there first."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL := listApp(t, &listReads{state: map[string]core.ReadState{}}, listItems...)
			c.setup(app)
			mode, focus, text := app.mode, app.focusedPanel, app.compose.Value()
			msgs := pageAct(t, app, openConversation("o1", "T1", "D1"))
			if len(msgs) != 0 || app.activeChannelID != "C1" {
				t.Errorf("slk opened it: %v, active %q", msgs, app.activeChannelID)
			}
			if app.mode != mode || app.focusedPanel != focus || app.compose.Value() != text {
				t.Errorf("mode %v focus %v text %q, want %v %v %q", app.mode, app.focusedPanel, app.compose.Value(), mode, focus, text)
			}
			if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
		})
	}
}

// The page's open and Enter on the same row in slk's sidebar (with
// enter_keeps_focus, which the page always keeps) send the same
// conversation through the same message and leave slk the same.
func TestPageOpenConversationMatchesTheEnterKey(t *testing.T) {
	for _, id := range []string{"C2", "D1", "G1", "A1"} {
		t.Run(id, func(t *testing.T) {
			reads := &listReads{state: map[string]core.ReadState{}}
			byKey, _ := listApp(t, reads, listItems...)
			byPage, _ := listApp(t, reads, listItems...)
			for _, a := range []*App{byKey, byPage} {
				a.enterKeepsFocus = true
				a.focusedPanel = PanelSidebar
				a.sidebar.ToggleCollapse("Apps")
				a.sidebar.ToggleCollapse("Channels")
			}
			byKey.sidebar.SelectByID(id)
			keyMsgs := drainCmds(byKey.handleEnter())
			if len(keyMsgs) != 1 {
				t.Fatalf("Enter sent %v", keyMsgs)
			}
			k := keyMsgs[0].(ChannelSelectedMsg)
			if !k.KeepFocus {
				t.Fatalf("Enter under enter_keeps_focus sent %+v", k)
			}
			update(byKey, keyMsgs)
			update(byPage, pageAct(t, byPage, openConversation("o1", "T1", id)))
			state := func(a *App) string {
				return fmt.Sprintf("active %s thread %v mode %v focus %v sidebar %s view %v",
					a.activeChannelID, a.threadVisible, a.mode, a.focusedPanel, a.sidebar.SelectedID(), a.view)
			}
			if state(byKey) != state(byPage) {
				t.Errorf("Enter left %s\nthe page left %s", state(byKey), state(byPage))
			}
		})
	}
}

// The page's open reaches slk through the server, with the write checks
// every action passes.
func TestPageOpenConversation_ArrivesThroughTheServer(t *testing.T) {
	app, pageURL := listApp(t, &listReads{state: map[string]core.ReadState{}}, listItems...)
	app.threadPage.joined = make(chan struct{}, 1) // no reader signal waiting: only the action can wake the listener
	listen := app.listenThreadPage()
	u, _ := url.Parse(pageURL)
	req, _ := http.NewRequest(http.MethodPost, pageURL+"action", strings.NewReader(withCounter(t, app, `{"type":"open-conversation","id":"o1","team":"T1","channel":"D1","thread":"","message":""}`)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+u.Host)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("POST: %d", resp.StatusCode)
	}
	heard := make(chan tea.Msg, 1)
	go func() { heard <- listen() }()
	select {
	case m := <-heard:
		_, cmd := app.Update(m)
		app.threadPage.joined <- struct{}{} // lets the listener the action starts again return
		update(app, drainCmds(cmd))
	case <-time.After(2 * time.Second):
		t.Fatal("the action never reached the App")
	}
	if app.activeChannelID != "D1" {
		t.Errorf("active %q, want D1", app.activeChannelID)
	}
}
