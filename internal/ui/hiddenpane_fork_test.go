package ui

import (
	"fmt"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/appshortcuts"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// hiddenPaneApp is an App in channel C1, whose last message is the user's
// own and carries a link and a reaction, with the named full-pane view
// drawn over the message pane. The fake app-shortcut service counts the
// list requests `.` makes.
func hiddenPaneApp(t *testing.T, view View) (*App, *fakeShortcutService) {
	t.Helper()
	a := newTestApp(t, withSize(120, 30), withActiveTeam("T1"), withActiveChannel("C1"),
		withChannels(sidebar.ChannelItem{ID: "C1", Name: "general", Type: "channel"}),
		withMessages(
			messages.MessageItem{TS: "1.0", UserName: "alice", UserID: "U1", Text: "first", Timestamp: "1:00 PM"},
			messages.MessageItem{TS: "2.0", UserName: "me", UserID: "UME", Text: "second https://example.com/b", Timestamp: "1:01 PM",
				Reactions: []messages.ReactionItem{{Emoji: "eyes", Count: 1}}},
		),
		withRender())
	a.currentUserID = "UME"
	a.messagepane.GoToBottom()
	svc := &fakeShortcutService{shortcuts: []appshortcuts.Shortcut{colonyAnnotate}}
	a.SetAppShortcutService(svc)
	switch view {
	case ViewDrafts:
		a.SetDraftService(core.NewDraftService(core.DraftServiceFuncs{}))
		a.openDraftsView(false)
	case ViewThreads:
		a.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.0", ReplyCount: 1, ParentText: "parent", ChannelName: "general"}})
		a.view = ViewThreads
	case ViewActivity:
		a.SetActivityService(core.NewActivityService(core.ActivityServiceFuncs{}))
		a.Update(ActivityViewActivatedMsg{})
		a.Update(ActivityListLoadedMsg{TeamID: "T1", Items: []core.ActivityItem{{Key: "k1", Type: "message_reaction", ChannelID: "C1", TS: "1.0", Reaction: "eyes"}}})
	}
	a.focusedPanel = PanelMessages
	a.View()
	if a.view != view {
		t.Fatalf("view %v, want %v", a.view, view)
	}
	return a, svc
}

func pressNormalKey(a *App, k string) []tea.Msg {
	var press tea.Msg = shortcutKey(k)
	if k == "alt+o" {
		press = tea.KeyPressMsg{Code: 'o', Mod: tea.ModAlt}
	}
	var seen []tea.Msg
	queue := []tea.Msg{press}
	for len(queue) > 0 {
		m := queue[0]
		queue = queue[1:]
		if _, isKey := m.(tea.KeyPressMsg); !isKey {
			seen = append(seen, m)
		}
		_, cmd := a.Update(m)
		queue = append(queue, drainCmd(cmd)...)
	}
	return seen
}

// Every normal-mode key that acts on the selected message, its links, its
// search or the compose box.
var messageActingKeyNames = []string{"i", "r", "R", "L", "K", "b", "y", "Y", "C", "c", "F", "E", "D", "x", "v", "I",
	"o", "O", "alt+o", ".", "U", "z", "d", "/"}

// The full-pane views hide the channel's message pane, so the keys that
// act on its selected message do nothing there: before, `U` marked the
// hidden message unread, `.` listed app shortcuts for it, `K` opened its
// author's profile, `D` asked to delete it. The views' own keys stay.
func TestViewsHidingTheMessagePane_MessageKeysDontReachIt(t *testing.T) {
	// own[view][focus] are the keys the view itself reads there.
	own := map[View]map[Panel][]string{
		ViewDrafts:   {PanelMessages: {"i", "d"}, PanelSidebar: {"/"}},
		ViewThreads:  {PanelSidebar: {"/"}},
		ViewActivity: {PanelMessages: {"U", "y", "o", "O", "alt+o"}, PanelSidebar: {"/"}},
	}
	views := map[string]View{"Drafts": ViewDrafts, "Threads": ViewThreads, "Activity": ViewActivity}
	for name, view := range views {
		for _, focus := range []Panel{PanelMessages, PanelSidebar} {
			for _, k := range messageActingKeyNames {
				if slicesContains(own[view][focus], k) {
					continue
				}
				a, svc := hiddenPaneApp(t, view)
				a.focusedPanel = focus
				seen := pressNormalKey(a, k)
				if a.mode != ModeNormal || a.view != view || a.focusedPanel != focus || len(seen) != 0 || svc.lists != 0 {
					t.Errorf("%s view, focus %v, %s: mode %v, view %v, focus %v, messages %v, shortcut lists %d",
						name, focus, k, a.mode, a.view, a.focusedPanel, typeNames(seen), svc.lists)
				}
			}
		}
	}
}

func typeNames(msgs []tea.Msg) []string {
	names := make([]string, len(msgs))
	for i, m := range msgs {
		names[i] = fmt.Sprintf("%T", m)
		if toast, ok := m.(ToastMsg); ok {
			names[i] += fmt.Sprintf("(%q)", toast.Text)
		}
	}
	return names
}

func slicesContains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// What each view reads for itself still works: i in Drafts says to open a
// draft, i in Threads with a thread open types into its reply box, y and o
// in Activity read the selected card, and i reaches a thread drawn alone.
func TestViewsHidingTheMessagePane_TheirOwnKeysStillWork(t *testing.T) {
	a, _ := hiddenPaneApp(t, ViewDrafts)
	if seen := pressNormalKey(a, "i"); a.mode != ModeNormal || a.statusbar.ToastSeq() == 0 {
		t.Errorf("Drafts i: mode %v, toast seq %d, messages %v; want the toast to open a draft", a.mode, a.statusbar.ToastSeq(), typeNames(seen))
	}

	a, _ = hiddenPaneApp(t, ViewThreads)
	a.threadVisible = true
	pressNormalKey(a, "i")
	if a.mode != ModeInsert || a.focusedPanel != PanelThread {
		t.Errorf("Threads i with a thread open: mode %v, focus %v; want insert in the thread's reply box", a.mode, a.focusedPanel)
	}

	for _, k := range []string{"y", "o"} {
		a, _ = hiddenPaneApp(t, ViewActivity)
		if got := typeNames(pressNormalKey(a, k)); len(got) == 0 || got[0] != `ui.ToastMsg("Message not loaded yet")` {
			t.Errorf("Activity %s: messages %v, want the card's toast", k, got)
		}
	}

	// With a thread open and the channel pane not drawn at all (the thread
	// zoomed with t, or the only pane a narrow layout draws), i types into
	// the thread's reply box from any focus, in Drafts and Activity too.
	zoom := func(a *App) { a.threadFullscreen = true }
	narrow := func(a *App) {
		a.width = 40
		a.stackFront = PanelThread // stacked layout: the thread is the pane in front
	}
	for viewName, view := range map[string]View{"Drafts": ViewDrafts, "Activity": ViewActivity} {
		for caseName, shape := range map[string]func(*App){"zoomed": zoom, "narrow": narrow} {
			a, _ := hiddenPaneApp(t, view)
			a.threadVisible = true
			shape(a)
			a.focusedPanel = PanelSidebar
			if !a.threadDrawnAlone() {
				t.Errorf("%s, %s: the thread is not drawn alone; the case tests nothing", viewName, caseName)
				continue
			}
			pressNormalKey(a, "i")
			if a.mode != ModeInsert || a.focusedPanel != PanelThread {
				t.Errorf("%s view, thread %s, i from the sidebar: mode %v, focus %v; want insert in the thread's reply box", viewName, caseName, a.mode, a.focusedPanel)
			}
		}
	}
}
