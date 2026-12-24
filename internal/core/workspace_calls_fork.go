package core

import (
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ids"
)

// A call that carries what he typed, or deletes a message of his, goes
// to the workspace he was in when he pressed the key.
//
// cmd/slk's switch of workspace names the new one in its router before
// the App hears of it, so a closure that asks the router for the active
// workspace when the call starts sends through the workspace being
// switched to. Forward and RemoveAttachment take the workspace as an
// argument. Send, Edit, Delete and SendReply do too, through the fields
// below: the App binds its service to the workspace the key was pressed
// in (MessageServiceIn, ThreadServiceIn) on the update loop, before the
// call leaves it. The upload of a send with files does through
// FileUploadInFunc, which the App is given beside its file service.
//
// The fields sit beside upstream's (MessageServiceFuncs.Send and the
// rest, which name no workspace) instead of changing their signatures,
// which every fake in upstream's tests writes out. A bundle that sets
// only upstream's field is called as before.

type (
	// MessageSendInFunc is MessageSendFunc in the workspace teamID.
	MessageSendInFunc func(teamID string, channelID ids.ChannelID, text string) Msg
	// MessageEditInFunc is MessageEditFunc in the workspace teamID.
	MessageEditInFunc func(teamID string, channelID ids.ChannelID, ts ids.MessageTS, newText string) Msg
	// MessageDeleteInFunc is MessageDeleteFunc in the workspace teamID.
	MessageDeleteInFunc func(teamID string, channelID ids.ChannelID, ts ids.MessageTS) Msg
	// FileUploadInFunc is FileService's Upload in the workspace teamID.
	FileUploadInFunc func(teamID, channelID, threadTS, caption string, attachments []PendingAttachment) Cmd
	// ThreadReplySendInFunc is ThreadReplySendFunc in the workspace teamID.
	ThreadReplySendInFunc func(teamID string, channelID ids.ChannelID, threadTS ids.ThreadTS, text string, broadcast bool) Msg
)

// MessageServiceIn is svc with Send, Edit and Delete made in the
// workspace teamID.
func MessageServiceIn(svc MessageService, teamID string) MessageService {
	return messageServiceIn{svc, teamID}
}

type messageServiceIn struct {
	MessageService
	teamID string
}

func (s messageServiceIn) Send(channelID ids.ChannelID, text string) Msg {
	if a, ok := s.MessageService.(messageAdapter); ok && a.fns.SendIn != nil {
		return a.fns.SendIn(s.teamID, channelID, text)
	}
	return s.MessageService.Send(channelID, text)
}

func (s messageServiceIn) Edit(channelID ids.ChannelID, ts ids.MessageTS, newText string) Msg {
	if a, ok := s.MessageService.(messageAdapter); ok && a.fns.EditIn != nil {
		return a.fns.EditIn(s.teamID, channelID, ts, newText)
	}
	return s.MessageService.Edit(channelID, ts, newText)
}

func (s messageServiceIn) Delete(channelID ids.ChannelID, ts ids.MessageTS) Msg {
	if a, ok := s.MessageService.(messageAdapter); ok && a.fns.DeleteIn != nil {
		return a.fns.DeleteIn(s.teamID, channelID, ts)
	}
	return s.MessageService.Delete(channelID, ts)
}

// ThreadServiceIn is svc with SendReply made in the workspace teamID.
func ThreadServiceIn(svc ThreadService, teamID string) ThreadService {
	return threadServiceIn{svc, teamID}
}

type threadServiceIn struct {
	ThreadService
	teamID string
}

func (s threadServiceIn) SendReply(channelID ids.ChannelID, threadTS ids.ThreadTS, text string, broadcast bool) Msg {
	if a, ok := s.ThreadService.(threadAdapter); ok && a.fns.SendReplyIn != nil {
		return a.fns.SendReplyIn(s.teamID, channelID, threadTS, text, broadcast)
	}
	return s.ThreadService.SendReply(channelID, threadTS, text, broadcast)
}

// CallsIn is the other calls that change something at Slack, each made
// in the workspace teamID: a reaction put on a message or taken off it,
// a status text, a press of a button on an attachment, a join, and a
// mark as read or as unread, of a conversation or a thread.
//
// Upstream's closures of them ask the router for the active workspace
// when the call runs, as its Send did. The App is given these beside
// its services (App.SetCallsIn) and reads the workspace at the key. A
// field that is not set leaves the call to upstream's closure.
type CallsIn struct {
	AddReaction    func(teamID string, channelID ids.ChannelID, messageTS ids.MessageTS, emoji string) error
	RemoveReaction func(teamID string, channelID ids.ChannelID, messageTS ids.MessageTS, emoji string) error
	// SetCustomStatus is PresenceService.SetCustomStatus.
	SetCustomStatus func(teamID, text, emoji string, expiration int64)
	// PressAttachmentAction is InteractionService.PressAttachmentAction.
	PressAttachmentAction func(teamID string, channelID ids.ChannelID, messageTS ids.MessageTS,
		attachmentID int, callbackID, serviceID string, action blocks.LegacyAction, ephemeral bool) error
	// Join and MarkRead are ChannelService's.
	Join     func(teamID string, channelID ids.ChannelID, channelName string) Msg
	MarkRead func(teamID string, channelID ids.ChannelID, ts ids.MessageTS) Msg
	// MarkUnread is MessageService.MarkUnread.
	MarkUnread func(teamID string, channelID ids.ChannelID, threadTS ids.ThreadTS, boundaryTS ids.MessageTS, unreadCount int) Msg
	// MarkThread is ThreadService.Mark.
	MarkThread func(teamID string, channelID ids.ChannelID, threadTS ids.ThreadTS, ts ids.MessageTS) Cmd
	// AskName changes nothing at Slack: it asks teamID's workspace for
	// the name of the author of messages authorID (MessageItem.UserID),
	// which slk has no name for and shows no message of. The answer
	// comes as a message's author's does (ui.UserResolvedMsg), and
	// nothing comes when Slack has none. Upstream has no such call.
	AskName func(teamID, authorID string)
}
