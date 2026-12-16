package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/workspace"
)

// pageSwitchWorkspace is a number key in slk's normal mode, or a click on
// a workspace in slk's rail, for the workspace the page names: the same
// switchWorkspace, refused while slk is busy in the terminal
// (pageTerminalBusy; the key refuses only an upload, with a toast). A
// switch takes the terminal to another workspace's conversations, so
// text being written or a prompt open there would be left behind. The
// outcome is Pending until the switch lands, and slk's focus stays where
// it is, as Enter in the rail leaves it under [sidebar]
// enter_keeps_focus.
func (a *App) pageSwitchWorkspace(act gui.Action) (tea.Cmd, pageOutcome) {
	to := act.Args.(*gui.SwitchWorkspace).To
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	switch {
	case !slices.ContainsFunc(a.workspaceRail.Items(), func(w workspace.WorkspaceItem) bool { return w.ID == to }):
		return nil, refused("slk is not signed in to that workspace, so nothing was switched.")
	case to == a.activeTeamID:
		return nil, done
	case a.workspaceSvc == nil:
		return nil, refused("slk cannot switch workspaces here.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	key := switchKey(to)
	return pageSwitchSteps(key, a.switchWorkspace(to)), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: key}
}

// switchKey is what a switch from the page awaits: the switch's answer.
func switchKey(teamID string) string { return "workspace " + teamID }

// pageSwitchedMsg is a workspace switch the page started, done: for
// reducePageSwitched, which keeps slk's focus through it. awaits names
// the page's outcome waiting on it, "" for none.
type pageSwitchedMsg struct {
	WorkspaceSwitchedMsg
	awaits string
}

// pageSwitchFailedMsg is what a switch the page started answered instead
// of a switch.
type pageSwitchFailedMsg struct {
	awaits string
	msg    tea.Msg
}

// pageSwitchSteps has a switch cmd may answer with come back as
// pageSwitchedMsg, whose reducer keeps slk's focus (pageMove), or as
// pageSwitchFailedMsg when
// awaits names an outcome. Any other answer passes as it is.
func pageSwitchSteps(awaits string, cmd tea.Cmd) tea.Cmd {
	if cmd == nil {
		return nil
	}
	return func() tea.Msg {
		msg := cmd()
		if sw, ok := msg.(WorkspaceSwitchedMsg); ok {
			return pageSwitchedMsg{sw, awaits}
		}
		if awaits != "" {
			return pageSwitchFailedMsg{awaits, msg}
		}
		return msg
	}
}

// reducePageSwitched hands the switch to its reducer. A link that
// switched to its workspace starts its navigation there
// (takeFinderPermalink), which is the page's and keeps slk's focus, as a
// link's in the active workspace does (pageMove).
func (a *App) reducePageSwitched(m pageSwitchedMsg) tea.Cmd {
	cmd := landingWithWorkspace(a.pageMove(func() tea.Cmd { return reduceWorkspaceSwitched(a, m.WorkspaceSwitchedMsg) }))
	if m.awaits != "" {
		why := ""
		if a.activeTeamID != m.TeamID {
			why = sentence(a.statusbar.Toast())
		}
		a.threadPage.settleOutcome(m.awaits, why)
	}
	return cmd
}

// reducePageSwitchFailed settles the page's switch as failed and passes
// on what the switch answered.
func (a *App) reducePageSwitchFailed(m pageSwitchFailedMsg) tea.Cmd {
	a.threadPage.settleOutcome(m.awaits, "slk could not switch to that workspace. It may still be connecting; try again in a moment.")
	if m.msg == nil {
		return nil
	}
	return func() tea.Msg { return m.msg }
}

// keepingFocusAll is keepingFocus through a batch: every conversation
// switch cmd leads to lands as the page's (pageSwitchMsg).
func keepingFocusAll(cmd tea.Cmd) tea.Cmd { return landing("", cmd) }

// landingWithWorkspace has the conversation switches cmd leads to land
// as part of a workspace switch that has landed: slk's client is in the
// new workspace already, so its conversation lands too, keeping slk's
// focus, with no second busy check (landPageSwitch).
func landingWithWorkspace(cmd tea.Cmd) tea.Cmd {
	return eachMsg(cmd, func(msg tea.Msg) tea.Msg {
		if m, ok := msg.(pageSwitchMsg); ok {
			m.KeepFocus = true
			return m.ChannelSelectedMsg
		}
		return msg
	})
}

// eachMsg is cmd with each message it answers, a batch's too, passed
// through f.
func eachMsg(cmd tea.Cmd, f func(tea.Msg) tea.Msg) tea.Cmd {
	if cmd == nil {
		return nil
	}
	return func() tea.Msg {
		msg := cmd()
		if b, ok := msg.(tea.BatchMsg); ok {
			for i, c := range b {
				b[i] = eachMsg(c, f)
			}
			return b
		}
		return f(msg)
	}
}

// workspacesFed is what the workspaces part last fed.
type workspacesFed struct {
	version int64 // the rail's
	team    string
}

// workspacesPart feeds the workspaces slk is signed in to, as its rail
// shows them, for the page's switcher. The rail's version moves on every
// change to it, its cursor's too, so the part compares the rows it last
// fed before it renders.
type workspacesPart struct {
	fed  workspacesFed
	rows []gui.Workspace
}

func (w *workspacesPart) forget() { *w = workspacesPart{} }

func (w *workspacesPart) feed(a *App) {
	fed := workspacesFed{version: a.workspaceRail.Version(), team: a.activeTeamID}
	if fed == w.fed && w.rows != nil {
		return
	}
	w.fed = fed
	items := a.workspaceRail.Items()
	rows := make([]gui.Workspace, len(items))
	for i, it := range items {
		rows[i] = gui.Workspace{ID: it.ID, Name: it.Name, Initials: it.Initials, Unread: it.HasUnread, Active: it.ID == a.activeTeamID}
	}
	if w.rows != nil && slices.Equal(rows, w.rows) {
		return
	}
	w.rows = rows
	a.threadPage.store.SetWorkspaces(rows)
}
