package gui

import (
	"fmt"
	"regexp"
	"strings"
	"unicode"

	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/slackurl"
)

// t3slack, the app's command for a shell (docs/fork.md, "t3slack: the
// app from a shell"): a command asks the running slk gui for one thing
// over a socket file in slk's data dir, one JSON line in and one out.
// These are the two lines, and the words both ends say. The commands and
// their help are in clicommands.go. slk's ":" command line on the page is
// another thing (cmdline.go).

// CLIRequest is one request. Op names a command of CLICommands and
// nothing of the page's actions: what slk does for each is fixed in
// internal/ui (threadpage_cli_fork.go).
type CLIRequest struct {
	Op string `json:"op"`
	// Links are Slack message links, each to a thread's root or to a reply
	// in it.
	Links []string `json:"links,omitempty"`
	// Group is the thread group's name, "" for none.
	Group string `json:"group,omitempty"`
	// DryRun asks what a pin or a fold would do, and for no change.
	DryRun bool `json:"dry_run,omitempty"`
	// The fields of the commands of Folded messages (clifold.go): the
	// rule a fold asks for, whether its conditions come from the message
	// its link names, and the id of the rule fold-off and fold-on turn.
	Rule   *foldrules.Rule `json:"rule,omitempty"`
	Like   bool            `json:"like,omitempty"`
	RuleID string          `json:"rule_id,omitempty"`
}

// CLIReply is slk's answer.
type CLIReply struct {
	// Incomplete is why the request cannot be done as written, "" when it
	// can: the command prints it with its help.
	Incomplete string `json:"incomplete,omitempty"`
	// Failed is why slk did nothing of the request, "" when it did.
	Failed string `json:"failed,omitempty"`
	// TimedOut says slk took the request and had not finished it in time:
	// it may still happen.
	TimedOut bool `json:"timed_out,omitempty"`
	// Threads is one row per thread, in the order asked or listed.
	Threads []CLIThread `json:"threads,omitempty"`
	// NotDone is each link slk did not do all of the request for, and why.
	NotDone []CLINotDone `json:"not_done,omitempty"`
	// Rules is one row per rule of Folded messages, and Count what a
	// fold's rule matches where its link points (clifold.go).
	Rules []CLIFoldRule `json:"rules,omitempty"`
	Count *CLIFoldCount `json:"count,omitempty"`
}

// What happened to a thread a pin named (CLIThread.What).
const (
	CLIPinned        = "pinned"         // it was not pinned, and is; in the group, when one was named
	CLIGrouped       = "grouped"        // it was pinned, and its group changed
	CLIAlreadyPinned = "already pinned" // nothing changed
	CLIWouldPin      = "would pin"      // CLIPinned, under a dry run
	CLIWouldGroup    = "would group"    // CLIGrouped, under a dry run
)

// Where a pinned thread sits in the sidebar (CLIThread.State).
const (
	CLINeeds   = "needs"
	CLIList    = "list"
	CLIWorking = "working"
	CLISnoozed = "snoozed"
	CLISettled = "settled"
)

// CLIThread is one pinned thread: a line of a command's output.
type CLIThread struct {
	What      string `json:"what,omitempty"`  // a pin's answer
	State     string `json:"state,omitempty"` // a listing's
	Workspace string `json:"workspace"`
	Channel   string `json:"channel"`
	Thread    string `json:"thread"`
	Group     string `json:"group"` // its thread group's name, "" for none
	Title     string `json:"title,omitempty"`
}

// What slk did not do for a link (CLINotDone.What).
const (
	CLINotPinned  = "not pinned"
	CLINotGrouped = "not grouped" // it is pinned, and its group did not change
)

// CLINotDone is a link slk did not do all of the request for, and why,
// in a sentence.
type CLINotDone struct {
	What string `json:"what"`
	Link string `json:"link"`
	Why  string `json:"why"`
}

