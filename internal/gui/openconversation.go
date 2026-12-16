package gui

// ActionOpenConversation opens the conversation the action names in slk,
// as Enter on its row in slk's sidebar does. The target names the
// workspace and the conversation (ChannelID), and no thread.
const ActionOpenConversation = "open-conversation"

// OpenConversation has no fields of its own: the target says it all.
type OpenConversation struct{}
