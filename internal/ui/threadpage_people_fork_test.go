package ui

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/peerstatus"
	"github.com/gammons/slk/internal/ui/userprofile"
	"github.com/gammons/slk/internal/usernames"
)

// peopleFakes records what slk asked Slack for, and what it copied.
type peopleFakes struct {
	fetched []string   // "team/user", one per profile fetch
	opened  [][]string // the people of each conversations.open
	openErr error      // what conversations.open answers; nil: opened
	copied  []string
}

// peopleProfiles is what the fake profile service knows; anyone else is
// not found.
var peopleProfiles = map[string]core.UserProfile{
	"U1": {UserID: "U1", Handle: "nadia", DisplayName: "Nadia", RealName: "Nadia Park", Title: "Payments lead", Pronouns: "she/her",
		Email: "nadia@example.test", TZ: "America/Chicago", TZAbbrev: "CST", TZOffset: -6 * 3600, HuddleChannelID: "C77"},
	"U2": {UserID: "U2", Handle: "owen", DisplayName: "Owen", Title: "Support", Email: "owen@example.test"},
}

// pageProfiles is the profile service of peoplePage: it records each
// fetch and has no cache.
type pageProfiles struct{ f *peopleFakes }

func (p pageProfiles) Profile(_ context.Context, team, user string) (core.UserProfile, error) {
	p.f.fetched = append(p.f.fetched, team+"/"+user)
	if prof, ok := peopleProfiles[user]; ok {
		return prof, nil
	}
	return core.UserProfile{}, errors.New("user_not_found")
}

func (pageProfiles) Cached(string, string) (core.UserProfile, bool) { return core.UserProfile{}, false }

// peoplePage is channelApp with slk's people (Nadia U1, Owen U2, Priya
// U3, the reader U9), a message from Owen (4.0) that mentions Priya, a
// message from an app (5.0), fakes for the profile fetch,
// conversations.open and the clipboard, and slk's terminal in normal
// mode with its messages pane focused.
func peoplePage(t *testing.T) (*App, *peopleFakes, string) {
	t.Helper()
	noToastTimers(t)
	app, _, pageURL := channelApp(t, nil)
	f := &peopleFakes{}
	app.currentUserID = "U9"
	app.SetUserNames(usernames.FromMap(map[string]string{"U1": "Nadia", "U2": "Owen", "U3": "Priya", "U9": "Me"}))
	app.messagepane.AppendMessage(messages.MessageItem{TS: "4.0", UserID: "U2", UserName: "Owen", Text: "ask <@U3> about the refund"})
	app.messagepane.AppendMessage(messages.MessageItem{TS: "5.0", UserID: "B1", BotID: "B1", UserName: "Deploys", Text: "shipped"})
	app.profileSvc = pageProfiles{f}
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		OpenConversation: func(users []string, req uint64) core.Cmd {
			users = slices.Clone(users)
			f.opened = append(f.opened, users)
			return func() core.Msg {
				if f.openErr != nil {
					return NewMessageFailedMsg{RequestID: req, Err: f.openErr}
				}
				return NewMessageOpenedMsg{ChannelID: "D" + strings.Join(users, ""), UserIDs: users, RequestID: req}
			}
		},
	}))
	app.SetClipboardWriter(func(text string) tea.Cmd {
		return func() tea.Msg { f.copied = append(f.copied, text); return nil }
	})
	app.sidebar.UpdatePresenceByUser("U1", "active")
	if app.presence.peers == nil {
		app.presence.peers = map[string]peerstatus.Status{}
	}
	app.presence.peers["U1"] = peerstatus.Status{Emoji: ":palm_tree:", Text: "Out until Monday", Huddle: "in_a_huddle"}
	app.Update(threadPageNoopMsg{})
	return app, f, pageURL
}

