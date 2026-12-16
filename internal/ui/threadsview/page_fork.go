package threadsview

// What slk's web page reads of the Threads view, and the moves it makes
// in it (internal/ui/threadpage_threadsview_fork.go).

// Loading reports that the first page is on its way and nothing is
// loaded.
func (m *Model) Loading() bool { return m.loading }

// Available reports whether Slack answered the last time the list was
// asked for.
func (m *Model) Available() bool { return m.subscriptionsAvailable }

// HasMore reports whether Slack has a page after the loaded rows.
func (m *Model) HasMore() bool { return m.nextCursor != "" }

// RequestNextPage returns the cursor of the page after the loaded rows,
// when Slack has one and it was not asked for yet, and records it as
// asked for, as NextPage does when the end of the list is on screen.
func (m *Model) RequestNextPage() (cursor string, ok bool) {
	if m.nextCursor == "" || m.requested == m.nextCursor {
		return "", false
	}
	m.requested = m.nextCursor
	return m.nextCursor, true
}

// SelectByKey moves the selection to the row of channelID's thread
// threadTS, as a click on it does, and reports whether the list has it.
func (m *Model) SelectByKey(channelID, threadTS string) bool {
	for i, s := range m.summaries {
		if s.ChannelID == channelID && s.ThreadTS == threadTS {
			if m.selected != i {
				m.selected = i
				m.dirty()
			}
			return true
		}
	}
	return false
}
