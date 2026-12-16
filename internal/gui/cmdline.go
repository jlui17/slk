package gui

import (
	"fmt"
	"strings"
)

// slk's ":" command line on the page (cmdline.js): ":" opens a field in
// the key line, Tab completes a command's name as slk's prompt does, and
// Enter runs the line. slk decides what each of its commands does from
// the page (CommandName.Kind); the page runs the ones it routes to an
// action it has, and sends the rest as ActionCommandLine.

// ActionCommandLine runs one line of slk's ":" command line, through
// slk's own handler for the command, when slk lets the page run it.
const ActionCommandLine = "command-line"

// CommandLine is the command line's own field: the line as typed,
// without the ":".
type CommandLine struct {
	Line string `json:"line"`
}

// What a command does from the page.
const (
	CommandRuns    = "run"    // slk runs it through its handler (ActionCommandLine)
	CommandRoutes  = "route"  // the page runs the action of its own that does the same
	CommandRefused = "refuse" // slk refuses it, saying why
)

// CommandName is one of slk's ":" commands and what it does from the
// page.
type CommandName struct {
	Name, Kind string
}

const partCommandLine = "command-line"

// SetCommandNames renders slk's command names, in the order given, into
// the command-line part.
func (s *Store) SetCommandNames(names []CommandName) {
	emptied := s.since()
	s.keep(emptied, s.render(partCommandLine, "the command line", func() (string, map[string]imageRef) { return renderCommandNames(names), nil }))
}

// renderCommandNames is the command-line part: data for the page's
// script, never shown as it is.
func renderCommandNames(names []CommandName) string {
	var b strings.Builder
	b.WriteString(`<div>`)
	for _, n := range names {
		fmt.Fprintf(&b, `<i data-name="%s" data-kind="%s"></i>`, esc(n.Name), esc(n.Kind))
	}
	b.WriteString(`</div>`)
	return b.String()
}
