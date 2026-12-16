package gui

// ActionMarkUnread marks the conversation or thread unread from the
// message the action names, as U on the message does in slk.
const ActionMarkUnread = "mark-unread"

// MarkUnread has no fields of its own: the target says it all.
type MarkUnread struct{}
