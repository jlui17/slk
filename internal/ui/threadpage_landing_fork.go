package ui

import (
	"slices"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// pageLanding is a message the page should select once it shows it: one
// a page's action moved slk to (a pin, a search match). The page
// selects it in the column it shows in, once.
type pageLanding struct {
	loc Location
	gen uint64 // moves with every landing
}

// pageLand has the page select loc's message once it shows it.
func (a *App) pageLand(loc Location) {
	l := partOf[*landingPart](&a.threadPage)
	if l == nil {
		return
	}
	l.at.loc = loc
	l.at.gen++
	l.reached = false
}

// landingFed is what the landing part last fed, and when the channel
// window was last looked at for it.
type landingFed struct {
	gen     uint64
	channel string
	content int64
}

// landingPart feeds the landing part, and widens the page's window of
// the conversation (channelPart.window) to hold the landing's message
// when slk holds it but the window does not: a pin or a match can be
// older than the newest channelWindow messages.
type landingPart struct {
	at      pageLanding
	fed     uint64 // the gen it last fed, plus one; 0: none
	reached bool   // the window holds the landing's message
	looked  landingFed
}

func (l *landingPart) forget() { l.fed, l.looked = 0, landingFed{} }

func (l *landingPart) feed(a *App) {
	if l.fed != l.at.gen+1 {
		l.fed = l.at.gen + 1
		loc := l.at.loc
		a.threadPage.store.SetLanding(gui.Landing{
			Gen: l.at.gen, TeamID: string(loc.TeamID), ChannelID: string(loc.ChannelID),
			ThreadTS: string(loc.ThreadTS), MessageTS: string(loc.MessageTS),
		})
	}
	if l.reached || l.at.gen == 0 || l.at.loc.ThreadTS != "" || string(l.at.loc.ChannelID) != a.activeChannelID || a.messagepane == nil {
		return
	}
	look := landingFed{gen: l.at.gen, channel: a.activeChannelID, content: a.messagepane.ContentVersion()}
	if look == l.looked {
		return
	}
	l.looked = look
	msgs := a.messagepane.Messages()
	i := slices.IndexFunc(msgs, func(m core.MessageItem) bool { return m.TS == string(l.at.loc.MessageTS) })
	c := partOf[*channelPart](&a.threadPage)
	if i < 0 || c == nil {
		return
	}
	l.reached = true
	if need := len(msgs) - i; need > c.window {
		c.window = (need/channelWindow + 1) * channelWindow
		c.feed(a)
	}
}
