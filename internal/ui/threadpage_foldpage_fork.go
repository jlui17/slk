package ui

import (
	"errors"
	"math/rand/v2"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Folded messages on the page (docs/fork.md, "Folded messages"): the
// dialog's saves, the switch and Remove of a rule's row, the Undo of
// each, and the dialog's count. Every write names as its target the
// workspace it is for (the one the dialog was opened in, the one the
// rules' list was drawn for), which slk checks against the one it shows
// before the write (workspaceTargets) and carries to the rules
// (saveFoldRule and the rest, threadpage_foldrules_fork.go): a rule is
// never kept for a workspace slk switched to meanwhile. A save is also
// checked against that workspace's conversations and rules
// (refusePageFoldRule).

// foldRulesAreNoPlace is why a write of a rule takes any place counter.
const foldRulesAreNoPlace = "a rule of Folded messages is its workspace's, which the target names and slk checks; slk's moves within the workspace do not change it"

// foldChange is a change the page made to the rules, which an Undo
// takes back: its number, as the change's outcome gave it, the
// workspace it was made in, what the page said of it, and the rules'
// gen once it was written.
type foldChange struct {
	n      uint64
	team   string
	change foldrules.Change
	said   string
	gen    uint64
}

// maxFoldUndo is the most changes slk keeps for Undo: the oldest goes.
const maxFoldUndo = 16

// firstFoldChange is the number before a starting slk's first change:
// drawn at random, so the numbers of one slk are not those of the slk
// before it, and an Undo the page still shows from before a restart
// names no change of this one. It and the changes after it are whole
// numbers the page's JavaScript holds exactly (under 2^53).
func firstFoldChange() uint64 { return rand.Uint64N(1 << 52) }

// noteFoldChange keeps c, which the page just wrote and said as said,
// as the change an Undo takes back next, and numbers it. The changes
// kept before it stay when c followed the newest of them with no other
// write between, in the same workspace; else they are dropped.
func (a *App) noteFoldChange(team string, c foldrules.Change, said string) uint64 {
	f := &a.threadPage.folds
	if n := len(f.undo); n > 0 && (f.undo[n-1].gen != f.gen-1 || f.undo[n-1].team != team) {
		f.undo = nil
	}
	f.changes++
	f.undo = append(f.undo, foldChange{n: f.changes, team: team, change: c, said: said, gen: f.gen})
	if len(f.undo) > maxFoldUndo {
		f.undo = slices.Delete(f.undo, 0, len(f.undo)-maxFoldUndo)
	}
	return f.changes
}

// foldUndo is the change an Undo takes back now, when one stands: the
// newest kept, while no rule was written since.
func (a *App) foldUndo() (foldChange, bool) {
	f := &a.threadPage.folds
	if n := len(f.undo); n > 0 && f.undo[n-1].gen == f.gen {
		return f.undo[n-1], true
	}
	return foldChange{}, false
}

// foldOutcome is where a write of a rule stands after err: done with
// what the page says of it, refused with the rule check's sentence and
// the field at fault, or failed when the cache did not take it.
func foldOutcome(err error, made gui.FoldRuleMade) pageOutcome {
	var refusal *foldrules.Refusal
	switch {
	case err == nil:
		return pageOutcome{Outcome: gui.Outcome{State: gui.Done, Made: gui.FoldRuleMadeJSON(made)}}
	case errors.As(err, &refusal):
		return pageOutcome{Outcome: gui.Outcome{State: gui.Refused, Reason: refusal.Why, Made: gui.FoldRuleMadeJSON(gui.FoldRuleMade{Field: refusal.Field})}}
	}
	return pageOutcome{Outcome: gui.Outcome{State: gui.Failed, Reason: "slk could not save the rule. Nothing changed."}}
}

// pageSaveFoldRule keeps the rule the dialog made or changed, and says
// how many messages it folds in the column the dialog stood over.
func (a *App) pageSaveFoldRule(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.SaveFoldRule)
	if why := a.refusePageFoldRule(act.TeamID, args.Rule); why != "" {
		return nil, refused(why)
	}
	change, err := a.saveFoldRule(act.TeamID, args.Rule)
	if err != nil {
		return nil, foldOutcome(err, gui.FoldRuleMade{})
	}
	folded, counted := 0, false
	if shown, ok := a.foldShown(act.Target); ok && change.Is.On {
		c := foldrules.CountOf(*change.Is, shown.Placed)
		folded, counted = c.Matches-c.Mentions, true
	}
	made := gui.FoldRuleMade{Said: gui.FoldRuleSaved(change.Is.Name, folded, counted), Rule: change.Is.ID}
	made.Undo = a.noteFoldChange(act.TeamID, change, made.Said)
	return nil, foldOutcome(nil, made)
}

