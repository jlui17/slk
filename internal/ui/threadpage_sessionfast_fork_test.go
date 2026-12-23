package ui

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// fastApp is optionsApp once the host listed Claude Code's models (Fable
// with fast mode, Opus without) and the thread's options are read; the
// thread's model is [claude_code]'s, opus.
func fastApp(t *testing.T) (*App, *followFakes, *fakeOptionsStore, pinned.Key, string) {
	t.Helper()
	app, fakes, store, k, pageURL := optionsApp(t)
	fakes.models = fixtureModels
	readOptions(t, app, pageURL, k)
	return app, fakes, store, k, pageURL
}

// speedRow is the panel's row of the speed, nil when it has none.
func speedRow(v gui.SessionPanel) *gui.SessionOptionRow {
	for _, r := range v.Options {
		if r.Option == "fast" {
			return &r
		}
	}
	return nil
}

// Fast mode is offered only for a model Claude Code lists with it, is
// off until the reader turns it on, and a start then carries it; a name
// slk does not offer, or fast mode for a model without it, is refused.
func TestSessionFast_OfferedOnlyForAModelClaudeCodeListsWithIt(t *testing.T) {
	app, fakes, store, k, pageURL := fastApp(t)
	if r := speedRow(prestartPanel(app, k)); r != nil {
		t.Errorf("Opus 5.6 has a speed row: %+v", r)
	}
	if got := setOption(t, app, pageURL, "o1", k, "fast", "on"); got != "refused Claude Code lists no fast mode for this model, so nothing changed." {
		t.Errorf("fast on Opus 5.6: %q", got)
	}
	if got := setOption(t, app, pageURL, "o2", k, "model", "fable"); got != "done " {
		t.Fatalf("choosing fable: %q", got)
	}
	r := speedRow(prestartPanel(app, k))
	if r == nil || r.In != "model" || r.Key != "" || r.Said || len(r.Choices) != 2 || r.Choices[0] != (gui.SessionOptionChoice{Name: "off", Label: "Standard", Chosen: true}) || r.Choices[1] != (gui.SessionOptionChoice{Name: "on", Label: "Fast"}) {
		t.Fatalf("Fable 5.2's speed row: %+v", r)
	}
	for _, bad := range []string{"yes", "true", "On", "on --dangerously-skip-permissions", ""} {
		if got := setOption(t, app, pageURL, "bad"+bad, k, "fast", bad); got != "refused That is not a speed slk offers, so nothing changed." {
			t.Errorf("%q: %q", bad, got)
		}
	}
	if got := setOption(t, app, pageURL, "o3", k, "fast", "on"); got != "done " {
		t.Fatalf("fast on: %q", got)
	}
	v := prestartPanel(app, k)
	if r := speedRow(v); r == nil || !r.Said || r.Value != "Fast" || !r.Choices[1].Chosen || !strings.HasSuffix(v.Choice, "/fast") {
		t.Errorf("with fast on: %+v, choice %q", r, v.Choice)
	}
	if o := store.rows[sessionKey(k)]; o.Fast != "on" || o.Model != "fable" {
		t.Errorf("kept %+v", o)
	}
	// A start that names the row without fast is not what the row shows.
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f0", k, `"shown":"`+strings.TrimSuffix(v.Choice, "/fast")+`"`); got != "refused "+startChanged {
		t.Errorf("a start naming the row at standard speed: %q", got)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.Contains(calls[0], " fable/default/") || !strings.HasSuffix(calls[0], " fast") {
		t.Errorf("the start: %v", calls)
	}
	// While it runs the speed is set.
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: sessionKey(k), Seq: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Options: map[string]string{"model": "fable", "fast": "on"}}}})
	if got := setOption(t, app, pageURL, "o4", k, "fast", "off"); got != "refused Speed is set when a session starts: stop this one, choose, then start a new one." {
		t.Errorf("fast off while it runs: %q", got)
	}
}

// With no list from Claude Code slk offers no fast mode at all.
func TestSessionFast_NotOfferedBeforeClaudeCodeListedItsModels(t *testing.T) {
	app, _, _, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	if r := speedRow(prestartPanel(app, k)); r != nil {
		t.Errorf("a speed row with no list: %+v", r)
	}
	if got := setOption(t, app, pageURL, "o1", k, "fast", "on"); got != "refused Claude Code lists no fast mode for this model, so nothing changed." {
		t.Errorf("fast on with no list: %q", got)
	}
}

