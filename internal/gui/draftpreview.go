package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/core"
)

// The draft preview (draftpreview.js): Ctrl+R in a message box, or its
// Preview button, shows above the box what its text will look like once
// sent, as slk's Ctrl+R does in the terminal. slk converts the text as a
// send does and this package draws it with the renderer that draws every
// message, so the page has no second renderer.

// ActionDraftPreview asks slk for the preview of a box's text. It
// changes nothing; its answer is the draft-preview part.
const ActionDraftPreview = "draft-preview"

// DraftPreviewAsk is the preview's own fields: the box's text, and the
// page's count of its asks, which the answer carries back so the page
// shows only the answer to its last one.
type DraftPreviewAsk struct {
	Seq  uint64 `json:"seq"`
	Text string `json:"text"`
	// Edited asks for the text as an edit's save will read: a message's
	// text whatever it starts with, with the edited mark where slk
	// draws it (edit.js shows it while the save is on its way).
	Edited bool `json:"edited"`
}

// DraftPreview is the preview of one box's text: its place, the ask it
// answers, and either a note saying why there is nothing to draw (a
// slash command, a caption sent as typed, nothing typed) or the message
// as slk would send it, drawn with the names and emoji of the thread.
type DraftPreview struct {
	TeamID, ChannelID, ThreadTS string
	Seq                         uint64
	Edited                      bool
	Note                        string
	Message                     core.MessageItem
	UserNames                   map[string]string
	ChannelNames                map[string]string
	UserGroups                  map[string]string
	EmojiCustoms                map[string]string
}

const partDraftPreview = "draft-preview"

// SetDraftPreview renders p into the draft-preview part. It reads p
// only during the call.
func (s *Store) SetDraftPreview(p DraftPreview) {
	emptied := s.since()
	s.keep(emptied, s.render(partDraftPreview, "the draft preview", func() (string, map[string]imageRef) { return renderDraftPreview(p) }))
}

// renderDraftPreview is the draft-preview part: the body a message with
// p's text and blocks draws, as renderer.message draws it.
func renderDraftPreview(p DraftPreview) (string, map[string]imageRef) {
	r := &renderer{t: Thread{UserNames: p.UserNames, ChannelNames: p.ChannelNames, UserGroups: p.UserGroups, EmojiCustoms: p.EmojiCustoms}, images: map[string]imageRef{}}
	var b strings.Builder
	fmt.Fprintf(&b, `<div data-team="%s" data-channel="%s" data-thread="%s" data-seq="%d">`, esc(p.TeamID), esc(p.ChannelID), esc(p.ThreadTS), p.Seq)
	if p.Note != "" {
		fmt.Fprintf(&b, `<p class="dp-note">%s</p>`, esc(p.Note))
	} else {
		b.WriteString(`<div class="body">` + r.bodyText(p.Message, p.Edited) + `</div>`)
	}
	b.WriteString(`</div>`)
	return b.String(), r.images
}