func profileAct(id, ts, user string) gui.Action {
	return gui.Action{Type: gui.ActionProfile, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", MessageTS: ts}, Args: &gui.ProfileOf{User: user}}
}

func openDMAct(id string, users, names []string) gui.Action {
	return gui.Action{Type: gui.ActionOpenDirectMessage, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.OpenDirectMessage{Users: users, Names: names}}
}

// peopleTerminal is what the page must leave as it was in the terminal.
type peopleTerminal struct {
	mode    Mode
	focus   Panel
	profile bool // K's dialog
}

func terminalNow(app *App) peopleTerminal {
	return peopleTerminal{app.mode, app.focusedPanel, app.userProfile.IsVisible()}
}

// K on the page shows its card of the message's author, with what slk's
// K card shows: the name, handle and pronouns, title, presence (a shape
// and its word), status and huddle, local time and email. slk fetches the
// profile as K does, and the terminal stays as it was: no dialog opens.
func TestPageProfile_ShowsTheAuthorsCard(t *testing.T) {
	app, f, pageURL := peoplePage(t)
	before := terminalNow(app)
	msgs := pageAct(t, app, profileAct("k1", "1.0", ""))
	if got := pageOutcomeOf(t, pageURL, "k1"); got != "done " {
		t.Fatalf("outcome %q, want done", got)
	}
	if card := pageParts(t, pageURL, "profile"); !strings.Contains(card, `data-id="k1"`) || !strings.Contains(card, "Loading profile") {
		t.Errorf("before Slack answers, the card is not loading:\n%s", card)
	}
	runOn(app, msgs)
	card := pageParts(t, pageURL, "profile")
	for _, want := range []string{
		`data-user="U1" data-name="Nadia" data-email="true" data-huddle="true"`,
		`data-url="https://` + app.activeWorkspaceDomain() + `.slack.com/team/U1"`,
		`<h2 class="pc-name">Nadia</h2>`,
		`<span>Active</span>`, `aria-hidden="true"><circle cx="8" cy="8" r="3.5" class="fill"/>`,
		"@nadia · she/her", "Payments lead", "In a huddle", "Out until Monday",
		"<dt>Local time</dt><dd>", "(CST, ", "<dt>Email</dt><dd>nadia@example.test</dd>",
	} {
		if !strings.Contains(card, want) {
			t.Errorf("the card lacks %s:\n%s", want, card)
		}
	}
	if !slices.Equal(f.fetched, []string{"T1/U1"}) {
		t.Errorf("fetched %v, want T1/U1 once", f.fetched)
	}
	if after := terminalNow(app); after != before {
		t.Errorf("the terminal moved: %+v, was %+v", after, before)
	}
}

// A click on a person's mention shows that person's card; a person the
// message neither wrote nor mentions, a bot's message for K, a message
// no longer in the column and another workspace are refused, and slk
// fetches nothing for them.
func TestPageProfile_MentionAndRefusals(t *testing.T) {
	app, f, pageURL := peoplePage(t)
	runOn(app, pageAct(t, app, profileAct("m1", "4.0", "U3")))
	if card := pageParts(t, pageURL, "profile"); !strings.Contains(card, `data-id="m1"`) || !strings.Contains(card, `data-user="U3" data-name="Priya"`) {
		t.Errorf("the mention's card:\n%s", card)
	}
	if card := pageParts(t, pageURL, "profile"); !strings.Contains(card, "Couldn&#39;t load full profile: user_not_found") {
		t.Errorf("a failed fetch is not said on the card:\n%s", card)
	}
	f.fetched = nil
	other := profileAct("r4", "1.0", "")
	other.TeamID = "T2"
	for _, c := range []struct {
		act  gui.Action
		want string
	}{
		{profileAct("r1", "1.0", "U3"), "refused That message does not mention that person, so slk shows no profile."},
		{profileAct("r2", "5.0", ""), "refused " + noProfileToast + "."},
		{profileAct("r3", "8.0", ""), "refused That message is no longer in the conversation, so nothing was sent."},
		{other, "refused slk has switched to another workspace, so nothing was sent."},
	} {
		runOn(app, pageAct(t, app, c.act))
		if got := pageOutcomeOf(t, pageURL, c.act.ID); got != c.want {
			t.Errorf("%s: outcome %q, want %q", c.act.ID, got, c.want)
		}
	}
	if len(f.fetched) != 0 {
		t.Errorf("refused cards fetched %v", f.fetched)
	}
}

// The page's card is K's: for the same message, the same fetch and the
// same rows, read by the same code (userprofile).
func TestPageProfileMatchesTheKKey(t *testing.T) {
	for _, ts := range []string{"1.0", "4.0"} {
		page, pf, _ := peoplePage(t)
		runOn(page, pageAct(t, page, profileAct("k1", ts, "")))
		key, kf, _ := peoplePage(t)
		key.messagepane.SelectByTS(ts)
		pressKey(t, key, keyPress('K'))
		if !key.userProfile.IsVisible() || !slices.Equal(pf.fetched, kf.fetched) {
			t.Fatalf("%s: K opened %v and fetched %v; the page fetched %v", ts, key.userProfile.IsVisible(), kf.fetched, pf.fetched)
		}
		live := userprofile.Live{Presence: "active", Status: page.presence.peers["U1"], Now: time.Unix(1_700_000_000, 0)}
		if got, want := partOf[*profilePart](&page.threadPage).card.Page(live), key.userProfile.Page(live); got != want {
			t.Errorf("%s: the page's card %+v, K's %+v", ts, got, want)
		}
	}
}

// Copy email and Copy huddle link go through slk's copy, as e and c on
// K's card do, and the page says so only once slk ran it. The email is
// in no outcome. A copy for a card slk no longer holds is refused.
func TestPageCopyProfile_CopiesThroughSlk(t *testing.T) {
	app, f, pageURL := peoplePage(t)
	runOn(app, pageAct(t, app, profileAct("k1", "1.0", "")))
	copyOf := func(id, user, what string) gui.Action {
		return gui.Action{Type: gui.ActionCopyProfile, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.CopyProfile{User: user, What: what}}
	}
	msgs := pageAct(t, app, copyOf("c1", "U1", gui.CopyEmail))
	if got := pageOutcomeOf(t, pageURL, "c1"); got != "pending " {
		t.Fatalf("before slk ran the copy: outcome %q", got)
	}
	runOn(app, msgs)
	runOn(app, pageAct(t, app, copyOf("c2", "U1", gui.CopyHuddle)))
	runOn(app, pageAct(t, app, copyOf("c3", "U2", gui.CopyEmail)))
	if want := []string{"nadia@example.test", "https://app.slack.com/huddle/T1/C77"}; !slices.Equal(f.copied, want) {
		t.Errorf("copied %v, want %v", f.copied, want)
	}
	for id, want := range map[string]string{"c1": "done ", "c2": "done ", "c3": "refused slk no longer has that card. Open it again."} {
		if got := pageOutcomeOf(t, pageURL, id); got != want {
			t.Errorf("%s: outcome %q, want %q", id, got, want)
		}
	}
	if strings.Contains(pageParts(t, pageURL, "outcomes"), "@example.test") {
		t.Error("an outcome carries the email")
	}
}

// A workspace switch closes the card: its person is another workspace's.
func TestPageProfile_AWorkspaceSwitchClosesIt(t *testing.T) {
	app, _, pageURL := peoplePage(t)
	runOn(app, pageAct(t, app, profileAct("k1", "1.0", "")))
	app.activeTeamID = "T2"
	app.Update(threadPageNoopMsg{})
	if card := pageParts(t, pageURL, "profile"); card != "" {
		t.Errorf("the card stays open in another workspace:\n%s", card)
	}
}

// Message on the card, or the New message picker's Open, opens the
// direct message as Ctrl+N's Enter does, and slk shows it with its mode
// and focus as they were; the page's outcome is done once slk switched.
func TestPageOpenDirectMessage_OpensAndKeepsTheTerminal(t *testing.T) {
	for _, c := range []struct {
		name         string
		users, names []string
		channel      string
	}{
		{"one person", []string{"U1"}, []string{"Nadia"}, "DU1"},
		{"a group", []string{"U1", "U3"}, []string{"Nadia", "Priya"}, "DU1U3"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, f, pageURL := peoplePage(t)
			before := terminalNow(app)
			msgs := pageAct(t, app, openDMAct("o1", c.users, c.names))
			if got := pageOutcomeOf(t, pageURL, "o1"); got != "pending " {
				t.Fatalf("before Slack answers: outcome %q", got)
			}
			runOn(app, msgs)
			if len(f.opened) != 1 || !slices.Equal(f.opened[0], c.users) {
				t.Errorf("conversations.open for %v, want %v", f.opened, c.users)
			}
			if app.activeChannelID != c.channel {
				t.Errorf("slk shows %s, want %s", app.activeChannelID, c.channel)
			}
			if got := pageOutcomeOf(t, pageURL, "o1"); got != "done " {
				t.Errorf("outcome %q, want done", got)
			}
			if after := terminalNow(app); after != before {
				t.Errorf("the terminal moved: %+v, was %+v", after, before)
			}
		})
	}
}

