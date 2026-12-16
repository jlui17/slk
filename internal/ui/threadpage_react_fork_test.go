package ui

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"reflect"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// reactionCall is one call the fake ReactionService took.
type reactionCall struct {
	op, channel, ts, emoji string
}

// reactions is the fake ReactionService's record: its calls, and how
// often the emoji history was read.
type reactions struct {
	calls    []reactionCall
	loads    int
	recorded []string // names written to the emoji history
}

const pageReactSelf = "UME"

// reactApp is pageApp with a ReactionService that records its calls and
// answers fail (nil: Slack takes every one), the emoji history used, and
// reply 2.0 carrying the reader's ✅ and someone else's 👀.
func reactApp(t *testing.T, fail error, used ...string) (*App, *reactions, string) {
	t.Helper()
	app, _, pageURL := pageApp(t, nil)
	app.threadPanel.AddReply(messages.MessageItem{TS: "3.0", ThreadTS: "1.0", UserName: "Owen", Text: "fixed"})
	app.SetCurrentUserID(pageReactSelf)
	rec := &reactions{}
	app.SetReactionService(core.NewReactionService(
		func(ch ids.ChannelID, ts ids.MessageTS, e string) error {
			rec.calls = append(rec.calls, reactionCall{"add", string(ch), string(ts), e})
			return fail
		},
		func(ch ids.ChannelID, ts ids.MessageTS, e string) error {
			rec.calls = append(rec.calls, reactionCall{"remove", string(ch), string(ts), e})
			return fail
		},
		func(int) []core.EmojiEntry {
			rec.loads++
			out := make([]core.EmojiEntry, len(used))
			for i, n := range used {
				out[i] = core.EmojiEntry{Name: n}
			}
			return out
		},
		func(n string) { rec.recorded = append(rec.recorded, n) },
	))
	app.threadPanel.UpdateReaction("2.0", "white_check_mark", pageReactSelf, false)
	app.threadPanel.UpdateReaction("2.0", "eyes", "U9", false)
	rec.loads = 0 // SetReactionService read it for the terminal's pickers
	app.Update(threadPageNoopMsg{})
	return app, rec, pageURL
}

// react is the page's reaction with name on message ts of the thread
// reactApp opens.
func react(id, ts, name string) gui.Action {
	return gui.Action{Type: gui.ActionReact, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: ts}, Args: &gui.React{Emoji: name}}
}

// pill is the reaction name shows as on message ts of the page, "" when
// it shows none.
func pill(t *testing.T, pageURL, ts, name string) string {
	t.Helper()
	page := pageThread(t, pageURL)
	start := strings.Index(page, `id="m-`+ts+`"`)
	if start < 0 {
		t.Fatalf("page has no message %s:\n%s", ts, page)
	}
	msg := page[start:]
	msg = msg[:strings.Index(msg, "</article>")]
	i := strings.Index(msg, `data-emoji="`+name+`"`)
	if i < 0 {
		return ""
	}
	j := strings.LastIndex(msg[:i], "<button")
	return msg[j : j+strings.Index(msg[j:], "</button>")+len("</button>")]
}

// A reaction from the page goes on at once, reaches Slack as an add, and
// shows as done once Slack takes it.
func TestPageReact_AddsTheReaction(t *testing.T) {
	app, rec, pageURL := reactApp(t, nil)
	answers := pageAct(t, app, react("r1", "2.0", "eyes"))
	if want := []reactionCall{{"add", "C1", "2.0", "eyes"}}; !reflect.DeepEqual(rec.calls, want) {
		t.Fatalf("calls %+v, want %+v", rec.calls, want)
	}
	if got := pill(t, pageURL, "2.0", "eyes"); !strings.Contains(got, `class="react mine"`) || !strings.Contains(got, "</span>2<span") {
		t.Errorf("before Slack answers the page shows %s, want the reader's own, counted 2", got)
	}
	if got := pageOutcomeOf(t, pageURL, "r1"); got != "pending " {
		t.Errorf("outcome %s, want pending", got)
	}
	update(app, answers)
	if got := pageOutcomeOf(t, pageURL, "r1"); got != "done " {
		t.Errorf("outcome %s, want done", got)
	}
}

