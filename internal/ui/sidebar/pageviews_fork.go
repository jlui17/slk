package sidebar

// PageViews is the sidebar's Threads, Drafts and Activity rows as the
// page's channel list shows them: each row's count as the sidebar draws
// it, and the row the sidebar marks as what the message pane shows.
type PageViews struct {
	Threads, Drafts, Activity int
	// Active is "threads", "drafts" or "activity", "" while the pane
	// shows a conversation.
	Active string
}

// PageViews is the sidebar's view rows now.
func (m *Model) PageViews() PageViews {
	v := PageViews{Threads: m.threadsUnread, Drafts: m.draftsCount, Activity: m.activityUnread}
	switch m.activeView {
	case viewThreads:
		v.Active = "threads"
	case viewDrafts:
		v.Active = "drafts"
	case viewActivity:
		v.Active = "activity"
	}
	return v
}
