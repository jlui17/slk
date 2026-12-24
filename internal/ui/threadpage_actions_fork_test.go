package ui

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/mentionpicker"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// replyCall is one reply the fake ThreadService was asked to post.
type replyCall struct {
	channel, thread, text string
	broadcast             bool
}

// pageApp is an App in team T1 with thread C1/1.0 open, slk's thread box
// on it, and the thread page reading it. Replies post through a fake that
// records them and answers with answer (nil: posted as ts 5.0).
func pageApp(t *testing.T, answer func(replyCall) tea.Msg) (app *App, posted *[]replyCall, pageURL string) {
	t.Helper()
	app = newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	app.threadCompose.SetUsers([]mentionpicker.User{{ID: "U7", DisplayName: "Nadia", Username: "nadia"}})
	posted = &[]replyCall{}
	app.threads = core.NewThreadService(core.ThreadServiceFuncs{
		SendReply: func(ch ids.ChannelID, ts ids.ThreadTS, text string, broadcast bool) core.Msg {
			c := replyCall{string(ch), string(ts), text, broadcast}
			*posted = append(*posted, c)
			if answer != nil {
				return answer(c)
			}
			return ThreadReplySentMsg{ChannelID: c.channel, ThreadTS: c.thread, Message: messages.MessageItem{TS: "5.0", ThreadTS: c.thread, UserName: "Owen", Text: text}}
		},
	})
	pressKey(t, app, keyPress('W'))
	pageURL = calls.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, posted, pageURL
}

