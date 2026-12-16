package gui

// ActionOpenThread opens in slk the thread of the channel message the
// action names, as Enter on the message does in slk.
const ActionOpenThread = "open-thread"

// ActionCloseThread closes the thread the action names in slk, as q does.
const ActionCloseThread = "close-thread"

// OpenThread and CloseThread have no fields of their own: the target
// says it all.
type (
	OpenThread  struct{}
	CloseThread struct{}
)
