package ui

import (
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ids"
)

// A send, a reply, an edit and a delete go to the workspace he typed
// them in. The key that makes one reads the workspace slk shows beside
// the conversation, and its message carries both (TeamID on
// SendMessageMsg, SendThreadReplyMsg, EditMessageMsg and
// DeleteMessageMsg), since the message is taken one update later and a
// switch of workspace can land in between. The reducer binds the call to
// that workspace, so it goes there whatever workspace cmd/slk's router
// names by the time it runs (internal/core/workspace_calls_fork.go).

// workspaceTypedIn is the workspace a message of the four was typed in.
// One that names none was made by a test, in the update that takes it,
// and is of the workspace slk shows.
func (a *App) workspaceTypedIn(teamID string) string {
	if teamID == "" {
		return a.activeTeamID
	}
	return teamID
}

// messageServiceOf is the message service for a send, an edit or a
// delete typed in teamID's workspace.
func (a *App) messageServiceOf(teamID string) core.MessageService {
	return core.MessageServiceIn(a.messageSvc, a.workspaceTypedIn(teamID))
}

// threadServiceOf is the same for a reply.
func (a *App) threadServiceOf(teamID string) core.ThreadService {
	return core.ThreadServiceIn(a.threads, a.workspaceTypedIn(teamID))
}

// SetUploadIn makes the upload of a send with files go to the workspace
// he pressed Enter in. The key asks the file service for the upload
// (submitWithAttachments), on the update loop, and the upload runs
// later, when cmd/slk's router can name another workspace: so the
// workspace is read when the upload is asked for. Call it after
// SetFileService, whose service it wraps.
func (a *App) SetUploadIn(uploadIn core.FileUploadInFunc) {
	a.files = uploadsInHisWorkspace{FileService: a.files, app: a, uploadIn: uploadIn}
}

type uploadsInHisWorkspace struct {
	core.FileService
	app      *App
	uploadIn core.FileUploadInFunc
}

func (u uploadsInHisWorkspace) Upload(channelID, threadTS, caption string, attachments []core.PendingAttachment) core.Cmd {
	return u.uploadIn(u.app.activeTeamID, channelID, threadTS, caption, attachments)
}

// The other calls that change something at Slack go to the workspace of
// the key as well: a reaction, a status text, a press of a button on an
// attachment, a join, and a mark as read or unread (core.CallsIn). The
// key's handler takes its service bound to the workspace slk shows
// (reactionsHere and the rest below), on the update loop, and the call
// that runs later goes there. A status text and a mark of a thread are
// asked for on the update loop itself, and read the workspace then.

// SetCallsIn gives the App those calls. Call it after
// SetPresenceService, whose service it wraps.
func (a *App) SetCallsIn(calls core.CallsIn) {
	a.callsIn = calls
	if a.presenceSvc != nil && calls.SetCustomStatus != nil {
		a.presenceSvc = statusInHisWorkspace{PresenceService: a.presenceSvc, app: a}
	}
}

type statusInHisWorkspace struct {
	core.PresenceService
	app *App
}

func (s statusInHisWorkspace) SetCustomStatus(text, emoji string, expiration int64) {
	s.app.callsIn.SetCustomStatus(s.app.activeTeamID, text, emoji, expiration)
}

// reactionsHere is the reaction service for a reaction made by the key
// being handled.
func (a *App) reactionsHere() core.ReactionService {
	return reactionsIn{a.reactions, a.activeTeamID, a.callsIn}
}

type reactionsIn struct {
	core.ReactionService
	teamID string
	calls  core.CallsIn
}

func (r reactionsIn) Add(channelID ids.ChannelID, messageTS ids.MessageTS, emoji string) error {
	if r.calls.AddReaction == nil {
		return r.ReactionService.Add(channelID, messageTS, emoji)
	}
	return r.calls.AddReaction(r.teamID, channelID, messageTS, emoji)
}

