package ui

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/mentionpicker"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/wintree"
)

// sendCall is one message the fake MessageService was asked to post.
type sendCall struct{ channel, text string }

// channelMessages is what slk's pane holds of #general in channelApp: a
// thread's parent, then a run by one person.
func channelMessages() []messages.MessageItem {
	return []messages.MessageItem{
		{TS: "1.0", UserID: "U1", UserName: "Nadia", Text: "the receipt total is wrong", ReplyCount: 2},
		{TS: "2.0", UserID: "U2", UserName: "Owen", Text: "looking"},
		{TS: "3.0", UserID: "U2", UserName: "Owen", Text: "found it"},
	}
}

// channelApp is an App in team T1 showing #general (C1) in its messages
// pane, slk's channel box on it, no thread open, and the thread page
// reading it. Messages post through a fake that records them and answers
// with answer (nil: posted as ts 9.0).
func channelApp(t *testing.T, answer func(sendCall) tea.Msg) (app *App, posted *[]sendCall, pageURL string) {
	t.Helper()
	app = newTestApp(t, withSize(120, 30), withActiveTeam("T1"), withActiveChannel("C1"), withMessages(channelMessages()...))
	calls := installThreadPagePane(t, app)
	showChannel(app, "general", "Receipts and refunds", "channel")
	app.compose.SetUsers([]mentionpicker.User{{ID: "U7", DisplayName: "Nadia", Username: "nadia"}})
	posted = &[]sendCall{}
	app.messageSvc = core.NewMessageService(core.MessageServiceFuncs{
		Send: func(ch ids.ChannelID, text string) core.Msg {
			c := sendCall{string(ch), text}
			*posted = append(*posted, c)
			if answer != nil {
				return answer(c)
			}
			return MessageSentMsg{ChannelID: c.channel, Message: messages.MessageItem{TS: "9.0", UserName: "Owen", Text: text}}
		},
	})
	pressKey(t, app, keyPress('W'))
	pageURL = calls.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, posted, pageURL
}

// showChannel points slk's pane header and channel box at the active
// channel, as selecting it does.
func showChannel(app *App, name, topic, chType string) {
	app.messagepane.SetChannel(name, topic)
	app.messagepane.SetChannelType(chType)
	app.compose.SetChannel(name)
	app.compose.SetDraftContext(app.activeTeamID, app.activeChannelID, "")
	app.focusedPanel = PanelMessages
}

// pageParts is the named parts of the page, as the page fetches them,
// one after the other.
func pageParts(t *testing.T, pageURL string, names ...string) string {
	t.Helper()
	var page strings.Builder
	for _, part := range names {
		resp, err := http.Get(pageURL + "part/" + part)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		page.Write(body)
	}
	return page.String()
}

func channelPage(t *testing.T, pageURL string) string {
	t.Helper()
	return pageParts(t, pageURL, "channel-head", "channel", "channel-box", "outcomes")
}

// chanSend is the page's message to the conversation channelApp shows.
func chanSend(text string) gui.Action {
	return gui.Action{Type: gui.ActionSend, ID: "s1", Target: gui.Target{TeamID: "T1", ChannelID: "C1"}, Args: &gui.ChannelMessage{Text: text}}
}

func sendArgs(act *gui.Action) *gui.ChannelMessage { return act.Args.(*gui.ChannelMessage) }

func channelPlaceholders(app *App) int {
	n := 0
	for _, m := range app.messagepane.Messages() {
		if strings.HasPrefix(m.TS, "local:") {
			n++
		}
	}
	return n
}

// w with no thread open opens the page on the conversation slk shows:
// its header, its messages, and its box, which starts from slk's draft.
func TestChannelPage_WShowsTheChannel(t *testing.T) {
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"), withActiveChannel("C1"), withMessages(channelMessages()...))
	calls := installThreadPagePane(t, app)
	showChannel(app, "general", "Receipts & refunds", "channel")
	app.compose.SetValue("half typed")
	msgs := pressKey(t, app, keyPress('W'))
	if len(calls.opens) != 1 || toastText(msgs) != "" {
		t.Fatalf("w with no thread: opens %+v, toast %q; want the page opened", calls.opens, toastText(msgs))
	}
	readThreadPage(t, app, calls.opens[0].url)
	page := channelPage(t, calls.opens[0].url)
	for _, want := range []string{
		`<span class="chan"><span class="hash">#</span>general</span><span class="topic" title="Receipts &amp; refunds">Receipts &amp; refunds</span>`,
		`<div class="msgs" data-team="T1" data-thread="C1/" data-more="1" data-you="">`,
		`<article class="msg" id="c-1.0">`, `<span>2 replies</span>`,
		`<article class="msg cont" id="c-3.0">`,
		`data-draft="half typed"`, `data-placeholder="Message #general"`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("page lacks %s:\n%s", want, page)
		}
	}
	if thread := pageParts(t, calls.opens[0].url, "thread"); !strings.Contains(thread, `data-thread=""`) {
		t.Errorf("no thread is open, but the thread part shows one:\n%s", thread)
	}
}

