package gui

import (
	"fmt"
	"strings"
)

// The session panel's composer row (docs/fork.md, "The session's
// options"): under the box, the session's model, effort and permission
// mode, each a button with its key that opens its menu (session.js). The
// menus' items are drawn here, hidden; the page shows them in a layer of
// its own. Every value names itself in words.

// SessionOptionRow is one option of the row: its name, the noun shown,
// its key in the panel, the word for the value shown (what the session
// runs with, or what the next one starts with) and its menu.
// Fixed says it cannot change now (where it runs, while it runs): no
// menu, and the words "set at start".
// Note, on a fixed row, says why it cannot change in its title.
type SessionOptionRow struct {
	Option, Noun, Key, Value string
	Choices                  []SessionOptionChoice
	Fixed                    bool
	Note                     string
}

// SessionOptionChoice is one item of an option's menu; Chosen marks the
// thread's choice.
type SessionOptionChoice struct {
	Name, Label string
	Chosen      bool
}

// sessionOptionsHTML is the row: "Next session" while none runs, then
// each option's button and its hidden menu, in two groups the row wraps
// between, never inside: the model, the effort and the mode, then where
// it runs, last.
func sessionOptionsHTML(v SessionPanel) string {
	if len(v.Options) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString(`<div class="sp-opts" data-slot="opts">`)
	if v.OptionsNext {
		b.WriteString(`<span class="sp-next">Next session</span>`)
	}
	b.WriteString(`<span class="sp-og">`)
	for _, r := range v.Options {
		if r.Option == "where" {
			b.WriteString(`</span><span class="sp-og">`)
		}
		if r.Fixed {
			note, word := r.Noun+": set when a session starts", ` <span class="sp-fix">set at start</span>`
			if r.Note != "" {
				note, word = r.Note, ""
			}
			fmt.Fprintf(&b, `<button type="button" class="sp-opt" data-option="%s" data-key="%s" data-fixed="true" title="%s (%s)"><span class="sp-on">%s</span> <b>%s</b>%s<kbd>%s</kbd></button>`,
				esc(r.Option), esc(r.Key), esc(note), esc(r.Key), esc(r.Noun), esc(r.Value), word, esc(r.Key))
			continue
		}
		fmt.Fprintf(&b, `<button type="button" class="sp-opt" data-option="%s" data-key="%s" aria-haspopup="menu" title="%s (%s)"><span class="sp-on">%s</span> <b>%s</b><kbd>%s</kbd></button>`,
			esc(r.Option), esc(r.Key), esc(r.Noun), esc(r.Key), esc(r.Noun), esc(r.Value), esc(r.Key))
		fmt.Fprintf(&b, `<div class="sp-optmenu" data-option="%s" aria-label="%s" hidden>`, esc(r.Option), esc(r.Noun))
		for _, c := range r.Choices {
			note := ""
			if r.Option == "where" && c.Name == "worktree" {
				// What the reader cannot see from the name: Claude Code
				// branches it from the default branch and keeps it.
				note = `<span class="sp-oin">Starts from the default branch. Kept between sessions.</span>`
			}
			fmt.Fprintf(&b, `<button type="button" class="sp-oi" role="menuitemradio" data-option="%s" data-value="%s" aria-checked="%t"><span class="sp-oil">%s</span>%s</button>`,
				esc(r.Option), esc(c.Name), c.Chosen, esc(c.Label), note)
		}
		b.WriteString(`</div>`)
	}
	b.WriteString(`</span></div>`)
	return b.String()
}

// sessionPrestartHTML is the panel of a pinned thread with no session
// yet: it says nothing runs, and once slk has read the thread's options,
// shows them in the row with Start (s in the panel), which
// starts the session with what the row shows.
func sessionPrestartHTML(v SessionPanel) string {
	var b strings.Builder
	b.WriteString(`<div class="sp-head" data-slot="head"><span class="sp-ttl">` + pinnedIcon("claude", "") + `<span class="sp-ttlw">Claude Code</span></span><span class="st" data-tone="grey">No session yet</span><span class="sp-gap"></span>`)
	b.WriteString(`<button type="button" class="sp-ctl" data-action="panel" data-key="s" title="Hide the panel. Nothing starts." aria-label="Hide the panel">` + sessionIcon("hide", "") + `</button></div>`)
	b.WriteString(`<div class="sp-talk" data-slot="talk"><p class="sp-before">Nothing runs for this thread yet. Choose how its session starts below, then Start.</p></div>`)
	b.WriteString(`<div class="sp-card" data-slot="card"><div class="sp-stopped sp-prestart">`)
	if v.Loading {
		b.WriteString(`<p class="sp-why"><span>Reading this thread's options…</span></p></div></div>`)
	} else {
		b.WriteString(`<p class="sp-why"><span><b>No session yet.</b> It starts with the options below.</span></p>`)
		b.WriteString(`<div class="sp-acts"><button type="button" class="sp-btn sp-main" data-action="` + ActionStartSession + `" data-key="session">Start<kbd>s</kbd></button></div></div></div>`)
		b.WriteString(sessionOptionsHTML(v))
	}
	b.WriteString(`<p class="sp-foot" data-slot="foot">` + sessionIcon("folder", "") + `<span class="sp-folder">` + esc(v.Folder) + `</span></p>`)
	return b.String()
}
