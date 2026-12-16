package ui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
)

// noToastTimers keeps a toast's clear from waiting out its seconds when a
// test runs the commands an action leads to.
func noToastTimers(t *testing.T) {
	old := toastTick
	toastTick = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	t.Cleanup(func() { toastTick = old })
}

// runOn hands msgs to the App as the program does, and each message their
// commands lead to, a few steps deep.
func runOn(app *App, msgs []tea.Msg) {
	for step := 0; step < 6 && len(msgs) > 0; step++ {
		var next []tea.Msg
		for _, m := range msgs {
			_, cmd := app.Update(m)
			for _, n := range drainCmds(cmd) {
				if _, ok := n.(threadPageReaderMsg); !ok {
					next = append(next, n)
				}
			}
		}
		msgs = next
	}
}

// slashPage is pageApp with the commands slk runs on Slack recorded and
// answered with err, and the presence it sets recorded.
func slashPage(t *testing.T, err error) (app *App, runs *[]runCall, statuses *[]statusCall, pageURL string) {
	t.Helper()
	noToastTimers(t)
	app, _, pageURL = pageApp(t, nil)
	runs = &[]runCall{}
	app.setCommandRunnerForTest(func(team string, ch ids.ChannelID, th ids.ThreadTS, name, args string) error {
		*runs = append(*runs, runCall{team, string(ch), string(th), name, args})
		return err
	})
	statuses = &[]statusCall{}
	app.setStatusSetterForTest(func(action core.PresenceAction, mins int) {
		*statuses = append(*statuses, statusCall{action: action, mins: mins})
	})
	return app, runs, statuses, pageURL
}

// commandTerminal is what a command from the page must leave as it was
// in the terminal: its mode, its focus, and the dialogs queued for it.
// The box's text is the page's too, and goes as a send's does.
type commandTerminal struct {
	mode   Mode
	focus  Panel
	queued int
}

func commandTerminalOf(app *App) commandTerminal {
	return commandTerminal{app.mode, app.focusedPanel, len(app.actionQueue)}
}

// A command Slack runs goes from slk's box as Enter sends it, in the
// thread it was typed in, and the page hears how it ended: slk's box
// empties, and a failure puts the text back, as in slk, with slk's
// reason. Enter's leaving insert mode and the dialog it would open stay
// in the terminal's hands.
func TestPageSlash_RunsACommandOnSlack(t *testing.T) {
	for _, c := range []struct {
		name, outcome, box string
		err                error
	}{
		{"runs", "done ", "", nil},
		{"fails", "failed /remind failed: not_allowed.", "/remind me in 5 minutes", &core.CommandError{Code: "not_allowed"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, runs, _, pageURL := slashPage(t, c.err)
			app.SetMode(ModeInsert)
			app.actionQueue = []actionPromptRef{{}}
			before := commandTerminalOf(app)
			msgs := pageAct(t, app, reply("/remind me in 5 minutes"))
			if got := pageOutcomeOf(t, pageURL, "p1"); got != "pending " {
				t.Errorf("before Slack answers: outcome %q, want pending", got)
			}
			runOn(app, msgs)
			want := runCall{"T1", "C1", "1.0", "/remind", "me in 5 minutes"}
			if len(*runs) != 1 || (*runs)[0] != want {
				t.Errorf("runs %+v, want [%+v]", *runs, want)
			}
			if got := pageOutcomeOf(t, pageURL, "p1"); got != c.outcome {
				t.Errorf("outcome %q, want %q", got, c.outcome)
			}
			if got := app.threadCompose.Value(); got != c.box {
				t.Errorf("slk's box holds %q, want %q", got, c.box)
			}
			if after := commandTerminalOf(app); after != before {
				t.Errorf("the terminal moved: %+v, was %+v", after, before)
			}
		})
	}
}

// A built-in runs slk's own code (/away sets presence, as the terminal's
// does); one slk does not do is refused with slk's reason, and slk's box
// holds the text again.
func TestPageSlash_RunsSlksBuiltins(t *testing.T) {
	app, runs, statuses, pageURL := slashPage(t, nil)
	before := commandTerminalOf(app)
	runOn(app, pageAct(t, app, reply("/away")))
	if len(*statuses) != 1 || (*statuses)[0].action != core.PresenceSetAway || len(*runs) != 0 {
		t.Errorf("statuses %+v, runs %+v; want presence set away and nothing sent to Slack", *statuses, *runs)
	}
	if got := pageOutcomeOf(t, pageURL, "p1"); got != "done " || app.threadCompose.Value() != "" {
		t.Errorf("/away: outcome %q, box %q", got, app.threadCompose.Value())
	}

	act := reply("/leave")
	act.ID = "p2"
	runOn(app, pageAct(t, app, act))
	if got := pageOutcomeOf(t, pageURL, "p2"); got != "refused /leave isn't supported in slk yet." {
		t.Errorf("/leave: outcome %q", got)
	}
	if got := app.threadCompose.Value(); got != "/leave" || len(*runs) != 0 {
		t.Errorf("/leave: box %q, runs %+v; want the text back and nothing run", got, *runs)
	}
	if after := commandTerminalOf(app); after != before {
		t.Errorf("the terminal moved: %+v, was %+v", after, before)
	}
}