func (r reactionsIn) Remove(channelID ids.ChannelID, messageTS ids.MessageTS, emoji string) error {
	if r.calls.RemoveReaction == nil {
		return r.ReactionService.Remove(channelID, messageTS, emoji)
	}
	return r.calls.RemoveReaction(r.teamID, channelID, messageTS, emoji)
}

// channelsHere is the channel service for a join or a mark as read made
// in the update being handled.
func (a *App) channelsHere() core.ChannelService {
	return channelsIn{a.channels, a.activeTeamID, a.callsIn}
}

// channelsOf is the channel service for a mark as read of a
// conversation that names its own workspace: an app's Home keeps the
// one it was opened in, which slk can have left by the time its
// Messages tab is shown.
func (a *App) channelsOf(teamID string) core.ChannelService {
	return channelsIn{a.channels, teamID, a.callsIn}
}

type channelsIn struct {
	core.ChannelService
	teamID string
	calls  core.CallsIn
}

func (c channelsIn) Join(channelID ids.ChannelID, channelName string) core.Msg {
	if c.calls.Join == nil {
		return c.ChannelService.Join(channelID, channelName)
	}
	return c.calls.Join(c.teamID, channelID, channelName)
}

func (c channelsIn) MarkRead(channelID ids.ChannelID, ts ids.MessageTS) core.Msg {
	if c.calls.MarkRead == nil {
		return c.ChannelService.MarkRead(channelID, ts)
	}
	return c.calls.MarkRead(c.teamID, channelID, ts)
}

// interactionsHere is the interaction service for a button pressed by
// the key being handled. A press of a Block Kit button names its
// workspace already.
func (a *App) interactionsHere() core.InteractionService {
	return interactionsIn{a.interactions, a.activeTeamID, a.callsIn}
}

type interactionsIn struct {
	core.InteractionService
	teamID string
	calls  core.CallsIn
}

func (i interactionsIn) PressAttachmentAction(channelID ids.ChannelID, messageTS ids.MessageTS,
	attachmentID int, callbackID, serviceID string, action blocks.LegacyAction, ephemeral bool) error {
	if i.calls.PressAttachmentAction == nil {
		return i.InteractionService.PressAttachmentAction(channelID, messageTS, attachmentID, callbackID, serviceID, action, ephemeral)
	}
	return i.calls.PressAttachmentAction(i.teamID, channelID, messageTS, attachmentID, callbackID, serviceID, action, ephemeral)
}

// threadsHere is the thread service for a mark of a thread as read made
// in the update being handled.
func (a *App) threadsHere() core.ThreadService {
	return threadMarksIn{a.threads, a.activeTeamID, a.callsIn}
}

type threadMarksIn struct {
	core.ThreadService
	teamID string
	calls  core.CallsIn
}

func (t threadMarksIn) Mark(channelID ids.ChannelID, threadTS ids.ThreadTS, ts ids.MessageTS) core.Cmd {
	if t.calls.MarkThread == nil {
		return t.ThreadService.Mark(channelID, threadTS, ts)
	}
	return t.calls.MarkThread(t.teamID, channelID, threadTS, ts)
}

// marksUnreadIn is the message service for a mark as unread asked for
// in teamID's workspace (MarkUnreadMsg.TeamID): the message is taken one
// update after its key, as a send's is.
func (a *App) marksUnreadIn(teamID string) core.MessageService {
	return messageMarksIn{a.messageSvc, a.workspaceTypedIn(teamID), a.callsIn}
}

type messageMarksIn struct {
	core.MessageService
	teamID string
	calls  core.CallsIn
}

func (m messageMarksIn) MarkUnread(channelID ids.ChannelID, threadTS ids.ThreadTS, boundaryTS ids.MessageTS, unreadCount int) core.Msg {
	if m.calls.MarkUnread == nil {
		return m.MessageService.MarkUnread(channelID, threadTS, boundaryTS, unreadCount)
	}
	return m.calls.MarkUnread(m.teamID, channelID, threadTS, boundaryTS, unreadCount)
}
