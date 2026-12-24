package ui

import (
	"strings"

	"github.com/gammons/slk/internal/core"
)

// hiddenWho names the person of a rule in a list of hidden people
// (:suppressed's, and the page's): slk's own name for her when it has
// one, else the name her hide wrote in the rule's note with her id
// beside it, and her id alone only for a rule whose note holds no name.
// Upstream names her by the note only for a rule for everywhere, so a
// person hidden in one conversation whom slk has no name for was listed
// by her id.
func (a *App) hiddenWho(r core.SuppressRule) string {
	if name := a.userNameFor(r.AuthorID); name != r.AuthorID {
		return name
	}
	if name := hiddenNoteName(r); name != "" && name != r.AuthorID {
		return name + " (" + r.AuthorID + ")"
	}
	return r.AuthorID
}

// hiddenNoteName is the name a hide wrote in its rule's note (cmdSuppress,
// pageHideAuthor): the whole note of a rule for everywhere, and of a rule
// for one conversation what stands ahead of its place, which starts with
// " in " and holds no " in " after that ("in this conversation", "in
// #kiosk-ops"), so a name with " in " in it is kept whole. A note written
// by hand in config.toml that names no place is taken whole, as
// upstream takes the note of a rule for everywhere.
func hiddenNoteName(r core.SuppressRule) string {
	if r.ChannelID == "" {
		return r.Note
	}
	if i := strings.LastIndex(r.Note, " in "); i >= 0 {
		return r.Note[:i]
	}
	return r.Note
}

// hideNames is what a hide of msg's author from the page calls her:
// name, which its rule's note keeps, and who, which its sentence says.
// Both are the name the message carries when it carries one. A row
// carries her id there only while slk has no name for her (a row takes
// slk's name as it enters a pane and when the name arrives:
// messages.WithKnownNames, PatchUserName); then an earlier hide of her,
// in another conversation, may have written one, which the note keeps
// and the sentence says as the list does, with her id beside it
// (hiddenWho). With no name anywhere both are her id.
func (a *App) hideNames(msg core.MessageItem) (name, who string) {
	if msg.UserName != "" && msg.UserName != msg.UserID {
		return msg.UserName, msg.UserName
	}
	if name := a.userNameFor(msg.UserID); name != msg.UserID {
		return name, name
	}
	for _, r := range a.suppression.Rules(a.activeTeamID).Rules() {
		if name := hiddenNoteName(r); r.AuthorID == msg.UserID && name != "" && name != r.AuthorID {
			return name, a.hiddenWho(r)
		}
	}
	return msg.UserID, msg.UserID
}

// askHiddenNames asks Slack for each hidden person of the workspace slk
// shows whom slk has no name for (core.CallsIn.AskName), so the list
// can drop the note's name and the id for slk's own. The resolver asks
// once for each and answers nothing for one it cannot find.
func (a *App) askHiddenNames() {
	if a.callsIn.AskName == nil {
		return
	}
	for _, r := range a.suppression.Rules(a.activeTeamID).Rules() {
		if a.userNameFor(r.AuthorID) == r.AuthorID {
			a.callsIn.AskName(a.activeTeamID, r.AuthorID)
		}
	}
}