// reply is the page's reply to the thread pageApp opens.
func reply(text string) gui.Action {
	return gui.Action{Type: gui.ActionReply, ID: "p1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &gui.Reply{Text: text}}
}

// replyArgs is a reply's own fields.
func replyArgs(act *gui.Action) *gui.Reply { return act.Args.(*gui.Reply) }

// pageAct hands act to the App as the page's listener does and returns
// what its commands answer, the post's answer among them, without
// running them back: the page is read before and after. A send is
// preceded by the page's write of its text into slk's box, as the
// page's box does (pageWriteFor).
func pageAct(t *testing.T, app *App, act gui.Action) []tea.Msg {
	t.Helper()
	pageWriteFor(app, act)
	return pageActOnly(t, app, act)
}

// pageActionMsg is act as the page's listener hands it to the App, sent
// from where slk is: naming slk's present place counter.
func pageActionMsg(app *App, act gui.Action) threadPageActionMsg {
	act.PlaceCounter = app.threadPage.placeCounter()
	return threadPageActionMsg{act: act}
}

// withCounter is body, an action's JSON as the page posts it, naming
// slk's present place counter, as the page does from where slk is.
func withCounter(t testing.TB, app *App, body string) string {
	t.Helper()
	c, err := json.Marshal(app.threadPage.placeCounter())
	if err != nil || !strings.HasPrefix(body, "{") {
		t.Fatalf("withCounter %q: %v", body, err)
	}
	return `{"place":` + string(c) + "," + body[1:]
}

// pageActOnly is pageAct with no write before a send.
func pageActOnly(t *testing.T, app *App, act gui.Action) []tea.Msg {
	t.Helper()
	_, cmd := app.Update(pageActionMsg(app, act))
	var out []tea.Msg
	for _, m := range drainCmds(cmd) {
		if _, ok := m.(threadPageReaderMsg); !ok { // the listener, started again
			out = append(out, m)
		}
	}
	return out
}

func update(app *App, msgs []tea.Msg) {
	for _, m := range msgs {
		app.Update(m)
	}
}

func selectedReplyTS(app *App) string {
	if r := app.threadPanel.SelectedReply(); r != nil {
		return r.TS
	}
	return ""
}

func placeholders(app *App) int {
	n := 0
	for _, r := range app.threadPanel.Replies() {
		if strings.HasPrefix(r.TS, "local:") {
			n++
		}
	}
	return n
}

// A reply from the page posts the text with its mentions translated, to
// the thread, with the broadcast flag, shows as sending until Slack
// answers, then as sent.
func TestPageReply_PostsToTheThread(t *testing.T) {
	app, posted, pageURL := pageApp(t, nil)
	act := reply("@Nadia on it")
	replyArgs(&act).Broadcast = true
	answers := pageAct(t, app, act)

	want := replyCall{"C1", "1.0", "<@U7> on it", true}
	if len(*posted) != 1 || (*posted)[0] != want {
		t.Fatalf("posted %+v, want [%+v]", *posted, want)
	}
	page := pageThread(t, pageURL)
	if !strings.Contains(page, `<article class="msg pending" id="m-local:1" data-timeline-row-kind="message">`) || !strings.Contains(page, `<i data-id="p1" data-state="pending"></i>`) {
		t.Errorf("page does not show the reply as sending:\n%s", page)
	}
	update(app, answers)
	page = pageThread(t, pageURL)
	if strings.Contains(page, "m-local:") || !strings.Contains(page, `id="m-5.0"`) || !strings.Contains(page, `<i data-id="p1" data-state="done"></i>`) {
		t.Errorf("page does not show the reply as sent:\n%s", page)
	}
}

// slk's thread box is where the reply came from: it is emptied, and its
// draft marked sent, as the Enter key leaves them.
func TestPageReply_EmptiesSlksBox(t *testing.T) {
	app, posted, _ := pageApp(t, nil)
	app.threadCompose.SetValue("on it")
	pageAct(t, app, reply("on it, edited on the page"))
	if len(*posted) != 1 {
		t.Fatalf("posted %+v", *posted)
	}
	if v := app.threadCompose.Value(); v != "" {
		t.Errorf("slk's thread box holds %q after the send, want it empty", v)
	}
}

// A reply from the page leaves the terminal's mode, focus, the channel's
// selection and the other composer's text as they were; the thread's
// selection moves to the new reply as it does for slk's own send.
func TestPageReply_LeavesTheTerminalAsItIs(t *testing.T) {
	for _, c := range []struct {
		name  string
		panel Panel
	}{{"typing in the channel box", PanelMessages}, {"typing in the thread box", PanelThread}} {
		t.Run(c.name, func(t *testing.T) {
			app, posted, _ := pageApp(t, nil)
			app.messagepane.SetMessages([]messages.MessageItem{{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong"}, {TS: "9.0", UserName: "Owen", Text: "later"}})
			app.activeChannelID = "C1"
			app.focusedPanel = c.panel
			app.SetMode(ModeInsert)
			if c.panel == PanelThread {
				app.threadCompose.Focus()
			} else {
				app.compose.Focus()
				app.compose.SetValue("half a thought")
			}
			chanSel := app.messagepane.SelectedIndex()
			update(app, pageAct(t, app, reply("on it")))
			if len(*posted) != 1 {
				t.Fatalf("posted %+v", *posted)
			}
			if app.mode != ModeInsert || app.focusedPanel != c.panel {
				t.Errorf("mode %v, focus %v after a page reply; want insert mode, focus %v", app.mode, app.focusedPanel, c.panel)
			}
			if v := app.compose.Value(); c.panel == PanelMessages && v != "half a thought" {
				t.Errorf("channel box holds %q, want the text typed there", v)
			}
			// The thread's selection follows the reply in, as it does
			// for the Enter key's (TestPageReplyMatchesTheEnterKey).
			if app.messagepane.SelectedIndex() != chanSel {
				t.Errorf("channel selection moved: %d -> %d", chanSel, app.messagepane.SelectedIndex())
			}
		})
	}
}

// slk refuses a reply for a thread it no longer shows, or for another
// workspace, posts nothing and tells the page why.
func TestPageReply_RefusesWhatSlkNoLongerShows(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(*App, *gui.Action)
		why    string
	}{
		{"another thread", func(_ *App, act *gui.Action) { act.ThreadTS = "9.0" }, "no longer open"},
		{"another channel", func(_ *App, act *gui.Action) { act.ChannelID = "C9" }, "no longer open"},
		{"thread closed", func(app *App, _ *gui.Action) { app.CloseThread() }, "no longer open"},
		{"thread hidden", func(app *App, _ *gui.Action) { app.threadVisible = false }, "no longer open"},
		{"no thread, and the action names none", func(app *App, act *gui.Action) {
			app.threadPanel.Clear()
			act.ChannelID, act.ThreadTS = "", ""
		}, "no longer open"},
		{"another workspace", func(_ *App, act *gui.Action) { act.TeamID = "T2" }, "another workspace"},
		{"workspace switched", func(app *App, _ *gui.Action) { app.activeTeamID = "T2" }, "another workspace"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, posted, pageURL := pageApp(t, nil)
			app.threadCompose.SetValue("kept")
			act := reply("on it")
			c.change(app, &act)
			update(app, pageActOnly(t, app, act))
			if len(*posted) != 0 || placeholders(app) != 0 {
				t.Errorf("posted %+v, %d placeholders; want nothing", *posted, placeholders(app))
			}
			if page := pageThread(t, pageURL); !strings.Contains(page, `<i data-id="p1" data-state="refused">`) || !strings.Contains(page, c.why) {
				t.Errorf("page does not say why (%q):\n%s", c.why, page)
			}
		})
	}
}

// A post Slack refuses takes the placeholder away, and the page says why
// in words.
func TestPageReply_FailedSendRemovesThePlaceholder(t *testing.T) {
	for reason, words := range map[string]string{
		"channel_not_found":           "Slack did not take the reply (channel_not_found).",
		"restricted_action_read_only": "This conversation is read-only.",
	} {
		app, posted, pageURL := pageApp(t, func(c replyCall) tea.Msg {
			return ThreadReplySendFailedMsg{ChannelID: c.channel, ThreadTS: c.thread, Reason: reason}
		})
		answers := pageAct(t, app, reply("on it"))
		if len(*posted) != 1 || placeholders(app) != 1 {
			t.Fatalf("%s: posted %+v, %d placeholders", reason, *posted, placeholders(app))
		}
		update(app, answers)
		page := pageThread(t, pageURL)
		if placeholders(app) != 0 || strings.Contains(page, "m-local:") {
			t.Errorf("%s: the placeholder stayed:\n%s", reason, page)
		}
		if want := `<i data-id="p1" data-state="failed">` + words + `</i>`; !strings.Contains(page, want) {
			t.Errorf("%s: page lacks %s:\n%s", reason, want, page)
		}
	}
}

// A conversation slk takes no messages in posts nothing from the page,
// and the page's header says why, for its box.
func TestPageReply_BlockedChannelPostsNothing(t *testing.T) {
	app, posted, pageURL := pageApp(t, nil)
	app.readOnlyChannels = map[string]bool{"C1": true}
	update(app, pageAct(t, app, reply("on it")))
	if len(*posted) != 0 || placeholders(app) != 0 {
		t.Errorf("posted %+v to a read-only conversation", *posted)
	}
	page := pageThread(t, pageURL)
	if !strings.Contains(page, `data-blocked="This conversation is read-only"`) || !strings.Contains(page, `data-state="refused">This conversation is read-only.</i>`) {
		t.Errorf("page does not say the conversation is read-only:\n%s", page)
	}
}

// A slash command is told by the terminal's own test for one, runs as a
// command (threadpage_slash_fork_test.go), and is never posted as text;
// text that only starts with a slash is a reply.
func TestPageReply_RunsASlashCommand(t *testing.T) {
	for text, command := range map[string]bool{
		"/remind me in 5 minutes": true,
		"/shrug":                  true,
		"/Giphy cats":             true,
		"/path/to/file is broken": false,
		"/ on its own":            false,
	} {
		app, posted, _ := pageApp(t, nil)
		ran := 0
		app.setCommandRunnerForTest(func(string, ids.ChannelID, ids.ThreadTS, string, string) error { ran++; return nil })
		update(app, pageAct(t, app, reply(text)))
		if command && (len(*posted) != 0 || ran != 1) {
			t.Errorf("%q: posted %+v, ran %d; want it run as a command", text, *posted, ran)
		}
		if !command && (len(*posted) != 1 || ran != 0) {
			t.Errorf("%q: posted %+v, ran %d; want it sent as a reply", text, *posted, ran)
		}
	}
}

// slk sends only what its own box holds: when the terminal changed the
// box after the page's last write, the send is refused, and slk's box
// keeps both texts.
func TestPageReply_SendsOnlyWhatSlksBoxHolds(t *testing.T) {
	app, posted, pageURL := pageApp(t, nil)
	key := core.DraftKey{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}
	app.Update(threadPageActionMsg{act: draftWrite(app, key, testPage, 0, "", "from the page")})
	app.threadCompose.SetValue("from the page, and the terminal")
	update(app, pageActOnly(t, app, reply("from the page")))
	if len(*posted) != 0 {
		t.Fatalf("posted %+v; want nothing", *posted)
	}
	if v := app.threadCompose.Value(); v != "from the page, and the terminal" {
		t.Errorf("slk's box holds %q, want the terminal's text kept", v)
	}
	if page := pageThread(t, pageURL); !strings.Contains(page, "changed as you sent") || !strings.Contains(page, `data-draft="from the page, and the terminal"`) {
		t.Errorf("page does not say why, or does not show slk's box:\n%s", page)
	}
	again := reply("from the page, and the terminal")
	again.ID = "p2"
	update(app, pageActOnly(t, app, again))
	if len(*posted) != 1 {
		t.Errorf("the text slk's box holds was not sent: %+v", *posted)
	}
}

// While slk is busy with the thread box (an upload, or an edit in the
// thread), the page's reply waits for it.
func TestPageReply_WaitsForSlksBox(t *testing.T) {
	for name, busy := range map[string]func(*App){
		"upload":  func(app *App) { app.threadCompose.SetUploading(true) },
		"editing": func(app *App) { app.editing.Begin("C1", "2.0", PanelThread, "") },
	} {
		app, posted, pageURL := pageApp(t, nil)
		busy(app)
		update(app, pageAct(t, app, reply("on it")))
		if len(*posted) != 0 {
			t.Errorf("%s: posted %+v", name, *posted)
		}
		if page := pageThread(t, pageURL); !strings.Contains(page, `data-state="refused">slk is`) {
			t.Errorf("%s: page does not say why:\n%s", name, page)
		}
	}
}

// The page's box shows what slk's thread box holds, as it is typed in
// the terminal.
func TestThreadPage_BoxShowsSlksBox(t *testing.T) {
	app := newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	calls := installThreadPagePane(t, app)
	openTestThread(app, "looking")
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	app.threadCompose.SetValue(`half "typed"`)
	pressKey(t, app, keyPress('W'))
	readThreadPage(t, app, calls.opens[0].url)
	if page := pageThread(t, calls.opens[0].url); !strings.Contains(page, `data-team="T1" data-thread="C1/1.0" data-draft="half &#34;typed&#34;"`) {
		t.Errorf("box part lacks slk's draft:\n%s", page)
	}
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	app.threadCompose.Focus()
	pressKey(t, app, tea.KeyPressMsg{Code: '!', Text: "!"})
	if page := pageThread(t, calls.opens[0].url); !strings.Contains(page, `data-draft="half &#34;typed&#34;!"`) {
		t.Errorf("box part does not follow the terminal's typing:\n%s", page)
	}
}

// An action posted to the page's server reaches the App through the
// listener `w` starts, and posts.
func TestPageReply_ArrivesThroughTheServer(t *testing.T) {
	app, posted, pageURL := pageApp(t, nil)
	app.threadCompose.SetValue("from the page")    // the page's write, before its send
	app.threadPage.joined = make(chan struct{}, 1) // no reader signal waiting: only the action can wake the listener
	listen := app.listenThreadPage()
	u, _ := url.Parse(pageURL)
	req, _ := http.NewRequest(http.MethodPost, pageURL+"action", bytes.NewBufferString(withCounter(t, app, `{"type":"reply","id":"p1","team":"T1","channel":"C1","thread":"1.0","text":"from the page"}`)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+u.Host)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("POST: %d", resp.StatusCode)
	}
	heard := make(chan tea.Msg, 1)
	go func() { heard <- listen() }()
	select {
	case m := <-heard:
		_, cmd := app.Update(m)
		app.threadPage.joined <- struct{}{} // lets the listener the action starts again return
		drainCmds(cmd)
	case <-time.After(2 * time.Second):
		t.Fatal("the action never reached the App")
	}
	if want := (replyCall{"C1", "1.0", "from the page", false}); len(*posted) != 1 || (*posted)[0] != want {
		t.Errorf("posted %+v, want [%+v]", *posted, want)
	}
}

// A draft slk sends from its own box leaves the page's header, which the
// page's box started from, so a box still holding it untouched empties
// rather than send it a second time (page.js, rebase).
func TestThreadPage_DraftSentInSlkLeavesThePage(t *testing.T) {
	app, posted, pageURL := pageApp(t, nil)
	app.threadCompose.SetValue("ship it")
	app.Update(threadPageReaderMsg{}) // the page reloads: its box starts from slk's draft
	if page := pageThread(t, pageURL); !strings.Contains(page, `data-draft="ship it"`) {
		t.Fatalf("header lacks slk's draft:\n%s", page)
	}
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	_, cmd := app.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
	for _, m := range drainCmds(cmd) {
		if m, ok := m.(SendThreadReplyMsg); ok {
			_, c := app.Update(m)
			update(app, drainCmds(c))
		}
	}
	if len(*posted) != 1 {
		t.Fatalf("the Enter key posted %+v", *posted)
	}
	if page := pageThread(t, pageURL); !strings.Contains(page, `data-draft=""`) {
		t.Errorf("the header still offers the draft slk sent:\n%s", page)
	}
}

// An action slk already took is taken once: the page sends it again under
// the same id when slk's answer to it never arrived.
func TestPageReply_SameActionTwicePostsOnce(t *testing.T) {
	for _, c := range []struct {
		name  string
		first func(*gui.Action)
	}{
		{"sent", func(*gui.Action) {}},
		{"refused", func(act *gui.Action) { replyArgs(act).Text = "" }},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, posted, pageURL := pageApp(t, nil)
			act := reply("on it")
			c.first(&act)
			update(app, pageAct(t, app, act))
			before := pageThread(t, pageURL)
			replyArgs(&act).Text = "on it"
			update(app, pageActOnly(t, app, act))
			if n := len(*posted); n > 1 || (c.name == "refused") != (n == 0) {
				t.Errorf("posted %+v for one action id", *posted)
			}
			if after := pageThread(t, pageURL); after != before {
				t.Errorf("the second delivery changed the page:\nbefore %s\nafter  %s", before, after)
			}
		})
	}
}

