package ui

import (
	"fmt"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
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
// reads as the model Claude Code said it resolves to, and Default is the
// row of the model it runs. What a start sends is the alias, as before.
func TestSessionModels_TheRowsReadAsClaudeCodesList(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	if value, menu := modelRow(app, prestartPanel(app, k)); value != "Opus" || menu != "Default, Opus, Sonnet, Haiku, Fable" {
		t.Errorf("with no list: %q, menu %q", value, menu)
	}

	app, fakes, _, k, pageURL = optionsApp(t)
	fakes.models = fixtureModels
	readOptions(t, app, pageURL, k)
	if value, menu := modelRow(app, prestartPanel(app, k)); value != "Opus 5.6" || menu != "Opus 5.6, Sonnet 5.5, Haiku 5.5, Fable 5.2" {
		t.Errorf("with the host's list: %q, menu %q", value, menu)
	}
	if got := setOption(t, app, pageURL, "o1", k, "model", "default"); got != "done " {
		t.Fatalf("choosing default: %q", got)
	}
	if value, _ := modelRow(app, prestartPanel(app, k)); value != "Fable 5.2" {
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
	if _, menu := modelRow(app, prestartPanel(app, k)); menu != "Fable 5.2, Opus 5.6, Sonnet, Haiku, Fable" {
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

// menuNames is a row's menu as "name=Label" in order, the chosen one with a
// star.
func menuNames(r gui.SessionOptionRow) string {
	var items []string
	for _, c := range r.Choices {
		item := c.Name + "=" + c.Label
		if c.Chosen {
			item += "*"
		}
		items = append(items, item)
	}
	return strings.Join(items, ", ")
}

// Default is no model: once slk knows the model a session with none
// named runs, the menu has one row per model and that model's row sends
// "default"; a row of its own only while that model is none of the
// aliases', or not known.
func TestSessionModels_DefaultIsNoRowOfItsOwn(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	fakes.models = fixtureModels
	readOptions(t, app, pageURL, k)
	if got := menuNames(rowOf(app, k)["model"]); got != "opus=Opus 5.6*, sonnet=Sonnet 5.5, haiku=Haiku 5.5, default=Fable 5.2" {
		t.Errorf("Default is Fable's model: %q", got)
	}
	if got := setOption(t, app, pageURL, "o1", k, "model", "default"); got != "done " {
		t.Fatalf("choosing default: %q", got)
	}
	row := rowOf(app, k)["model"]
	if got := menuNames(row); row.Value != "Fable 5.2" || got != "opus=Opus 5.6, sonnet=Sonnet 5.5, haiku=Haiku 5.5, default=Fable 5.2*" {
		t.Errorf("with none named: the chip says %q, menu %q", row.Value, got)
	}
	// The alias itself, named in config.toml or kept from before, is the same row.
	if got := setOption(t, app, pageURL, "o2", k, "model", "fable"); got != "done " {
		t.Fatalf("choosing fable: %q", got)
	}
	if got := menuNames(rowOf(app, k)["model"]); got != "opus=Opus 5.6, sonnet=Sonnet 5.5, haiku=Haiku 5.5, default=Fable 5.2*" {
		t.Errorf("with the alias named: %q", got)
	}
	// Default's model is none of the aliases': a row of its own, by the model's name.
	app.modelsListed(claudesession.ModelList{"default": {ID: "claude-opus-5-5"}, "opus": {ID: "claude-opus-5-6"}, "fable": {ID: "claude-fable-5-2"}})
	if got := menuNames(rowOf(app, k)["model"]); got != "default=Opus 5.5, opus=Opus 5.6, sonnet=Sonnet, haiku=Haiku, fable=Fable 5.2*" {
		t.Errorf("Default is a model of its own: %q", got)
	}
	// Not known: the row Default stays.
	app.modelsListed(claudesession.ModelList{"opus": {ID: "claude-opus-5-6"}})
	if got := menuNames(rowOf(app, k)["model"]); got != "default=Default, opus=Opus 5.6, sonnet=Sonnet, haiku=Haiku, fable=Fable*" {
		t.Errorf("Default's model is not known: %q", got)
	}
}

// The effort has no row Default once slk knows the level the row's model
// runs at with none named: that level's row sends "default", has the
// check while none is named, and the chip says the level. For a model
// with no level known, the row Default stays and the chip names none.
func TestSessionModels_TheDefaultEffortIsALevel(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	fakes.models = claudesession.ModelList{"default": {ID: "claude-fable-5-2", Effort: "high"}, "opus": {ID: "claude-opus-5-6", Effort: "medium"},
		"sonnet": {ID: "claude-sonnet-5-5"}, "fable": {ID: "claude-fable-5-2", Effort: "high"}}
	readOptions(t, app, pageURL, k)
	effort := func() (gui.SessionOptionRow, string) {
		r := rowOf(app, k)["effort"]
		return r, menuNames(r)
	}
	// The thread's model is Opus: its level is Medium.
	if r, menu := effort(); !r.Said || r.Value != "Medium" || menu != "low=Low, default=Medium*, high=High, xhigh=Extra high, max=Max" {
		t.Errorf("Opus with none named: said %v %q, menu %q", r.Said, r.Value, menu)
	}
	if got := setOption(t, app, pageURL, "o1", k, "effort", "xhigh"); got != "done " {
		t.Fatalf("choosing xhigh: %q", got)
	}
	if r, menu := effort(); r.Value != "Extra high" || menu != "low=Low, default=Medium, high=High, xhigh=Extra high*, max=Max" {
		t.Errorf("Opus at Extra high: %q, menu %q", r.Value, menu)
	}
	// The level named outright is the same row as none named.
	if got := setOption(t, app, pageURL, "o2", k, "effort", "medium"); got != "done " {
		t.Fatalf("choosing medium: %q", got)
	}
	if r, menu := effort(); r.Value != "Medium" || menu != "low=Low, default=Medium*, high=High, xhigh=Extra high, max=Max" {
		t.Errorf("Opus at Medium, named: %q, menu %q", r.Value, menu)
	}
	// Another model, another level: the row follows the thread's model.
	setOption(t, app, pageURL, "o3", k, "effort", "default")
	setOption(t, app, pageURL, "o4", k, "model", "default")
	if r, menu := effort(); r.Value != "High" || menu != "low=Low, medium=Medium, default=High*, xhigh=Extra high, max=Max" {
		t.Errorf("Default's model with none named: %q, menu %q", r.Value, menu)
	}
	// A model no session ran with none named: the row Default, and no level on the chip.
	setOption(t, app, pageURL, "o5", k, "model", "sonnet")
	if r, menu := effort(); r.Said || menu != "default=Default*, low=Low, medium=Medium, high=High, xhigh=Extra high, max=Max" {
		t.Errorf("Sonnet, level not known: said %v %q, menu %q", r.Said, r.Value, menu)
	}
	// A level that is no name of slk's is no level: read as not known.
	app.modelsListed(claudesession.ModelList{"sonnet": {ID: "claude-sonnet-5-5", Effort: "<b>max</b>"}})
	if r, menu := effort(); r.Said || !strings.HasPrefix(menu, "default=Default*") {
		t.Errorf("a level slk does not offer: said %v, menu %q", r.Said, menu)
	}
}

// The level with Default beside it sends "default" for a session that
// runs too, and "default" is what slk keeps for the thread: its later
// sessions start with no level named, whatever level the row showed.
// (Which level claude is told then is the claude host's to say: host.py's
// set_option and its tests.)
func TestSessionModels_TheDefaultLevelOfARunningSessionSendsDefault(t *testing.T) {
	// started is a session started with the thread's choice of level.
	started := func(level string) (*App, *followFakes, pinned.Key, string) {
		app, fakes, _, k, pageURL := optionsApp(t)
		fakes.models = claudesession.ModelList{"default": {ID: "claude-fable-5-2", Effort: "high"}, "opus": {ID: "claude-opus-5-6", Effort: "medium"}}
		readOptions(t, app, pageURL, k)
		if got := setOption(t, app, pageURL, "o1", k, "effort", level); got != "done " {
			t.Fatalf("choosing %s: %q", level, got)
		}
		followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
		app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: sessionKey(k), Seq: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Options: map[string]string{"model": "opus", "effort": level}}}})
		return app, fakes, k, pageURL
	}
	// row is the effort's row of the running session: what the chip says, then the menu.
	row := func(app *App, k pinned.Key) string {
		v := app.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, pinClock)
		for _, r := range v.Options {
			if r.Option == "effort" {
				return r.Value + ": " + menuNames(r)
			}
		}
		return ""
	}
	// Started at High: the check is on High, and Medium's row sends default.
	app, _, k, _ := started("high")
	if got, want := row(app, k), "High: low=Low, default=Medium, high=High*, xhigh=Extra high, max=Max"; got != want {
		t.Errorf("a session started at High:\n got %q\nwant %q", got, want)
	}
	// Started with none named: the check is on the model's level, which sends default.
	app, fakes, k, pageURL := started("default")
	if got, want := row(app, k), "Medium: low=Low, default=Medium*, high=High, xhigh=Extra high, max=Max"; got != want {
		t.Errorf("a session with no level named:\n got %q\nwant %q", got, want)
	}
	// He picks Low, then the row that says Medium Default: the host is
	// asked for default, and the thread keeps default, not medium.
	for i, name := range []string{"low", "default"} {
		if got := setOption(t, app, pageURL, fmt.Sprintf("s%d", i), k, "effort", name); got != "done " {
			t.Fatalf("setting %s while it runs: %q", name, got)
		}
	}
	calls := hostCalls(fakes)
	if last := calls[len(calls)-1]; !strings.Contains(last, "effort") || !strings.Contains(last, "default") {
		t.Errorf("the host was asked %q for the row with Default beside it", last)
	}
	if got := app.follows.choiceOf(k).Effort; got != "default" {
		t.Errorf("the thread keeps effort %q after the row with Default beside it: its next session would start with that level named", got)
	}
}