// A direct message's box reads as Slack's does, with no #, and so does
// its header: with a person, with a group and with an app.
func TestChannelPage_DirectMessageBox(t *testing.T) {
	for _, chType := range []string{"dm", "group_dm", "app"} {
		app, _, pageURL := channelApp(t, nil)
		showChannel(app, "Ines Okafor", "", chType)
		app.Update(threadPageNoopMsg{})
		if page := channelPage(t, pageURL); !strings.Contains(page, `data-placeholder="Message Ines Okafor"`) || strings.Contains(page, `class="hash"`) {
			t.Errorf("%s: a direct message is named with a #:\n%s", chType, page)
		}
	}
}

// Where slk shows a view the page cannot draw yet, the page says so in
// one line naming it, and the channel's box hides.
func TestChannelPage_NamesAViewItCannotDraw(t *testing.T) {
	for _, c := range []struct {
		name string
		set  func(*App)
		says string
	}{
		{"Threads", func(a *App) { a.view = ViewThreads }, "slk is showing Threads."},
		{"Drafts", func(a *App) { a.view = ViewDrafts }, "slk is showing Drafts."},
		{"Activity", func(a *App) { a.view = ViewActivity }, "slk is showing Activity."},
		{"App Home", func(a *App) { a.view = ViewAppHome }, "slk is showing Home."}, // the page draws the Home over it (threadpage_apphome_fork.go)
		{"search", func(a *App) { a.mode = ModeWorkspaceSearch }, "slk is showing search results"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, _, pageURL := channelApp(t, nil)
			c.set(app)
			app.Update(threadPageNoopMsg{})
			page := channelPage(t, pageURL)
			if !strings.Contains(page, `<p class="empty">`+c.says) || strings.Contains(page, `id="c-`) || !strings.Contains(page, `<div data-thread=""></div>`) {
				t.Errorf("page does not name the view in place of the channel and hide the box:\n%s", page)
			}
		})
	}
}

// bigChannel fills slk's pane with n messages, oldest first, all today.
func bigChannel(app *App, n int) {
	start := time.Now().Add(-time.Duration(n) * time.Second)
	msgs := make([]messages.MessageItem, n)
	for i := range msgs {
		msgs[i] = messages.MessageItem{
			TS: fmt.Sprintf("%d.%06d", start.Unix()+int64(i), 100), UserID: fmt.Sprintf("U%d", i%7), UserName: fmt.Sprintf("Person %d", i%7),
			Text: fmt.Sprintf("Thanks <@U%d>, I looked at *the totals* in `checkout/totals.ts` and _it_ rounds wrong :thumbsup: see <https://example.com/issues/%d|issue %d>.", i%7, i, i),
		}
	}
	app.messagepane.SetMessages(msgs)
}

// A cursor move or a scroll in slk's messages pane feeds the page
// nothing, even with a page reading; a change to what the pane shows
// does.
func TestChannelPage_CursorMovesFeedNothing(t *testing.T) {
	app, _, pageURL := channelApp(t, nil)
	bigChannel(app, 300)
	app.View()
	app.Update(threadPageNoopMsg{})
	app.View()
	fed := fedParts(app)
	for i, k := range []rune{'k', 'k', 'j', 'G', 'g', 'j'} {
		app.Update(keyPress(k))
		app.View()
		if now := fedParts(app); now != fed {
			t.Fatalf("key %d (%c) fed the page again: %s -> %s", i, k, fed, now)
		}
	}
	app.messagepane.ScrollUp(5)
	app.Update(threadPageNoopMsg{})
	app.View()
	if fedParts(app) != fed {
		t.Fatalf("a scroll fed the page again")
	}
	_ = pageURL
	// A cursor move renders nothing: a message changed behind the pane's
	// back, which moves no content version, stays as the page drew it.
	held := app.messagepane.Messages()
	was := held[len(held)-1].Text
	held[len(held)-1].Text = "changed behind the pane"
	app.Update(keyPress('k'))
	app.View()
	if html, _, _ := app.threadPage.store.Part("channel"); strings.Contains(html, "changed behind the pane") {
		t.Fatalf("a cursor move rendered the channel again")
	}
	held[len(held)-1].Text = was

	newest := func() messages.MessageItem { m := app.messagepane.Messages(); return m[len(m)-1] }
	changes := []struct {
		name   string
		change func()
		shows  string
	}{
		{"new message", func() {
			app.messagepane.AppendMessage(messages.MessageItem{TS: fmt.Sprintf("%d.000200", time.Now().Unix()), UserName: "Owen", Text: "a new message"})
		}, "a new message"},
		{"reaction", func() { app.messagepane.UpdateReaction(newest().TS, "tada", "U1", false) }, ":tada:"},
		{"edit", func() {
			m := newest()
			m.Text = "edited words"
			app.messagepane.UpdateMessageInPlace(m)
		}, "edited words"},
		{"a reply in a thread", func() { app.messagepane.IncrementReplyCount(newest().TS, "77.0", "U3") }, "1 reply"},
		{"read mark", func() {
			msgs := app.messagepane.Messages()
			app.messagepane.SetLastReadTS(msgs[len(msgs)-3].TS)
		}, `id="c-new"`},
		{"delete", func() { app.messagepane.RemoveMessageByTS(newest().TS) }, ""},
		{"history reloaded with the cache gone", func() {
			app.messagepane.InvalidateCache()
			msgs := append([]messages.MessageItem(nil), app.messagepane.Messages()...)
			msgs[len(msgs)-1].Text = "reloaded words"
			app.messagepane.SetMessages(msgs)
		}, "reloaded words"},
	}
	for _, c := range changes {
		_, before := storePage(app.threadPage.store)
		c.change()
		app.Update(threadPageNoopMsg{})
		app.View()
		page, after := storePage(app.threadPage.store)
		if after == before || c.shows != "" && !strings.Contains(page, c.shows) {
			t.Errorf("%s: version %d -> %d, page shows %q: %v", c.name, before, after, c.shows, strings.Contains(page, c.shows))
		}
	}
}

