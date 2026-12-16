package gui

// The actions on a pinned thread's Claude Code session. Each names the
// thread by its Target: slk takes the command, the folder and the link
// from its config and from Slack, never from the page. A prompt's text
// and an answer go to the session as the reader's words.
const (
	// ActionStartSession starts a Claude Code session on the Mac that
	// follows the thread.
	ActionStartSession = "start-session"
	// ActionSendToSession sends the reader's prompt (SessionPrompt).
	ActionSendToSession = "send-to-session"
	// ActionAnswerSession answers the session's open permission ask
	// (SessionAnswer).
	ActionAnswerSession = "answer-session"
	// ActionInterruptSession ends the turn the session is in.
	ActionInterruptSession = "interrupt-session"
	// ActionStopSession ends the session.
	ActionStopSession = "stop-session"
)

// SessionPrompt is a send-to-session's own field: the reader's prompt.
type SessionPrompt struct {
	Text string `json:"text"`
}

// SessionAnswer is an answer-session's own fields: the ask the page
// drew (its request id, which slk and the claude host answer only while
// that ask is the open one), allow or deny, and the reader's words for a
// deny.
type SessionAnswer struct {
	Request string `json:"request"`
	Allow   bool   `json:"allow"`
	Text    string `json:"text"`
}
