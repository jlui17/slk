package gui

import "fmt"

// ActionBeginEdit asks slk for the text an edit of the message the action
// names starts with, as slk's E key starts an edit. slk answers in the
// edit part, only for the user's own message; nothing goes to Slack.
const ActionBeginEdit = "begin-edit"

// ActionEdit saves an edit of the message the action names.
const ActionEdit = "edit"

// BeginEdit is a begin-edit's own fields: none, the target is enough.
type BeginEdit struct{}

// Edit is an edit's own fields.
type Edit struct {
	// Text is the message's new text, as typed in the page's edit box.
	Text string `json:"text"`
}

// EditSource is the text slk starts an edit of a message with: its text
// with mentions as names, as slk's own edit box starts. The page gets it
// only when it begins an edit, never on every message.
type EditSource struct {
	ID        string // the begin-edit action's, so only the page that asked opens the edit
	MessageTS string
	Text      string
}

const partEdit = "edit"

// SetEditSource renders e into the edit part and keeps it when it differs
// from the one held.
func (s *Store) SetEditSource(e EditSource) {
	emptied := s.since()
	s.keep(emptied, s.render(partEdit, "the edit", func() (string, map[string]imageRef) { return renderEditSource(e), nil }))
}

// renderEditSource is the edit part: data for the page's script, never
// shown as it is. The text is the element's text.
func renderEditSource(e EditSource) string {
	return fmt.Sprintf(`<div data-id="%s" data-message="%s">%s</div>`, esc(e.ID), esc(e.MessageTS), esc(e.Text))
}
