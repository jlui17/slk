package ui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/ui/messages"
)

// The fork's thread zoom (t) stacks the thread over the channel at any
// width, so the channel is not drawn and a message arriving there stays
// unread, as under upstream's stacked layout (TestArrivalInAHiddenPaneStaysUnread).
// With full screen (f) on as well, the zoomed thread is the pane shown,
// whichever content pane has focus.
func TestArrivalWhileThreadZoomed(t *testing.T) {
	tests := []struct {
		name        string
		setup       []tea.Msg
		threadReply bool
		wantMark    bool
	}{
		{
			name:  "zoomed thread hides the channel",
			setup: []tea.Msg{keyCode(tea.KeyEnter), keyPress('t')},
		},
		{
			name:        "zoomed thread shows the thread",
			setup:       []tea.Msg{keyCode(tea.KeyEnter), keyPress('t')},
			threadReply: true, wantMark: true,
		},
		{
			name:  "zoom and full screen with the channel focused still show the thread",
			setup: []tea.Msg{keyCode(tea.KeyEnter), keyPress('t'), keyPress('f'), keyMod(tea.KeyTab, tea.ModShift)},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			a := stackedApp(t, 200)
			calls := wireMarkCapture(t, a)
			for _, msg := range tt.setup {
				updateAndRender(t, a, msg)
			}
			if !a.threadVisible || !a.threadFullscreen {
				t.Fatalf("precondition: threadVisible=%v threadFullscreen=%v, want a zoomed thread", a.threadVisible, a.threadFullscreen)
			}
			msg := NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "99.000000", UserID: "U2"}}
			if tt.threadReply {
				msg.ChannelID = a.threadPanel.ChannelID()
				msg.Message.ThreadTS = a.threadPanel.ThreadTS()
			}
			_, cmd := a.Update(msg)
			feed(t, a, cmd, 0)
			if tt.wantMark && len(*calls) != 1 {
				t.Fatalf("marks = %v, want one: the pane is drawn", *calls)
			}
			if !tt.wantMark && len(*calls) != 0 {
				t.Fatalf("marks = %v, want none: the pane is not drawn", *calls)
			}
		})
	}
}

// A reply from someone else that lands in the open thread while the
// thread pane is not drawn (full screen on the channel, or the narrow
// stacked layout with the channel in front) is unseen: its row in the
// Threads view turns unread, as the reply's read mark is not sent.
func TestReplyInAnUndrawnThreadLeavesItsThreadsRowUnread(t *testing.T) {
	tests := []struct {
		name  string
		width int
		setup []tea.Msg
	}{
		{name: "full-screen channel", width: 200, setup: []tea.Msg{keyCode(tea.KeyEnter), keyMod(tea.KeyTab, tea.ModShift), keyPress('f')}},
		{name: "stacked, channel in front", width: 120, setup: []tea.Msg{keyCode(tea.KeyEnter), keyMod(tea.KeyTab, tea.ModShift)}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			a := stackedApp(t, tt.width)
			calls := wireMarkCapture(t, a)
			for _, msg := range tt.setup {
				updateAndRender(t, a, msg)
			}
			if _, threadDrawn := a.contentPanesDrawn(); !a.threadVisible || threadDrawn {
				t.Fatalf("precondition: threadVisible=%v threadDrawn=%v, want an open thread off screen", a.threadVisible, threadDrawn)
			}
			ch, thread := a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
			a.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: ch, ThreadTS: thread, LastReplyTS: "1.000000"}})

			_, cmd := a.Update(NewMessageMsg{ChannelID: ch, Message: messages.MessageItem{TS: "99.000000", ThreadTS: thread, UserID: "U2"}})
			feed(t, a, cmd, 0)

			if len(*calls) != 0 {
				t.Errorf("marks = %v, want none: the thread is not drawn", *calls)
			}
			if rows := a.threadsView.Summaries(); len(rows) != 1 || !rows[0].Unread {
				t.Errorf("Threads rows = %+v, want the thread's row unread", rows)
			}
		})
	}
}

