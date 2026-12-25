package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// The session panel's controls (docs/fork.md, "The session's options"),
// as T3 Code's composer has its own: in the box's foot row a chip for
// the model and one for the permission mode, and under the box, beside
// the folder, one for where it runs and one for Chrome. Each opens its
// menu (session.js). The effort has no chip: it is in the model's, as
// in T3 Code's composer, whose one control names the model and then
// its effort and opens both lists side by side. The menus' items are
// drawn here, hidden; the page shows them in a layer of its own. Every
// value names itself in words.

// SessionOptionRow is one option of the row: its name, its noun, its
// key in the panel, the word for the value shown (what the session
// runs with, or what the next one starts with), that value's name
// (Name, which picks the chip's shape) and its menu.
// Fixed says it cannot change now (where it runs, while it runs): no
// menu, plain words, and its title says "set at start".
// Note, on a fixed row, says why: for a row with a chip, why it cannot
// change, in its title; for a row In another's menu, why its value
// reads so, in a quiet line under it.
// Warn says the value shown is Bypass permissions: the chip has the
// warning triangle before the value, and the panel says what it means
// where the reader acts (sessionWarningHTML).
// In names the option whose button and menu hold this one (the effort
// and the speed are in the model's): it gets no button and no key of
// its own, its choices are a list of that menu, and its value follows
// that button's when Said. Fixed with In (the speed, while a session
// runs on a model with fast mode), its list is one row that cannot be
// chosen, the value and "set at start": the menu is where he would go
// to change it.
type SessionOptionRow struct {
	Option, Noun, Key, Value string
	Name                     string
	Choices                  []SessionOptionChoice
	Fixed                    bool
	Note                     string
	Warn                     bool
	In                       string
	Said                     bool
}

// SessionOptionChoice is one item of an option's menu; Chosen marks the
// thread's choice. Tag is the word beside its name, quiet: "Default" on
// the model, and on the effort's level, that a session with none named
// runs, which is no item of its own. Warn says it is Bypass permissions:
// the item has the warning triangle and says what it means under its
// name.
type SessionOptionChoice struct {
	Name, Label string
	Tag         string
	Chosen      bool
	Warn        bool
}

// sessionBypassWarning is what Bypass permissions means, in the mode's
// menu and in the panel while it is the row's mode.
const sessionBypassWarning = "Claude Code acts without asking."

// sessionContinueBypassLead begins the stopped card's warning when only
// what continues the session runs in Bypass permissions (the session
// ran in it, and a new one starts in the row's mode): his message in the
// box, and Continue. sessionBypassWarning ends it. It is one sentence
// that never wraps inside, so it is short enough for the narrowest card
// (a longer one, naming the message and Continue, ran past the card's
// edge at 1100 px and was cut there).
const sessionContinueBypassLead = "Continued, it runs in Bypass permissions:"

// sessionRowWarns says the row's mode is Bypass permissions.
func sessionRowWarns(v SessionPanel) bool {
	for _, r := range v.Options {
		if r.Warn {
			return true
		}
	}
	return false
}

// sessionWarningHTML is the panel's warning while the row's mode is
// Bypass permissions: amber, the warning triangle before the words. It
// sits where the reader acts, so it is on screen whenever what he
// presses is: in the card beside Continue (sessionActsHTML); where the
// card has no Continue, or there is no card, at the left of the box's
// foot row (sessionOptionsHTML), the box being what he acts in.
func sessionWarningHTML() string {
	return `<span class="sp-warn">` + pinnedIcon(string(pinned.ShapeTriangle), "") + sessionBypassWarning + `</span>`
}

