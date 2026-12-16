package gui

import "fmt"

// Landing is a message the page selects once it shows it: one an action
// of the page's moved slk to (a pin, a search match), by slk's own path
// for it. Gen moves with every landing, so the page selects each once.
type Landing struct {
	Gen                 uint64
	TeamID, ChannelID   string
	ThreadTS, MessageTS string // ThreadTS "" for a message in the conversation
}

const partLanding = "landing"

// SetLanding renders l into the landing part and keeps it when it
// differs from the one held.
func (s *Store) SetLanding(l Landing) {
	emptied := s.since()
	s.keep(emptied, s.render(partLanding, "the landing", func() (string, map[string]imageRef) { return renderLanding(l), nil }))
}

// renderLanding is the landing part: data for the page's script.
func renderLanding(l Landing) string {
	if l.Gen == 0 {
		return ""
	}
	return fmt.Sprintf(`<div data-gen="%d" data-place="%s %s/%s" data-ts="%s"></div>`,
		l.Gen, esc(l.TeamID), esc(l.ChannelID), esc(l.ThreadTS), esc(l.MessageTS))
}
