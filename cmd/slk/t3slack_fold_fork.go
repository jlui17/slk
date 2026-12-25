package main

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui"
)

// t3slack's commands of Folded messages (gui/clifold.go): how each
// reads its line and prints slk's answer. What a rule may be is
// checked here before anything is sent, by the check slk runs again
// when it takes the request (ui.CLIFoldRequest).

// t3slackRuleFields is each field a rule's line may hold, by the name a
// command's Columns gives it.
var t3slackRuleFields = map[string]func(gui.CLIFoldRule) string{
	"what happened": func(r gui.CLIFoldRule) string { return r.What },
	"id":            func(r gui.CLIFoldRule) string { return r.ID },
	"state":         func(r gui.CLIFoldRule) string { return r.State },
	"name":          func(r gui.CLIFoldRule) string { return r.Name },
	"rule":          func(r gui.CLIFoldRule) string { return r.Says },
}

// ruleLines prints one line per rule: cmd's Columns, tab-separated.
func (c t3slack) ruleLines(cmd gui.CLICommand, rules []gui.CLIFoldRule) {
	for _, r := range rules {
		fields := make([]string, len(cmd.Columns))
		for i, col := range cmd.Columns {
			fields[i] = gui.CLIClean(t3slackRuleFields[col](r))
		}
		fmt.Fprintln(c.out, strings.Join(fields, "\t"))
	}
}

// fold is `t3slack fold`.
func (c t3slack) fold(cmd gui.CLICommand, in t3slackInputs) int {
	o := in.options
	rule := foldrules.Rule{
		Name:         o[gui.CLIFoldNameFlag],
		Where:        o[gui.CLIFoldWhereFlag],
		Show:         o[gui.CLIFoldShowFlag],
		SenderStarts: o[gui.CLISenderStarts],
		SenderIs:     o[gui.CLISenderIs],
		TextStarts:   o[gui.CLITextStarts],
		TextContains: o[gui.CLITextContains],
		TextMatches:  o[gui.CLITextMatches],
	}
	_, rule.FromApp = o[gui.CLIFromApp]
	_, rule.FromAnotherChannel = o[gui.CLIFromAnotherChan]
	req := gui.CLIRequest{Op: cmd.Name, Rule: &rule, Links: in.args}
	_, req.Like = o[gui.CLIFoldLikeFlag]
	_, req.DryRun = o[gui.CLIDryRunFlag]
	if _, _, lacks := ui.CLIFoldRequest(req); lacks != "" {
		return c.incomplete(cmd.Name, cmd.Help(), lacks)
	}
	r, exit := c.ask(cmd, req)
	if exit != gui.CLIExitDone {
		return exit
	}
	c.ruleLines(cmd, r.Rules)
	if r.Count != nil {
		fmt.Fprintln(c.out, gui.CLIFoldCountSays(*r.Count))
	}
	return gui.CLIExitDone
}

// foldRules is `t3slack fold-rules`.
func (c t3slack) foldRules(cmd gui.CLICommand, in t3slackInputs) int {
	if len(in.args) > 0 {
		return c.incomplete(cmd.Name, cmd.Help(), gui.CLINoArgument(in.args[0]))
	}
	r, exit := c.ask(cmd, gui.CLIRequest{Op: cmd.Name})
	if exit != gui.CLIExitDone {
		return exit
	}
	c.ruleLines(cmd, r.Rules)
	return gui.CLIExitDone
}

// foldTurn is `t3slack fold-off` and `t3slack fold-on`.
func (c t3slack) foldTurn(cmd gui.CLICommand, in t3slackInputs) int {
	switch {
	case len(in.args) == 0:
		return c.incomplete(cmd.Name, cmd.Help(), gui.CLINoFoldRuleID)
	case len(in.args) > 1:
		return c.incomplete(cmd.Name, cmd.Help(), gui.CLIOneRuleID)
	case !foldrules.ValidID(in.args[0]):
		return c.incomplete(cmd.Name, cmd.Help(), gui.CLINotARuleID(in.args[0]))
	}
	r, exit := c.ask(cmd, gui.CLIRequest{Op: cmd.Name, RuleID: in.args[0]})
	if exit != gui.CLIExitDone {
		return exit
	}
	c.ruleLines(cmd, r.Rules)
	return gui.CLIExitDone
}
