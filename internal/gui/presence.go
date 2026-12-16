package gui

import (
	"fmt"
	"strings"
	"time"
)

// ActionPresence is a row of slk's status menu (Ctrl+S): Active, Away, a
// preset or recent status, clearing it, a snooze or ending one. The
// target names the workspace the page shows; slk builds its menu again
// and acts only when it still offers the row, so a stale menu cannot
// switch the wrong way.
const ActionPresence = "presence"

// PresenceChoice is the row chosen: its kind and slk's label for it, as
// the presence part gave them, and for a snooze of the reader's own
// length, its minutes.
type PresenceChoice struct {
	Kind    string `json:"kind"`
	Label   string `json:"label"`
	Minutes int    `json:"minutes"`
}

// ActionSetStatus is the "Set a status" form's Save: the status dialog's
// Enter.
const ActionSetStatus = "set-status"

// StatusForm is what the form holds: the text, the emoji's name (no
// colons, "" for none) and the index of the clear-after choice in the
// presence part's list.
type StatusForm struct {
	Text  string `json:"text"`
	Emoji string `json:"emoji"`
	Clear int    `json:"clear"`
}

// ActionPresenceOpen is the menu opening: slk fetches the recent
// statuses again, as Ctrl+S does each time it opens. It has no fields.
const ActionPresenceOpen = "presence-open"

// ActionStatusEmojiList is the emoji-list action for the form's emoji
// picker, which belongs to no message: its target is the workspace. It
// has no fields.
const ActionStatusEmojiList = "status-emoji-list"

// Presence is the reader's own presence and status in the workspace slk
// shows, and the status menu's rows.
type Presence struct {
	TeamID string
	// Presence is "active", "away", or "" when slk does not know yet.
	Presence string
	// DND is do not disturb on, until DNDEnd (zero: no end known).
	DND    bool
	DNDEnd time.Time
	// The reader's status: its emoji's name without colons, its text,
	// and when it clears (zero: never). Both empty for none.
	StatusEmoji, StatusText string
	StatusExpires           time.Time
	// Rows is the menu, in slk's order.
	Rows []PresenceRow
	// ClearAfter is the form's choices of when a status clears, and
	// ClearDefault the one it starts on.
	ClearAfter   []string
	ClearDefault int
	EmojiCustoms map[string]string
	Now          time.Time
	Clock24      bool
}

// PresenceRow is one row of the menu. Kind and Label name it in the
// action; a recent status also has its emoji and text to draw.
type PresenceRow struct {
	Kind, Label string
	Current     bool
	Emoji, Text string
}

const partPresence = "presence"

// SetPresence renders p into the presence part and keeps it when it
// differs from the one held.
func (s *Store) SetPresence(p Presence) {
	emptied := s.since()
	s.keep(emptied, s.render(partPresence, "your status", func() (string, map[string]imageRef) { return renderPresence(p) }))
}

// The menu's groups, in the order they show: each row's kind is in one.
var presenceGroups = []struct {
	name  string
	kinds []string
}{
	{"Presence", []string{"active", "away"}},
	{"Status", []string{"wfh", "vacation", "set-status", "clear-status"}},
	{"Recent", []string{"recent"}},
	{"Do not disturb", []string{"snooze", "snooze-custom", "end-dnd"}},
}

// presenceWords is the page's words for a row whose label in slk's menu
// reads as a terminal's ("Snooze custom...").
var presenceWords = map[string]string{
	"set-status":    "Set a status…",
	"snooze-custom": "Snooze for a number of minutes…",
	"clear-status":  "Clear your status",
	"end-dnd":       "Turn off do not disturb",
}

const (
	svgPencil = svgOpen + `<path d="M10.5 3.5 12.5 5.5 6 12H4v-2z"/></svg>`
	svgCross  = svgOpen + `<path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/></svg>`
	svgCheck  = svgOpen + `<path d="m3.5 8.5 3 3 6-7"/></svg>`
)

