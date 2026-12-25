package ui

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
	"github.com/gammons/slk/internal/ui/workspace"
)

// fakeInbox is the cache as the Inbox reads it, held in memory, counting
// the reads.
type fakeInbox struct {
	asks, written, reacted, newest []core.InboxMessage
	done                           []core.InboxDone
	reads                          int
	marks                          []string // "<channel>/<thread> <ask>"
	markErr                        error
}

func (f *fakeInbox) InboxAsks(team, since string) ([]core.InboxMessage, error) {
	f.reads++
	return slices.DeleteFunc(slices.Clone(f.asks), func(m core.InboxMessage) bool { return m.TS < since }), nil
}

func (f *fakeInbox) InboxWritten(team, user, since string) ([]core.InboxMessage, error) {
	return slices.DeleteFunc(slices.Clone(f.written), func(m core.InboxMessage) bool { return m.TS < since }), nil
}

func (f *fakeInbox) InboxReacted(user, since string) ([]core.InboxMessage, error) {
	return slices.Clone(f.reacted), nil
}

func (f *fakeInbox) InboxNewest(ids []string) ([]core.InboxMessage, error) {
	var out []core.InboxMessage
	for _, m := range f.newest {
		if slices.Contains(ids, m.ChannelID) {
			out = append(out, m)
		}
	}
	return out, nil
}

func (f *fakeInbox) InboxDone(team string) ([]core.InboxDone, error) {
	return slices.Clone(f.done), nil
}

func (f *fakeInbox) MarkInboxDone(team, channel, thread, ask string) (*core.InboxDone, error) {
	if f.markErr != nil {
		return nil, f.markErr
	}
	f.marks = append(f.marks, channel+"/"+thread+" "+ask)
	var replaced *core.InboxDone
	if i := slices.IndexFunc(f.done, func(d core.InboxDone) bool { return d.ChannelID == channel && d.ThreadTS == thread }); i >= 0 {
		replaced = &core.InboxDone{}
		*replaced = f.done[i]
		f.done = slices.Delete(f.done, i, i+1)
	}
	f.done = append(f.done, core.InboxDone{ChannelID: channel, ThreadTS: thread, AskTS: ask, DoneAt: time.Now().Unix()})
	return replaced, nil
}

func (f *fakeInbox) UnmarkInboxDone(team, channel, thread, ask string, replaced *core.InboxDone) error {
	i := slices.IndexFunc(f.done, func(d core.InboxDone) bool { return d.ChannelID == channel && d.ThreadTS == thread && d.AskTS == ask })
	if i < 0 {
		return nil
	}
	if replaced == nil {
		f.done = slices.Delete(f.done, i, i+1)
	} else {
		f.done[i] = *replaced
	}
	return nil
}

// ago is the ts of a message d ago, n telling apart two of one second.
func ago(d time.Duration, n int) string {
	return fmt.Sprintf("%d.%06d", time.Now().Add(-d).Unix(), n)
}

// inboxApp is an App in T1 (the reader is U9) with listItems in its
// sidebar, read state from reads, the Inbox reading store, and the page
// reading it.
func inboxApp(t testing.TB, store *fakeInbox, reads *listReads) (*App, string) {
	t.Helper()
	return inboxAppWith(t, store, reads, listItems)
}

// inboxAppWith is inboxApp with items in the sidebar.
func inboxAppWith(t testing.TB, store *fakeInbox, reads *listReads, items []sidebar.ChannelItem) (*App, string) {
	t.Helper()
	app := newTestApp(t, withSize(160, 50), withActiveTeam("T1"),
		withWorkspaces(workspace.WorkspaceItem{ID: "T1", Name: "Tidewater Bikes"}), withChannels(items...))
	app.currentUserID = "U9"
	app.readStateReader = reads.read
	app.sidebar.SetReadStateReader(reads.read)
	app.sidebar.SetActiveChannelID("C1")
	app.activeChannelID = "C1"
	for id, name := range map[string]string{"U1": "Ines Okafor", "U2": "Dario Brandt", "U9": "Rowan", "UBOT": "Claude"} {
		app.userNames.Set(id, name)
	}
	app.threadPanel.SetUserNames(app.userNames)
	if store != nil {
		app.SetInboxStore(store)
	}
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")
	app.View()
	_, cmd := app.Update(keyPress('W'))
	update(app, drainCmds(cmd))
	readThreadPage(t, app, calls.opens[0].url)
	return app, calls.opens[0].url
}

// refreshInbox has the Inbox read the cache again, as a new message
// does (TestInbox_CursorMovesReadNothing sends one), and feeds the page.
func refreshInbox(app *App) {
	app.threadPage.inbox.msgGen++
	app.Update(threadPageNoopMsg{})
}

// inboxGroups is the Inbox part's rows by group, each "<key> <reason>".
func inboxGroups(t testing.TB, app *App) map[string][]string {
	t.Helper()
	html, _, _ := app.threadPage.store.Part("inbox")
	out := map[string][]string{}
	for _, sec := range strings.Split(html, `<section class="igroup" data-group="`)[1:] {
		group, _, _ := strings.Cut(sec, `"`)
		for _, m := range regexp.MustCompile(`data-key="([^"]+)"[^>]*>.*?data-reason="([^"]+)"`).FindAllStringSubmatch(sec, -1) {
			out[group] = append(out[group], m[1]+" "+m[2])
		}
	}
	return out
}

// inboxRowHTML is the row keyed key, as the part draws it.
func inboxRowHTML(t testing.TB, app *App, key string) string {
	t.Helper()
	html, _, _ := app.threadPage.store.Part("inbox")
	m := regexp.MustCompile(`<article class="vrow irow" data-key="` + regexp.QuoteMeta(key) + `".*?</article>`).FindString(html)
	return m
}

// trackAgent makes C1's thread at ts the tracked agent thread, the agent
// Claude, its newest message last, in state.
func trackAgent(app *App, ts string, state AgentState, last agentLastMsg, unread ...string) {
	g := &app.agentSidebar
	g.thread = agentThreadState{active: true, channelID: "C1", threadTS: ts, botUserID: "UBOT", selfID: "U9", teamID: "T1",
		agentName: "Claude", title: "#kiosk-app Fix the label wrap"}
	g.lastMsg = last
	g.working = state == AgentWorking
	g.statusText = ""
	if state == AgentWorking {
		g.statusText = "is thinking…"
	}
	g.workingJudge = workingJudgeState{judgedKey: workingJudgeKey(last), state: state}
	g.unread = nil
	for _, u := range unread {
		g.addUnread(u)
	}
}

