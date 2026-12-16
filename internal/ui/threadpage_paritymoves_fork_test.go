package ui

import (
	"net/url"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// The rows of TestPageDoesWhatTheKeyDoes for moving around slk: threads,
// conversations, workspaces, links, and the views slk shows in a
// conversation's place.

// click is a click in slk's terminal on a link: the message the click
// sends (openPressedLink, the renderer's links).
func (w *parityWorld) click(link string) {
	w.drain(func() tea.Msg { return OpenLinkMsg{URL: link} })
}

// sidebarEnter is Enter on the sidebar's row of id, with slk's cursor
// moved there and the sidebar focused, as the keys reach it.
func (w *parityWorld) sidebarEnter(selectRow func(a *App)) {
	w.app.focusedPanel = PanelSidebar
	selectRow(w.app)
	w.key(kEnter)
}

// showViewByKey opens a view as Enter on its sidebar row does, then puts
// the focus in the messages pane, where the view's own keys work.
func (w *parityWorld) showViewByKey(selectRow func(a *App)) {
	w.sidebarEnter(selectRow)
	w.app.focusedPanel = PanelMessages
}

// visited has slk go to #launches and back to #general, as two picks
// in the sidebar do, so its history has somewhere to go.
func (w *parityWorld) visited() {
	for _, id := range []string{"C2", "C1"} {
		w.sidebarEnter(func(a *App) { a.sidebar.SelectByID(id) })
	}
	w.app.focusedPanel = PanelMessages
}

// moveRows is every row that moves slk somewhere.
func moveRows() []parityGroup {
	// A move from the page keeps slk's focus. The sidebar's cursor
	// follows the conversation slk opens, on the page's side too
	// (SelectByID, docs/fork.md "Opening a conversation is the sidebar's
	// Enter"), and a pane that shows another conversation or thread
	// starts that one's cursor where slk puts it, whoever asked.
	followsSidebar := []string{fSidebarCursor, fChannelCursor, fThreadCursor}
	followsThread := []string{fThreadCursor}

	thread := []parityRow{
		{name: "open a message's thread from the conversation", follows: followsThread,
			key: func(w *parityWorld) {
				w.selectIn(false, "6.0")
				w.key(kEnter)
			},
			page: func(w *parityWorld) string { return w.act(gui.ActionOpenThread, onChannelOf("6.0"), &gui.OpenThread{}) }},
		{name: "open a reply's thread from a link to it", follows: followsSidebar,
			key: func(w *parityWorld) {
				w.selectIn(true, "3.0")
				w.key(keyPress('o'))
			},
			page: func(w *parityWorld) string {
				return w.act(gui.ActionOpenLink, onThreadOf("3.0"), &gui.OpenLink{URL: parityReplyLink})
			}},
		{name: "close the thread", follows: followsThread,
			key: func(w *parityWorld) {
				w.app.focusedPanel = PanelThread
				w.key(keyPress('q'))
			},
			page: func(w *parityWorld) string { return w.act(gui.ActionCloseThread, theThread, &gui.CloseThread{}) }},
		{name: "older messages, scrolling up past the first",
			key: func(w *parityWorld) {
				w.selectIn(false, "1.0")
				w.key(keyPress('k'))
			},
			page: func(w *parityWorld) string { return w.act(gui.ActionOlder, theChannel, &gui.Older{}) }},
	}

	// fromSidebar puts slk's focus in the sidebar first, so a move that
	// took the focus to the messages pane would show. (From the thread
	// panel the focus leaves on both sides: the thread closes.)
	fromSidebar := func(w *parityWorld) { w.app.focusedPanel = PanelSidebar }

	conversations := []parityRow{
		{name: "a conversation in the channel list", follows: followsSidebar, setup: fromSidebar,
			key: func(w *parityWorld) { w.sidebarEnter(func(a *App) { a.sidebar.SelectByID("C3") }) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionOpenConversation, gui.Target{TeamID: "T1", ChannelID: "C3"}, &gui.OpenConversation{})
			}},
		{name: "a direct message in the channel list", follows: followsSidebar, setup: fromSidebar,
			key: func(w *parityWorld) { w.sidebarEnter(func(a *App) { a.sidebar.SelectByID("D2") }) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionOpenConversation, gui.Target{TeamID: "T1", ChannelID: "D2"}, &gui.OpenConversation{})
			}},
		{name: "Jump to a conversation, ctrl+p", follows: followsSidebar,
			key: func(w *parityWorld) {
				w.key(keyMod('p', tea.ModCtrl))
				w.typeText("random")
				w.key(kEnter)
			},
			page: func(w *parityWorld) string {
				w.act(gui.ActionJumpList, theTeam, &struct{}{})
				return w.act(gui.ActionJump, gui.Target{TeamID: "T1", ChannelID: "C3"}, &gui.JumpTo{})
			}},
		{name: "Jump to a channel you are not in, which joins it", follows: followsSidebar,
			key: func(w *parityWorld) {
				w.key(keyMod('p', tea.ModCtrl))
				w.typeText("browse")
				w.key(kEnter)
			},
			page: func(w *parityWorld) string {
				w.act(gui.ActionJumpList, theTeam, &struct{}{})
				return w.act(gui.ActionJump, gui.Target{TeamID: "T1", ChannelID: "C4"}, &gui.JumpTo{})
			}},
		{name: "Jump to a channel Slack will not let you join", follows: followsSidebar, outcome: gui.Failed,
			fail: map[string]string{"conversations.join": "is_archived"},
			key: func(w *parityWorld) {
				w.key(keyMod('p', tea.ModCtrl))
				w.typeText("browse")
				w.key(kEnter)
			},
			page: func(w *parityWorld) string {
				w.act(gui.ActionJumpList, theTeam, &struct{}{})
				return w.act(gui.ActionJump, gui.Target{TeamID: "T1", ChannelID: "C4"}, &gui.JumpTo{})
			}},
		{name: "a #channel mention you are in, clicked", follows: followsSidebar,
			key: func(w *parityWorld) {
				w.click("slack://channel?" + url.Values{"id": {"C2"}, "name": {"launches"}}.Encode())
			},
			page: func(w *parityWorld) string {
				return w.act(gui.ActionOpenMentionedChannel, onChannelOf("6.0"), &gui.OpenMentionedChannel{Channel: "C2"})
			}},
		// The terminal's click joins at once; the page asks first and
		// joins once the user says Join (docs/fork.md, "A #channel
		// mention is a button"). Both end joined and there.
		{name: "a #channel mention you are not in, after the page's question", follows: followsSidebar,
			key: func(w *parityWorld) {
				w.click("slack://channel?" + url.Values{"id": {"C4"}, "name": {"browse-only"}}.Encode())
			},
			page: func(w *parityWorld) string {
				// The first open must be the question; when it is not, the
				// row reads its outcome.
				ask := w.act(gui.ActionOpenMentionedChannel, onChannelOf("6.0"), &gui.OpenMentionedChannel{Channel: "C4"})
				if o := w.outcome(ask); o.State != gui.Refused || o.Reason != gui.MentionJoinAsk {
					return ask
				}
				return w.act(gui.ActionOpenMentionedChannel, onChannelOf("6.0"), &gui.OpenMentionedChannel{Channel: "C4", Join: true, Name: "browse-only"})
			}},
		{name: "a link to a message in another conversation, clicked", follows: followsSidebar,
			key: func(w *parityWorld) { w.click(parityLaunchLink) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionOpenLink, onChannelOf("1.0"), &gui.OpenLink{URL: parityLaunchLink})
			}},
		{name: "a link to a conversation slk does not know, clicked, opens the browser",
			key: func(w *parityWorld) { w.click("https://acme.slack.com/archives/C9/p1700000000000100") },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionOpenLink, onChannelOf("9.0"), &gui.OpenLink{URL: "https://acme.slack.com/archives/C9/p1700000000000100"})
			},
			setup: func(w *parityWorld) {
				w.app.messagepane.SetMessages(append(w.app.messagepane.Messages(), core.MessageItem{TS: "9.0", UserID: "U9", Text: "<https://acme.slack.com/archives/C9/p1700000000000100>"}))
			}},
		{name: "a pasted Slack link, P", follows: followsSidebar,
			key: func(w *parityWorld) {
				w.key(keyPress('P'))
				w.app.Update(tea.PasteMsg{Content: parityLaunchLink})
				w.key(kEnter)
			},
			page: func(w *parityWorld) string {
				return w.act(gui.ActionOpenSlackLink, theTeam, &gui.OpenSlackLink{URL: parityLaunchLink})
			}},
	}

	walks := []parityRow{
		{name: "the next unread conversation, a", follows: followsSidebar,
			key:  func(w *parityWorld) { w.key(keyPress('a')) },
			page: func(w *parityWorld) string { return w.act(gui.ActionWalkUnread, theTeam, &gui.Walk{Step: 1}) }},
		{name: "the previous unread conversation, A", follows: followsSidebar,
			key:  func(w *parityWorld) { w.key(keyPress('A')) },
			page: func(w *parityWorld) string { return w.act(gui.ActionWalkUnread, theTeam, &gui.Walk{Step: -1}) }},
		{name: "the previous conversation with a mention, Z", follows: followsSidebar,
			key:  func(w *parityWorld) { w.key(keyPress('Z')) },
			page: func(w *parityWorld) string { return w.act(gui.ActionWalkMentions, theTeam, &gui.Walk{Step: -1}) }},
		{name: "back, ctrl+h", follows: followsSidebar, setup: (*parityWorld).visited,
			key:  func(w *parityWorld) { w.key(keyMod('h', tea.ModCtrl)) },
			page: func(w *parityWorld) string { return w.act(gui.ActionWalkHistory, theTeam, &gui.Walk{Step: -1}) }},
		{name: "back and forward, ctrl+h ctrl+l", follows: followsSidebar, setup: (*parityWorld).visited,
			key: func(w *parityWorld) { w.key(keyMod('h', tea.ModCtrl), keyMod('l', tea.ModCtrl)) },
			page: func(w *parityWorld) string {
				w.act(gui.ActionWalkHistory, theTeam, &gui.Walk{Step: -1})
				return w.act(gui.ActionWalkHistory, theTeam, &gui.Walk{Step: 1})
			}},
		// The key does nothing and says nothing; the page's action ends
		// refused with the reason, as every action it takes ends somehow.
		{name: "nowhere back to go, ctrl+h", outcome: gui.Refused,
			key:  func(w *parityWorld) { w.key(keyMod('h', tea.ModCtrl)) },
			page: func(w *parityWorld) string { return w.act(gui.ActionWalkHistory, theTeam, &gui.Walk{Step: -1}) }},
		{name: "another workspace, 2", follows: followsSidebar,
			key: func(w *parityWorld) { w.key(keyPress('2')) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionSwitchWorkspace, theTeam, &gui.SwitchWorkspace{To: "T2"})
			}},
	}

	viewOpen := func(name string, selectRow func(a *App)) parityRow {
		return parityRow{name: name + ", from its row in the channel list", follows: followsSidebar,
			key:  func(w *parityWorld) { w.sidebarEnter(selectRow) },
			page: func(w *parityWorld) string { return w.act(gui.ActionOpenView, theTeam, &gui.OpenView{View: name}) }}
	}
	inActivity := func(w *parityWorld) {
		w.showViewByKey(func(a *App) { a.sidebar.SelectActivityRow() })
		w.app.activityView.GoToTop()
	}
	inThreads := func(w *parityWorld) {
		w.showViewByKey(func(a *App) { a.sidebar.SelectThreadsRow() })
		w.app.threadsView.GoToTop()
	}
	inDrafts := func(w *parityWorld) {
		w.showViewByKey(func(a *App) { a.sidebar.SelectDraftsRow() })
		w.app.draftsView.GoToTop()
	}
	views := []parityRow{
		viewOpen("threads", func(a *App) { a.sidebar.SelectThreadsRow() }),
		viewOpen("activity", func(a *App) { a.sidebar.SelectActivityRow() }),
		viewOpen("drafts", func(a *App) { a.sidebar.SelectDraftsRow() }),
		{name: "Activity, ctrl+a", follows: followsSidebar,
			key:  func(w *parityWorld) { w.key(keyMod('a', tea.ModCtrl)) },
			page: func(w *parityWorld) string { return w.act(gui.ActionToggleActivity, theTeam, &gui.ToggleActivity{}) }},
		{name: "back from Activity, ctrl+a", follows: followsSidebar, setup: inActivity,
			key:  func(w *parityWorld) { w.key(keyMod('a', tea.ModCtrl)) },
			page: func(w *parityWorld) string { return w.act(gui.ActionToggleActivity, theTeam, &gui.ToggleActivity{}) }},
		{name: "a thread in Threads, Enter", setup: inThreads, follows: followsSidebar,
			key: func(w *parityWorld) { w.key(kEnter) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionThreadsOpen, gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, &gui.ThreadsOpen{})
			}},
		{name: "a mention in Activity, Enter", setup: inActivity, follows: followsSidebar,
			key: func(w *parityWorld) { w.key(kEnter) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionActivityOpen, theTeam, &gui.ActivityOpen{Key: "a1"})
			}},
		// The key says so in slk's status bar; the page says it on the
		// outcome, once, and slk's toast does not reach it again.
		{name: "a mention in Activity, Enter, its message gone", setup: inActivity, follows: followsSidebar, outcome: gui.Failed,
			fail: map[string]string{"conversations.history around": "message gone"},
			key:  func(w *parityWorld) { w.key(kEnter) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionActivityOpen, theTeam, &gui.ActivityOpen{Key: "a1"})
			},
			check: func(t *testing.T, k, p *parityWorld) {
				if got := k.app.statusbar.Toast(); got != "Message not found in loaded history" {
					t.Errorf("the key's toast %q", got)
				}
				said := 0
				for _, o := range p.app.threadPage.outcomes {
					if o.Reason == "slk could not open the linked message." {
						said++
					}
				}
				if toasts := pageToastsOf(t, p.url); said != 1 || len(toasts) != 0 {
					t.Errorf("the page says it on %d outcomes and in toasts %q; want one outcome, no toast", said, toasts)
				}
			}},
		{name: "mark an Activity item read, U", setup: inActivity,
			key: func(w *parityWorld) { w.key(keyPress('U')) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionActivityRead, theTeam, &gui.ActivityRead{Key: "a1", Read: true})
			}},
		{name: "mark an Activity item read, Slack refuses it", setup: inActivity, outcome: gui.Failed,
			fail: map[string]string{"activity mark": "ratelimited"},
			key:  func(w *parityWorld) { w.key(keyPress('U')) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionActivityRead, theTeam, &gui.ActivityRead{Key: "a1", Read: true})
			}},
		{name: "only unread in Activity, u", setup: inActivity,
			key: func(w *parityWorld) { w.key(keyPress('u')) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionActivityUnreadOnly, theTeam, &gui.ActivityUnreadOnly{On: true})
			}},
		{name: "a draft in Drafts, Enter", setup: inDrafts, follows: followsSidebar,
			key: func(w *parityWorld) { w.key(kEnter) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionDraftsOpen, theTeam, &gui.DraftsOpen{Draft: "Dr1"})
			}},
		{name: "delete a draft in Drafts, d then y", setup: inDrafts,
			key: func(w *parityWorld) { w.key(keyPress('d'), keyPress('y')) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionDraftsDelete, theTeam, draftsDelete(w.app, "Dr1").Args)
			}},
		{name: "delete a draft, Slack refuses it", setup: inDrafts, outcome: gui.Failed,
			fail: map[string]string{"drafts.delete": "draft_not_found"},
			key:  func(w *parityWorld) { w.key(keyPress('d'), keyPress('y')) },
			page: func(w *parityWorld) string {
				return w.act(gui.ActionDraftsDelete, theTeam, draftsDelete(w.app, "Dr1").Args)
			}},
	}

	return []parityGroup{
		{"Open and close threads", thread},
		{"Open a conversation", conversations},
		{"Move through conversations and workspaces", walks},
		{"Threads, Activity and Drafts", views},
	}
}