// coveringViews are the ways slk draws something else where the
// conversation's messages were, the conversation staying its active one.
var coveringViews = []struct {
	name string
	open func(a *App)
}{
	{"the Threads view", func(a *App) { a.Update(ThreadsViewActivatedMsg{}) }},
	{"the Activity view", func(a *App) { a.Update(ActivityViewActivatedMsg{}) }},
	{"the Drafts view", func(a *App) {
		a.SetDraftService(core.NewDraftService(core.DraftServiceFuncs{}))
		a.Update(DraftsViewActivatedMsg{})
	}},
	{"a picture opened full screen", func(a *App) {
		picture := imgpkg.NewLoadingPreview("receipt.png", 1, 0)
		a.preview.Open(&picture, "C1", "1.0", 0)
	}},
}

// A message that arrives in the active conversation while another view
// is drawn in its place is not on screen: no read mark is staged or sent
// for it, and the conversation's unread dot shows in the terminal's list
// and the page's. The same arrival with the conversation drawn is on
// screen, marked after the wait, and draws no dot.
func TestArrivalUnderAnotherViewStaysUnread(t *testing.T) {
	const text = "the till is short again"
	arrive := func(t *testing.T, open func(a *App)) (app *App, marks *[]string, page, terminal bool) {
		t.Helper()
		reads := &listReads{state: map[string]core.ReadState{}}
		app, _ = listApp(t, reads, listItems...)
		app.inTmux = false
		app.markFlushDebounce = time.Millisecond
		marks = &[]string{}
		setChannelFuncsForTest(app, core.ChannelServiceFuncs{
			MarkRead: func(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
				*marks = append(*marks, string(ch)+"/"+string(ts))
				delete(reads.state, string(ch))
				return ChannelMarkedReadMsg{ChannelID: string(ch)}
			},
		})
		open(app)
		reads.state["C1"] = core.ReadState{HasUnread: true} // what the socket's handler writes first
		_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2", UserName: "Nadia", Text: text}})
		feed(t, app, cmd, 0)
		html, _ := pageListHTML(t, app)
		return app, marks, c1Unread(html), terminalDot(app, "kiosk-app")
	}

	t.Run("the conversation itself", func(t *testing.T) {
		app, marks, page, terminal := arrive(t, func(*App) {})
		if !strings.Contains(screenText(app), text) {
			t.Fatal("the arrival is not on screen with the conversation drawn")
		}
		if len(*marks) != 1 || (*marks)[0] != "C1/5.0" || page || terminal {
			t.Errorf("marks %v, the page's dot %v, the terminal's %v; want the mark C1/5.0 and no dot", *marks, page, terminal)
		}
	})
	for _, c := range coveringViews {
		t.Run(c.name, func(t *testing.T) {
			app, marks, page, terminal := arrive(t, c.open)
			if strings.Contains(screenText(app), text) {
				t.Fatal("the arrival is on screen: the view does not cover the conversation")
			}
			if len(*marks) != 0 {
				t.Errorf("marks %v went out for a message that is not on screen", *marks)
			}
			if app.pendingChannelMark.ts != "" {
				t.Errorf("staged %+v for a message that is not on screen", app.pendingChannelMark)
			}
			if !page || !terminal {
				t.Errorf("the page's dot %v, the terminal's %v; want the conversation unread in both lists", page, terminal)
			}
		})
	}
}

// A reply that arrives in the open thread is marked read while the
// thread's pane is drawn, which it is beside the Threads view, Activity
// and Drafts. A picture opened full screen is drawn in place of both
// panes: a reply under it is not marked, and its row in Threads turns
// unread.
func TestReplyInTheOpenThreadUnderAnotherView(t *testing.T) {
	for _, c := range coveringViews {
		t.Run(c.name, func(t *testing.T) {
			a := stackedApp(t, 200)
			calls := wireMarkCapture(t, a)
			updateAndRender(t, a, keyCode(tea.KeyEnter))
			if !a.threadVisible {
				t.Fatal("precondition: no thread open")
			}
			ch, thread := a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
			c.open(a)
			if !a.threadVisible || a.threadPanel.ThreadTS() != thread {
				t.Fatalf("precondition: the view closed the thread (threadVisible=%v)", a.threadVisible)
			}
			a.View()
			a.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: ch, ThreadTS: thread, LastReplyTS: "1.000000"}})
			covered := a.preview.Active()

			_, cmd := a.Update(NewMessageMsg{ChannelID: ch, Message: messages.MessageItem{TS: "99.000000", ThreadTS: thread, UserID: "U2"}})
			feed(t, a, cmd, 0)

			rows := a.threadsView.Summaries()
			if len(rows) != 1 {
				t.Fatalf("Threads rows = %+v, want the thread's one", rows)
			}
			if covered {
				if len(*calls) != 0 || !rows[0].Unread {
					t.Errorf("marks %v, the Threads row unread %v; want no mark and the row unread: the thread is not drawn", *calls, rows[0].Unread)
				}
				return
			}
			if len(*calls) != 1 || rows[0].Unread {
				t.Errorf("marks %v, the Threads row unread %v; want one mark and the row read: the thread is drawn", *calls, rows[0].Unread)
			}
		})
	}
}

