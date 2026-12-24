package ui

import (
	"errors"
	"fmt"
	"html"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// pressThread is a thread whose parent is an app's card with two
// buttons, the second asking first (cardRow), and whose first reply is
// an ephemeral with legacy buttons, the first asking first
// (mentionEphemeral).
func pressThread() (parent messages.MessageItem, replies []messages.MessageItem) {
	parent = messages.MessageItem{TS: "1.0", UserName: "followup-bot", BotID: "B01", Text: "open cards", Blocks: cardRow("*1. fix the receipt total*", "card1")}
	eph := mentionEphemeral("2.0")
	eph.ThreadTS = "1.0"
	return parent, []messages.MessageItem{eph}
}

// presses is every press the fake interaction service took, as text.
type presses struct{ calls []string }

// pressPageApp is an App in team T1 with pressThread open in the thread
// panel, focused, and the thread page reading it. Presses are recorded
// and answered with err.
func pressPageApp(t *testing.T, err error) (*App, *presses, string) {
	t.Helper()
	app := newTestApp(t, withSize(120, 40), withActiveTeam("T1"))
	calls := installThreadPagePane(t, app)
	parent, replies := pressThread()
	app.threadPanel.SetThread(parent, replies, "C1", "1.0")
	app.threadVisible = true
	app.focusedPanel = PanelThread
	got := &presses{}
	app.SetInteractionService(core.NewInteractionService(core.InteractionServiceFuncs{
		PressBlockAction: func(team string, ch ids.ChannelID, ts ids.MessageTS, svc, blockID string, act blocks.ActionElement) error {
			confirm := act.Confirm
			act.Confirm = nil
			got.calls = append(got.calls, fmt.Sprintf("block team=%s channel=%s ts=%s service=%s block=%s %+v confirm=%+v", team, ch, ts, svc, blockID, act, deref(confirm)))
			return err
		},
		PressAttachmentAction: func(ch ids.ChannelID, ts ids.MessageTS, attID int, cb, svc string, act blocks.LegacyAction, eph bool) error {
			confirm := act.Confirm
			act.Confirm = nil
			got.calls = append(got.calls, fmt.Sprintf("legacy channel=%s ts=%s att=%d callback=%s service=%s ephemeral=%v %+v confirm=%+v", ch, ts, attID, cb, svc, eph, act, deref(confirm)))
			return err
		},
	}))
	pressKey(t, app, keyPress('W'))
	pageURL := calls.opens[0].url
	readThreadPage(t, app, pageURL)
	return app, got, pageURL
}

func deref(c *blocks.ActionConfirm) blocks.ActionConfirm {
	if c == nil {
		return blocks.ActionConfirm{}
	}
	return *c
}

// pagePressOf is the page's press of the index-th button of msg as
// drawn, the id given to slk being id.
func pagePressOf(id string, msg messages.MessageItem, index int, confirmed bool) gui.Action {
	b := gui.Buttons(msg)[index]
	return gui.Action{Type: gui.ActionPress, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: msg.TS},
		Args: &gui.Press{Index: index, Block: b.Block, Action: b.Action, Drawn: gui.ButtonsDrawn(msg), Confirmed: confirmed}}
}

// runAll runs msgs through Update and every command they return, and
// returns the toasts they asked for.
func runAll(app *App, msgs []tea.Msg) []string {
	var toasts []string
	for len(msgs) > 0 {
		m := msgs[0]
		msgs = msgs[1:]
		if tm, ok := m.(ToastMsg); ok {
			toasts = append(toasts, tm.Text)
			continue
		}
		_, cmd := app.Update(m)
		for _, n := range drainCmds(cmd) {
			if _, ok := n.(threadPageReaderMsg); !ok {
				msgs = append(msgs, n)
			}
		}
	}
	return toasts
}