// A reaction the reader already has comes off.
func TestPageReact_TakesTheReadersOwnOff(t *testing.T) {
	app, rec, pageURL := reactApp(t, nil)
	update(app, pageAct(t, app, react("r1", "2.0", "white_check_mark")))
	if want := []reactionCall{{"remove", "C1", "2.0", "white_check_mark"}}; !reflect.DeepEqual(rec.calls, want) {
		t.Fatalf("calls %+v, want %+v", rec.calls, want)
	}
	if got := pill(t, pageURL, "2.0", "white_check_mark"); got != "" {
		t.Errorf("the page still shows %s", got)
	}
}

// When Slack refuses, slk takes the change back and the page says why.
func TestPageReact_FailureRollsBack(t *testing.T) {
	for _, c := range []struct {
		name, emoji, why string
	}{
		{"add", "tada", "Slack did not take the reaction (invalid_name)."},
		{"remove", "white_check_mark", "Slack did not take the reaction off (invalid_name)."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, _, pageURL := reactApp(t, errors.New("invalid_name"))
			before := pill(t, pageURL, "2.0", c.emoji)
			answers := pageAct(t, app, react("r1", "2.0", c.emoji))
			if pill(t, pageURL, "2.0", c.emoji) == before {
				t.Fatalf("the page did not show the change before Slack answered")
			}
			update(app, answers)
			if got := pill(t, pageURL, "2.0", c.emoji); got != before {
				t.Errorf("after the refusal the page shows %q, want %q back", got, before)
			}
			if got, want := pageOutcomeOf(t, pageURL, "r1"), "failed "+c.why; got != want {
				t.Errorf("outcome %s, want %s", got, want)
			}
		})
	}
}

// slk refuses a reaction on what it no longer shows, or on a message it
// takes none on, calls nothing and tells the page why.
func TestPageReact_Refuses(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(*App, *gui.Action)
		why    string
	}{
		{"another workspace", func(app *App, _ *gui.Action) { app.activeTeamID = "T2" }, "another workspace"},
		{"another thread", func(_ *App, act *gui.Action) { act.ThreadTS = "9.0" }, "no longer open"},
		{"another channel", func(_ *App, act *gui.Action) { act.ChannelID = "C9" }, "no longer open"},
		{"a message not in the thread", func(_ *App, act *gui.Action) { act.MessageTS = "9.0" }, "no longer in the thread"},
		{"no message", func(_ *App, act *gui.Action) { act.MessageTS = "" }, "Pick a message"},
		{"no emoji", func(_ *App, act *gui.Action) { act.Args = &gui.React{} }, "Pick an emoji"},
		{"a message still being sent", func(app *App, act *gui.Action) {
			app.threadPanel.AddReply(messages.MessageItem{TS: "local:1", ThreadTS: "1.0", UserName: "Owen", Text: "sending"})
			act.MessageTS = "local:1"
		}, "still being sent"},
		{"a message only the reader sees", func(app *App, _ *gui.Action) {
			replies := app.threadPanel.Replies()
			replies[0].Ephemeral = true
			app.threadPanel.SetThread(app.threadPanel.ParentMsg(), replies, "C1", "1.0")
		}, "Only you can see"},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, rec, pageURL := reactApp(t, nil)
			act := react("r1", "2.0", "tada")
			c.change(app, &act)
			update(app, pageAct(t, app, act))
			if len(rec.calls) != 0 {
				t.Errorf("calls %+v, want none", rec.calls)
			}
			if got := pageOutcomeOf(t, pageURL, "r1"); !strings.HasPrefix(got, "refused ") || !strings.Contains(got, c.why) {
				t.Errorf("outcome %s, want refused saying %q", got, c.why)
			}
		})
	}
}

