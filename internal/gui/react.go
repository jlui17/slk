package gui

// ActionReact toggles the reader's reaction on the message it names: it
// adds the emoji when they have not reacted with it, and takes it off
// when they have, as a click on a reaction in slk does.
const ActionReact = "react"

// React is a reaction's own fields.
type React struct {
	// Emoji is the emoji's name as Slack records it, without colons: a
	// reaction's own name, or the picker's choice as the terminal's
	// picker sends it (EmojiFound.React).
	Emoji string `json:"emoji"`
}