// A press from the page is a click on the button in slk's terminal:
// Slack gets the same call for every button, Block Kit or legacy, and
// slk's terminal says the same. A button that asks first was asked on
// the page; in the terminal the click opens its confirmation and its OK
// (2) presses.
func TestPagePressMatchesAClickInTheTerminal(t *testing.T) {
	parent, replies := pressThread()
	for _, c := range []struct {
		msg   messages.MessageItem
		index int
	}{{parent, 0}, {parent, 1}, {replies[0], 0}, {replies[0], 1}, {replies[0], 2}} {
		name := fmt.Sprintf("%s button %d", c.msg.TS, c.index)
		asks := messages.ButtonActions(c.msg)[c.index].Confirm() != nil

		click, clicked, _ := pressPageApp(t, nil)
		ref := actionPromptRef{channelID: "C1", ts: c.msg.TS, threadTS: "1.0"}
		cmd := click.pressButtonAt(ref, c.msg, c.index)
		var clickToasts []string
		if asks {
			if cmd != nil || len(clicked.calls) != 0 {
				t.Fatalf("%s: the terminal pressed before its confirmation", name)
			}
			for _, m := range keyAnswers(pressKey(t, click, keyPress('2'))) {
				if tm, ok := m.(ToastMsg); ok {
					clickToasts = append(clickToasts, tm.Text)
				}
			}
		} else {
			clickToasts = runAll(click, drainCmds(cmd))
		}

		page, paged, _ := pressPageApp(t, nil)
		pageToasts := runAll(page, pageAct(t, page, pagePressOf("p1", c.msg, c.index, asks)))

		if len(clicked.calls) != 1 {
			t.Fatalf("%s: the terminal's click made %d presses", name, len(clicked.calls))
		}
		if !reflect.DeepEqual(paged.calls, clicked.calls) {
			t.Errorf("%s: the page pressed\n%v\nthe terminal\n%v", name, paged.calls, clicked.calls)
		}
		if !reflect.DeepEqual(pageToasts, clickToasts) {
			t.Errorf("%s: the page's press toasts %q, the terminal's %q", name, pageToasts, clickToasts)
		}
	}
}

// slk presses only a button it holds for the message at the moment of
// the press, by workspace, thread, message, place, block and action id,
// with the message's buttons unchanged since the page drew them, and
// one that asks first only once the page asked. Anything else is
// refused with a reason, and Slack is never called.
func TestPagePress_RefusesAButtonSlkDoesNotHold(t *testing.T) {
	parent, replies := pressThread()
	edited := parent
	edited.Blocks = cardRow("*1. fix the receipt total*", "card1")
	edited.Blocks[1].(blocks.ActionsBlock).Elements[0].Label = "Verify it" // the slice is edited's own
	linked := parent
	linked.Blocks = []blocks.Block{blocks.ActionsBlock{BlockID: "b9", Elements: []blocks.ActionElement{{Kind: "button", Label: "Open", ActionID: "open", URL: "https://example.com/x"}}}}
	for _, c := range []struct {
		name string
		edit func(*gui.Action)
		msg  *messages.MessageItem // the thread's parent instead of pressThread's
		why  string
	}{
		{"another workspace", func(a *gui.Action) { a.TeamID = "T2" }, nil, "slk has switched to another workspace"},
		{"another thread", func(a *gui.Action) { a.ThreadTS = "7.0" }, nil, "This thread is no longer open in slk"},
		{"another channel", func(a *gui.Action) { a.ChannelID = "C2" }, nil, "This thread is no longer open in slk"},
		{"a message not in the thread", func(a *gui.Action) { a.MessageTS = "9.0" }, nil, "That message is no longer in the thread"},
		{"no message", func(a *gui.Action) { a.MessageTS = "" }, nil, "That message is no longer in the thread"},
		{"buttons changed since drawn", func(*gui.Action) {}, &edited, "The buttons on this message changed"},
		{"another place", func(a *gui.Action) { a.Args.(*gui.Press).Index = 1 }, nil, "slk has no such button"},
		{"no such place", func(a *gui.Action) { a.Args.(*gui.Press).Index = 5 }, nil, "slk has no such button"},
		{"another block", func(a *gui.Action) { a.Args.(*gui.Press).Block = "card2" }, nil, "slk has no such button"},
		{"another action", func(a *gui.Action) { a.Args.(*gui.Press).Action = "close" }, nil, "slk has no such button"},
		{"a link", func(a *gui.Action) {
			b := gui.Buttons(linked)[0]
			*a.Args.(*gui.Press) = gui.Press{Block: b.Block, Action: b.Action, Drawn: gui.ButtonsDrawn(linked)}
		}, &linked, "That button is a link"},
		{"asks first, not asked", func(a *gui.Action) {
			*a = pagePressOf("p1", parent, 1, false)
		}, nil, "That button asks first"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, got, pageURL := pressPageApp(t, nil)
			act := pagePressOf("p1", parent, 0, false)
			if c.msg != nil {
				app.threadPanel.SetThread(*c.msg, replies, "C1", "1.0")
			}
			c.edit(&act)
			runAll(app, pageAct(t, app, act))
			if len(got.calls) != 0 {
				t.Errorf("Slack was called: %v", got.calls)
			}
			if o := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(o, "refused "+c.why) {
				t.Errorf("outcome %q, want refused with %q", o, c.why)
			}
			if app.confirmPrompt.IsVisible() || app.mode != ModeNormal {
				t.Errorf("slk opened a dialog in the terminal (mode %v)", app.mode)
			}
		})
	}
	// The thread's ephemeral: a legacy button is named by its id, with
	// no block.
	app, got, pageURL := pressPageApp(t, nil)
	act := pagePressOf("p2", replies[0], 1, false)
	act.Args.(*gui.Press).Block = "card1"
	runAll(app, pageAct(t, app, act))
	if o := pageOutcomeOf(t, pageURL, "p2"); len(got.calls) != 0 || !strings.HasPrefix(o, "refused slk has no such button") {
		t.Errorf("a legacy button named with a block: outcome %q, calls %v", o, got.calls)
	}
}

