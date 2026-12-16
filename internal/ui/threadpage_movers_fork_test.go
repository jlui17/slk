package ui

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// runCaused hands msgs to the App as the program does, each answer kept
// as its cause holds it (pageCausedMsg, terminalCausedMsg), so the
// commits name their authors as they do live.
func runCaused(app *App, msgs []tea.Msg) {
	for step := 0; step < 8 && len(msgs) > 0; step++ {
		var next []tea.Msg
		for _, m := range msgs {
			if _, ok := m.(ToastMsg); ok {
				continue
			}
			_, cmd := app.Update(m)
			for _, n := range drainCaused(cmd) {
				if _, ok := n.(threadPageReaderMsg); !ok {
					next = append(next, n)
				}
			}
		}
		msgs = next
	}
}

// heldAnswers is what act's update answers, held as act's, not yet
// handed back to the App.
func heldAnswers(app *App, act gui.Action) []tea.Msg {
	pageWriteFor(app, act)
	_, cmd := app.Update(pageActionMsg(app, act))
	var out []tea.Msg
	for _, m := range drainCaused(cmd) {
		if _, ok := m.(threadPageReaderMsg); !ok {
			out = append(out, m)
		}
	}
	return out
}

// placeMovers is the authors of the commits that moved slk's place
// counter from place, each as v<version>:"<by>".
func placeMovers(cs []gui.Commit, place uint64) []string {
	var out []string
	for _, c := range cs {
		if c.Place.N != place {
			out = append(out, fmt.Sprintf("v%d:%q", c.Version, c.By))
			place = c.Place.N
		}
	}
	return out
}

// A commit that moves slk's place goes out under a page request's id
// only when the request was sent as one that may move it: its type is
// marked moves, or it is a send or a reply whose text is a slash
// command. A move in the update of any other request is no one's,
// unless slk tied the commit to the request (tiedTo). Every row of
// pageActions, in its own update and in its answers'.
func TestPageMoveIsARequestsOnlyWhenItMayMove(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	p := &app.threadPage
	commitMoved := func(t *testing.T, msg tea.Msg, tied string) string {
		t.Helper()
		v := p.store.Version()
		p.place = pagePlace{team: "elsewhere"} // the update moved slk's place
		p.tiedTo = tied
		app.commitThreadPage(msg)
		cs := fetchCommits(t, pageURL, v).Commits
		if len(cs) != 1 {
			t.Fatalf("the move made commits %+v, want one", cs)
		}
		return cs[0].By
	}
	check := func(t *testing.T, act gui.Action, want string) {
		t.Helper()
		if by := commitMoved(t, threadPageActionMsg{act: act}, ""); by != want {
			t.Errorf("%s: a move in its own update is by %q, want %q", act.Type, by, want)
		}
		if by := commitMoved(t, pageCausedMsg{cause: causeOf(act)}, ""); by != want {
			t.Errorf("%s: a move in its answer's update is by %q, want %q", act.Type, by, want)
		}
		if by := commitMoved(t, threadPageActionMsg{act: act}, act.ID); by != act.ID {
			t.Errorf("%s: a move tied to it is by %q, want %q", act.Type, by, act.ID)
		}
	}
	for _, typ := range slices.Sorted(maps.Keys(pageActions)) {
		want := ""
		if pageActions[typ].moves {
			want = "r1"
		}
		check(t, gui.Action{Type: typ, ID: "r1"}, want)
	}
	for _, c := range wireSlashCases {
		want := ""
		if c.Command {
			want = "r1"
		}
		check(t, gui.Action{Type: gui.ActionSend, ID: "r1", Args: &gui.ChannelMessage{Text: c.Text}}, want)
		check(t, gui.Action{Type: gui.ActionReply, ID: "r1", Args: &gui.Reply{Text: c.Text}}, want)
	}
}

