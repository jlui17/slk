package ui

import (
	"cmp"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/apphome"
)

// An app's Home on the page. While slk shows an app's direct message, the
// page shows what slk shows: its Home tab (a view, pageViews) or its
// Messages tab (the conversation, with the tabs over it). The tabs switch
// as m does in the terminal, and a button or a select on the Home acts as
// Enter on it does there, through the terminal's own model
// (apphome.Model.PageIntent) and its click (appHomeClickCmd), without
// moving the terminal's focus. A form the app opens in answer opens on
// the page (threadpage_forms_fork.go).

// appHomeShown is the open app DM when slk shows it, else nil.
func (a *App) appHomeShown() *appHomeState {
	if s := &a.appHome; s.channelID != "" && s.channelID == a.activeChannelID && s.teamID == a.activeTeamID {
		return s
	}
	return nil
}

// appHomeFed is what the Home's feeder last fed.
type appHomeFed struct {
	fed               bool // false: never fed, so both parts render
	home, tabs        bool
	teamID, channelID string
	version           int
	loading           bool
}

// appHomePart feeds the Home while slk shows it, and the tabs over the
// app DM's messages while slk shows those.
type appHomePart struct{ fed appHomeFed }

func (p *appHomePart) forget() { p.fed = appHomeFed{} }

func (p *appHomePart) feed(a *App) {
	fed := appHomeFed{fed: true}
	if s := a.appHomeShown(); s != nil {
		fed = appHomeFed{fed: true, teamID: s.teamID, channelID: s.channelID, version: s.model.Version(), loading: s.model.Loading()}
		fed.home = a.view == ViewAppHome && a.shownPageView() != nil
		fed.tabs = a.view == ViewChannels && !fed.loading && !s.model.HomeOnly() && a.pageNotice() == ""
	}
	if fed == p.fed {
		return
	}
	homeMoved := !p.fed.fed || fed.home != p.fed.home || fed.home && fed != p.fed
	tabsMoved := !p.fed.fed || fed.tabs != p.fed.tabs || fed.tabs && (fed.teamID != p.fed.teamID || fed.channelID != p.fed.channelID)
	p.fed = fed
	store := a.threadPage.store
	if homeMoved {
		store.SetAppHome(a.pageAppHome(fed.home))
	}
	if tabsMoved {
		var t gui.AppTabs
		if fed.tabs {
			t = gui.AppTabs{TeamID: fed.teamID, ChannelID: fed.channelID}
		}
		store.SetAppTabs(t)
	}
}

// pageAppHome is the Home as the page draws it, the zero AppHome when
// it is not shown.
func (a *App) pageAppHome(shown bool) gui.AppHome {
	if !shown {
		return gui.AppHome{}
	}
	s := &a.appHome
	h := gui.AppHome{
		TeamID: s.teamID, ChannelID: s.channelID, AppName: s.model.AppName(), Loading: s.model.Loading(), Messages: !s.model.HomeOnly(),
		UserNames: a.threadPanel.UserNames(), ChannelNames: a.threadPanel.ChannelNames(), UserGroups: a.userGroups, EmojiCustoms: a.emojiCustoms,
	}
	viewID, bs := s.model.Page()
	h.ViewID = viewID
	for _, b := range bs {
		hb := gui.HomeBlock{Block: b.Block}
		for _, st := range b.Stops {
			c := gui.HomeControl{
				Block: st.BlockID, Action: st.ActionID, Type: st.Type, Supported: st.Supported, Label: st.Label, Style: st.Style,
				URL: st.URL, Chosen: st.Chosen, Placeholder: cmp.Or(st.Placeholder, "Choose an option"), Drawn: st.Drawn,
			}
			for _, o := range st.Options {
				c.Options = append(c.Options, gui.FormOption{Text: o.Text, Value: o.Value})
			}
			if q := st.Confirm; q != nil {
				c.Confirm = &gui.HomeConfirm{Title: q.TitleText(), Text: q.BodyText(), Yes: q.ConfirmText(), No: q.DenyText()}
			}
			hb.Controls = append(hb.Controls, c)
		}
		h.Blocks = append(h.Blocks, hb)
	}
	return h
}

