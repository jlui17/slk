package core

// ShowsEditedMark reports whether m is drawn with "(edited)". Slack
// shows the label only on a message a person edited: never on one an
// app posted, which the app rewrites as a matter of course, and never
// on a system notice (Slack changes a huddle's when the huddle ends).
// Both panes and the page ask here.
//
// IsEdited stays what Slack stamped, an app's message included: agent
// tracking reads it to tell an app's edit from a new message.
func (m MessageItem) ShowsEditedMark() bool {
	return m.IsEdited && m.BotID == "" && !IsSystemNoticeSubtype(m.Subtype)
}
