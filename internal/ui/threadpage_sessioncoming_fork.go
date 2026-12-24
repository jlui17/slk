package ui

import (
	"time"

	tea "charm.land/bubbletea/v2"
)

// The panel while a text comes (docs/fork.md, "A reply shows as it is
// written"). Claude writes a reply in pieces, some twenty a second and
// in bursts, and each draw of the panel draws every item it shows. So
// the piece that starts a text draws at once, and a piece that only
// grows one is in the transcript at once and drawn with the others that
// came meanwhile, at most once in comingDrawEvery (T3 Code merges a
// reply's pieces every 50 ms as well). Anything else a session does
// draws at once, with what the text grew by.

// comingDrawEvery is the least time between two draws of a text that
// only grew.
const comingDrawEvery = 50 * time.Millisecond

// comingDraws is the draw owed to the texts that grew.
type comingDraws struct {
	// grew says a coming text grew since the sessions were last drawn;
	// due says a draw for that is on its way (comingDrawMsg).
	grew, due bool
}

// comingDrawMsg says the draw of what coming texts grew by is due.
type comingDrawMsg struct{}

// comingGrew notes that a coming text grew, and no more than that
// changed: its command, with no draw on its way yet, brings one.
func (a *App) comingGrew() tea.Cmd {
	c := &a.follows.comingDraws
	c.grew = true
	if c.due {
		return nil
	}
	c.due = true
	return tea.Tick(comingDrawEvery, func(time.Time) tea.Msg { return comingDrawMsg{} })
}

// comingDraw draws what coming texts grew by, unless a draw since then
// showed it already.
func (a *App) comingDraw() {
	c := &a.follows.comingDraws
	c.due = false
	if c.grew {
		a.followChanged()
	}
}
