package gui

// ActionReply posts a reply to the thread the action names.
const ActionReply = "reply"

// Reply is a reply's own fields.
type Reply struct {
	Text string `json:"text"`
	// Broadcast is "Also send to #channel".
	Broadcast bool `json:"broadcast"`
	// Files is the files the page showed in the box (files.go).
	Files []BoxFile `json:"files"`
}
