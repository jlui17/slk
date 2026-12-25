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
	// ActionReadSessionOptions asks slk for the thread's kept options, so
	// its panel shows them before the thread's first session starts.
	ActionReadSessionOptions = "read-session-options"
	// ActionSetSessionOption chooses one of the session's options
	// (SessionOption): its model, effort or permission mode.
	ActionSetSessionOption = "set-session-option"
	// ActionContinueSession resumes the thread's stopped session (claude
	// --resume): its Target and SessionStart.
	ActionContinueSession = "continue-session"
)

// SessionStart is a start-session's or continue-session's own fields.
// Shown is the options the panel's row showed when the reader pressed
// Start or Continue (its part's data-choice), which slk runs with only
// if they are still what the row shows. Text is a start-session's alone:
// the reader's first message, which the session starts with as its
// first prompt. With no text, or a null one, the start is a follow, and
// its first prompt is [claude_code]'s first_message with Slack's link to
// the thread. A text that is there and empty is no follow: slk refuses
// it, so an empty box never starts one.
type SessionStart struct {
	Shown string  `json:"shown"`
	Text  *string `json:"text"`
}

// SessionOption is a set-session-option's own fields: the option
// ("model", "effort", "mode") and the value's name, which slk and the
// claude host each check against their own table.
//
// For names the panel the reader chose in, since a stopped session slk
// can continue has two, each with a choice of its own: the session's own
// row (SessionPanel.For: when it began) and the new session's panel
// (SessionForNew). slk refuses a name that is not one the thread's panel
// has now, so a choice made as the panel changed changes nothing, and a
// choice for one never changes the other: Bypass permissions chosen for
// a new session does not arm the stopped one's continue, nor the
// reverse.
type SessionOption struct {
	Option string `json:"option"`
	Value  string `json:"value"`
	For    string `json:"for"`
}

// SessionForNew is SessionOption.For, and SessionPanel.For, of a row
// whose options a new session starts with: before a thread's first
// session, beside a stopped one slk cannot continue, and in the new
// session's panel beside one it can.
const SessionForNew = "new"

// SessionPrompt is a send-to-session's own field: the reader's prompt.
type SessionPrompt struct {
	Text string `json:"text"`
	// Shown is the options the row showed as the reader sent it, for a
	// session that comes back (SessionPanel.ComesBack): his message starts
	// it again only with what he saw, as Start and Continue do
	// (SessionStart.Shown). "" for a running session, which it changes
	// nothing of.
	Shown string `json:"shown,omitempty"`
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
