package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Fast mode (docs/fork.md, "The session's options", "Fast mode"): the
// same model answering faster at a higher price, so it is off unless
// the reader turns it on for a thread, and the row says plainly when it
// is on. It is set when a session starts (the claude host puts
// "fastMode" in the session's --settings), offered only for a model
// Claude Code lists with it, and goes off, with a line saying so, when
// the reader chooses a model without it.

// atOfferedSpeed is o at the speed slk starts it with: standard when
// Claude Code lists no fast mode for o's model, whatever the thread
// keeps. What the row shows, what Start sends back and what the host
// gets are this.
func (f *follows) atOfferedSpeed(o claudesession.Options) claudesession.Options {
	if o.Fast == "on" && !f.models.OffersFast(o.Model) {
		o.Fast = "off"
	}
	return o
}

// fastRefusal is why a choice of the speed is refused: a session runs
// (it is set at start), or Claude Code lists no fast mode for the model.
func (f *follows) fastRefusal(k pinned.Key, opt claudesession.Option, name string, own bool) string {
	switch {
	case opt != claudesession.OptionFast:
		return ""
	case f.running(k):
		return "Speed is set when a session starts: stop this one, choose, then start a new one."
	case name == "on" && !f.models.OffersFast(f.rowChoice(k, own).Model):
		return "Claude Code lists no fast mode for this model, so nothing changed."
	}
	return ""
}

// fastOffWith turns k's fast mode off as the reader chooses a model
// Claude Code lists without it (opt and name are that choice, not yet
// kept), in the choice of the row he chose in (own: the session's
// record, else the thread's kept options), and notes the line the row
// then says. Nil when the choice leaves the speed as it is.
func (a *App) fastOffWith(k pinned.Key, opt claudesession.Option, name string, own bool) tea.Cmd {
	f := &a.follows
	if opt != claudesession.OptionModel || f.rowChoice(k, own).Fast != "on" || f.models.OffersFast(name) {
		return nil
	}
	if f.fastWentOff == nil {
		f.fastWentOff = map[pinned.Key]string{}
	}
	f.fastWentOff[k] = "Fast mode is off: " + f.models.Label(name) + " has none."
	if own {
		return a.keepOwnRowOption(k, claudesession.OptionFast, "off") // threadpage_sessionrecord_fork.go
	}
	return a.keepChoice("", k, claudesession.OptionFast, "off")
}

// rowChoice is the options of the row the reader chose in: the session's
// own (own: what its continue runs with), or a new session's.
func (f *follows) rowChoice(k pinned.Key, own bool) claudesession.Options {
	if own {
		c, _ := f.continueOptions(k) // threadpage_sessionrecord_fork.go
		return c
	}
	return f.shownChoice(k)
}

// fastRow is the speed's row, which is in the model's button and menu;
// shows is false when the panel has nothing to say of it. With no
// session running: Standard or Fast, only for a model Claude Code lists
// with fast mode. While one runs it is set (Fixed: the menu says it in
// one row that cannot be chosen), and the button says what claude said
// of it in its answer to the host's initialize request, asked for or
// not: a session that is fast always says so. One started fast whose
// claude has not answered yet says "Fast pending", and one whose claude
// left it off "Fast unavailable", each with a line in the menu that
// says so (Note). A session at standard speed on a model with fast mode
// says Standard in the menu alone; on a model without fast mode it
// names no speed.
func fastRow(r gui.SessionOptionRow, running bool, t *claudesession.Transcript, choice claudesession.Options, models claudesession.ModelList) (gui.SessionOptionRow, bool) {
	r.In, r.Said = string(claudesession.OptionModel), true
	if running {
		r.Fixed = true
		asked := t.Options.Fast == "on"
		switch {
		case t.Fast == "on":
			r.Value = "Fast"
		case t.Fast == "cooldown":
			r.Value = "Fast paused"
		case asked && t.Fast == "":
			r.Value, r.Note = "Fast pending", "Claude Code has not confirmed it yet."
		case !models.HasFast(t.Options.Model):
			// Set to a model without fast mode, a session that ran fast
			// says off: there is no speed to name.
			return r, false
		case asked:
			r.Value, r.Note = "Fast unavailable", "Claude Code did not turn it on."
		default:
			r.Value, r.Said = "Standard", false
		}
		return r, true
	}
	if !models.OffersFast(choice.Model) {
		return r, false
	}
	r.Value, r.Said = "Fast", choice.Fast == "on"
	for _, c := range claudesession.Fasts {
		r.Choices = append(r.Choices, gui.SessionOptionChoice{Name: c.Name, Label: c.Label, Chosen: c.Name == choice.Fast})
	}
	return r, true
}
