package ui

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/sidebar"
	"github.com/gammons/slk/internal/ui/workspace"
)

// workspacesApp is moveApp's App signed in to three workspaces, T1
// (shown), T2 and T3, with T1 and T3 unread, and a workspace service that
// records each switch and answers it with the workspace's sidebar.
func workspacesApp(t testing.TB) (*App, string, *[]string) {
	t.Helper()
	app, pageURL, _ := moveApp(t)
	app.SetWorkspaces([]workspace.WorkspaceItem{
		{ID: "T1", Name: "Tidewater Bikes", Initials: "TB", HasUnread: true},
		{ID: "T2", Name: "Harbor Loop Co-op", Initials: "HL"},
		{ID: "T3", Name: "Pier Nine", Initials: "PN", HasUnread: true},
	})
	app.workspaceRail.SelectByID("T1")
	switched := &[]string{}
	app.SetWorkspaceService(core.NewWorkspaceService(func(teamID string) core.Msg {
		*switched = append(*switched, teamID)
		return WorkspaceSwitchedMsg{
			TeamID: teamID, TeamName: "Harbor Loop Co-op", Domain: "harborloop",
			Channels:    []sidebar.ChannelItem{{ID: "C20", Name: "dock-schedule", Type: "channel"}},
			FinderItems: []core.ChannelFinderItem{{ID: "C20", Name: "dock-schedule", Type: "channel", Joined: true}},
		}
	}))
	app.Update(nil) // feeds the page
	return app, pageURL, switched
}

func switchTo(id, team, to string) gui.Action {
	return gui.Action{Type: gui.ActionSwitchWorkspace, ID: id, Target: gui.Target{TeamID: team}, Args: &gui.SwitchWorkspace{To: to}}
}

// The workspaces part lists the workspaces slk's rail shows, in its
// order, numbered as slk's keys count them, the one slk shows marked and
// another's unread as a dot with its word; with one workspace it is
// empty.
func TestPageWorkspaces_ShowTheRail(t *testing.T) {
	app, pageURL, _ := workspacesApp(t)
	page := pageParts(t, pageURL, "workspaces")
	for _, want := range []string{
		`<button type="button" class="wsrow" tabindex="-1" data-team="T1" data-key="1" aria-current="true"><span class="ini" aria-hidden="true">TB</span><span class="nm">Tidewater Bikes</span><span class="cur" role="img" aria-label="current"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg></span><kbd>1</kbd></button>`,
		`data-team="T2" data-key="2"><span class="ini" aria-hidden="true">HL</span><span class="nm">Harbor Loop Co-op</span><kbd>2</kbd>`,
		`class="wsrow unread" tabindex="-1" data-team="T3" data-key="3"><span class="ini" aria-hidden="true">PN</span><span class="nm">Pier Nine</span><span class="dot" role="img" aria-label="unread"></span><kbd>3</kbd>`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the part lacks %s:\n%s", want, page)
		}
	}
	// T3 read elsewhere: the rail's dot goes, and the part follows.
	app.workspaceRail.SetUnread("T3", false)
	app.Update(nil)
	if page := pageParts(t, pageURL, "workspaces"); strings.Contains(page, "unread") {
		t.Errorf("the part still marks T3 unread:\n%s", page)
	}
	one, oneURL := listApp(t, &listReads{state: map[string]core.ReadState{}}, listItems...)
	one.Update(nil)
	if page := pageParts(t, oneURL, "workspaces"); page != "" {
		t.Errorf("with one workspace the part shows %q", page)
	}
}

