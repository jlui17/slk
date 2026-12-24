package ui

import (
	"slices"
	"strings"
	"sync"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/channelfinder"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// pageJumpList has the jump part feed Jump's list: the page asks each
// time its Jump opens, so the list is the one slk's finder holds then,
// with what the sidebar shows as unread then, as the terminal's Ctrl+T
// sets it each time the finder opens.
func (a *App) pageJumpList(gui.Action) (tea.Cmd, pageOutcome) {
	if j := partOf[*jumpPart](&a.threadPage); j != nil {
		j.asked++
	}
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageJump is Enter on a conversation in slk's channel finder
// (handleChannelFinderMode), for the row the page's Jump opened: the
// Threads row shows slk's Threads view, a conversation the user is in
// goes through openChannel's switch, and a channel they are not in is
// joined first through openChannel's join, then shown. All of it keeps
// slk's focus where it is and its mode, as the page's other opens do;
// the terminal's finder closes into normal mode and moves the focus to
// the messages.
//
// It is refused while slk is busy in the terminal (pageTerminalBusy),
// with the words opening a conversation from the list is refused with.
func (a *App) pageJump(act gui.Action) (tea.Cmd, pageOutcome) {
	if why := a.pageTerminalBusy(true); why != "" {
		return nil, refused(why)
	}
	item, ok := a.pageJumpItem(act.ChannelID)
	if !ok {
		return nil, refused("slk has no such conversation in this workspace, so nothing was opened.")
	}
	r := channelfinder.ChannelResult{ID: item.ID, Name: item.Name, Type: item.Type, Joined: item.Joined}
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	switch {
	case r.Type == "threads":
		cmd, _ := reduceThreads(a, ThreadsViewActivatedMsg{KeepFocus: true})
		return cmd, done
	case r.Joined:
		// openChannel's switch is a message it makes at once; it goes into
		// its reducer in this step, the one that checked slk is not busy.
		m, _ := a.openChannel(r)().(ChannelSelectedMsg)
		m.KeepFocus = true
		cmd, _ := reduceChannels(a, m)
		return cmd, done
	}
	join := a.openChannel(r)
	return func() tea.Msg {
		msg := join()
		if m, ok := msg.(ChannelJoinedMsg); ok {
			return pageJumpJoinedMsg{m}
		}
		return msg
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: joinKey(r.ID)}
}

// pageJumpJoinedMsg is slk's join of a channel the page's Jump opened,
// done: ChannelJoinedMsg, for reducePageJumpJoined.
type pageJumpJoinedMsg struct{ ChannelJoinedMsg }

// reducePageJumpJoined hands the join to its reducer, as the finder's
// join does, and keeps slk's focus through the switch it answers with.
// The terminal was free when the page asked, but may not be when Slack
// answers: then the join stands, and the channel joins the sidebar and
// the finder as the reducer adds it, but slk does not switch to it,
// which would carry the text being typed to another conversation, or
// cancel an edit or a prompt, and the sidebar's cursor stays put.
func (a *App) reducePageJumpJoined(m pageJumpJoinedMsg) tea.Cmd {
	if a.pageTerminalBusy(true) != "" {
		items := a.sidebar.Items()
		if !slices.ContainsFunc(items, func(it sidebar.ChannelItem) bool { return it.ID == m.ID }) {
			a.SetChannels(append(items, sidebar.ChannelItem{ID: m.ID, Name: m.Name, Type: "channel"}))
		}
		a.channelFinder.MarkJoined(m.ID)
		a.threadPage.settleSaying(joinKey(m.ID), "Joined #"+m.Name+". slk did not open it because you are busy in the terminal.")
		return nil
	}
	cmd, _ := reduceChannels(a, m.ChannelJoinedMsg)
	if cmd == nil {
		a.threadPage.settleOutcome(joinKey(m.ID), "")
	}
	return landing(joinKey(m.ID), cmd) // the jump settles as its switch lands
}

// settleSaying ends the Pending outcome that awaits key as Done, with a
// word on how it ended.
func (p *threadPage) settleSaying(key, said string) {
	p.settleOutcome(key, "")
	if i := slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.awaits == key && o.State == gui.Done }); i >= 0 {
		p.outcomes[i].Reason = said
	}
}

// joinKey is what a jump that joins awaits: the join's answer.
func joinKey(channelID string) string { return "join " + channelID }

// settleJump ends a jump whose join Slack refused; one that joined ends
// as its switch lands (reducePageJumpJoined).
func (p *threadPage) settleJump(msg tea.Msg) {
	switch m := msg.(type) {
	case ChannelJoinFailedMsg:
		why := "Slack did not let you join it."
		if m.Err != nil {
			why = "Slack did not let you join it (" + slackSaid(m.Err) + ")."
		}
		p.settleOutcome(joinKey(m.ID), why)
	}
}

