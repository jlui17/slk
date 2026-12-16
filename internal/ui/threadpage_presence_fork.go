package ui

import (
	"fmt"
	"reflect"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/emoji"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/peerstatus"
	"github.com/gammons/slk/internal/ui/presencemenu"
)

// Your status and presence from the page (presence.js): the rows Ctrl+S
// opens with, and its "Set a status" dialog, each through the code the
// terminal's menu runs. What each writes to Slack:
//
//	active, away       users.setPresence, through applyPresenceAction
//	snooze, end-dnd    dnd.setSnooze, dnd.endSnooze and dnd.endDnd, the same
//	wfh, vacation      users.profile.set, the same
//	clear-status       users.profile.set with no text or emoji, the same
//	recent             users.profile.set, through SetCustomStatus
//	set-status         users.profile.set, through SetCustomStatus
//
// None undoes anything in the terminal (the terminal's own menu, dialog
// and snooze field keep their state), so none is refused while it is
// busy.

// pagePresenceRows is the rows Ctrl+S would open with now, from the
// state its key reads.
func (a *App) pagePresenceRows(now time.Time) []presencemenu.PageRow {
	pres, dnd, dndEnd, _ := a.presence.Status(a.activeTeamID)
	text, glyph := a.presence.CustomStatus(a.currentUserID)
	return presencemenu.PageRows(pres, dnd, dndEnd, now, text, glyph, a.presence.CustomStatusEmojiName(a.currentUserID), a.recentStatuses[a.activeTeamID])
}

// pageSnoozeMax is the most minutes the terminal's snooze field takes:
// six digits.
const pageSnoozeMax = 999999

// pagePresence runs the row of slk's status menu the page names, when
// slk's menu still offers it: the row's kind and label are matched
// against the rows Ctrl+S would open with now, as the menu keeps its
// selection across a rebuild (sameRow). A row that is gone (End snooze
// once do not disturb ended, a recent status Slack dropped) is refused,
// so a stale menu never acts. Active and Away carry the state they ask
// for.
func (a *App) pagePresence(act gui.Action) (tea.Cmd, pageOutcome) {
	c := act.Args.(*gui.PresenceChoice)
	if a.presenceSvc == nil {
		return nil, refused("slk is not connected to Slack here, so your status was not changed.")
	}
	now := time.Now()
	rows := a.pagePresenceRows(now)
	i := slices.IndexFunc(rows, func(r presencemenu.PageRow) bool { return r.Kind == c.Kind && r.Label == c.Label })
	if i < 0 {
		return nil, refused("That choice is no longer in slk's status menu, so nothing was changed. The menu shows what it offers now.")
	}
	row := rows[i]
	// The change names the minutes only for the row that reads them, so
	// a post that differs in minutes a row ignores is the same change.
	change := "presence " + row.Kind + "\x00" + row.Label
	if row.Kind == "snooze-custom" {
		change += fmt.Sprintf("\x00%d", c.Minutes)
	}
	if a.threadPage.changePending(change) {
		return nil, refused(sameChangeWaits)
	}
	var awaits string
	switch row.Kind {
	case "set-status":
		return nil, refused("Fill in the form and press Save to set a status.")
	case "recent":
		r := *row.Recent
		a.presenceSvc.SetCustomStatus(r.Text, r.Emoji, r.Expiry(now)) // as mode_presence_menu.go's ActionSetRecent
		awaits = statusTextKey(a.currentUserID, r.Emoji, r.Text)
	default:
		action, _ := presencemenu.PageAction(row.Kind)
		minutes := row.Minutes
		if row.Kind == "snooze-custom" {
			if c.Minutes < 1 || c.Minutes > pageSnoozeMax {
				return nil, refused(fmt.Sprintf("Type a number of minutes from 1 to %d.", pageSnoozeMax))
			}
			action, minutes = presencemenu.ActionSnooze, c.Minutes // as handlePresenceCustomSnoozeMode's Enter
		}
		a.applyPresenceAction(action, minutes)
		awaits = presenceKey(a.activeTeamID, a.currentUserID, action)
	}
	return pagePresenceWaiting(awaits), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: awaits, change: change}
}

