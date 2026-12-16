package gui

import "strings"

// ActionOpenLink opens a link to a Slack conversation, message or thread
// in slk, as a click on the link in slk's terminal does.
const ActionOpenLink = "open-link"

// OpenLink is an open-link's own field: the link as the page drew it.
type OpenLink struct {
	URL string `json:"url"`
}

// Links is what the page needs to tell which links slk opens itself: the
// Slack subdomains of the active workspace. The page sends slk a click
// on a conversation's or a message's link on one of them, and opens
// every other link itself.
type Links struct {
	Domains []string
}

const partLinks = "links"

// SetLinks renders l into the links part and keeps it when it differs
// from the one held.
func (s *Store) SetLinks(l Links) {
	emptied := s.since()
	s.keep(emptied, s.render(partLinks, "the links", func() (string, map[string]imageRef) { return renderLinks(l), nil }))
}

// renderLinks is the links part: data for the page's script, never
// shown as it is.
func renderLinks(l Links) string {
	return `<div data-domains="` + esc(strings.Join(l.Domains, " ")) + `"></div>`
}
