package main

import (
	_ "embed"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui"
)

// t3slack is the command a shell runs to act on the running T3Slack
// (docs/fork.md, "t3slack: the app from a shell"): `slk gui t3slack
// <command>`, which tools/t3slack runs for any shell. It starts no slk:
// it sends one request over slk gui's socket (t3slack_socket_fork.go)
// and prints the answer. Its commands, every line of its help and every
// word it prints are gui.CLICommands' and its neighbours'.
type t3slack struct {
	socket   string // slk gui's socket file
	out, err io.Writer
}

// t3slackSkill is the skill --skill prints. The slk-herdr plugin ships
// the same text (TestT3Slack_SkillIsThePluginsSkill).
//
//go:embed t3slack_skill.md
var t3slackSkill string

// t3slackRuns is how each command of gui.CLICommands runs.
var t3slackRuns = map[string]func(t3slack, gui.CLICommand, t3slackInputs) int{
	gui.CLIPin:     t3slack.pin,
	gui.CLIThreads: t3slack.threads,
	// Folded messages (t3slack_fold_fork.go).
	gui.CLIFold:      t3slack.fold,
	gui.CLIFoldRules: t3slack.foldRules,
	gui.CLIFoldOff:   t3slack.foldTurn,
	gui.CLIFoldOn:    t3slack.foldTurn,
}

// t3slackFields is each field a line may hold, by the name a command's
// Columns gives it.
var t3slackFields = map[string]func(gui.CLIThread) string{
	"what happened": func(t gui.CLIThread) string { return t.What },
	"state":         func(t gui.CLIThread) string { return t.State },
	"workspace":     func(t gui.CLIThread) string { return t.Workspace },
	"channel":       func(t gui.CLIThread) string { return t.Channel },
	"thread":        func(t gui.CLIThread) string { return t.Thread },
	"group":         func(t gui.CLIThread) string { return t.Group },
	"title":         func(t gui.CLIThread) string { return t.Title },
}

// t3slackInputs is a command line's words after the command's name:
// each option given, with its value, and the arguments in order.
type t3slackInputs struct {
	options map[string]string
	args    []string
}

func isHelpFlag(a string) bool { return a == "-h" || a == "--help" }

// main runs the command line args and answers its exit code.
func (c t3slack) main(args []string) int {
	if len(args) == 0 {
		return c.incomplete("", gui.CLIHelp(), gui.CLINoCommand)
	}
	switch first := args[0]; {
	case isHelpFlag(first):
		fmt.Fprint(c.out, gui.CLIHelp())
		return gui.CLIExitDone
	case first == gui.CLISkillFlag:
		fmt.Fprint(c.out, t3slackSkill)
		return gui.CLIExitDone
	case first == gui.CLITestAppFlag:
		return c.incomplete("", gui.CLIHelp(), gui.CLINoTestApp)
	case strings.HasPrefix(first, "-"):
		return c.incomplete("", gui.CLIHelp(), gui.CLIUnknownOption(first))
	}
	cmd, ok := gui.CLICommandNamed(args[0])
	if !ok {
		return c.incomplete("", gui.CLIHelp(), gui.CLIUnknownCommand(args[0]))
	}
	in, lacks, help := t3slackParse(cmd, args[1:])
	switch {
	case help:
		fmt.Fprint(c.out, cmd.Help())
		return gui.CLIExitDone
	case lacks != "":
		return c.incomplete(cmd.Name, cmd.Help(), lacks)
	}
	return t3slackRuns[cmd.Name](c, cmd, in)
}

// t3slackParse reads args by cmd's options. help says the line asks for
// cmd's help, wherever; lacks is what the line lacks or has too much of.
func t3slackParse(cmd gui.CLICommand, args []string) (in t3slackInputs, lacks string, help bool) {
	in.options = map[string]string{}
	for _, a := range args {
		if isHelpFlag(a) {
			return in, "", true
		}
	}
	for i := 0; i < len(args); i++ {
		a := args[i]
		if !strings.HasPrefix(a, "-") {
			in.args = append(in.args, a)
			continue
		}
		flag, value, hasValue := strings.Cut(a, "=")
		var o gui.CLIInput
		for _, known := range cmd.Options {
			if known.Flag == flag {
				o = known
			}
		}
		switch {
		case o.Flag == "" || (hasValue && !o.Value):
			return in, gui.CLIUnknownOption(a), false
		case o.Value && !hasValue:
			if i+1 == len(args) || strings.HasPrefix(args[i+1], "-") {
				return in, o.Lacks, false
			}
			i++
			value = args[i]
		}
		if o.Value && value == "" {
			return in, o.Lacks, false
		}
		in.options[flag] = value
	}
	return in, "", false
}

