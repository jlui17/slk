package gui

// ActionOpenLinkIn opens a link of the message the action names in a
// second slk, in a new herdr tab (as O does) or a new herdr pane to the
// right (as alt+o does). Only a link slk's O and alt+o offer for the
// message opens.
const ActionOpenLinkIn = "open-link-in"

// Where an open-link-in opens (OpenLinkIn.In).
const (
	InHerdrTab  = "tab"
	InHerdrPane = "pane"
)

// OpenLinkIn is an open-link-in's own fields.
type OpenLinkIn struct {
	URL string `json:"url"`
	In  string `json:"in"`
}