// sessionWarningLineHTML is a warning on a line of its own, a card's
// first, at the card's text edge with its triangle where the next line
// has its shape. Each of parts stays whole: the line breaks only between
// them.
func sessionWarningLineHTML(parts ...string) string {
	spans := make([]string, len(parts))
	for i, p := range parts {
		spans[i] = `<span>` + esc(p) + `</span>`
	}
	return `<p class="sp-warn sp-warnline">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `<span>` + strings.Join(spans, " ") + `</span></p>`
}

// sessionActsHTML is a card's buttons, with the panel's warning before
// them when it has one: beside the buttons, or on the line above them in
// a card too narrow for both.
func sessionActsHTML(warning, buttons string) string {
	acts := `<div class="sp-acts">` + buttons + `</div>`
	if warning == "" {
		return acts
	}
	return `<div class="sp-press">` + warning + acts + `</div>`
}

// sessionOptionsHTML is what slk draws in the box's foot row, as T3
// Code's composer has its controls there (docs/fork.md, "The session's
// options"), in two slots. The first is what the row says, at its left:
// the row's line (fast mode went off), "Next session" beside a session
// that stopped, and the warning (sessionWarningHTML) where no card's
// Continue has it: while a session runs in Bypass permissions, and where
// his message starts one in it (before a session, beside a stopped one
// slk cannot continue).
// The second is the controls, at its right before the box's button: the
// model's chip (its effort and speed after the name) and the mode's,
// each with its hidden menus. A chip says its value and, after it, that
// it opens (a chevron): its noun and its key are in its title and its
// aria-label, and the key line names the keys. Where it runs and Chrome
// are the foot's (sessionFootHTML).
func sessionOptionsHTML(v SessionPanel) string {
	if len(v.Options) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString(`<div class="sp-says" data-slot="says">`)
	if v.OptionsNote != "" {
		b.WriteString(`<span class="sp-onote" role="status">` + esc(v.OptionsNote) + `</span>`)
	}
	if v.OptionsNext {
		b.WriteString(`<span class="sp-next">Next session</span>`)
	}
	// The warning is here only with no Continue to sit beside.
	if v.Halted == nil && (v.Stopped == nil || !v.Stopped.Continue) && sessionRowWarns(v) {
		b.WriteString(sessionWarningHTML())
	}
	b.WriteString(`</div><div class="sp-opts" data-slot="opts">`)
	for _, r := range v.Options {
		if r.In != "" || sessionOptionOfPlace(r) {
			continue
		}
		b.WriteString(`<span class="sp-og">`)
		sessionOptionChipHTML(&b, v, r)
		b.WriteString(`</span>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

// sessionOptionOfPlace says r is of the place the session runs in (where
// it runs, Chrome): a chip of the foot, under the box, as T3 Code's
// composer has its workspace under its card.
func sessionOptionOfPlace(r SessionOptionRow) bool {
	return r.Option == "where" || r.Option == "chrome"
}

// sessionFootHTML is the line under the box: the folder (whole in its
// title, where the line cuts it), how long ago the session started and
// the host's note, then the place's chips, in one group so that a line
// too narrow for all of it puts them on a line of their own together.
// Each of the two says its noun, quiet, before its value ("Where In the
// folder", "Chrome Off"). While a session runs both are set: plain
// words, each with "set at start" in its title.
func sessionFootHTML(v SessionPanel) string {
	var b strings.Builder
	b.WriteString(`<div class="sp-foot" data-slot="foot"><span class="sp-in">` + sessionIcon("folder", "") + `<span class="sp-folder" title="` + esc(v.Folder) + `">` + esc(v.Folder) + `</span>`)
	if v.Running && v.Started != "" {
		b.WriteString(`<span class="sp-age">· ` + esc(v.Started) + `</span>`)
	}
	if v.HostNote != "" {
		b.WriteString(`<span class="sp-host">· ` + esc(v.HostNote) + `</span>`)
	}
	b.WriteString(`</span>`)
	var places strings.Builder
	for _, r := range v.Options {
		if !sessionOptionOfPlace(r) {
			continue
		}
		places.WriteString(`<span class="sp-og">`)
		sessionOptionChipHTML(&places, v, r)
		places.WriteString(`</span>`)
	}
	if places.Len() > 0 {
		b.WriteString(`<span class="sp-places">` + places.String() + `</span>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

// sessionOptionChipHTML is r's chip and the hidden menus it opens: its
// own and those of the options in it. Before the value, the shape that
// says which control it is: Claude's mark on the model, the mode's own
// (the warning triangle for Bypass permissions); the two of the place
// (sessionOptionOfPlace) keep their noun, quiet, before the value. After
// the value, each option in it that is Said ("Opus 5.6", then "High",
// then "Fast" with its bolt), then the chevron that says it opens. A
// fixed chip opens nothing and has no chevron: its title says why.
func sessionOptionChipHTML(b *strings.Builder, v SessionPanel, r SessionOptionRow) {
	lead := ""
	switch {
	case r.Option == "model":
		lead = `<span class="sp-ico">` + pinnedIcon("claude", "") + `</span>`
	case r.Warn:
		lead = `<span class="sp-mark">` + sessionOptionIcon(r.Option, r.Name) + `</span>`
	case sessionOptionIcon(r.Option, r.Name) != "":
		lead = `<span class="sp-ico">` + sessionOptionIcon(r.Option, r.Name) + `</span>`
	case sessionOptionOfPlace(r):
		lead = `<span class="sp-on">` + esc(r.Noun) + `</span> `
	}
	// The options in this one's chip: the title names those its menu
	// offers, and the label every value the chip says.
	nouns, also, says := []string{r.Noun}, "", r.Value
	for _, in := range v.Options {
		if in.In != r.Option {
			continue
		}
		if len(in.Choices) > 0 {
			nouns = append(nouns, strings.ToLower(in.Noun))
		}
		if in.Said {
			also += fmt.Sprintf(` <span class="sp-also" data-option="%s">%s%s</span>`, esc(in.Option), sessionOptionIcon(in.Option, "on"), esc(in.Value))
			says += ", " + in.Value
		}
	}
	label := r.Noun + ": " + says
	if r.Fixed {
		title := r.Noun + " is set at start"
		if r.Note != "" {
			title = r.Note + " (" + r.Key + ")"
		}
		fmt.Fprintf(b, `<button type="button" class="sp-opt" data-option="%s" data-key="%s" data-fixed="true" title="%s" aria-label="%s">%s<b>%s</b></button>`,
			esc(r.Option), esc(r.Key), esc(title), esc(label), lead, esc(r.Value))
		return
	}
	title := nouns[0]
	if n := len(nouns); n > 1 {
		title = strings.Join(nouns[:n-1], ", ") + " and " + nouns[n-1]
	}
	fmt.Fprintf(b, `<button type="button" class="sp-opt" data-option="%s" data-key="%s" aria-haspopup="menu" title="%s (%s)" aria-label="%s">%s<b>%s</b>%s%s</button>`,
		esc(r.Option), esc(r.Key), esc(title), esc(r.Key), esc(label), lead, esc(r.Value), also, sessionIcon("opens", "sp-opens"))
	sessionOptionMenuHTML(b, r)
	speed := false
	for _, in := range v.Options {
		if in.In == r.Option && (len(in.Choices) > 0 || in.Fixed) {
			sessionOptionMenuHTML(b, in)
			speed = speed || in.Option == "fast"
		}
	}
	// The model's menu has its speed's switch in every state, so it is
	// one size whichever model is chosen: for a model without fast mode
	// the switch is drawn off (sp-ox: no item of the menu, so no key and
	// no click reaches it), Standard chosen, and the line beside it says
	// why.
	if r.Option == "model" && !speed {
		b.WriteString(`<div class="sp-optmenu" data-option="fast" data-in="model" aria-label="Speed" hidden>` +
			`<span class="sp-ox" role="menuitemradio" aria-checked="true" aria-disabled="true"><span class="sp-oil">Standard</span></span>` +
			`<span class="sp-ox" role="menuitemradio" aria-checked="false" aria-disabled="true"><span class="sp-oil"><span class="sp-ois">` + sessionOptionIcon("fast", "on") + `</span>Fast</span></span>` +
			`<p class="sp-oln">` + sessionNoFast + `</p></div>`)
	}
}

// sessionNoFast is what the model's menu says beside its speed's
// switch, drawn off, for a model Claude Code lists without fast mode.
const sessionNoFast = "This model has no fast mode."

// sessionOptionIcon is the shape that goes before a value's word, on
// the chip and in the menu: the bolt of fast mode, which costs more,
// and each permission mode's own, the warning triangle for Bypass
// permissions, which asks nothing. Neither of those two shows by its
// word alone or by a colour.
func sessionOptionIcon(option, name string) string {
	switch {
	case option == "fast" && name == "on":
		return sessionIcon("fast", "")
	case option == "mode" && name == "bypassPermissions":
		return pinnedIcon(string(pinned.ShapeTriangle), "")
	case option == "mode" && sessionModeShapes[name] != "":
		return sessionIcon(sessionModeShapes[name], "")
	}
	return ""
}

// sessionModeShapes is the shape of each permission mode but Bypass
// permissions; sessionModeNotes what each does, under its name in the
// mode's menu.
var sessionModeShapes = map[string]string{"default": "lock", "acceptEdits": "edits", "plan": "plan", "auto": "auto"}
var sessionModeNotes = map[string]string{
	"default":     "Asks before each edit and command.",
	"acceptEdits": "Edits files without asking. Asks before commands.",
	"plan":        "Reads and plans. Changes nothing.",
	"auto":        "Claude Code's own check decides what to ask about.",
}

// sessionOptionMenuHTML is r's menu, hidden: the page draws it in its
// layer, as a column of the menu of the option r is in when it is in one.
// In a list where an item has a shape, every item has the shape's slot,
// so their words start at one edge.
func sessionOptionMenuHTML(b *strings.Builder, r SessionOptionRow) {
	in := ""
	if r.In != "" {
		in = ` data-in="` + esc(r.In) + `"`
	}
	fmt.Fprintf(b, `<div class="sp-optmenu" data-option="%s"%s aria-label="%s" hidden>`, esc(r.Option), in, esc(r.Noun))
	if r.Fixed {
		// Set when the session started: the value, which no key reaches.
		icon := ""
		if r.Said {
			icon = sessionOptionIcon(r.Option, "on")
		}
		note := ""
		if r.Note != "" {
			note = `<span class="sp-oin">` + esc(r.Note) + `</span>`
		}
		fmt.Fprintf(b, `<p class="sp-oset" data-option="%s"><span class="sp-oil"><span class="sp-ois">%s</span>%s</span><span class="sp-fix">set at start</span>%s</p></div>`, esc(r.Option), icon, esc(r.Value), note)
		return
	}
	shapes := false
	for _, c := range r.Choices {
		shapes = shapes || sessionOptionIcon(r.Option, c.Name) != ""
	}
	for _, c := range r.Choices {
		note := ""
		if r.Option == "where" && c.Name == "worktree" {
			// What the reader cannot see from the name: Claude Code
			// branches it from the default branch and keeps it.
			note = `<span class="sp-oin">Starts from the default branch. Kept between sessions.</span>`
		}
		if r.Option == "chrome" && c.Name == "on" {
			// What "On" alone does not say.
			note = `<span class="sp-oin">Claude Code can use your browser for this session.</span>`
		}
		if r.Option == "mode" && sessionModeNotes[c.Name] != "" {
			note = `<span class="sp-oin">` + esc(sessionModeNotes[c.Name]) + `</span>`
		}
		if c.Warn {
			note = `<span class="sp-oin">` + sessionBypassWarning + `</span>`
		}
		slot := ""
		if shapes {
			slot = `<span class="sp-ois">` + sessionOptionIcon(r.Option, c.Name) + `</span>`
		}
		// The tag is beside the name, not in it: the name alone is what
		// the chip says and what the picker's search reads.
		tag := ""
		if c.Tag != "" {
			tag = `<span class="sp-otag">` + esc(c.Tag) + `</span>`
		}
		fmt.Fprintf(b, `<button type="button" class="sp-oi" role="menuitemradio" data-option="%s" data-value="%s" aria-checked="%t"><span class="sp-oil">%s%s</span>%s%s</button>`,
			esc(r.Option), esc(c.Name), c.Chosen, slot, esc(c.Label), tag, note)
	}
	if r.Option == "fast" {
		// What "Fast" alone does not say: it costs more. Its two choices
		// are the halves of one switch (session.css), so the line is the
		// list's, beside them, not inside one.
		b.WriteString(`<p class="sp-oln">Faster answers, at a higher price.</p>`)
	}
	b.WriteString(`</div>`)
}

// sessionFollowHTML is the built-in action that starts a session with
// nothing typed: the follow, a start with no text (docs/fork.md, "A
// session starts on his first message"). It is drawn only where a follow
// can start (SessionPanel.CanFollow), and has no key of its own: every
// letter means something somewhere in the page, so Tab reaches it and
// the key line says so (session.js). Its title says what it starts, since
// "Follow this thread" is also Slack's name for being told of replies.
// says is the follow's first message as far as slk knows it
// (SessionPanel.FollowSays), which the page shows as sent from his press.
func sessionFollowHTML(says string) string {
	return `<button type="button" class="sp-btn" data-action="` + ActionStartSession + `" data-start="follow" data-says="` + esc(says) + `" title="Start Claude Code on this Slack thread, with no message of yours: it gets first_message of [claude_code]">Follow this thread</button>`
}

// sessionPrestartHTML is the panel of a pinned thread before its first
// session, as T3 Code shows a new thread: an empty transcript and the
// box. Nothing says that no session runs, and nothing starts one but his
// first message in the box (session.js) and, where a follow can start,
// the follow, in a row of its own over the box. The options' row comes
// once slk has read the thread's options; the box takes his words before.
func sessionPrestartHTML(v SessionPanel) string {
	var b strings.Builder
	b.WriteString(`<div class="sp-head" data-slot="head"><span class="sp-ttl">` + pinnedIcon("claude", "") + `<span class="sp-ttlw">Claude Code</span></span><span class="sp-gap"></span>`)
	b.WriteString(`<button type="button" class="sp-ctl" data-action="panel" data-key="s" title="Hide the panel. Nothing starts." aria-label="Hide the panel">` + sessionIcon("hide", "") + `</button></div>`)
	b.WriteString(`<div class="sp-talk" data-slot="talk"></div><div class="sp-card" data-slot="card">`)
	if !v.Loading && v.CanFollow {
		b.WriteString(`<div class="sp-actions">` + sessionFollowHTML(v.FollowSays) + `</div>`)
	}
	b.WriteString(`</div>`)
	if !v.Loading {
		b.WriteString(sessionOptionsHTML(v))
	}
	b.WriteString(sessionFootHTML(v))
	return b.String()
}