// A mark staged while the terminal had no focus goes out when the focus
// returns, unless another view has come up in the conversation's place
// meanwhile (a page's step can bring one up): the conversation is still
// unseen, the mark is dropped and the dot shows.
func TestCatchUpFlushSkipsAConversationUnderAnotherView(t *testing.T) {
	for _, c := range coveringViews {
		t.Run(c.name, func(t *testing.T) {
			a := stackedApp(t, 200)
			calls := wireMarkCapture(t, a)
			updateAndRender(t, a, tea.BlurMsg{})
			_, cmd := a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "99.000000", UserID: "U2"}})
			feed(t, a, cmd, 0)
			if len(*calls) != 0 || a.pendingChannelMark.ts != "99.000000" {
				t.Fatalf("while blurred: marks %v, staged %+v; want none sent and the arrival staged", *calls, a.pendingChannelMark)
			}
			c.open(a)
			a.View()

			var reports int
			a.setStatusReporterForTest(func(int, int, int, string, string) { reports++ })
			_, cmd = a.Update(tea.FocusMsg{})
			feed(t, a, cmd, 0)
			if len(*calls) != 0 {
				t.Errorf("marks on return = %v, want none: the conversation is not drawn", *calls)
			}
			if reports == 0 {
				t.Error("read state not re-read, so the unread dot does not show")
			}
		})
	}
}

// An arrival seen in the conversation is marked when the wait ends, also
// when another view came up inside the wait: it was read, and must not
// turn unread (TestDebounceFlushStillMarksAfterThePaneIsHidden).
func TestArrivalSeenBeforeAnotherViewIsStillMarked(t *testing.T) {
	for _, c := range coveringViews {
		t.Run(c.name, func(t *testing.T) {
			a := stackedApp(t, 200)
			calls := wireMarkCapture(t, a)
			_, tick := a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "99.000000", UserID: "U2"}})
			c.open(a)
			a.View()
			feed(t, a, tick, 0)
			if len(*calls) != 1 || (*calls)[0] != "ch:C1/99.000000" {
				t.Errorf("marks = %v, want the one staged while the conversation was drawn", *calls)
			}
		})
	}
}

// A return is an entry: when the conversation's pane comes to be drawn
// again, by a key that only goes back, what arrived while it was not is
// marked read up to the newest message the pane holds, after the wait, as
// an arrival seen there is.
func TestAReturnToTheConversationMarksWhatArrivedUnderneath(t *testing.T) {
	activity := func(a *App) { a.Update(ActivityViewActivatedMsg{}) }
	for _, c := range []struct {
		name  string
		width int
		cover func(a *App)
		back  tea.Msg
	}{
		{"ctrl+a back from Activity", 200, activity, keyMod('a', tea.ModCtrl)},
		{"Esc on a picture opened full screen", 200, coveringViews[3].open, keyCode(tea.KeyEscape)},
		{"the conversation back in front of the thread, at 120 columns", 120,
			func(a *App) { a.Update(keyCode(tea.KeyEnter)) }, keyMod(tea.KeyTab, tea.ModShift)},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := stackedApp(t, c.width)
			calls := wireMarkCapture(t, a)
			c.cover(a)
			a.View()
			if drawn, _ := a.contentPanesDrawn(); drawn {
				t.Fatal("precondition: the conversation is drawn")
			}
			_, cmd := a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "98.000000", UserID: "U2"}})
			feed(t, a, cmd, 0)
			if len(*calls) != 0 {
				t.Fatalf("marks while the conversation is not drawn = %v, want none", *calls)
			}
			_, cmd = a.Update(c.back)
			if drawn, _ := a.contentPanesDrawn(); !drawn {
				t.Fatal("the conversation is not drawn after the way back")
			}
			if len(*calls) != 0 {
				t.Fatalf("marks before the wait = %v, want none", *calls)
			}
			feed(t, a, cmd, 0)
			if len(*calls) != 1 || (*calls)[0] != "ch:C1/98.000000" {
				t.Errorf("marks = %v, want the one for what arrived underneath", *calls)
			}
		})
	}
}

