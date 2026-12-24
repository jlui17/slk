package sidebar

import (
	"slices"
	"strings"

	"github.com/gammons/slk/internal/text"
)

// A conversation slk opened for the reader without switching to it (the
// page asked while he was busy in the terminal) has to show in the list
// for him to go to. A new direct message has no read state, and the
// filter hides such a one as closed unless it is the conversation on
// screen (IsStale), so slk keeps the row itself until he has gone to
// it. From then on the filter's own rule holds, as it does for a
// conversation slk switched to when it opened. The set is in memory: a
// restart forgets it, and Slack's own state then says what is open.

// KeepUntilVisited keeps the conversation id in the list, whatever its
// read state, until it has been the conversation on screen.
func (m *Model) KeepUntilVisited(id string) {
	if id == "" || id == m.activeID || m.unvisited[id] {
		return
	}
	if m.unvisited == nil {
		m.unvisited = map[string]bool{}
	}
	m.unvisited[id] = true
	m.rebuildFilter()
	m.cacheValid = false
	m.dirty()
}

// keepUnvisited is rebuildFilter's step for those conversations: it
// forgets the one on screen, which he has gone to, and puts back each
// other the read-state filters dropped. The name filter and a
// deactivated peer still hide a row. folded is the name filter, folded.
func (m *Model) keepUnvisited(folded string) {
	delete(m.unvisited, m.activeID)
	if len(m.unvisited) == 0 {
		return
	}
	for i, item := range m.items {
		if !m.unvisited[item.ID] || slices.Contains(m.filtered, i) {
			continue
		}
		if m.filter != "" && !strings.Contains(text.Fold(item.Name), folded) {
			continue
		}
		if m.hidesPeer(item) {
			continue
		}
		m.filtered = append(m.filtered, i)
	}
}
