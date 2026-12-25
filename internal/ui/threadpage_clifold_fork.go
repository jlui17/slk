package ui

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/slackurl"
)

// t3slack's commands of Folded messages (gui/clifold.go): fold makes a
// rule, fold-rules lists the rules, fold-off and fold-on turn one. A
// rule from a shell is checked by the check every rule passes
// (foldrules.Rule.Checked) and kept by the function the page's dialog
// keeps one with (saveFoldRule). Its place and, with --like, its
// conditions come from the message its link names, which slk reads as a
// pin reads a thread it has not shown: from the cache, else from Slack,
// marking nothing read. Nothing here sends to Slack.

// cliFoldsWaiting is how many folds may wait for the read of their
// link's thread at once.
const cliFoldsWaiting = 8

// What slk says of a fold it does nothing for.
const (
	cliFoldNoWorkspace    = "slk is not signed in to that link's workspace, so no rule was made."
	cliFoldOtherWorkspace = "That message is in another workspace than the one T3Slack shows, so no rule was made."
	cliFoldNoMessage      = "Slack has no message at that link, so no rule was made."
	cliFoldNoShownTeam    = "T3Slack shows no workspace yet, so nothing was done."
	cliFoldCannotRead     = "slk cannot read that link's thread here, so no rule was made."
	cliFoldBusy           = "T3Slack is busy with other rules from a shell, so nothing was done. Run it again in a moment."
	cliFoldSwitched       = "slk shows another workspace now than when the command came, so no rule was made."
	cliFoldNotSaved       = "slk could not keep the rule, so nothing changed."
	cliFoldNotRead        = "slk could not read its rules, so nothing was done."
)

func cliFoldReadFailed(err error) string {
	return fmt.Sprintf("slk could not read that thread from Slack (%v), so no rule was made.", err)
}

// CLIFoldRequest is the rule req asks a fold to make and the message its
// link names (nil for none), or what the request lacks. The rule is on,
// with the place its link and its "where" give; with req.Like its
// conditions are not all there yet (the message adds its own). The
// command checks with it before it sends, and slk again when it takes
// the request, so both say the same of the same line.
func CLIFoldRequest(req gui.CLIRequest) (rule foldrules.Rule, at *slackurl.Permalink, lacks string) {
	if req.Rule == nil {
		return rule, nil, gui.CLINoFoldRule
	}
	rule = *req.Rule
	rule.ID, rule.Created, rule.On = "", 0, true
	if rule.Where == "" {
		rule.Where = foldrules.WhereChannel
	}
	switch {
	case strings.TrimSpace(rule.Name) == "":
		return rule, nil, gui.CLINoFoldName
	case len(req.Links) > 1:
		return rule, nil, gui.CLIOneFoldLink
	case len(req.Links) == 1:
		link, ok := gui.CLILink(req.Links[0])
		if !ok {
			return rule, nil, gui.CLINotALink(req.Links[0])
		}
		at = &link
	case req.Like:
		return rule, nil, gui.CLINoFoldLike
	case rule.Where != foldrules.WhereEverywhere:
		return rule, nil, gui.CLINoFoldLink
	}
	rule.ChannelID, rule.ThreadTS = "", ""
	if at != nil {
		rule.ChannelID, rule.ThreadTS = string(at.ChannelID), string(at.ThreadTS)
		if rule.ThreadTS == "" {
			rule.ThreadTS = string(at.MessageTS)
		}
	}
	// The check, with a condition standing in for the ones --like will
	// take from the message when the line gives none.
	check := rule
	if req.Like && !check.HasCondition() {
		check.FromApp = true
	}
	if _, err := check.Checked(); err != nil {
		return rule, nil, cliFoldWhy(err)
	}
	return rule, at, ""
}

// cliFoldWhy is why a rule is refused, as the command says it.
func cliFoldWhy(err error) string {
	var refusal *foldrules.Refusal
	if errors.As(err, &refusal) {
		return gui.CLIFoldRefused(refusal)
	}
	return cliFoldNotSaved
}

// cliFold is one fold a shell asked for, while slk reads its link's
// thread.
type cliFold struct {
	// team is the workspace the rule is for: the one slk showed when
	// the request came. It is taken there, once, and is the workspace
	// of the read, the count and the write.
	team     string
	rule     foldrules.Rule
	at       slackurl.Permalink
	like     bool
	dryRun   bool
	key      pinned.Key // the thread the link's message is in
	followed bool       // key came from a read: the link named a reply
	reply    chan<- gui.CLIReply
}

// cliFoldReadMsg is the thread k as slk read it for the fold op.
type cliFoldReadMsg struct {
	op  *cliFold
	key pinned.Key
	th  CachedThread
	err error
}

// cliFoldLine is r as a line of a command's output.
func (a *App) cliFoldLine(what string, r foldrules.Rule) gui.CLIFoldRule {
	line := gui.CLIFoldRule{What: what, ID: r.ID, State: gui.CLIFoldIsOff, Name: r.Name, Says: a.foldRuleSays(r)}
	if r.On {
		line.State = gui.CLIFoldIsOn
	}
	if line.ID == "" {
		line.ID = gui.CLIFoldNoID
	}
	return line
}