// refusePageFoldRule says why slk keeps no rule r from the page for the
// workspace team, which is the one slk shows, or "" when r is a new
// rule or the edit of one team has, for a conversation of team. A rule
// with an id team does not have is none of the page's: slk would keep
// it as it is, the Undo of a Remove (foldrules.Book.Save), so the edit
// of another workspace's rule would be copied here under its id. A
// channel slk does not know in team is not checked for an edit that
// leaves the rule in it: the reader may have left the conversation
// since. A failed read of the rules refuses nothing: the save says it.
func (a *App) refusePageFoldRule(team string, r foldrules.Rule) string {
	channel := ""
	if r.ID != "" {
		rules, err := a.foldRules(team)
		if err != nil {
			return ""
		}
		at := slices.IndexFunc(rules, func(kept foldrules.Rule) bool { return kept.ID == r.ID })
		if at < 0 {
			return "slk has no such rule in this workspace, so nothing was saved."
		}
		channel = rules[at].ChannelID
	}
	if r.ChannelID == "" || r.ChannelID == channel || a.foldConversationKnown(r.ChannelID) {
		return ""
	}
	return "slk has no such conversation in this workspace, so no rule was saved."
}

// foldConversationKnown is whether id is a conversation of the
// workspace slk shows: one it has a name for (its sidebar's, and the
// channels it knows the reader is not in), the one it shows, or the
// open thread's.
func (a *App) foldConversationKnown(id string) bool {
	if _, ok := a.channelNames[id]; ok || id == a.activeChannelID {
		return true
	}
	return a.threadVisible && !a.threadPanel.IsEmpty() && id == a.threadPanel.ChannelID()
}

// pageSetFoldRuleOn turns a rule on or off.
func (a *App) pageSetFoldRuleOn(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.SetFoldRuleOn)
	change, err := a.setFoldRuleOn(act.TeamID, args.RuleID, args.On)
	if err != nil {
		return nil, foldOutcome(err, gui.FoldRuleMade{})
	}
	made := gui.FoldRuleMade{Said: gui.FoldRuleTurned(change.Is.Name, change.Is.On, a.foldReach(act.TeamID, *change.Is))}
	if change.Was.On != change.Is.On {
		made.Undo = a.noteFoldChange(act.TeamID, change, made.Said)
	}
	return nil, foldOutcome(nil, made)
}

// pageRemoveFoldRule forgets a rule.
func (a *App) pageRemoveFoldRule(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.RemoveFoldRule)
	change, err := a.removeFoldRule(act.TeamID, args.RuleID)
	if err != nil {
		return nil, foldOutcome(err, gui.FoldRuleMade{})
	}
	made := gui.FoldRuleMade{Said: gui.FoldRuleRemoved(change.Was.Name)}
	made.Undo = a.noteFoldChange(act.TeamID, change, made.Said)
	return nil, foldOutcome(nil, made)
}

// pageMoveFoldRule gives a rule another place among the workspace's
// rules. A move to where the rule stands changes nothing and says
// nothing.
func (a *App) pageMoveFoldRule(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.MoveFoldRule)
	change, err := a.moveFoldRule(act.TeamID, args.RuleID, args.Before)
	if err != nil {
		return nil, foldOutcome(err, gui.FoldRuleMade{})
	}
	var made gui.FoldRuleMade
	if change.Moved {
		made.Said = gui.FoldRuleMoved(change.Is.Name)
		made.Undo = a.noteFoldChange(act.TeamID, change, made.Said)
	}
	return nil, foldOutcome(nil, made)
}

