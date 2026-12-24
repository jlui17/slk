package ui

import (
	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/pinsbookmarks"
)

// pagePinsList is p and B (openPinsBookmarks) for the page: slk reads the
// pins and the bookmarks of the conversation it shows, both at once and
// whatever it read before, as its dialog does on every open, and the pins
// part carries them. slk's dialog never opens and its mode stays.
func (a *App) pagePinsList(gui.Action) (tea.Cmd, pageOutcome) {
	if a.view != ViewChannels || a.activeChannelID == "" {
		return nil, refused("Open a conversation to see its pins and bookmarks.")
	}
	key := a.activePinsKey()
	cmd := a.readPinsBookmarks(key)
	p := partOf[*pinsPart](&a.threadPage)
	p.key = key
	p.gen++
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pagePinsOpen is Enter, O or alt+o on a row of slk's dialog
// (openPinOrBookmark), for the row the page names: a pin goes to its
// message, its thread opened for a reply, and a bookmark to this
// workspace's conversation or message it links to. The row must still
// be the one the page showed. A move of slk's is refused while slk is
// busy in the terminal (pageTerminalBusy) and keeps slk's focus
// (pageMove); O and alt+o open a new slk in herdr and move nothing here.
// The page selects the message once it shows it (pageLand).
func (a *App) pagePinsOpen(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.PinsOpen)
	target := HerdrNone
	switch args.In {
	case "":
	case "tab":
		target = HerdrTab
	case "pane":
		target = HerdrPane
	default:
		return nil, refused("slk opens a row here, in a new herdr tab or in a herdr pane, nowhere else.")
	}
	if target != HerdrNone && a.herdrOpener(target) == nil {
		return nil, refused("slk is not running in herdr, so it cannot open this in a new tab or pane.")
	}
	key := a.activePinsKey()
	l := a.pinsBookmarks.lists[key]
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	switch args.List {
	case gui.ListPins:
		if l == nil || args.Index < 0 || args.Index >= len(l.pins) || args.Key == "" || l.pins[args.Index].TS != args.Key {
			return nil, refused("That pin is no longer in the list. Open the pins again.")
		}
		p := l.pins[args.Index]
		if target != HerdrNone {
			return a.openPin(key, p, target), done
		}
		if why := a.pageTerminalBusy(true); why != "" {
			return nil, refused(why)
		}
		cmd := a.pageMove(func() tea.Cmd {
			if link, ok := a.pinOpensAsLink(p, target); ok {
				cmd, _ := reduceLinks(a, OpenLinkMsg{URL: link})
				return cmd
			}
			cmd, _ := a.applyLocation(pinLocation(key, p), false)
			return cmd
		})
		a.pageLand(pinLocation(key, p))
		return landsLater(act, cmd)
	case gui.ListBookmarks:
		if l == nil || args.Index < 0 || args.Index >= len(l.bookmarks) || l.bookmarks[args.Index].Link != args.Key {
			return nil, refused("That bookmark is no longer in the list. Open the bookmarks again.")
		}
		link := l.bookmarks[args.Index].Link
		if !a.opensInSlk(link) {
			return nil, refused("slk does not open this link itself, so the page opens it.")
		}
		if target != HerdrNone {
			cmd, _ := reduceLinks(a, OpenLinkMsg{URL: link, InHerdr: target})
			return cmd, done
		}
		if why := a.pageTerminalBusy(true); why != "" {
			return nil, refused(why)
		}
		return landsLater(act, a.pageMove(func() tea.Cmd {
			cmd, _ := reduceLinks(a, OpenLinkMsg{URL: link})
			return cmd
		}))
	}
	return nil, refused("The page named no list slk has.")
}

// pinsFed is what the pins part last fed.
type pinsFed struct {
	gen       uint64
	key       pinsKey
	active    pinsKey
	lists     [2]listRead
	herdrTab  bool
	herdrPane bool
}

// pinsPart feeds the pins part: the lists of the conversation the page
// last asked for (pagePinsList), as slk's dialog would show them, while
// slk still shows that conversation. Nothing is fed before a page asks.
type pinsPart struct {
	key pinsKey // the conversation the page asked for; zero: none yet
	gen uint64  // moves with every ask
	fed pinsFed
}

func (p *pinsPart) forget() { p.fed = pinsFed{} }

func (p *pinsPart) feed(a *App) {
	if p.key == (pinsKey{}) {
		return
	}
	fed := pinsFed{gen: p.gen + 1, key: p.key, active: a.activePinsKey(), herdrTab: a.herdrTabOpener != nil, herdrPane: a.herdrPaneOpener != nil}
	l := a.pinsBookmarks.lists[p.key]
	if l != nil {
		fed.lists = l.lists
	}
	if fed == p.fed {
		return
	}
	p.fed = fed
	store := a.threadPage.store
	if l == nil || fed.active != p.key || a.view != ViewChannels {
		store.SetPins(gui.Pins{})
		return
	}
	name, chType, _ := a.channels.Lookup(ids.ChannelID(p.key.channelID))
	out := gui.Pins{
		TeamID: p.key.teamID, ChannelID: p.key.channelID, Name: channelDisplayName(name, chType),
		HerdrTab: fed.herdrTab, HerdrPane: fed.herdrPane,
		Pins: pageListState(l.lists[pinsbookmarks.Pins]), Bookmarks: pageListState(l.lists[pinsbookmarks.Bookmarks]),
	}
	// The rows are slk's dialog's rows (pinRows, bookmarkRows), with what
	// the page opens each by.
	for i, r := range a.pinRows(l.pins) {
		out.PinRows = append(out.PinRows, gui.PinRow{
			Author: r.Author, Day: r.Day, Text: r.Text, File: r.File, InThread: r.InThread,
			Key: l.pins[i].TS, Link: l.pins[i].Permalink,
		})
	}
	for i, r := range a.bookmarkRows(l.bookmarks) {
		out.BookmarkRows = append(out.BookmarkRows, gui.BookmarkRow{
			Title: r.Title, Site: r.Site, Folder: r.Folder, InApp: r.InApp, Link: l.bookmarks[i].Link,
		})
	}
	store.SetPins(out)
}

// pageListState is where reading a list stands, in the dialog's words.
func pageListState(r listRead) gui.PinsState {
	switch {
	case r.loading:
		return gui.PinsState{Loading: true}
	case r.err != nil:
		return gui.PinsState{Err: pageSafeText(pinsBookmarksErrText(r.err))}
	}
	return gui.PinsState{}
}
