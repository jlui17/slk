package gui

// Moving between conversations as slk's keys move: each action's target
// names the workspace only, and slk works out where to go from what it
// shows, as its key does.

// ActionWalkUnread opens the next (Step 1) or the previous (Step -1)
// unread conversation in slk's sidebar, as a and A do in slk.
const ActionWalkUnread = "walk-unread"

// ActionWalkMentions opens the next (Step 1) or the previous (Step -1)
// conversation with a mention badge, as Z (Step -1) does in slk.
const ActionWalkMentions = "walk-mentions"

// ActionWalkHistory goes back (Step -1) or forward (Step 1) through the
// conversations slk visited, as ctrl+h and ctrl+l do in slk.
const ActionWalkHistory = "walk-history"

// Walk is a walk's own field: which way, one step.
type Walk struct {
	Step int `json:"step"`
}

// ActionOpenSlackLink opens a Slack message link the user pasted, as
// slk's Open Slack link dialog (P) does: in slk when it is a workspace
// slk is signed in to, switching to that workspace first when it is not
// the active one.
const ActionOpenSlackLink = "open-slack-link"

// OpenSlackLink is the link as the user pasted it. Full says the page
// shows the thread view as it asks: a thread the link opens fills that
// view, so slk lists it in the sidebar when it has no pin (unpinned.go).
type OpenSlackLink struct {
	URL  string `json:"url"`
	Full bool   `json:"full"`
}

// ActionToggleActivity opens slk's Activity view, or leaves it for the
// conversation when slk shows it, as ctrl+a does in slk.
const ActionToggleActivity = "toggle-activity"

// ToggleActivity has no fields of its own.
type ToggleActivity struct{}
