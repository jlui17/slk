package gui

import (
	"fmt"
	"slices"
	"strings"
	"testing"
)

// cliLacks is what a command's row lacks of what every row must have: a
// name, what it does, a class, the fields of its lines, and for each
// input how the help writes it and a description.
func cliLacks(c CLICommand) []string {
	var lacks []string
	if c.Name == "" {
		lacks = append(lacks, "a name")
	}
	if c.Does == "" {
		lacks = append(lacks, "what it does")
	}
	if c.Class != CLIReads && c.Class != CLIOwnState {
		lacks = append(lacks, "a class")
	}
	if len(c.Columns) == 0 {
		lacks = append(lacks, "the fields of its lines")
	}
	if len(c.Notes) == 0 {
		lacks = append(lacks, "its help's notes")
	}
	for i, in := range slices.Concat(c.Arguments, c.Options) {
		if in.Shown == "" {
			lacks = append(lacks, fmt.Sprintf("input %d: how the help writes it", i))
		}
		if len(in.Says) == 0 || slices.Contains(in.Says, "") {
			lacks = append(lacks, fmt.Sprintf("input %s: a description", in.Shown))
		}
	}
	for _, in := range c.Options {
		if !strings.HasPrefix(in.Flag, "--") || !strings.HasPrefix(in.Shown, in.Flag) {
			lacks = append(lacks, fmt.Sprintf("option %s: its flag", in.Shown))
		}
		if in.Value && in.Lacks == "" {
			lacks = append(lacks, fmt.Sprintf("option %s: what to say when it has no value", in.Shown))
		}
	}
	return lacks
}

// Every command has a class, a help line and a description of each
// input, and a row that lacks one is caught.
func TestCLICommands_EveryRowHasAClassAndDescribesItsInputs(t *testing.T) {
	if len(CLICommands) == 0 {
		t.Fatal("t3slack has no command")
	}
	for _, c := range CLICommands {
		if lacks := cliLacks(c); len(lacks) > 0 {
			t.Errorf("%s lacks %s", c.Name, strings.Join(lacks, "; "))
		}
	}
	for want, row := range map[string]CLICommand{
		"a class":                         {Name: "x", Does: "X", Columns: []string{"a"}, Notes: [][]string{{"n"}}},
		"what it does":                    {Name: "x", Class: CLIReads, Columns: []string{"a"}, Notes: [][]string{{"n"}}},
		"input <y>: a description":        {Name: "x", Does: "X", Class: CLIReads, Columns: []string{"a"}, Notes: [][]string{{"n"}}, Arguments: []CLIInput{{Shown: "<y>"}}},
		"option --y: its flag":            {Name: "x", Does: "X", Class: CLIReads, Columns: []string{"a"}, Notes: [][]string{{"n"}}, Options: []CLIInput{{Shown: "--y", Says: []string{"y"}}}},
		"input 0: how the help writes it": {Name: "x", Does: "X", Class: CLIReads, Columns: []string{"a"}, Notes: [][]string{{"n"}}, Arguments: []CLIInput{{Says: []string{"y"}}}},
	} {
		if lacks := cliLacks(row); !slices.Contains(lacks, want) {
			t.Errorf("a row that lacks %s is said to lack %v", want, lacks)
		}
	}
}

// No command has a class that sends to Slack or ends something for
// good: the two classes are all there are, and a pin and a rule of
// Folded messages are of slk's own state.
func TestCLICommands_ChangeSlksOwnStateOrReadIt(t *testing.T) {
	got := map[string]CLIClass{}
	for _, c := range CLICommands {
		got[c.Name] = c.Class
	}
	want := map[string]CLIClass{CLIPin: CLIOwnState, CLIThreads: CLIReads,
		CLIFold: CLIOwnState, CLIFoldRules: CLIReads, CLIFoldOff: CLIOwnState, CLIFoldOn: CLIOwnState}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("the commands and their classes are %v; want %v", got, want)
	}
}

