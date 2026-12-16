package ui

import (
	"strings"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/compose"
)

// A slash command sent from a page box runs as Enter runs it in slk's
// box (trySlashCommand), from slk's box, which holds the page's text
// (pageCompose checked it): the same built-ins, the same remote run, the
// same text given back with the same reason when it does not run. What
// the page leaves out is what would move the terminal: Enter's leaving
// insert mode, a queued app dialog opening, the move of focus that
// follows a switch of conversation, and /msg's INSERT mode in the direct
// message's box (pageConversationOpened).

// pageSlash runs the command in box, slk's box for key, for the page's
// act: Done when slk did it, Pending while Slack runs it or slk opens the
// conversation it names, Refused with slk's reason when it did not run,
// the typed text then back in the box as slk puts it back.
func (a *App) pageSlash(act gui.Action, panel Panel, box *compose.Model, key core.DraftKey) (tea.Cmd, pageOutcome) {
	typed, _ := box.SlotText(key.TeamID, key.ChannelID, key.ThreadTS)
	name, _, _ := parseSlashCommand(typed)
	opens := name == "/open" || name == "/join" || name == "/msg" || name == "/dm"
	if why := a.pageTerminalBusy(true); opens && why != "" {
		return nil, refused(why) // a switch moves the terminal's typing to another box
	}
	_, builtin := slashCommands[name]
	stay, queue := a.stayInInsertAfterSend, a.actionQueue
	a.stayInInsertAfterSend, a.actionQueue = true, nil // Enter's exit from insert mode, and the dialog it opens
	cmd, _ := a.trySlashCommand(panel, box, key.ChannelID, key.ThreadTS)
	a.stayInInsertAfterSend, a.actionQueue = stay, queue
	if back, _ := box.SlotText(key.TeamID, key.ChannelID, key.ThreadTS); back == typed {
		return cmd, refused(sentence(a.statusbar.Toast()))
	}
	if !builtin {
		a.notePageFormAsk(act.ID, key.TeamID, key.ChannelID, "") // its app's form opens on the page (threadpage_forms_fork.go)
	}
	awaits := "command " + act.ID
	cmd = pageCommandSteps(awaits, cmd)
	if opens || !builtin {
		return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: awaits}
	}
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageSlashCommand says text, a page box's text, is a slash command,
// which slk runs, never posts: the terminal's test (parseSlashCommand).
// A send or a reply whose text is one may move slk's place
// (pageActionMoves). The page holds the same rule; the wire fixture's
// cases (wireSlashCases) are the contract between the two.
func pageSlashCommand(text string) bool {
	_, _, ok := parseSlashCommand(text)
	return ok
}

// sentence is a status bar toast as the page says it, ending in a stop.
func sentence(s string) string {
	if s == "" || strings.HasSuffix(s, ".") {
		return s
	}
	return s + "."
}

// pageCommandMsg is a message a command run from the page led to, held
// for the page's reducer (reducePageCommand): awaits names the page's
// outcome for it.
type pageCommandMsg struct {
	awaits string
	msg    tea.Msg
}

// pageCommandSteps has what cmd leads to come back as pageCommandMsg,
// for the steps that settle the page's outcome or would move slk's
// focus: a switch of conversation lands as the page's (landPageSwitch).
func pageCommandSteps(awaits string, cmd tea.Cmd) tea.Cmd {
	if cmd == nil {
		return nil
	}
	return func() tea.Msg {
		switch m := cmd().(type) {
		case tea.BatchMsg:
			for i, c := range m {
				m[i] = pageCommandSteps(awaits, c)
			}
			return m
		case ChannelSelectedMsg:
			return pageCommandMsg{awaits, m}
		case channelLookupMsg, ChannelJoinedMsg, ChannelJoinFailedMsg, commandRanMsg,
			NewMessageOpenedMsg, NewMessageFailedMsg: // threadpage_people_fork.go
			return pageCommandMsg{awaits, m}
		default:
			return m
		}
	}
}

// reducePageCommand hands m's message to the reducer slk hands it to,
// and settles the page's outcome from it.
func (a *App) reducePageCommand(m pageCommandMsg) tea.Cmd {
	p := &a.threadPage
	var cmd tea.Cmd
	switch inner := m.msg.(type) {
	case ChannelSelectedMsg:
		var why string
		cmd, why = a.landPageSwitch(inner)
		p.settleSaying(m.awaits, why)
	case ChannelJoinedMsg:
		cmd, _ = reduceChannels(a, inner)
	case ChannelJoinFailedMsg:
		cmd, _ = reduceChannels(a, inner)
		p.settleOutcome(m.awaits, sentence(a.statusbar.Toast()))
	case channelLookupMsg:
		cmd, _ = reduceSlashCommand(a, inner)
		switch {
		case inner.teamID != a.activeTeamID:
			p.settleOutcome(m.awaits, "slk has switched to another workspace, so nothing was opened.")
		case !inner.found:
			p.settleOutcome(m.awaits, sentence(a.statusbar.Toast()))
		}
	case commandRanMsg:
		cmd, _ = reduceSlashCommand(a, inner)
		why := ""
		if inner.err != nil {
			why = sentence(commandFailureText(inner.name, inner.err))
		}
		p.settleOutcome(m.awaits, why)
	case NewMessageOpenedMsg:
		cmd = a.pageConversationOpened(inner, m.awaits)
	case NewMessageFailedMsg:
		cmd = a.pageConversationFailed(inner, m.awaits)
	}
	return pageCommandSteps(m.awaits, cmd)
}