// The page shows the newest channelWindow messages slk holds; reaching
// the top widens it by channelWindow at a time, and once it holds every
// loaded message, slk loads older ones by its own scroll-up path, which
// the window then takes in. Back at the newest, it is the newest
// channelWindow again.
func TestChannelPage_ShowsAWindowAndLoadsOlder(t *testing.T) {
	app, _, pageURL := channelApp(t, nil)
	var fetched []string
	setChannelFuncsForTest(app, core.ChannelServiceFuncs{FetchOlder: func(ch ids.ChannelID, oldest ids.MessageTS) core.Msg {
		fetched = append(fetched, string(ch)+" "+string(oldest))
		return nil
	}})
	bigChannel(app, 450)
	app.Update(threadPageNoopMsg{})
	msgs := app.messagepane.Messages()
	shown := func() int { return strings.Count(pageParts(t, pageURL, "channel"), `<article class="msg`) }
	if n := shown(); n != channelWindow {
		t.Fatalf("page shows %d messages, want the newest %d", n, channelWindow)
	}
	if page := pageParts(t, pageURL, "channel"); !strings.Contains(page, `id="c-`+msgs[len(msgs)-1].TS+`"`) || strings.Contains(page, `id="c-`+msgs[len(msgs)-channelWindow-1].TS+`"`) {
		t.Errorf("the window is not the newest messages")
	}
	older := gui.Action{Type: gui.ActionOlder, ID: "o1", Target: gui.Target{TeamID: "T1", ChannelID: "C1"}, Args: &gui.Older{}}
	update(app, pageAct(t, app, older))
	if n := shown(); n != 2*channelWindow || len(fetched) != 0 {
		t.Fatalf("after one: %d shown, fetched %v; want %d and nothing fetched", n, fetched, 2*channelWindow)
	}
	older.ID = "o2"
	update(app, pageAct(t, app, older))
	if n := shown(); n != 450 || len(fetched) != 0 {
		t.Fatalf("after two: %d shown, fetched %v; want all 450", n, fetched)
	}
	older.ID = "o3"
	pageAct(t, app, older)
	if want := "C1 " + msgs[0].TS; len(fetched) != 1 || fetched[0] != want {
		t.Fatalf("with every loaded message shown, fetched %v; want slk's own fetch of what is older than %s", fetched, msgs[0].TS)
	}
	app.messagepane.PrependMessages([]messages.MessageItem{{TS: "1000000000.000100", UserName: "Owen", Text: "from long ago"}})
	app.Update(threadPageNoopMsg{})
	if page := pageParts(t, pageURL, "channel"); !strings.Contains(page, "from long ago") || !strings.Contains(page, `data-wide="1"`) {
		t.Errorf("older messages slk loaded do not show, or the root does not say the window is wide")
	}
	// The reader back at the newest message: the window is the newest
	// channelWindow again.
	newest := gui.Action{Type: gui.ActionNewest, ID: "n1", Target: gui.Target{TeamID: "T1", ChannelID: "C1"}, Args: &gui.Newest{}}
	update(app, pageAct(t, app, newest))
	if n := shown(); n != channelWindow || strings.Contains(pageParts(t, pageURL, "channel"), "data-wide") {
		t.Fatalf("after newest: %d shown, want the newest %d and no data-wide", n, channelWindow)
	}
	// Another conversation starts at the window again.
	app.activeChannelID = "C2"
	bigChannel(app, 450)
	app.Update(threadPageNoopMsg{})
	if n := shown(); n != channelWindow {
		t.Errorf("another conversation shows %d messages, want %d", n, channelWindow)
	}
}

