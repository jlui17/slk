package main

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/usernames"
)

// newUserNameStore is upstream's constructor for its engine-side name
// store, kept for upstream's tests: the fork's workspaces hold an
// internal/usernames.Store instead (see docs/fork.md).
func newUserNameStore(seed map[string]string) *usernames.Store { return usernames.FromMap(seed) }

// resolvedAs reports whether sent holds a UserResolvedMsg naming userID
// displayName in teamID: what upstream's tests read back from the
// resolver's direct store write, which the fork leaves to the UI.
func resolvedAs(sent []tea.Msg, teamID, userID, displayName string) bool {
	for _, m := range sent {
		if r, ok := m.(ui.UserResolvedMsg); ok && r.TeamID == teamID && r.UserID == userID && r.DisplayName == displayName {
			return true
		}
	}
	return false
}
