package gui

import (
	"fmt"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// t3slack's commands, and every line of its help: one table, which the
// command runs from (cmd/slk/t3slack_fork.go) and slk answers from
// (internal/ui/threadpage_cli_fork.go). A new command is one row.

// CLIName is the command's name, as its help and its lines say it.
const CLIName = "t3slack"

// CLISummary is what the command is, in a line.
const CLISummary = "act on your running T3Slack from any shell"

// CLIAnswerWithin is how long the command waits for slk's answer.
const CLIAnswerWithin = 30 * time.Second

// CLIClass is what a command may touch. Every command has one, and
// there is none for a command that sends to Slack or ends something for
// good: t3slack has no such command.
type CLIClass int

const (
	CLIReads    CLIClass = iota + 1 // it reads slk's own state
	CLIOwnState                     // it changes slk's own store, and nothing at Slack
)

// CLIInput is one thing a command line may hold: an argument, or an
// option.
type CLIInput struct {
	// Shown is the input as the help and the usage line write it:
	// "<link>", "--group <name>".
	Shown string
	// Flag is an option's word, "" for an argument.
	Flag string
	// Value says the option takes the next word as its value, and Lacks
	// is what the command says of one that has none.
	Value bool
	Lacks string
	// Says is its description, a line each.
	Says []string
}

// CLICommand is one command.
type CLICommand struct {
	Name string
	// Args is its arguments as the list of commands shows them.
	Args string
	// Does is what it does, in a line that starts with a capital.
	Does  string
	Class CLIClass
	// Usage is what follows the command's name on its usage line.
	Usage     string
	Arguments []CLIInput
	Options   []CLIInput
	// Notes is the help's paragraphs after the inputs, a line each.
	Notes [][]string
	// Columns names the fields of each line it prints, in order.
	Columns []string
	Example string
	// Check is the command that reads what this one changes or lists:
	// what to run when no answer came in time.
	Check string
}

// CLIHelpOption is -h and --help, which every level takes.
var CLIHelpOption = CLIInput{Shown: "-h, --help", Says: []string{"Show this help"}}

// The options of the command itself, before any command's name.
const (
	CLISkillFlag   = "--skill"
	CLITestAppFlag = "--test-app"
)

// CLITopOptions is what the command takes before a command's name.
var CLITopOptions = []CLIInput{
	{Shown: "-h, --help", Says: []string{"Show this help. After a command: that command's help"}},
	{Shown: CLISkillFlag, Flag: CLISkillFlag, Says: []string{"Print the skill file for agents"}},
	{Shown: CLITestAppFlag, Flag: CLITestAppFlag, Says: []string{"Talk to the test app (the agent role's), not the owner's"}},
}

// CLIAbout is what the command changes, and what it needs.
var CLIAbout = []string{
	"It changes slk's own list of pinned threads and its own rules of Folded",
	"messages, and nothing else: nothing is sent to Slack. T3Slack must be",
	"running; the command talks to it and starts nothing.",
}

// The command's exit codes.
const (
	CLIExitDone       = 0
	CLIExitNotDone    = 1
	CLIExitIncomplete = 2
	CLIExitNotRunning = 4
	CLIExitNoAnswer   = 5
)

// CLIExits says what each exit code means.
var CLIExits = []struct {
	Code  int
	Means string
}{
	{CLIExitDone, "done"},
	{CLIExitNotDone, "something could not be done; stderr says what and why"},
	{CLIExitIncomplete, "the command was not complete; stderr says what is missing, then the help"},
	{CLIExitNotRunning, "T3Slack is not running"},
	{CLIExitNoAnswer, fmt.Sprintf("T3Slack did not answer in %d seconds; the change may still happen", int(CLIAnswerWithin.Seconds()))},
}

// CLIForAgents ends the help.
var CLIForAgents = []string{
	"Are you an agent? Run `" + CLIName + " <command> --help` before a command you have",
	"not used, and `" + CLIName + " " + CLISkillFlag + "` if no " + CLIName + " skill is loaded.",
}

// The names of pin's options.
const (
	CLIGroupFlag  = "--group"
	CLIDryRunFlag = "--dry-run"
)

// The fields of each line a command prints, in order.
var (
	cliPinColumns     = []string{"what happened", "workspace", "channel", "thread", "group"}
	cliThreadsColumns = []string{"state", "workspace", "channel", "thread", "group", "title"}
)

// CLICommands is every command, in the order the help lists them.
var CLICommands = []CLICommand{
	{
		Name:  CLIPin,
		Args:  "<link>...",
		Does:  "Pin Slack threads in the sidebar, and put them in a thread group",
		Class: CLIOwnState,
		Usage: "[" + CLIGroupFlag + " <name>] [" + CLIDryRunFlag + "] <link> [<link>...]",
		Arguments: []CLIInput{{Shown: "<link>", Says: []string{
			`A Slack link to a message, as "Copy link" gives it:`,
			"https://<workspace>.slack.com/archives/<channel>/p<digits>",
			"A link to a reply pins the thread it belongs to.",
		}}},
		Options: []CLIInput{
			{Shown: CLIGroupFlag + " <name>", Flag: CLIGroupFlag, Value: true, Lacks: CLINoGroup, Says: []string{
				"Put each thread in the thread group <name>. A group of",
				"that name is joined (case ignored); with none, the group",
				"is made. Without " + CLIGroupFlag + " the threads are only pinned.",
			}},
			{Shown: CLIDryRunFlag, Flag: CLIDryRunFlag, Says: []string{"Print what would happen and change nothing"}},
		},
		Columns: cliPinColumns,
		Notes: [][]string{
			{
				"A thread that is pinned already keeps its state (settled, snoozed, its",
				"place); only its group changes. A second run changes nothing.",
			},
			{
				"Prints one line per thread, tab-separated:",
				"  " + strings.Join(cliPinColumns, ", "),
				"then one line of counts. What happened is one of: " + CLIPinned + ", " + CLIGrouped + ",",
				CLIAlreadyPinned + "; under " + CLIDryRunFlag + ": " + CLIWouldPin + ", " + CLIWouldGroup + ", " + CLIAlreadyPinned + ".",
			},
			{
				"A link that cannot be pinned is named on stderr with the reason. The other",
				fmt.Sprintf("links are still pinned, and the exit code is %d.", CLIExitNotDone),
			},
			// The numbers: slk reads a thread it has not shown twice from
			// Slack, each read paced 1.5 s after the last; the command waits
			// CLIAnswerWithin; slk gives up on a run after two minutes
			// (internal/ui, cliPinBound).
			{
				"A thread T3Slack has not shown yet is read from Slack first, about 3",
				"seconds a thread. Give one run at most 8 such links. With more, the",
				fmt.Sprintf("command may exit %d while T3Slack carries on, and past about 35 the rest", CLIExitNoAnswer),
				"are not pinned. For more links, run it again with the next ones: a second",
				"run changes nothing for the threads that are done. A command line of more",
				fmt.Sprintf("than 64 KiB of links is refused (exit %d).", CLIExitIncomplete),
			},
		},
		Example: CLIGroupFlag + " reviews https://tidewater.slack.com/archives/C0KIOSK01/p1765400000000100",
		Check:   CLIThreads,
	},
	{
		Name:    CLIThreads,
		Does:    "List the pinned threads with their groups",
		Class:   CLIReads,
		Columns: cliThreadsColumns,
		Notes: [][]string{{
			"Prints one line per pinned thread of the workspace T3Slack shows,",
			"tab-separated:",
			"  " + strings.Join(cliThreadsColumns, ", "),
			"state is one of: " + CLINeeds + " (it waits for you), " + CLIList + ", " + CLIWorking + ", " + CLISnoozed + ", " + CLISettled + ".",
			"group is empty for a thread in no group.",
		}},
		Check: CLIThreads,
	},
	cliFold, cliFoldRules, cliFoldOff, cliFoldOn, // clifold.go
}

// The commands' names: a request's Op is one of them.
const (
	CLIPin     = "pin"
	CLIThreads = "threads"
)

// CLICommandNamed is the command name names.
func CLICommandNamed(name string) (CLICommand, bool) {
	for _, c := range CLICommands {
		if c.Name == name {
			return c, true
		}
	}
	return CLICommand{}, false
}

// CLIHelp is the help of the command itself.
func CLIHelp() string {
	var b strings.Builder
	fmt.Fprintf(&b, "%s: %s\n\nUsage: %s <command> [options]\n\nCommands:\n", CLIName, CLISummary, CLIName)
	heads := make([]CLIInput, len(CLICommands))
	for i, c := range CLICommands {
		heads[i] = CLIInput{Shown: strings.TrimSpace(c.Name + " " + c.Args), Says: []string{c.Does}}
	}
	cliInputs(&b, heads, heads)
	b.WriteString("\nOptions:\n")
	cliInputs(&b, CLITopOptions, CLITopOptions)
	b.WriteString("\n" + strings.Join(CLIAbout, "\n") + "\n\nExit codes:\n")
	for _, e := range CLIExits {
		fmt.Fprintf(&b, "  %d  %s\n", e.Code, e.Means)
	}
	b.WriteString("\n" + strings.Join(CLIForAgents, "\n") + "\n")
	return b.String()
}

// Help is c's help.
func (c CLICommand) Help() string {
	var b strings.Builder
	usage := strings.TrimSpace(CLIName + " " + c.Name + " " + c.Usage)
	fmt.Fprintf(&b, "%s %s: %s\n\nUsage: %s\n", CLIName, c.Name, lowerFirst(c.Does), usage)
	options := c.Options
	if len(options) > 0 {
		options = append(append([]CLIInput{}, options...), CLIHelpOption)
	}
	all := append(append([]CLIInput{}, c.Arguments...), options...)
	if len(c.Arguments) > 0 {
		b.WriteString("\nArguments:\n")
		cliInputs(&b, c.Arguments, all)
	}
	if len(options) > 0 {
		b.WriteString("\nOptions:\n")
		cliInputs(&b, options, all)
	}
	for _, p := range c.Notes {
		b.WriteString("\n" + strings.Join(p, "\n") + "\n")
	}
	fmt.Fprintf(&b, "\nExample:\n  %s\n", strings.TrimSpace(CLIName+" "+c.Name+" "+c.Example))
	return b.String()
}

// cliInputs writes inputs, each with its description beside it, in a
// column as wide as the widest of among.
func cliInputs(b *strings.Builder, inputs, among []CLIInput) {
	width := 0
	for _, in := range among {
		width = max(width, utf8.RuneCountInString(in.Shown))
	}
	for _, in := range inputs {
		for i, line := range in.Says {
			shown := ""
			if i == 0 {
				shown = in.Shown
			}
			fmt.Fprintf(b, "  %-*s   %s\n", width, shown, line)
		}
	}
}

func lowerFirst(s string) string {
	r, n := utf8.DecodeRuneInString(s)
	return string(unicode.ToLower(r)) + s[n:]
}