// slk's thread box must be on the page's thread, hold no file, and the
// page must send some text, or nothing is posted and slk's box is left
// as it was.
func TestPageReply_RefusesWhatSlksBoxCannotSend(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(*App, *gui.Action)
		why    string
	}{
		{"slk's box on another thread", func(app *App, _ *gui.Action) { app.threadCompose.SetDraftContext("T1", "C1", "9.0") }, "not on this thread"},
		{"a file in slk's box", func(app *App, _ *gui.Action) {
			app.threadCompose.AddAttachment(core.PendingAttachment{Filename: "receipt.png", Bytes: []byte{1}, Mime: "image/png", Size: 1})
		}, "holds a file"},
		{"no text", func(_ *App, act *gui.Action) { replyArgs(act).Text = "" }, "nothing to send"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, posted, pageURL := pageApp(t, nil)
			act := reply("on it")
			c.change(app, &act)
			update(app, pageAct(t, app, act))
			if len(*posted) != 0 || placeholders(app) != 0 {
				t.Errorf("posted %+v, %d placeholders; want nothing", *posted, placeholders(app))
			}
			if page := pageThread(t, pageURL); !strings.Contains(page, `<i data-id="p1" data-state="refused">`) || !strings.Contains(page, c.why) {
				t.Errorf("page does not say why (%q):\n%s", c.why, page)
			}
		})
	}
}

