package ui

import (
	"reflect"
	"runtime"
	"strings"
	"sync/atomic"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// An action of the page's whose conversation switch lands in a later
// update (a link, back and forward, a row of Activity or Drafts, a
// mark, a pin, a Jump that joins first) stays Pending until that
// update, and settles there: in the commit that moves slk's place, which
// carries the action's id as its author (pageCausedMsg), so the page
// sees the move and the outcome together. When its commands answer with
// no switch at all, it settles with their last answer.

// landKey is what an action whose move lands later awaits.
func landKey(id string) string { return "lands " + id }

// landsLater is cmd, whose switch is act's, with act Pending until it
// lands; an action with nothing to run is done at once.
func landsLater(act gui.Action, cmd tea.Cmd) (tea.Cmd, pageOutcome) {
	if cmd == nil {
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	key := landKey(act.ID)
	return landing(key, cmd), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: key}
}

// pageLandedMsg is the last answer of a move's commands that answered
// with no switch: msg, for slk to take as it is, and the outcome that
// awaits it, settled as it lands.
type pageLandedMsg struct {
	awaits string
	msg    tea.Msg
}

// reducePageLanded settles the move and takes its last answer in the
// same update: failed when that answer says it failed (landFailure).
func (a *App) reducePageLanded(m pageLandedMsg) tea.Cmd {
	why := ""
	if f, ok := m.msg.(landFailure); ok {
		why = f.landFailed()
	}
	a.settleLanding(m.awaits, why)
	if m.msg == nil {
		return nil
	}
	return takeMsg(a, m.msg)
}

// landFailure is a last answer that can say the move failed: "" when it
// did not.
type landFailure interface{ landFailed() string }

// landFailed is the one toast that says a move failed: the browser
// opener's (openURLCmd), the last answer of a link slk cannot open
// itself and handed to the browser, which did not open. A browser that
// opens answers nothing, and the move is done.
func (m ToastMsg) landFailed() string {
	if m.Text != "Failed to open link" {
		return ""
	}
	return "slk could not open the link, in slk or in the browser."
}

// A move that lands as a link's navigation (pendingLinkNav: a link, a
// row of Activity or Drafts, a search result) moves slk's place again
// when the navigation ends: its thread opens, or its message is found.
// Its outcome settles there, in the commit of its last move, not at the
// switch: the page sees the request done when slk is where it led.

// pageNavLanding is an outcome that waits for the end of the link
// navigation its switch began.
type pageNavLanding struct {
	awaits string
	nav    *pendingLinkNav
}

// settleLanding settles the outcome that awaits a landing, failed with
// why; one whose link navigation is still under way waits for its end
// (settleNavLanded).
func (a *App) settleLanding(awaits, why string) {
	p := &a.threadPage
	if nav := a.pendingLinkNav; why == "" && awaits != "" && nav != nil && nav == p.linkNav && p.awaiting(awaits) {
		p.navLanding = pageNavLanding{awaits: awaits, nav: nav}
		return
	}
	p.settleOutcome(awaits, why)
}

// settleNavLanded settles the outcome that waits for a link navigation
// once the navigation is over (slk dropped or finished it): done when
// slk shows what the link names, failed when slk went elsewhere first or
// could not open it (the message was not found, or its thread did not
// open). followThreadPage runs it after every update.
func (a *App) settleNavLanded() {
	p := &a.threadPage
	l := p.navLanding
	if l.awaits == "" || a.pendingLinkNav == l.nav {
		return
	}
	p.navLanding = pageNavLanding{}
	p.settleOutcome(l.awaits, a.navLandedFailed(l.nav))
}

// navLandedFailed is why the link navigation nav, over, did not open
// what it names, or "" when it did: its message was selected
// (delivered), or the thread it names is open.
func (a *App) navLandedFailed(nav *pendingLinkNav) string {
	ch, thread := string(nav.ChannelID), string(nav.ThreadTS)
	switch {
	case a.activeChannelID != ch:
		return "slk went to another conversation before the link opened."
	case nav.delivered, nav.MessageTS == "" && thread == "":
		return ""
	case thread != "" && a.threadVisible && a.threadPanel.ChannelID() == ch && a.threadPanel.ThreadTS() == thread:
		return ""
	}
	return "slk could not open the linked message."
}

// landing is cmd with each conversation switch it answers with, through
// any batch, landing as the page's (pageSwitchMsg, which keeps slk's
// focus and settles awaits). With awaits set and no switch among the
// answers, the last answer settles it (pageLandedMsg). A timer is not
// waited for: it passes as it is.
func landing(awaits string, cmd tea.Cmd) tea.Cmd {
	if cmd == nil {
		return nil
	}
	l := &landingCount{awaits: awaits}
	l.out.Store(1)
	return l.wrap(cmd)
}

// landingCount is the answers of one move's commands still out, and
// whether a switch was among those in.
type landingCount struct {
	awaits   string
	out      atomic.Int64
	switched atomic.Bool
}

func (l *landingCount) wrap(cmd tea.Cmd) tea.Cmd {
	if cmd == nil || isTimer(cmd) {
		l.answered(nil)
		return cmd
	}
	return func() tea.Msg {
		msg := cmd()
		if b, ok := msg.(tea.BatchMsg); ok {
			l.out.Add(int64(len(b)))
			out := make(tea.BatchMsg, len(b))
			for i, c := range b {
				out[i] = l.wrap(c)
			}
			return l.answered(out)
		}
		switch m := msg.(type) {
		case ChannelSelectedMsg:
			l.switched.Store(true)
			msg = pageSwitchMsg{ChannelSelectedMsg: m, awaits: l.awaits}
		case pageSwitchMsg:
			l.switched.Store(true)
			if m.awaits == "" {
				m.awaits = l.awaits
			}
			msg = m
		}
		return l.answered(msg)
	}
}

// answered counts one answer in, msg, and returns what slk takes for it:
// the last answer of a move that never switched settles it.
func (l *landingCount) answered(msg tea.Msg) tea.Msg {
	if l.out.Add(-1) != 0 || l.awaits == "" || l.switched.Load() {
		return msg
	}
	if b, ok := msg.(tea.BatchMsg); ok { // every command in it was a timer or none
		return append(b, func() tea.Msg { return pageLandedMsg{awaits: l.awaits} })
	}
	return pageLandedMsg{awaits: l.awaits, msg: msg}
}

// isTimer says cmd is a timer (tea.Tick, tea.Every, a text cursor's
// blink, a spinner's tick), which a move does not wait for: a toast's
// clear comes seconds later, and a blink comes again and again.
func isTimer(cmd tea.Cmd) bool {
	name := runtime.FuncForPC(reflect.ValueOf(cmd).Pointer()).Name()
	for _, timer := range []string{"charm.land/bubbletea/v2.Tick", "charm.land/bubbletea/v2.Every", "charm.land/bubbles/v2/cursor.", "charm.land/bubbles/v2/spinner."} {
		if strings.HasPrefix(name, timer) {
			return true
		}
	}
	return false
}