// A switch from the page is slk's own switch to the workspace named:
// the service is asked for it, as the number key asks, the outcome waits
// until the switch lands, and then the page shows the other workspace
// with slk's focus where it was.
func TestPageSwitchWorkspace_SwitchesAsTheNumberKeyDoes(t *testing.T) {
	byKey, _, keySwitched := workspacesApp(t)
	byPage, pageURL, pageSwitched := workspacesApp(t)
	for _, a := range []*App{byKey, byPage} {
		a.focusedPanel = PanelMessages
	}
	_, cmd := byKey.Update(keyPress('2'))
	settleMoves(byKey, drainCmds(cmd))
	msgs := pageAct(t, byPage, switchTo("s1", "T1", "T2"))
	if got := pageOutcomeOf(t, pageURL, "s1"); got != "pending " {
		t.Errorf("before the switch lands: outcome %q", got)
	}
	settleMoves(byPage, msgs)
	if !slices.Equal(*keySwitched, []string{"T2"}) || !slices.Equal(*pageSwitched, *keySwitched) {
		t.Errorf("the key switched %v, the page %v", *keySwitched, *pageSwitched)
	}
	if moveState(byKey) != moveState(byPage) || byPage.activeTeamID != "T2" {
		t.Errorf("the key left %s\nthe page left %s", moveState(byKey), moveState(byPage))
	}
	if got := pageOutcomeOf(t, pageURL, "s1"); got != "done " {
		t.Errorf("outcome %q", got)
	}
}

// After a switch every part the page shows is the other workspace's or
// empty: nothing of the workspace left carries across, the thread, the
// boxes and their drafts among them.
func TestPageSwitchWorkspace_NoPartCarriesAcross(t *testing.T) {
	app, pageURL, _ := workspacesApp(t)
	app.compose.SetValue("a draft for kiosk-app")
	app.focusedPanel = PanelSidebar
	settleMoves(app, pageAct(t, app, switchTo("s1", "T1", "T2")))
	if app.focusedPanel != PanelSidebar {
		t.Errorf("focus %v, want the sidebar's", app.focusedPanel)
	}
	parts := []string{"head", "thread", "box", "channel-head", "channel", "channel-box", "list", "links", "workspaces"}
	page := pageParts(t, pageURL, parts...)
	// The switcher lists T1 among the workspaces; nothing else names it.
	rest := strings.Replace(page, `data-team="T1" data-key="1"`, "", 1)
	for _, gone := range []string{`data-team="T1"`, "kiosk-app", "a draft for kiosk-app", "looking", "tidewater"} {
		if strings.Contains(rest, gone) {
			t.Errorf("the page still shows %q:\n%s", gone, page)
		}
	}
	for _, want := range []string{`<div class="ls" data-team="T2">`, `data-team="T2" data-key="2" aria-current="true"`} {
		if !strings.Contains(page, want) {
			t.Errorf("the page lacks %s:\n%s", want, page)
		}
	}
}

// A switch is refused for a workspace slk is not signed in to, from a
// page that showed another workspace, and while the terminal is busy:
// the service is never asked and the terminal keeps its mode, focus and
// text. The workspace slk already shows switches nothing.
func TestPageSwitchWorkspace_Refusals(t *testing.T) {
	for _, c := range []struct {
		name  string
		act   gui.Action
		setup func(*App)
		want  string
	}{
		{"unknown", switchTo("s1", "T1", "T9"), nil, "refused slk is not signed in to that workspace, so nothing was switched."},
		{"page behind", switchTo("s1", "T2", "T3"), nil, "refused slk has switched to another workspace, so nothing was done."},
		{"writing", switchTo("s1", "T1", "T2"), func(a *App) {
			a.focusedPanel = PanelMessages
			a.SetMode(ModeInsert)
			a.compose.Focus() // insert mode has the cursor in its box
			a.compose.SetValue("half a thought")
		}, "refused slk is writing a message in the terminal. Send it or press Esc there first."},
		{"picker", switchTo("s1", "T1", "T2"), func(a *App) { a.SetMode(ModeChannelFinder) }, "refused slk has a prompt or picker open. Close it there first."},
		{"uploading", switchTo("s1", "T1", "T2"), func(a *App) { a.compose.SetUploading(true) }, "refused slk is uploading a file. Try again when it finishes."},
		{"already there", switchTo("s1", "T1", "T1"), nil, "done "},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL, switched := workspacesApp(t)
			if c.setup != nil {
				c.setup(app)
			}
			before, text := moveState(app), app.compose.Value()
			if msgs := pageAct(t, app, c.act); len(msgs) != 0 {
				t.Errorf("sent %v", msgs)
			}
			if len(*switched) != 0 || moveState(app) != before || app.compose.Value() != text {
				t.Errorf("switched %v, left %s (was %s), text %q", *switched, moveState(app), before, app.compose.Value())
			}
			if got := pageOutcomeOf(t, pageURL, "s1"); got != c.want {
				t.Errorf("outcome %q, want %q", got, c.want)
			}
		})
	}
}

