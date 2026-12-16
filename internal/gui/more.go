package gui

import (
	"fmt"
	"strings"
)

// ActionMessageMore asks slk what the page's More menu offers for the
// message the action names: the pieces slk's c copies, the links its O
// and alt+o open in herdr, who reacted (L), and the link previews x
// removes. slk answers in the more part under the action's id; nothing
// goes to Slack.
const ActionMessageMore = "message-more"

// MessageMore is a message-more's own fields: none, the target is
// enough.
type MessageMore struct{}

// More is slk's answer to a message-more: what the More menu offers for
// one message, read when the page asked.
type More struct {
	ID        string // the message-more action's, so only the page that asked uses it
	MessageTS string
	// Pieces is what c copies, in slk's order: code blocks and links.
	// PiecesDigest names that list, so a copy of piece i is refused once
	// the message's pieces changed.
	Pieces       []Piece
	PiecesDigest string
	// HerdrTab and HerdrPane say slk can open a link in a new herdr tab
	// (O) or pane (alt+o); Links is the message's links that open there.
	HerdrTab, HerdrPane bool
	Links               []MoreLink
	// Reactions is who reacted with each emoji, as L lists them.
	Reactions []Reacted
	// Own is the reader's own message; Previews its link previews, which
	// x removes. Another's message has none listed.
	Own      bool
	Previews []Preview
}

// Piece is one thing c copies out of a message.
type Piece struct {
	Code bool // a code block; else a link
	// Label is a code block's language ("code" for none) or a link's
	// label; Text a code block's first line or a link's URL; Detail a
	// code block's length ("3 lines").
	Label, Text, Detail string
}

// MoreLink is a link of the message that O and alt+o open in herdr.
type MoreLink struct {
	URL string
	// Where is the conversation it opens, as slk names the herdr tab.
	Where string
}

// Reacted is one emoji on a message and who reacted with it.
type Reacted struct {
	Emoji string
	// Names is who reacted, the reader marked "(you)"; Count is Slack's
	// count, which can be more than the names slk holds.
	Names []string
	Count int
}

// Preview is a link preview on the reader's own message.
type Preview struct {
	ID    int // what Slack's removal names it by
	URL   string
	Label string // its title, else its URL
}

const partMore = "more"

// SetMore renders m into the more part and keeps it when it differs from
// the one held.
func (s *Store) SetMore(m More) {
	emptied := s.since()
	s.keep(emptied, s.render(partMore, "the menu", func() (string, map[string]imageRef) { return renderMore(m), nil }))
}

// renderMore is the more part: data for the page's script, never shown as
// it is. Every string from Slack is escaped.
func renderMore(m More) string {
	if m.ID == "" {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div data-id="%s" data-message="%s" data-pieces="%s" data-tab="%t" data-pane="%t" data-own="%t">`,
		esc(m.ID), esc(m.MessageTS), esc(m.PiecesDigest), m.HerdrTab, m.HerdrPane, m.Own)
	b.WriteString(`<ul class="pieces">`)
	for _, p := range m.Pieces {
		kind := "link"
		if p.Code {
			kind = "code"
		}
		fmt.Fprintf(&b, `<li data-kind="%s" data-text="%s" data-detail="%s">%s</li>`, kind, esc(p.Text), esc(p.Detail), esc(p.Label))
	}
	b.WriteString(`</ul><ul class="links">`)
	for _, l := range m.Links {
		fmt.Fprintf(&b, `<li data-url="%s">%s</li>`, esc(l.URL), esc(l.Where))
	}
	b.WriteString(`</ul><ul class="reacted">`)
	for _, r := range m.Reactions {
		fmt.Fprintf(&b, `<li data-emoji="%s" data-count="%d">`, esc(r.Emoji), r.Count)
		for _, n := range r.Names {
			b.WriteString(`<i>` + esc(n) + `</i>`)
		}
		b.WriteString(`</li>`)
	}
	b.WriteString(`</ul><ul class="previews">`)
	for _, p := range m.Previews {
		fmt.Fprintf(&b, `<li data-preview="%d" data-url="%s">%s</li>`, p.ID, esc(p.URL), esc(p.Label))
	}
	b.WriteString(`</ul></div>`)
	return b.String()
}