// say prints words on stderr as the command name's ("": the command
// itself), on one line.
func (c t3slack) say(name, words string) {
	fmt.Fprintf(c.err, "%s: %s\n", strings.TrimSpace(gui.CLIName+" "+name), gui.CLIClean(words))
}

// incomplete says what the command line lacks, then help, and answers
// the exit code of a command that is not complete.
func (c t3slack) incomplete(name, help, lacks string) int {
	c.say(name, lacks)
	fmt.Fprint(c.err, "\n"+help)
	return gui.CLIExitIncomplete
}

// ask sends req to slk and answers its reply, or, when there is none to
// print, the exit code, having said why.
func (c t3slack) ask(cmd gui.CLICommand, req gui.CLIRequest) (gui.CLIReply, int) {
	r, err := askT3Slack(c.socket, req)
	switch {
	case errors.Is(err, errT3SlackNotRunning):
		c.say(cmd.Name, gui.CLINotRunningSays)
		return r, gui.CLIExitNotRunning
	case errors.Is(err, errT3SlackNoAnswer) || (err == nil && r.TimedOut):
		c.say(cmd.Name, gui.CLINoAnswerSays(cmd))
		return r, gui.CLIExitNoAnswer
	case err != nil:
		c.say(cmd.Name, gui.CLIBrokenSays)
		return r, gui.CLIExitNotDone
	case r.Incomplete != "":
		return r, c.incomplete(cmd.Name, cmd.Help(), r.Incomplete)
	case r.Failed != "":
		c.say(cmd.Name, r.Failed)
		return r, gui.CLIExitNotDone
	}
	return r, gui.CLIExitDone
}

// lines prints one line per thread: cmd's Columns, tab-separated.
func (c t3slack) lines(cmd gui.CLICommand, threads []gui.CLIThread) {
	for _, t := range threads {
		fields := make([]string, len(cmd.Columns))
		for i, col := range cmd.Columns {
			fields[i] = gui.CLIClean(t3slackFields[col](t))
		}
		fmt.Fprintln(c.out, strings.Join(fields, "\t"))
	}
}

// pin is `t3slack pin`.
func (c t3slack) pin(cmd gui.CLICommand, in t3slackInputs) int {
	req := gui.CLIRequest{Op: cmd.Name, Links: in.args}
	_, req.DryRun = in.options[gui.CLIDryRunFlag]
	if raw, ok := in.options[gui.CLIGroupFlag]; ok {
		name, lacks := ui.CLIGroupName(raw)
		if lacks != "" {
			return c.incomplete(cmd.Name, cmd.Help(), lacks)
		}
		req.Group = name
	}
	if len(req.Links) == 0 {
		return c.incomplete(cmd.Name, cmd.Help(), gui.CLINoLink)
	}
	for _, link := range req.Links {
		if _, ok := gui.CLILink(link); !ok {
			return c.incomplete(cmd.Name, cmd.Help(), gui.CLINotALink(link))
		}
	}
	r, exit := c.ask(cmd, req)
	if exit != gui.CLIExitDone {
		return exit
	}
	c.lines(cmd, r.Threads)
	fmt.Fprintln(c.out, gui.CLIPinCounts(r))
	for _, n := range r.NotDone {
		c.say(cmd.Name, n.What+": "+n.Link+": "+n.Why)
	}
	if len(r.NotDone) > 0 {
		return gui.CLIExitNotDone
	}
	return gui.CLIExitDone
}

// threads is `t3slack threads`.
func (c t3slack) threads(cmd gui.CLICommand, in t3slackInputs) int {
	if len(in.args) > 0 {
		return c.incomplete(cmd.Name, cmd.Help(), gui.CLINoArgument(in.args[0]))
	}
	r, exit := c.ask(cmd, gui.CLIRequest{Op: cmd.Name})
	if exit != gui.CLIExitDone {
		return exit
	}
	c.lines(cmd, r.Threads)
	return gui.CLIExitDone
}
