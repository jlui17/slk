package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Before a thread's first session the panel says none runs; while slk
// reads the thread's options it offers no Start; then the chips and Start.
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
	for _, w := range []string{`<p class="sp-why"><span><b>No session yet.</b></span></p>`, `data-action="` + ActionStartSession + `" data-key="session">Start<kbd>s</kbd></button>`, `aria-label="Where: In a new worktree"><span class="sp-on">Where</span> <b>In a new worktree</b>` + sessionIcon("opens", "sp-opens") + `</button>`, `data-action="panel"`} {
		if !strings.Contains(got, w) {
			t.Errorf("read: no %s in\n%s", w, got)
		}
	}
}

// An option that is in another's (the effort in the model's) gets no
// chip: the other's title names it, its chip says it after its own value
// when it is Said, and its choices follow as a list of that menu. A chip
// has its shape and no noun or key cap: those are in its title and label.
func TestSessionOptionsHTML_AnOptionInAnothersButton(t *testing.T) {
	model := SessionOptionRow{Option: "model", Noun: "Model", Key: "m", Value: "Opus 5.6", Choices: []SessionOptionChoice{{Name: "opus", Label: "Opus 5.6", Chosen: true}}}
	effort := SessionOptionRow{Option: "effort", Noun: "Effort", Value: "<High>", In: "model", Said: true, Choices: []SessionOptionChoice{{Name: "high", Label: "High", Chosen: true}}}
	got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort}})
	for _, w := range []string{
		`title="Model and effort (m)" aria-label="Model: Opus 5.6, &lt;High&gt;"><span class="sp-ico">` + pinnedIcon("claude", "") + `</span><b>Opus 5.6</b> <span class="sp-also" data-option="effort">&lt;High&gt;</span>` + sessionIcon("opens", "sp-opens") + `</button>`,
		`<div class="sp-optmenu" data-option="model" aria-label="Model" hidden>`,
		`<div class="sp-optmenu" data-option="effort" data-in="model" aria-label="Effort" hidden><button type="button" class="sp-oi" role="menuitemradio" data-option="effort" data-value="high" aria-checked="true">`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("no %s in\n%s", w, got)
		}
	}
	if strings.Contains(got, `class="sp-opt" data-option="effort"`) || strings.Contains(got, "<kbd>") || strings.Contains(got, "sp-on\"") {
		t.Errorf("the effort has a chip, or a chip a key cap or its noun:\n%s", got)
	}
	effort.Said = false
	if got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort}}); strings.Contains(got, "sp-also") {
		t.Errorf("an effort not said is on the button:\n%s", got)
	}
}

// Chrome's chip is the foot's, with its noun (its value is On or Off).
// Its menu says what On does, under its name, as Where's says what a new
// worktree is; Off says nothing more.
func TestSessionOptionsHTML_ChromeSaysWhatOnDoes(t *testing.T) {
	chrome := SessionOptionRow{Option: "chrome", Noun: "Chrome", Key: "b", Value: "On", Choices: []SessionOptionChoice{{Name: "on", Label: "On", Chosen: true}, {Name: "off", Label: "Off"}}}
	if got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{chrome}}); strings.Contains(got, "chrome") {
		t.Errorf("Chrome is in the box's row:\n%s", got)
	}
	got := sessionFootHTML(SessionPanel{Options: []SessionOptionRow{chrome}})
	for _, w := range []string{
		`aria-label="Chrome: On"><span class="sp-on">Chrome</span> <b>On</b>` + sessionIcon("opens", "sp-opens") + `</button>`,
		`data-option="chrome" data-value="on" aria-checked="true"><span class="sp-oil">On</span><span class="sp-oin">Claude Code can use your browser for this session.</span></button>`,
		`data-option="chrome" data-value="off" aria-checked="false"><span class="sp-oil">Off</span></button>`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("no %s in\n%s", w, got)
		}
	}
}