// The return's mark goes out by the rule an arrival's does: with no focus
// at the terminal it waits for the focus, or for a page someone looks at
// that shows the conversation.
func TestAReturnsMarkWaitsForSomeoneToSee(t *testing.T) {
	t.Run("the terminal's focus", func(t *testing.T) {
		a := stackedApp(t, 200)
		calls := wireMarkCapture(t, a)
		a.Update(ActivityViewActivatedMsg{})
		a.Update(tea.BlurMsg{})
		a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "98.000000", UserID: "U2"}})
		_, cmd := a.Update(keyMod('a', tea.ModCtrl))
		feed(t, a, cmd, 0)
		if len(*calls) != 0 {
			t.Fatalf("marks with no focus = %v, want none", *calls)
		}
		_, cmd = a.Update(tea.FocusMsg{})
		feed(t, a, cmd, 0)
		if len(*calls) != 1 || (*calls)[0] != "ch:C1/98.000000" {
			t.Errorf("marks with the focus back = %v, want the return's", *calls)
		}
	})
	t.Run("a page's look, back by the page's own step", func(t *testing.T) {
		app, calls, _ := lookApp(t)
		showView(app, "activity")
		arriveSeen(t, app, "9.0", false)
		update(app, pageAct(t, app, viewAct(gui.ActionToggleActivity, &gui.ToggleActivity{})))
		app.Update(threadPageNoopMsg{})
		if app.view != ViewChannels {
			t.Fatalf("view %v after the page's step, want the conversation", app.view)
		}
		wantMarks(t, calls)
		report(t, app, look("p1", "C1/"))
		wantMarks(t, calls, "ch:C1/9.0")
	})
}

// A return marks only what is past the stored read cursor: with nothing
// new underneath it sends nothing.
func TestAReturnMarksOnlyWhatIsNew(t *testing.T) {
	reads := &listReads{state: map[string]core.ReadState{}}
	app, _ := listApp(t, reads, listItems...)
	app.inTmux = false
	app.markFlushDebounce = time.Millisecond
	var marks []string
	setChannelFuncsForTest(app, core.ChannelServiceFuncs{
		MarkRead: func(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
			marks = append(marks, string(ch)+"/"+string(ts))
			reads.state[string(ch)] = core.ReadState{LastReadTS: string(ts)}
			return ChannelMarkedReadMsg{ChannelID: string(ch)}
		},
	})
	_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
	feed(t, app, cmd, 0)
	if len(marks) != 1 {
		t.Fatalf("marks %v, want the arrival's", marks)
	}
	for _, back := range []struct {
		name  string
		cover func(a *App)
		key   tea.Msg
	}{
		{"Activity", func(a *App) { a.Update(ActivityViewActivatedMsg{}) }, keyMod('a', tea.ModCtrl)},
		{"a picture", coveringViews[3].open, keyCode(tea.KeyEscape)},
	} {
		back.cover(app)
		_, cmd = app.Update(back.key)
		feed(t, app, cmd, 0)
		if drawn, _ := app.contentPanesDrawn(); !drawn || len(marks) != 1 {
			t.Fatalf("back from %s: the conversation drawn %v, marks %v; want it drawn and no new mark", back.name, drawn, marks)
		}
	}

	// With an arrival underneath the dot shows until the way back, whose
	// mark takes it away in both lists.
	app.Update(ActivityViewActivatedMsg{})
	reads.state["C1"] = core.ReadState{HasUnread: true, LastReadTS: "5.0"} // what the socket's handler writes first
	_, cmd = app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "6.0", UserID: "U2"}})
	feed(t, app, cmd, 0)
	if html, _ := pageListHTML(t, app); len(marks) != 1 || !c1Unread(html) || !terminalDot(app, "kiosk-app") {
		t.Fatalf("under Activity: marks %v, the page's dot %v, the terminal's %v; want no new mark and the dot in both lists", marks, c1Unread(html), terminalDot(app, "kiosk-app"))
	}
	_, cmd = app.Update(keyMod('a', tea.ModCtrl))
	feed(t, app, cmd, 0)
	if html, _ := pageListHTML(t, app); len(marks) != 2 || marks[1] != "C1/6.0" || c1Unread(html) || terminalDot(app, "kiosk-app") {
		t.Errorf("back from Activity: marks %v, the page's dot %v, the terminal's %v; want the mark C1/6.0 and no dot", marks, c1Unread(html), terminalDot(app, "kiosk-app"))
	}
}