// Each reason slk can know puts its conversation or thread in Waiting,
// strongest first, with who asked and what: a mention in a channel (the
// cache's counted message) and in a thread (the Activity feed), a direct
// message (counted, or unread before slk ran), a mention slk knows only
// by the count, and the agent waiting. An app's direct message is not
// asked of the reader.
func TestInbox_Reasons(t *testing.T) {
	inC2, inD1, inA1 := ago(3*time.Hour, 1), ago(2*time.Hour, 1), ago(time.Hour, 1)
	thread, inThread := ago(5*time.Hour, 1), ago(30*time.Minute, 1)
	inG1 := ago(20*time.Minute, 1)
	store := &fakeInbox{
		asks: []core.InboxMessage{
			{ChannelID: "C2", TS: inC2, UserID: "U1", Text: "can you check the *kiosk* labels?"},
			{ChannelID: "D1", TS: inD1, UserID: "U1", Text: "lunch at noon?"},
			{ChannelID: "A1", TS: inA1, UserID: "UBOT", Text: "your build passed"},
		},
		newest: []core.InboxMessage{{ChannelID: "G1", TS: inG1, UserID: "U2", Text: "who has the van keys"}},
	}
	reads := &listReads{state: map[string]core.ReadState{
		"G1": {HasUnread: true, MentionCount: 1, LatestTS: inG1},
		"C3": {HasUnread: true, MentionCount: 1, LastReadTS: ago(48*time.Hour, 1)},
	}}
	app, _ := inboxApp(t, store, reads)
	app.Update(ActivityListLoadedMsg{TeamID: "T1", Items: []core.ActivityItem{
		{Key: "a1", Type: "at_user", ChannelID: "C1", ThreadTS: thread, TS: inThread, AuthorID: "U2", IsUnread: true},
		{Key: "a2", Type: "message_reaction", ChannelID: "C1", TS: inThread},
	}})
	app.activityView.SetBodies(map[string]core.ActivityMessage{core.ActivityMsgKey("C1", inThread): {Text: "<@U9> the pier names wrap", UserID: "U2"}})
	waitsAt := ago(10*time.Minute, 1)
	trackAgent(app, ago(6*time.Hour, 1), AgentBlocked, agentLastMsg{ts: waitsAt, authorID: "UBOT", text: "Ship it with 2.14, or hold it?"})
	refreshInbox(app)

	agent := "C1/" + app.agentSidebar.thread.threadTS
	want := []string{
		agent + " agent-waits",
		"C1/" + thread + " mention",
		"C2/ mention",
		"C3/ mention",
		"G1/ dm",
		"D1/ dm",
	}
	if got := inboxGroups(t, app)["waiting"]; !slices.Equal(got, want) {
		t.Errorf("waiting\n got %v\nwant %v", got, want)
	}
	for key, parts := range map[string][]string{
		agent:          {`<span class="by">Claude</span>`, "Ship it with 2.14, or hold it?", `<span class="tag">Thread</span>`, "Fix the label wrap", `data-message="` + waitsAt + `"`},
		"C1/" + thread: {`<span class="by">Dario Brandt</span>`, "the pier names wrap", `data-message="` + inThread + `"`},
		"C2/":          {`<span class="by">Ines Okafor</span>`, "<strong>kiosk</strong>", `data-message="` + inC2 + `"`, "launch-checklist"},
		"C3/":          {`data-message=""`, "pricing-review"},
		"G1/":          {`<span class="by">Dario Brandt</span>`, "who has the van keys", `data-message="` + inG1 + `"`},
		"D1/":          {"lunch at noon?", `data-message="` + inD1 + `"`},
	} {
		row := inboxRowHTML(t, app, key)
		for _, p := range parts {
			if !strings.Contains(row, p) {
				t.Errorf("%s lacks %q:\n%s", key, p, row)
			}
		}
	}
	if list, _ := pageListHTML(t, app); !strings.Contains(list, `data-view="inbox"><span class="g" aria-hidden="true"><svg`) ||
		!strings.Contains(list, `<span class="pill" aria-label="6 wait for you">6</span>`) {
		t.Errorf("the list's Inbox row lacks its count:\n%s", list)
	}
}

// The Inbox leaves out what a hidden author wrote, as the terminal's
// panes do: their ask does not wait or count, and no row shows their
// words or names them, for a rule everywhere or in one conversation,
// added while the page shows the Inbox. Every place a row takes a
// message's words from has a hidden author here: the cache's asks, the
// Activity feed's mention, a guessed direct message's and an unread
// conversation's newest message, and the agent's last message.
func TestInbox_LeavesOutHiddenAuthors(t *testing.T) {
	inC2, inD1, newC2 := ago(3*time.Hour, 1), ago(2*time.Hour, 1), ago(90*time.Minute, 1)
	thread, inThread, inG1 := ago(5*time.Hour, 1), ago(30*time.Minute, 1), ago(20*time.Minute, 1)
	for _, c := range []struct {
		name    string
		rule    core.SuppressRule
		gone    []string // what the Inbox no longer shows
		waiting []string
	}{
		{"a person everywhere", core.SuppressRule{AuthorID: "U1"},
			[]string{"<strong>kiosk</strong>", "lunch at noon", "the pier signs", `<span class="by">Ines Okafor</span>`},
			[]string{"agent", "C1/" + thread + " mention", "G1/ dm"}},
		{"a person in one conversation", core.SuppressRule{AuthorID: "U2", ChannelID: "C1"},
			[]string{"the pier names wrap"},
			[]string{"agent", "C2/ mention", "G1/ dm", "D1/ dm"}},
		{"a person everywhere, the newest of a direct message", core.SuppressRule{AuthorID: "U2"},
			[]string{"the pier names wrap", "who has the van keys", `<span class="by">Dario Brandt</span>`},
			[]string{"agent", "C2/ mention", "D1/ dm", "G1/ dm"}},
		{"the agent in its conversation", core.SuppressRule{AuthorID: "UBOT", ChannelID: "C1"},
			[]string{"Ship it with 2.14"},
			[]string{"agent", "C1/" + thread + " mention", "C2/ mention", "G1/ dm", "D1/ dm"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			store := &fakeInbox{
				asks: []core.InboxMessage{
					{ChannelID: "C2", TS: inC2, UserID: "U1", Text: "can you check the *kiosk* labels?"},
					{ChannelID: "D1", TS: inD1, UserID: "U1", Text: "lunch at noon?"},
				},
				newest: []core.InboxMessage{
					{ChannelID: "G1", TS: inG1, UserID: "U2", Text: "who has the van keys"},
					{ChannelID: "C2", TS: newC2, UserID: "U1", Text: "and the pier signs"},
				},
			}
			reads := &listReads{state: map[string]core.ReadState{
				"G1": {HasUnread: true, MentionCount: 1, LatestTS: inG1},
				"C2": {HasUnread: true, LatestTS: newC2},
			}}
			app, _ := inboxApp(t, store, reads)
			hidden := &fakeSuppression{set: core.NewSuppression(nil)}
			app.SetSuppressionService(hidden.service())
			app.Update(ActivityListLoadedMsg{TeamID: "T1", Items: []core.ActivityItem{
				{Key: "a1", Type: "at_user", ChannelID: "C1", ThreadTS: thread, TS: inThread, AuthorID: "U2", IsUnread: true}}})
			app.activityView.SetBodies(map[string]core.ActivityMessage{core.ActivityMsgKey("C1", inThread): {Text: "<@U9> the pier names wrap", UserID: "U2"}})
			trackAgent(app, ago(6*time.Hour, 1), AgentBlocked, agentLastMsg{ts: ago(10*time.Minute, 1), authorID: "UBOT", text: "Ship it with 2.14, or hold it?"})
			refreshInbox(app)
			agent := "C1/" + app.agentSidebar.thread.threadTS + " agent-waits"
			if got := inboxGroups(t, app)["waiting"]; len(got) != 5 {
				t.Fatalf("before the rule, waiting %v: the case tests nothing", got)
			}

			hidden.set = hidden.set.With(c.rule)
			app.Update(threadPageNoopMsg{})
			want := slices.Clone(c.waiting)
			want[0] = agent
			if got := inboxGroups(t, app)["waiting"]; !slices.Equal(got, want) {
				t.Errorf("waiting\n got %v\nwant %v", got, want)
			}
			html, _, _ := app.threadPage.store.Part("inbox")
			for _, words := range c.gone {
				if strings.Contains(html, words) {
					t.Errorf("the Inbox still shows %q", words)
				}
			}
			n := len(c.waiting)
			if list, _ := pageListHTML(t, app); !strings.Contains(list, fmt.Sprintf(`<span class="pill" aria-label="%d wait for you">%d</span>`, n, n)) {
				t.Errorf("the list's Inbox row does not count %d", n)
			}
		})
	}
}

// An agent that finished with replies the reader has not read waits for
// them, and keeps waiting once they read it: reading answers nothing.
func TestInbox_AgentFinished(t *testing.T) {
	store := &fakeInbox{}
	app, _ := inboxApp(t, store, &listReads{})
	reply := ago(5*time.Minute, 1)
	trackAgent(app, ago(time.Hour, 1), AgentIdle, agentLastMsg{ts: reply, authorID: "UBOT", text: "Done: the labels fit."}, reply)
	refreshInbox(app)
	key := "C1/" + app.agentSidebar.thread.threadTS
	if got := inboxGroups(t, app)["waiting"]; !slices.Equal(got, []string{key + " agent-finished"}) {
		t.Fatalf("waiting %v", got)
	}
	app.markAgentThreadRead("T1", "C1", app.agentSidebar.thread.threadTS)
	refreshInbox(app)
	if got := inboxGroups(t, app)["waiting"]; !slices.Equal(got, []string{key + " agent-finished"}) {
		t.Errorf("read, waiting %v", got)
	}
	store.written = []core.InboxMessage{{ChannelID: "C1", ThreadTS: app.agentSidebar.thread.threadTS, TS: ago(time.Minute, 1), UserID: "U9"}}
	refreshInbox(app)
	if got := inboxGroups(t, app); len(got["waiting"]) != 0 || !slices.Equal(got["earlier"], []string{key + " replied"}) {
		t.Errorf("answered, groups %v", got)
	}
}