// pageUndoFoldRule takes back the page's last change to the rules: a
// rule it made is removed, one it changed, turned or removed is kept
// again as it was, and one it moved or removed stands where it stood
// (foldrules.Book.Undo). It is refused once the rules changed again
// otherwise (the command line, another workspace's change): the rule as
// it was would overwrite the later change. The rules are then as the
// page's change before that one left them, so that change is the one
// an Undo takes back next, and the outcome says it again with its
// number: after two removals, two Undos bring both rules back.
func (a *App) pageUndoFoldRule(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.UndoFoldRule)
	last, ok := a.foldUndo()
	if !ok || args.Change == 0 || last.n != args.Change || last.team != act.TeamID {
		return nil, refused(gui.FoldRuleUndone)
	}
	if err := a.undoFoldRule(last.team, last.change); err != nil {
		return nil, foldOutcome(err, gui.FoldRuleMade{})
	}
	f := &a.threadPage.folds
	f.undo = f.undo[:len(f.undo)-1]
	var made gui.FoldRuleMade
	if n := len(f.undo); n > 0 {
		f.undo[n-1].gen = f.gen
		made = gui.FoldRuleMade{Said: f.undo[n-1].said, Undo: f.undo[n-1].n}
	}
	return nil, foldOutcome(nil, made)
}

// foldShown is the messages of the column t names that a rule may fold,
// when slk shows that column: the open thread, or the conversation's
// messages as slk holds them.
func (a *App) foldShown(t gui.Target) (gui.FoldShown, bool) {
	switch {
	case t.TeamID != a.activeTeamID:
		return gui.FoldShown{}, false
	case t.ThreadTS != "":
		if !a.threadVisible || a.threadPanel.IsEmpty() || t.ChannelID != a.threadPanel.ChannelID() || t.ThreadTS != a.threadPanel.ThreadTS() {
			return gui.FoldShown{}, false
		}
		return a.foldShownOnce(t, nil, func() gui.FoldShown {
			return gui.FoldShownThread(a.foldThread(t.ChannelID, a.threadPanel.ParentMsg(), a.threadPanel.Replies()))
		}), true
	case a.messagepane == nil || a.refuseChannelTarget(gui.Target{ChannelID: t.ChannelID}) != "":
		return gui.FoldShown{}, false
	}
	return a.foldShownOnce(t, a.messagepane, func() gui.FoldShown {
		return gui.FoldShownChannel(gui.Channel{
			TeamID: a.activeTeamID, ChannelID: t.ChannelID, Messages: a.messagepane.Messages(),
			UserNames: a.threadPanel.UserNames(), ChannelNames: a.threadPanel.ChannelNames(),
			UserGroups: a.userGroups, EmojiCustoms: a.emojiCustoms,
			Now: time.Now(), Clock24: messages.Clock24(), SelfID: a.currentUserID,
			Folds: gui.Folds{SelfGroups: a.selfGroups},
		})
	}), true
}

// foldConversation is the conversation id as slk names it: a channel
// with its "#", a direct message by its name; "" for none.
func (a *App) foldConversation(id string) string {
	if id == "" {
		return ""
	}
	name, kind := a.pinnedChannel(id)
	if kind == pinned.Direct {
		return name
	}
	return "#" + name
}