// A switch the service does not make fails on the page with a reason,
// and slk stays where it was.
func TestPageSwitchWorkspace_FailsWhenSlkDoesNotSwitch(t *testing.T) {
	app, pageURL, _ := workspacesApp(t)
	app.SetWorkspaceService(core.NewWorkspaceService(func(string) core.Msg { return nil }))
	settleMoves(app, pageAct(t, app, switchTo("s1", "T1", "T2")))
	if app.activeTeamID != "T1" {
		t.Errorf("active %s", app.activeTeamID)
	}
	if got, want := pageOutcomeOf(t, pageURL, "s1"), "failed slk could not switch to that workspace. It may still be connecting; try again in a moment."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
	// An upload started while the switch was on its way: slk's reducer
	// refuses the switch, and the page says why.
	app, pageURL, _ = workspacesApp(t)
	msgs := pageAct(t, app, switchTo("s2", "T1", "T2"))
	app.compose.SetUploading(true)
	settleMoves(app, msgs)
	if got, want := pageOutcomeOf(t, pageURL, "s2"), "failed Upload in progress."; got != want || app.activeTeamID != "T1" {
		t.Errorf("outcome %q, want %q; active %s", got, want, app.activeTeamID)
	}
}

// A pasted link to a message of another workspace slk is signed in to
// switches there and opens the message, as the Open Slack link dialog
// does, with slk's focus where it was.
func TestPageSlackLinkToAnotherWorkspace(t *testing.T) {
	byKey, _, _ := workspacesApp(t)
	byPage, pageURL, switched := workspacesApp(t)
	const url = "https://harborloop.slack.com/archives/C20/p1700000000000100"
	for _, a := range []*App{byKey, byPage} {
		a.workspaceDomains["T2"] = "harborloop"
		a.focusedPanel = PanelMessages
		a.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) {
			if id == "C20" {
				return "dock-schedule", "channel", true
			}
			return "", "", false
		})
	}
	pasteSlackLink(t, byKey, url)
	_, cmd := byKey.Update(keyCode(tea.KeyEnter))
	settleMoves(byKey, drainCmds(cmd))
	settleMoves(byPage, pageAct(t, byPage, slackLink("l1", url)))
	nav := func(a *App) string { return fmt.Sprint(a.pendingLinkNav) }
	if moveState(byKey) != moveState(byPage) || byPage.activeTeamID != "T2" || byPage.activeChannelID != "C20" {
		t.Errorf("the dialog left %s\nthe page left %s", moveState(byKey), moveState(byPage))
	}
	if !slices.Equal(*switched, []string{"T2"}) || byPage.threadPage.linkNav == nil || nav(byPage) != fmt.Sprint(byPage.threadPage.linkNav) {
		t.Errorf("switched %v, the page's nav %v, slk's %s", *switched, byPage.threadPage.linkNav, nav(byPage))
	}
	if got := pageOutcomeOf(t, pageURL, "l1"); got != "done " {
		t.Errorf("outcome %q", got)
	}

	// With the sidebar focused, the page's link leaves it there.
	app, _, _ := workspacesApp(t)
	app.workspaceDomains["T2"] = "harborloop"
	app.focusedPanel = PanelSidebar
	settleMoves(app, pageAct(t, app, slackLink("l1", url)))
	if app.activeTeamID != "T2" || app.focusedPanel != PanelSidebar {
		t.Errorf("team %s focus %v; want T2 with the sidebar focused", app.activeTeamID, app.focusedPanel)
	}
}
