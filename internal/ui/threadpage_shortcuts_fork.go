package ui

import (
	"context"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// The message shortcuts on the page: `.` on a message lists the
// workspace's message shortcuts, as the terminal's `.` does, from the
// same list slk loads once per workspace (appShortcutsState.lists), and
// a pick runs one through the same call. The app's form opens on the
// page (threadpage_forms_fork.go).

// shortcutsPart feeds the list of the workspace the page asked for.
type shortcutsPart struct {
	teamID string
	// state is "" until the page asks, then "loading", "failed" or
	// "ready", as gui.Shortcuts.State.
	state string
	gen   uint64
	fed   uint64 // gen+1 when last fed; 0: not fed
}

func (p *shortcutsPart) forget() { p.fed = 0 }

func (p *shortcutsPart) feed(a *App) {
	if p.teamID != "" && p.teamID != a.activeTeamID {
		// Another workspace's list is not this one's.
		p.teamID, p.state = "", ""
		p.gen++
	}
	if p.fed == p.gen+1 {
		return
	}
	p.fed = p.gen + 1
	sh := gui.Shortcuts{TeamID: p.teamID, State: p.state, Gen: p.gen}
	if p.state == "ready" {
		for _, s := range a.appShortcuts.lists[p.teamID] {
			sh.Rows = append(sh.Rows, gui.Shortcut{AppID: s.AppID, AppName: s.AppName, ActionID: s.ActionID, Name: s.Name})
		}
	}
	a.threadPage.store.SetShortcuts(sh)
}

// pageShortcutList is `.` opening the terminal's menu (openAppShortcuts),
// without the menu or a mode change: the workspace's shortcuts, loaded
// once and kept with the terminal's.
func (a *App) pageShortcutList(gui.Action) (tea.Cmd, pageOutcome) {
	s := &a.appShortcuts
	if s.svc == nil {
		return nil, refused("slk has no way to reach this workspace's apps, so it has no shortcuts to list.")
	}
	p, team := partOf[*shortcutsPart](&a.threadPage), a.activeTeamID
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	if _, ok := s.lists[team]; ok {
		p.teamID, p.state = team, "ready"
		p.gen++
		return nil, done
	}
	if p.teamID == team && p.state == "loading" {
		return nil, done
	}
	p.teamID, p.state = team, "loading"
	p.gen++
	svc := s.svc
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		list, err := svc.List(ctx, team)
		return appShortcutsListedMsg{teamID: team, shortcuts: list, err: err}
	}, done
}

// settleShortcuts takes the list Slack sent, after the terminal's
// reducer kept it (reduceAppShortcuts), whoever asked for it.
func (p *threadPage) settleShortcuts(msg tea.Msg) {
	m, ok := msg.(appShortcutsListedMsg)
	sp := partOf[*shortcutsPart](p)
	if !ok || m.teamID != sp.teamID || sp.state == "ready" {
		return
	}
	sp.state = "ready"
	if m.err != nil {
		sp.state = "failed"
	}
	sp.gen++
}

// pageShortcutRun is Enter on a shortcut in the terminal's menu
// (handleAppShortcutsMode) for the message the page names: the same run,
// under a fresh client token, and the same wait for the app's form, which
// opens on the page. The action stays Pending until the form opens, the
// run fails, or the app opens none within the terminal's wait.
func (a *App) pageShortcutRun(act gui.Action) (tea.Cmd, pageOutcome) {
	run := act.Args.(*gui.ShortcutRun)
	msg, ok := a.pageMessage(act.Target)
	switch {
	case !ok:
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ", so no shortcut ran.")
	case strings.HasPrefix(msg.TS, "local:"):
		return nil, refused("This message is still being sent. Run a shortcut on it once it shows its time.")
	}
	s := &a.appShortcuts
	list := s.lists[a.activeTeamID]
	i := slices.IndexFunc(list, func(sc appshortcuts.Shortcut) bool { return sc.AppID == run.App && sc.ActionID == run.Action })
	if s.svc == nil || i < 0 {
		return nil, refused("That shortcut is not in this workspace's list, so nothing ran.")
	}
	sc, team, channel, ts, token := list[i], a.activeTeamID, act.Target.ChannelID, msg.TS, a.clientToken()
	a.pageForms().notePageFormRun(pageFormRun{token: token, teamID: team, channelID: channel, messageTS: ts, appName: sc.AppName, name: sc.Name, id: act.ID})
	svc := s.svc
	cmd := tea.Batch(
		func() tea.Msg {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			if err := svc.Run(ctx, team, sc, channel, ts, token); err != nil {
				return pageFormRunFailedMsg{token: token, err: err}
			}
			return nil
		},
		s.after.Tick(appViewWait, func(time.Time) tea.Msg { return pageFormRunTimeoutMsg{token: token} }),
	)
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: pageFormRunKey(token)}
}
