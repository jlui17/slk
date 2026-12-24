package ui

import (
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/statusbar"
)

// slk's own commands from the page: a small allowlist over slk's
// commands, never a free ":" line (most commands open a dialog in the
// terminal). Each runs slk's own code for its key or command, with the
// target the page names, and says what slk said in its status bar as the
// outcome's reason. What each one writes:
//
//	agent        slk's agent-thread marks (its database) and herdr's row and tab
//	retitle      herdr's tab name, from the tab-name model
//	reload       nothing: it reconnects to Slack and fetches the open thread again
//	huddle       nothing: the link goes to the clipboard, through slk's copy
//	save-thread  a Markdown file in slk's export folder, which the page offers
//	star         Slack (stars.add, stars.remove)
//	hide-author  slk's suppression rules (config.toml)

// pageCommand is one command the page may run: where its target may be,
// and what runs.
type pageCommand struct {
	targets pageTargets
	run     func(a *App, act gui.Action) (tea.Cmd, pageOutcome)
}

// pageCommands is every command the page runs, by the name it sends.
var pageCommands = map[string]pageCommand{
	gui.CommandAgent:   {threadTargets, (*App).pageAgent},
	gui.CommandRetitle: {threadTargets, (*App).pageRetitle},
	gui.CommandSave:    {threadTargets, (*App).pageSaveThread},
	gui.CommandHuddle:  {threadOrChannelTargets, (*App).pageHuddle},
	gui.CommandReload:  {workspaceTargets, (*App).pageReload},
}

// pageRunCommand runs the command act names, once its target is where
// that command's targets may be.
func (a *App) pageRunCommand(act gui.Action) (tea.Cmd, pageOutcome) {
	name := act.Args.(*gui.Command).Name
	c, ok := pageCommands[name]
	if !ok {
		return nil, refused("The page cannot run that command.")
	}
	if why := a.refusePageTarget(act.Target, c.targets); why != "" {
		return nil, refused(why)
	}
	a.threadPage.header.commandsGen++ // its state may have moved (an agent mark)
	return c.run(a, act)
}

// toastOf runs run and returns its command and the toast it put in slk's
// status bar, as a sentence, "" when it put none.
func (a *App) toastOf(run func() tea.Cmd) (tea.Cmd, string) {
	seq := a.statusbar.ToastSeq()
	cmd := run()
	if a.statusbar.ToastSeq() == seq {
		return cmd, ""
	}
	if said := a.statusbar.Toast(); strings.HasSuffix(said, "…") {
		return cmd, said // "Reloading connections…" is a sentence already
	}
	return cmd, sentence(a.statusbar.Toast())
}

// saying is a Done outcome that says what slk said.
func saying(said string) pageOutcome {
	return pageOutcome{Outcome: gui.Outcome{State: gui.Done, Reason: said}}
}

// pageAgent is :agent on the thread slk shows: cmdAgent itself, which
// marks the thread and tracks it, or takes its mark away. Done when the
// mark moved, else Refused with slk's reason. It is a toggle, so it is
// refused when the mark is no longer the one the page's menu showed (the
// terminal or another slk moved it since); pageRunCommand has already
// moved commandsGen, so the menu shows the mark again.
func (a *App) pageAgent(act gui.Action) (tea.Cmd, pageOutcome) {
	before := a.agentThreadMarked(act.ChannelID, act.ThreadTS)
	if before != act.Args.(*gui.Command).Marked {
		return nil, refused("This thread's agent mark changed in slk. The menu shows it now.")
	}
	cmd, said := a.toastOf(func() tea.Cmd { return cmdAgent(a, commandArgs{}) })
	if a.agentThreadMarked(act.ChannelID, act.ThreadTS) == before {
		return cmd, refused(said)
	}
	return cmd, saying(said)
}

// pageRetitle is :retitle on the thread slk shows: cmdRetitle itself.
// Done once the label is asked for (the tab is renamed when the model
// answers), else Refused with slk's reason.
func (a *App) pageRetitle(gui.Action) (tea.Cmd, pageOutcome) {
	gen := a.agentSidebar.retitleGen
	cmd, said := a.toastOf(func() tea.Cmd { return cmdRetitle(a, commandArgs{}) })
	if a.agentSidebar.retitleGen == gen {
		return cmd, refused(said)
	}
	return cmd, saying(said)
}