// slashChannelPage is channelApp with slk's channels to open.
func slashChannelPage(t *testing.T) (*App, string) {
	t.Helper()
	noToastTimers(t)
	app, _, pageURL := channelApp(t, nil)
	app.channelFinder.SetItems([]core.ChannelFinderItem{
		{ID: "C1", Name: "general", Type: "channel", Joined: true},
		{ID: "C2", Name: "random", Type: "channel", Joined: true},
	})
	app.SetChannelService(core.NewChannelService(core.ChannelServiceFuncs{
		SearchRemote: func(string) []core.ChannelFinderItem { return nil },
	}))
	return app, pageURL
}

// chanCommand is the page's send of text from the channel box.
func chanCommand(id, text string) gui.Action {
	act := chanSend(text)
	act.ID = id
	return act
}

// /open from the channel's box opens the channel as slk's /open does,
// keeping slk's focus where it was, as the page's own opening of a
// conversation does; a name slk finds nowhere fails with slk's reason;
// and while the terminal is writing, the page opens nothing.
func TestPageSlash_OpenKeepsSlksFocus(t *testing.T) {
	app, pageURL := slashChannelPage(t)
	app.focusedPanel = PanelSidebar
	runOn(app, pageAct(t, app, chanCommand("o1", "/open #random")))
	if app.activeChannelID != "C2" || app.focusedPanel != PanelSidebar || app.mode != ModeNormal {
		t.Errorf("active %s, focus %v, mode %v; want C2 open and focus kept", app.activeChannelID, app.focusedPanel, app.mode)
	}
	if got := pageOutcomeOf(t, pageURL, "o1"); got != "done " {
		t.Errorf("outcome %q, want done", got)
	}

	app.compose.SetDraftContext("T1", "C2", "")
	o2 := chanCommand("o2", "/open #nowhere")
	o2.ChannelID = "C2"
	runOn(app, pageAct(t, app, o2))
	if got := pageOutcomeOf(t, pageURL, "o2"); got != "failed No channel named #nowhere." {
		t.Errorf("a name found nowhere: outcome %q", got)
	}
	if got := app.compose.Value(); got != "/open #nowhere" {
		t.Errorf("slk's box holds %q, want the command back", got)
	}

	app.compose.SetValue("")
	app.SetMode(ModeInsert)
	o3 := chanCommand("o3", "/open #general")
	o3.ChannelID = "C2"
	runOn(app, pageAct(t, app, o3))
	if got := pageOutcomeOf(t, pageURL, "o3"); !strings.HasPrefix(got, "refused slk is writing") || app.activeChannelID != "C2" {
		t.Errorf("while the terminal writes: outcome %q, active %s", got, app.activeChannelID)
	}
}

// The command slk ran from the page's box is the one the Enter key runs
// from slk's box for the same text: the same name, arguments (mentions
// in wire form), conversation and thread.
func TestPageSlash_MatchesTheEnterKey(t *testing.T) {
	const typed = "/remind @Nadia to check #general"
	page, pageRuns, _, _ := slashPage(t, nil)
	runOn(page, pageAct(t, page, reply(typed)))

	key, keyRuns, _, _ := slashPage(t, nil)
	key.SetMode(ModeInsert)
	key.focusedPanel = PanelThread
	key.threadCompose.SetValue(typed)
	runOn(key, drainCmds(pressEnter(key)))
	if len(*pageRuns) != 1 || len(*keyRuns) != 1 || (*pageRuns)[0] != (*keyRuns)[0] {
		t.Errorf("page ran %+v, the Enter key %+v", *pageRuns, *keyRuns)
	}
	if page.threadCompose.Value() != key.threadCompose.Value() {
		t.Errorf("slk's box after: page %q, Enter key %q", page.threadCompose.Value(), key.threadCompose.Value())
	}
}