// pageSetStatus is the status dialog's Enter for the page's form: the
// dialog's own Submit checks it (a status needs text or an emoji) and
// works out its expiry from the clear-after choice, then
// SetCustomStatus sets it. The terminal's dialog is not touched. The
// emoji goes into the emoji history, as the terminal's pick does.
func (a *App) pageSetStatus(act gui.Action) (tea.Cmd, pageOutcome) {
	f := act.Args.(*gui.StatusForm)
	switch {
	case a.presenceSvc == nil:
		return nil, refused("slk is not connected to Slack here, so your status was not set.")
	case f.Clear < 0 || f.Clear >= len(presencemenu.ClearAfterChoices):
		return nil, refused("Pick when your status clears.")
	case f.Emoji != "" && !emoji.Known(f.Emoji, a.emojiCustoms):
		return nil, refused(fmt.Sprintf("slk knows no emoji named :%s:, so your status was not set.", f.Emoji))
	}
	var d presencemenu.StatusDialog
	d.Open("")
	d.SetEmoji(f.Emoji)
	d.Insert(f.Text)
	d.MoveClearAfter(f.Clear - int(presencemenu.ClearToday))
	text, emo, expiration, ok := d.Submit(time.Now())
	if !ok {
		return nil, refused(sentence(d.ErrText()))
	}
	a.presenceSvc.SetCustomStatus(text, emo, expiration)
	if f.Emoji != "" {
		a.recordEmojiUse(f.Emoji)
	}
	awaits := statusTextKey(a.currentUserID, emo, text)
	return pagePresenceWaiting(awaits), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: awaits}
}

