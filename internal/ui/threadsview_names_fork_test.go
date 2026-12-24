package ui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
)

// A Threads row names who started its thread, and slk may have met that
// person in no conversation it showed. Until Slack says who it is the
// row shows the id, in the terminal and on the page alike, as a message
// from an author slk has no name for does. The name's arrival is all it
// takes for both to show the name, and the id no more.
func TestThreadsRowShowsANameThatArrives(t *testing.T) {
	app, _, _ := viewsApp(t)
	app.Update(ThreadsListLoadedMsg{TeamID: "T1", Summaries: append(viewThreads(),
		core.ThreadSummary{ChannelID: "C2", ChannelName: "kiosk", ChannelType: "channel", ThreadTS: "30.0", ParentTS: "30.0", ParentUserID: "U0DANA", ParentText: "the dock door sticks", ReplyCount: 1, LastReplyTS: "31.0", LastReplyBy: "U0DANA"})})
	showView(app, "threads")
	shows := func() (terminal, page string) {
		app.Update(threadPageNoopMsg{})
		page, _, _ = app.threadPage.store.Part("view-threads")
		return screenText(app), page
	}
	terminal, page := shows()
	if !strings.Contains(terminal, "U0DANA") || !strings.Contains(page, "U0DANA") {
		t.Fatalf("the row of someone slk has no name for: terminal shows the id %v, page shows the id %v\n%s", strings.Contains(terminal, "U0DANA"), strings.Contains(page, "U0DANA"), terminal)
	}

	app.Update(UserResolvedMsg{TeamID: "T1", UserID: "U0DANA", DisplayName: "Dana Ito"})
	terminal, page = shows()
	for where, text := range map[string]string{"terminal": terminal, "page": page} {
		if !strings.Contains(text, "Dana Ito") || strings.Contains(text, "U0DANA") {
			t.Errorf("after the name arrived the %s shows the name %v and the id %v:\n%s", where, strings.Contains(text, "Dana Ito"), strings.Contains(text, "U0DANA"), text)
		}
	}
}