// slk keeps the page's last pageOutcomesKept sends for it, dropping the
// oldest.
func TestPageReply_KeepsTheLastSends(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	for i := range pageOutcomesKept + 1 {
		act := reply("/shrug") // refused, so each settles at once
		act.ID = fmt.Sprintf("p%d", i)
		update(app, pageAct(t, app, act))
	}
	page := pageThread(t, pageURL)
	if n := strings.Count(page, "<i data-id="); n != pageOutcomesKept || strings.Contains(page, `data-id="p0"`) || !strings.Contains(page, fmt.Sprintf(`data-id="p%d"`, pageOutcomesKept)) {
		t.Errorf("page lists %d sends; want the last %d, p1 to p%d:\n%s", n, pageOutcomesKept, pageOutcomesKept, page)
	}
}

// emojiListOf is the page's ask for its picker's list: an action that
// settles at once.
func emojiListOf(id string) gui.Action {
	return gui.Action{Type: gui.ActionEmojiList, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &struct{}{}}
}

// A Pending reply keeps its place among the kept outcomes while actions
// that settle at once come and go: its failure still reaches the page
// after pageOutcomesKept of them.
func TestPageReply_PendingOutcomeOutlastsSettledOnes(t *testing.T) {
	app, _, pageURL := pageApp(t, func(c replyCall) tea.Msg {
		return ThreadReplySendFailedMsg{ChannelID: c.channel, ThreadTS: c.thread, Reason: "ratelimited"}
	})
	answers := pageAct(t, app, reply("on it"))
	for i := range pageOutcomesKept {
		pageAct(t, app, emojiListOf(fmt.Sprintf("e%d", i)))
	}
	if o := pageOutcomeOf(t, pageURL, "p1"); o != "pending " {
		t.Fatalf("the reply before Slack answered: %q", o)
	}
	update(app, answers)
	if o := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(o, "failed ") {
		t.Errorf("the reply after Slack refused it: %q, want failed", o)
	}
}