// A choice's tag (Default, on the model and the level a session with none
// named runs) is beside its name, not in it: the name's element holds the
// name alone, which is what the chip shows of a choice and what the
// picker's search reads. A choice with none has no tag element.
func TestSessionOptionsHTML_ATagIsBesideTheName(t *testing.T) {
	model := SessionOptionRow{Option: "model", Noun: "Model", Key: "m", Value: "Opus 5.6", Choices: []SessionOptionChoice{
		{Name: "opus", Label: "Opus 5.6", Chosen: true}, {Name: "default", Label: "Fable 5.2", Tag: "Default"}}}
	effort := SessionOptionRow{Option: "effort", Noun: "Effort", In: "model", Said: true, Value: "Medium", Choices: []SessionOptionChoice{
		{Name: "low", Label: "Low"}, {Name: "default", Label: "Medium", Tag: "<Default>", Chosen: true}}}
	got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort}})
	for _, w := range []string{
		`data-option="model" data-value="opus" aria-checked="true"><span class="sp-oil">Opus 5.6</span></button>`,
		`data-option="model" data-value="default" aria-checked="false"><span class="sp-oil">Fable 5.2</span><span class="sp-otag">Default</span></button>`,
		`data-option="effort" data-value="low" aria-checked="false"><span class="sp-oil">Low</span></button>`,
		`data-option="effort" data-value="default" aria-checked="true"><span class="sp-oil">Medium</span><span class="sp-otag">&lt;Default&gt;</span></button>`,
		`<b>Opus 5.6</b> <span class="sp-also" data-option="effort">Medium</span>`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("no %s in\n%s", w, got)
		}
	}
	if n := strings.Count(got, `class="sp-otag"`); n != 2 {
		t.Errorf("%d tags, want 2", n)
	}
}

// Fast mode is in the model's chip and menu: the title names it, the
// chip says "Fast" with its bolt only when it is on, the menu's list
// says what it costs in a line of its own after its two choices, and a
// line the row has to say comes first in the row. A model with no speed
// to choose has the speed's place all the same, which says so.
func TestSessionOptionsHTML_FastMode(t *testing.T) {
	model := SessionOptionRow{Option: "model", Noun: "Model", Key: "m", Value: "Fable 5.2", Choices: []SessionOptionChoice{{Name: "fable", Label: "Fable 5.2", Chosen: true}}}
	effort := SessionOptionRow{Option: "effort", Noun: "Effort", Value: "High", In: "model", Choices: []SessionOptionChoice{{Name: "high", Label: "High", Chosen: true}}}
	fast := SessionOptionRow{Option: "fast", Noun: "Speed", Value: "Fast", In: "model", Said: true, Choices: []SessionOptionChoice{{Name: "off", Label: "Standard"}, {Name: "on", Label: "Fast", Chosen: true}}}
	got := sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort, fast}})
	bolt, opens := sessionOptionIcon("fast", "on"), sessionIcon("opens", "sp-opens")
	if bolt == "" || sessionOptionIcon("fast", "off") != "" || sessionOptionIcon("effort", "on") != "" {
		t.Fatalf("the bolt: on %q, off %q", bolt, sessionOptionIcon("fast", "off"))
	}
	for _, w := range []string{
		`title="Model, effort and speed (m)" aria-label="Model: Fable 5.2, Fast">`,
		`<b>Fable 5.2</b> <span class="sp-also" data-option="fast">` + bolt + `Fast</span>` + opens + `</button>`,
		`<div class="sp-optmenu" data-option="fast" data-in="model" aria-label="Speed" hidden>`,
		`data-option="fast" data-value="off" aria-checked="false">`,
		`data-option="fast" data-value="on" aria-checked="true">`,
		`aria-checked="true"><span class="sp-oil"><span class="sp-ois">` + bolt + `</span>Fast</span></button><p class="sp-oln">Faster answers, at a higher price.</p></div>`,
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
	// While a session runs it is said and not offered: no choice, no title.
	fast = SessionOptionRow{Option: "fast", Noun: "Speed", Value: "Fast paused", In: "model", Said: true, Fixed: true}
	got = sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort, fast}})
	if !strings.Contains(got, `title="Model and effort (m)" `) || !strings.Contains(got, `data-option="fast">`+bolt+`Fast paused</span>`) || strings.Contains(got, `data-option="fast" data-value=`) {
		t.Errorf("fast while a session runs:\n%s", got)
	}
	// A model with no speed to choose: the switch is there, drawn off
	// with Standard chosen, no item of the menu, and the line says why.
	got = sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model, effort}})
	if !strings.Contains(got, `<div class="sp-optmenu" data-option="fast" data-in="model" aria-label="Speed" hidden>`+
		`<span class="sp-ox" role="menuitemradio" aria-checked="true" aria-disabled="true"><span class="sp-oil">Standard</span></span>`+
		`<span class="sp-ox" role="menuitemradio" aria-checked="false" aria-disabled="true"><span class="sp-oil"><span class="sp-ois">`+bolt+`</span>Fast</span></span>`+
		`<p class="sp-oln">This model has no fast mode.</p></div>`) || strings.Contains(got, `data-option="fast" data-value=`) {
		t.Errorf("a model without fast mode:\n%s", got)
	}
	// The row's line is escaped text in a status.
	got = sessionOptionsHTML(SessionPanel{Options: []SessionOptionRow{model}, OptionsNote: "Fast mode is off: <Opus> has none."})
	if !strings.Contains(got, `<div class="sp-says" data-slot="says"><span class="sp-onote" role="status">Fast mode is off: &lt;Opus&gt; has none.</span>`) {
		t.Errorf("the row's line:\n%s", got)
	}
}

