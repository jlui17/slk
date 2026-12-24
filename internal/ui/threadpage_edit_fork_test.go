package ui

import (
	"encoding/json"
	"errors"
	"html"
	"io"
	"net/http"
	"reflect"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/mentionpicker"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// messageCall is one edit or delete the fake MessageService was asked
// for.
type messageCall struct{ op, channel, ts, text string }

// ownPageApp is an App in team T1, signed in as U1, with thread C1/1.0
// open and the thread page reading it. The parent (1.0) and reply 4.0 are
// someone else's; replies 2.0 and 3.0 are the user's own. Edits and
// deletes go to a fake that records them and answers with answer (nil:
// Slack takes them).
func ownPageApp(t *testing.T, answer func(messageCall) tea.Msg) (app *App, calls *[]messageCall, pageURL string) {
	t.Helper()
	app = newTestApp(t, withSize(120, 30), withActiveTeam("T1"))
	pane := installThreadPagePane(t, app)
	app.SetCurrentUserID("U1")
	app.threadPanel.SetThread(
		messages.MessageItem{TS: "1.0", UserID: "U9", UserName: "Nadia", Text: "the receipt total is wrong"},
		[]messages.MessageItem{
			{TS: "2.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: "looking"},
			{TS: "3.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: "<@U7> can you check the tax line"},
			{TS: "4.0", ThreadTS: "1.0", UserID: "U9", UserName: "Nadia", Text: "on it"},
		}, "C1", "1.0")
	app.threadVisible = true
	app.focusedPanel = PanelThread
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	app.threadCompose.SetUsers([]mentionpicker.User{{ID: "U7", DisplayName: "Nadia", Username: "nadia"}})
	calls = &[]messageCall{}
	record := func(c messageCall, ok tea.Msg) core.Msg {
		*calls = append(*calls, c)
		if answer != nil {
			return answer(c)
		}
		return ok
	}
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		Edit: func(ch ids.ChannelID, ts ids.MessageTS, text string) core.Msg {
			return record(messageCall{"edit", string(ch), string(ts), text}, MessageEditedMsg{ChannelID: string(ch), TS: string(ts)})
		},
		Delete: func(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
			return record(messageCall{"delete", string(ch), string(ts), ""}, MessageDeletedMsg{ChannelID: string(ch), TS: string(ts)})
		},
	}))
	pressKey(t, app, keyPress('W'))
	pageURL = pane.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, calls, pageURL
}

// onMessage is an action of typ from the page on message ts of the thread
// ownPageApp opens.
func onMessage(typ, id, ts string, args any) gui.Action {
	return gui.Action{Type: typ, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: ts}, Args: args}
}

func pageBeginEditOf(id, ts string) gui.Action {
	return onMessage(gui.ActionBeginEdit, id, ts, &gui.BeginEdit{})
}

func saveEdit(id, ts, text string) gui.Action {
	return onMessage(gui.ActionEdit, id, ts, &gui.Edit{Text: text})
}

// fetchPart is one part of the page as the page fetches it.
func fetchPart(t *testing.T, pageURL, name string) string {
	t.Helper()
	resp, err := http.Get(pageURL + "part/" + name)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return string(body)
}

// terminalState is what an action from the page must leave as it was in
// the terminal: its mode, focus, edit and both compose boxes.
type terminalState struct {
	mode                  Mode
	focus                 Panel
	editing               editController
	channelBox, threadBox string
}

func terminalOf(app *App) terminalState {
	return terminalState{app.mode, app.focusedPanel, *app.editing, app.compose.Value(), app.threadCompose.Value()}
}

// Beginning an edit on the page serves the text slk's own edit box starts
// with, mentions as names, to the page that asked, and calls nothing.
func TestPageBeginEdit_ServesTheEditBoxText(t *testing.T) {
	app, calls, pageURL := ownPageApp(t, nil)
	before := terminalOf(app)
	update(app, pageAct(t, app, pageBeginEditOf("b1", "3.0")))
	if len(*calls) != 0 {
		t.Errorf("beginning an edit called Slack: %+v", *calls)
	}
	if want := `<div data-id="b1" data-message="3.0">@Nadia can you check the tax line</div>`; fetchPart(t, pageURL, "edit") != want {
		t.Errorf("edit part %q, want %q", fetchPart(t, pageURL, "edit"), want)
	}
	if o := pageOutcomeOf(t, pageURL, "b1"); o != "done " {
		t.Errorf("outcome %q, want done", o)
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}
}

