package ui

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// Every action of the page's table, posted bare (no arguments, so no
// choice of the reader's in it), leaves the terminal as it was once its
// answers have come, but that a read of more rows may add rows to a list,
// its selection staying on its item (shows). A bare post is all this
// sees: an action that needs arguments is mostly refused bare, so the
// reads the page posts with real arguments are held to the same rule by
// TestPostedAloneOnlyReadsSavesOrReportsWhatTheReaderSees. The rows whose purpose is to move the terminal even posted
// bare are listed with why; every other row, a quiet one or one added
// later included, is walked.
var movesTheTerminal = map[string]string{
	gui.ActionAttach:           "a file comes only by upload, so the page's door refuses a bare one",
	gui.ActionCloseThread:      "closes slk's thread, as its key does",
	gui.ActionOpenConversation: "opens the conversation, as the list's Enter does",
	gui.ActionToggleActivity:   "opens the Activity view, which reads its feed as it opens",
	gui.ActionHideAuthor:       "hides the message's author, as its key does",
	gui.ActionMarkUnread:       `marks the conversation unread, and says "Marked unread" as its key does`,
}

func TestPageActionsPostedBareLeaveTheTerminalAlone(t *testing.T) {
	noToastTimers(t)
	for _, typ := range slices.Sorted(maps.Keys(pageActions)) {
		if _, ok := movesTheTerminal[typ]; ok {
			continue
		}
		t.Run(typ, func(t *testing.T) {
			w := parityApp(t, &parityOutside{})
			w.otherLists()
			before, beforeRows := w.shows()
			id, answers := w.postUnanswered(typ, bareTarget(pageActions[typ].targets), &struct{}{})
			w.answer(answers)
			after, afterRows := w.shows()
			var diffs []string
			for _, f := range sortedKeys(before) {
				if before[f] != after[f] {
					diffs = append(diffs, fmt.Sprintf("%s:\n  before %q\n  after  %q", f, before[f], after[f]))
				}
			}
			for f, rows := range beforeRows {
				if !keepsInOrder(afterRows[f], rows) {
					diffs = append(diffs, fmt.Sprintf("%s lost rows:\n  before %q\n  after  %q", f, rows, afterRows[f]))
				}
			}
			if len(diffs) > 0 {
				t.Errorf("%s posted bare (outcome %+v) moved the terminal:\n%s", typ, w.outcome(id), strings.Join(diffs, "\n"))
			}
		})
	}
}

// bareTarget is where a bare post of an action names: a message, the
// thread, the conversation or the workspace slk shows, as targets allows.
func bareTarget(k pageTargets) gui.Target {
	switch k {
	case threadTargets:
		return onThreadOf("2.0")
	case channelTargets, threadOrChannelTargets:
		return onChannelOf("1.0")
	case conversationTargets, draftTargets:
		return theChannel
	}
	return theTeam
}

// otherLists loads slk's Activity and Threads views with lists other than
// the ones their fakes answer, the keyboard off their first rows, so a
// read whose answer lands in them shows.
func (w *parityWorld) otherLists() {
	a := w.app
	feed := viewActivity()
	a.activityView.SetItems([]core.ActivityItem{feed[1], {Key: "a0", Type: "at_user", ChannelID: "C2", TS: "11.0", FeedTS: "40.0", AuthorID: "U9"}, feed[0]})
	a.activityView.MoveDown()
	a.threadsView.SetSummaries([]core.ThreadSummary{
		{ChannelID: "C2", ChannelName: "launches", ChannelType: "channel", ThreadTS: "100.0", ParentTS: "100.0", ParentText: "launch day", ParentUserID: "U9", ReplyCount: 1, LastReplyTS: "101.0", LastReplyBy: "U9"},
		{ChannelID: "C1", ChannelName: "general", ChannelType: "channel", ThreadTS: "1.0", ParentTS: "1.0", ParentText: "totals are off", ParentUserID: "U9", ReplyCount: 2, LastReplyTS: "3.0", LastReplyBy: "U9"},
	})
	a.threadsView.MoveDown()
}

// terminal is what the terminal shows: the parity state (where slk is,
// its mode and focus, each pane's list and selection, the boxes and the
// drafts) and the lists and selections of the views slk shows in place
// of a conversation, and of the sidebar.
func (w *parityWorld) terminal() parityState {
	a := w.app
	s := w.state()
	var keys []string
	for _, it := range a.activityView.Items() {
		keys = append(keys, fmt.Sprintf("%s read %v", it.Key, !it.IsUnread))
	}
	sel, _ := a.activityView.SelectedItem()
	s["activity view"] = fmt.Sprintf("%q selected %s unread only %v", keys, sel.Key, a.activityView.UnreadOnly())
	var threads []string
	for _, th := range a.threadsView.Summaries() {
		threads = append(threads, th.ChannelID+"/"+th.ThreadTS)
	}
	ch, th, _ := a.threadsView.Selected()
	s["threads view"] = fmt.Sprintf("%q selected %s/%s", threads, ch, th)
	row, _ := a.draftsView.Selected()
	s["drafts view"] = fmt.Sprintf("%d rows selected %d", len(a.draftsView.Rows()), row)
	var items []string
	for _, it := range a.sidebar.Items() {
		items = append(items, it.ID)
	}
	s["sidebar"] = fmt.Sprintf("%q", items)
	return s
}
