package ui

import (
	"strconv"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// slk's ":" command line on the page (cmdline.js). The page completes a
// command's name from slk's own table (commands), sorted as slk's Tab
// completes it, and every one of slk's commands has its decision here:
// slk runs it from the page through its own handler, the page runs the
// action of its own that does the same (header.js's menu, the views, All
// keys), or slk refuses it, saying why. A name with no decision is
// refused: nothing runs from the page that this table does not name
// (TestPageCommandLineDecidesEveryCommand).

// pageCommandRule is what one of slk's commands does from the page: run
// (slk runs it), refuse (why slk does not), or neither (the page routes
// it to an action of its own).
type pageCommandRule struct {
	run    func(a *App, args commandArgs) (tea.Cmd, pageOutcome)
	refuse string
}

func (r pageCommandRule) kind() string {
	switch {
	case r.run != nil:
		return gui.CommandRuns
	case r.refuse != "":
		return gui.CommandRefused
	}
	return gui.CommandRoutes
}

const notWindows = "slk's windows split and close in the terminal; the page shows its own columns."

// pageCommandRules is every command in slk's table and what it does from
// the page. Routed ones (cmdline.js's routes) run what the page has for
// them: ws the workspace menu, activity and drafts the views, help All
// keys, marks the marks list, pins and bookmarks the page's view of them,
// and the header menu's items for huddle, reload, agent, retitle,
// suppress and suppressed.
var pageCommandRules = map[string]pageCommandRule{
	"version":  {run: (*App).pageCmdVersion},
	"delmarks": {run: (*App).pageCmdDelMarks},

	"ws":         {},
	"activity":   {},
	"drafts":     {},
	"help":       {},
	"huddle":     {},
	"reload":     {},
	"agent":      {},
	"retitle":    {},
	"suppress":   {},
	"suppressed": {},
	"marks":      {},
	"pins":       {},
	"bookmarks":  {},

	"sp":      {refuse: notWindows},
	"vsp":     {refuse: notWindows},
	"q":       {refuse: notWindows},
	"only":    {refuse: notWindows},
	"on":      {refuse: notWindows},
	"compact": {refuse: "Compact changes the terminal's look; the page keeps its own."},
}

// pageCommandNames is slk's command names, sorted as its Tab completion
// lists them (matchingCommands), each with what it does from the page.
func pageCommandNames() []gui.CommandName {
	names := matchingCommands("")
	out := make([]gui.CommandName, 0, len(names))
	for _, n := range names {
		r, ok := pageCommandRules[n]
		if !ok {
			r = pageCommandRule{refuse: "The page cannot run :" + n + "."}
		}
		out = append(out, gui.CommandName{Name: n, Kind: r.kind()})
	}
	return out
}

// pageCommandLine runs one line of the page's command line: its command
// through slk's handler when the table says it runs, else refused with
// the table's reason, or, for a name slk does not have, the words of
// slk's own prompt.
func (a *App) pageCommandLine(act gui.Action) (tea.Cmd, pageOutcome) {
	name, args, ok := splitCommandLine(act.Args.(*gui.CommandLine).Line)
	if !ok {
		return nil, refused("Type a command after the colon.")
	}
	if _, known := commands[name]; !known {
		return nil, refused("Unknown command: " + shownCommandName(name) + ".")
	}
	r, ok := pageCommandRules[name]
	switch {
	case !ok:
		return nil, refused("The page cannot run :" + name + ".")
	case r.refuse != "":
		return nil, refused(r.refuse)
	case r.run == nil:
		return nil, refused("The page runs :" + name + " itself; slk was asked nothing.")
	}
	return r.run(a, args)
}

// shownCommandName is name as the page's refusal shows it: its first 32
// characters, and a control character as its Go escape (\x00), so a
// name of any length or bytes shows as one short line.
func shownCommandName(name string) string {
	r := []rune(name)
	more := ""
	if len(r) > 32 {
		r, more = r[:32], "…"
	}
	q := strconv.QuoteToGraphic(string(r))
	return q[1:len(q)-1] + more
}

// pageCmdVersion is :version: cmdVersion, whose toast is the outcome's
// reason. It changes nothing, so no busy terminal refuses it.
func (a *App) pageCmdVersion(args commandArgs) (tea.Cmd, pageOutcome) {
	cmd, said := a.toastOf(func() tea.Cmd { return cmdVersion(a, args) })
	return cmd, saying(said)
}

// pageCmdDelMarks is :delmarks: cmdDelMarks, the marks store's own delete
// by letter, which the terminal's marks list deletes through too. As in
// the terminal it says nothing unless a delete failed. The marks list
// reads the store again.
func (a *App) pageCmdDelMarks(args commandArgs) (tea.Cmd, pageOutcome) {
	cmd, said := a.toastOf(func() tea.Cmd { return cmdDelMarks(a, args) })
	a.pageMarksChanged()
	if said != "" {
		return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Failed, Reason: said}}
	}
	return cmd, saying("")
}

// commandLinePart feeds slk's command names once a page reads: the table
// does not change while slk runs.
type commandLinePart struct{ fed bool }

func (c *commandLinePart) forget() { c.fed = false }

func (c *commandLinePart) feed(a *App) {
	if c.fed {
		return
	}
	c.fed = true
	a.threadPage.store.SetCommandNames(pageCommandNames())
}