// cliRefuseFold says why slk does nothing for a command of Folded
// messages, or "".
func (a *App) cliRefuseFold() string {
	switch {
	case a.threadPage.folds.book == nil:
		return foldRulesNotKept
	case a.activeTeamID == "":
		return cliFoldNoShownTeam
	}
	return ""
}

// cliFoldRules is the listing: every rule of the workspace slk shows,
// the oldest first.
func (a *App) cliFoldRules() gui.CLIReply {
	if why := a.cliRefuseFold(); why != "" {
		return gui.CLIReply{Failed: why}
	}
	rules, err := a.foldRules(a.activeTeamID)
	if err != nil {
		return gui.CLIReply{Failed: cliFoldNotRead}
	}
	var r gui.CLIReply
	for _, rule := range rules {
		r.Rules = append(r.Rules, a.cliFoldLine("", rule))
	}
	return r
}

// cliFoldTurn turns the rule req names off (fold-off) or on (fold-on),
// and tells the page with a toast when it changed.
func (a *App) cliFoldTurn(req gui.CLIRequest) gui.CLIReply {
	on := req.Op == gui.CLIFoldOn
	switch {
	case req.RuleID == "":
		return gui.CLIReply{Incomplete: gui.CLINoFoldRuleID}
	case !foldrules.ValidID(req.RuleID):
		return gui.CLIReply{Incomplete: gui.CLINotARuleID(req.RuleID)}
	}
	if why := a.cliRefuseFold(); why != "" {
		return gui.CLIReply{Failed: why}
	}
	change, err := a.setFoldRuleOn(a.activeTeamID, req.RuleID, on)
	var refusal *foldrules.Refusal
	switch {
	case errors.As(err, &refusal):
		return gui.CLIReply{Failed: refusal.Why}
	case err != nil:
		return gui.CLIReply{Failed: cliFoldNotSaved}
	}
	what := map[bool]string{true: gui.CLIFoldAlreadyOn, false: gui.CLIFoldAlreadyOff}[on]
	if change.Was.On != change.Is.On {
		what = map[bool]string{true: gui.CLIFoldTurnedOn, false: gui.CLIFoldTurnedOff}[on]
		a.threadPage.toasts.say(gui.CLIName + ": " + what + " the rule " + change.Is.Name + ".")
	}
	return gui.CLIReply{Rules: []gui.CLIFoldRule{a.cliFoldLine(what, *change.Is)}}
}

// cliTakeFold takes the fold m asks for: it answers at once what it
// lacks, or a rule that needs no message; a rule with a link is
// answered when slk has that link's thread (cliFoldWith).
func (a *App) cliTakeFold(m CLIRequestMsg) tea.Cmd {
	rule, at, lacks := CLIFoldRequest(m.Request)
	if lacks != "" {
		cliAnswer(m.Reply, gui.CLIReply{Incomplete: lacks})
		return nil
	}
	if why := a.cliRefuseFold(); why != "" {
		cliAnswer(m.Reply, gui.CLIReply{Failed: why})
		return nil
	}
	op := &cliFold{team: a.activeTeamID, rule: rule, like: m.Request.Like, dryRun: m.Request.DryRun, reply: m.Reply}
	if at == nil {
		cliAnswer(m.Reply, a.cliFoldMake(op, nil))
		return nil
	}
	op.at = *at
	team, ok := a.teamForPermalink(op.at)
	switch {
	case !ok:
		cliAnswer(m.Reply, gui.CLIReply{Failed: cliFoldNoWorkspace})
		return nil
	case team != op.team:
		cliAnswer(m.Reply, gui.CLIReply{Failed: cliFoldOtherWorkspace})
		return nil
	}
	op.key = a.pickedKey(gui.Target{TeamID: team, ChannelID: rule.ChannelID, ThreadTS: rule.ThreadTS})
	return a.cliFoldRead(op)
}

// wholeThread reports whether th holds all of its thread, as far as th
// itself says, and the message at ts: every reply its first message
// counts, and that message among them. A thread whose first message
// alone was cached (the channel's history was read, the thread never
// opened) is not whole. A root that is a reply is whole: it is followed
// to its thread.
func wholeThread(th CachedThread, ts string) bool {
	root := th.Root
	switch {
	case root.TS == "":
		return false
	case root.ThreadTS != "" && root.ThreadTS != root.TS:
		return true
	case len(th.Replies) < root.ReplyCount:
		return false
	}
	return ts == "" || ts == root.TS || slices.ContainsFunc(th.Replies, func(m core.MessageItem) bool { return m.TS == ts })
}