// slk opens nothing it was not shown, nor while the terminal is busy or
// another open is on its way, and says why.
func TestPageOpenDirectMessage_Refuses(t *testing.T) {
	app, f, pageURL := peoplePage(t)
	nine := []string{"U1", "U2", "U3", "U4", "U5", "U6", "U7", "U8", "U10"}
	other := openDMAct("r2", []string{"U1"}, []string{"Nadia"})
	other.TeamID = "T2"
	for _, c := range []struct {
		act   gui.Action
		setup func()
		want  string
	}{
		{openDMAct("r1", []string{"U1"}, []string{"Nadine"}), nil, "refused slk calls that person Nadia, not Nadine, so nothing was opened. Check who you chose."},
		{other, nil, "refused slk has switched to another workspace, so nothing was done."},
		{openDMAct("r3", nine, nine), nil, "refused A group message holds 8 people besides you at most."},
		{openDMAct("r4", []string{"U1", "U1"}, []string{"Nadia", "Nadia"}), nil, "refused Each person can be chosen once, so nothing was opened."},
		{openDMAct("r5", []string{"U1", "U9"}, []string{"Nadia", "Me"}), nil, "refused You are in every group message already, so nothing was opened."},
		{openDMAct("r6", nil, nil), nil, "refused Choose someone to message."},
		{openDMAct("r7", []string{"U1"}, []string{"Nadia"}), func() { app.SetMode(ModeInsert) }, "refused slk is writing a message in the terminal. Send it or press Esc there first."},
		{openDMAct("r8", []string{"U1"}, []string{"Nadia"}), func() { app.SetMode(ModeNormal); app.newMessageInFlightID = 7 }, "refused slk is still opening another conversation. Try again in a moment."},
	} {
		if c.setup != nil {
			c.setup()
		}
		runOn(app, pageAct(t, app, c.act))
		if got := pageOutcomeOf(t, pageURL, c.act.ID); got != c.want {
			t.Errorf("%s: outcome %q, want %q", c.act.ID, got, c.want)
		}
	}
	if len(f.opened) != 0 || app.activeChannelID != "C1" {
		t.Errorf("refused opens called conversations.open %v; slk shows %s", f.opened, app.activeChannelID)
	}
}