// With windows split, the page shows the conversation of the focused
// one, as slk's keys act on it, and follows focus to another.
func TestChannelPage_FollowsTheFocusedWindow(t *testing.T) {
	app, _, pageURL := channelApp(t, nil)
	app.width, app.height = 200, 50
	_ = app.splitWindow(wintree.SplitSideBySide)
	app.messagepane.SetMessages([]messages.MessageItem{{TS: "8.0", UserName: "Owen", Text: "only in the new window"}})
	app.Update(threadPageNoopMsg{})
	if page := pageParts(t, pageURL, "channel"); !strings.Contains(page, "only in the new window") {
		t.Fatalf("page does not show the focused window:\n%s", page)
	}
	app.cycleWindow()
	app.Update(threadPageNoopMsg{})
	if page := pageParts(t, pageURL, "channel"); strings.Contains(page, "only in the new window") || !strings.Contains(page, "found it") {
		t.Errorf("page does not follow focus to the other window:\n%s", page)
	}
}

// A message from the page posts the text with its mentions translated to
// the conversation, shows as sending until Slack answers, then as sent.
func TestPageSend_PostsToTheChannel(t *testing.T) {
	app, posted, pageURL := channelApp(t, nil)
	answers := pageAct(t, app, chanSend("@Nadia on it"))
	if want := (sendCall{"C1", "<@U7> on it"}); len(*posted) != 1 || (*posted)[0] != want {
		t.Fatalf("posted %+v, want [%+v]", *posted, want)
	}
	page := channelPage(t, pageURL)
	if !strings.Contains(page, `<article class="msg pending" id="c-local:1">`) || !strings.Contains(page, `<i data-id="s1" data-state="pending"></i>`) {
		t.Errorf("page does not show the message as sending:\n%s", page)
	}
	update(app, answers)
	page = channelPage(t, pageURL)
	if strings.Contains(page, "c-local:") || !strings.Contains(page, `id="c-9.0"`) || !strings.Contains(page, `<i data-id="s1" data-state="done"></i>`) {
		t.Errorf("page does not show the message as sent:\n%s", page)
	}
	if app.compose.Value() != "" {
		t.Errorf("slk's channel box holds %q after the send", app.compose.Value())
	}
}

// slk refuses a message for a conversation it no longer shows, or for
// another workspace, posts nothing and tells the page why.
func TestPageSend_RefusesWhatSlkNoLongerShows(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(*App, *gui.Action)
		why    string
	}{
		{"another channel named", func(_ *App, act *gui.Action) { act.ChannelID = "C9" }, "no longer open"},
		{"slk shows another channel", func(app *App, _ *gui.Action) { app.activeChannelID = "C2" }, "no longer open"},
		{"slk shows Threads", func(app *App, _ *gui.Action) { app.view = ViewThreads }, "no longer open"},
		{"slk shows search results", func(app *App, _ *gui.Action) { app.mode = ModeWorkspaceSearch }, "no longer open"},
		{"no channel named", func(_ *App, act *gui.Action) { act.ChannelID = "" }, "no longer open"},
		{"a thread named", func(app *App, act *gui.Action) {
			openTestThread(app)
			act.ThreadTS = "1.0"
		}, "not in the conversation"},
		{"another workspace", func(_ *App, act *gui.Action) { act.TeamID = "T2" }, "another workspace"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, posted, pageURL := channelApp(t, nil)
			act := chanSend("on it")
			c.change(app, &act)
			update(app, pageAct(t, app, act))
			if len(*posted) != 0 || channelPlaceholders(app) != 0 {
				t.Errorf("posted %+v, %d placeholders; want nothing", *posted, channelPlaceholders(app))
			}
			if page := pageParts(t, pageURL, "outcomes"); !strings.Contains(page, `<i data-id="s1" data-state="refused">`) || !strings.Contains(page, c.why) {
				t.Errorf("page does not say why (%q):\n%s", c.why, page)
			}
		})
	}
}