// The help of the command lists every command with what it does, every
// option of its own, every exit code, and the words for agents.
func TestCLIHelp_ListsEveryCommandOptionAndExitCode(t *testing.T) {
	help := CLIHelp()
	for _, c := range CLICommands {
		if !cliHasLine(help, strings.TrimSpace(c.Name+" "+c.Args), c.Does) {
			t.Errorf("the help has no line for %s with %q", c.Name, c.Does)
		}
	}
	for _, o := range CLITopOptions {
		if !cliHasLine(help, o.Shown, o.Says[0]) {
			t.Errorf("the help has no line for %s", o.Shown)
		}
	}
	for _, e := range CLIExits {
		if !strings.Contains(help, fmt.Sprintf("\n  %d  %s\n", e.Code, e.Means)) {
			t.Errorf("the help does not say what exit %d means", e.Code)
		}
	}
	for _, line := range slices.Concat(CLIAbout, CLIForAgents) {
		if !strings.Contains(help, line+"\n") {
			t.Errorf("the help has no line %q", line)
		}
	}
	if !strings.HasPrefix(help, CLIName+": "+CLISummary+"\n") {
		t.Errorf("the help starts %q", strings.SplitN(help, "\n", 2)[0])
	}
}

// A command's help has its usage, every input with each line of its
// description, -h when it has options, every field of its lines, every
// note and its example.
func TestCLICommandHelp_HasEveryInputOfTheRow(t *testing.T) {
	for _, c := range CLICommands {
		help := c.Help()
		if !strings.Contains(help, "\nUsage: "+strings.TrimSpace(CLIName+" "+c.Name+" "+c.Usage)+"\n") {
			t.Errorf("%s: the help has no usage line", c.Name)
		}
		for _, in := range slices.Concat(c.Arguments, c.Options) {
			if len(in.Says) == 0 || !cliHasLine(help, in.Shown, in.Says[0]) {
				t.Errorf("%s: the help has no line for %s", c.Name, in.Shown)
			}
			for _, line := range in.Says {
				if !strings.Contains(help, line+"\n") {
					t.Errorf("%s: the help of %s lacks %q", c.Name, in.Shown, line)
				}
			}
			if in.Flag != "" && !strings.Contains(c.Usage, in.Flag) {
				t.Errorf("%s: the usage line lacks %s", c.Name, in.Flag)
			}
		}
		if got := cliHasLine(help, CLIHelpOption.Shown, CLIHelpOption.Says[0]); got != (len(c.Options) > 0) {
			t.Errorf("%s: the help names -h: %v, with %d options", c.Name, got, len(c.Options))
		}
		if !strings.Contains(help, "\n  "+strings.Join(c.Columns, ", ")+"\n") {
			t.Errorf("%s: the help does not name the fields %v", c.Name, c.Columns)
		}
		for _, p := range c.Notes {
			if !strings.Contains(help, "\n"+strings.Join(p, "\n")+"\n") {
				t.Errorf("%s: the help lacks the note %q", c.Name, p[0])
			}
		}
		if !strings.HasSuffix(help, "\nExample:\n  "+strings.TrimSpace(CLIName+" "+c.Name+" "+c.Example)+"\n") {
			t.Errorf("%s: the help does not end with its example", c.Name)
		}
	}
}

// cliHasLine says help has a line that is shown, then spaces, then says.
func cliHasLine(help, shown, says string) bool {
	for _, line := range strings.Split(help, "\n") {
		if rest, ok := strings.CutPrefix(line, "  "+shown+"  "); ok && strings.TrimLeft(rest, " ") == says {
			return true
		}
	}
	return false
}

// The help's words for what happened to a thread, and for where one
// sits, are the words the lines carry.
func TestCLICommandHelp_NamesEveryWordALineMayStartWith(t *testing.T) {
	pin, _ := CLICommandNamed(CLIPin)
	for _, w := range []string{CLIPinned, CLIGrouped, CLIAlreadyPinned, CLIWouldPin, CLIWouldGroup} {
		if !strings.Contains(pin.Help(), w) {
			t.Errorf("pin's help does not name %q", w)
		}
	}
	threads, _ := CLICommandNamed(CLIThreads)
	for _, w := range []string{CLINeeds, CLIList, CLIWorking, CLISnoozed, CLISettled} {
		if !strings.Contains(threads.Help(), w) {
			t.Errorf("threads' help does not name %q", w)
		}
	}
}

