package core

// InboxMessage is a cached message as the page's Inbox reads it: where
// it is, who wrote it and what it says. Text is "" when the cache does
// not hold the message itself.
type InboxMessage struct {
	ChannelID string
	// ChannelType is slk's (channel, private, dm, group_dm, app), ""
	// where the query does not say.
	ChannelType string
	TS          string
	// ThreadTS is the thread the message is in: "" for a message in the
	// conversation, and its own ts for a thread's first message.
	ThreadTS string
	UserID   string
	Text     string
}

// InboxDone is a row of the Inbox the reader marked done by hand: the
// conversation (ThreadTS "") or thread, and the newest ask it held then.
// A newer ask brings the row back.
type InboxDone struct {
	ChannelID string
	ThreadTS  string
	AskTS     string
	// DoneAt is when it was marked, in Unix seconds.
	DoneAt int64
}