// A reaction with a name slk knows no emoji by is refused before
// anything runs: no call to Slack, nothing on the message and nothing in
// the emoji history. A standard emoji, its other names, a skin tone, the
// workspace's custom emoji and a reaction already on the message (a
// custom emoji of another workspace's, in a shared channel) are known.
func TestPageReact_RefusesAnEmojiSlkDoesNotKnow(t *testing.T) {
	for _, c := range []struct {
		name  string
		known bool
	}{
		{"tada", true},
		{"thumbsup", true},
		{"+1::skin-tone-3", true},
		{"party-parrot", true},
		{"their-parrot", true},
		{"no-such-emoji", false},
		{"tada::skin-tone-9", false},
	} {
		app, rec, pageURL := reactApp(t, nil)
		app.emojiCustoms = map[string]string{"party-parrot": "https://emoji.example/p.gif"}
		app.threadPanel.UpdateReaction("2.0", "their-parrot", "U9", false)
		update(app, pageAct(t, app, react("r1", "2.0", c.name)))
		got := pageOutcomeOf(t, pageURL, "r1")
		if c.known {
			if len(rec.calls) != 1 || !strings.HasPrefix(got, "done ") {
				t.Errorf("%s: calls %+v, outcome %q; want one call, done", c.name, rec.calls, got)
			}
			continue
		}
		if len(rec.calls) != 0 || len(rec.recorded) != 0 || pill(t, pageURL, "2.0", c.name) != "" {
			t.Errorf("%s: calls %+v, history %v, pill %q; want nothing", c.name, rec.calls, rec.recorded, pill(t, pageURL, "2.0", c.name))
		}
		if want := "refused slk knows no emoji named :" + c.name + ":"; !strings.HasPrefix(got, want) {
			t.Errorf("%s: outcome %q, want %q", c.name, got, want)
		}
	}
}

// A reaction from the page leaves the terminal's mode, focus, selection
// and typed text as they were.
func TestPageReact_LeavesTheTerminalAsItIs(t *testing.T) {
	app, rec, _ := reactApp(t, nil)
	app.SetMode(ModeInsert)
	app.threadCompose.Focus()
	app.threadCompose.SetValue("half a thought")
	app.threadPanel.SelectByTS("3.0")
	update(app, pageAct(t, app, react("r1", "2.0", "tada")))
	if len(rec.calls) != 1 {
		t.Fatalf("calls %+v", rec.calls)
	}
	if app.mode != ModeInsert || app.focusedPanel != PanelThread || app.threadCompose.Value() != "half a thought" || selectedReplyTS(app) != "3.0" {
		t.Errorf("mode %v, focus %v, box %q, selected %q; want insert, thread, the typed text, 3.0",
			app.mode, app.focusedPanel, app.threadCompose.Value(), selectedReplyTS(app))
	}
	if app.reactionPicker.IsVisible() {
		t.Error("the terminal's reaction picker opened")
	}
}

// The same reaction added, taken off and added again settles each time:
// an outcome that settled lets go of its key.
func TestPageReact_SameReactionAgainSettles(t *testing.T) {
	app, _, pageURL := reactApp(t, nil)
	for i, id := range []string{"r1", "r2", "r3"} {
		update(app, pageAct(t, app, react(id, "2.0", "tada")))
		if got := pageOutcomeOf(t, pageURL, id); !strings.HasPrefix(got, "done ") {
			t.Errorf("toggle %d: outcome %s, want done", i+1, got)
		}
	}
}

// searchPageEmoji is the page's picker's search for q.
func searchPageEmoji(t *testing.T, pageURL, q string) (code int, found []gui.EmojiFound) {
	t.Helper()
	resp, err := http.Get(pageURL + "emoji?q=" + url.QueryEscape(q))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	var out struct{ Emoji []gui.EmojiFound }
	if resp.StatusCode == http.StatusOK {
		if err := json.Unmarshal(body, &out); err != nil {
			t.Fatal(err)
		}
	}
	return resp.StatusCode, out.Emoji
}

func emojiList(id string) gui.Action {
	return gui.Action{Type: gui.ActionEmojiList, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "2.0"}, Args: &struct{}{}}
}