// Saving an edit from the page translates its mentions and calls slk's
// edit with the message the page names; the page shows it as saving until
// Slack's echo of the change arrives, then the new text.
func TestPageEdit_SavesThroughSlksEdit(t *testing.T) {
	app, calls, pageURL := ownPageApp(t, nil)
	answers := pageAct(t, app, saveEdit("e1", "3.0", "@Nadia can you check the tip line"))
	want := messageCall{"edit", "C1", "3.0", "<@U7> can you check the tip line"}
	if len(*calls) != 1 || (*calls)[0] != want {
		t.Fatalf("called %+v, want [%+v]", *calls, want)
	}
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "pending " {
		t.Errorf("before Slack's answer: %q, want pending", o)
	}
	update(app, answers)
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "done " {
		t.Errorf("after Slack's answer: %q, want done", o)
	}
	echo := messages.MessageItem{TS: "3.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: "<@U7> can you check the tip line", IsEdited: true}
	app.Update(NewMessageMsg{TeamID: "T1", ChannelID: "C1", Message: echo, Changed: true})
	if page := fetchPart(t, pageURL, "thread"); !strings.Contains(page, "tip line") || strings.Contains(page, "tax line") {
		t.Errorf("the page does not show the new text:\n%s", page)
	}
}

// A refused edit or delete calls nothing and says why: a message that is
// not the user's, is gone, is still being sent or is being edited in the
// terminal; a text with nothing in it (slk's rule for an edit); and a
// target slk no longer shows.
func TestPageEditAndDelete_RefuseWhatSlkMayNotChange(t *testing.T) {
	type c = struct {
		name   string
		act    gui.Action
		change func(*App)
		why    string
	}
	var cases []c
	for _, op := range []string{gui.ActionBeginEdit, gui.ActionEdit, gui.ActionDelete} {
		act := func(ts string) gui.Action {
			switch op {
			case gui.ActionBeginEdit:
				return pageBeginEditOf("x1", ts)
			case gui.ActionEdit:
				return saveEdit("x1", ts, "new text")
			}
			return onMessage(gui.ActionDelete, "x1", ts, &gui.Delete{})
		}
		verb := map[string]string{gui.ActionBeginEdit: "edit", gui.ActionEdit: "edit", gui.ActionDelete: "delete"}[op]
		other := func(change func(*gui.Action)) gui.Action { a := act("3.0"); change(&a); return a }
		cases = append(cases,
			c{op + ": someone else's reply", act("4.0"), nil, "only " + verb + " your own"},
			c{op + ": someone else's first message", act("1.0"), nil, "only " + verb + " your own"},
			c{op + ": no message named", act(""), nil, "no longer in the thread"},
			c{op + ": a message no longer there", act("9.0"), nil, "no longer in the thread"},
			c{op + ": a reply still being sent", act("local:1"), func(app *App) {
				app.threadPanel.AddReply(messages.MessageItem{TS: "local:1", ThreadTS: "1.0", UserID: "U1", Text: "sending"})
			}, "still being sent"},
			c{op + ": the message slk is editing", act("3.0"), func(app *App) { app.editing.Begin("C1", "3.0", PanelThread, "") }, "slk is editing this message"},
			c{op + ": another workspace", other(func(a *gui.Action) { a.TeamID = "T2" }), nil, "another workspace"},
			c{op + ": another channel", other(func(a *gui.Action) { a.ChannelID = "C9" }), nil, "no longer open"},
			c{op + ": another thread", other(func(a *gui.Action) { a.ThreadTS = "9.0" }), nil, "no longer open"},
			c{op + ": the thread closed", act("3.0"), func(app *App) { app.CloseThread() }, "no longer open"},
		)
	}
	cases = append(cases,
		c{"an edit with no text", saveEdit("x1", "3.0", "  \n "), nil, "needs some text"},
		c{"an edit during an upload", saveEdit("x1", "3.0", "new"), func(app *App) { app.threadCompose.SetUploading(true) }, "uploading"},
	)
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, calls, pageURL := ownPageApp(t, nil)
			if tc.change != nil {
				tc.change(app)
			}
			edit := fetchPart(t, pageURL, "edit")
			update(app, pageAct(t, app, tc.act))
			if len(*calls) != 0 {
				t.Errorf("called %+v, want nothing", *calls)
			}
			if o := pageOutcomeOf(t, pageURL, "x1"); !strings.HasPrefix(o, "refused ") || !strings.Contains(o, tc.why) {
				t.Errorf("outcome %q, want refused saying %q", o, tc.why)
			}
			if got := fetchPart(t, pageURL, "edit"); got != edit {
				t.Errorf("a refused action served an edit: %q", got)
			}
		})
	}
}