// Every one of the Enter key's checks on slk's channel box holds for the
// page's send: nothing is posted, slk's box keeps its text, and the page
// says why.
func TestPageSend_RefusesWhatSlksBoxCannotSend(t *testing.T) {
	for _, c := range []struct {
		name string
		set  func(*App, *gui.Action)
		why  string
	}{
		{"read-only conversation", func(app *App, _ *gui.Action) {
			app.readOnlyChannels = map[string]bool{"C1": true}
			app.syncComposeDisabled("test")
		}, "This conversation is read-only."},
		{"upload in flight", func(app *App, _ *gui.Action) { app.compose.SetUploading(true) }, "slk is uploading a file"},
		{"editing in the channel", func(app *App, _ *gui.Action) { app.editing.Begin("C1", "2.0", PanelMessages, "") }, "slk is editing a message in this conversation"},
		{"box on another conversation", func(app *App, _ *gui.Action) { app.compose.SetDraftContext("T1", "C2", "") }, "not on this conversation"},
		{"a file in slk's box", func(app *App, _ *gui.Action) {
			app.compose.AddAttachment(core.PendingAttachment{Filename: "receipt.png", Bytes: []byte{1}, Mime: "image/png", Size: 1})
		}, "holds a file"},
		{"nothing to send", func(_ *App, act *gui.Action) { sendArgs(act).Text = "" }, "nothing to send"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, posted, pageURL := channelApp(t, nil)
			act := chanSend("on it")
			c.set(app, &act)
			pageWriteFor(app, act)
			kept := app.compose.Value()
			update(app, pageActOnly(t, app, act))
			if len(*posted) != 0 || channelPlaceholders(app) != 0 {
				t.Errorf("posted %+v; want nothing", *posted)
			}
			if app.compose.Value() != kept {
				t.Errorf("slk's box holds %q, want %q kept", app.compose.Value(), kept)
			}
			if page := pageParts(t, pageURL, "outcomes"); !strings.Contains(page, `data-state="refused">`) || !strings.Contains(page, c.why) {
				t.Errorf("page does not say why (%q):\n%s", c.why, page)
			}
		})
	}
}

// Text the page's box started from (slk's draft) is sent and leaves
// slk's box; text that only starts with a slash is a message.
func TestPageSend_SendsWhatSlksBoxStartedFrom(t *testing.T) {
	app, posted, _ := channelApp(t, nil)
	app.compose.SetValue("half typed")
	act := chanSend("half typed, finished on the page")
	update(app, pageAct(t, app, act))
	if len(*posted) != 1 || app.compose.Value() != "" {
		t.Errorf("posted %+v, slk's box %q; want it sent and the box emptied", *posted, app.compose.Value())
	}
	act = chanSend("/path/to/file is broken")
	act.ID = "s2"
	update(app, pageAct(t, app, act))
	if len(*posted) != 2 {
		t.Errorf("text starting with a slash was not sent: %+v", *posted)
	}
}

// A post Slack refuses takes the placeholder away, and the page says why
// in words.
func TestPageSend_FailedSendRemovesThePlaceholder(t *testing.T) {
	for reason, words := range map[string]string{
		"channel_not_found":           "Slack did not take the message (channel_not_found).",
		"restricted_action_read_only": "This conversation is read-only.",
	} {
		app, _, pageURL := channelApp(t, func(c sendCall) tea.Msg {
			return MessageSendFailedMsg{ChannelID: c.channel, Reason: reason}
		})
		answers := pageAct(t, app, chanSend("on it"))
		if channelPlaceholders(app) != 1 {
			t.Fatalf("%s: %d placeholders while sending", reason, channelPlaceholders(app))
		}
		update(app, answers)
		page := channelPage(t, pageURL)
		if channelPlaceholders(app) != 0 || strings.Contains(page, "c-local:") {
			t.Errorf("%s: the placeholder stayed:\n%s", reason, page)
		}
		if want := `<i data-id="s1" data-state="failed">` + words + `</i>`; !strings.Contains(page, want) {
			t.Errorf("%s: page lacks %s:\n%s", reason, want, page)
		}
	}
}

// The same send twice, as the page sends it again when slk's answer was
// lost, posts once.
func TestPageSend_SameActionTwicePostsOnce(t *testing.T) {
	app, posted, _ := channelApp(t, nil)
	update(app, pageAct(t, app, chanSend("on it")))
	update(app, pageAct(t, app, chanSend("on it")))
	if len(*posted) != 1 {
		t.Errorf("posted %+v, want once", *posted)
	}
}

// A message from the page leaves the terminal's mode, focus and the
// thread box's text as they were.
func TestPageSend_LeavesTheTerminalAsItIs(t *testing.T) {
	app, posted, _ := channelApp(t, nil)
	openTestThread(app, "looking")
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	app.threadCompose.Focus()
	app.threadCompose.SetValue("half a reply")
	app.SetMode(ModeInsert)
	update(app, pageAct(t, app, chanSend("on it")))
	if len(*posted) != 1 {
		t.Fatalf("posted %+v", *posted)
	}
	if app.mode != ModeInsert || app.focusedPanel != PanelThread || app.threadCompose.Value() != "half a reply" {
		t.Errorf("mode %v, focus %v, thread box %q; want insert mode in the thread box, its text kept", app.mode, app.focusedPanel, app.threadCompose.Value())
	}
}