// Choosing a model Claude Code lists without fast mode turns it off, in
// what slk keeps too, and the row says so until the next choice; the
// start is at standard speed.
func TestSessionFast_AModelWithoutItTurnsItOffAndTheRowSaysSo(t *testing.T) {
	app, fakes, store, k, pageURL := fastApp(t)
	setOption(t, app, pageURL, "o1", k, "model", "fable")
	setOption(t, app, pageURL, "o2", k, "fast", "on")
	if got := setOption(t, app, pageURL, "o3", k, "model", "opus"); got != "done " {
		t.Fatalf("choosing opus: %q", got)
	}
	if o := store.rows[sessionKey(k)]; o.Fast != "off" || o.Model != "opus" {
		t.Errorf("kept %+v", o)
	}
	v := prestartPanel(app, k)
	if v.OptionsNote != "Fast mode is off: Opus 5.6 has none." || speedRow(v) != nil || strings.HasSuffix(v.Choice, "/fast") || app.follows.choiceOf(k).Fast != "off" {
		t.Errorf("after opus: note %q, choice %q, row %+v", v.OptionsNote, v.Choice, speedRow(v))
	}
	// Back on a model with it, fast mode stays off: the reader turns it on.
	setOption(t, app, pageURL, "o4", k, "model", "fable")
	v = prestartPanel(app, k)
	if r := speedRow(v); v.OptionsNote != "" || r == nil || r.Said {
		t.Errorf("back on fable: note %q, row %+v", v.OptionsNote, r)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || strings.Contains(calls[0], " fast") {
		t.Errorf("the start: %v", calls)
	}
}

// The thread keeps fast mode on while Claude Code's list stops naming
// its model with it: the row shows none, and a start is at standard
// speed.
func TestSessionFast_AListWithoutItStartsAtStandardSpeed(t *testing.T) {
	app, fakes, _, k, pageURL := fastApp(t)
	setOption(t, app, pageURL, "o1", k, "model", "fable")
	setOption(t, app, pageURL, "o2", k, "fast", "on")
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: "T9/C9/9.000900", Seq: 1, Models: claudesession.ModelList{"fable": {ID: "claude-fable-5-3"}}}})
	if v := prestartPanel(app, k); speedRow(v) != nil || strings.HasSuffix(v.Choice, "/fast") {
		t.Errorf("row %+v, choice %q", speedRow(v), v.Choice)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || strings.Contains(calls[0], " fast") {
		t.Errorf("the start: %v", calls)
	}
}

// While a session runs the row says what claude said of fast mode, asked
// for or not, and offers no choice. At standard speed it is in the menu
// alone ("Standard"), and only for a model Claude Code lists with fast
// mode.
func TestSessionFast_ARunningSessionSaysWhatClaudeSaid(t *testing.T) {
	answer := func(state string) claudesession.Event {
		b, _ := json.Marshal(map[string]any{"type": "control_response", "response": map[string]any{"subtype": "success", "response": map[string]any{"fast_mode_state": state}}})
		return claudesession.Event{Key: "k", Line: b}
	}
	for _, c := range []struct {
		model, asked, said, want string
	}{
		{"fable", "on", "", "Fast pending"}, {"fable", "on", "on", "Fast"}, {"fable", "on", "cooldown", "Fast paused"}, {"fable", "on", "off", "Fast unavailable"},
		{"fable", "on", "<b>on</b>", "Fast pending"}, {"fable", "off", "on", "Fast"}, {"fable", "", "cooldown", "Fast paused"},
		{"fable", "off", "off", "Standard"}, {"fable", "off", "", "Standard"}, {"claude-fable-5-2", "off", "", "Standard"},
		{"sonnet", "off", "off", ""}, {"sonnet", "off", "", ""}, {"sonnet", "off", "on", "Fast"}, {"sonnet", "on", "off", ""},
	} {
		tr := claudesession.NewTranscript("k", "/src/kiosk", "", pinClock)
		tr.Apply(claudesession.Event{Key: "k", Started: &claudesession.Started{Folder: "/src/kiosk", Options: map[string]string{"model": c.model, "fast": c.asked}}}, pinClock)
		if c.said != "" {
			tr.Apply(answer(c.said), pinClock)
		}
		r, shows := fastRow(gui.SessionOptionRow{Option: "fast", Noun: "Speed"}, true, tr, claudesession.Options{Model: "fable", Fast: "on"}, fixtureModels)
		if got := map[bool]string{true: r.Value}[shows]; got != c.want || len(r.Choices) != 0 || (shows && (!r.Fixed || r.Said != (c.want != "Standard") || r.In != "model")) {
			t.Errorf("%s asked %q, claude said %q: %q (%+v), want %q", c.model, c.asked, c.said, got, r, c.want)
		}
	}
	// A session that runs fast is set to a model without fast mode: the
	// next turn's init names the model and says off, and the row stops
	// saying Fast.
	tr := claudesession.NewTranscript("k", "/src/kiosk", "", pinClock)
	tr.Apply(claudesession.Event{Key: "k", Started: &claudesession.Started{Folder: "/src/kiosk", Options: map[string]string{"model": "fable", "fast": "on"}}}, pinClock)
	tr.Apply(answer("on"), pinClock)
	if r, shows := fastRow(gui.SessionOptionRow{Option: "fast", Noun: "Speed"}, true, tr, claudesession.Options{Model: "fable", Fast: "on"}, fixtureModels); !shows || r.Value != "Fast" {
		t.Fatalf("the fast session: %+v %v", r, shows)
	}
	tr.Apply(claudesession.Event{Key: "k", Line: json.RawMessage(`{"type":"system","subtype":"init","model":"claude-opus-5-6","permissionMode":"auto","fast_mode_state":"off"}`)}, pinClock)
	if r, shows := fastRow(gui.SessionOptionRow{Option: "fast", Noun: "Speed"}, true, tr, claudesession.Options{Model: "fable", Fast: "on"}, fixtureModels); shows {
		t.Errorf("set to Opus 5.6, which has no fast mode, and claude says off: the row still says %q", r.Value)
	}
}