// The rule the page holds too: a send or a reply moves when its text is
// a slash command, by slk's one test for it (pageSlashCommand), whose
// cases are the wire fixture's.
func TestPageSlashCommandRule(t *testing.T) {
	for _, c := range wireSlashCases {
		if got := pageSlashCommand(c.Text); got != c.Command {
			t.Errorf("%q: a command %v, want %v", c.Text, got, c.Command)
		}
		send := gui.Action{Type: gui.ActionSend, ID: "s1", Args: &gui.ChannelMessage{Text: c.Text}}
		reply := gui.Action{Type: gui.ActionReply, ID: "r1", Args: &gui.Reply{Text: c.Text}}
		if pageActionMoves(send) != c.Command || pageActionMoves(reply) != c.Command {
			t.Errorf("%q: send moves %v, reply moves %v, want %v", c.Text, pageActionMoves(send), pageActionMoves(reply), c.Command)
		}
	}
}

// Both chains of answers end at a timer and once their time has passed:
// what a tick leads to, or an answer later than pageCauseLasts, is no
// one's.
func TestCauseChainsEndAtATimerAndAfterTheirTime(t *testing.T) {
	answer := func() tea.Msg { return ToastMsg{Text: "an answer"} }
	// A tea.Tick's timer starts when it is made and gives one value, as
	// bubbletea runs each command once: each chain gets its own.
	tick := func() tea.Cmd {
		return tea.Tick(time.Millisecond, func(time.Time) tea.Msg { return ToastMsg{Text: "a tick"} })
	}
	long := time.Now().Add(-pageCauseLasts - time.Second)

	fresh, old := pageCause{id: "p1", at: time.Now()}, pageCause{id: "p1", at: long}
	if _, ok := causedBy(answer, fresh)().(pageCausedMsg); !ok {
		t.Error("the page's chain did not hold an answer")
	}
	if _, ok := causedBy(answer, old)().(pageCausedMsg); ok {
		t.Error("the page's chain held an answer after pageCauseLasts")
	}
	if _, ok := causedBy(tick(), fresh)().(pageCausedMsg); ok {
		t.Error("the page's chain held a timer's message")
	}

	key, oldKey := terminalCause{at: time.Now(), now: time.Now}, terminalCause{at: long, now: time.Now}
	if _, ok := terminalCausedBy(answer, key)().(terminalCausedMsg); !ok {
		t.Error("the terminal's chain did not hold an answer")
	}
	if _, ok := terminalCausedBy(answer, oldKey)().(terminalCausedMsg); ok {
		t.Error("the terminal's chain held an answer after pageCauseLasts")
	}
	if _, ok := terminalCausedBy(tick(), key)().(terminalCausedMsg); ok {
		t.Error("the terminal's chain held a timer's message")
	}
}

// A send from the conversation's box whose text is /open is a request
// that may move slk's place, and the switch it makes is its own.
func TestPageSlashOpenMovesAsTheSend(t *testing.T) {
	app, pageURL := slashChannelPage(t)
	app.focusedPanel = PanelSidebar
	act := chanCommand("o1", "/open #random")
	if !pageActionMoves(act) {
		t.Fatal("a send of /open is not a request that may move slk's place")
	}
	v, place := app.threadPage.store.Version(), app.threadPage.placeGen
	runCaused(app, heldAnswers(app, act))
	cs := fetchCommits(t, pageURL, v).Commits
	movers := placeMovers(cs, place)
	if app.activeChannelID != "C2" || len(movers) == 0 {
		t.Fatalf("active %s, moves %v; want #random open", app.activeChannelID, movers)
	}
	for _, m := range movers {
		if !strings.HasSuffix(m, `"o1"`) {
			t.Errorf("the switch of /open moved slk's place in %s, want by o1", m)
		}
	}
}