// An id slk took is never taken again, also once its outcome is no
// longer kept: the page's retry of a reply after pageOutcomesKept other
// actions posts nothing.
func TestPageReply_SameIDAfterManyActionsPostsOnce(t *testing.T) {
	app, posted, _ := pageApp(t, nil)
	update(app, pageAct(t, app, reply("on it")))
	for i := range pageOutcomesKept {
		pageAct(t, app, emojiListOf(fmt.Sprintf("e%d", i)))
	}
	if slices.ContainsFunc(app.threadPage.outcomes, func(o pageOutcome) bool { return o.ID == "p1" }) {
		t.Fatalf("the reply's outcome is still kept; the test needs it gone")
	}
	update(app, pageAct(t, app, reply("on it")))
	if len(*posted) != 1 {
		t.Errorf("one reply id posted %d times: %+v", len(*posted), *posted)
	}
}

// slk remembers the ids it took up to pageIDsKept, dropping the oldest.
func TestPageAction_RemembersTheLastIDs(t *testing.T) {
	app, _, _ := pageApp(t, nil)
	for i := range pageIDsKept + 1 {
		app.reducePageAction(pageActionMsg(app, emojiListOf(fmt.Sprintf("e%d", i))).act)
	}
	p := &app.threadPage
	if p.took("e0") || !p.took("e1") || !p.took(fmt.Sprintf("e%d", pageIDsKept)) {
		t.Errorf("took e0 %v, e1 %v, the last %v; want the last %d ids", p.took("e0"), p.took("e1"), p.took(fmt.Sprintf("e%d", pageIDsKept)), pageIDsKept)
	}
}