// Text other people wrote prints on one line, moves nothing on the
// terminal and hides nothing: an escape sequence loses its escape, a tab
// and a line break become spaces, a character that reorders text goes,
// and so does every character that draws nothing (a zero-width one, a
// tag, a variation selector, a filler), which a reader cannot see and an
// agent that reads the line can. An emoji made of joined parts falls
// into its parts.
func TestCLIClean_StripsWhatWouldDriveATerminal(t *testing.T) {
	for in, want := range map[string]string{
		"\x1b[31mred\x1b[0m":                "[31mred[0m",
		"\x1b]0;a title\x07done":            "]0;a titledone",
		"one\ttwo\nthree\r\nfour\u2028five": "one two three  four five",
		"abc\u202Etxt.exe":                  "abctxt.exe",
		"\u2066isolated\u2069 \u200Emark":   "isolated mark",
		"\u009b31m C1 control":              "31m C1 control",
		"a family 👨‍👩‍👧 and a flag 🏳️‍🌈 fall apart":                "a family 👨👩👧 and a flag 🏳🌈 fall apart",
		"zero\u200Bwidth\u200C and\u200D joined\u2060 words\uFEFF": "zerowidth and joined words",
		"a soft\u00ADhyphen and a filler\u3164here":                "a softhyphen and a fillerhere",
		"tags \U000E0049\U000E0067\U000E006E hide letters":         "tags  hide letters",
		"a selector\uFE0F and another\U000E0101 carry bytes":       "a selector and another carry bytes",
		"who has the van keys?":                                    "who has the van keys?",
	} {
		if got := CLIClean(in); got != want {
			t.Errorf("CLIClean(%q) = %q; want %q", in, got, want)
		}
	}
}

// The counts name each kind of line, and a link not done only when
// there is one; a dry run says would.
func TestCLIPinCounts(t *testing.T) {
	for _, c := range []struct {
		r    CLIReply
		want string
	}{
		{CLIReply{}, CLIPinned + " 0 threads, " + CLIGrouped + " 0, 0 " + CLIAlreadyPinned},
		{CLIReply{
			Threads: []CLIThread{{What: CLIPinned}, {What: CLIGrouped}},
			NotDone: []CLINotDone{{What: CLINotPinned}},
		}, CLIPinned + " 1 thread, " + CLIGrouped + " 1, 0 " + CLIAlreadyPinned + ", 1 link " + CLINotPinned},
		{CLIReply{
			Threads: []CLIThread{{What: CLIWouldPin}, {What: CLIWouldPin}, {What: CLIAlreadyPinned}},
		}, CLIWouldPin + " 2 threads, " + CLIWouldGroup + " 0, 1 " + CLIAlreadyPinned},
		{CLIReply{
			Threads: []CLIThread{{What: CLIPinned}},
			NotDone: []CLINotDone{{What: CLINotGrouped}, {What: CLINotPinned}, {What: CLINotPinned}},
		}, CLIPinned + " 1 thread, " + CLIGrouped + " 0, 0 " + CLIAlreadyPinned + ", 2 links " + CLINotPinned + ", 1 link " + CLINotGrouped},
	} {
		if got := CLIPinCounts(c.r); got != c.want {
			t.Errorf("CLIPinCounts(%+v) = %q; want %q", c.r, got, c.want)
		}
	}
}

// A pin takes a link to a Slack message, and nothing else.
func TestCLILink(t *testing.T) {
	for link, want := range map[string]bool{
		"https://tidewater.slack.com/archives/C0KIOSK01/p1765400000000100":                                           true,
		"https://tidewater.slack.com/archives/C0KIOSK01/p1765400000000200?thread_ts=1765400000.000100&cid=C0KIOSK01": true,
		"https://tidewater.slack.com/archives/C0KIOSK01":                                                             false,
		"https://tidewater.slack.com/archives/C0KIOSK01/p1765400000000200?thread_ts=../../etc":                       false,
		"http://tidewater.slack.com/archives/C0KIOSK01/p1765400000000100":                                            false,
		"https://tidewater.example.com/archives/C0KIOSK01/p1765400000000100":                                         false,
		"--group":           false,
		"1765400000.000100": false,
		"":                  false,
	} {
		if _, ok := CLILink(link); ok != want {
			t.Errorf("CLILink(%q) is %v; want %v", link, ok, want)
		}
	}
}

// Pin's help says how many links a run should carry and how a run with
// more ends: the exit code of no answer in time, and of a command line
// too long for slk to take.
func TestCLICommandHelp_PinSaysHowARunWithTooManyLinksEnds(t *testing.T) {
	pin, _ := CLICommandNamed(CLIPin)
	for _, want := range []string{"at most", fmt.Sprintf("exit %d", CLIExitNoAnswer), fmt.Sprintf("(exit %d)", CLIExitIncomplete), "run it again"} {
		if !strings.Contains(pin.Help(), want) {
			t.Errorf("pin's help does not say %q", want)
		}
	}
}