// What a command that is not complete lacks: one line, said before the
// help, by the command and by slk when a request reaches it another way.
const (
	CLINoCommand  = "no command given."
	CLINoLink     = "no link given. Give one Slack link or more."
	CLINoGroup    = "--group needs a name."
	CLINoTestApp  = "--test-app is for tools/t3slack, which picks the app to talk to. slk run directly talks to its own."
	cliNotALink   = "not a link to a Slack message: "
	cliUnknownCmd = "unknown command: "
	cliUnknownOpt = "unknown option: "
	cliNoArgument = "takes no argument: "
)

// CLILink is link as a pin takes it: a link to a Slack message
// (slackurl.Parse), whose thread_ts, when it has one, is a Slack
// timestamp.
func CLILink(link string) (slackurl.Permalink, bool) {
	at, ok := slackurl.Parse(link)
	if !ok || (at.ThreadTS != "" && !slackTS.MatchString(string(at.ThreadTS))) {
		return slackurl.Permalink{}, false
	}
	return at, true
}

var slackTS = regexp.MustCompile(`^\d+\.\d+$`)

func CLINotALink(link string) string       { return cliNotALink + link }
func CLIUnknownCommand(name string) string { return cliUnknownCmd + name }
func CLIUnknownOption(opt string) string   { return cliUnknownOpt + opt }
func CLINoArgument(arg string) string      { return cliNoArgument + arg }

// What the command says when slk gave no answer.
const (
	CLINotRunningSays = "T3Slack is not running, so nothing was done. Start it (slk gui), then run this again."
	CLIBrokenSays     = "T3Slack did not give an answer t3slack can read, so what happened is not known."
)

// CLINoAnswerSays is what the command c says when slk took the request
// and did not finish it in time: it names the command that reads what c
// changes.
func CLINoAnswerSays(c CLICommand) string {
	return fmt.Sprintf("T3Slack did not answer in %d seconds. The change may still happen: check with `%s %s`.",
		int(CLIAnswerWithin.Seconds()), CLIName, c.Check)
}

// CLIPinCounts is the last line of a pin's output: how many threads of
// r were pinned, grouped and left as they were, and how many links were
// not done.
func CLIPinCounts(r CLIReply) string {
	var pinned, grouped, already, notPinned, notGrouped int
	pin, group := CLIPinned, CLIGrouped
	for _, t := range r.Threads {
		switch t.What {
		case CLIWouldPin:
			pin, group = CLIWouldPin, CLIWouldGroup
			pinned++
		case CLIPinned:
			pinned++
		case CLIWouldGroup:
			pin, group = CLIWouldPin, CLIWouldGroup
			grouped++
		case CLIGrouped:
			grouped++
		case CLIAlreadyPinned:
			already++
		}
	}
	for _, n := range r.NotDone {
		if n.What == CLINotGrouped {
			notGrouped++
		} else {
			notPinned++
		}
	}
	s := fmt.Sprintf("%s %s, %s %d, %d %s", pin, cliCount(pinned, "thread"), group, grouped, already, CLIAlreadyPinned)
	if notPinned > 0 {
		s += fmt.Sprintf(", %s %s", cliCount(notPinned, "link"), CLINotPinned)
	}
	if notGrouped > 0 {
		s += fmt.Sprintf(", %s %s", cliCount(notGrouped, "link"), CLINotGrouped)
	}
	return s
}

func cliCount(n int, noun string) string {
	if n == 1 {
		return "1 " + noun
	}
	return fmt.Sprintf("%d %ss", n, noun)
}

// CLIClean is s as a terminal may print it on one line: a title, a name
// and a reason hold text other people wrote in Slack, so every control
// character goes (an escape sequence then draws as its letters), and so
// does every character that turns the order of the text around it. A
// character that draws nothing goes too (a zero-width one, a tag, a
// variation selector, a filler): the reader of a terminal cannot see
// it, and an agent that reads the line can. A tab or a line break
// becomes a space, which keeps the words apart and a tab-separated
// line's columns where they are.
func CLIClean(s string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r == '\t' || r == '\n' || r == '\r' || r == '\u2028' || r == '\u2029':
			return ' '
		case unicode.IsControl(r), unicode.In(r, unicode.Bidi_Control, unicode.Cf, unicode.Variation_Selector, unicode.Other_Default_Ignorable_Code_Point):
			return -1
		}
		return r
	}, s)
}