// An answer with no placeholder ts, as a caller that never sent a
// SendThreadReplyMsg may give (msgs.go), settles none of the page's
// sends.
func TestPageReply_AnswerWithoutAPlaceholderSettlesNothing(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	update(app, pageAct(t, app, reply(""))) // refused: nothing to send
	app.Update(ThreadReplySentMsg{ChannelID: "C1", ThreadTS: "1.0", Message: messages.MessageItem{TS: "8.0", ThreadTS: "1.0", UserName: "Owen", Text: "from elsewhere"}})
	if page := pageThread(t, pageURL); !strings.Contains(page, `<i data-id="p1" data-state="refused">`) {
		t.Errorf("the refused send no longer reads as refused:\n%s", page)
	}
}

// A thread in a direct message, with one person, a group or an app, tells
// the page so its checkbox reads as Slack's does there.
func TestThreadPage_DirectMessageSaysSo(t *testing.T) {
	for chType, want := range map[string]string{
		"channel":  `data-also="Also send to #C1"`,
		"private":  `data-also="Also send to #C1"`,
		"dm":       `data-also="Also send as direct message"`,
		"group_dm": `data-also="Also send as direct message"`,
		"app":      `data-also="Also send as direct message"`,
	} {
		app, _, pageURL := pageApp(t, nil)
		app.threadPanel.SetBreadcrumb("Nadia", chType)
		app.Update(threadPageReaderMsg{}) // the page reloads
		if page := pageThread(t, pageURL); !strings.Contains(page, want) {
			t.Errorf("%s: header lacks %s:\n%s", chType, want, page[:min(len(page), 600)])
		}
	}
}

