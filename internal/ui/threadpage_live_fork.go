package ui

import (
	"strings"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/gui"
)

// livePart feeds what slk says is happening now: the conversation's
// typing row (renderTypingLine: people typing, apps working) and the
// open thread's app statuses (renderThreadBotStatusLine), as the page's
// live part. Both come from the typing tracker, whose entries lapse on
// slk's own one-second sweep (TypingExpiredMsg), so a line goes from the
// page when it goes from the terminal.
//
// The key is the two lines themselves. While nobody types or works in
// either place the tracker's maps for them are empty and the feeder
// builds no line, so an update costs two map lookups.
type livePart struct {
	fed bool
	key gui.Live
}

func (l *livePart) forget() { l.fed = false }

func (l *livePart) feed(a *App) {
	key := gui.Live{TeamID: a.activeTeamID, ChannelID: a.activeChannelID}
	if a.threadVisible && !a.threadPanel.IsEmpty() {
		key.ThreadChannelID, key.ThreadTS = a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
	}
	if a.typing.Enabled() {
		key.Channel = a.liveChannelLine()
		key.Thread = a.liveThreadLine(key.ThreadChannelID, key.ThreadTS)
	}
	if l.fed && key == l.key {
		return
	}
	l.fed, l.key = true, key
	a.threadPage.store.SetLive(key)
}

// liveChannelLine is the terminal's typing row for the active
// conversation, as text, "" when it draws none.
func (a *App) liveChannelLine() string {
	t := a.typing
	if len(t.users[a.activeChannelID]) == 0 && len(t.bots[a.activeChannelID]) == 0 {
		return ""
	}
	return strings.TrimSpace(ansi.Strip(a.renderTypingLine()))
}

// liveThreadLine is the terminal's status line for thread ts in
// channelID, as text: each app working on it, "<app name> <status>",
// the way renderThreadBotStatusLine joins them, uncut (the page cuts it
// to its width). "" when no app works on it.
func (a *App) liveThreadLine(channelID, ts string) string {
	if ts == "" || len(a.typing.bots[channelID]) == 0 {
		return ""
	}
	statuses := a.typing.ThreadBotStatuses(channelID, ts)
	parts := make([]string, 0, len(statuses))
	for _, s := range statuses {
		parts = append(parts, a.userNameFor(s.botUserID)+" "+strings.Join(strings.Fields(s.text), " "))
	}
	return strings.Join(parts, " · ")
}
