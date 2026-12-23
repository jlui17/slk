package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// The session panel's composer row (docs/fork.md, "The session's
// options"): under the box, the session's model, permission mode and
// place, each a button with its key that opens its menu (session.js).
// The effort has no button: it is in the model's, as in T3 Code's
// composer, whose one control names the model and then its effort and
// opens both lists side by side. The menus' items are drawn here,
// hidden; the page shows them in a layer of its own. Every value names
// itself in words.

// SessionOptionRow is one option of the row: its name, the noun shown,
// its key in the panel, the word for the value shown (what the session
// runs with, or what the next one starts with) and its menu.
// Fixed says it cannot change now (where it runs, while it runs): no
// menu and no key cap, and the row says "set at start" once, after the
// first of them (Where, in every state that has one).
// Note, on a fixed row, says why: for a row with a button, why it
// cannot change, in its title (the row then keeps its key cap and says
// no "set at start"); for a row In another's menu, why its value reads
// so, in a quiet line under it.
// Warn says the value shown is Bypass permissions: the button has the
// warning triangle before the value, and the panel says what it means
// where the reader acts (sessionWarningHTML).
// In names the option whose button and menu hold this one (the effort
// and the speed are in the model's): it gets no button and no key of
// its own, its choices are a list of that menu, and its value follows
// that button's when Said. Fixed with In (the speed, while a session
// runs on a model with fast mode), its list is one row that cannot be
// chosen, the value and "set at start".
type SessionOptionRow struct {
	Option, Noun, Key, Value string
	Choices                  []SessionOptionChoice
	Fixed                    bool
	Note                     string
	Warn                     bool
	In                       string
	Said                     bool
}

// SessionOptionChoice is one item of an option's menu; Chosen marks the
// thread's choice. Warn says it is Bypass permissions: the item has the
// warning triangle and says what it means under its name.
type SessionOptionChoice struct {
	Name, Label string
	Chosen      bool
	Warn        bool
}

// sessionBypassWarning is what Bypass permissions means, in the mode's
// menu and in the panel while it is the row's mode.
const sessionBypassWarning = "Claude Code acts without asking."

