package ui

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// What the page may post with no act of the reader's (internal/gui's
// postedAlone) is reads, the page's own saves and what the reader sees,
// each held to what its kind may do, by what it does: each
// listed type is posted with real arguments in the parity world, with a
// channel and a thread read mark staged, and once its answers have come
// and slk has flushed the marks:
//   - a read calls Slack only to read (parityReadCalls), sends no read
//     mark and leaves the terminal as it was, but that a read of more
//     rows may add rows to a list, the terminal's selection staying on
//     its item;
//   - draft, the page's own save, writes only slk's box for its target
//     and that box's draft, and calls only that draft's save to Slack, as
//     the terminal's box does;
//   - look, what the reader sees, marks read only what the page reported
//     it shows, as the terminal's focus does.
//
// A listed type with no case here is posted bare at the reader's own
// message and held to a read's rule, so a write listed by mistake fails
// whatever slk marks it.
func TestPostedAloneOnlyReadsSavesOrReportsWhatTheReaderSees(t *testing.T) {
	noToastTimers(t)
	type kase struct {
		name   string
		target gui.Target
		args   any
		setup  func(w *parityWorld)
		// changes is the fields of the terminal the type may change, and
		// calls the calls outside it may make; a read may make the calls
		// that read (parityReadCalls) and change nothing but its lists.
		changes []string
		calls   func(call string) bool
		// must is a call it has to make, so the case tests something.
		must string
	}
	draftTo := func(key string) func(string) bool {
		return func(c string) bool { return strings.HasPrefix(c, "drafts.save "+key+" ") }
	}
	cases := map[string][]kase{
		gui.ActionDraft: {
			{name: "into the conversation", target: theChannel, args: &gui.Draft{Page: "pg1", Seq: 1, Text: "hello from the page", Typed: true},
				changes: []string{"box C1/", "draft C1/"}, calls: draftTo("T1/C1/")},
			{name: "into a conversation slk does not show", target: gui.Target{TeamID: "T1", ChannelID: "C3"}, args: &gui.Draft{Page: "pg1", Seq: 1, Text: "into C3", Typed: true},
				calls: draftTo("T1/C3/")},
		},
		gui.ActionLook: {
			{name: "the conversation", target: theTeam, args: &gui.Look{Page: "pg1", Seen: []string{"C1/"}},
				changes: []string{"marks staged"}, calls: func(c string) bool { return c == "conversations.mark C1 7.0" }, must: "conversations.mark C1 7.0"},
			{name: "the thread", target: theTeam, args: &gui.Look{Page: "pg1", Seen: []string{"C1/1.0"}},
				changes: []string{"marks staged"}, calls: func(c string) bool { return c == "subscriptions.thread.mark C1 1.0 3.0" }, must: "subscriptions.thread.mark C1 1.0 3.0"},
			{name: "a conversation slk does not show", target: theTeam, args: &gui.Look{Page: "pg1", Seen: []string{"C3/"}}},
		},
		gui.ActionOlder:        {{name: "with older history in Slack", target: theChannel, args: &struct{}{}, must: "conversations.history C1 older than 1.0"}},
		gui.ActionNewest:       {{target: theChannel, args: &struct{}{}}},
		gui.ActionCompleteList: {{name: "for the thread's box", target: theThread, args: &struct{}{}}},
		gui.ActionDraftPreview: {{target: theChannel, args: &gui.DraftPreviewAsk{Seq: 1, Text: "*hi* <@U7> :tada: ```x```"}}},
		gui.ActionThreadsMore: {{name: "with a next page in Slack", target: theTeam, args: &struct{}{}, must: `subscriptions.thread.getView T1 "c2"`,
			setup: func(w *parityWorld) {
				w.showViewByKey(func(a *App) { a.sidebar.SelectThreadsRow() })
				w.otherLists()
				w.app.threadsView.SetFirstPage(w.app.threadsView.Summaries(), "c2", false)
				w.app.threadsView.MoveDown()
			}}},
		gui.ActionJumpList:        {{target: theTeam, args: &struct{}{}}},
		gui.ActionEmojiList:       {{name: "for a message", target: onChannelOf("1.0"), args: &struct{}{}}},
		gui.ActionStatusEmojiList: {{target: theTeam, args: &struct{}{}}},
		gui.ActionInboxFetch: {{name: "with the terminal in the Activity view", target: theTeam, args: &struct{}{}, must: "activity.feed T1 limit=50 unread=false",
			setup: func(w *parityWorld) { w.showViewByKey(func(a *App) { a.sidebar.SelectActivityRow() }); w.otherLists() }}},
	}
	for _, typ := range gui.PostedAloneTypes() {
		cs, ok := cases[typ]
		if !ok {
			cs = []kase{{name: "bare, at the reader's own message", target: ownTarget(pageActions[typ].targets), args: &struct{}{}}}
		}
		for _, c := range cs {
			t.Run(strings.TrimSuffix(typ+"/"+c.name, "/"), func(t *testing.T) {
				w := parityApp(t, &parityOutside{})
				w.otherLists()
				w.key(keyPress('k')) // the terminal's selection off the newest message
				if c.setup != nil {
					c.setup(w)
				}
				w.app.pendingChannelMark = pendingChannelMarkState{channelID: "C1", ts: "7.0"}
				w.app.pendingThreadMark = pendingThreadMarkState{channelID: "C1", threadTS: "1.0", ts: "3.0"}
				before, beforeRows := w.shows()
				w.out.forget()
				_, answers := w.postUnanswered(typ, c.target, c.args)
				w.answer(answers)
				w.drain(func() tea.Msg { return pageMarkFlushMsg{} })
				after, afterRows := w.shows()

				read := kindOf(typ) == "read"
				if read { // a read may change and call only what a read may
					c.changes, c.calls = nil, nil
				}
				for _, call := range w.out.calls() {
					if !(read && parityReadCall(call)) && (c.calls == nil || !c.calls(call)) {
						t.Errorf("calls %q, which a %s may not", call, kindOf(typ))
					}
				}
				if c.must != "" && !slices.Contains(w.out.calls(), c.must) {
					t.Errorf("never calls %q (calls %q): the case tests nothing", c.must, w.out.calls())
				}
				for _, f := range sortedKeys(before) {
					if before[f] != after[f] && !slices.Contains(c.changes, f) {
						t.Errorf("%s changed, which a %s may not:\n  before %q\n  after  %q", f, kindOf(typ), before[f], after[f])
					}
				}
				grew := map[string]string{}
				for f, rows := range afterRows {
					if len(rows) != len(beforeRows[f]) {
						grew[f] = fmt.Sprintf("%d -> %d", len(beforeRows[f]), len(rows))
					}
				}
				t.Logf("calls %q; rows %v", w.out.calls(), grew)
				for f, rows := range beforeRows {
					if !keepsInOrder(afterRows[f], rows) {
						t.Errorf("%s lost rows, which a %s may not:\n  before %q\n  after  %q", f, kindOf(typ), rows, afterRows[f])
					}
				}
			})
		}
		if typ != gui.ActionDraft && typ != gui.ActionLook && !pageActions[typ].reads {
			t.Errorf("the page may post %q with no act of the reader's, but slk does not mark it a read (pageAction.reads)", typ)
		}
	}
}

