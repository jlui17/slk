package thread

// ContentVersion moves when what the thread shows may have changed, and
// not when only the cursor or the scroll moves (Version moves for both).
// It counts every path that has a message render again: dropCache,
// invalidateLayout and markStale. Those are the paths the terminal pane
// itself relies on to redraw a changed message, so a change that
// skipped them would leave the pane stale too. A focus change
// (SetFocused), turning reaction navigation on or off, a theme change
// and an image arriving move it as well, through the same paths: with a
// page reading, each renders the thread once (3.9 ms at 1,000 replies),
// and the store wakes the page only when the HTML comes out different.
func (m *Model) ContentVersion() int64 { return m.marks.content }
