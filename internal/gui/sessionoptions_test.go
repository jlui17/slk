package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Before a thread's first session the panel says none runs; while slk
// reads the thread's options it offers no Start; then the row and Start.
func TestRenderSessionPrestart(t *testing.T) {
	v := SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000100", Prestart: true, Loading: true, Folder: "/src/kiosk"}
	got := renderSessionPanel(v)
	for _, w := range []string{`data-prestart="true"`, `data-state=""`, ">No session yet</span>", "Reading this thread", "/src/kiosk"} {
		if !strings.Contains(got, w) {
			t.Errorf("loading: no %s in\n%s", w, got)
		}
	}
	if strings.Contains(got, ActionStartSession) || strings.Contains(got, "sp-opts") {
		t.Errorf("loading offers Start or the row:\n%s", got)
	}
	v.Loading = false
	v.OptionsNext = true
	v.Options = []SessionOptionRow{{Option: "where", Noun: "Where", Key: "W", Value: "In a new worktree", Choices: []SessionOptionChoice{{Name: "folder", Label: "In the folder"}, {Name: "worktree", Label: "In a new worktree", Chosen: true}}}}
	got = renderSessionPanel(v)
	for _, w := range []string{`<p class="sp-why"><span><b>No session yet.</b></span></p>`, `data-action="` + ActionStartSession + `" data-key="session">Start<kbd>s</kbd></button>`, `<span class="sp-on">Where</span> <b>In a new worktree</b>`, `data-action="panel"`} {
		if !strings.Contains(got, w) {
			t.Errorf("read: no %s in\n%s", w, got)
		}
	}
}

// An option that is in another's (the effort in the model's) gets no
// button: the other's title names it, its button says it after its own
// value when it is Said, and its choices follow as a list of that menu.
func TestSessionOptionsHTML_AnOptionInAnothersButton(t *testing.T) {
	model := SessionOptionRow{Option: "model", Noun: "Model", Key: "m", Value: "Opus 5.6", Choices: []SessionOptionChoice{{Name: "opus", Label: "Opus 5.6", Chosen: true}}}
	effort := SessionOptionRow{Option: "effort", Noun: "Effort", Value: "<High>", In: "model", Said: true, Choices: []SessionOptionChoice{{Name: "high", Label: "High", Chosen: true}}}
	got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort}})
	for _, w := range []string{
		`title="Model and effort (m)"><span class="sp-on">Model</span> <b>Opus 5.6</b> <span class="sp-also" data-option="effort">&lt;High&gt;</span><kbd>m</kbd></button>`,
		`<div class="sp-optmenu" data-option="model" aria-label="Model" hidden>`,
		`<div class="sp-optmenu" data-option="effort" data-in="model" aria-label="Effort" hidden><button type="button" class="sp-oi" role="menuitemradio" data-option="effort" data-value="high" aria-checked="true">`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("no %s in\n%s", w, got)
		}
	}
	if strings.Contains(got, `class="sp-opt" data-option="effort"`) {
		t.Errorf("the effort has a button:\n%s", got)
	}
	effort.Said = false
	if got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort}}); strings.Contains(got, "sp-also") {
		t.Errorf("an effort not said is on the button:\n%s", got)
	}
}

// Chrome's menu says what On does, under its name, as Where's says what
// a new worktree is; Off says nothing more.
func TestSessionOptionsHTML_ChromeSaysWhatOnDoes(t *testing.T) {
	chrome := SessionOptionRow{Option: "chrome", Noun: "Chrome", Key: "b", Value: "On", Choices: []SessionOptionChoice{{Name: "on", Label: "On", Chosen: true}, {Name: "off", Label: "Off"}}}
	got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{chrome}})
	for _, w := range []string{
		`data-option="chrome" data-value="on" aria-checked="true"><span class="sp-oil">On</span><span class="sp-oin">Claude Code can use your browser for this session.</span></button>`,
		`data-option="chrome" data-value="off" aria-checked="false"><span class="sp-oil">Off</span></button>`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("no %s in\n%s", w, got)
		}
	}
}