// open-link to a parent message with replies, in a conversation slk has
// not loaded, moves slk's place in three updates, all the link's: its
// own, which sets up the navigation (pendingLinkNav, part of the place),
// the conversation switch, and the parent's thread, when the
// conversation's messages land (deliverPendingLinkNav). Its outcome
// settles in the last, where the thread opens.
func TestPageOpenLinkToAParentMovesAsTheLinkAndSettlesWhereItsThreadOpens(t *testing.T) {
	noToastTimers(t)
	old := parityHistory["C2"]
	parityHistory["C2"] = append(append([]messages.MessageItem(nil), old...), messages.MessageItem{TS: "1700000000.000300", UserID: "U9", UserName: "Nadia", Text: "release notes", ReplyCount: 2})
	t.Cleanup(func() { parityHistory["C2"] = old })
	link := "https://acme.slack.com/archives/C2/p1700000000000300"
	w := parityApp(t, &parityOutside{})
	w.app.messagepane.SetMessages(append(w.app.messagepane.Messages(), messages.MessageItem{TS: "9.0", UserID: "U9", Text: "<" + link + ">"}))
	w.steps = nil
	id := w.act(gui.ActionOpenLink, onChannelOf("9.0"), &gui.OpenLink{URL: link})
	settledAt, moves := -1, []int{}
	for i, s := range w.steps {
		for _, o := range s.settled {
			if strings.HasPrefix(o, id+" ") && settledAt < 0 {
				settledAt = i
			}
		}
		if s.moved {
			if s.by != id {
				t.Errorf("step %d (%s) moved slk's place by %q, want %s", i, s.msg, s.by, id)
			}
			moves = append(moves, i)
		}
	}
	if w.app.activeChannelID != "C2" || !w.app.threadVisible || w.app.threadPanel.ThreadTS() != "1700000000.000300" {
		t.Errorf("slk is in %s, thread %v %s; want the parent's thread open in C2", w.app.activeChannelID, w.app.threadVisible, w.app.threadPanel.ThreadTS())
	}
	if len(moves) < 3 || settledAt != moves[len(moves)-1] {
		t.Errorf("%s moved slk's place in steps %v and settled in step %d; want three moves or more, settled with the last", id, moves, settledAt)
	}
	if s := w.steps[settledAt]; settledAt >= 0 && !slices.Contains(s.settled, id+" done") {
		t.Errorf("%s settled %q, want done", id, s.settled)
	}
}

// open-link to a message slk cannot find, in a conversation it has not
// loaded, switches there and then drops the navigation, as the terminal's
// link does (with its toast): the link fails, it is not done.
func TestPageOpenLinkToAMissingMessageFails(t *testing.T) {
	noToastTimers(t)
	link := "https://acme.slack.com/archives/C2/p1700000000000999"
	w := parityApp(t, &parityOutside{})
	w.app.messagepane.SetMessages(append(w.app.messagepane.Messages(), messages.MessageItem{TS: "9.0", UserID: "U9", Text: "<" + link + ">"}))
	id := w.act(gui.ActionOpenLink, onChannelOf("9.0"), &gui.OpenLink{URL: link})
	if w.app.activeChannelID != "C2" || w.app.pendingLinkNav != nil {
		t.Fatalf("set-up: slk is in %s with navigation %v; want C2 with the navigation dropped", w.app.activeChannelID, w.app.pendingLinkNav)
	}
	o, _ := keptOutcome(&w.app.threadPage, id)
	if o.State != gui.Failed || o.Reason != "slk could not open the linked message." {
		t.Errorf("the link's outcome %+v, want failed: slk could not open the linked message.", o.Outcome)
	}
}