// The busy rule holds when the open lands: a terminal that started
// writing meanwhile keeps its conversation; the direct message joins
// slk's list, and the page says slk did not switch.
func TestPageOpenDirectMessage_BusyWhenItLands(t *testing.T) {
	app, _, pageURL := peoplePage(t)
	msgs := pageAct(t, app, openDMAct("o1", []string{"U1"}, []string{"Nadia"}))
	app.SetMode(ModeInsert)
	runOn(app, msgs)
	if app.activeChannelID != "C1" || app.mode != ModeInsert {
		t.Errorf("slk shows %s in mode %v; want C1 kept, writing", app.activeChannelID, app.mode)
	}
	if _, ok := app.sidebarItem("DU1"); !ok {
		t.Error("the direct message is not in slk's list")
	}
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "done Opened the conversation with Nadia. slk did not switch to it because you are busy in the terminal." {
		t.Errorf("outcome %q", got)
	}
	if app.openingConversation() {
		t.Error("slk still waits on the open")
	}
}

// Slack's refusal to open says Slack's reason on the page, and slk stays
// where it was.
func TestPageOpenDirectMessage_FailureSaysWhy(t *testing.T) {
	app, f, pageURL := peoplePage(t)
	f.openErr = errors.New("cannot_dm_bot")
	runOn(app, pageAct(t, app, openDMAct("o1", []string{"U2"}, []string{"Owen"})))
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "failed Slack did not open the conversation (cannot_dm_bot)." {
		t.Errorf("outcome %q", got)
	}
	if app.activeChannelID != "C1" || app.openingConversation() {
		t.Errorf("slk shows %s, opening %v", app.activeChannelID, app.openingConversation())
	}
}

