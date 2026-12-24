package ui

import (
	"context"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// pageForwardList has the forward part feed the forward picker's list:
// the page asks each time its picker opens, so the list is the one slk's
// finder holds then, as F opens the finder each time.
func (a *App) pageForwardList(gui.Action) (tea.Cmd, pageOutcome) {
	partOf[*forwardPart](&a.threadPage).asked++
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageForward is F, then Enter on a conversation in slk's finder, for
// the message the page names and the conversation its picker chose:
// beginForwardOfSelected's source and forwardToChannel's call to Slack,
// its stand-in message in the destination and its toast, without the
// finder or a mode change, which the terminal's forward makes. The
// destination must be one F's finder offers (joined, not a view, not a
// direct message Slack takes nothing in). Slack posts the forward at
// once and cannot take it back: the page asks first, naming the
// destination. TestPageForwardMatchesTheFKey holds the two together.
//
// It undoes nothing in the terminal, so it is not refused while the
// terminal is busy: a forward the terminal has begun keeps its own
// source (pendingForward), which this one never touches. The same
// message to the same conversation is refused while Slack has not yet
// answered the last one: Slack would post it twice.
func (a *App) pageForward(act gui.Action) (tea.Cmd, pageOutcome) {
	to := act.Args.(*gui.ForwardTo).To
	msg, ok := a.pageMessage(act.Target)
	switch {
	case !ok:
		return nil, refused("That message is no longer in the " + pageWhere(act.Target) + ", so nothing was forwarded.")
	case strings.HasPrefix(msg.TS, "local:"):
		return nil, refused("This message is still being sent. Forward it once it shows its time.")
	}
	dest, ok := a.channelFinder.ForwardDestination(to)
	if !ok {
		return nil, refused("slk cannot forward to that conversation, so nothing was forwarded.")
	}
	threadTS := ids.ThreadTS(act.ThreadTS)
	if threadTS == "" {
		threadTS = ids.ThreadTS(msg.ThreadTS) // selectedThreadTS in the messages pane
	}
	source := forwardSource{teamID: a.activeTeamID, channelID: ids.ChannelID(act.ChannelID), ts: ids.MessageTS(msg.TS), threadTS: threadTS}
	name := dest.Name
	if dest.Type == "channel" || dest.Type == "private" {
		name = "#" + name
	}
	key := forwardedKey(source, dest.ID)
	if a.threadPage.awaiting(key) {
		return nil, refused("slk is still forwarding this message there. Forward it again once that one is done.")
	}
	return a.forwardCmd(source, dest.ID, name, key), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: key}
}

// forwardCmd is forwardToChannel's command: Slack's share, then the
// stand-in for the destination's panes (messageForwardedMsg) or the
// failure's toast, both for slk's reducers, and the page's answer.
func (a *App) forwardCmd(source forwardSource, destID, name, key string) tea.Cmd {
	service := a.messageSvc
	item := messages.MessageItem{
		UserID: a.currentUserID, UserName: a.userNameFor(a.currentUserID), Timestamp: a.nowFormatted(),
	}
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		result, err := service.Forward(ctx, source.teamID, source.channelID, source.ts, source.threadTS, ids.ChannelID(destID))
		if err != nil {
			why := "Slack did not forward it (" + slackSaid(err) + ")."
			return tea.BatchMsg{
				func() tea.Msg { return ToastMsg{Text: "Failed to forward message: " + err.Error()} },
				func() tea.Msg { return pageForwardedMsg{key: key, failed: why} },
			}
		}
		item.TS, item.Text = string(result.TS), "Forwarded message"
		if result.Text != "" {
			item.Text = "<" + result.Text + ">"
		}
		forwarded := messageForwardedMsg{teamID: source.teamID, channelID: destID, destination: name, message: item}
		return tea.BatchMsg{
			func() tea.Msg { return forwarded },
			func() tea.Msg { return pageForwardedMsg{key: key} },
		}
	}
}

// pageForwardedMsg says Slack answered the page's forward.
type pageForwardedMsg struct {
	key    string
	failed string
}

// forwardedKey names a forward of source to destID while Slack answers.
func forwardedKey(source forwardSource, destID string) string {
	return "forward " + source.teamID + " " + string(source.channelID) + " " + string(source.ts) + " " + destID
}

// settleForward ends a forward's outcome from Slack's answer.
func (p *threadPage) settleForward(msg tea.Msg) {
	if m, ok := msg.(pageForwardedMsg); ok {
		p.settleOutcome(m.key, m.failed)
	}
}

// forwardFed is what the forward part last fed.
type forwardFed struct {
	asked uint64 // the page's forward-list actions
	team  string
}

// forwardPart feeds what the page's forward picker ranks, once a page has
// asked: nothing is read or copied before the picker first opens.
type forwardPart struct {
	asked uint64
	fed   forwardFed
}

// forget keeps asked, as the jump part does: a page that joins an emptied
// store after one asked is fed the list at once.
func (f *forwardPart) forget() { f.fed = forwardFed{} }

func (f *forwardPart) feed(a *App) {
	if f.asked == 0 {
		return
	}
	fed := forwardFed{asked: f.asked, team: a.activeTeamID}
	if fed == f.fed {
		return
	}
	f.fed = fed
	finder := a.channelFinder.PageCopy(nil)
	looks := a.pageJumpLooks()
	a.threadPage.store.SetForward(gui.Jump{TeamID: fed.team, Find: func(query string, _ bool) []gui.JumpRow {
		items := finder.RankForwarding(query)
		rows := make([]gui.JumpRow, len(items))
		for i, it := range items {
			look, ok := looks[it.ID]
			if !ok {
				look.ListRow = gui.ListRow{ID: it.ID, Type: it.Type, Presence: it.Presence}
				if it.Type == "group_dm" {
					look.People = strings.Count(it.Name, ", ") + 1
				}
			}
			look.Name, look.Joined = it.Name, true
			rows[i] = look
		}
		return rows
	}})
}