// The thread's header names its conversation as the channel column's
// header does: a channel with its "#", a direct message, with a person,
// a group or an app, by its name alone. The page's title says the same,
// and so does the tab's title the pinned list carries for a thread that
// is not pinned. The header also says what its back link goes back to.
func TestThreadPage_HeaderNamesADirectMessageWithoutAHash(t *testing.T) {
	for _, c := range []struct{ chType, name, where, back string }{
		{"channel", "field-ops", "#field-ops", "the channel"},
		{"private", "field-ops", "#field-ops", "the channel"},
		{"dm", "Ines Okafor", "Ines Okafor", "the direct message"},
		{"group_dm", "Ines Okafor, Tomas Reyes", "Ines Okafor, Tomas Reyes", "the direct message"},
		{"app", "Tally", "Tally", "the direct message"},
	} {
		app, _, pageURL := pageApp(t, nil)
		app.SetChannels([]sidebar.ChannelItem{{ID: "C1", Name: c.name, Type: c.chType}})
		app.applyThreadBreadcrumb("C1", "")
		app.Update(threadPageReaderMsg{}) // the page reloads
		head := pageParts(t, pageURL, "head")
		for _, want := range []string{`data-title="Thread in ` + c.where + `"`, `data-back="` + c.back + `"`, `<span class="where">` + c.where + `</span>`} {
			if !strings.Contains(head, want) {
				t.Errorf("%s: header lacks %s:\n%s", c.chType, want, head)
			}
		}
		if got, want := app.pinnedThreadViewName(nil), "Thread in "+c.where; got != want {
			t.Errorf("%s: the tab's title names the thread %q, want %q as its header does", c.chType, got, want)
		}
	}
}