// An edit Slack refuses ends as failed, with Slack's reason in words. A
// refusal that may pass next time blocks nothing: the next save asks
// Slack again.
func TestPageEdit_FailureSaysWhy(t *testing.T) {
	app, calls, pageURL := ownPageApp(t, func(c messageCall) tea.Msg {
		return MessageEditedMsg{ChannelID: c.channel, TS: c.ts, Err: errors.New("update_failed")}
	})
	update(app, pageAct(t, app, saveEdit("e1", "3.0", "new text")))
	if len(*calls) != 1 {
		t.Fatalf("called %+v", *calls)
	}
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "failed Slack did not take the edit (update_failed)." {
		t.Errorf("outcome %q", o)
	}
	if strings.Contains(fetchPart(t, pageURL, "outcomes"), "data-blocks") {
		t.Errorf("a failure that may pass next time blocks the edit: %s", fetchPart(t, pageURL, "outcomes"))
	}
	update(app, pageAct(t, app, saveEdit("e2", "3.0", "new text")))
	if len(*calls) != 2 {
		t.Errorf("the next save did not ask Slack: %+v", *calls)
	}
}

// A refusal Slack would give every later edit of the message turns the
// edit of that message off for the session, as a refused send turns a
// read-only conversation's box off: the outcome says so, and E and a
// save of it are refused in the same words with nothing asked of Slack.
func TestPageEdit_ARefusalSlackWouldRepeatTurnsTheEditOff(t *testing.T) {
	const words = "Slack no longer lets you edit this message."
	app, calls, pageURL := ownPageApp(t, func(c messageCall) tea.Msg {
		return MessageEditedMsg{ChannelID: c.channel, TS: c.ts, Err: errors.New("edit_window_closed")}
	})
	update(app, pageAct(t, app, saveEdit("e1", "3.0", "new text")))
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "failed "+words {
		t.Errorf("outcome %q", o)
	}
	if !strings.Contains(fetchPart(t, pageURL, "outcomes"), `<i data-id="e1" data-state="failed" data-blocks="1">`) {
		t.Errorf("the outcome does not say the edit is off: %s", fetchPart(t, pageURL, "outcomes"))
	}
	update(app, pageAct(t, app, saveEdit("e2", "3.0", "other text")))
	update(app, pageAct(t, app, pageBeginEditOf("b1", "3.0")))
	if len(*calls) != 1 {
		t.Errorf("slk asked Slack again: %+v", *calls)
	}
	for _, id := range []string{"e2", "b1"} {
		if o := pageOutcomeOf(t, pageURL, id); o != "refused "+words {
			t.Errorf("%s after the refusal: %q, want refused in the same words", id, o)
		}
	}
}

// Two saves of one message settle apart, each from Slack's answer to
// it: the first done, the second, which Slack refuses, failed.
func TestPageEdit_TwoSavesOfOneMessageSettleApart(t *testing.T) {
	app, _, pageURL := ownPageApp(t, func(c messageCall) tea.Msg {
		if c.text == "second" {
			return MessageEditedMsg{ChannelID: c.channel, TS: c.ts, Err: errors.New("msg_too_long")}
		}
		return MessageEditedMsg{ChannelID: c.channel, TS: c.ts}
	})
	first := pageAct(t, app, saveEdit("e1", "3.0", "first"))
	second := pageAct(t, app, saveEdit("e2", "3.0", "second"))
	update(app, second)
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "pending " {
		t.Errorf("first save after the second's answer: %q, want pending", o)
	}
	update(app, first)
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "done " {
		t.Errorf("first save %q, want done", o)
	}
	if o := pageOutcomeOf(t, pageURL, "e2"); o != "failed This text is too long for one message." {
		t.Errorf("second save %q, want failed", o)
	}
}

