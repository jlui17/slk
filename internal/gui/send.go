package gui

// ActionSend posts a message to the conversation the action names, with
// no thread: what the channel's message box sends.
const ActionSend = "send"

// ChannelMessage is a channel message's own fields.
type ChannelMessage struct {
	Text string `json:"text"`
	// Files is as a reply's.
	Files []BoxFile `json:"files"`
}