// cliFoldRead gets op's thread: the one the thread panel shows, at
// once, when the panel holds all of it; else the cache's, when the
// cache holds all of it (wholeThread); else a read from Slack, as the
// picker's preview and a pin make it. The count is over the whole
// thread, and the message a link names is found, whatever slk happened
// to have cached.
func (a *App) cliFoldRead(op *cliFold) tea.Cmd {
	k := op.key
	want := ""
	if !op.followed {
		want = string(op.at.MessageTS)
	}
	if p := a.threadPanel; p.ChannelID() == k.Channel && p.ThreadTS() == k.Thread && !p.IsEmpty() {
		if th := (CachedThread{Root: p.ParentMsg(), Replies: p.Replies()}); wholeThread(th, want) {
			cliAnswer(op.reply, a.cliFoldWith(op, th))
			return nil
		}
	}
	svc := a.pinnedThreads.svc
	c := &a.threadPage.cli
	switch {
	case svc == nil:
		cliAnswer(op.reply, gui.CLIReply{Failed: cliFoldCannotRead})
		return nil
	case c.folds >= cliFoldsWaiting:
		cliAnswer(op.reply, gui.CLIReply{Failed: cliFoldBusy})
		return nil
	}
	c.folds++
	return func() tea.Msg {
		th, err := svc.CachedThread(k)
		if err != nil || !wholeThread(th, want) {
			th, err = svc.ReadThread(context.Background(), k)
		}
		return cliFoldReadMsg{op: op, key: k, th: th, err: err}
	}
}

// reduceCLIFoldRead takes the read a fold waits for. A link to a reply
// gave that reply as the root: slk reads the thread it is in.
func (a *App) reduceCLIFoldRead(m cliFoldReadMsg) tea.Cmd {
	a.threadPage.cli.folds--
	op := m.op
	switch root := m.th.Root; {
	case a.activeTeamID != op.team:
		// He moved to another workspace while the read was out. The
		// rule is for the workspace of the request, and the names, the
		// reader and his groups the count reads are now another's.
		cliAnswer(op.reply, gui.CLIReply{Failed: cliFoldSwitched})
	case m.err != nil:
		cliAnswer(op.reply, gui.CLIReply{Failed: cliFoldReadFailed(m.err)})
	case root.TS == "":
		cliAnswer(op.reply, gui.CLIReply{Failed: cliFoldNoMessage})
	case root.ThreadTS != "" && root.ThreadTS != root.TS && !op.followed:
		op.key.Thread, op.followed = root.ThreadTS, true
		return a.cliFoldRead(op)
	default:
		cliAnswer(op.reply, a.cliFoldWith(op, m.th))
	}
	return nil
}

// cliFoldWith makes op's rule now that slk has th, the thread its link
// names: the rule's thread is th's, and with --like its conditions take
// in those of the message at the link.
func (a *App) cliFoldWith(op *cliFold, th CachedThread) gui.CLIReply {
	replies := make([]core.MessageItem, 0, len(th.Replies))
	for _, r := range th.Replies {
		if r.TS != th.Root.TS {
			replies = append(replies, r)
		}
	}
	if op.rule.Where == foldrules.WhereThread {
		op.rule.ThreadTS = th.Root.TS
	}
	if op.like {
		ts := string(op.at.MessageTS)
		i := slices.IndexFunc(append([]core.MessageItem{th.Root}, replies...), func(m core.MessageItem) bool { return m.TS == ts })
		if i < 0 {
			return gui.CLIReply{Failed: cliFoldNoMessage}
		}
		m := append([]core.MessageItem{th.Root}, replies...)[i]
		op.rule = op.rule.WithLike(gui.FoldSender(m))
		if !op.rule.HasCondition() {
			return gui.CLIReply{Incomplete: gui.CLIFoldLikeGaveNone}
		}
	}
	thread := a.foldThread(op.key.Channel, th.Root, replies)
	return a.cliFoldMake(op, &thread)
}

// cliFoldMake checks op's rule, counts what it matches in thread (nil
// for a rule made with no link), and keeps it unless the run is a dry
// one. The page is told with a toast: a change from a shell is never
// silent.
func (a *App) cliFoldMake(op *cliFold, thread *gui.Thread) gui.CLIReply {
	rule, err := op.rule.Checked()
	if err != nil {
		return gui.CLIReply{Incomplete: cliFoldWhy(err)}
	}
	var r gui.CLIReply
	if thread != nil {
		c := foldrules.CountOf(rule, gui.FoldMessages(*thread))
		r.Count = &gui.CLIFoldCount{Of: c.Of, Matches: c.Matches, Mentions: c.Mentions}
	}
	var change foldrules.Change
	if op.dryRun {
		err = a.checkFoldRule(op.team, rule)
	} else {
		change, err = a.saveFoldRule(op.team, rule)
	}
	var refusal *foldrules.Refusal
	switch {
	case errors.As(err, &refusal):
		return gui.CLIReply{Failed: refusal.Why}
	case err != nil:
		return gui.CLIReply{Failed: cliFoldNotSaved}
	case op.dryRun:
		r.Rules = []gui.CLIFoldRule{a.cliFoldLine(gui.CLIFoldWouldAdd, rule)}
		return r
	}
	a.threadPage.toasts.say(gui.CLIName + ": " + gui.CLIFoldAdded + " the rule " + change.Is.Name + ".")
	r.Rules = []gui.CLIFoldRule{a.cliFoldLine(gui.CLIFoldAdded, *change.Is)}
	return r
}
