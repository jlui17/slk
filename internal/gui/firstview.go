package gui

import "bytes"

// The frame's first view (docs/fork.md, "Pinned threads"). The markup
// sets it, before any script runs, and slk.pinned.view changes it after.
// It follows what slk says is open: the thread view when a pinned thread
// is open, so a reload of the tab shows that thread with its session
// beside it, as slk has it; else plain Slack.
const (
	frameInSlack  = `<div class="frame" id="frame" data-view="slack">`
	frameInThread = `<div class="frame" id="frame" data-view="thread">`
)

// openPinned is the open pinned thread's key as the pinned part last
// named it, "" when none is open.
func (s *Store) openPinned() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.jumpPins.Open
}

// firstView is page, the frame as SetMoves made it, in the view a page
// loaded now starts in.
func (s *Server) firstView(page []byte) []byte {
	if s.store.openPinned() == "" {
		return page
	}
	return bytes.Replace(page, []byte(frameInSlack), []byte(frameInThread), 1)
}