// kindOf is what the page posting typ alone may be.
func kindOf(typ string) string {
	switch typ {
	case gui.ActionDraft:
		return "save of the page's own"
	case gui.ActionLook:
		return "report of what the reader sees"
	}
	return "read"
}

// ownTarget is where a bare post names, at the reader's own message when
// targets has one.
func ownTarget(k pageTargets) gui.Target {
	switch k {
	case threadTargets:
		return onThreadOf("2.0")
	case channelTargets, threadOrChannelTargets:
		return onChannelOf("5.0")
	case conversationTargets, draftTargets:
		return theChannel
	}
	return theTeam
}

// parityReadCall says call, as the parity fakes write it, only reads.
func parityReadCall(call string) bool {
	for _, read := range []string{"conversations.history ", "conversations.replies ", "conversations.members ", "subscriptions.thread.getView ",
		"activity.feed ", "activity bodies ", "drafts.list ", "shortcuts.list ", "search.messages ", "search channels ", "search cache ",
		"messaging capability ", "chat.getPermalink "} {
		if strings.HasPrefix(call, read) {
			return true
		}
	}
	return false
}

// keepsInOrder says after holds every row of before, in its order.
func keepsInOrder(after, before []string) bool {
	i := 0
	for _, r := range after {
		if i < len(before) && r == before[i] {
			i++
		}
	}
	return i == len(before)
}

// shows is what the terminal shows (terminal), with each box and draft
// on its own, the read marks slk has staged, and each list of rows on
// its own with only its selection left in the fields, so a list may grow
// while its selection stays.
func (w *parityWorld) shows() (parityState, map[string][]string) {
	a := w.app
	s := w.terminal()
	rows := map[string][]string{}
	for f, ms := range map[string][]messages.MessageItem{
		"channel messages": a.messagepane.Messages(),
		"thread messages":  append([]messages.MessageItem{a.threadPanel.ParentMsg()}, a.threadPanel.Replies()...),
	} {
		for _, m := range ms {
			rows[f] = append(rows[f], parityMessagesOf([]messages.MessageItem{m}))
		}
		delete(s, f)
	}
	for _, it := range a.activityView.Items() {
		rows["activity view"] = append(rows["activity view"], fmt.Sprintf("%s read %v", it.Key, !it.IsUnread))
	}
	for _, th := range a.threadsView.Summaries() {
		rows["threads view"] = append(rows["threads view"], th.ChannelID+"/"+th.ThreadTS)
	}
	sel, _ := a.activityView.SelectedItem()
	s["activity view"] = fmt.Sprintf("selected %s unread only %v", sel.Key, a.activityView.UnreadOnly())
	ch, th, _ := a.threadsView.Selected()
	s["threads view"] = fmt.Sprintf("selected %s/%s", ch, th)
	delete(s, "boxes")
	s["box C1/"] = fmt.Sprintf("%q files %v", a.compose.Value(), parityFiles2(a.compose.Attachments()))
	s["box C1/1.0"] = fmt.Sprintf("%q files %v broadcast %v", a.threadCompose.Value(), parityFiles2(a.threadCompose.Attachments()), a.threadCompose.Broadcast())
	delete(s, "drafts")
	for _, key := range []core.DraftKey{{TeamID: "T1", ChannelID: "C1"}, {TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}} {
		_, synced := a.drafts.synced[key]
		_, observed := a.drafts.observed[key]
		s["draft "+key.ChannelID+"/"+key.ThreadTS] = fmt.Sprintf("gen %d synced %v observed %v touched %v", a.drafts.genPtr(key).Load(), synced, observed, a.drafts.touched[key] > 0)
	}
	s["draft rows"] = fmt.Sprintf("%d", len(a.drafts.rows["T1"]))
	s["marks staged"] = fmt.Sprintf("%+v %+v", a.pendingChannelMark, a.pendingThreadMark)
	return s, rows
}