// A thread fetched while its pane is not drawn is not marked read, and
// its row in Threads stays unread; it is marked when its pane comes to
// be drawn, up to the newest reply the pane holds.
func TestAThreadFetchedOffScreenIsMarkedWhenItsPaneIsDrawn(t *testing.T) {
	for _, c := range []struct {
		name  string
		width int
		setup func(t *testing.T, a *App)
		back  tea.Msg
	}{
		{"the Threads view at 120 columns: the list is drawn, the thread it opens is not", 120, func(t *testing.T, a *App) {
			a.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.000000", ParentTS: "1.000000", ParentText: "the till is short", LastReplyTS: "2.000000", Unread: true}})
			updateAndRender(t, a, ThreadsViewActivatedMsg{})
		}, keyCode(tea.KeyTab)},
		{"full screen on the conversation, and a fetch of the open thread as a reconnect makes", 200, func(t *testing.T, a *App) {
			for _, m := range []tea.Msg{keyCode(tea.KeyEnter), keyMod(tea.KeyTab, tea.ModShift), keyPress('f')} {
				updateAndRender(t, a, m)
			}
			a.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: a.threadPanel.ChannelID(), ThreadTS: a.threadPanel.ThreadTS(), LastReplyTS: "99.000000", Unread: true}})
		}, keyPress('f')},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := stackedApp(t, c.width)
			calls := wireMarkCapture(t, a)
			c.setup(t, a)
			ch, thread := a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
			if _, drawn := a.contentPanesDrawn(); !a.threadVisible || drawn {
				t.Fatalf("precondition: threadVisible=%v drawn=%v, want an open thread off screen", a.threadVisible, drawn)
			}
			unread := func() bool {
				rows := a.threadsView.Summaries()
				return len(rows) == 1 && rows[0].Unread
			}

			_, cmd := a.Update(ThreadRepliesLoadedMsg{ThreadTS: thread, Replies: []messages.MessageItem{{TS: "99.000000", ThreadTS: thread, UserID: "U2"}}})
			feed(t, a, cmd, 0)
			if len(*calls) != 0 || !unread() {
				t.Fatalf("after the fetch: marks %v, the Threads row unread %v; want no mark and the row unread", *calls, unread())
			}

			_, cmd = a.Update(c.back)
			if _, drawn := a.contentPanesDrawn(); !drawn {
				t.Fatal("the thread is not drawn after the way back")
			}
			feed(t, a, cmd, 0)
			if want := "th:" + ch + "/" + thread + "/99.000000"; len(*calls) != 1 || (*calls)[0] != want || unread() {
				t.Errorf("once its pane is drawn: marks %v, the Threads row unread %v; want %s and the row read", *calls, unread(), want)
			}
		})
	}
}

// A return to a thread whose fetch has not landed stages its mark from
// the cached replies the pane shows. The fetch's own mark, at the newest
// reply Slack has, takes that one's place: sent after it, the older mark
// would move Slack's cursor back.
func TestAFetchedThreadsMarkTakesThePlaceOfTheReturns(t *testing.T) {
	a := stackedApp(t, 120)
	calls := wireMarkCapture(t, a)
	a.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.000000", ParentTS: "1.000000", ParentText: "the till is short", LastReplyTS: "3.000000", Unread: true}})
	updateAndRender(t, a, ThreadsViewActivatedMsg{})
	cached := []messages.MessageItem{{TS: "2.000000", ThreadTS: "1.000000", UserID: "U2"}}
	a.Update(ThreadRepliesLoadedMsg{ThreadTS: "1.000000", Replies: cached, FromCache: true})

	_, tick := a.Update(keyCode(tea.KeyTab))
	if a.pendingThreadMark.ts != "2.000000" {
		t.Fatalf("staged %+v on the way to the thread, want the newest cached reply", a.pendingThreadMark)
	}
	fetched := append(cached, messages.MessageItem{TS: "3.000000", ThreadTS: "1.000000", UserID: "U2"})
	_, cmd := a.Update(ThreadRepliesLoadedMsg{ThreadTS: "1.000000", Replies: fetched})
	feed(t, a, cmd, 0)
	feed(t, a, tick, 0)
	if len(*calls) != 1 || (*calls)[0] != "th:C1/1.000000/3.000000" {
		t.Errorf("marks = %v, want the fetch's alone", *calls)
	}
}