// renderPresence is the presence part: the control's face (.me-face),
// the menu's header (.me-now), its rows (.me-rows) and the form's
// clear-after choices (.me-clear), which presence.js draws in the list's
// footer and its menu.
func renderPresence(p Presence) (string, map[string]imageRef) {
	if p.TeamID == "" {
		return "", nil
	}
	r := &renderer{t: Thread{EmojiCustoms: p.EmojiCustoms}, images: map[string]imageRef{}}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="me" data-team="%s">`, esc(p.TeamID))

	pres := presenceFace(p)
	status := `<span class="me-st none">No status</span>`
	if p.StatusEmoji != "" || p.StatusText != "" {
		status = `<span class="me-st">`
		if p.StatusEmoji != "" {
			status += `<span class="e">` + r.emoji(p.StatusEmoji) + `</span>`
		}
		if p.StatusText != "" {
			status += `<span class="t">` + esc(p.StatusText) + `</span>`
		}
		status += `</span>`
	}
	fmt.Fprintf(&b, `<div class="me-face">%s%s</div>`, pres, status)

	b.WriteString(`<div class="me-now">`)
	b.WriteString(pres)
	b.WriteString(status)
	if !p.StatusExpires.IsZero() && (p.StatusEmoji != "" || p.StatusText != "") {
		day, clock := whenWords(p.StatusExpires, p.Now, p.Clock24)
		when := "at " + clock
		switch {
		case day != "" && clock != "":
			when = "on " + day + " at " + clock
		case day != "":
			when = "on " + day
		}
		fmt.Fprintf(&b, `<span class="me-until">Your status clears %s</span>`, esc(when))
	}
	b.WriteString(`</div>`)

	b.WriteString(`<div class="me-rows">`)
	for _, g := range presenceGroups {
		var rows []PresenceRow
		for _, row := range p.Rows {
			for _, k := range g.kinds {
				if row.Kind == k {
					rows = append(rows, row)
				}
			}
		}
		if len(rows) == 0 {
			continue
		}
		fmt.Fprintf(&b, `<div class="me-group" role="group" aria-label="%s"><p class="me-lab" aria-hidden="true">%s</p>`, g.name, g.name)
		for _, row := range rows {
			writePresenceRow(&b, r, row)
		}
		b.WriteString(`</div>`)
	}
	b.WriteString(`</div>`)

	fmt.Fprintf(&b, `<div class="me-clear" data-default="%d">`, p.ClearDefault)
	for i, c := range p.ClearAfter {
		fmt.Fprintf(&b, `<i data-i="%d">%s</i>`, i, esc(c))
	}
	b.WriteString(`</div></div>`)
	return b.String(), r.images
}

// presenceFace is presence and do not disturb as a shape and words.
func presenceFace(p Presence) string {
	switch {
	case p.DND && (p.DNDEnd.IsZero() || p.Now.Before(p.DNDEnd)):
		until := ""
		if !p.DNDEnd.IsZero() {
			day, clock := whenWords(p.DNDEnd, p.Now, p.Clock24)
			until = `<span class="until">until ` + esc(strings.TrimSpace(day+" "+clock)) + `</span>`
		}
		return `<span class="me-pres dnd"><span class="g" aria-hidden="true">` + svgNotDistb + `</span><span class="w">Do not disturb</span>` + until + `</span>`
	case p.Presence == "active":
		return `<span class="me-pres"><span class="g" aria-hidden="true">` + svgActive + `</span><span class="w">Active</span></span>`
	case p.Presence == "away":
		return `<span class="me-pres"><span class="g" aria-hidden="true">` + svgAway + `</span><span class="w">Away</span></span>`
	}
	return `<span class="me-pres"><span class="w">Your status</span></span>`
}

// writePresenceRow is one row of the menu: a shape, its words, and a
// check with the word "current" on the state in force.
func writePresenceRow(b *strings.Builder, r *renderer, row PresenceRow) {
	shape := ""
	switch row.Kind {
	case "active":
		shape = svgActive
	case "away", "end-dnd":
		shape = svgAway
	case "wfh":
		shape = r.emoji("house")
	case "vacation":
		shape = r.emoji("palm_tree")
	case "set-status":
		shape = svgPencil
	case "clear-status":
		shape = svgCross
	case "snooze", "snooze-custom":
		shape = svgNotDistb
	case "recent":
		if row.Emoji != "" {
			shape = r.emoji(strings.Trim(row.Emoji, ":"))
		}
	}
	words := esc(row.Label)
	switch {
	case presenceWords[row.Kind] != "":
		words = esc(presenceWords[row.Kind])
	case row.Kind == "recent":
		words = esc(row.Text)
		if row.Text == "" {
			words = esc(row.Emoji)
		}
	}
	current := ""
	if row.Current {
		current = ` aria-current="true"`
	}
	fmt.Fprintf(b, `<button type="button" class="me-row" tabindex="-1" data-kind="%s" data-label="%s"%s><span class="g" aria-hidden="true">%s</span><span class="nm">%s</span>`,
		esc(row.Kind), esc(row.Label), current, shape, words)
	if row.Current {
		b.WriteString(`<span class="cur" role="img" aria-label="current">` + svgCheck + `</span>`)
	}
	b.WriteString(`</button>`)
}

// whenWords is when t comes, from now: on the same day its clock time
// alone, within the week its weekday and clock time, else its date
// alone. None is relative ("tomorrow"), so the words stay true past
// midnight without slk drawing them again.
func whenWords(t, now time.Time, clock24 bool) (day, clock string) {
	t = t.In(now.Location())
	layout := "3:04 PM"
	if clock24 {
		layout = "15:04"
	}
	y, m, d := t.Date()
	ny, nm, nd := now.Date()
	switch {
	case y == ny && m == nm && d == nd:
		return "", t.Format(layout)
	case t.Sub(now) < 6*24*time.Hour:
		return t.Format("Monday"), t.Format(layout)
	}
	return t.Format("January 2"), ""
}