// pageReload is ctrl+r: reloadConnections itself.
func (a *App) pageReload(gui.Action) (tea.Cmd, pageOutcome) {
	if a.reloader == nil {
		return nil, refused("slk cannot reload its connections here.")
	}
	cmd, said := a.toastOf(a.reloadConnections)
	return cmd, saying(said)
}

// withFocus runs run with slk's focus on panel, then puts it back. The
// commands below read the focus to find what they act on (H the thread's
// conversation, S the thread); the page names that instead, and slk's
// focus stays where it was.
func (a *App) withFocus(panel Panel, run func() tea.Cmd) tea.Cmd {
	was := a.focusedPanel
	a.focusedPanel = panel
	defer func() { a.focusedPanel = was }()
	return run()
}

// pageHuddle is H on the conversation or the thread the page names:
// cmdHuddle, which copies the huddle link of the thread's conversation
// with the thread focused, and of the conversation slk shows otherwise.
func (a *App) pageHuddle(act gui.Action) (tea.Cmd, pageOutcome) {
	panel := PanelMessages
	if act.ThreadTS != "" {
		panel = PanelThread
	}
	var cmd tea.Cmd
	var said, copied string
	a.withFocus(panel, func() tea.Cmd {
		copied = a.copiedBy(func() { cmd, said = a.toastOf(func() tea.Cmd { return cmdHuddle(a, commandArgs{}) }) })
		return nil
	})
	out := saying(said)
	out.Copied = copied // for the page to copy (threadpage_copy_fork.go)
	return cmd, out
}

// pageSaveThread is S on the thread slk shows: saveThreadToFile, which
// writes it as Markdown into slk's export folder. Pending until the file
// is written; then the page is offered it (gui.Store.AddSaved), since
// slk's folder may be where the browser cannot reach (in docker).
func (a *App) pageSaveThread(act gui.Action) (tea.Cmd, pageOutcome) {
	save := a.withFocus(PanelThread, a.saveThreadToFile)
	if save == nil {
		return nil, refused("This thread has nothing to save yet.")
	}
	awaits := "save " + act.ID
	return func() tea.Msg { return pageHeaderMsg{awaits: awaits, msg: save()} }, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: awaits}
}

// pageHeaderMsg is the answer to a command run from the page, held for
// the page's reducer (reducePageHeader): awaits names its outcome.
type pageHeaderMsg struct {
	awaits string
	msg    tea.Msg
}

// reducePageHeader hands m's message to the reducer slk hands it to, so
// the terminal says what it says for its own key, and settles the page's
// outcome from it.
func (a *App) reducePageHeader(m pageHeaderMsg) tea.Cmd {
	p := &a.threadPage
	cmd, _ := reduceIO(a, m.msg)
	switch inner := m.msg.(type) {
	case statusbar.ThreadSavedMsg:
		name := filepath.Base(inner.Path)
		p.header.saved = savedThread{id: p.store.AddSaved(name, inner.Path), name: name}
		p.header.commandsGen++
		p.settleOutcome(m.awaits, "")
	case statusbar.ThreadSaveFailedMsg:
		p.settleOutcome(m.awaits, saveFailure(inner.Reason))
	}
	return cmd
}

// saveFailure is a failed save in the page's words (couldNot).
func saveFailure(reason string) string { return couldNot("save the thread", reason) }