// channelSendOutcome is everything a channel message leaves behind that
// the page's send and the Enter key must agree on.
type channelSendOutcome struct {
	posted      []sendCall
	placeholder string // the placeholder's text
	box         string // slk's channel box after the send
	gen         uint64 // the draft's generation: a send moves it
	synced      bool
	observed    bool
	touched     bool
	rows        int    // the Drafts list's rows for the conversation
	selected    string // slk's selected message once the post is answered
	newest      string // the pane's newest message once answered
}

// The page's message runs the Enter key's send in the channel box: both
// go in through App.Update, the Enter key in insert mode and the page's
// action through reducePageAction, and leave the same post, placeholder,
// box, draft bookkeeping and selected message.
func TestPageSendMatchesTheEnterKey(t *testing.T) {
	run := func(viaPage bool) channelSendOutcome {
		app, posted, _ := channelApp(t, nil)
		key := core.DraftKey{TeamID: "T1", ChannelID: "C1"}
		const typed = "@Nadia on it"
		app.compose.SetValue(typed)
		app.drafts.synced[key] = typed
		app.drafts.observed[key] = draftObserved{text: typed, at: time.Unix(1, 0)}
		app.drafts.rows["T1"] = []core.Draft{{ID: "Dr1", Key: key, Text: typed}}
		var answers []tea.Msg
		if viaPage {
			// Typed on the page: its write, then its send.
			app.compose.SetValue("")
			answers = pageAct(t, app, chanSend(typed))
		} else {
			app.focusedPanel = PanelMessages
			app.SetMode(ModeInsert)
			app.compose.Focus()
			_, cmd := app.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
			for _, m := range drainCmds(cmd) {
				if m, ok := m.(SendMessageMsg); ok {
					_, c := app.Update(m)
					answers = drainCmds(c)
				}
			}
		}
		out := channelSendOutcome{box: app.compose.Value()}
		for _, m := range app.messagepane.Messages() {
			if strings.HasPrefix(m.TS, "local:") {
				out.placeholder = m.Text
			}
		}
		update(app, answers)
		if m, ok := app.messagepane.SelectedMessage(); ok {
			out.selected = m.TS
		}
		msgs := app.messagepane.Messages()
		out.newest = msgs[len(msgs)-1].TS
		out.posted = *posted
		out.gen = app.drafts.genPtr(key).Load()
		_, out.synced = app.drafts.synced[key]
		_, out.observed = app.drafts.observed[key]
		out.touched = app.drafts.touched[key] > 0
		out.rows = len(app.drafts.rows["T1"])
		return out
	}
	key, page := run(false), run(true)
	if len(key.posted) != 1 || key.placeholder == "" {
		t.Fatalf("the Enter key sent nothing: %+v", key)
	}
	if fmt.Sprintf("%+v", page) != fmt.Sprintf("%+v", key) {
		t.Errorf("the page's send differs from the Enter key's:\npage  %+v\nEnter %+v", page, key)
	}
}

// openThreadAct is the page asking slk to open the thread of message ts
// in the conversation channelApp shows.
func openThreadAct(ts string) gui.Action {
	return gui.Action{Type: gui.ActionOpenThread, ID: "o-" + ts, Target: gui.Target{TeamID: "T1", ChannelID: "C1", MessageTS: ts}, Args: &gui.OpenThread{}}
}

func closeThreadAct(channel, ts string) gui.Action {
	return gui.Action{Type: gui.ActionCloseThread, ID: "x-" + ts, Target: gui.Target{TeamID: "T1", ChannelID: channel, ThreadTS: ts}, Args: &gui.CloseThread{}}
}

// The page opens a message's thread in slk as Enter on it does, and slk's
// focus stays where it was; the page then shows the thread.
func TestPageOpenThread_OpensItInSlk(t *testing.T) {
	app, _, pageURL := channelApp(t, nil)
	app.messagepane.SetMessages(append(channelMessages(), messages.MessageItem{TS: "4.0", ThreadTS: "1.0", Subtype: "thread_broadcast", UserName: "Owen", Text: "also sent to the channel"}))
	for _, c := range []struct{ message, thread string }{{"2.0", "2.0"}, {"4.0", "1.0"}, {"1.0", "1.0"}} {
		app.focusedPanel = PanelMessages
		update(app, pageAct(t, app, openThreadAct(c.message)))
		if !app.threadVisible || app.threadPanel.ThreadTS() != c.thread || app.threadPanel.ChannelID() != "C1" {
			t.Fatalf("message %s: thread open %v on %s/%s; want C1/%s", c.message, app.threadVisible, app.threadPanel.ChannelID(), app.threadPanel.ThreadTS(), c.thread)
		}
		if app.focusedPanel != PanelMessages || app.mode != ModeNormal {
			t.Errorf("message %s: focus %v, mode %v; want them left alone", c.message, app.focusedPanel, app.mode)
		}
		if page := pageParts(t, pageURL, "thread"); !strings.Contains(page, `data-thread="C1/`+c.thread+`"`) {
			t.Errorf("message %s: the page does not show the thread:\n%s", c.message, page)
		}
	}
}

