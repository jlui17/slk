package ui

import (
	"errors"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

var errNotAllowed = errors.New("not_allowed")

// mentionApp is moveApp's App with the conversation C1 holding a message
// that mentions launch-checklist (C2, which the user is in),
// launch-retro (C7, in slk's finder, which they are not in),
// harbor-docs (C30, which slk's channel names know and nothing else),
// and C40, which nothing names.
func mentionApp(t testing.TB) (*App, string, *moveCalls) {
	t.Helper()
	app, pageURL, calls := moveApp(t)
	names := map[string]string{"C30": "harbor-docs"}
	for _, it := range jumpFinder {
		names[it.ID] = it.Name
	}
	app.setChannelNames(names)
	app.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{
		{TS: "4.0", UserID: "U2", UserName: "Owen", Text: "see <#C2>, <#C7>, <#C30> and <#C40>"},
		{TS: "5.0", UserID: "U2", UserName: "Owen", Text: "no channels here"},
	}})
	*calls = nil
	return app, pageURL, calls
}

// openMention opens channel from the mention in message ts; join says
// the user confirmed joining it on the page.
func openMention(id, ts, channel string, join bool) gui.Action {
	return gui.Action{Type: gui.ActionOpenMentionedChannel, ID: id, Target: gui.Target{TeamID: "T1", ChannelID: "C1", MessageTS: ts}, Args: &gui.OpenMentionedChannel{Channel: channel, Join: join}}
}

// joinMention is the open the page sends once the user said yes to
// joining the channel its question named name.
func joinMention(id, ts, channel, name string) gui.Action {
	act := openMention(id, ts, channel, true)
	act.Args.(*gui.OpenMentionedChannel).Name = name
	return act
}

// The page draws a #channel mention as a button naming the channel.
func TestPageDrawsChannelMentionsAsButtons(t *testing.T) {
	_, pageURL, _ := mentionApp(t)
	page := channelPage(t, pageURL)
	for _, want := range []string{
		`<button type="button" class="mention" data-channel="C2" data-name="launch-checklist">#launch-checklist</button>`,
		`<button type="button" class="mention" data-channel="C40" data-name="">#C40</button>`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the channel lacks %s:\n%s", want, page)
		}
	}
}

// A mention opened from the page, once the user confirmed a join, does
// what a click on it in slk's terminal does: a channel the user is in
// opens, one they are not in is joined and then opened, one slk knows
// only by name is joined, and one slk cannot name opens nothing. The
// same calls reach Slack and slk ends in the same state, its focus on
// the messages pane in both.
func TestPageChannelMentionMatchesAClickInTheTerminal(t *testing.T) {
	for _, c := range []struct {
		channel, name string // the mention's link in the terminal
		outcome       string // the page's, once everything settled
	}{
		{"C2", "launch-checklist", "done "},
		{"C7", "launch-retro", "done "},
		{"C30", "harbor-docs", "done "},
		{"C40", "unknown", "refused That channel isn't in this workspace, so nothing was opened."},
	} {
		t.Run(c.channel, func(t *testing.T) {
			byKey, _, keyCalls := mentionApp(t)
			byPage, pageURL, pageCalls := mentionApp(t)
			for _, a := range []*App{byKey, byPage} {
				a.focusedPanel = PanelMessages
			}
			// What the terminal's renderer links a mention to
			// (channelLinkURL), clicked.
			link := "slack://channel?" + url.Values{"id": {c.channel}, "name": {c.name}}.Encode()
			_, cmd := byKey.Update(OpenLinkMsg{URL: link})
			settleMoves(byKey, drainCmds(cmd))
			settleMoves(byPage, pageAct(t, byPage, joinMention("o1", "4.0", c.channel, c.name)))
			if moveState(byKey) != moveState(byPage) {
				t.Errorf("the click left %s\nthe page left %s", moveState(byKey), moveState(byPage))
			}
			if !slices.Equal(*keyCalls, *pageCalls) {
				t.Errorf("the click called %v, the page %v", *keyCalls, *pageCalls)
			}
			if got := pageOutcomeOf(t, pageURL, "o1"); got != c.outcome {
				t.Errorf("outcome %q, want %q", got, c.outcome)
			}
		})
	}
}