// pageAppHomeOff says why the Home's row in pageViews cannot open now,
// or "".
func pageAppHomeOff(a *App) string {
	s := a.appHomeShown()
	switch {
	case s == nil:
		return "slk does not show an app's direct message, so it has no Home to show."
	case s.model.Loading():
		return "The app's Home is still loading. Try again in a moment."
	}
	return ""
}

// refuseAppHome says why slk will not act on the app DM t names, or "".
func (a *App) refuseAppHome(t gui.Target) string {
	if s := a.appHomeShown(); s == nil || t.ChannelID != s.channelID {
		return "slk no longer shows that app's direct message, so nothing was done."
	}
	return ""
}

// pageAppHomeTab is m on the app DM's tabs: Home shows the Home tab and
// tells the app, as showHomeTab does; Messages shows the conversation.
// Both move what slk shows, so they wait while slk is busy in the
// terminal, as opening a view does (pageOpenView).
func (a *App) pageAppHomeTab(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.refuseAppHome(act.Target); why != "" {
		return nil, refused(why)
	}
	s := &a.appHome
	switch {
	case s.model.Loading():
		return nil, refused("The app's Home is still loading. Try again in a moment.")
	case s.model.BoxOpen():
		return nil, refused("slk has a question open on the Home in the terminal. Answer it there first.")
	}
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	switch tab := act.Args.(*gui.AppHomeTab).Tab; {
	case tab == "home" && a.view == ViewChannels:
		return a.showHomeTab(), done
	case tab == "messages" && s.model.HomeOnly():
		return nil, refused("This app has no Messages tab.")
	case tab == "messages" && a.view == ViewAppHome:
		a.showMessagesTab()
		return nil, done
	case tab != "home" && tab != "messages":
		return nil, refused("An app has no such tab.")
	}
	return nil, done
}

// pageAppHomePress is Enter on a button or a select's option on the
// Home: the terminal's click, the link a link button opens, as Enter
// opens it there, and a form the app opens in answer on the page. It
// settles in the commit of its last move: when the link's switch lands
// (or its navigation ends), or when the form the app opens for it
// opens (pageFormHomeClick), or else when Slack has taken the click and
// the link, if any, has landed (landsLater). A form that comes after
// that is still the press's (homeClick.pageID).
func (a *App) pageAppHomePress(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.refuseAppHome(act.Target); why != "" {
		return nil, refused(why)
	}
	if a.view != ViewAppHome {
		return nil, refused("slk no longer shows the app's Home, so nothing was sent.")
	}
	p := act.Args.(*gui.AppHomePress)
	s := &a.appHome
	in, why := s.model.PageIntent(p.View, p.Block, p.Action, p.Drawn, p.Value, p.Confirmed)
	switch {
	case why != "":
		return nil, refused(why)
	case in.Kind != apphome.IntentClick:
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	key, app := landKey(act.ID), s.model.AppName()
	click := a.appHomeClickCmd(in)
	s.clicks[len(s.clicks)-1].pageID = act.ID // its form opens on the page (openHomeModal)
	cmds := []tea.Cmd{func() tea.Msg {
		m, _ := click().(appHomeClickFailedMsg)
		return pageAppHomeClickedMsg{key: key, app: app, err: m.err}
	}}
	if in.URL != "" {
		nav := a.pendingLinkNav
		cmds = append(cmds, a.openAppHomeLink(in.URL, false))
		if a.pendingLinkNav != nil && a.pendingLinkNav != nav {
			a.threadPage.linkNav = a.pendingLinkNav // the page's, as a link's from the page is: it settles where it ends
		}
	}
	return landsLater(act, tea.Batch(cmds...)) // threadpage_lands_fork.go
}

// pageAppHomeClickedMsg is Slack's answer to the page's click.
type pageAppHomeClickedMsg struct {
	key, app string
	err      error
}

// landFailed is what the terminal's toast says of a failed click.
func (m pageAppHomeClickedMsg) landFailed() string {
	if m.err == nil {
		return ""
	}
	return sentence(m.app + " failed: " + m.err.Error())
}

// settleAppHomePress fails the page's press when Slack refused its
// click, whatever else is still to land; a click Slack took settles
// nothing by itself (pageAppHomePress).
func (p *threadPage) settleAppHomePress(msg tea.Msg) {
	if m, ok := msg.(pageAppHomeClickedMsg); ok && m.err != nil {
		p.settleOutcome(m.key, m.landFailed())
	}
}