// What a running session cannot change is a chip that opens nothing:
// plain words with the noun before them, no chevron, and "set at start"
// in its title alone; the speed is then one row of the model's menu that
// cannot be chosen, which says "set at start" where he would change it. A
// chip that cannot change for another reason (its Note) says why in its
// title, with its key, and no "set at start".
func TestSessionOptionsHTML_WhatARunningSessionCannotChange(t *testing.T) {
	model := SessionOptionRow{Option: "model", Noun: "Model", Key: "m", Value: "Fable 5.2", Choices: []SessionOptionChoice{{Name: "fable", Label: "Fable 5.2", Chosen: true}}}
	fast := SessionOptionRow{Option: "fast", Noun: "Speed", Value: "Fast", In: "model", Said: true, Fixed: true}
	where := SessionOptionRow{Option: "where", Noun: "Where", Key: "W", Value: "In the folder", Fixed: true}
	chrome := SessionOptionRow{Option: "chrome", Noun: "Chrome", Key: "b", Value: "On", Fixed: true}
	v := SessionPanel{Running: true, Folder: "/src/kiosk", Options: []SessionOptionRow{model, fast, where, chrome}}
	got := sessionOptionsHTML(v) + sessionFootHTML(v)
	bolt := sessionOptionIcon("fast", "on")
	for _, w := range []string{
		`title="Model (m)" `,
		`<div class="sp-optmenu" data-option="fast" data-in="model" aria-label="Speed" hidden><p class="sp-oset" data-option="fast"><span class="sp-oil"><span class="sp-ois">` + bolt + `</span>Fast</span><span class="sp-fix">set at start</span></p></div>`,
		`<span class="sp-folder" title="/src/kiosk">/src/kiosk</span></span><span class="sp-places"><span class="sp-og"><button type="button" class="sp-opt" data-option="where" data-key="W" data-fixed="true" title="Where is set at start" aria-label="Where: In the folder"><span class="sp-on">Where</span> <b>In the folder</b></button></span>`,
		`data-fixed="true" title="Chrome is set at start" aria-label="Chrome: On"><span class="sp-on">Chrome</span> <b>On</b></button></span></span></div>`,
	} {
		if !strings.Contains(got, w) {
			t.Errorf("no %s in\n%s", w, got)
		}
	}
	if n := strings.Count(got, "set at start</span>"); n != 1 || strings.Contains(got, "<kbd>") || strings.Contains(sessionFootHTML(v), "sp-opens") {
		t.Errorf("\"set at start\" as words %d times, a key cap on a chip, or a chevron on one that opens nothing:\n%s", n, got)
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
	got = sessionFootHTML(SessionPanel{Options: []SessionOptionRow{model, chrome}})
	if !strings.Contains(got, `title="Claude in Chrome&#39;s extension is not set up on this Mac (b)" aria-label="Chrome: On"><span class="sp-on">Chrome</span> <b>On</b></button>`) || strings.Contains(got, "set at start") || strings.Contains(got, "sp-opens") {
		t.Errorf("a row with a note:\n%s", got)
	}
}

// Bypass permissions has the warning triangle wherever it is named: on
// the mode's chip before the value, where every other mode has its own
// shape, and on its row of the menu, in the slot every row of that list
// has its shape in. The panel says the warning once:
// before Start with the triangle, beside the mode of a running session
// without (the button has it), and on a stopped session's card in a line
// of its own above the buttons, which says so when Continue alone runs
// in it.
func TestSessionOptionsHTML_BypassPermissions(t *testing.T) {
	tri := sessionOptionIcon("mode", "bypassPermissions")
	auto := sessionOptionIcon("mode", "auto")
	if tri == "" || auto == "" || auto == tri {
		t.Fatalf("the triangle: %q, on Auto %q", tri, auto)
	}
	panel := func(v SessionPanel) string {
		v.TeamID, v.ChannelID, v.ThreadTS, v.Folder = "T1", "C1", "1.000100", "/src/kiosk"
		if !v.Prestart {
			v.Word = pinned.SessionWord(pinned.Session{State: map[bool]pinned.SessionState{true: pinned.StateFollowing, false: pinned.StateStopped}[v.Running]}, time.Time{})
		}
		return renderSessionPanel(v)
	}
	mode := SessionOptionRow{Option: "mode", Noun: "Mode", Key: "p", Value: "Bypass permissions", Name: "bypassPermissions", Warn: true, Choices: []SessionOptionChoice{
		{Name: "auto", Label: "Auto"}, {Name: "bypassPermissions", Label: "Bypass permissions", Chosen: true, Warn: true}}}
	button := `aria-label="Mode: Bypass permissions"><span class="sp-mark">` + tri + `</span><b>Bypass permissions</b>` + sessionIcon("opens", "sp-opens") + `</button>`
	menu := `aria-checked="false"><span class="sp-oil"><span class="sp-ois">` + auto + `</span>Auto</span><span class="sp-oin">Claude Code&#39;s own check decides what to ask about.</span></button>` +
		`<button type="button" class="sp-oi" role="menuitemradio" data-option="mode" data-value="bypassPermissions" aria-checked="true"><span class="sp-oil"><span class="sp-ois">` + tri + `</span>Bypass permissions</span><span class="sp-oin">Claude Code acts without asking.</span></button>`
	for name, c := range map[string]struct {
		v    SessionPanel
		want string
	}{
		"before Start": {SessionPanel{Prestart: true, OptionsNext: true}, `<div class="sp-press"><span class="sp-warn">` + tri + `Claude Code acts without asking.</span><div class="sp-acts">`},
		"running":      {SessionPanel{Running: true}, `<div class="sp-says" data-slot="says"><span class="sp-warn">` + tri + `Claude Code acts without asking.</span></div><div class="sp-opts" data-slot="opts">`},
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
	mode.Value, mode.Name, mode.Warn = "Auto", "auto", false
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
	if strings.Contains(got, "sp-mark") || !strings.Contains(got, `aria-label="Mode: Auto"><span class="sp-ico">`+auto+`</span><b>Auto</b>`+sessionIcon("opens", "sp-opens")+`</button>`) || strings.Count(got, `class="sp-warn`) != 1 {
		t.Errorf("Continue alone in it:\n%s", got)
	}
}
