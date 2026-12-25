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

// menuChoice is one row of an option's menu: the name it sends, its
// words, the word beside them, and the other name of the thread's choice
// that is this row too.
type menuChoice struct{ name, label, tag, also string }

// defaultTag is the word beside the row a session with nothing named
// runs: the model's, and the effort's level.
const defaultTag = "Default"

// menuChoices is the rows of opt's menu. The model's are one per model
// (claudesession.ModelList.Rows). The effort's, once slk knows the level
// the row's model runs at with none named, have no row Default: that
// level's row sends "default" and says Default beside its word; with no
// level known the row Default stays, since slk names no level it was not
// told. That row sends "default" for a session that runs too, so what
// slk keeps for the thread is always "default" and its later sessions
// start with no level named; what claude is told then is the claude
// host's to say (host.py's set_option), which knows whether the session
// started with a level.
func menuChoices(opt claudesession.Option, models claudesession.ModelList, level string) []menuChoice {
	var out []menuChoice
	switch {
	case opt == claudesession.OptionModel:
		for _, r := range models.Rows() {
			c := menuChoice{name: r.Name, label: r.Label, also: r.Also}
			if r.Default {
				c.tag = defaultTag
			}
			out = append(out, c)
		}
	case opt == claudesession.OptionEffort && level != "":
		for _, c := range claudesession.Efforts {
			switch c.Name {
			case claudesession.DefaultOptions.Effort:
			case level:
				out = append(out, menuChoice{name: claudesession.DefaultOptions.Effort, label: c.Label, tag: defaultTag, also: c.Name})
			default:
				out = append(out, menuChoice{name: c.Name, label: c.Label})
			}
		}
	default:
		for _, c := range claudesession.OptionChoices[opt] {
			out = append(out, menuChoice{name: c.Name, label: c.Label})
		}
	}
	return out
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
