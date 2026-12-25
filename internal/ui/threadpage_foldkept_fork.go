package ui

import (
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// The dialog of Folded messages has its rule counted again at each key
// typed in it, over the same messages: reading them draws each one, and
// the count itself is a small part of that. slk keeps the last column it
// read.

// foldColumn is a column as a draw of it stands: the page draws it again
// when one of these moves (threadPageFed, channelPageFed), so messages
// kept under it are the ones the page shows.
type foldColumn struct {
	target  gui.Target
	pane    *messages.Model // nil for the thread
	content int64           // the thread panel's or the pane's ContentVersion
	clock24 bool
	day     int // a date in a message reads "today" by it
}

type keptFoldShown struct {
	column foldColumn
	shown  gui.FoldShown
}

// foldShownOnce is what read answers for the column t names, whose
// messages pane holds (nil for the thread), read again only once the
// column moved.
func (a *App) foldShownOnce(t gui.Target, pane *messages.Model, read func() gui.FoldShown) gui.FoldShown {
	column := foldColumn{target: gui.Target{TeamID: t.TeamID, ChannelID: t.ChannelID, ThreadTS: t.ThreadTS}, pane: pane,
		content: a.threadPanel.ContentVersion(), clock24: messages.Clock24(), day: today(a.now())}
	if pane != nil {
		column.content = pane.ContentVersion()
	}
	if kept := &a.threadPage.folds.kept; kept.column != column {
		*kept = keptFoldShown{column: column, shown: read()}
	}
	return a.threadPage.folds.kept.shown
}
