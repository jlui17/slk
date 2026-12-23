package ui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
)

// modelRow is k's model row: its value, and its menu's labels in order.
func modelRow(app *App, k gui.SessionPanel) (string, string) {
	for _, r := range k.Options {
		if r.Option == "model" {
			var labels []string
			for _, c := range r.Choices {
				labels = append(labels, c.Label)
			}
			return r.Value, strings.Join(labels, ", ")
		}
	}
	return "", ""
}

// Before the host named any model the row and its menu read as the
// aliases alone; once it did (its about, as the options are read), each
// reads as the model Claude Code said it resolves to, and Default says
// which it means. What a start sends is the alias, as before.
func TestSessionModels_TheRowsReadAsClaudeCodesList(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	if value, menu := modelRow(app, prestartPanel(app, k)); value != "Opus" || menu != "Default, Opus, Sonnet, Haiku, Fable" {
		t.Errorf("with no list: %q, menu %q", value, menu)
	}

	app, fakes, _, k, pageURL = optionsApp(t)
	fakes.models = fixtureModels
	readOptions(t, app, pageURL, k)
	if value, menu := modelRow(app, prestartPanel(app, k)); value != "Opus 5.6" || menu != "Default · Fable 5.2, Opus 5.6, Sonnet 5.5, Haiku 5.5, Fable 5.2" {
		t.Errorf("with the host's list: %q, menu %q", value, menu)
	}
	if got := setOption(t, app, pageURL, "o1", k, "model", "default"); got != "done " {
		t.Fatalf("choosing default: %q", got)
	}
	if value, _ := modelRow(app, prestartPanel(app, k)); value != "Default · Fable 5.2" {
		t.Errorf("the choice reads %q", value)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.Contains(calls[0], " default/default/") {
		t.Errorf("the start sends the alias: %v", calls)
	}
	// A model's name is no name slk offers: it is refused as any other.
	for _, bad := range []string{"Opus 5.6", "claude-opus-5-6", "opus 5.6"} {
		if got := setOption(t, app, pageURL, "o2"+bad, k, "model", bad); got != "refused That is not a model slk offers, so nothing changed." {
			t.Errorf("%q: %q", bad, got)
		}
	}
}

// A session's models event replaces the list at once, whichever session
// it came from, and only what passes the check is kept.
func TestSessionModels_ASessionsListReplacesTheHosts(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	fakes.models = claudesession.ModelList{"opus": {ID: "claude-opus-5-5"}}
	readOptions(t, app, pageURL, k)
	if _, menu := modelRow(app, prestartPanel(app, k)); menu != "Default, Opus 5.5, Sonnet, Haiku, Fable" {
		t.Errorf("the host's older list: %q", menu)
	}
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: "T9/C9/9.000900", Seq: 1, Models: claudesession.ModelList{
		"opus": {ID: "claude-opus-5-6"}, "default": {ID: "claude-fable-5-2"}, "sonnet": {ID: "<script>alert(1)</script>"},
		"haiku": {ID: "claude-haiku-5-5 --dangerously-skip-permissions"}, "gpt": {ID: "claude-opus-5-6"}}}})
	if _, menu := modelRow(app, prestartPanel(app, k)); menu != "Default · Fable 5.2, Opus 5.6, Sonnet, Haiku, Fable" {
		t.Errorf("after another session's list: %q", menu)
	}
	app.Update(ClaudeWelcomeMsg{Welcome: claudesession.Welcome{Models: claudesession.ModelList{"fable": {ID: "claude-fable-5-2"}, "opus": {ID: "a b"}}}})
	if _, menu := modelRow(app, prestartPanel(app, k)); menu != "Default, Opus, Sonnet, Haiku, Fable 5.2" {
		t.Errorf("after a welcome's list: %q", menu)
	}
}

// While a session runs the row reads as the model its claude named, by
// that model's name; a word that is no id leaves the thread's choice.
func TestSessionModels_ARunningSessionReadsAsTheModelItSaid(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	fakes.models = fixtureModels
	readOptions(t, app, pageURL, k)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	key := sessionKey(k)
	value := func() string {
		v, _ := modelRow(app, app.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, pinClock))
		return v
	}
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: key, Seq: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Options: map[string]string{"model": "opus"}}}})
	if got := value(); got != "Opus 5.6" {
		t.Errorf("before claude's init: %q", got)
	}
	for said, want := range map[string]string{
		"claude-opus-5-5":              "Opus 5.5", // not what the alias means now: what this session runs on
		"claude-opus-4-8[1m]":          "Opus 4.8",
		"fake-model":                   "fake-model",
		"<img src=x onerror=alert(1)>": "Opus 5.6", // the thread's choice
	} {
		app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: key, Seq: 2, Options: map[string]string{"model": said}}})
		if got := value(); got != want {
			t.Errorf("claude said %q: the row reads %q, want %q", said, got, want)
		}
	}
}