// pagePresenceOpen fetches the recent statuses again, as Ctrl+S does
// each time it opens; the presence part shows them when they land.
func (a *App) pagePresenceOpen(gui.Action) (tea.Cmd, pageOutcome) {
	return a.fetchRecentStatuses(), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// What a status change from the page awaits. slk's setters run off its
// UI goroutine and say nothing on success, so only Slack's echo of the
// change says it took: StatusChangeMsg for presence and do not disturb,
// UserStatusChangeMsg for a status set or cleared. A failure toast says
// it failed. With neither by pagePresenceWait (each setter gives up
// after 10 seconds) the page says plainly that slk did not confirm it:
// a timer never reports success.
var pagePresenceWait = 12 * time.Second

const presenceUnconfirmed = "slk did not confirm this. Check your status."

// statusFailedToast is how cmd/slk's setStatus and setCustomStatus start
// the toast of a failed change (main.go).
const statusFailedToast = "Status change failed: "

// pagePresenceWaitMsg is pagePresenceWait passing for the outcome that
// awaits.
type pagePresenceWaitMsg struct{ awaits string }

func pagePresenceWaiting(awaits string) tea.Cmd {
	return tea.Tick(pagePresenceWait, func(time.Time) tea.Msg { return pagePresenceWaitMsg{awaits} })
}

// presenceKey is what action awaits from Slack's echo.
func presenceKey(teamID, userID string, action core.PresenceAction) string {
	switch action {
	case presencemenu.ActionSetActive:
		return presenceEchoKey(teamID, "active")
	case presencemenu.ActionSetAway:
		return presenceEchoKey(teamID, "away")
	case presencemenu.ActionSnooze:
		return dndEchoKey(teamID, true)
	case presencemenu.ActionEndDND:
		return dndEchoKey(teamID, false)
	case presencemenu.ActionSetWFH: // cmd/slk's setStatus sets these two presets
		return statusTextKey(userID, ":house:", "Working from home")
	case presencemenu.ActionSetVacation:
		return statusTextKey(userID, ":palm_tree:", "On vacation")
	}
	return statusTextKey(userID, "", "") // clear-status
}

func presenceEchoKey(teamID, presence string) string {
	return "status " + teamID + " presence " + presence
}
func dndEchoKey(teamID string, on bool) string { return fmt.Sprintf("status %s dnd %t", teamID, on) }
func statusTextKey(userID, emoji, text string) string {
	return "status " + userID + " text " + emoji + "\x00" + text
}

// settlePresence ends the page's status changes: done on Slack's echo,
// failed on the failure toast or on the wait passing with neither.
//
// The failure toast does not say which change failed, so a failure is
// laid at a change only once slk can tell (blameStatusFailures): when as
// many of the page's changes are pending as failures came. Until then
// each pending change waits for its echo, or for its wait, which ends it
// with a failure that came meanwhile.
func (p *threadPage) settlePresence(msg tea.Msg) {
	switch m := msg.(type) {
	case StatusChangeMsg:
		if m.Presence != "" {
			p.settleOutcome(presenceEchoKey(m.TeamID, m.Presence), "")
		}
		p.settleOutcome(dndEchoKey(m.TeamID, m.DNDEnabled), "")
	case UserStatusChangeMsg:
		p.settleOutcome(statusTextKey(m.UserID, m.Emoji, m.Text), "")
	case ToastMsg:
		why, ok := strings.CutPrefix(m.Text, statusFailedToast)
		if !ok {
			return
		}
		p.statusFailed = append(p.statusFailed, fmt.Sprintf("Slack did not change your status (%s).", why))
	case pagePresenceWaitMsg:
		if !slices.ContainsFunc(p.statusPending(), func(i int) bool { return p.outcomes[i].awaits == m.awaits }) {
			return
		}
		why := presenceUnconfirmed
		if len(p.statusFailed) > 0 {
			why, p.statusFailed = p.statusFailed[0], p.statusFailed[1:]
		}
		p.settleOutcome(m.awaits, why)
	default:
		return
	}
	p.blameStatusFailures()
}

// statusPending is where the page's pending status changes are among its
// outcomes.
func (p *threadPage) statusPending() []int {
	var out []int
	for i, o := range p.outcomes {
		if o.State == gui.Pending && strings.HasPrefix(o.awaits, "status ") {
			out = append(out, i)
		}
	}
	return out
}

// blameStatusFailures settles the page's pending status changes as
// failed once there are no more of them than failures came: each of them
// failed. A failure with none pending was the terminal's own.
func (p *threadPage) blameStatusFailures() {
	pending := p.statusPending()
	if len(pending) == 0 {
		p.statusFailed = nil
		return
	}
	if len(pending) > len(p.statusFailed) {
		return
	}
	for n, i := range pending {
		p.outcomes[i].State, p.outcomes[i].Reason = gui.Failed, p.statusFailed[n]
	}
	p.statusFailed = nil
	p.outcomesGen++
}

// presenceFed is what the presence part last fed: a cursor move leaves
// every field as it was.
type presenceFed struct {
	team, user string
	status     workspaceStatus    // presence and do not disturb
	own        peerstatus.Status  // the reader's status
	recent     *core.RecentStatus // the recent statuses' first, which a fetch replaces
	recentN    int
	customs    uintptr // the custom emoji map: slk publishes a new one for every change
	clock24    bool
}

// presencePart feeds the reader's presence and status and the status
// menu's rows: the page's control in the list's footer shows them.
type presencePart struct{ fed presenceFed }

func (p *presencePart) forget() { p.fed = presenceFed{} }

func (p *presencePart) feed(a *App) {
	recent := a.recentStatuses[a.activeTeamID]
	fed := presenceFed{
		team:    a.activeTeamID,
		user:    a.currentUserID,
		status:  a.presence.byTeam[a.activeTeamID],
		own:     a.presence.peers[a.currentUserID],
		recentN: len(recent),
		customs: reflect.ValueOf(a.emojiCustoms).Pointer(),
		clock24: messages.Clock24(),
	}
	if len(recent) > 0 {
		fed.recent = &recent[0]
	}
	if fed == p.fed {
		return
	}
	p.fed = fed
	if fed.team == "" {
		a.threadPage.store.SetPresence(gui.Presence{})
		return
	}
	now := time.Now()
	rows := a.pagePresenceRows(now)
	out := gui.Presence{
		TeamID:       fed.team,
		Presence:     fed.status.Presence,
		DND:          fed.status.DNDEnabled,
		DNDEnd:       fed.status.DNDEndTS,
		Rows:         make([]gui.PresenceRow, len(rows)),
		ClearDefault: int(presencemenu.ClearToday),
		EmojiCustoms: a.emojiCustoms,
		Now:          now,
		Clock24:      fed.clock24,
	}
	if fed.own.HasStatus(now) {
		out.StatusEmoji, out.StatusText, out.StatusExpires = strings.Trim(fed.own.Emoji, ":"), fed.own.Text, fed.own.Expires
	}
	for i, r := range rows {
		out.Rows[i] = gui.PresenceRow{Kind: r.Kind, Label: r.Label, Current: r.Current}
		if r.Recent != nil {
			out.Rows[i].Emoji, out.Rows[i].Text = r.Recent.Emoji, r.Recent.Text
		}
	}
	for _, c := range presencemenu.ClearAfterChoices {
		out.ClearAfter = append(out.ClearAfter, c.String())
	}
	a.threadPage.store.SetPresence(out)
}
