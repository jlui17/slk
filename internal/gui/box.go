package gui

import "fmt"

// Box is what the page's reply box needs: the thread a reply goes to, and
// what slk holds for it. The zero Box means no thread is open, and the box
// hides.
type Box struct {
	TeamID    string
	ChannelID string
	ThreadTS  string
	// Channel is the channel's name, for "Also send to #channel".
	Channel string
	// Draft is the text slk's own message box holds for the thread now,
	// Hold why slk takes no writes into it from the page now, and Acks
	// where each page's writes stand (draft.go).
	Draft string
	Hold  string
	Acks  []DraftAck
	// Blocked says why the conversation takes no message from the user,
	// "" when it does.
	Blocked string
	// DirectMessage is a thread in a direct message, with one person, a
	// group or an app (core.IsDirectMessage), where Slack's broadcast
	// checkbox reads "Also send as direct message".
	DirectMessage bool
	// Files is the files slk's box holds to send with the text.
	Files BoxFiles
}

const partBox = "box"

// SetBox renders b into the box part and keeps it when it differs from
// the one held.
func (s *Store) SetBox(b Box) {
	emptied := s.since()
	s.keep(emptied, s.render(partBox, "the box", func() (string, map[string]imageRef) { return renderBox(b), nil }))
}

// renderBox is the box part: data for the page's script, never shown as
// it is. The box itself is the page's, outside every part, so no swap
// touches its text or caret.
func renderBox(b Box) string {
	if b.ThreadTS == "" {
		return `<div data-thread=""></div>`
	}
	// The broadcast checkbox in Slack's words, and the key line's words
	// for Alt+Enter, which sends with the checkbox ticked: the same in
	// short.
	also, alsoKey := "Also send to #"+b.Channel, "Send to channel too"
	if b.DirectMessage {
		also, alsoKey = "Also send as direct message", "Send as direct message too"
	}
	return fmt.Sprintf(`<div data-team="%s" data-thread="%s" %s data-blocked="%s" data-also="%s" data-also-key="%s">%s</div>`,
		esc(b.TeamID), esc(b.ChannelID+"/"+b.ThreadTS), draftData(b.Draft, b.Hold, b.Acks), esc(b.Blocked), esc(also), esc(alsoKey), filesData(b.Files))
}