// A row leaves Waiting when the reader answers it, and only then: a
// message of theirs after the ask, where it was asked or in the thread
// it starts, or their reaction on the asking message; a message before
// it, in another thread, or reading, answers nothing.
func TestInbox_LeavingRule(t *testing.T) {
	ask, thread, inThread := ago(2*time.Hour, 1), ago(5*time.Hour, 1), ago(time.Hour, 1)
	for _, c := range []struct {
		name    string
		written []core.InboxMessage
		reacted []core.InboxMessage
		read    bool
		waiting []string
	}{
		{"nothing", nil, nil, false, []string{"C1/" + thread + " mention", "C2/ mention"}},
		{"read", nil, nil, true, []string{"C1/" + thread + " mention", "C2/ mention"}},
		{"wrote after, in the conversation", []core.InboxMessage{{ChannelID: "C2", TS: ago(time.Minute, 1)}}, nil, false, []string{"C1/" + thread + " mention"}},
		{"wrote after, in the asking message's thread", []core.InboxMessage{{ChannelID: "C2", ThreadTS: ask, TS: ago(time.Minute, 1)}}, nil, false, []string{"C1/" + thread + " mention"}},
		{"wrote before", []core.InboxMessage{{ChannelID: "C2", TS: ago(3*time.Hour, 1)}}, nil, false, []string{"C1/" + thread + " mention", "C2/ mention"}},
		{"wrote in another thread", []core.InboxMessage{{ChannelID: "C2", ThreadTS: ago(4*time.Hour, 1), TS: ago(time.Minute, 1)}}, nil, false, []string{"C1/" + thread + " mention", "C2/ mention"}},
		{"reacted", nil, []core.InboxMessage{{ChannelID: "C2", TS: ask}}, false, []string{"C1/" + thread + " mention"}},
		{"reacted to another", nil, []core.InboxMessage{{ChannelID: "C2", TS: ago(4*time.Hour, 1)}}, false, []string{"C1/" + thread + " mention", "C2/ mention"}},
		{"answered in the thread", []core.InboxMessage{{ChannelID: "C1", ThreadTS: thread, TS: ago(time.Minute, 1)}}, nil, false, []string{"C2/ mention"}},
		{"wrote in the thread's conversation", []core.InboxMessage{{ChannelID: "C1", TS: ago(time.Minute, 1)}}, nil, false, []string{"C1/" + thread + " mention", "C2/ mention"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			store := &fakeInbox{asks: []core.InboxMessage{{ChannelID: "C2", TS: ask, UserID: "U1", Text: "check the labels?"}}}
			reads := &listReads{state: map[string]core.ReadState{"C2": {HasUnread: true, MentionCount: 1}}}
			app, _ := inboxApp(t, store, reads)
			app.Update(ActivityListLoadedMsg{TeamID: "T1", Items: []core.ActivityItem{
				{Key: "a1", Type: "at_user", ChannelID: "C1", ThreadTS: thread, TS: inThread, AuthorID: "U2"},
			}})
			store.written, store.reacted = c.written, c.reacted
			if c.read {
				reads.state = map[string]core.ReadState{}
				app.notifyReadStateChanged()
				app.Update(threadPageNoopMsg{})
			} else {
				refreshInbox(app)
			}
			if got := inboxGroups(t, app)["waiting"]; !slices.Equal(got, c.waiting) {
				t.Errorf("waiting\n got %v\nwant %v", got, c.waiting)
			}
		})
	}
}

// A mention in the Activity feed older than the window stays out of
// the Inbox even while Slack still calls it unread: slk reads the
// reader's answers back only for the window, so an answer from before
// it would not close the row and the answered mention would come back.
func TestInbox_FeedMentionOutsideTheWindow(t *testing.T) {
	thread, old, answer := ago(40*time.Hour, 1), ago(30*time.Hour, 1), ago(26*time.Hour, 1)
	thread2, recent := ago(5*time.Hour, 1), ago(time.Hour, 1)
	store := &fakeInbox{written: []core.InboxMessage{{ChannelID: "C1", ThreadTS: thread, TS: answer}}}
	app, _ := inboxApp(t, store, &listReads{})
	app.Update(ActivityListLoadedMsg{TeamID: "T1", Items: []core.ActivityItem{
		{Key: "a1", Type: "at_user", ChannelID: "C1", ThreadTS: thread, TS: old, AuthorID: "U2", IsUnread: true},
		{Key: "a2", Type: "at_user", ChannelID: "C1", ThreadTS: thread2, TS: recent, AuthorID: "U2", IsUnread: true},
	}})
	refreshInbox(app)
	if got, want := inboxGroups(t, app)["waiting"], []string{"C1/" + thread2 + " mention"}; !slices.Equal(got, want) {
		t.Errorf("waiting\n got %v\nwant %v", got, want)
	}
}

// A row marked done by hand leaves Waiting for Earlier today, the cache
// keeping the newest ask it held; a newer ask brings it back.
func TestInbox_DoneByHandAndANewAsk(t *testing.T) {
	first := ago(2*time.Hour, 1)
	store := &fakeInbox{asks: []core.InboxMessage{{ChannelID: "C2", TS: first, UserID: "U1", Text: "check the labels?"}}}
	app, pageURL := inboxApp(t, store, &listReads{})
	update(app, pageAct(t, app, doneAct(app, "C2", "")))
	if got := pageOutcomeOf(t, pageURL, "i1"); got != "done " {
		t.Fatalf("outcome %q", got)
	}
	if !slices.Equal(store.marks, []string{"C2/ " + first}) {
		t.Errorf("marks %v", store.marks)
	}
	if got := inboxGroups(t, app); len(got["waiting"]) != 0 || !slices.Equal(got["earlier"], []string{"C2/ done"}) {
		t.Errorf("done, groups %v", got)
	}
	second := ago(time.Minute, 1)
	store.asks = append(store.asks, core.InboxMessage{ChannelID: "C2", TS: second, UserID: "U2", Text: "and the pier names?"})
	refreshInbox(app)
	if got := inboxGroups(t, app); !slices.Equal(got["waiting"], []string{"C2/ mention"}) || len(got["earlier"]) != 0 {
		t.Errorf("a new ask, groups %v", got)
	}
	if row := inboxRowHTML(t, app, "C2/"); !strings.Contains(row, "and the pier names?") {
		t.Errorf("the row shows the old ask:\n%s", row)
	}
}

// A row marked done says so in the sidebar's notice, with the row's name
// and Undo; Undo takes the mark out of the cache and the row waits
// again, and the notice goes. A second Undo of the same notice is
// refused.
func TestInbox_DoneByHandShowsANoticeWhoseUndoTakesTheMarkBack(t *testing.T) {
	ask := ago(2*time.Hour, 1)
	store := &fakeInbox{asks: []core.InboxMessage{{ChannelID: "C2", TS: ask, UserID: "U1", Text: "check the labels?"}}}
	app, pageURL := inboxApp(t, store, &listReads{})
	app.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) { return "launch-checklist", "channel", true })
	refreshInbox(app)
	update(app, pageAct(t, app, doneAct(app, "C2", "")))
	n := app.threadPage.pinned.notice
	if n == nil || n.What != "Marked done" || n.Title != "#"+app.threadPage.inbox.rows["C2/"].Conv || !n.Undo || n.Ring != "C2/" {
		t.Fatalf("notice %+v", n)
	}
	undo := gui.Action{Type: gui.ActionUndoThreadMove, ID: "u1", Target: gui.Target{TeamID: "T1", ChannelID: "C2"}, Args: &gui.UndoThreadMove{Move: n.ID}}
	update(app, pageAct(t, app, undo))
	if got := pageOutcomeOf(t, pageURL, "u1"); got != "done " {
		t.Fatalf("undo: outcome %q", got)
	}
	if len(store.done) != 0 {
		t.Errorf("the mark stays: %v", store.done)
	}
	if got := inboxGroups(t, app); !slices.Equal(got["waiting"], []string{"C2/ mention"}) || len(got["earlier"]) != 0 {
		t.Errorf("undone, groups %v", got)
	}
	if app.threadPage.pinned.notice != nil {
		t.Errorf("the notice stays: %+v", app.threadPage.pinned.notice)
	}
	undo.ID = "u2"
	update(app, pageAct(t, app, undo))
	if got := pageOutcomeOf(t, pageURL, "u2"); !strings.HasPrefix(got, "refused ") {
		t.Errorf("a second undo: outcome %q", got)
	}
}

