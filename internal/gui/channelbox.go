package gui

import "fmt"

// ChannelBox is what the channel's message box needs: the conversation a
// message goes to, and what slk holds for it. The zero ChannelBox means
// slk shows no conversation, and the box hides.
type ChannelBox struct {
	TeamID    string
	ChannelID string
	// Name is the conversation's name, for the box's placeholder.
	Name string
	// DirectMessage is a conversation with one person, a group or an
	// app (core.IsDirectMessage), which Slack names without a #.
	DirectMessage bool
	// Draft, Hold and Acks are as the reply box's (Box).
	Draft string
	Hold  string
	Acks  []DraftAck
	// Blocked says why the conversation takes no message from the user,
	// "" when it does.
	Blocked string
	// Files is as the reply box's.
	Files BoxFiles
}

const partChannelBox = "channel-box"

// SetChannelBox renders b into the channel box part and keeps it when it
// differs from the one held.
func (s *Store) SetChannelBox(b ChannelBox) {
	emptied := s.since()
	s.keep(emptied, s.render(partChannelBox, "the box", func() (string, map[string]imageRef) { return renderChannelBox(b), nil }))
}

// renderChannelBox is the channel box part: data for the page's script,
// as the reply box's part is. data-thread is "<channel>/": no thread.
func renderChannelBox(b ChannelBox) string {
	if b.ChannelID == "" {
		return `<div data-thread=""></div>`
	}
	// The placeholder in Slack's words.
	placeholder := "Message #" + b.Name
	if b.DirectMessage {
		placeholder = "Message " + b.Name
	}
	return fmt.Sprintf(`<div data-team="%s" data-thread="%s" %s data-blocked="%s" data-placeholder="%s">%s</div>`,
		esc(b.TeamID), esc(b.ChannelID+"/"), draftData(b.Draft, b.Hold, b.Acks), esc(b.Blocked), esc(placeholder), filesData(b.Files))
}