// slk refuses to open a thread for a message it no longer shows, one only
// the reader sees, a system notice, or while the terminal is in the
// middle of something an open would undo; nothing opens.
func TestPageOpenThread_Refuses(t *testing.T) {
	for _, c := range []struct {
		name string
		set  func(*App, *gui.Action)
		why  string
	}{
		{"message gone", func(_ *App, act *gui.Action) { act.MessageTS = "77.0" }, "no longer in the conversation"},
		{"another conversation", func(app *App, _ *gui.Action) { app.activeChannelID = "C2" }, "no longer open"},
		{"only you see it", func(app *App, _ *gui.Action) {
			app.messagepane.SetMessages([]messages.MessageItem{{TS: "2.0", UserName: "slackbot", Text: "only you", Ephemeral: true}})
		}, "Only you can see"},
		{"system notice", func(app *App, _ *gui.Action) {
			app.messagepane.SetMessages([]messages.MessageItem{{TS: "2.0", UserName: "Owen", Subtype: "channel_join", Text: "joined"}})
		}, "system message"},
		{"editing", func(app *App, _ *gui.Action) { app.editing.Begin("C1", "3.0", PanelMessages, "") }, "editing"},
		{"a prompt open", func(app *App, _ *gui.Action) { app.SetMode(ModeConfirm) }, "prompt or picker"},
		{"upload in flight", func(app *App, _ *gui.Action) { app.compose.SetUploading(true) }, "uploading"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, _, pageURL := channelApp(t, nil)
			act := openThreadAct("2.0")
			c.set(app, &act)
			update(app, pageAct(t, app, act))
			if app.threadVisible {
				t.Errorf("a thread opened")
			}
			if page := pageParts(t, pageURL, "outcomes"); !strings.Contains(page, `data-state="refused">`) || !strings.Contains(page, c.why) {
				t.Errorf("page does not say why (%q):\n%s", c.why, page)
			}
		})
	}
}

// Writing in slk's thread box: opening another thread from the page
// would move the text being typed to another thread's slot under the
// typer, so slk refuses, and the typed text stays.
func TestPageOpenThread_KeepsTextTypedInTheThread(t *testing.T) {
	app, _, _ := channelApp(t, nil)
	openTestThread(app)
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	app.threadCompose.SetValue("half a reply")
	app.SetMode(ModeInsert)
	update(app, pageAct(t, app, openThreadAct("2.0")))
	if app.threadPanel.ThreadTS() != "1.0" || app.threadCompose.Value() != "half a reply" || app.mode != ModeInsert {
		t.Errorf("thread %s, thread box %q, mode %v; want the thread, its text and insert mode kept", app.threadPanel.ThreadTS(), app.threadCompose.Value(), app.mode)
	}
	update(app, pageAct(t, app, closeThreadAct("C1", "1.0")))
	if !app.threadVisible {
		t.Errorf("the page closed the thread being written in")
	}
}

// The page closes the thread slk shows as q does; a thread slk no longer
// shows is not closed.
func TestPageCloseThread(t *testing.T) {
	app, _, pageURL := channelApp(t, nil)
	update(app, pageAct(t, app, openThreadAct("1.0")))
	update(app, pageAct(t, app, closeThreadAct("C1", "2.0")))
	if !app.threadVisible {
		t.Fatalf("closing another thread closed the open one")
	}
	if page := pageParts(t, pageURL, "outcomes"); !strings.Contains(page, `<i data-id="x-2.0" data-state="refused">This thread is no longer open`) {
		t.Errorf("page does not say why:\n%s", page)
	}
	update(app, pageAct(t, app, closeThreadAct("C1", "1.0")))
	if app.threadVisible {
		t.Fatalf("the thread is still open")
	}
	if page := pageParts(t, pageURL, "thread"); !strings.Contains(page, `data-thread=""`) {
		t.Errorf("the page still shows the thread:\n%s", page)
	}
}