// addPageAction adds a row to pageActions for the test's length.
func addPageAction(t *testing.T, typ string, act pageAction) {
	t.Helper()
	pageActions[typ] = act
	settles := pageSettles
	if act.settle != nil {
		pageSettles = append(slices.Clip(settles), act.settle)
	}
	t.Cleanup(func() { delete(pageActions, typ); pageSettles = settles })
}

// Every action's target passes one check before its own code runs: the
// workspace, the thread, and the message when it names one. An action
// on a message no longer in the thread is refused with a reason, and its
// own code never runs.
func TestPageAction_TargetIsCheckedFirst(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	var did []string
	addPageAction(t, "poke", pageAction{do: func(_ *App, act gui.Action) (tea.Cmd, pageOutcome) {
		did = append(did, act.MessageTS)
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}})
	for _, c := range []struct {
		id, message, state, why string
	}{
		{"a1", "2.0", "done", ""},
		{"a2", "1.0", "done", ""},
		{"a3", "9.0", "refused", "That message is no longer in the thread"},
	} {
		act := gui.Action{Type: "poke", ID: c.id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: c.message}}
		update(app, pageAct(t, app, act))
		want := fmt.Sprintf(`<i data-id="%s" data-state="%s">%s`, c.id, c.state, c.why)
		if page := pageThread(t, pageURL); !strings.Contains(page, want) {
			t.Errorf("message %s: page lacks %s:\n%s", c.message, want, page)
		}
	}
	if !slices.Equal(did, []string{"2.0", "1.0"}) {
		t.Errorf("the action ran on %v; want 2.0 and 1.0, and never on a message not in the thread", did)
	}
}

// An action that waits on Slack is Pending until its settle hears the
// answer, and then Failed with Slack's reason, beside the other
// actions' outcomes.
func TestPageAction_PendingSettlesFromItsAnswer(t *testing.T) {
	type answered struct{ key, failed string }
	app, _, pageURL := pageApp(t, nil)
	addPageAction(t, "poke", pageAction{
		do: func(_ *App, act gui.Action) (tea.Cmd, pageOutcome) {
			return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: "k-" + act.ID}
		},
		settle: func(p *threadPage, msg tea.Msg) {
			if m, ok := msg.(answered); ok {
				p.settleOutcome(m.key, m.failed)
			}
		},
	})
	update(app, pageAct(t, app, gui.Action{Type: "poke", ID: "a1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}}))
	if page := pageThread(t, pageURL); !strings.Contains(page, `<i data-id="a1" data-state="pending"></i>`) {
		t.Fatalf("page lacks the pending action:\n%s", page)
	}
	app.Update(answered{key: "k-a1", failed: "Slack said no."})
	if page := pageThread(t, pageURL); !strings.Contains(page, `<i data-id="a1" data-state="failed">Slack said no.</i>`) {
		t.Errorf("page lacks the failed action:\n%s", page)
	}
}

// An action type slk has no row for does nothing and records nothing.
func TestPageAction_UnknownTypeDoesNothing(t *testing.T) {
	app, _, _ := pageApp(t, nil)
	before := app.threadPage.outcomesGen
	update(app, pageAct(t, app, gui.Action{Type: "poke", ID: "a1", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}}))
	if app.threadPage.outcomesGen != before || len(app.threadPage.outcomes) != 0 {
		t.Errorf("an unknown action left outcomes %+v", app.threadPage.outcomes)
	}
}

// pageOutcomeOf is where action id stands, as the outcomes part says it:
// its state, a space, and its reason.
func pageOutcomeOf(t *testing.T, pageURL, id string) string {
	t.Helper()
	m := regexp.MustCompile(`<i data-id="` + id + `" data-state="([a-z]+)"[^>]*>([^<]*)</i>`).FindStringSubmatch(pageThread(t, pageURL))
	if m == nil {
		return ""
	}
	return m[1] + " " + html.UnescapeString(m[2])
}