// The page's open is Ctrl+N's: the same people to Slack, the same
// conversation shown, the same list row and nothing left in flight. Only
// the mode differs: Ctrl+N's Enter goes to INSERT in the conversation's
// box, the page's leaves slk's mode as it was.
func TestPageOpenDirectMessageMatchesTheTerminal(t *testing.T) {
	page, pf, _ := peoplePage(t)
	runOn(page, pageAct(t, page, openDMAct("o1", []string{"U2"}, []string{"Owen"})))

	key, kf, _ := peoplePage(t)
	key.Update(EnterNewMessageMsg{})
	key.Update(keyPress('o'))
	key.Update(keyPress('W'))
	_, cmd := key.Update(keyCode(tea.KeyEnter))
	runOn(key, drainCmds(cmd))

	if !slices.EqualFunc(pf.opened, kf.opened, slices.Equal) || len(pf.opened) != 1 {
		t.Errorf("conversations.open: page %v, Ctrl+N %v", pf.opened, kf.opened)
	}
	if page.activeChannelID != key.activeChannelID || page.activeChannelID != "DU2" {
		t.Errorf("slk shows %s from the page, %s from Ctrl+N", page.activeChannelID, key.activeChannelID)
	}
	pi, _ := page.sidebarItem("DU2")
	ki, _ := key.sidebarItem("DU2")
	if pi != ki {
		t.Errorf("list row: page %+v, Ctrl+N %+v", pi, ki)
	}
	if page.newMessageInFlightID != 0 || key.newMessageInFlightID != 0 || page.newMessagePicker.IsVisible() != key.newMessagePicker.IsVisible() {
		t.Error("an open is left in flight, or a picker open")
	}
	if page.mode != ModeNormal || key.mode != ModeInsert {
		t.Errorf("modes: page %v (want normal), Ctrl+N %v (want insert)", page.mode, key.mode)
	}
}