// Continue resumes with the speed the stopped session's row shows: fast
// when its record says so and Claude Code still lists its model with
// it, else standard, with a line saying so.
func TestSessionFast_ContinueResumesWithWhatTheRowShows(t *testing.T) {
	ran := claudesession.Options{Model: "fable", Effort: "high", Mode: "plan", Where: "folder", Chrome: "off", Fast: "on"}
	app, fakes, _, k, pageURL := restoredApp(t, pinned.StateFollowing, ran)
	app.modelsListed(fixtureModels)
	if got := app.follows.shownChoice(k).String(); got != "fable/high/plan/folder/off/fast" {
		t.Fatalf("the row shows %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
		t.Fatalf("continue: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasPrefix(calls[0], "resume ") || !strings.HasSuffix(calls[0], " fast") {
		t.Errorf("the resume: %v", calls)
	}

	app, fakes, _, k, pageURL = restoredApp(t, pinned.StateFollowing, ran)
	if got := app.follows.shownChoice(k).String(); got != "fable/high/plan/folder/off" {
		t.Fatalf("with no list the row shows %q", got)
	}
	followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || strings.Contains(calls[0], " fast") {
		t.Errorf("the resume with no list: %v", calls)
	}
	said := false
	for _, it := range app.followTranscript(k).Items {
		said = said || it.Text == "Its model has no fast mode now, so it continues at standard speed."
	}
	if !said {
		t.Errorf("the panel does not say it continues at standard speed: %+v", app.followTranscript(k).Items)
	}
}

// A speed, a model or an effort chosen while Slack's link is on its way
// is not ignored, as a mode is not
// (TestBypass_AChoiceWhileTheStartWaitsForSlacksLinkRefusesTheStart): the
// start goes out only if the row still shows every option the press
// named. So a session never starts fast after the reader turned that
// off, nor at standard speed, on another model or at another effort than
// the row says; and not fast when Claude Code's list, come in that wait,
// has taken fast mode from the model. Pressed again, it starts with what
// the row shows then.
func TestSessionFast_AChoiceWhileTheStartWaitsForSlacksLinkRefusesTheStart(t *testing.T) {
	noFast := claudesession.ModelList{"opus": {ID: "claude-opus-5-6"}, "fable": {ID: "claude-fable-5-2"}}
	for _, c := range []struct {
		name, fast string
		during     func(t *testing.T, app *App, pageURL string, k pinned.Key) string
		model      string // of the second start
		thenFast   bool
	}{
		{"fast turned off", "on", func(t *testing.T, app *App, pageURL string, k pinned.Key) string {
			return setOption(t, app, pageURL, "d", k, "fast", "off")
		}, " fable/default/", false},
		{"fast turned on", "off", func(t *testing.T, app *App, pageURL string, k pinned.Key) string {
			return setOption(t, app, pageURL, "d", k, "fast", "on")
		}, " fable/default/", true},
		{"a model without fast mode chosen", "on", func(t *testing.T, app *App, pageURL string, k pinned.Key) string {
			return setOption(t, app, pageURL, "d", k, "model", "opus")
		}, " opus/default/", false},
		{"another effort chosen", "on", func(t *testing.T, app *App, pageURL string, k pinned.Key) string {
			return setOption(t, app, pageURL, "d", k, "effort", "high")
		}, " fable/high/", true},
		{"Claude Code's list takes fast mode from the model", "on", func(_ *testing.T, app *App, _ string, _ pinned.Key) string {
			app.modelsListed(noFast)
			return "done "
		}, " fable/default/", false},
	} {
		app, fakes, _, k, pageURL := fastApp(t)
		setOption(t, app, pageURL, "o1", k, "model", "fable")
		if got := setOption(t, app, pageURL, "o2", k, "fast", c.fast); got != "done " {
			t.Fatalf("%s: fast %s: %q", c.name, c.fast, got)
		}
		fakes.mu.Lock()
		link := fakes.link
		during := ""
		fakes.link = func(ch, ts string) (string, error) {
			if during == "" { // before Slack answers
				during = c.during(t, app, pageURL, k)
			}
			return link(ch, ts)
		}
		fakes.mu.Unlock()
		got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
		if during != "done " || got != "failed "+startChanged || len(hostCalls(fakes)) != 0 {
			t.Errorf("%s: the change %q, the start %q, host %v", c.name, during, got, hostCalls(fakes))
		}
		if v := panelOf(app, k); v.Running || !v.Prestart {
			t.Errorf("%s: the panel after: running %v", c.name, v.Running)
		}
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != "done " {
			t.Fatalf("%s: the second start: %q", c.name, got)
		}
		if calls := hostCalls(fakes); len(calls) != 1 || !strings.Contains(calls[0], c.model) || strings.HasSuffix(calls[0], " fast") != c.thenFast {
			t.Errorf("%s: the second start: %v", c.name, calls)
		}
	}
}