// A press shows as sending until Slack answers, then as done; a press
// Slack fails shows its reason, for the page to put under the message.
func TestPagePress_SendingThenSlacksAnswer(t *testing.T) {
	for _, c := range []struct {
		err  error
		want string
	}{{nil, "done "}, {errors.New("invalid_blocks"), "failed Slack did not take the press of Verify (invalid_blocks)."}} {
		app, got, pageURL := pressPageApp(t, c.err)
		parent, _ := pressThread()
		answers := pageAct(t, app, pagePressOf("p1", parent, 0, false))
		if o := pageOutcomeOf(t, pageURL, "p1"); o != "pending " {
			t.Errorf("before Slack answers: outcome %q, want pending", o)
		}
		runAll(app, answers)
		if len(got.calls) != 1 {
			t.Errorf("presses %v", got.calls)
		}
		if o := pageOutcomeOf(t, pageURL, "p1"); o != c.want {
			t.Errorf("after Slack answered %v: outcome %q, want %q", c.err, o, c.want)
		}
	}
}

// A press from the page leaves the terminal as it was: its mode, its
// focus and the text typed in its box, and it opens no dialog there,
// even for a button that asks first.
func TestPagePress_LeavesTheTerminalAsItIs(t *testing.T) {
	app, got, _ := pressPageApp(t, nil)
	app.SetMode(ModeInsert)
	app.threadCompose.Focus()
	app.threadCompose.SetValue("half a thought")
	parent, _ := pressThread()
	runAll(app, pageAct(t, app, pagePressOf("p1", parent, 1, true)))
	if len(got.calls) != 1 {
		t.Fatalf("presses %v", got.calls)
	}
	if app.mode != ModeInsert || app.focusedPanel != PanelThread || app.confirmPrompt.IsVisible() {
		t.Errorf("mode %v, focus %v, dialog %v after a page press", app.mode, app.focusedPanel, app.confirmPrompt.IsVisible())
	}
	if v := app.threadCompose.Value(); v != "half a thought" {
		t.Errorf("slk's box holds %q", v)
	}
}

