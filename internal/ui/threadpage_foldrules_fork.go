package ui

import (
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/foldrules"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Folded messages (docs/fork.md, "Folded messages"): the reader's
// rules, kept by workspace in the cache (internal/foldrules, Book), and
// handed to the page's renderer with the thread and the channel, which
// marks each row a rule matches. Every way a rule is made or changed
// comes through the functions here (the command line now; the page's
// dialog and Settings next), so each passes the same check and each has
// the thread and the channel drawn again.

// pageFoldRules is the rules as this slk holds them.
type pageFoldRules struct {
	book *foldrules.Book
	// sets is each workspace's rules ready to match, compiled when
	// first asked for and again after a write here: not on every draw.
	// Another slk on the same cache does not write rules (only the page
	// and its command line do, through this App), so no write is missed.
	sets map[string]foldrules.Set
	// gen moves with every write: the parts that fold are fed again.
	gen uint64
	// readFailed is the workspace whose rules could not be read last:
	// the failure is logged once, not on every draw.
	readFailed string
	// undo is the page's changes to the rules that an Undo can still
	// take back, the newest last, and changes numbers them
	// (threadpage_foldpage_fork.go). It is in memory only. The newest
	// is taken back first, and then the one before it is offered again:
	// the rules are then as that change left them. A write of a rule
	// that is none of these (the command line's, a change in another
	// workspace) ends them all: the newest's gen is then no longer the
	// rules'.
	undo    []foldChange
	changes uint64
	// kept is the column the dialog's last count read
	// (threadpage_foldkept_fork.go).
	kept keptFoldShown
}

// SetFoldRules wires the rules of Folded messages.
func (a *App) SetFoldRules(b *foldrules.Book) {
	a.threadPage.folds = pageFoldRules{book: b, changes: firstFoldChange()}
}

const foldRulesNotKept = "This slk keeps no rules of Folded messages, so nothing was done."

// pageFolds is what the renderer folds by in the workspace slk shows.
func (a *App) pageFolds() gui.Folds {
	f := &a.threadPage.folds
	team := a.activeTeamID
	if f.book == nil || team == "" {
		return gui.Folds{}
	}
	set, ok := f.sets[team]
	if !ok {
		rules, err := f.book.Rules(team)
		if err != nil {
			// Messages are drawn whole this time, and the next draw
			// reads again: a failed read is not kept.
			if f.readFailed != team {
				debuglog.General("folded messages: reading the rules: %v", err)
				f.readFailed = team
			}
			return gui.Folds{SelfGroups: a.selfGroups}
		}
		f.readFailed = ""
		set = foldrules.Compile(rules)
		if f.sets == nil {
			f.sets = map[string]foldrules.Set{}
		}
		f.sets[team] = set
	}
	return gui.Folds{Rules: set, SelfGroups: a.selfGroups}
}

// foldRulesChanged has the rules read again and the parts that fold
// drawn again.
func (a *App) foldRulesChanged(team string) {
	f := &a.threadPage.folds
	delete(f.sets, team)
	f.gen++
}

// The rules are read and written for the workspace their caller names:
// the one slk showed when the request came, taken once there and
// carried to here, never the one slk shows when the write runs.

// foldRules is the rules of the workspace team, in the reader's order.
func (a *App) foldRules(team string) ([]foldrules.Rule, error) {
	f := &a.threadPage.folds
	if f.book == nil {
		return nil, &foldrules.Refusal{Why: foldRulesNotKept}
	}
	return f.book.Rules(team)
}

// checkFoldRule is why saveFoldRule would refuse r for the workspace
// team, nil when it would not (foldrules.Book.Check). It writes nothing.
func (a *App) checkFoldRule(team string, r foldrules.Rule) error {
	f := &a.threadPage.folds
	if f.book == nil {
		return &foldrules.Refusal{Why: foldRulesNotKept}
	}
	return f.book.Check(team, r)
}

// saveFoldRule keeps r for the workspace team: a new rule, or the one
// of its id changed (foldrules.Book.Save).
func (a *App) saveFoldRule(team string, r foldrules.Rule) (foldrules.Change, error) {
	f := &a.threadPage.folds
	if f.book == nil {
		return foldrules.Change{}, &foldrules.Refusal{Why: foldRulesNotKept}
	}
	change, err := f.book.Save(team, r)
	if err == nil {
		a.foldRulesChanged(team)
	}
	return change, err
}

// setFoldRuleOn turns the rule id of the workspace team on or off.
func (a *App) setFoldRuleOn(team, id string, on bool) (foldrules.Change, error) {
	f := &a.threadPage.folds
	if f.book == nil {
		return foldrules.Change{}, &foldrules.Refusal{Why: foldRulesNotKept}
	}
	change, err := f.book.SetOn(team, id, on)
	if err == nil && change.Was.On != change.Is.On {
		a.foldRulesChanged(team)
	}
	return change, err
}

// removeFoldRule forgets the rule id of the workspace team.
func (a *App) removeFoldRule(team, id string) (foldrules.Change, error) {
	f := &a.threadPage.folds
	if f.book == nil {
		return foldrules.Change{}, &foldrules.Refusal{Why: foldRulesNotKept}
	}
	change, err := f.book.Remove(team, id)
	if err == nil {
		a.foldRulesChanged(team)
	}
	return change, err
}

// moveFoldRule puts the rule id of the workspace team right before the
// rule before, or last with "" (foldrules.Book.Move).
func (a *App) moveFoldRule(team, id, before string) (foldrules.Change, error) {
	f := &a.threadPage.folds
	if f.book == nil {
		return foldrules.Change{}, &foldrules.Refusal{Why: foldRulesNotKept}
	}
	change, err := f.book.Move(team, id, before)
	if err == nil && change.Moved {
		a.foldRulesChanged(team)
	}
	return change, err
}

// undoFoldRule takes the change c of the workspace team back
// (foldrules.Book.Undo). The rules count as changed whether it ended
// well or not: an Undo that failed part way may have written.
func (a *App) undoFoldRule(team string, c foldrules.Change) error {
	f := &a.threadPage.folds
	if f.book == nil {
		return &foldrules.Refusal{Why: foldRulesNotKept}
	}
	err := f.book.Undo(team, c)
	a.foldRulesChanged(team)
	return err
}

// foldRuleSays is r in words (foldrules.Sentence), with its channel as
// slk names it: a channel with its "#", a direct message by its name.
func (a *App) foldRuleSays(r foldrules.Rule) string {
	conversation := ""
	if r.ChannelID != "" {
		name, kind := a.pinnedChannel(r.ChannelID)
		if conversation = name; kind != pinned.Direct {
			conversation = "#" + name
		}
	}
	return foldrules.Sentence(r, conversation)
}

// foldThread is root and replies as the page would draw them as a
// thread of channel, for what the rules read of each message
// (gui.FoldMessages): the names, the reader and his groups as the
// thread part has them. Those are the shown workspace's, so its caller
// has checked that the thread is in the workspace slk shows.
func (a *App) foldThread(channel string, root core.MessageItem, replies []core.MessageItem) gui.Thread {
	return gui.Thread{
		TeamID: a.activeTeamID, ChannelID: channel, ThreadTS: root.TS, Parent: root, Replies: replies,
		UserNames: a.threadPanel.UserNames(), ChannelNames: a.threadPanel.ChannelNames(),
		UserGroups: a.userGroups, EmojiCustoms: a.emojiCustoms,
		Now: time.Now(), Clock24: messages.Clock24(), SelfID: a.currentUserID,
		Folds: gui.Folds{SelfGroups: a.selfGroups},
	}
}