// An action that acts in a thread only refuses a target in the channel,
// and its own code never runs: the reactions, edits and buttons the page
// gets act in the thread until their rows say otherwise.
func TestPageAction_ThreadOnlyRefusesTheChannel(t *testing.T) {
	app, _, pageURL := channelApp(t, nil)
	ran := false
	addPageAction(t, "poke", pageAction{do: func(*App, gui.Action) (tea.Cmd, pageOutcome) {
		ran = true
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}})
	update(app, pageAct(t, app, gui.Action{Type: "poke", ID: "p1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", MessageTS: "2.0"}}))
	if ran {
		t.Errorf("a thread-only action ran on a channel message")
	}
	if page := pageParts(t, pageURL, "outcomes"); !strings.Contains(page, "no longer open") {
		t.Errorf("page does not say why:\n%s", page)
	}
	addPageAction(t, "poke", pageAction{targets: threadOrChannelTargets, do: func(_ *App, act gui.Action) (tea.Cmd, pageOutcome) {
		m, ok := app.pageMessage(act.Target)
		ran = ok && m.Text == "looking"
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}})
	update(app, pageAct(t, app, gui.Action{Type: "poke", ID: "p2", Target: gui.Target{TeamID: "T1", ChannelID: "C1", MessageTS: "2.0"}}))
	if !ran {
		t.Errorf("an action open to the channel did not find its message there")
	}
}

// BenchmarkChannelPageCursorMove is one j or k in slk's messages pane
// holding 1000 messages, with no page, and with a page open and reading.
func BenchmarkChannelPageCursorMove(b *testing.B) {
	for _, open := range []bool{false, true} {
		b.Run(fmt.Sprintf("page_open=%v", open), func(b *testing.B) {
			app := newTestApp(b, withSize(160, 50), withActiveTeam("T1"), withActiveChannel("C1"))
			calls := installThreadPagePane(b, app)
			showChannel(app, "general", "", "channel")
			bigChannel(app, 1000)
			app.View()
			if open {
				_, cmd := app.Update(keyPress('W'))
				for _, m := range drainCmds(cmd) {
					app.Update(m)
				}
				readThreadPage(b, app, calls.opens[0].url)
			}
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				k := 'k'
				if i%2 == 1 {
					k = 'j'
				}
				app.Update(keyPress(k))
			}
		})
	}
}

// BenchmarkChannelPageChange is a reaction on the newest message with a
// page reading, in a conversation of which slk holds n messages: the
// page renders its window, not all n.
func BenchmarkChannelPageChange(b *testing.B) {
	for _, n := range []int{100, 1000, 5000} {
		b.Run(fmt.Sprintf("loaded=%d", n), func(b *testing.B) {
			app := newTestApp(b, withSize(160, 50), withActiveTeam("T1"), withActiveChannel("C1"))
			calls := installThreadPagePane(b, app)
			showChannel(app, "general", "", "channel")
			bigChannel(app, n)
			_, cmd := app.Update(keyPress('W'))
			for _, m := range drainCmds(cmd) {
				app.Update(m)
			}
			readThreadPage(b, app, calls.opens[0].url)
			msgs := app.messagepane.Messages()
			ts := msgs[len(msgs)-1].TS
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				app.messagepane.UpdateReaction(ts, "tada", "U1", i%2 == 1)
				app.Update(threadPageNoopMsg{})
			}
		})
	}
}

// A reply arriving in the thread open in slk moves its parent's "last
// reply" line in the channel, though the channel's own messages did not
// change.
func TestChannelPage_OpenThreadsNewReplyMovesItsLastReply(t *testing.T) {
	app, _, pageURL := channelApp(t, nil)
	now := time.Now()
	ts := func(ago time.Duration) string { return fmt.Sprintf("%d.000100", now.Add(-ago).Unix()) }
	parent := app.messagepane.Messages()[0]
	app.threadPanel.SetThread(parent, []messages.MessageItem{{TS: ts(3 * time.Hour), ThreadTS: "1.0", UserName: "Owen", Text: "looking"}}, "C1", "1.0")
	app.threadVisible = true
	app.Update(threadPageNoopMsg{})
	before := channelPage(t, pageURL)
	if !strings.Contains(before, `class="last">last reply`) {
		t.Fatalf("the parent shows no last reply:\n%s", before)
	}
	app.threadPanel.AddReply(messages.MessageItem{TS: ts(time.Minute), ThreadTS: "1.0", UserName: "Nadia", Text: "thanks"})
	app.Update(threadPageNoopMsg{})
	if after := channelPage(t, pageURL); after == before {
		t.Errorf("the new reply did not move the last reply line:\n%s", after)
	}
}

// A thread with replies the reader has not read says "new replies" in
// the channel, from slk's Threads view.
func TestChannelPage_UnreadThreadSaysNewReplies(t *testing.T) {
	app, _, pageURL := channelApp(t, nil)
	if page := channelPage(t, pageURL); strings.Contains(page, "new replies") {
		t.Fatalf("new replies before any unread:\n%s", page)
	}
	app.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: "C1", ThreadTS: "1.0", ParentTS: "1.0", Unread: true}})
	app.Update(threadPageNoopMsg{})
	if page := channelPage(t, pageURL); !strings.Contains(page, `<span class="fresh">new replies</span>`) {
		t.Errorf("the unread thread does not say new replies:\n%s", page)
	}
}