// Opening a mentioned channel from the page leaves slk's focus where it
// was, where the terminal's click moves it to the messages pane.
func TestPageChannelMentionKeepsSlksFocus(t *testing.T) {
	for _, id := range []string{"C2", "C7"} { // a member of C2, not of C7
		app, _, _ := mentionApp(t)
		app.focusedPanel = PanelSidebar
		act := openMention("o1", "4.0", id, false)
		if id == "C7" {
			act = joinMention("o1", "4.0", id, "launch-retro")
		}
		settleMoves(app, pageAct(t, app, act))
		if app.activeChannelID != id || app.focusedPanel != PanelSidebar {
			t.Errorf("%s: active %s, focus %v; want the sidebar focused", id, app.activeChannelID, app.focusedPanel)
		}
	}
}

// Without the user's yes, slk joins nothing: a channel they are not in,
// or one slk knows only by name, is refused with the words the page asks
// on, and Slack gets no call. A channel they are in opens with no
// question, flag or not.
func TestPageChannelMentionAsksBeforeJoining(t *testing.T) {
	for _, id := range []string{"C7", "C30"} {
		app, pageURL, calls := mentionApp(t)
		before := moveState(app)
		settleMoves(app, pageAct(t, app, openMention("o1", "4.0", id, false)))
		if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused "+gui.MentionJoinAsk; got != want {
			t.Errorf("%s: outcome %q, want %q", id, got, want)
		}
		if len(*calls) != 0 || moveState(app) != before {
			t.Errorf("%s: calls %v, left %s (was %s)", id, *calls, moveState(app), before)
		}
	}
	app, pageURL, calls := mentionApp(t)
	settleMoves(app, pageAct(t, app, openMention("o1", "4.0", "C2", false)))
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "done " || app.activeChannelID != "C2" || slices.Contains(*calls, "join C2") {
		t.Errorf("a member channel: outcome %q, active %s, calls %v", got, app.activeChannelID, *calls)
	}
}

// A join from the page waits on Slack's answer, and a join Slack refuses
// says why; slk's focus stays where it was through the join.
func TestPageChannelMentionJoin(t *testing.T) {
	app, pageURL, calls := mentionApp(t)
	app.focusedPanel = PanelSidebar
	msgs := pageAct(t, app, joinMention("o1", "4.0", "C7", "launch-retro"))
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "pending " {
		t.Errorf("before Slack answers: outcome %q", got)
	}
	settleMoves(app, msgs)
	if !slices.Equal(*calls, moveCalls{"join C7", "fetch C7"}) || app.activeChannelID != "C7" || app.focusedPanel != PanelSidebar {
		t.Errorf("calls %v, active %s, focus %v", *calls, app.activeChannelID, app.focusedPanel)
	}

	app, pageURL, _ = mentionApp(t)
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		Join: func(id ids.ChannelID, name string) core.Msg {
			return ChannelJoinFailedMsg{ID: string(id), Name: name, Err: errNotAllowed}
		},
	}))
	settleMoves(app, pageAct(t, app, joinMention("o1", "4.0", "C7", "launch-retro")))
	if got, want := pageOutcomeOf(t, pageURL, "o1"), "failed Slack did not let you join it (not_allowed)."; got != want || app.activeChannelID != "C1" {
		t.Errorf("outcome %q, want %q; active %s", got, want, app.activeChannelID)
	}
}