// A change to the message that is not the save's answer (a link
// preview of the old text arriving) settles nothing: the save stays
// Pending until Slack answers it, and Slack's refusal reaches the page.
func TestPageEdit_AnotherChangeSettlesNothing(t *testing.T) {
	app, _, pageURL := ownPageApp(t, func(c messageCall) tea.Msg {
		return MessageEditedMsg{ChannelID: c.channel, TS: c.ts, Err: errors.New("edit_window_closed")}
	})
	answers := pageAct(t, app, saveEdit("e1", "2.0", "looking now"))
	app.Update(NewMessageMsg{TeamID: "T1", ChannelID: "C1", Changed: true, Message: messages.MessageItem{TS: "2.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: "looking"}})
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "pending " {
		t.Errorf("after another change to the message: %q, want pending", o)
	}
	update(app, answers)
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "failed Slack no longer lets you edit this message." {
		t.Errorf("after Slack refused the save: %q, want failed", o)
	}
}

// An edit in progress in the terminal and one from the page leave each
// other alone: the page's begin and save of another message leave the
// terminal's edit, its box text, mode and focus as they were, and so
// does Slack's answer to the page's save.
func TestPageEdit_LeavesTheTerminalsEditAlone(t *testing.T) {
	for _, panel := range []Panel{PanelThread, PanelMessages} {
		t.Run(map[Panel]string{PanelThread: "terminal edits in the thread", PanelMessages: "terminal edits in the channel"}[panel], func(t *testing.T) {
			app, calls, _ := ownPageApp(t, nil)
			if panel == PanelThread {
				app.threadPanel.SelectByTS("2.0")
			} else {
				app.activeChannelID = "C1"
				app.messagepane.SetMessages([]messages.MessageItem{{TS: "8.0", UserID: "U1", UserName: "Owen", Text: "in the channel"}})
			}
			app.focusedPanel = panel
			pressKey(t, app, keyPress('E'))
			if !app.editing.IsActive() || app.mode != ModeInsert {
				t.Fatalf("the terminal's E started no edit")
			}
			box := &app.threadCompose
			if panel == PanelMessages {
				box = &app.compose
			}
			box.SetValue(box.Value() + ", half typed")
			before := terminalOf(app)
			update(app, pageAct(t, app, pageBeginEditOf("b1", "3.0")))
			update(app, pageAct(t, app, saveEdit("e1", "3.0", "from the page")))
			if len(*calls) != 1 || (*calls)[0].ts != "3.0" {
				t.Fatalf("called %+v, want the page's edit of 3.0", *calls)
			}
			if after := terminalOf(app); after != before {
				t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
			}
		})
	}
}

// Slack's answer to a save from the page leaves an edit the terminal
// began of the same message meanwhile, and the text typed in it, as they
// are; a failed save still tells the terminal, as its own save does.
func TestPageEdit_AnswerLeavesALaterTerminalEditAlone(t *testing.T) {
	for _, fail := range []bool{false, true} {
		app, _, _ := ownPageApp(t, func(c messageCall) tea.Msg {
			if fail {
				return MessageEditedMsg{ChannelID: c.channel, TS: c.ts, Err: errors.New("edit_window_closed")}
			}
			return MessageEditedMsg{ChannelID: c.channel, TS: c.ts}
		})
		answers := pageAct(t, app, saveEdit("e1", "3.0", "fixed"))
		app.threadPanel.SelectByTS("3.0")
		pressKey(t, app, keyPress('E'))
		if !app.editing.Matches("C1", "3.0") {
			t.Fatalf("the terminal's E began no edit of 3.0")
		}
		app.threadCompose.SetValue("my terminal edit")
		before := terminalOf(app)
		var told bool
		for _, m := range answers {
			for _, sub := range append([]tea.Msg{m}, drainBatchMsg(m)...) {
				if _, ok := sub.(statusbar.EditFailedMsg); ok {
					told = true
				}
			}
		}
		update(app, answers)
		if after := terminalOf(app); after != before {
			t.Errorf("fail %v: the answer changed the terminal:\nbefore %+v\nafter  %+v", fail, before, after)
		}
		if told != fail {
			t.Errorf("fail %v: the terminal was told the edit failed: %v", fail, told)
		}
	}
}

// drainBatchMsg is the messages a tea.BatchMsg's commands answer.
func drainBatchMsg(m tea.Msg) []tea.Msg {
	b, ok := m.(tea.BatchMsg)
	if !ok {
		return nil
	}
	var out []tea.Msg
	for _, c := range b {
		out = append(out, drainCmds(c)...)
	}
	return out
}

// editParityMessage is the user's own reply 3.0 with a mention and a
// style that starts inside a word, whose edit box text carries slk's
// invisible style edges.
func editParityMessage(t *testing.T, app *App) {
	t.Helper()
	var block slack.RichTextBlock
	if err := json.Unmarshal([]byte(`{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[
		{"type":"user","user_id":"U7"},{"type":"text","text":" quite un"},{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"able"}]}]}`), &block); err != nil {
		t.Fatal(err)
	}
	replies := app.threadPanel.Replies()
	replies[1].Text = "<@U7> quite un*believ*able"
	replies[1].Blocks = []blocks.Block{blockkit.RichTextBlock{Elements: block.Elements}}
	app.threadPanel.SetThread(app.threadPanel.ParentMsg(), replies, "C1", "1.0")
}

// The page's edit runs the E key's: the page's box starts with the text
// slk's edit box starts with, and saving it, unchanged or changed, or
// with nothing in it, leaves the same call to Slack as Enter in slk's
// edit box: none for the text unchanged or with nothing in it. The
// style edges go back as slk's box sends them.
func TestPageEditMatchesTheEKey(t *testing.T) {
	for name, change := range map[string]func(string) string{
		"unchanged":   func(s string) string { return s },
		"a word more": func(s string) string { return s + " today" },
		"emptied":     func(string) string { return " \n" },
	} {
		t.Run(name, func(t *testing.T) {
			type result struct {
				source string
				calls  []messageCall
			}
			run := func(viaPage bool) result {
				app, calls, pageURL := ownPageApp(t, nil)
				editParityMessage(t, app)
				var r result
				if viaPage {
					update(app, pageAct(t, app, pageBeginEditOf("b1", "3.0")))
					part := fetchPart(t, pageURL, "edit")
					r.source = html.UnescapeString(part[strings.Index(part, ">")+1 : strings.LastIndex(part, "<")])
					update(app, pageAct(t, app, saveEdit("e1", "3.0", change(r.source))))
				} else {
					app.threadPanel.SelectByTS("3.0")
					pressKey(t, app, keyPress('E'))
					if !app.editing.Matches("C1", "3.0") {
						t.Fatalf("E did not start an edit of 3.0")
					}
					r.source = app.threadCompose.Value()
					app.threadCompose.SetValue(change(r.source))
					// Enter's EditMessageMsg calls Slack; its toast for an
					// empty text is left unrun.
					_, cmd := app.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
					for _, m := range drainCmds(cmd) {
						if _, ok := m.(EditMessageMsg); ok {
							_, c := app.Update(m)
							drainCmds(c)
						}
					}
				}
				r.calls = *calls
				return r
			}
			key, page := run(false), run(true)
			if !strings.Contains(key.source, mrkdwn.StyleEdge) || !strings.HasPrefix(key.source, "@Nadia ") {
				t.Fatalf("the E key's box %+q holds no mention by name or no style edge", key.source)
			}
			if !reflect.DeepEqual(page, key) {
				t.Errorf("the page's edit differs from the E key's:\npage %+q\nE    %+q", page, key)
			}
			if want := map[string]int{"a word more": 1}[name]; len(key.calls) != want {
				t.Errorf("Enter saved %+v, want %d calls", key.calls, want)
			}
		})
	}
}

// A save from the page is done with nothing sent only when its text is
// what an edit of the message opens with now. slk kept the text of the
// edit a page began last, by the message alone: with two pages open,
// one page's opening text answered for the other's change.
func TestPageEdit_AnotherPagesOpeningTextIsAChange(t *testing.T) {
	app, calls, pageURL := ownPageApp(t, nil)
	changed := func(text string) {
		app.Update(NewMessageMsg{TeamID: "T1", ChannelID: "C1", Changed: true, Message: messages.MessageItem{TS: "2.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Text: text}})
	}
	update(app, pageAct(t, app, pageBeginEditOf("p1", "2.0"))) // one page opens with "looking"
	changed("looking now")                                     // edited elsewhere
	update(app, pageAct(t, app, pageBeginEditOf("q1", "2.0"))) // another opens with "looking now"
	changed("found it")                                        // edited elsewhere again
	// The first page saves "looking now": not what the message holds.
	update(app, pageAct(t, app, saveEdit("p2", "2.0", "looking now")))
	if len(*calls) != 1 || (*calls)[0].text != "looking now" {
		t.Errorf("the message holds %q and a page saved %q: calls %+v, outcome %q; want the save sent", "found it", "looking now", *calls, pageOutcomeOf(t, pageURL, "p2"))
	}
	// What the message holds now, saved: nothing to send.
	*calls = nil
	update(app, pageAct(t, app, saveEdit("p3", "2.0", "found it")))
	if got := pageOutcomeOf(t, pageURL, "p3"); len(*calls) != 0 || !strings.HasPrefix(got, "done") {
		t.Errorf("a page saved %q, which the message holds: calls %+v, outcome %q; want done with nothing sent", "found it", *calls, got)
	}
}
