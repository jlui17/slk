package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/linkscheme"
	"github.com/gammons/slk/internal/text"
)

// A conversation's pins and bookmarks on the page (pins.js): slk's p and
// B dialog as a list of the page's own over the conversation's column.

// ActionPinsList asks slk to read the pins and the bookmarks of the
// conversation the action names, as slk's dialog does each time it
// opens (pins.list and bookmarks.list; nothing is written). slk answers
// in the pins part.
const ActionPinsList = "pins-list"

// ActionPinsOpen opens one row the pins part listed, as Enter (or O,
// alt+o) on it in slk's dialog does: a pin goes to its message, a
// bookmark to its link. Only rows slk opens itself come here; the page
// opens a link to anywhere else in a new tab.
const ActionPinsOpen = "pins-open"

// The lists, by the name the page sends.
const (
	ListPins      = "pins"
	ListBookmarks = "bookmarks"
)

// PinsOpen is a pins-open's own fields.
type PinsOpen struct {
	// List is ListPins or ListBookmarks, Index the row in it.
	List  string `json:"list"`
	Index int    `json:"index"`
	// Key is the row as the page was shown it, a pin's message ts or a
	// bookmark's link: slk refuses when its row Index is another.
	Key string `json:"key"`
	// In is "tab" or "pane" for O and alt+o, which open the row in a new
	// slk in herdr; "" opens it here.
	In string `json:"in"`
}

// Pins is one conversation's pins and bookmarks as slk last read them.
type Pins struct {
	TeamID, ChannelID string
	// Name is the conversation as slk's dialog names it ("#general").
	Name string
	// HerdrTab and HerdrPane say slk can open a row in a new herdr tab
	// (O) or pane (alt+o).
	HerdrTab, HerdrPane bool
	Pins                PinsState
	Bookmarks           PinsState
	PinRows             []PinRow
	BookmarkRows        []BookmarkRow
}

// PinsState is where reading one list stands.
type PinsState struct {
	Loading bool
	// Err says why the list did not load, in slk's dialog's words.
	Err string
}

// PinRow is a pin as slk's dialog lists it.
type PinRow struct {
	Author, Day string
	// Text is the message as one line of plain text, or the file's name
	// when File is set.
	Text     string
	File     bool
	InThread bool
	// Key is the pinned message's ts, "" for a pinned file.
	Key string
	// Link is a pinned file's link, which the page opens itself.
	Link string
}

// BookmarkRow is a bookmark as slk's dialog lists it.
type BookmarkRow struct {
	Title, Site, Folder string
	// InApp is a link slk opens itself (a conversation or message of
	// this workspace): the page sends it to slk, and opens any other.
	InApp bool
	Link  string
}

const partPins = "pins"

// SetPins renders p into the pins part and keeps it when it differs from
// the one held.
func (s *Store) SetPins(p Pins) {
	emptied := s.since()
	s.keep(emptied, s.render(partPins, "the pins", func() (string, map[string]imageRef) { return renderPins(p), nil }))
}

// renderPins is the pins part: the two lists as the page lists them, the
// pins first, as in slk's dialog. Every string from Slack is escaped, and
// a link is kept only for linkscheme's schemes. data-fold is each row's
// text as slk's filter matches it (text.Fold). A row takes a click
// anywhere and holds no link or button of its own, so the whole of it is
// a button to a screen reader, named by what it shows.
func renderPins(p Pins) string {
	if p.ChannelID == "" {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="pins" data-team="%s" data-channel="%s" data-name="%s" data-tab="%t" data-pane="%t">`,
		esc(p.TeamID), esc(p.ChannelID), esc(p.Name), p.HerdrTab, p.HerdrPane)
	writePinsList(&b, ListPins, "Pins", p.Pins, len(p.PinRows), "No messages are pinned here.", func() {
		for i, r := range p.PinRows {
			key, href := r.Key, ""
			if r.File {
				key = ""
				if linkscheme.HasPrefix(r.Link) {
					href = r.Link
				}
			}
			fmt.Fprintf(&b, `<div class="prow" role="button" data-i="%d" data-key="%s" data-href="%s" data-fold="%s"><div class="where">`,
				i, esc(key), esc(href), esc(text.Fold(r.Author+" "+r.Text)))
			if r.File {
				b.WriteString(`<span class="tag">File</span>`)
			}
			if r.InThread {
				b.WriteString(`<span class="tag">In a thread</span>`)
			}
			fmt.Fprintf(&b, `<span class="when">%s</span></div><div class="who">%s</div><div class="body"><p>%s</p></div></div>`,
				esc(r.Day), esc(r.Author), esc(r.Text))
		}
	})
	writePinsList(&b, ListBookmarks, "Bookmarks", p.Bookmarks, len(p.BookmarkRows), "No bookmarks here.", func() {
		for i, r := range p.BookmarkRows {
			href := ""
			if !r.InApp && linkscheme.HasPrefix(r.Link) {
				href = r.Link
			}
			fmt.Fprintf(&b, `<div class="prow" role="button" data-i="%d" data-key="%s" data-href="%s"%s data-fold="%s"><div class="where"><span class="conv"><span class="cn">%s</span></span>`,
				i, esc(r.Link), esc(href), inApp(r.InApp), esc(text.Fold(r.Title+" "+r.Site+" "+r.Folder)), esc(r.Site))
			if r.Folder != "" {
				fmt.Fprintf(&b, `<span class="tag">%s</span>`, esc(r.Folder))
			}
			if r.InApp {
				b.WriteString(`<span class="tag">Opens in slk</span>`)
			}
			fmt.Fprintf(&b, `</div><div class="who">%s</div></div>`, esc(r.Title))
		}
	})
	b.WriteString(`</div>`)
	return b.String()
}

func inApp(in bool) string {
	if in {
		return ` data-app`
	}
	return ""
}

// writePinsList is one list: its heading with its count, then where its
// reading stands or its rows.
func writePinsList(b *strings.Builder, name, title string, st PinsState, n int, none string, rows func()) {
	state := "ready"
	switch {
	case st.Loading:
		state = "loading"
	case st.Err != "":
		state = "failed"
	}
	fmt.Fprintf(b, `<section class="plist" data-list="%s" data-state="%s"><h3 class="phead">%s`, name, state, title)
	if state == "ready" {
		fmt.Fprintf(b, ` <span class="pcount">%d</span>`, n)
	}
	b.WriteString(`</h3>`)
	switch {
	case st.Loading:
		b.WriteString(`<p class="pempty">Loading…</p>`)
	case st.Err != "":
		fmt.Fprintf(b, `<p class="note" data-kind="failed" role="status">%s</p>`, esc(st.Err))
	case n == 0:
		fmt.Fprintf(b, `<p class="pempty">%s</p>`, none)
	}
	b.WriteString(`<div class="prows">`)
	rows()
	b.WriteString(`</div></section>`)
}