// The app updates its Home while the page's press is in flight: the
// update is no one's and settles nothing; the press's outcome and the
// form the app opens for it land in the press's own commits, in either
// order. When the form comes first, the press settles in the commit that
// opens it, its last move.
func TestPageAppHomePressAndItsFormAreThePress(t *testing.T) {
	for _, formFirst := range []bool{false, true} {
		t.Run(fmt.Sprintf("form first %v", formFirst), func(t *testing.T) {
			a, svc, pageURL := homePageApp(t)
			a.SetAppShortcutService(&fakeShortcutService{})
			view, start := homeStop(t, a, 2)
			held := heldAnswers(a, homePress("p1", view, start, "", false))
			if got := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(got, "pending") {
				t.Fatalf("set-up: outcome %q, want pending", got)
			}
			if len(svc.clicks) != 1 {
				t.Fatalf("set-up: %d clicks", len(svc.clicks))
			}
			v := a.threadPage.store.Version()
			// The update changes the Home, so the page gets a commit for it.
			redrawn := strings.Replace(string(colonyHomeView(t)), `"In Progress · 6"`, `"In Progress · 7"`, 1)
			runCaused(a, []tea.Msg{AppViewMsg{TeamID: "T1", View: []byte(redrawn)}})
			updated := fetchCommits(t, pageURL, v).Commits
			if len(updated) == 0 {
				t.Errorf("set-up: the app's update of its Home made no commit")
			}
			for _, c := range updated {
				if c.By != "" {
					t.Errorf("the app's update of its Home is by %q", c.By)
				}
			}
			if got := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(got, "pending") {
				t.Errorf("the Home's update settled the press: %q", got)
			}
			v = a.threadPage.store.Version()
			opened := capturedViewOpened(t, svc.clicks[0].ClientToken)
			if formFirst {
				runCaused(a, []tea.Msg{opened})
				runCaused(a, held)
			} else {
				runCaused(a, held)
				runCaused(a, []tea.Msg{opened})
			}
			var formBy, settledBy []string
			together := false
			for _, c := range fetchCommits(t, pageURL, v).Commits {
				f, form := c.Parts["form"]
				form = form && strings.Contains(f, "data-view=")
				o, settled := c.Parts["outcomes"]
				settled = settled && strings.Contains(o, `data-id="p1" data-state="done"`)
				if form {
					formBy = append(formBy, c.By)
				}
				if settled {
					settledBy = append(settledBy, c.By)
				}
				together = together || form && settled
			}
			if len(formBy) == 0 || len(settledBy) == 0 {
				t.Errorf("form commits %q, settle commits %q; want both", formBy, settledBy)
			}
			if formFirst && !together {
				t.Errorf("the form opened in a commit that did not settle the press done")
			}
			for _, b := range append(formBy, settledBy...) {
				if b != "p1" {
					t.Errorf("a commit of the press's answer or its form is by %q, want p1", b)
				}
			}
		})
	}
}

// Every message slk takes from Slack or from outside it (cmd/slk sends
// them with p.Send) is no one's: only tiedTo can give its commit an
// author.
func TestOutsideMessagesHaveNoAuthor(t *testing.T) {
	for _, m := range []tea.Msg{
		NewMessageMsg{}, WSMessageDeletedMsg{}, ReactionAddedMsg{}, ReactionRemovedMsg{},
		UserTypingMsg{}, BotStatusMsg{}, AssistantStatusMsg{}, AppViewMsg{},
		ReadStateChangedMsg{}, ChannelMarkedRemoteMsg{}, ThreadMarkedRemoteMsg{},
		ConnectionStateMsg{}, ConversationOpenedMsg{}, ChannelMembershipMsg{}, SectionsRefreshedMsg{},
		PinsChangedMsg{}, PinCountMsg{}, PresenceChangeMsg{}, StatusChangeMsg{}, UserStatusChangeMsg{},
		ActivityBadgeUpdatedMsg{}, ThreadsListDirtyMsg{}, CustomEmojisLoadedMsg{},
		CustomThemesReloadedMsg{}, DraftsStaleMsg{}, CacheStaleBeforeMsg{}, MessagesLoadedMsg{},
		UserResolvedMsg{}, WorkspaceReadyMsg{}, WorkspaceFailedMsg{}, HerdrTabViewMsg{}, HerdrConnectedMsg{},
		OpenSlackLinkMsg{}, UploadProgressMsg{}, UploadResultMsg{}, threadClosedLaterMsg{},
	} {
		if by, keyAt, _ := pageAuthor(m, time.Now()); by != "" || !keyAt.IsZero() {
			t.Errorf("%T authored %q (key at %v)", m, by, keyAt)
		}
	}
}
