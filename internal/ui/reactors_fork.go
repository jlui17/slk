package ui

import (
	"reflect"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// Who reacted (L, and the page's More menu) names everyone Slack names,
// as the Slack app does. slk has a name for whoever it has shown a
// message of; someone who only reacted it knew by id, and upstream
// listed her by it for as long as slk ran. Asking who reacted now asks
// Slack who each such person is (askReactorNames), and the list that
// is open takes the name when the answer comes: the terminal's by
// nameShownReactors, the page's by its more part (morePart.feed).

// askReactorNames asks Slack who each person in reactions is whom slk
// has no name for (core.CallsIn.AskName), each once however many
// reactions she left. It is called when a list of who reacted is asked
// for and never when one is drawn again, so the names' arrival asks
// nothing; cmd/slk's resolver sends them to Slack in its batches and
// asks once for someone it is already asking for.
func (a *App) askReactorNames(reactions []messages.ReactionItem) {
	if a.callsIn.AskName == nil {
		return
	}
	asked := map[string]bool{}
	for _, r := range reactions {
		for _, id := range r.UserIDs {
			if !asked[id] && a.userNameFor(id) == id {
				asked[id] = true
				a.callsIn.AskName(a.activeTeamID, id)
			}
		}
	}
}

// showReactors is L's list about to open on reactions: it is kept, to
// draw the list again from when a name arrives, and its people with no
// name are asked for.
func (a *App) showReactors(reactions []messages.ReactionItem) {
	a.reactorsShown = reactions
	a.askReactorNames(reactions)
}

// nameShownReactors draws L's open list again from slk's names, one of
// which just arrived, scrolled where it was.
func (a *App) nameShownReactors() {
	if a.reactionsView.IsVisible() {
		a.reactionsView.SetGroups(a.buildReactionGroups(a.reactorsShown))
	}
}

// pageReacted is who reacted with each of reactions, as the page's More
// menu lists them: L's groups.
func (a *App) pageReacted(reactions []messages.ReactionItem) []gui.Reacted {
	var out []gui.Reacted
	for _, g := range a.buildReactionGroups(reactions) {
		out = append(out, gui.Reacted{Emoji: g.Emoji, Names: g.Users, Count: g.Count})
	}
	return out
}

// nameReactors gives the answer the page holds the names that arrived
// since it was made or last named, and reports whether any of its
// people is named otherwise now. A name of someone who did not react
// changes nothing.
func (m *morePart) nameReactors(a *App) bool {
	names := a.namesVersion()
	if names == m.names {
		return false
	}
	m.names = names
	reacted := a.pageReacted(m.reactions)
	if reflect.DeepEqual(reacted, m.answer.Reactions) {
		return false
	}
	m.answer.Reactions = reacted
	return true
}

// namesVersion is the version of slk's names, which moves with each
// name that arrives.
func (a *App) namesVersion() uint64 {
	if a.userNames == nil {
		return 0
	}
	return a.userNames.Version()
}