// Fast mode is in the model's button and menu: the title names it, the
// button says "Fast" with its bolt only when it is on, the menu's item
// says what it costs, and a line the row has to say follows the buttons.
func TestSessionOptionsHTML_FastMode(t *testing.T) {
	model := SessionOptionRow{Option: "model", Noun: "Model", Key: "m", Value: "Fable 5.2", Choices: []SessionOptionChoice{{Name: "fable", Label: "Fable 5.2", Chosen: true}}}
	effort := SessionOptionRow{Option: "effort", Noun: "Effort", Value: "High", In: "model", Choices: []SessionOptionChoice{{Name: "high", Label: "High", Chosen: true}}}
	fast := SessionOptionRow{Option: "fast", Noun: "Speed", Value: "Fast", In: "model", Said: true, Choices: []SessionOptionChoice{{Name: "off", Label: "Standard"}, {Name: "on", Label: "Fast", Chosen: true}}}
	got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort, fast}})
	bolt := sessionOptionIcon("fast", "on")
	if bolt == "" || sessionOptionIcon("fast", "off") != "" || sessionOptionIcon("effort", "on") != "" {
		t.Fatalf("the bolt: on %q, off %q", bolt, sessionOptionIcon("fast", "off"))
	}
	for _, w := range []string{
		`title="Model, effort and speed (m)">`,
		`<b>Fable 5.2</b> <span class="sp-also" data-option="fast">` + bolt + `Fast</span><kbd>m</kbd></button>`,
		`<div class="sp-optmenu" data-option="fast" data-in="model" aria-label="Speed" hidden>`,
		`data-option="fast" data-value="off" aria-checked="false">`,
		`data-option="fast" data-value="on" aria-checked="true">`,
		`Faster answers, at a higher price per token.`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("no %s in\n%s", w, got)
		}
	}
	// Off, the button does not name it; the menu still offers it.
	fast.Said, fast.Choices[0].Chosen, fast.Choices[1].Chosen = false, true, false
	got = sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort, fast}})
	if strings.Contains(got, `class="sp-also"`) || !strings.Contains(got, `data-option="fast" data-value="on" aria-checked="false">`) {
		t.Errorf("fast off:\n%s", got)
	}
	// While a session runs it is said and not offered: no menu, no title.
	fast = SessionOptionRow{Option: "fast", Noun: "Speed", Value: "Fast paused", In: "model", Said: true}
	got = sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort, fast}})
	if !strings.Contains(got, `title="Model and effort (m)">`) || !strings.Contains(got, `data-option="fast">`+bolt+`Fast paused</span>`) || strings.Contains(got, `class="sp-optmenu" data-option="fast"`) {
		t.Errorf("fast while a session runs:\n%s", got)
	}
	// The row's line is escaped text in a status.
	got = sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model}, OptionsNote: "Fast mode is off: <Opus> has none."})
	if !strings.Contains(got, `<span class="sp-onote" role="status">Fast mode is off: &lt;Opus&gt; has none.</span>`) {
		t.Errorf("the row's line:\n%s", got)
	}
}

// What a running session cannot change has no key cap, and the row says
// "set at start" once, after the first of them; the speed is then one row
// of the model's menu that cannot be chosen. A row that cannot change for
// another reason (its Note) keeps its cap and says no "set at start".
func TestSessionOptionsHTML_WhatARunningSessionCannotChange(t *testing.T) {
	model := SessionOptionRow{Option: "model", Noun: "Model", Key: "m", Value: "Fable 5.2", Choices: []SessionOptionChoice{{Name: "fable", Label: "Fable 5.2", Chosen: true}}}
	fast := SessionOptionRow{Option: "fast", Noun: "Speed", Value: "Fast", In: "model", Said: true, Fixed: true}
	where := SessionOptionRow{Option: "where", Noun: "Where", Key: "W", Value: "In the folder", Fixed: true}
	chrome := SessionOptionRow{Option: "chrome", Noun: "Chrome", Key: "b", Value: "On", Fixed: true}
	got := sessionOptionsHTML(SessionPanel{Running: true, Options: []SessionOptionRow{model, fast, where, chrome}})
	bolt := sessionOptionIcon("fast", "on")
	for _, w := range []string{
		`title="Model (m)">`,
		`<div class="sp-optmenu" data-option="fast" data-in="model" aria-label="Speed" hidden><p class="sp-oset" data-option="fast"><span class="sp-oil"><span class="sp-ois">` + bolt + `</span>Fast</span><span class="sp-fix">set at start</span></p></div>`,
		`data-fixed="true" title="Where is set at start"><span class="sp-on">Where</span> <b>In the folder</b></button><span class="sp-fix">set at start</span>`,
		`data-fixed="true" title="Chrome is set at start"><span class="sp-on">Chrome</span> <b>On</b></button></span></div>`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("no %s in\n%s", w, got)
		}
	}
	if n := strings.Count(got, "set at start</span>"); n != 2 || strings.Contains(got, "<kbd>W</kbd>") || strings.Contains(got, "<kbd>b</kbd>") {
		t.Errorf("\"set at start\" %d times, or a key cap on a fixed row:\n%s", n, got)
	}
	// At standard speed the row has an empty slot where the bolt goes.
	fast.Value, fast.Said = "Standard", false
	got = sessionOptionsHTML(SessionPanel{Running: true, Options: []SessionOptionRow{model, fast}})
	if !strings.Contains(got, `<span class="sp-ois"></span>Standard</span><span class="sp-fix">set at start</span>`) || strings.Contains(got, "sp-also") {
		t.Errorf("standard speed while a session runs:\n%s", got)
	}
	// A speed whose value needs a word says it under the value.
	fast.Value, fast.Said, fast.Note = "Fast pending", true, "Claude Code has not confirmed it yet."
	got = sessionOptionsHTML(SessionPanel{Running: true, Options: []SessionOptionRow{model, fast}})
	if !strings.Contains(got, `</span>Fast pending</span><span class="sp-fix">set at start</span><span class="sp-oin">Claude Code has not confirmed it yet.</span></p></div>`) {
		t.Errorf("a speed with a note while a session runs:\n%s", got)
	}
	chrome.Note = "Claude in Chrome's extension is not set up on this Mac"
	got = sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, chrome}})
	if !strings.Contains(got, `title="Claude in Chrome&#39;s extension is not set up on this Mac (b)"><span class="sp-on">Chrome</span> <b>On</b><kbd>b</kbd></button>`) || strings.Contains(got, "set at start") {
		t.Errorf("a row with a note:\n%s", got)
	}
}