// /msg from a page's box does what it does from slk's box: the same open,
// and its text waiting in the direct message's box, which slk shows.
// The terminal keeps its mode; from slk's box /msg goes to INSERT.
func TestPageMsgMatchesTheTerminal(t *testing.T) {
	for _, name := range []string{"/msg", "/dm"} {
		typed := name + " <@U1> lunch?"
		page, pf, pageURL := peoplePage(t)
		runOn(page, pageAct(t, page, chanCommand("m1", typed)))

		key, kf, _ := peoplePage(t)
		key.SetMode(ModeInsert)
		key.compose.SetValue(typed)
		runOn(key, drainCmds(pressEnter(key)))

		if !slices.EqualFunc(pf.opened, kf.opened, slices.Equal) || len(pf.opened) != 1 || !slices.Equal(pf.opened[0], []string{"U1"}) {
			t.Errorf("%s: conversations.open: page %v, slk's box %v", name, pf.opened, kf.opened)
		}
		if page.activeChannelID != "DU1" || key.activeChannelID != "DU1" {
			t.Errorf("%s: slk shows %s from the page, %s from its box", name, page.activeChannelID, key.activeChannelID)
		}
		if page.compose.Value() != "lunch?" || key.compose.Value() != "lunch?" {
			t.Errorf("%s: the direct message's box holds %q from the page, %q from slk's box", name, page.compose.Value(), key.compose.Value())
		}
		if got := pageOutcomeOf(t, pageURL, "m1"); got != "done " || page.mode != ModeNormal || page.focusedPanel != PanelMessages {
			t.Errorf("%s: outcome %q, mode %v, focus %v", name, got, page.mode, page.focusedPanel)
		}
		if box := pageParts(t, pageURL, "channel-box"); !strings.Contains(box, "lunch?") {
			t.Errorf("%s: the page's box does not follow slk to the direct message:\n%s", name, box)
		}
	}
}

// /msg from the page is refused while the terminal writes, as /open is,
// and its text stays in the box.
func TestPageMsg_RefusedWhileTheTerminalWrites(t *testing.T) {
	app, f, pageURL := peoplePage(t)
	app.SetMode(ModeInsert)
	runOn(app, pageAct(t, app, chanCommand("m1", "/msg <@U1> lunch?")))
	if got := pageOutcomeOf(t, pageURL, "m1"); !strings.HasPrefix(got, "refused slk is writing") || len(f.opened) != 0 {
		t.Errorf("outcome %q, opened %v", got, f.opened)
	}
}

// pagePeople is the New message picker's rows for q, as the page asks
// for them.
func pagePeople(t *testing.T, pageURL, q string) []string {
	t.Helper()
	resp, err := http.Get(pageURL + "people?q=" + url.QueryEscape(q))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	var got struct{ Rows []struct{ ID, Name string } }
	if err := json.Unmarshal(body, &got); err != nil {
		t.Fatalf("people?q=%s: %v: %s", q, err, body)
	}
	var ids []string
	for _, r := range got.Rows {
		ids = append(ids, r.ID+" "+r.Name)
	}
	return ids
}

// The picker offers slk's Ctrl+N people in its order: row k for what is
// typed is the person Down k times then Enter opens in slk's picker. The
// reader is not offered.
func TestPagePeopleMatchesSlksPicker(t *testing.T) {
	app, _, pageURL := peoplePage(t)
	runOn(app, pageAct(t, app, gui.Action{Type: gui.ActionPeopleList, ID: "l1", Target: gui.Target{TeamID: "T1"}}))
	for _, q := range []string{"", "a", "o", "pr", "zz"} {
		var want []string
		for k := 0; ; k++ {
			app.seedNewMessagePicker()
			app.newMessagePicker.Open()
			for _, r := range q {
				app.newMessagePicker.HandleKey(string(r))
			}
			for range k {
				app.newMessagePicker.HandleKey("down")
			}
			res := app.newMessagePicker.HandleKey("enter")
			app.newMessagePicker.Close()
			if res == nil || (k > 0 && strings.HasPrefix(want[k-1], res.UserIDs[0]+" ")) {
				break
			}
			want = append(want, res.UserIDs[0]+" "+app.userNameFor(res.UserIDs[0]))
		}
		if got := pagePeople(t, pageURL, q); !slices.Equal(got, want) {
			t.Errorf("q %q: the page offers %v, slk's picker %v", q, got, want)
		}
	}
}
