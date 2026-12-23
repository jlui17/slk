package ui

import (
	"time"

	tea "charm.land/bubbletea/v2"
)

// fetchedEmpty holds, by conversation, when this slk's own fetch of it
// last answered that Slack has no messages there. An opening takes a
// fresh synced stamp with no cached rows as fresh only on this word
// (fetchedEmptyLately): the stamp alone, which any slk on the cache and
// any build of it writes, cannot tell an empty conversation from one
// whose messages were not kept or could not be read. It is in memory
// only, so it never speaks for another process's fetch.
type fetchedEmpty map[string]time.Time

// fetchedEmptyStep runs before each update. It notes a fetch that
// answered an empty conversation, and drops the note when the fetch
// answers messages, when a message arrives there, and when one is sent
// there: the conversation is then no longer empty, whatever the cache
// holds of it. A fetch that failed (nil Messages) says nothing.
func (a *App) fetchedEmptyStep(msg tea.Msg) {
	switch m := msg.(type) {
	case MessagesLoadedMsg:
		switch {
		case m.Messages == nil:
		case len(m.Messages) == 0:
			if a.fetchedEmpty == nil {
				a.fetchedEmpty = fetchedEmpty{}
			}
			a.fetchedEmpty[m.ChannelID] = time.Now()
		default:
			delete(a.fetchedEmpty, m.ChannelID)
		}
	case NewMessageMsg:
		delete(a.fetchedEmpty, m.ChannelID)
	case SendMessageMsg:
		delete(a.fetchedEmpty, m.ChannelID)
	case MessageSentMsg:
		delete(a.fetchedEmpty, m.ChannelID)
	}
}

// fetchedEmptyLately says whether this slk's own fetch answered that
// channelID is empty within the time a fresh cache lasts
// (cacheFreshThreshold) and since the last reconnect.
func (a *App) fetchedEmptyLately(channelID string) bool {
	at, noted := a.fetchedEmpty[channelID]
	return noted && time.Since(at) < cacheFreshThreshold && a.syncedAfterWatermark(at.Unix())
}