// The notice of a row marked done and the Inbox without that row reach
// the page in one commit, which the page draws in one pass: the commit
// that brings "Marked done" brings the Inbox with the row out of Waiting
// and the list with its Inbox count one less, so no frame shows the
// notice beside a row that still waits.
func TestInbox_DoneByHandNoticeComesWithTheRowGone(t *testing.T) {
	ask := ago(2*time.Hour, 1)
	store := &fakeInbox{asks: []core.InboxMessage{{ChannelID: "C2", TS: ask, UserID: "U1", Text: "check the labels?"}}}
	app, pageURL := inboxApp(t, store, &listReads{})
	svc := newFakePinned() // the sidebar draws the notice once the pins are loaded
	app.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	app.SetPinnedThreadService(svc)
	loadPins(t, app, svc)
	refreshInbox(app)
	inboxCount := func(list string) string {
		return regexp.MustCompile(`data-view="inbox".*?</button>`).FindString(list)
	}
	list, _, _ := app.threadPage.store.Part("list")
	before := inboxCount(list)
	// The sidebar's Slack row counts the same rows (slackCount).
	slackRow := func(pinned string) string {
		return regexp.MustCompile(`data-nav="slack".*?</div>`).FindString(pinned)
	}
	pinnedBefore, _, _ := app.threadPage.store.Part("pinned")
	if !strings.Contains(slackRow(pinnedBefore), "1 new in the Inbox") {
		t.Fatalf("before the mark the sidebar's Slack row does not count the ask: %q", slackRow(pinnedBefore))
	}
	v := app.threadPage.store.Version()
	update(app, pageAct(t, app, doneAct(app, "C2", "")))
	waits := func(inbox string) bool {
		waiting, _, _ := strings.Cut(inbox, `data-group="earlier"`)
		return strings.Contains(waiting, `data-key="C2/"`)
	}
	for _, c := range fetchCommits(t, pageURL, v).Commits {
		inbox, hasInbox := c.Parts["inbox"]
		if !strings.Contains(c.Parts["pinned"], "Marked done") {
			if hasInbox && !waits(inbox) {
				t.Errorf("commit %d takes the row out of Waiting before the notice comes", c.Version)
			}
			continue
		}
		if !hasInbox || waits(inbox) || !strings.Contains(inbox, `data-key="C2/"`) {
			t.Errorf("commit %d brings the notice with the row still in Waiting (the Inbox part in it: %v)", c.Version, hasInbox)
		}
		if after := inboxCount(c.Parts["list"]); before == "" || after == before {
			t.Errorf("commit %d brings the notice with the list's Inbox row as it was: before %q, in the commit %q", c.Version, before, after)
		}
		if row := slackRow(c.Parts["pinned"]); row == "" || strings.Contains(row, "new in the Inbox") {
			t.Errorf("commit %d brings the notice with the sidebar's Slack row still counting the ask: %q", c.Version, row)
		}
		return
	}
	t.Fatal("no commit brought the notice")
}