// A conversation selected from a view that covered it is entered by its
// selection, however the selection reaches slk: as a key's answer held
// as the terminal's while a page reads, as a page command's answer, or
// inside the page's own click on the row. The way back stages no mark of
// its own beside the entry's: staged from the cache the selection drew,
// it went out after the fetch's mark and moved Slack's cursor back to
// the cache's newest message.
func TestASelectionFromAViewIsNotAlsoAReturn(t *testing.T) {
	selected := ChannelSelectedMsg{ID: "C1", Name: "kiosk-app", Type: "channel", TeamID: "T1", KeepFocus: true}
	for _, c := range []struct {
		name string
		msg  func(a *App) tea.Msg
	}{
		{"a key's answer while a page reads", func(*App) tea.Msg {
			return terminalCausedMsg{msg: selected, cause: terminalCause{at: time.Now(), now: time.Now}}
		}},
		{"a page command's answer", func(*App) tea.Msg {
			return pageCausedMsg{msg: selected, cause: pageCause{id: "a1", kind: gui.ActionOpenConversation, at: time.Now()}}
		}},
		{"the page's click on the row", func(a *App) tea.Msg { return pageActionMsg(a, openConversation("o1", "T1", "C1")) }},
	} {
		for _, view := range coveringViews[:3] {
			t.Run(c.name+", from "+view.name, func(t *testing.T) {
				app, _ := listApp(t, &listReads{state: map[string]core.ReadState{}}, listItems...)
				app.inTmux = false
				app.markFlushDebounce = time.Millisecond
				cached := []messages.MessageItem{{TS: "3.0", UserID: "U2"}}
				var marks []string
				setChannelFuncsForTest(app, core.ChannelServiceFuncs{
					ReadCache: func(ids.ChannelID) []messages.MessageItem { return cached },
					// The service's fetch marks the entry itself, at Slack's newest.
					Fetch: func(ch ids.ChannelID, _ string) core.Msg {
						return MessagesLoadedMsg{ChannelID: string(ch), Messages: append(cached, messages.MessageItem{TS: "9.0", UserID: "U2"})}
					},
					MarkRead: func(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
						marks = append(marks, string(ch)+"/"+string(ts))
						return ChannelMarkedReadMsg{ChannelID: string(ch)}
					},
				})
				view.open(app)
				if drawn, _ := app.contentPanesDrawn(); drawn {
					t.Fatal("precondition: the conversation is drawn")
				}
				_, cmd := app.Update(c.msg(app))
				if drawn, _ := app.contentPanesDrawn(); !drawn || app.activeChannelID != "C1" {
					t.Fatalf("after the selection: the conversation drawn %v, active %q", drawn, app.activeChannelID)
				}
				for _, m := range drainCaused(cmd) { // the cause kept, as slk's loop hands it on
					if _, listener := pageCausedInner(m).(threadPageReaderMsg); listener {
						continue
					}
					_, next := app.Update(m)
					feed(t, app, next, 0)
				}
				if len(marks) != 0 {
					t.Errorf("marks %v went out behind the entry's own, from the cache the selection drew; want none", marks)
				}
			})
		}
	}
}