// pageJumpItem is the conversation id as slk's finder holds it, or as
// the page's own remote search last found it for this workspace.
func (a *App) pageJumpItem(id string) (core.ChannelFinderItem, bool) {
	if id == "" {
		return core.ChannelFinderItem{}, false
	}
	items := a.channelFinder.Items()
	if i := slices.IndexFunc(items, func(it core.ChannelFinderItem) bool { return it.ID == id }); i >= 0 {
		return items[i], true
	}
	if j := partOf[*jumpPart](&a.threadPage); j != nil && j.found != nil {
		return j.found.get(id)
	}
	return core.ChannelFinderItem{}, false
}

// jumpFound is what the page's remote searches found, by id, for Enter
// on one of them: they never join slk's own finder, which the page
// leaves as the terminal left it. Written on the server's goroutines,
// read on the UI goroutine.
type jumpFound struct {
	mu    sync.Mutex
	items map[string]core.ChannelFinderItem
}

func (f *jumpFound) add(items []core.ChannelFinderItem) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for _, it := range items {
		f.items[it.ID] = it
	}
}

func (f *jumpFound) get(id string) (core.ChannelFinderItem, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	it, ok := f.items[id]
	return it, ok
}

// jumpFed is what the jump part last fed.
type jumpFed struct {
	asked uint64 // the page's jump-list actions
	team  string
}

// jumpPart feeds what the page's Jump ranks, once a page has asked:
// nothing is read or copied before Jump first opens.
type jumpPart struct {
	asked uint64
	fed   jumpFed
	found *jumpFound // the remote rows the page found for the list last fed
}

// forget keeps asked, as the emoji part does: a page that joins an
// emptied store after one asked is fed the list at once.
func (j *jumpPart) forget() { j.fed = jumpFed{} }

func (j *jumpPart) feed(a *App) {
	if j.asked == 0 {
		return
	}
	fed := jumpFed{asked: j.asked, team: a.activeTeamID}
	if fed == j.fed {
		return
	}
	j.fed = fed
	j.found = &jumpFound{items: map[string]core.ChannelFinderItem{}}
	wait := a.channelSearchDebounce
	if wait <= 0 {
		wait = channelSearchDebounceDelay
	}
	a.threadPage.store.SetJump(gui.Jump{TeamID: fed.team, Find: a.pageJumpFind(j.found), Wait: wait})
}

// pageJumpFind is Jump's ranking: a copy of slk's channel finder, taken
// now with the sidebar's unread set as Ctrl+T takes it, ranked with the
// finder's own filter for each query on the server's goroutines, and
// each row drawn as the page's list draws it. With remote, it asks
// slk's channel service for the channels matching query first, as the
// finder does once typing pauses, and keeps what it found for Enter.
func (a *App) pageJumpFind(found *jumpFound) func(string, bool) []gui.JumpRow {
	finder := a.channelFinder.PageCopy(a.sidebar.UnreadChannelIDs())
	looks := a.pageJumpLooks()
	channels := a.channels
	// last is the newest remote answer, which the finder keeps (and ranks
	// every later query with) until the next one.
	var (
		mu             sync.Mutex
		asked, lastAsk uint64
		last           []core.ChannelFinderItem
		hasLast        bool
	)
	return func(query string, remote bool) []gui.JumpRow {
		if remote && query != "" {
			mu.Lock()
			asked++
			ask := asked
			mu.Unlock()
			browse := channels.SearchRemote(query)
			found.add(browse)
			mu.Lock()
			if ask > lastAsk { // an older question answered late changes nothing
				lastAsk, last, hasLast = ask, browse, true
			}
			mu.Unlock()
		}
		mu.Lock()
		browse, has := last, hasLast
		mu.Unlock()
		items := finder.Rank(query, browse, has)
		rows := make([]gui.JumpRow, len(items))
		for i, it := range items {
			look, ok := looks[it.ID]
			if !ok {
				look.ListRow = gui.ListRow{ID: it.ID, Type: it.Type, Presence: it.Presence}
				if it.Type == "group_dm" {
					look.People = strings.Count(it.Name, ", ") + 1
				}
			}
			look.Name = it.Name
			look.Joined = it.Joined
			look.Lead = it.Synthetic || finder.Unread(it.ID)
			look.Deactivated = finder.IsDeactivated(it)
			rows[i] = look
		}
		return rows
	}
}

// pageJumpLooks is how the page's list draws each conversation in slk's
// sidebar (pageList: its shape, presence, unread dot, count and mute)
// and the section it is in, by id.
func (a *App) pageJumpLooks() map[string]gui.JumpRow {
	sections, rows := a.sidebar.PageList(nil, nil)
	l := a.pageList(sections, rows, "")
	looks := make(map[string]gui.JumpRow, len(rows))
	for _, s := range l.Sections {
		for _, r := range s.Rows {
			looks[r.ID] = gui.JumpRow{ListRow: r, Section: s.Name}
		}
	}
	return looks
}