// The page draws as buttons exactly the buttons slk's terminal presses,
// in its order and by its ids, and asks first with the words the
// terminal's confirmation uses: gui.Buttons mirrors
// messages.ButtonActions, and gui.ConfirmWords actionConfirmChoice.
func TestPageButtonsMatchTheTerminal(t *testing.T) {
	parent, replies := pressThread()
	twoCards := botCard("B01", "a", "b")
	noBot := botCard("", "a")
	ephBlocks := botCard("B01", "a")
	ephBlocks.Ephemeral = true
	legacyOnPost := mentionEphemeral("4.0")
	legacyOnPost.Ephemeral = false
	accessory := messages.MessageItem{TS: "5.0", BotID: "B01", Blocks: []blocks.Block{blocks.SectionBlock{Text: "x", Accessory: blocks.LabelAccessory{Kind: "button", Label: "Side"}}}}
	nested := messages.MessageItem{TS: "6.0", BotID: "B01", LegacyAttachments: []blocks.LegacyAttachment{{Blocks: cardRow("in a card", "inner")}}}
	bare := mentionEphemeral("7.0")
	bare.LegacyAttachments[0].Actions[1].Confirm = &blocks.ActionConfirm{}
	bare.LegacyAttachments[0].Actions[2].ID = ""
	bare.LegacyAttachments[0].Actions = append(bare.LegacyAttachments[0].Actions, blocks.LegacyAction{Name: "pick", Type: "select", Text: "Pick"})
	// A button inside a container, and a row of buttons after it.
	inContainer := messages.MessageItem{TS: "8.0", BotID: "B01", Blocks: append(blockkittest.ContainerWithButton("U1", "https://kiosk.example/runbook"), cardRow("after it", "later")...)}

	drawn := regexp.MustCompile(`<button type="button" class="btn press[^"]*" data-index="(\d+)" data-block="([^"]*)" data-action="([^"]*)" data-drawn="[^"]*"([^>]*)>([^<]*)</button>`)
	store := readStore(t)
	for _, m := range []messages.MessageItem{parent, replies[0], twoCards, noBot, ephBlocks, legacyOnPost, accessory, nested, bare, inContainer} {
		want := messages.ButtonActions(m)
		store.SetThread(gui.Thread{ChannelID: "C1", ThreadTS: m.TS, Parent: m, Now: time.Unix(1, 0)})
		page, _ := storePage(store)
		got := drawn.FindAllStringSubmatch(page, -1)
		if len(got) != len(want) {
			t.Errorf("%s: the page draws %d buttons, the terminal presses %d:\n%s", m.TS, len(got), len(want), page)
			continue
		}
		for i, ba := range want {
			block, action := ba.BlockID, ""
			if ba.Block != nil {
				action = ba.Block.ActionID
			} else if action = ba.Action.ID; action == "" {
				action = ba.Action.Name
			}
			g := got[i]
			if g[1] != strconv.Itoa(i) || html.UnescapeString(g[2]) != block || html.UnescapeString(g[3]) != action || html.UnescapeString(g[5]) != ba.Label() {
				t.Errorf("%s button %d: drawn %q, the terminal's is %s/%s %q", m.TS, i, g[0], block, action, ba.Label())
			}
			c := ba.Confirm()
			if c == nil {
				if strings.Contains(g[4], "data-confirm") {
					t.Errorf("%s button %d asks first on the page only: %s", m.TS, i, g[0])
				}
				continue
			}
			term := terminalConfirmWords(t, ba, c)
			for _, w := range term {
				if !strings.Contains(g[4], `="`+html.EscapeString(w)+`"`) {
					t.Errorf("%s button %d: the page's confirmation lacks the terminal's %q: %s", m.TS, i, w, g[4])
				}
			}
		}
	}
}

// terminalConfirmWords is the terminal's confirmation for ba: its title and its two
// buttons' words.
func terminalConfirmWords(t *testing.T, ba messages.ButtonAction, c *blocks.ActionConfirm) []string {
	t.Helper()
	a := newTestApp(t)
	choice := a.actionConfirmChoice(actionPromptRef{}, ba, "B01", nil)
	if len(choice.Buttons) != 2 {
		t.Fatalf("the terminal's confirmation has %d buttons", len(choice.Buttons))
	}
	title, dismiss, ok := gui.ConfirmWords(*c)
	if choice.Title != title || choice.Buttons[0].Label != dismiss || choice.Buttons[1].Label != ok || choice.Body != c.Text {
		t.Errorf("ConfirmWords %q %q %q, the terminal's %q %q %q", title, dismiss, ok, choice.Title, choice.Buttons[0].Label, choice.Buttons[1].Label)
	}
	return []string{choice.Title, choice.Buttons[0].Label, choice.Buttons[1].Label}
}