// slk reads the emoji history and feeds the picker's list only once the
// page asks, and again each time it asks, as the terminal's picker reads
// it each time it opens; a cursor move feeds nothing, and new custom
// emoji feed it again.
func TestThreadPage_EmojiListOnlyWhenAsked(t *testing.T) {
	app, rec, pageURL := reactApp(t, nil, "tada")
	app.SetCustomEmoji(map[string]string{"partyparrot": "https://emoji.slack-edge.com/T1/partyparrot/1.gif"})
	app.Update(threadPageNoopMsg{})
	if code, _ := searchPageEmoji(t, pageURL, ""); code != http.StatusNotFound || rec.loads != 0 {
		t.Fatalf("before the page asked: search %d, history read %d times", code, rec.loads)
	}
	update(app, pageAct(t, app, emojiList("e1")))
	if _, found := searchPageEmoji(t, pageURL, ""); len(found) == 0 || found[0].Name != "tada" || rec.loads != 1 {
		t.Fatalf("after the page asked: %d emoji, history read %d times", len(found), rec.loads)
	}
	app.Update(tea.KeyPressMsg{Code: 'j', Text: "j"})
	if rec.loads != 1 {
		t.Errorf("a cursor move read the history again (%d)", rec.loads)
	}
	app.SetCustomEmoji(map[string]string{"shipit": "https://emoji.slack-edge.com/T1/shipit/1.png"})
	app.Update(threadPageNoopMsg{})
	if _, found := searchPageEmoji(t, pageURL, "shipit"); len(found) == 0 || found[0].Name != "shipit" {
		t.Errorf("new custom emoji did not reach the picker: %+v", found)
	}
	update(app, pageAct(t, app, emojiList("e2")))
	if rec.loads != 3 {
		t.Errorf("history read %d times, want once per ask and once for the new emoji", rec.loads)
	}
}

// The page's picker finds what the terminal's finds for the same typed
// letters, and its first emoji reacts as the terminal's Enter does: the
// same call to Slack and the same reaction on the message.
func TestPageReactMatchesTheTerminalPicker(t *testing.T) {
	customs := map[string]string{
		"partyparrot":  "https://emoji.slack-edge.com/T1/partyparrot/1.gif",
		"thumbsup_all": "alias:+1",
		"tadaa":        "alias:tada",
	}
	used := []string{"eyes", "+1", "partyparrot"}
	for _, q := range []string{"", "t", "ta", "tadaa", "thumb", "+", "party", "arrot", "eye", "sm", "check", "white"} {
		run := func(viaPage bool) (call []reactionCall, shown []messages.ReactionItem) {
			app, rec, pageURL := reactApp(t, nil, used...)
			app.SetCustomEmoji(customs)
			app.Update(threadPageNoopMsg{})
			if viaPage {
				update(app, pageAct(t, app, emojiList("e1")))
				_, found := searchPageEmoji(t, pageURL, q)
				if len(found) == 0 {
					t.Fatalf("%q: the page found nothing", q)
				}
				update(app, pageAct(t, app, react("r1", "2.0", found[0].React)))
			} else {
				app.threadPanel.SelectByTS("2.0")
				app.focusedPanel = PanelThread
				pressKey(t, app, keyPress('r'))
				for _, r := range q {
					app.Update(tea.KeyPressMsg{Code: r, Text: string(r)})
				}
				pressKey(t, app, tea.KeyPressMsg{Code: tea.KeyEnter})
			}
			msg, _ := app.pageMessage(gui.Target{MessageTS: "2.0"})
			return rec.calls, msg.Reactions
		}
		key, page := fmt.Sprint(run(false)), fmt.Sprint(run(true))
		if !strings.Contains(key, "{add C1 2.0") && !strings.Contains(key, "{remove C1 2.0") {
			t.Fatalf("%q: the terminal's picker called nothing: %s", q, key)
		}
		t.Logf("%q: %s", q, key)
		if page != key {
			t.Errorf("%q: the page's picker differs from the terminal's:\npage     %s\nterminal %s", q, page, key)
		}
	}
}

// A second page joining while the first reads (the same page in two
// browsers) leaves the first one's picker fed: new custom emoji still
// reach it.
func TestThreadPage_EmojiListOutlastsASecondPage(t *testing.T) {
	app, _, pageURL := reactApp(t, nil, "tada")
	update(app, pageAct(t, app, emojiList("e1")))
	app.Update(threadPageReaderMsg{}) // another page starts reading
	app.SetCustomEmoji(map[string]string{"shipit": "https://emoji.slack-edge.com/T1/shipit/1.png"})
	app.Update(threadPageNoopMsg{})
	if _, found := searchPageEmoji(t, pageURL, "shipit"); len(found) == 0 || found[0].Name != "shipit" {
		t.Errorf("new custom emoji did not reach the picker after a second page joined: %+v", found)
	}
}