// pageFoldRulePreview answers the dialog's ask in the fold-rule-preview
// part: the rule it fills in from the target's message (Like), or the
// count of the rule the dialog stands at, over the column the target
// names. The count needs no name, which only a save asks for. It keeps
// nothing.
func (a *App) pageFoldRulePreview(act gui.Action) (tea.Cmd, pageOutcome) {
	ask := act.Args.(*gui.FoldRulePreviewAsk)
	p := gui.FoldPreview{TeamID: act.TeamID, Seq: ask.Seq}
	shown, ok := a.foldShown(act.Target)
	if ok {
		p.ChannelID, p.ThreadTS = shown.ChannelID, shown.ThreadOf(act.MessageTS)
		p.Conversation = a.foldConversation(shown.ChannelID)
	}
	var rule foldrules.Rule
	if ask.Rule != nil {
		rule = *ask.Rule
	}
	if ask.Like {
		like, found := shown.Like(act.MessageTS)
		if !found {
			p.Says[0] = gui.FoldPreviewNoMessage
			a.threadPage.store.SetFoldPreview(p)
			return nil, pageOutcome{}
		}
		p.Like, rule = &like, like.Rule
	}
	if strings.TrimSpace(rule.Name) == "" {
		rule.Name = "-"
	}
	checked, err := rule.Checked()
	var refusal *foldrules.Refusal
	switch {
	case errors.As(err, &refusal) && refusal.Field == "":
		p.Says[0] = gui.FoldPreviewNoCondition
	case err != nil:
		p.Refused = refusal
	case errors.As(a.checkFoldRule(act.TeamID, checked), &refusal):
		p.Refused = refusal // a failed read of the rules is none: the save says it
	case !ok:
		p.Says[0] = gui.FoldPreviewNoColumn
	default:
		c, sample := shown.Count(checked, act.MessageTS)
		p.Says, p.Sample = gui.FoldCountSays(checked, c, shown, a.foldReach(act.TeamID, checked)), sample
	}
	a.threadPage.store.SetFoldPreview(p)
	return nil, pageOutcome{}
}

// foldRulesFed is what the fold-rules part last fed.
type foldRulesFed struct {
	fed   bool
	team  string
	gen   uint64 // the rules' (pageFoldRules)
	names int    // the channel names slk knows: a rule's sentence names its channel
	pins  uint64 // the pinned threads' (pinnedThreads.gen): a rule for one thread is listed under that thread's title
	open  string // the thread slk has open (foldOpenThread): a rule for it reaches "this thread"
}

// foldRulesPart feeds the rules of the workspace slk shows.
type foldRulesPart struct{ fed foldRulesFed }

func (f *foldRulesPart) forget() { f.fed = foldRulesFed{} }

func (f *foldRulesPart) feed(a *App) {
	fed := foldRulesFed{fed: true, team: a.activeTeamID, gen: a.threadPage.folds.gen, names: len(a.channelNames), pins: a.pinnedThreads.gen, open: a.foldOpenThread()}
	if fed == f.fed {
		return
	}
	f.fed = fed
	rules, err := a.foldRules(fed.team)
	if err != nil || fed.team == "" {
		a.threadPage.store.SetFoldRules(fed.team, nil)
		return
	}
	rows := make([]gui.FoldRuleRow, len(rules))
	for i, r := range rules {
		rows[i] = gui.FoldRuleRow{Rule: r, Says: a.foldRuleSays(r), Conversation: a.foldConversation(r.ChannelID), Thread: a.foldThreadTitle(fed.team, r), Reach: a.foldReach(fed.team, r)}
	}
	a.threadPage.store.SetFoldRules(fed.team, rows)
}

// foldOpenThread names the thread slk has open, its channel and its
// first message, "" for none.
func (a *App) foldOpenThread() string {
	if !a.threadVisible || a.threadPanel.IsEmpty() {
		return ""
	}
	return a.threadPanel.ChannelID() + "/" + a.threadPanel.ThreadTS()
}

// foldReach is where r, a rule of the workspace team, applies as the
// page says it (foldrules.Reach): a rule for the thread slk has open
// reaches "this thread".
func (a *App) foldReach(team string, r foldrules.Rule) string {
	here := team == a.activeTeamID && a.foldOpenThread() == r.ChannelID+"/"+r.ThreadTS
	return foldrules.Reach(r, a.foldConversation(r.ChannelID), a.foldThreadTitle(team, r), here)
}

// foldThreadTitle is the title slk has for the thread of r, a rule for
// one thread: the pinned thread's, "" for a thread that is not pinned
// (the page names the thread it shows by its own header) and for a rule
// of a channel or of every channel.
func (a *App) foldThreadTitle(team string, r foldrules.Rule) string {
	if r.Where != foldrules.WhereThread {
		return ""
	}
	t, ok := a.pinnedThread(pinned.Key{Team: team, Channel: r.ChannelID, Thread: r.ThreadTS})
	if !ok {
		return ""
	}
	return t.Facts.Title
}