// A channel the message does not mention, a message that is not in the
// conversation slk shows, and a busy terminal are refused: nothing is
// joined or opened, and the terminal keeps its mode, focus and text.
func TestPageChannelMentionRefusals(t *testing.T) {
	for _, c := range []struct {
		name  string
		act   gui.Action
		setup func(*App)
		why   string
	}{
		{"not mentioned there", openMention("o1", "5.0", "C2", false), nil, "That message does not mention that channel, so nothing was opened."},
		{"not mentioned at all", openMention("o1", "4.0", "C3", false), nil, "That message does not mention that channel, so nothing was opened."},
		{"message gone", openMention("o1", "9.0", "C2", false), nil, "That message is no longer in the conversation, so nothing was sent."},
		{"writing", openMention("o1", "4.0", "C2", false), func(a *App) {
			a.focusedPanel = PanelMessages
			a.SetMode(ModeInsert)
			a.compose.Focus() // insert mode has the cursor in its box
			a.compose.SetValue("half a thought")
		}, "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"picker", openMention("o1", "4.0", "C7", true), func(a *App) { a.SetMode(ModeChannelFinder) }, "slk has a prompt or picker open. Close it there first."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL, calls := mentionApp(t)
			if c.setup != nil {
				c.setup(app)
			}
			before, text := moveState(app), app.compose.Value()
			if msgs := pageAct(t, app, c.act); len(msgs) != 0 {
				t.Errorf("sent %v", msgs)
			}
			if len(*calls) != 0 || moveState(app) != before || app.compose.Value() != text {
				t.Errorf("calls %v, left %s (was %s), text %q", *calls, moveState(app), before, app.compose.Value())
			}
			if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
		})
	}
}

// A mention's label is the author's text and can name any channel. The
// page's question names the channel by slk's own name (data-name), and
// slk joins only when it still knows the channel by the name the user
// said yes to: a join asked under the label is refused, and nothing is
// joined.
func TestPageChannelMentionJoinsOnlyTheChannelTheQuestionNamed(t *testing.T) {
	app, pageURL, calls := mentionApp(t)
	app.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{
		{TS: "6.0", UserID: "U2", UserName: "Owen", Text: "everyone please read <#C7|announcements>"},
	}})
	if want := `data-channel="C7" data-name="launch-retro">#announcements</button>`; !strings.Contains(channelPage(t, pageURL), want) {
		t.Fatalf("the page lacks %s", want)
	}
	before := moveState(app)
	settleMoves(app, pageAct(t, app, joinMention("o1", "6.0", "C7", "announcements")))
	if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused That mention calls the channel #announcements, but slk knows it as #launch-retro. Nothing was joined."; got != want {
		t.Errorf("a join under the label: outcome %q, want %q", got, want)
	}
	if len(*calls) != 0 || moveState(app) != before {
		t.Errorf("a join under the label: calls %v, left %s (was %s)", *calls, moveState(app), before)
	}
	// The question named no channel when slk knew none: slk says the name
	// it knows now, for the page's next question, and joins nothing.
	settleMoves(app, pageAct(t, app, joinMention("o0", "6.0", "C7", "")))
	if got, want := pageOutcomeOf(t, pageURL, "o0"), "refused slk now knows this channel as #launch-retro. Ask again."; got != want {
		t.Errorf("a join with no name: outcome %q, want %q", got, want)
	}
	if len(*calls) != 0 || moveState(app) != before {
		t.Errorf("a join with no name: calls %v, left %s (was %s)", *calls, moveState(app), before)
	}
	settleMoves(app, pageAct(t, app, joinMention("o2", "6.0", "C7", "launch-retro")))
	if got := pageOutcomeOf(t, pageURL, "o2"); got != "done " || !slices.Equal(*calls, moveCalls{"join C7", "fetch C7"}) || app.activeChannelID != "C7" {
		t.Errorf("a join under slk's name: outcome %q, calls %v, active %s", got, *calls, app.activeChannelID)
	}
}