// Bypass permissions has the warning triangle wherever it is named: on
// the Mode button before the value, and on its row of the menu, in a
// slot every row of that list has. The panel says the warning once:
// before Start with the triangle, beside the mode of a running session
// without (the button has it), and on a stopped session's card in a line
// of its own above the buttons, which says so when Continue alone runs
// in it.
func TestSessionOptionsHTML_BypassPermissions(t *testing.T) {
	tri := sessionOptionIcon("mode", "bypassPermissions")
	if tri == "" || sessionOptionIcon("mode", "auto") != "" {
		t.Fatalf("the triangle: %q, on Auto %q", tri, sessionOptionIcon("mode", "auto"))
	}
	panel := func(v SessionPanel) string {
		v.TeamID, v.ChannelID, v.ThreadTS, v.Folder = "T1", "C1", "1.000100", "/src/kiosk"
		if !v.Prestart {
			v.Word = pinned.SessionWord(pinned.Session{State: map[bool]pinned.SessionState{true: pinned.StateFollowing, false: pinned.StateStopped}[v.Running]}, time.Time{})
		}
		return renderSessionPanel(v)
	}
	mode := SessionOptionRow{Option: "mode", Noun: "Mode", Key: "p", Value: "Bypass permissions", Warn: true, Choices: []SessionOptionChoice{
		{Name: "auto", Label: "Auto"}, {Name: "bypassPermissions", Label: "Bypass permissions", Chosen: true, Warn: true}}}
	button := `<span class="sp-on">Mode</span> <span class="sp-mark">` + tri + `</span><b>Bypass permissions</b><kbd>p</kbd></button>`
	menu := `aria-checked="false"><span class="sp-oil"><span class="sp-ois"></span>Auto</span></button>` +
		`<button type="button" class="sp-oi" role="menuitemradio" data-option="mode" data-value="bypassPermissions" aria-checked="true"><span class="sp-oil"><span class="sp-ois">` + tri + `</span>Bypass permissions</span><span class="sp-oin">Claude Code acts without asking.</span></button>`
	for name, c := range map[string]struct {
		v    SessionPanel
		want string
	}{
		"before Start": {SessionPanel{Prestart: true, OptionsNext: true}, `<div class="sp-press"><span class="sp-warn">` + tri + `Claude Code acts without asking.</span><div class="sp-acts">`},
		"running":      {SessionPanel{Running: true}, `</div><span class="sp-warn">Claude Code acts without asking.</span></span>`},
		"stopped": {SessionPanel{OptionsNext: true, Stopped: &SessionStopped{Why: "Stopped by you.", Continue: true}},
			`<div class="sp-stopped"><p class="sp-warn sp-warnline">` + tri + `<span><span>Claude Code acts without asking.</span></span></p><p class="sp-why">`},
	} {
		c.v.Options = []SessionOptionRow{mode}
		got := panel(c.v)
		for _, w := range []string{button, menu, c.want} {
			if !strings.Contains(got, w) {
				t.Errorf("%s: no %s in\n%s", name, w, got)
			}
		}
		if n := strings.Count(got, `class="sp-warn`); n != 1 {
			t.Errorf("%s: the warning shows %d times:\n%s", name, n, got)
		}
	}
	// The session ran in it and the row shows another mode: Continue's
	// line, and no mark.
	mode.Value, mode.Warn = "Auto", false
	got := panel(SessionPanel{OptionsNext: true, Choice: "opus/default/auto/folder/off", Continues: "opus/default/bypassPermissions/folder/off",
		Options: []SessionOptionRow{mode}, Stopped: &SessionStopped{Why: "Stopped by you.", Continue: true, ContinueBypass: true}})
	for _, w := range []string{
		`data-choice="opus/default/auto/folder/off" data-continues="opus/default/bypassPermissions/folder/off"`,
		`<div class="sp-stopped"><p class="sp-warn sp-warnline">` + tri + `<span><span>Continue resumes it in Bypass permissions:</span> <span>Claude Code acts without asking.</span></span></p><p class="sp-why">`,
		`</b></span></p><div class="sp-acts"><button type="button" class="sp-btn" data-action="start-session"`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("Continue alone in it: no %s in\n%s", w, got)
		}
	}
	if strings.Contains(got, "sp-mark") || strings.Count(got, `class="sp-warn`) != 1 {
		t.Errorf("Continue alone in it:\n%s", got)
	}
}
