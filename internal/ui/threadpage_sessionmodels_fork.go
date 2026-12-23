package ui

import (
	"maps"

	"github.com/gammons/slk/internal/claudesession"
)

// The models' names in the panel (docs/fork.md, "The session's
// options", "The models' names"): slk shows each alias as the model
// Claude Code last said it resolves to, from the claude host's list
// (claudesession.ModelList), and a session's model as the session said
// it. Nothing here reaches the command line: the alias is what slk sends.

// modelsListed takes the host's list, checked, when it sent one: its
// about, its welcome, or the models event of a session that just started.
func (a *App) modelsListed(l claudesession.ModelList) {
	if l == nil {
		return
	}
	l = l.Checked()
	if maps.Equal(l, a.follows.models) {
		return
	}
	a.follows.models = l
	a.followChanged()
}

// modelLabel is the words of the row's model: shown, an alias or what
// the session said it runs on, and when that is no id at all, the
// thread's choice.
func modelLabel(l claudesession.ModelList, shown, choice string) string {
	if label := l.Label(shown); label != "" {
		return label
	}
	return l.Label(choice)
}