// A mention labelled "unknown", slk's word for a channel it could not
// name, is no name: one slk does not know is refused at once, as the
// terminal's click toasts, and the outcome does not wait on a join.
func TestPageChannelMentionLabelledUnknownIsRefused(t *testing.T) {
	app, pageURL, calls := mentionApp(t)
	app.Update(MessagesLoadedMsg{ChannelID: "C1", Messages: []messages.MessageItem{
		{TS: "6.0", UserID: "U2", UserName: "Owen", Text: "see <#C41|unknown>"},
	}})
	settleMoves(app, pageAct(t, app, joinMention("o1", "6.0", "C41", "")))
	if got, want := pageOutcomeOf(t, pageURL, "o1"), "refused That channel isn't in this workspace, so nothing was opened."; got != want || len(*calls) != 0 {
		t.Errorf("outcome %q, want %q; calls %v", got, want, *calls)
	}
}

// A join the page asked for while the terminal was free can land after
// the user started writing there. The join stands and the channel joins
// the sidebar, but slk does not switch to it: the switch would carry
// the text to the old conversation's draft and send the next Enter in
// the joined channel. The page says so.
func TestPageChannelMentionJoinLandsOnABusyTerminal(t *testing.T) {
	app, pageURL, calls := mentionApp(t)
	msgs := pageAct(t, app, joinMention("o1", "4.0", "C7", "launch-retro"))
	app.focusedPanel = PanelMessages
	app.SetMode(ModeInsert)
	app.compose.Focus()
	app.compose.SetValue("half a thought")
	before := moveState(app)
	settleMoves(app, msgs)
	if !slices.Equal(*calls, moveCalls{"join C7"}) || moveState(app) != before || app.compose.Value() != "half a thought" {
		t.Errorf("calls %v, left %s (was %s), box %q", *calls, moveState(app), before, app.compose.Value())
	}
	if it, ok := app.findChannelByID("C7"); !ok || !it.Joined || !slices.ContainsFunc(app.sidebar.Items(), func(it sidebar.ChannelItem) bool { return it.ID == "C7" }) {
		t.Errorf("the finder holds C7 as %+v (%v), the sidebar %v; want it joined and listed", it, ok, app.sidebar.Items())
	}
	if got, want := pageOutcomeOf(t, pageURL, "o1"), "done Joined #launch-retro. slk did not open it because you are busy in the terminal."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
}

// The page posts a mention's open as one JSON object: the message's
// target (its conversation under "channel") beside the mentioned
// channel. Through the real handler, a click on a channel the user is
// in opens it, and the join question's two posts join the other.
func TestPageChannelMentionOverHTTP(t *testing.T) {
	app, pageURL, calls := mentionApp(t)
	// As channelmention.js builds it: { type, id, ...slk.target(msg), mentioned, name, join }.
	post := func(id, mentioned, name string, join bool) string {
		return `{"type":"open-mentioned-channel","id":"` + id + `","team":"T1","channel":"C1","thread":"","message":"4.0","mentioned":"` + mentioned + `","name":"` + name + `","join":` + map[bool]string{false: "false", true: "true"}[join] + `}`
	}
	postAction(t, app, pageURL, post("h1", "C2", "launch-checklist", false))
	if got := pageOutcomeOf(t, pageURL, "h1"); got != "done " || app.activeChannelID != "C2" {
		t.Fatalf("a member channel: outcome %q, active %s, calls %v", got, app.activeChannelID, *calls)
	}

	app, pageURL, calls = mentionApp(t)
	postAction(t, app, pageURL, post("h2", "C7", "launch-retro", false))
	if got, want := pageOutcomeOf(t, pageURL, "h2"), "refused "+gui.MentionJoinAsk; got != want {
		t.Fatalf("a channel to join, before the yes: outcome %q, want %q", got, want)
	}
	postAction(t, app, pageURL, post("h3", "C7", "launch-retro", true))
	if got := pageOutcomeOf(t, pageURL, "h3"); got != "done " || !slices.Equal(*calls, moveCalls{"join C7", "fetch C7"}) || app.activeChannelID != "C7" {
		t.Errorf("the join: outcome %q, calls %v, active %s", got, *calls, app.activeChannelID)
	}
}