// couldNot is slk failing to do what in the page's words. The reason is
// an os error that names the file or folder ("mkdir /home/…: permission
// denied"), and the page holds no path of the machine, so it says only
// the cause after the last ": ", and nothing when that names a path.
func couldNot(what, reason string) string {
	reason = strings.TrimSuffix(reason, ".")
	if i := strings.LastIndex(reason, ": "); i >= 0 {
		reason = reason[i+2:]
	}
	if reason == "" || strings.ContainsAny(reason, `/\`) {
		return "slk could not " + what + "."
	}
	return "slk could not " + what + " (" + reason + ")."
}

// savedThread is the thread file slk saved last for the page.
type savedThread struct{ id, name string }

// pageHeader is the threadPage's state for the commands: commandsGen
// moves with every command from the page, hiddenGen with every change to
// the hidden people it made, hiddenWanted once a page asked for them.
type pageHeader struct {
	commandsGen, hiddenGen uint64
	hiddenWanted           bool
	saved                  savedThread
}

// pageStar is a click on the star in slk's header for the conversation
// the page names, asking for the state the page shows next:
// setStarredChannel, which moves the sidebar row and the header's star at
// once and puts both back when Slack refuses. Pending until Slack
// answers.
func (a *App) pageStar(act gui.Action) (tea.Cmd, pageOutcome) {
	want := act.Args.(*gui.Star).Starred
	cmd := a.setStarredChannel(act.ChannelID, want)
	if cmd == nil {
		return nil, refused("That conversation isn't in the sidebar, so slk cannot star it.")
	}
	a.threadPage.header.commandsGen++
	seq := a.starSeqs[a.activeTeamID+"\x00"+act.ChannelID]
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: starKey(a.activeTeamID, act.ChannelID, seq)}
}

func starKey(teamID, channelID string, seq int) string {
	return fmt.Sprintf("star %s %s %d", teamID, channelID, seq)
}

// settleStar ends a star's outcome from Slack's answer to it.
func (p *threadPage) settleStar(msg tea.Msg) {
	m, ok := msg.(ChannelStarSetMsg)
	if !ok {
		return
	}
	failed := ""
	if m.Err != nil {
		failed = fmt.Sprintf("Slack did not change the star (%s).", slackSaid(m.Err))
	}
	p.header.commandsGen++
	p.settleOutcome(starKey(m.TeamID, m.ChannelID, m.Seq), failed)
}

// pageHideAuthor is :suppress's question answered on the page for the
// message the page names: cmdSuppress's checks on that message, then the
// step its answer runs (addSuppression) with the rule the answer makes,
// its author named as the list of hidden people names her (hideNames).
func (a *App) pageHideAuthor(act gui.Action) (tea.Cmd, pageOutcome) {
	msg, ok := a.pageMessage(act.Target)
	switch {
	case !ok:
		return nil, refused("Pick a message to hide its author.")
	case msg.UserID == "":
		return nil, refused("This message has no author to hide.")
	case a.isOwnMessage(msg):
		return nil, refused("You can't hide your own messages.")
	}
	name, who := a.hideNames(msg)
	rule := core.SuppressRule{AuthorID: msg.UserID, ChannelID: act.ChannelID, Note: name + " " + a.suppressPlace(act.ChannelID)}
	if act.Args.(*gui.HideAuthor).Everywhere {
		rule = core.SuppressRule{AuthorID: msg.UserID, Note: name}
	}
	team := a.activeTeamID
	cmd, said := a.toastOf(func() tea.Cmd { return a.addSuppression(SuppressAuthorMsg{TeamID: team, Rule: rule, Name: who}) })
	a.threadPage.header.hiddenGen++
	if !slices.ContainsFunc(a.suppression.Rules(team).Rules(), func(r core.SuppressRule) bool {
		return r.AuthorID == rule.AuthorID && r.ChannelID == rule.ChannelID
	}) {
		return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Failed, Reason: couldNot("hide "+who, said)}}
	}
	return cmd, saying(said)
}

// pageHiddenList is the page asking for slk's hidden people, which the
// hidden part carries from then on.
func (a *App) pageHiddenList(gui.Action) (tea.Cmd, pageOutcome) {
	a.threadPage.header.hiddenWanted = true
	a.threadPage.header.hiddenGen++
	a.askHiddenNames()
	return nil, pageOutcome{}
}

// pageUnhide is Backspace on a rule in :suppressed, for the rule the page
// names: the same removal, the same notes when it cannot, and the same
// reload that brings the person's messages back.
func (a *App) pageUnhide(act gui.Action) (tea.Cmd, pageOutcome) {
	u := act.Args.(*gui.Unhide)
	rules := a.suppression.Rules(a.activeTeamID).Rules()
	i := slices.IndexFunc(rules, func(r core.SuppressRule) bool { return r.AuthorID == u.Author && r.ChannelID == u.Channel })
	if i < 0 {
		return nil, refused("That person is no longer hidden in slk's list.")
	}
	a.threadPage.header.hiddenGen++
	if err := a.suppression.Remove(a.activeTeamID, rules[i]); err != nil {
		why := "slk could not remove the rule: " + err.Error() + "."
		switch {
		case errors.Is(err, core.ErrSuppressRuleNotEditable):
			why = "Remove this rule from config.toml by hand."
		case errors.Is(err, core.ErrSuppressionUnsupported):
			why = "Rules cannot be changed here."
		}
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Failed, Reason: why}}
	}
	if a.suppressList.IsVisible() {
		a.refreshSuppressList() // the terminal's list, when it is open, loses the row too
	}
	return a.reloadAfterRuleRemoval(), saying("")
}

// pageHidden is slk's hidden people for the active workspace, in
// :suppressed's words (refreshSuppressList, hiddenWho).
func (a *App) pageHidden() gui.Hidden {
	h := gui.Hidden{TeamID: a.activeTeamID}
	for _, r := range a.suppression.Rules(a.activeTeamID).Rules() {
		h.Rules = append(h.Rules, gui.HiddenRule{Who: a.hiddenWho(r), Where: a.suppressPlace(r.ChannelID), Author: r.AuthorID, Channel: r.ChannelID})
	}
	return h
}

// inHerdrPane says slk runs in a herdr pane: SetAgentReporter installed
// the reporter, with the tab namer and the user lookup :agent and
// :retitle need (wireHerdr, with the marks).
func (a *App) inHerdrPane() bool { return a.agentSidebar.report != nil }

// commandsFed is what the commands part last fed from.
type commandsFed struct {
	team, channel, threadChannel, threadTS string
	starred, herdr                         bool
	gen, marks                             uint64
	// pinned is the open thread's pin, which is its agent mark: a pin
	// or unpin from the page, or another slk's, moves the menu's mark.
	pinned bool
}

// commandsPart feeds what the headers' controls need. Its key is what
// slk shows, the conversation's star (the header glyph's own state),
// commandsGen, which every command from the page moves, and marksGen,
// which every :agent moves; the agent mark (a database read) and the
// places are read only when the key moved.
type commandsPart struct {
	fed bool
	key commandsFed
}

func (c *commandsPart) forget() { c.fed = false }

func (c *commandsPart) feed(a *App) {
	p := &a.threadPage
	key := commandsFed{team: a.activeTeamID, gen: p.header.commandsGen, marks: a.agentSidebar.marksGen, herdr: a.inHerdrPane()}
	if a.pageNotice() == "" && a.messagepane != nil {
		key.channel, key.starred = a.activeChannelID, a.messagepane.HeaderStarred()
	}
	if a.threadVisible && !a.threadPanel.IsEmpty() {
		key.threadChannel, key.threadTS = a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
		key.pinned = a.pinnedActive() && a.agentThreadMarked(key.threadChannel, key.threadTS)
	}
	if c.fed && key == c.key {
		return
	}
	c.fed, c.key = true, key
	cmds := gui.Commands{
		TeamID: key.team, Workspace: a.activeTeamName(),
		ChannelID: key.channel, Starred: key.starred,
		ThreadChannelID: key.threadChannel, ThreadTS: key.threadTS, Herdr: key.herdr,
		SavedID: p.header.saved.id, SavedName: p.header.saved.name,
	}
	if key.channel != "" {
		cmds.ChannelWhere = a.suppressPlace(key.channel)
	}
	if key.threadTS != "" {
		cmds.ThreadWhere = a.suppressPlace(key.threadChannel)
		cmds.AgentMarked = a.agentThreadMarked(key.threadChannel, key.threadTS)
	}
	p.store.SetCommands(cmds)
}

// hiddenPart feeds slk's hidden people once a page asked for them
// (pageHiddenList), and again after each change the page made.
type hiddenPart struct {
	fed  bool
	team string
	gen  uint64
	// names is the version of slk's names the list was drawn from: a
	// name that arrives (askHiddenNames) replaces the note's.
	names uint64
}

func (h *hiddenPart) forget() { h.fed = false }

func (h *hiddenPart) feed(a *App) {
	p := &a.threadPage
	var names uint64
	if a.userNames != nil {
		names = a.userNames.Version()
	}
	if !p.header.hiddenWanted || (h.fed && h.team == a.activeTeamID && h.gen == p.header.hiddenGen && h.names == names) {
		return
	}
	h.fed, h.team, h.gen, h.names = true, a.activeTeamID, p.header.hiddenGen, names
	p.store.SetHidden(a.pageHidden())
}
