package messages

// ContentVersion moves when what the pane shows may have changed, and not
// when only the cursor or the scroll moves (Version moves for both). It
// counts every path that has a message render again or the entry list
// rebuilt around a new, removed or replaced message: dropCache,
// markStale, markRelayout, and SetMessages and ReplaceEphemeral, which
// change the messages while the cache is already gone. Those are the
// paths the terminal pane itself relies on to redraw a changed message,
// so a change that skipped them would leave the pane stale too. The
// thread page reads it to render the channel only when it changed.
func (m *Model) ContentVersion() int64 { return m.content }

// ChannelName is the name the pane's header shows.
func (m *Model) ChannelName() string { return m.channelName }

// ChannelTopic is the topic the pane's header shows ("" for none).
func (m *Model) ChannelTopic() string { return m.channelTopic }

// ChannelType is the kind of conversation the pane shows: "channel",
// "private", "dm" or "group_dm".
func (m *Model) ChannelType() string { return m.channelType }

// NewLineTS is the ts of the message the pane draws its "── new ──" line
// before (the first one after the last-read mark), or "" when it draws
// none.
func (m *Model) NewLineTS() string {
	if i := unreadLandmarkAt(m.messages, m.lastReadTS); i >= 0 {
		return m.messages[i].TS
	}
	return ""
}
