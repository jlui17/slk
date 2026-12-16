package gui

import "fmt"

// Live is what slk says is happening now in the conversation and the
// thread it shows: the line its terminal draws above the conversation's
// box (people typing, apps working) and the one above the thread's box
// (each app's status on that thread). An empty line is nothing
// happening. It changes every few seconds, so it is a part of its own
// and never renders a conversation or a thread again.
type Live struct {
	TeamID string
	// ChannelID is the conversation slk shows, and Channel its line.
	ChannelID string
	Channel   string
	// ThreadChannelID and ThreadTS are the thread open in slk, and
	// Thread its line.
	ThreadChannelID string
	ThreadTS        string
	Thread          string
}

const partLive = "live"

// SetLive renders l into the live part and keeps it when it differs from
// the one held.
func (s *Store) SetLive(l Live) {
	emptied := s.since()
	s.keep(emptied, s.render(partLive, "what is happening now", func() (string, map[string]imageRef) { return renderLive(l), nil }))
}

// renderLive is the live part: each line names the column it belongs to
// (data-place, as slk.place names a column), so a line never shows over
// a conversation or a thread it is not for.
func renderLive(l Live) string {
	return fmt.Sprintf(`<div class="live"><p data-place="%s">%s</p><p data-place="%s">%s</p></div>`,
		esc(l.TeamID+" "+l.ChannelID+"/"), esc(l.Channel),
		esc(l.TeamID+" "+l.ThreadChannelID+"/"+l.ThreadTS), esc(l.Thread))
}
