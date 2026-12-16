package gui

// ActionOlder asks for older messages of the conversation the action
// names: the reader scrolled to the top of what the page shows.
const ActionOlder = "older"

// Older has no fields of its own.
type Older struct{}

// ActionNewest says the reader is back at the newest message of the
// conversation the action names, after older ones came in: the page's
// window goes back to the newest.
const ActionNewest = "newest"

// Newest has no fields of its own.
type Newest struct{}