// Undo of the mark on an agent's finished row has it wait again, named
// in the notice by the agent's task.
func TestInbox_UndoOfDoneOnAFinishedAgent(t *testing.T) {
	store := &fakeInbox{}
	app, pageURL := inboxApp(t, store, &listReads{})
	reply := ago(5*time.Minute, 1)
	trackAgent(app, ago(time.Hour, 1), AgentIdle, agentLastMsg{ts: reply, authorID: "UBOT", text: "Done: the labels fit."}, reply)
	refreshInbox(app)
	thread := app.agentSidebar.thread.threadTS
	key := "C1/" + thread
	row := app.threadPage.inbox.rows[key]
	update(app, pageAct(t, app, doneAct(app, "C1", thread)))
	if got := inboxGroups(t, app)["waiting"]; len(got) != 0 {
		t.Fatalf("done, waiting %v", got)
	}
	n := app.threadPage.pinned.notice
	if n == nil || n.Title != cmp.Or(row.Note, "#"+row.Conv) {
		t.Fatalf("notice %+v, row %+v", n, row)
	}
	app.markAgentThreadRead("T1", "C1", thread)
	update(app, pageAct(t, app, gui.Action{Type: gui.ActionUndoThreadMove, ID: "u1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: thread}, Args: &gui.UndoThreadMove{Move: n.ID}}))
	if got := pageOutcomeOf(t, pageURL, "u1"); got != "done " {
		t.Fatalf("undo: outcome %q", got)
	}
	if got := inboxGroups(t, app)["waiting"]; !slices.Equal(got, []string{key + " agent-finished"}) {
		t.Errorf("undone, waiting %v", got)
	}
}

// Undo of a mark puts back the mark it replaced. A thread's mention was
// marked done earlier and its agent has finished since, so the row waits
// for the agent's reply; it is marked done and the mark taken back. The
// row waits as it did before that mark, for the reply and not for the
// mention again, and the cache holds the earlier mark as it was.
func TestInbox_UndoOfDonePutsBackTheMarkItReplaced(t *testing.T) {
	thread, mention := ago(time.Hour, 1), ago(30*time.Minute, 1)
	store := &fakeInbox{asks: []core.InboxMessage{{ChannelID: "C1", TS: mention, ThreadTS: thread, UserID: "U1", Text: "can you look?"}}}
	app, pageURL := inboxApp(t, store, &listReads{})
	trackAgent(app, thread, AgentWorking, agentLastMsg{ts: mention, authorID: "UBOT", text: "on it"})
	refreshInbox(app)
	update(app, pageAct(t, app, doneAct(app, "C1", thread)))
	reply := ago(5*time.Minute, 1)
	trackAgent(app, thread, AgentIdle, agentLastMsg{ts: reply, authorID: "UBOT", text: "Done: the labels fit."}, reply)
	refreshInbox(app)
	key := "C1/" + thread
	before, marks := inboxGroups(t, app)["waiting"], slices.Clone(store.done)
	if !slices.Equal(before, []string{key + " agent-finished"}) || len(marks) != 1 || marks[0].AskTS != mention {
		t.Fatalf("before the second mark: waiting %v, marks %+v", before, marks)
	}
	again := doneAct(app, "C1", thread)
	again.ID = "again" // a second act of the page's, not the first sent twice
	update(app, pageAct(t, app, again))
	n := app.threadPage.pinned.notice
	if got := inboxGroups(t, app)["waiting"]; n == nil || len(got) != 0 {
		t.Fatalf("marked done: notice %+v, waiting %v", n, got)
	}
	undo := gui.Action{Type: gui.ActionUndoThreadMove, ID: "u1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: thread}, Args: &gui.UndoThreadMove{Move: n.ID}}
	update(app, pageAct(t, app, undo))
	if got := pageOutcomeOf(t, pageURL, "u1"); got != "done " {
		t.Fatalf("undo: outcome %q", got)
	}
	if got := inboxGroups(t, app)["waiting"]; !slices.Equal(got, before) {
		t.Errorf("after Undo the row waits as %v, before the mark it waited as %v", got, before)
	}
	if !slices.Equal(store.done, marks) {
		t.Errorf("after Undo the marks are %+v, before the mark they were %+v", store.done, marks)
	}
}

// Undo of a mark takes down its own notice only: another move's notice
// that shows by then stays.
func TestInbox_UndoOfDoneLeavesAnotherMovesNotice(t *testing.T) {
	store := &fakeInbox{asks: []core.InboxMessage{{ChannelID: "C2", TS: ago(2*time.Hour, 1), UserID: "U1", Text: "check the labels?"}}}
	app, pageURL := inboxApp(t, store, &listReads{})
	refreshInbox(app)
	update(app, pageAct(t, app, doneAct(app, "C2", "")))
	id := app.threadPage.pinned.notice.ID
	app.showPinnedNotice(gui.PinnedNotice{ID: id + 1, What: "Settled", Title: "Van rota", Ring: "C9/1.1", Undo: true})
	undo := gui.Action{Type: gui.ActionUndoThreadMove, ID: "u1", Target: gui.Target{TeamID: "T1", ChannelID: "C2"}, Args: &gui.UndoThreadMove{Move: id}}
	update(app, pageAct(t, app, undo))
	if got := pageOutcomeOf(t, pageURL, "u1"); got != "done " {
		t.Fatalf("undo: outcome %q", got)
	}
	if n := app.threadPage.pinned.notice; n == nil || n.ID != id+1 {
		t.Errorf("the Undo of notice %d left the notice %+v, where notice %d (another move's) showed", id, n, id+1)
	}
}

// The notice names an agent's row by its task as the Inbox draws it: one
// line of text, with no mrkdwn marker.
func TestInbox_DoneNoticeNamesAnAgentsTaskAsTheInboxDrawsIt(t *testing.T) {
	store := &fakeInbox{}
	app, _ := inboxApp(t, store, &listReads{})
	reply := ago(5*time.Minute, 1)
	trackAgent(app, ago(time.Hour, 1), AgentIdle, agentLastMsg{ts: reply, authorID: "UBOT", text: "Done: the labels fit."}, reply)
	app.agentSidebar.thread.title = "#kiosk-app **New skill: `kiosk-label-wrap`** for _tiny_ kiosks"
	refreshInbox(app)
	thread := app.agentSidebar.thread.threadTS
	row := app.threadPage.inbox.rows["C1/"+thread]
	update(app, pageAct(t, app, doneAct(app, "C1", thread)))
	n := app.threadPage.pinned.notice
	if want := "New skill: kiosk-label-wrap for tiny kiosks"; n == nil || n.Title != want {
		t.Errorf("notice %+v, want its title %q (the row's note is %q)", n, want, row.Note)
	}
}

// Agents working holds the tracked thread while it works and every
// thread an assistant composes in, until it says it stopped or goes
// quiet; New in Slack every other unread conversation, muted ones not;
// Earlier today where the reader wrote today. A row is in one group.
func TestInbox_Groups(t *testing.T) {
	inC3 := ago(40*time.Minute, 1)
	mine := ago(time.Minute, 1)
	store := &fakeInbox{
		asks:    []core.InboxMessage{{ChannelID: "C2", TS: ago(2*time.Hour, 1), UserID: "U1", Text: "check?"}},
		newest:  []core.InboxMessage{{ChannelID: "C3", TS: inC3, UserID: "U2", Text: "pricing is in"}, {ChannelID: "C2", TS: ago(time.Hour, 1), UserID: "U2", Text: "later"}},
		written: []core.InboxMessage{{ChannelID: "D1", TS: mine, UserID: "U9"}, {ChannelID: "C2", ThreadTS: ago(9*time.Hour, 1), TS: mine, UserID: "U9"}},
	}
	reads := &listReads{state: map[string]core.ReadState{
		"C2": {HasUnread: true},
		"C3": {HasUnread: true, LatestTS: inC3},
		"C8": {HasUnread: true},
		"A1": {HasUnread: true, MentionCount: 2},
	}}
	app, _ := inboxApp(t, store, reads)
	agentAt := ago(3*time.Hour, 1)
	trackAgent(app, agentAt, AgentWorking, agentLastMsg{ts: ago(2*time.Minute, 1), authorID: "U9", human: true, text: "go"})
	app.Update(AssistantStatusMsg{TeamID: "T1", ChannelID: "C3", ThreadTS: "77.0", BotUserID: "UBOT", Status: "is reading the doc…"})
	app.Update(AssistantStatusMsg{TeamID: "T2", ChannelID: "C3", ThreadTS: "78.0", BotUserID: "UBOT", Status: "elsewhere"})
	refreshInbox(app)
	want := map[string][]string{
		"waiting": {"C2/ mention"},
		"working": {"C3/77.0 working", "C1/" + agentAt + " working"},
		"new":     {"C3/ new", "A1/ new"},
		"earlier": {"C2/" + store.written[1].ThreadTS + " replied", "D1/ replied"},
	}
	got := inboxGroups(t, app)
	for g, w := range want {
		if !slices.Equal(got[g], w) {
			t.Errorf("%s\n got %v\nwant %v", g, got[g], w)
		}
	}
	for key, parts := range map[string][]string{
		"C1/" + agentAt: {`<span class="by">Claude</span>`, "is thinking…"},
		"C3/77.0":       {`<span class="by">Claude</span> <p>is reading the doc…</p>`, "just now"},
		"C3/":           {"pricing is in", `<span class="by">Dario Brandt</span>`},
		"A1/":           {`<span class="inote">2 new</span>`},
	} {
		row := inboxRowHTML(t, app, key)
		for _, p := range parts {
			if !strings.Contains(row, p) {
				t.Errorf("%s lacks %q:\n%s", key, p, row)
			}
		}
	}
	// The assistant says it stopped; another goes quiet past its time.
	app.Update(AssistantStatusMsg{TeamID: "T1", ChannelID: "C3", ThreadTS: "77.0", BotUserID: "UBOT", Status: ""})
	app.Update(AssistantStatusMsg{TeamID: "T1", ChannelID: "C2", ThreadTS: "79.0", BotUserID: "UBOT", Status: "is writing…"})
	c := app.threadPage.inbox.composing[inboxThread{"T1", "C2", "79.0"}]
	c.seen = c.seen.Add(-inboxComposingFor - time.Second)
	app.threadPage.inbox.composing[inboxThread{"T1", "C2", "79.0"}] = c
	app.threadPage.inbox.composingGen++
	trackAgent(app, agentAt, AgentIdle, agentLastMsg{ts: ago(time.Minute, 2), authorID: "UBOT", text: "done"})
	refreshInbox(app)
	if got := inboxGroups(t, app)["working"]; len(got) != 0 {
		t.Errorf("working after the agents stopped: %v", got)
	}
}

// An assistant composing where the reader hid its bot shows no Working
// row, as its words show nowhere else in the Inbox.
func TestInbox_WorkingLeavesOutHiddenAuthors(t *testing.T) {
	app, _ := inboxApp(t, &fakeInbox{}, &listReads{})
	hidden := &fakeSuppression{set: core.NewSuppression(nil)}
	app.SetSuppressionService(hidden.service())
	app.Update(AssistantStatusMsg{TeamID: "T1", ChannelID: "C3", ThreadTS: "77.0", BotUserID: "UBOT", Status: "is reading the doc…"})
	refreshInbox(app)
	if got := inboxGroups(t, app)["working"]; !slices.Equal(got, []string{"C3/77.0 working"}) {
		t.Fatalf("before the rule, working %v: the test tests nothing", got)
	}
	hidden.set = hidden.set.With(core.SuppressRule{AuthorID: "UBOT", ChannelID: "C3"})
	app.Update(threadPageNoopMsg{})
	if got := inboxGroups(t, app)["working"]; len(got) != 0 {
		t.Errorf("working %v, from an author the reader hid", got)
	}
	if html, _, _ := app.threadPage.store.Part("inbox"); strings.Contains(html, "is reading the doc") {
		t.Errorf("the Inbox still shows the hidden assistant's status")
	}
}

// A rule on the reader hides none of the reader's own messages: the
// newest message of an unread conversation still shows when the reader
// wrote it.
func TestInbox_HiddenAuthorRuleSparesTheReader(t *testing.T) {
	mine := ago(20*time.Minute, 1)
	store := &fakeInbox{newest: []core.InboxMessage{{ChannelID: "C3", TS: mine, UserID: "U9", Text: "pushed the label fix"}}}
	reads := &listReads{state: map[string]core.ReadState{"C3": {HasUnread: true, LatestTS: mine}}}
	app, _ := inboxApp(t, store, reads)
	hidden := &fakeSuppression{set: core.NewSuppression(nil).With(core.SuppressRule{AuthorID: "U9"})}
	app.SetSuppressionService(hidden.service())
	refreshInbox(app)
	row := inboxRowHTML(t, app, "C3/")
	for _, p := range []string{`<span class="by">You</span>`, "pushed the label fix"} {
		if !strings.Contains(row, p) {
			t.Errorf("C3/ lacks %q:\n%s", p, row)
		}
	}
}

// The Inbox is empty, and says so, when nothing waits, works or is new.
func TestInbox_Empty(t *testing.T) {
	app, _ := inboxApp(t, &fakeInbox{}, &listReads{})
	html, _, _ := app.threadPage.store.Part("inbox")
	if !strings.Contains(html, `<p class="empty">Nothing waits for you`) || strings.Contains(html, "igroup") {
		t.Errorf("empty Inbox:\n%s", html)
	}
	if list, _ := pageListHTML(t, app); !strings.Contains(list, `data-view="inbox"`) || strings.Contains(list, `wait for you">`) {
		t.Errorf("the list's Inbox row:\n%s", list)
	}
}

// inboxAct is the page's action of type typ on the Inbox's row at
// channel/thread, in workspace T1.
func inboxAct(typ, channel, thread string) gui.Action {
	return gui.Action{Type: typ, ID: "i1", Target: gui.Target{TeamID: "T1", ChannelID: channel, ThreadTS: thread}, Args: &gui.InboxPick{Key: channel + "/" + thread}}
}

// doneAct is e on a row as the page shows it: it names the newest ask
// the row held when slk last fed it.
func doneAct(app *App, channel, thread string) gui.Action {
	act := inboxAct(gui.ActionInboxDone, channel, thread)
	act.Args.(*gui.InboxPick).Ask = app.threadPage.inbox.rows[channel+"/"+thread].Ask
	return act
}

// inboxOpenApp is an Inbox with a mention in C2 and C3 unread, its
// channel lookups answering for C channels.
func inboxOpenApp(t *testing.T) (*App, *fakeInbox, string, string) {
	ask := ago(2*time.Hour, 1)
	store := &fakeInbox{asks: []core.InboxMessage{{ChannelID: "C2", TS: ask, UserID: "U1", Text: "check the labels?"}}}
	app, pageURL := inboxApp(t, store, &listReads{state: map[string]core.ReadState{"C3": {HasUnread: true}}})
	app.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) {
		return string(id) + "-name", "channel", strings.HasPrefix(string(id), "C")
	})
	return app, store, pageURL, ask
}

// Enter on a row of the Inbox does what slk's own path for it does: a
// row with a message goes there as a search result's Enter does, a row
// with none opens its conversation as the list's Enter does.
func TestPageInboxOpenMatchesItsPath(t *testing.T) {
	for _, c := range []struct {
		name, channel string
		twin          func(ask string) gui.Action
	}{
		{"a message", "C2", func(ask string) gui.Action {
			return gui.Action{Type: gui.ActionOpenSearchResult, ID: "i1", Target: gui.Target{TeamID: "T1", ChannelID: "C2", MessageTS: ask}, Args: &gui.OpenSearchResult{Name: "launch-checklist"}}
		}},
		{"a conversation", "C3", func(string) gui.Action {
			return gui.Action{Type: gui.ActionOpenConversation, ID: "i1", Target: gui.Target{TeamID: "T1", ChannelID: "C3"}, Args: &gui.OpenConversation{}}
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			byInbox, _, pageURL, ask := inboxOpenApp(t)
			byPath, _, _, _ := inboxOpenApp(t)
			inboxMsgs := pageAct(t, byInbox, inboxAct(gui.ActionInboxOpen, c.channel, ""))
			pathMsgs := pageAct(t, byPath, c.twin(ask))
			if fmt.Sprintf("%T", inboxMsgs) != fmt.Sprintf("%T", pathMsgs) || len(inboxMsgs) != len(pathMsgs) {
				t.Errorf("commands: the Inbox %v, the path %v", inboxMsgs, pathMsgs)
			}
			update(byInbox, inboxMsgs)
			update(byPath, pathMsgs)
			if i, p := viewState(byInbox)+fmt.Sprint(byInbox.focusedPanel), viewState(byPath)+fmt.Sprint(byPath.focusedPanel); i != p {
				t.Errorf("the Inbox left %s\nthe path left %s", i, p)
			}
			if byInbox.activeChannelID != c.channel {
				t.Errorf("slk shows %s", byInbox.activeChannelID)
			}
			if got := pageOutcomeOf(t, pageURL, "i1"); got != "done " {
				t.Errorf("outcome %q", got)
			}
		})
	}
}

// The Inbox's actions refuse a row that is gone, one that names another
// place or workspace, and Enter while slk is busy in the terminal, with
// nothing called and slk as it was. Marking done moves nothing in the
// terminal, so it is taken while slk is busy there, and leaves the
// terminal as it was.
func TestPageInbox_Refusals(t *testing.T) {
	writing := func(a *App) {
		a.focusedPanel = PanelThread
		a.threadVisible = true
		a.SetMode(ModeInsert)
		a.threadCompose.Focus() // insert mode has the cursor in its box
		a.threadCompose.SetValue("half a thought")
	}
	picker := func(a *App) { a.SetMode(ModeChannelFinder) }
	other := func(act gui.Action) gui.Action { act.Target.TeamID = "T2"; return act }
	moved := func(act gui.Action) gui.Action { act.Target.ThreadTS = "9.0"; return act }
	for _, c := range []struct {
		name  string
		setup func(*App)
		act   gui.Action
		why   string
	}{
		{"open: gone", nil, inboxAct(gui.ActionInboxOpen, "C9", ""), "That row is no longer in the Inbox, so nothing was done."},
		{"open: another place", nil, moved(inboxAct(gui.ActionInboxOpen, "C2", "")), "That row is no longer in the Inbox, so nothing was done."},
		{"open: other workspace", nil, other(inboxAct(gui.ActionInboxOpen, "C2", "")), "slk has switched to another workspace, so nothing was done."},
		{"open: writing", writing, inboxAct(gui.ActionInboxOpen, "C2", ""), "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"open: picker", picker, inboxAct(gui.ActionInboxOpen, "C3", ""), "slk has a prompt or picker open. Close it there first."},
		{"done: gone", nil, inboxAct(gui.ActionInboxDone, "C9", ""), "That row is no longer in the Inbox, so nothing was done."},
		{"done: does not wait", nil, inboxAct(gui.ActionInboxDone, "C3", ""), "That row does not wait for you, so there is nothing to mark done."},
		{"done: other workspace", nil, other(inboxAct(gui.ActionInboxDone, "C2", "")), "slk has switched to another workspace, so nothing was done."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, store, pageURL, _ := inboxOpenApp(t)
			if c.setup != nil {
				c.setup(app)
			}
			before, focus, text := viewState(app), app.focusedPanel, app.threadCompose.Value()
			msgs := pageAct(t, app, c.act)
			if len(msgs) != 0 || len(store.marks) != 0 {
				t.Errorf("slk acted: msgs %v marks %v", msgs, store.marks)
			}
			if after := viewState(app); after != before || app.focusedPanel != focus || app.threadCompose.Value() != text {
				t.Errorf("slk moved:\n%s focus %v text %q\n%s focus %v text %q", before, focus, text, after, app.focusedPanel, app.threadCompose.Value())
			}
			if got, want := pageOutcomeOf(t, pageURL, "i1"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
		})
	}
	for _, busy := range []func(*App){writing, picker} {
		app, store, pageURL, ask := inboxOpenApp(t)
		busy(app)
		before, focus, text, mode := viewState(app), app.focusedPanel, app.threadCompose.Value(), app.mode
		msgs := pageAct(t, app, doneAct(app, "C2", ""))
		if len(msgs) != 0 || !slices.Equal(store.marks, []string{"C2/ " + ask}) {
			t.Errorf("done while busy: msgs %v marks %v", msgs, store.marks)
		}
		if viewState(app) != before || app.focusedPanel != focus || app.threadCompose.Value() != text || app.mode != mode {
			t.Errorf("done while busy moved the terminal")
		}
		if got := pageOutcomeOf(t, pageURL, "i1"); got != "done " {
			t.Errorf("done while busy: outcome %q", got)
		}
	}
}

// Enter on a row slk opens by its conversation alone, here an Earlier
// row marked done in a conversation slk's sidebar does not hold (left
// since, or never there), is refused: slk calls nothing, joins nothing,
// and stays where it was.
func TestPageInboxOpen_RefusesAConversationOutOfTheSidebar(t *testing.T) {
	app, store, pageURL, _ := inboxOpenApp(t)
	store.done = append(store.done, core.InboxDone{ChannelID: "C7", AskTS: ago(3*time.Hour, 1), DoneAt: time.Now().Add(-time.Minute).Unix()})
	refreshInbox(app)
	if got := inboxGroups(t, app)["earlier"]; !slices.Contains(got, "C7/ done") {
		t.Fatalf("earlier %v: no row for C7", got)
	}
	before, focus := viewState(app), app.focusedPanel
	if msgs := pageAct(t, app, inboxAct(gui.ActionInboxOpen, "C7", "")); len(msgs) != 0 {
		t.Errorf("slk acted: %v", msgs)
	}
	if viewState(app) != before || app.focusedPanel != focus {
		t.Errorf("slk moved:\n%s\n%s", before, viewState(app))
	}
	if got, want := pageOutcomeOf(t, pageURL, "i1"), "refused slk has no such conversation in this workspace, so nothing was opened."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
}

// A done names the newest ask the row held as the page showed it: once a
// newer ask has come, slk refuses it and marks nothing, so an ask the
// reader has not seen is never marked done; the row's new ask can be.
func TestPageInboxDone_RefusesARowThatChanged(t *testing.T) {
	app, store, pageURL, first := inboxOpenApp(t)
	shown := doneAct(app, "C2", "")
	if got := shown.Args.(*gui.InboxPick).Ask; got != first {
		t.Fatalf("the row names ask %q, want %q", got, first)
	}
	if row := inboxRowHTML(t, app, "C2/"); !strings.Contains(row, `data-ask="`+first+`"`) {
		t.Errorf("the row does not name its ask to the page:\n%s", row)
	}
	second := ago(time.Minute, 1)
	store.asks = append(store.asks, core.InboxMessage{ChannelID: "C2", TS: second, UserID: "U2", Text: "and the pier names?"})
	refreshInbox(app)
	if msgs := pageAct(t, app, shown); len(msgs) != 0 || len(store.marks) != 0 {
		t.Errorf("slk acted on the row the page showed before: msgs %v marks %v", msgs, store.marks)
	}
	if got, want := pageOutcomeOf(t, pageURL, "i1"), "refused That row changed since the page showed it, so nothing was done."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
	now := doneAct(app, "C2", "")
	now.ID = "i2"
	pageAct(t, app, now)
	if !slices.Equal(store.marks, []string{"C2/ " + second}) {
		t.Errorf("the row as it shows now: marks %v", store.marks)
	}
}

// A mark the cache does not keep fails with its reason, and the row
// stays.
func TestPageInboxDone_Fails(t *testing.T) {
	app, store, pageURL, _ := inboxOpenApp(t)
	store.markErr = fmt.Errorf("disk full")
	pageAct(t, app, doneAct(app, "C2", ""))
	if got := pageOutcomeOf(t, pageURL, "i1"); got != "failed slk could not keep the mark: disk full" {
		t.Errorf("outcome %q", got)
	}
	if got := inboxGroups(t, app)["waiting"]; !slices.Equal(got, []string{"C2/ mention"}) {
		t.Errorf("waiting %v", got)
	}
}

// The Inbox opening has slk read the Activity feed by the call its
// Activity view makes, for the active workspace, with its filter.
func TestPageInboxFetch(t *testing.T) {
	app, _ := inboxApp(t, &fakeInbox{}, &listReads{})
	var fetched []string
	app.SetActivityService(core.NewActivityService(core.ActivityServiceFuncs{Fetch: func(team ids.TeamID, limit int, unreadOnly bool) core.Msg {
		fetched = append(fetched, fmt.Sprint(team, limit, unreadOnly))
		return nil
	}}))
	msgs := pageAct(t, app, gui.Action{Type: gui.ActionInboxFetch, ID: "f1", Target: gui.Target{TeamID: "T1"}, Args: &struct{}{}})
	if want := fmt.Sprint("T1", activityFeedPageLimit, false); !slices.Equal(fetched, []string{want}) {
		t.Errorf("fetched %v, msgs %v", fetched, msgs)
	}
	update(app, msgs) // the read landed: another post would read again
	fetched = nil
	pageAct(t, app, gui.Action{Type: gui.ActionInboxFetch, ID: "f2", Target: gui.Target{TeamID: "T2"}, Args: &struct{}{}})
	if len(fetched) != 0 {
		t.Errorf("another workspace's fetch ran: %v", fetched)
	}
}

// The Inbox's read of the Activity feed feeds the page only: slk's
// Activity view keeps its list and the keyboard's place, so U there
// marks the item it marked before the read, and the Inbox shows the
// mention the read brought, with its text.
func TestPageInboxFetchFeedsOnlyThePage(t *testing.T) {
	noToastTimers(t)
	w := parityApp(t, &parityOutside{})
	w.showViewByKey(func(a *App) { a.sidebar.SelectActivityRow() })
	w.app.activityView.GoToTop()
	w.key(keyPress('j'))
	selected, _ := w.app.activityView.SelectedItem()
	keys := func() []string {
		var out []string
		for _, it := range w.app.activityView.Items() {
			out = append(out, it.Key)
		}
		return out
	}
	shown := keys()
	ask := ago(time.Hour, 1)
	o := w.out
	w.app.SetActivityService(core.NewActivityService(core.ActivityServiceFuncs{
		Fetch: func(team ids.TeamID, limit int, unreadOnly bool) core.Msg {
			o.note("activity.feed %s", team)
			feed := viewActivity() // without the selected item, read since
			return ActivityListLoadedMsg{TeamID: string(team), Items: []core.ActivityItem{
				{Key: "a9", Type: "at_user", ChannelID: "C2", TS: ask, FeedTS: ask, AuthorID: "U9", IsUnread: true}, feed[0], feed[2]}}
		},
		Hydrate: func(team ids.TeamID, refs map[string][]string) core.Msg {
			o.note("activity bodies %s", team)
			return ActivityBodiesLoadedMsg{TeamID: string(team), Bodies: map[string]core.ActivityMessage{
				core.ActivityMsgKey("C2", ask): {Text: "check the gear ratios", UserID: "U9"}}}
		},
		SetRead: func(team ids.TeamID, item core.ActivityItem, read bool) core.Msg {
			o.note("activity mark %s %s read=%v", team, item.Key, read)
			return ActivityReadSetMsg{TeamID: string(team), Key: item.Key, Read: read}
		},
	}))
	o.forget()
	w.act(gui.ActionInboxFetch, theTeam, &struct{}{})
	now, _ := w.app.activityView.SelectedItem()
	if now.Key != selected.Key || !slices.Equal(keys(), shown) {
		t.Errorf("the terminal's Activity view: %q selected %s, was %q selected %s", keys(), now.Key, shown, selected.Key)
	}
	if got := o.calls(); !slices.Equal(got, []string{"activity.feed T1", "activity bodies T1"}) {
		t.Errorf("calls %q", got)
	}
	if row := inboxRowHTML(t, w.app, "C2/"); !strings.Contains(row, "check the gear ratios") {
		t.Errorf("the Inbox does not show the mention the read brought:\n%s", row)
	}
	o.forget()
	w.key(keyPress('U'))
	if got, want := o.calls(), []string{"activity mark T1 " + selected.Key + " read=false"}; !slices.Equal(got, want) {
		t.Errorf("U then calls %q, want %q", got, want)
	}
}

// The page's reads of the Activity feed stay in their workspace: each
// workspace's Inbox shows only the mentions of its own reads, and a read
// that lands after a switch is dropped, keeping the read already there.
// C2 is a channel the two workspaces share, which Slack keeps one ID for.
func TestPageInboxFeedStaysInItsWorkspace(t *testing.T) {
	app, _ := inboxApp(t, &fakeInbox{}, &listReads{})
	thread := ago(5*time.Hour, 1)
	asked := map[ids.TeamID]string{"T1": ago(time.Hour, 1), "T2": ago(time.Hour, 2)}
	words := map[ids.TeamID]string{"T1": "check the gear ratios", "T2": "check the brake pads"}
	app.SetActivityService(core.NewActivityService(core.ActivityServiceFuncs{
		Fetch: func(team ids.TeamID, limit int, unreadOnly bool) core.Msg {
			return ActivityListLoadedMsg{TeamID: string(team), Items: []core.ActivityItem{{Key: "a-" + string(team), Type: "at_user",
				ChannelID: "C2", ThreadTS: thread, TS: asked[team], FeedTS: asked[team], AuthorID: "U1", IsUnread: true}}}
		},
		Hydrate: func(team ids.TeamID, refs map[string][]string) core.Msg {
			return ActivityBodiesLoadedMsg{TeamID: string(team), Bodies: map[string]core.ActivityMessage{
				core.ActivityMsgKey("C2", asked[team]): {Text: "<@U9> " + words[team], UserID: "U1"}}}
		},
	}))
	switchTo := func(team string) {
		app.Update(WorkspaceSwitchedMsg{TeamID: team, UserID: "U9", Channels: listItems})
		app.Update(threadPageNoopMsg{})
	}
	fetch := func() []tea.Msg {
		return pageAct(t, app, gui.Action{Type: gui.ActionInboxFetch, ID: "f-" + app.activeTeamID,
			Target: gui.Target{TeamID: app.activeTeamID}, Args: &struct{}{}})
	}
	shows := func(when string, want, not ids.TeamID) {
		t.Helper()
		html, _, _ := app.threadPage.store.Part("inbox")
		if want != "" && !strings.Contains(html, words[want]) {
			t.Errorf("%s: the Inbox lacks %s's mention", when, want)
		}
		if strings.Contains(html, words[not]) {
			t.Errorf("%s: the Inbox shows %s's mention", when, not)
		}
	}
	switchTo("T2")
	update(app, fetch())
	shows("T2 after its read", "T2", "T1")
	switchTo("T1")
	shows("T1 after T2's read", "", "T2")
	held := fetch()
	switchTo("T2")
	update(app, held)
	shows("T2 after T1's read landed there", "T2", "T1")
}

// The Inbox reads the feed one read at a time: posts while one is out
// read nothing, and when it lands slk reads once more for them, so what
// moved meanwhile is read.
func TestPageInboxFetchOneAtATime(t *testing.T) {
	w := parityApp(t, &parityOutside{})
	feeds := func() int {
		n := 0
		for _, c := range w.out.calls() {
			if strings.HasPrefix(c, "activity.feed ") {
				n++
			}
		}
		return n
	}
	w.out.forget()
	var held []tea.Msg
	for range 25 {
		_, msgs := w.postUnanswered(gui.ActionInboxFetch, theTeam, &struct{}{})
		held = append(held, msgs...)
	}
	if n := feeds(); n != 1 {
		t.Errorf("25 posts while the first read is out: %d reads, want 1", n)
	}
	w.answer(held)
	if n := feeds(); n != 2 {
		t.Errorf("once it landed: %d reads, want 2, one more for the posts that came meanwhile", n)
	}
	w.act(gui.ActionInboxFetch, theTeam, &struct{}{})
	if n := feeds(); n != 3 {
		t.Errorf("a post after both landed: %d reads, want 3", n)
	}
}

// A cursor move in the thread or the conversation reads nothing of the
// cache for the Inbox and renders neither the Inbox nor the agents; a
// message does read it again.
func TestInbox_CursorMovesReadNothing(t *testing.T) {
	store := &fakeInbox{asks: []core.InboxMessage{{ChannelID: "C2", TS: ago(time.Hour, 1), UserID: "U1", Text: "check?"}}}
	app, _ := inboxApp(t, store, &listReads{})
	trackAgent(app, ago(time.Hour, 2), AgentWorking, agentLastMsg{ts: ago(time.Minute, 1), authorID: "U9", human: true})
	app.Update(threadPageNoopMsg{})
	reads := store.reads
	versions := func() string {
		v := app.threadPage.store.Versions()
		return fmt.Sprint(v["inbox"], v["agents"])
	}
	before := versions()
	for _, k := range []rune{'j', 'k', 'j', 'G', 'g', 'g'} {
		app.Update(keyPress(k))
		app.View()
	}
	if store.reads != reads || versions() != before {
		t.Errorf("cursor moves read the cache %d times, versions %s -> %s", store.reads-reads, before, versions())
	}
	// What is in memory moves the Inbox without the cache: the agent
	// waits, an assistant composes, the Activity view's cursor moves.
	trackAgent(app, ago(time.Hour, 2), AgentBlocked, agentLastMsg{ts: ago(time.Minute, 1), authorID: "UBOT", text: "Ship it?"})
	app.Update(AssistantStatusMsg{TeamID: "T1", ChannelID: "C3", ThreadTS: "77.0", BotUserID: "UBOT", Status: "is writing…"})
	app.activityView.MoveDown()
	app.Update(threadPageNoopMsg{})
	if store.reads != reads || versions() == before {
		t.Errorf("an agent and an assistant read the cache %d times, versions %s -> %s", store.reads-reads, before, versions())
	}
	app.Update(NewMessageMsg{TeamID: "T1", ChannelID: "C2", Message: messages.MessageItem{TS: ago(0, 1), UserID: "U1", Text: "one more"}})
	if store.reads != reads+1 {
		t.Errorf("a message read the cache %d times", store.reads-reads)
	}
	app.Update(NewMessageMsg{TeamID: "T2", ChannelID: "C2", Message: messages.MessageItem{TS: ago(0, 2), UserID: "U1", Text: "elsewhere"}})
	if store.reads != reads+1 {
		t.Errorf("another workspace's message read the cache")
	}
}

// Earlier today starts at local midnight: what the reader wrote late
// yesterday, inside the window, is not in it.
func TestInbox_EarlierStartsAtMidnight(t *testing.T) {
	now := time.Date(2026, 12, 5, 1, 0, 0, 0, time.Local)
	at := func(d time.Duration) string { return fmt.Sprintf("%d.000100", now.Add(-d).Unix()) }
	store := &fakeInbox{written: []core.InboxMessage{
		{ChannelID: "C2", TS: at(30 * time.Minute), UserID: "U9"},
		{ChannelID: "C3", TS: at(90 * time.Minute), UserID: "U9"},
	}}
	app, _ := inboxApp(t, store, &listReads{})
	app.SetNowFunc(func() time.Time { return now })
	refreshInbox(app)
	if got := inboxGroups(t, app)["earlier"]; !slices.Equal(got, []string{"C2/ replied"}) {
		t.Errorf("earlier today %v, want only what was written after midnight", got)
	}
}

// The agents part names each thread with an agent slk knows the state
// of: the tracked thread working, waiting or finished, and each thread
// an assistant composes in, working.
func TestPageAgents_States(t *testing.T) {
	app, _ := inboxApp(t, &fakeInbox{}, &listReads{})
	part := func() string {
		html, _, _ := app.threadPage.store.Part("agents")
		return html
	}
	if part() != "" {
		t.Fatalf("agents with none known: %q", part())
	}
	app.channelNames = map[string]string{"C1": "kiosk-app"}
	for state, word := range map[AgentState]string{AgentWorking: "working", AgentBlocked: "waits", AgentIdle: "finished"} {
		trackAgent(app, "5.0", state, agentLastMsg{ts: "6.0", authorID: "UBOT", text: "hi"})
		app.Update(threadPageNoopMsg{})
		status := ""
		if state == AgentWorking {
			status = "is thinking…"
		}
		want := `<i data-thread="C1/5.0" data-state="` + word + `" data-agent="Claude" data-title="Fix the label wrap" data-status="` + status + `"></i>`
		if !strings.Contains(part(), want) {
			t.Errorf("%s: %s", state, part())
		}
	}
	app.Update(AssistantStatusMsg{TeamID: "T1", ChannelID: "C2", ThreadTS: "8.0", BotUserID: "UBOT", Status: "is writing…"})
	if !strings.Contains(part(), `<i data-thread="C2/8.0" data-state="working" data-agent="" data-title="" data-status="is writing…"></i>`) {
		t.Errorf("composing: %s", part())
	}
	app.activeTeamID = "T2"
	app.Update(threadPageNoopMsg{})
	if strings.Contains(part(), "C1/5.0") || strings.Contains(part(), "C2/8.0") {
		t.Errorf("another workspace's agents: %s", part())
	}
}

// BenchmarkInboxBuild is the Inbox rebuilt from the cache after a
// message, with a page reading: a busy day's asks, what the reader
// wrote, unread conversations and an agent.
func BenchmarkInboxBuild(b *testing.B) {
	store := &fakeInbox{}
	reads := &listReads{state: map[string]core.ReadState{}}
	var items []sidebar.ChannelItem
	for i := range 200 {
		id := fmt.Sprintf("C%03d", i)
		items = append(items, sidebar.ChannelItem{ID: id, Name: "channel-" + id, Type: "channel"})
		if i%10 == 0 {
			reads.state[id] = core.ReadState{HasUnread: true}
			store.newest = append(store.newest, core.InboxMessage{ChannelID: id, TS: ago(time.Hour, i), UserID: "U1", Text: "an update on the *labels*"})
		}
		if i%20 == 0 {
			store.asks = append(store.asks, core.InboxMessage{ChannelID: id, TS: ago(2*time.Hour, i), UserID: "U2", Text: "<@U9> can you look?"})
		}
		store.written = append(store.written, core.InboxMessage{ChannelID: id, TS: ago(3*time.Hour, i), UserID: "U9"})
	}
	app, _ := inboxAppWith(b, store, reads, items)
	trackAgent(app, ago(time.Hour, 1), AgentBlocked, agentLastMsg{ts: ago(time.Minute, 1), authorID: "UBOT", text: "Ship it?"})
	app.Update(threadPageNoopMsg{})
	if got := len(inboxGroups(b, app)["waiting"]); got != 11 {
		b.Fatalf("waiting rows %d", got)
	}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		refreshInbox(app)
	}
}
