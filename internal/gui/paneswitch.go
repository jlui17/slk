package gui

// ActionShowPane asks slk to have herdr show one of the two panes full
// size in its tab, with the cursor in it. The page asks only for the
// terminal: the page itself is shown by slk's own key.
const ActionShowPane = "show-pane"

// ShowPane names the pane to show. It names a side, never "the other
// one", so a press that arrives late cannot switch back.
type ShowPane struct {
	Pane string `json:"pane"`
}

// PaneTerminal is slk's own pane, the terminal.
const PaneTerminal = "terminal"

const partPaneSwitch = "pane-switch"

// SetPaneSwitch renders the pane-switch part: whether slk has a terminal
// pane for the page's Terminal button to show, which it has while it runs
// in herdr and the page has a pane of its own there.
func (s *Store) SetPaneSwitch(terminal bool) {
	emptied := s.since()
	s.keep(emptied, s.render(partPaneSwitch, "the switch to the terminal", func() (string, map[string]imageRef) {
		if !terminal {
			return `<i></i>`, nil
		}
		return `<i data-terminal="herdr"></i>`, nil
	}))
}