// sessionContinueBypassLead begins the stopped card's warning when
// Continue alone runs in Bypass permissions (the session ran in it, and
// a new one starts in the row's mode); sessionBypassWarning ends it.
const sessionContinueBypassLead = "Continue resumes it in Bypass permissions:"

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
// Bypass permissions: amber, and with shape the warning triangle before
// the words. It sits where the reader acts, so it is on screen whenever
// the button is: in the card beside Start (sessionActsHTML), with its
// triangle; with no card, while the session runs, after the mode in the
// row (sessionOptionsHTML), where the mode's button has the triangle.
func sessionWarningHTML(shape bool) string {
	icon := ""
	if shape {
		icon = pinnedIcon(string(pinned.ShapeTriangle), "")
	}
	return `<span class="sp-warn">` + icon + sessionBypassWarning + `</span>`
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

// sessionOptionsHTML is the row: "Next session" while none runs, then
// each option's button and its hidden menu, in two groups the row wraps
// between, never inside: the model, the effort and the mode, then where
// it runs, last. While a session runs in Bypass permissions the mode is
// a group of its own with the warning (sessionWarningHTML), so the
// warning stays beside the mode when the row wraps.
func sessionOptionsHTML(v SessionPanel) string {
	if len(v.Options) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString(`<div class="sp-opts" data-slot="opts">`)
	if v.OptionsNext {
		b.WriteString(`<span class="sp-next">Next session</span>`)
	}
	// The warning is here only with no Start or Continue to sit beside.
	warning := ""
	if !v.Prestart && v.Stopped == nil && v.Halted == nil && sessionRowWarns(v) {
		warning = sessionWarningHTML(false)
	}
	// The row says "set at start" once, after the first option that is
	// set then: Where, while a session runs and for one that comes back.
	// Chrome, set then too while a session runs, has no key cap and says
	// so in its title.
	set := false
	b.WriteString(`<span class="sp-og">`)
	for _, r := range v.Options {
		if r.In != "" {
			continue // drawn with the option it is in
		}
		warns := r.Warn && warning != ""
		if r.Option == "where" || warns {
			b.WriteString(`</span><span class="sp-og">`)
		}
		if r.Fixed {
			title, cap := r.Noun+" is set at start", ""
			if r.Note != "" {
				title, cap = r.Note+" ("+r.Key+")", `<kbd>`+esc(r.Key)+`</kbd>`
			}
			fmt.Fprintf(&b, `<button type="button" class="sp-opt" data-option="%s" data-key="%s" data-fixed="true" title="%s"><span class="sp-on">%s</span> <b>%s</b>%s</button>`,
				esc(r.Option), esc(r.Key), esc(title), esc(r.Noun), esc(r.Value), cap)
			if r.Note == "" && !set {
				set = true
				b.WriteString(`<span class="sp-fix">set at start</span>`)
			}
			continue
		}
		// The options in this one's button: the title names those its
		// menu offers, and the button says each after the value ("Opus
		// 5.6", then "High", then "Fast" with its bolt).
		nouns, also := []string{r.Noun}, ""
		for _, in := range v.Options {
			if in.In != r.Option {
				continue
			}
			if len(in.Choices) > 0 {
				nouns = append(nouns, strings.ToLower(in.Noun))
			}
			if in.Said {
				also += fmt.Sprintf(` <span class="sp-also" data-option="%s">%s%s</span>`, esc(in.Option), sessionOptionIcon(in.Option, "on"), esc(in.Value))
			}
		}
		title := nouns[0]
		if n := len(nouns); n > 1 {
			title = strings.Join(nouns[:n-1], ", ") + " and " + nouns[n-1]
		}
		mark := ""
		if r.Warn {
			mark = `<span class="sp-mark">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `</span>`
		}
		fmt.Fprintf(&b, `<button type="button" class="sp-opt" data-option="%s" data-key="%s" aria-haspopup="menu" title="%s (%s)"><span class="sp-on">%s</span> %s<b>%s</b>%s<kbd>%s</kbd></button>`,
			esc(r.Option), esc(r.Key), esc(title), esc(r.Key), esc(r.Noun), mark, esc(r.Value), also, esc(r.Key))
		sessionOptionMenuHTML(&b, r)
		for _, in := range v.Options {
			if in.In == r.Option && (len(in.Choices) > 0 || in.Fixed) {
				sessionOptionMenuHTML(&b, in)
			}
		}
		if warns {
			b.WriteString(warning)
		}
	}
	b.WriteString(`</span>`)
	if v.OptionsNote != "" {
		b.WriteString(`<span class="sp-onote" role="status">` + esc(v.OptionsNote) + `</span>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

// sessionOptionIcon is the shape that goes before a value's word, on
// the button and in the menu: the bolt of fast mode, which costs more,
// and the warning triangle of Bypass permissions, which asks nothing.
// Neither shows by its word alone or by a colour.
func sessionOptionIcon(option, name string) string {
	switch {
	case option == "fast" && name == "on":
		return sessionIcon("fast", "")
	case option == "mode" && name == "bypassPermissions":
		return pinnedIcon(string(pinned.ShapeTriangle), "")
	}
	return ""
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
		if r.Option == "fast" && c.Name == "on" {
			// What the word alone does not say: it costs more.
			note = `<span class="sp-oin">Faster answers, at a higher price per token.</span>`
		}
		if c.Warn {
			note = `<span class="sp-oin">` + sessionBypassWarning + `</span>`
		}
		slot := ""
		if shapes {
			slot = `<span class="sp-ois">` + sessionOptionIcon(r.Option, c.Name) + `</span>`
		}
		fmt.Fprintf(b, `<button type="button" class="sp-oi" role="menuitemradio" data-option="%s" data-value="%s" aria-checked="%t"><span class="sp-oil">%s%s</span>%s</button>`,
			esc(r.Option), esc(c.Name), c.Chosen, slot, esc(c.Label), note)
	}
	b.WriteString(`</div>`)
}

// sessionPrestartHTML is the panel of a pinned thread with no session
// yet: its card says none runs, and once slk has read the thread's
// options, shows them in the row with Start (s in the panel), which
// starts the session with what the row shows.
func sessionPrestartHTML(v SessionPanel) string {
	var b strings.Builder
	b.WriteString(`<div class="sp-head" data-slot="head"><span class="sp-ttl">` + pinnedIcon("claude", "") + `<span class="sp-ttlw">Claude Code</span></span><span class="st" data-tone="grey">No session yet</span><span class="sp-gap"></span>`)
	b.WriteString(`<button type="button" class="sp-ctl" data-action="panel" data-key="s" title="Hide the panel. Nothing starts." aria-label="Hide the panel">` + sessionIcon("hide", "") + `</button></div>`)
	b.WriteString(`<div class="sp-talk" data-slot="talk"></div>`)
	b.WriteString(`<div class="sp-card" data-slot="card"><div class="sp-stopped sp-prestart">`)
	if v.Loading {
		b.WriteString(`<p class="sp-why"><span>Reading this thread's options…</span></p></div></div>`)
	} else {
		b.WriteString(`<p class="sp-why"><span><b>No session yet.</b></span></p>`)
		warning := ""
		if sessionRowWarns(v) {
			warning = sessionWarningHTML(true)
		}
		b.WriteString(sessionActsHTML(warning, `<button type="button" class="sp-btn sp-main" data-action="`+ActionStartSession+`" data-key="session">Start<kbd>s</kbd></button>`) + `</div></div>`)
		b.WriteString(sessionOptionsHTML(v))
	}
	b.WriteString(`<p class="sp-foot" data-slot="foot">` + sessionIcon("folder", "") + `<span class="sp-folder">` + esc(v.Folder) + `</span></p>`)
	return b.String()
}
