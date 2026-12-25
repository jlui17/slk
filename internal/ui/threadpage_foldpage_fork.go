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

// foldChange is the last change the page made to the rules, which an
// Undo takes back: its number, as the change's outcome gave it, and
// the workspace it was made in.
type foldChange struct {
	n      uint64
	team   string
	change foldrules.Change
}

// firstFoldChange is the number before a starting slk's first change:
// drawn at random, so the numbers of one slk are not those of the slk
// before it, and an Undo the page still shows from before a restart
// names no change of this one. It and the changes after it are whole
// numbers the page's JavaScript holds exactly (under 2^53).
func firstFoldChange() uint64 { return rand.Uint64N(1 << 52) }

// noteFoldChange keeps c as the change an Undo takes back and numbers
// it.
func (a *App) noteFoldChange(team string, c foldrules.Change) uint64 {
	f := &a.threadPage.folds
	f.changes++
	f.last = foldChange{n: f.changes, team: team, change: c}
	return f.changes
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
	made := gui.FoldRuleMade{Undo: a.noteFoldChange(act.TeamID, change)}
	folded, counted := 0, false
	if shown, ok := a.foldShown(act.Target); ok && change.Is.On {
		c := foldrules.CountOf(*change.Is, shown.Placed)
		folded, counted = c.Matches-c.Mentions, true
	}
	made.Said = gui.FoldRuleSaved(change.Is.Name, folded, counted)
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
	made := gui.FoldRuleMade{Said: gui.FoldRuleTurned(change.Is.Name, change.Is.On)}
	if change.Was.On != change.Is.On {
		made.Undo = a.noteFoldChange(act.TeamID, change)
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
	return nil, foldOutcome(nil, gui.FoldRuleMade{Said: gui.FoldRuleRemoved(change.Was.Name), Undo: a.noteFoldChange(act.TeamID, change)})
}

// pageUndoFoldRule takes back the page's last change to the rules: a
// rule it made is removed, and one it changed, turned or removed is
// kept again as it was. It is refused once the rules changed again, by
// the page or the command line: the rule as it was would overwrite the
// later change.
func (a *App) pageUndoFoldRule(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.UndoFoldRule)
	last := a.threadPage.folds.last
	if args.Change == 0 || last.n != args.Change || last.team != act.TeamID {
		return nil, refused(gui.FoldRuleUndone)
	}
	var err error
	if last.change.Was == nil {
		_, err = a.removeFoldRule(last.team, last.change.Is.ID)
	} else {
		_, err = a.saveFoldRule(last.team, *last.change.Was)
	}
	return nil, foldOutcome(err, gui.FoldRuleMade{})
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
		p.Says, p.Sample = gui.FoldCountSays(checked, c, shown, a.foldConversation(checked.ChannelID)), sample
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
}

// foldRulesPart feeds the rules of the workspace slk shows.
type foldRulesPart struct{ fed foldRulesFed }

func (f *foldRulesPart) forget() { f.fed = foldRulesFed{} }

func (f *foldRulesPart) feed(a *App) {
	fed := foldRulesFed{fed: true, team: a.activeTeamID, gen: a.threadPage.folds.gen, names: len(a.channelNames)}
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
		rows[i] = gui.FoldRuleRow{Rule: r, Says: a.foldRuleSays(r), Conversation: a.foldConversation(r.ChannelID)}
	}
	a.threadPage.store.SetFoldRules(fed.team, rows)
}