// Viewing slk's herdr tab again is a catch-up as the terminal's focus
// is: a mark staged while the tab was away goes out only for a pane that
// is drawn now. A thread fetched behind the conversation while the tab
// was away (a reconnect's refetch) is not marked when he views the tab;
// its row in Threads stays unread until its pane is drawn.
func TestViewingTheTabAgainMarksOnlyWhatIsDrawn(t *testing.T) {
	a := stackedApp(t, 120)
	calls := wireMarkCapture(t, a)
	for _, m := range []tea.Msg{keyCode(tea.KeyEnter), keyMod(tea.KeyTab, tea.ModShift)} {
		_, cmd := a.Update(m)
		feed(t, a, cmd, 0)
		a.View()
	}
	*calls = nil // the way back to the conversation marked it: not this test's
	ch, thread := a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
	if _, drawn := a.contentPanesDrawn(); !a.threadVisible || drawn {
		t.Fatalf("precondition: threadVisible=%v drawn=%v, want an open thread behind the conversation", a.threadVisible, drawn)
	}
	a.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: ch, ThreadTS: thread, LastReplyTS: "99.000000", Unread: true}})
	unread := func() bool {
		rows := a.threadsView.Summaries()
		return len(rows) == 1 && rows[0].Unread
	}

	a.Update(HerdrTabViewMsg{Viewed: false})
	_, cmd := a.Update(ThreadRepliesLoadedMsg{ThreadTS: thread, Replies: []messages.MessageItem{{TS: "99.000000", ThreadTS: thread, UserID: "U2"}}})
	feed(t, a, cmd, 0)
	_, cmd = a.Update(HerdrTabViewMsg{Viewed: true})
	feed(t, a, cmd, 0)
	if len(*calls) != 0 || !unread() {
		t.Fatalf("with the tab viewed again: marks %v, the Threads row unread %v; want no mark and the row unread", *calls, unread())
	}

	_, cmd = a.Update(keyCode(tea.KeyTab))
	if _, drawn := a.contentPanesDrawn(); !drawn {
		t.Fatal("the thread is not drawn after Tab")
	}
	feed(t, a, cmd, 0)
	if want := "th:" + ch + "/" + thread + "/99.000000"; len(*calls) != 1 || (*calls)[0] != want || unread() {
		t.Errorf("once its pane is drawn: marks %v, the Threads row unread %v; want %s and the row read", *calls, unread(), want)
	}
}

// A staged mark behind the read cursor slk has stored is not sent: sent,
// it would move Slack's cursor back. A mark staged before its pane was
// covered stays in its slot while what arrives underneath no longer
// advances it, and he can read further on another client meanwhile.
func TestAStagedMarkBehindTheStoredCursorIsNotSent(t *testing.T) {
	a := stackedApp(t, 200)
	a.inTmux = false
	a.markFlushDebounce = time.Millisecond
	var marks []string
	channelCursor, threadCursor := "", "" // as Slack's marked events write them
	a.readStateReader = func() map[string]core.ReadState {
		return map[string]core.ReadState{"C1": {LastReadTS: channelCursor}}
	}
	setChannelFuncsForTest(a, core.ChannelServiceFuncs{
		MarkRead: func(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
			marks = append(marks, "ch:"+string(ch)+"/"+string(ts))
			return nil
		},
	})
	a.SetThreadService(core.NewThreadService(core.ThreadServiceFuncs{
		Mark: func(ch ids.ChannelID, thread ids.ThreadTS, ts ids.MessageTS) core.Cmd {
			marks = append(marks, "th:"+string(ch)+"/"+string(thread)+"/"+string(ts))
			return func() core.Msg {
				return ThreadMarkedLocalMsg{ChannelID: string(ch), ThreadTS: string(thread), TS: string(ts)}
			}
		},
		ThreadLastRead: func(ids.ChannelID, ids.ThreadTS) string { return threadCursor },
	}))
	updateAndRender(t, a, keyCode(tea.KeyEnter))
	ch, thread := a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
	if c, th := a.contentPanesDrawn(); !c || !th {
		t.Fatalf("precondition: the conversation drawn %v, the thread %v; want both", c, th)
	}

	// Seen and staged, then a picture covers both panes inside the wait.
	_, tick := a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "96.000000", UserID: "U2"}})
	a.Update(NewMessageMsg{ChannelID: ch, Message: messages.MessageItem{TS: "97.000000", ThreadTS: thread, UserID: "U2"}})
	coveringViews[3].open(a)
	a.View()
	a.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "98.000000", UserID: "U2"}})
	a.Update(NewMessageMsg{ChannelID: ch, Message: messages.MessageItem{TS: "99.000000", ThreadTS: thread, UserID: "U2"}})
	if a.pendingChannelMark.ts != "96.000000" || a.pendingThreadMark.ts != "97.000000" {
		t.Fatalf("staged %+v and %+v, want the two seen before the picture", a.pendingChannelMark, a.pendingThreadMark)
	}
	channelCursor, threadCursor = "98.000000", "99.000000" // he read both on another client

	feed(t, a, tick, 0)
	if len(marks) != 0 {
		t.Errorf("marks %v went out behind the cursors Slack has (C1 at 98.000000, the thread at 99.000000); want none", marks)
	}
}
