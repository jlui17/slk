package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// The calls that carry what he typed, or delete a message of his, made
// in the workspace their caller names (internal/core/workspace_calls_fork.go).
//
// Each was written from upstream's closure of the same call in main.go
// (Send, Edit, Delete, SendReply, upload), which asks the router for the active
// workspace when the call runs. Upstream's closures stay in main.go as
// upstream wrote them, so a merge does not conflict there; slk's App
// reaches these instead, and
// TestUpstreamsClosuresAreAsWorkspaceCallsForkCopiedThem fails when
// upstream changes one, so the change is carried over.
//
// Where upstream answers nothing when there is no workspace, these
// answer with an error: the workspace was named by a key he pressed, so
// it is gone only if it was removed since, and slk counts the answers it
// is still to hear (the saves of an open edit, internal/ui/edit_open_fork.go).

var errWorkspaceGone = errors.New("that workspace is no longer connected")

// sendIn is MessageServiceFuncs.SendIn.
func sendIn(router *workspaceRouter, tsFormat string) core.MessageSendInFunc {
	return func(teamID string, channelID ids.ChannelID, text string) core.Msg {
		chID := string(channelID)
		sent, err := postIn(router, teamID, chID, "", text, false, tsFormat)
		if err != nil {
			log.Printf("Warning: failed to send message: %v", err)
			return ui.MessageSendFailedMsg{ChannelID: chID, Reason: err.Error()}
		}
		return ui.MessageSentMsg{ChannelID: chID, Message: sent}
	}
}

// sendReplyIn is ThreadServiceFuncs.SendReplyIn.
func sendReplyIn(router *workspaceRouter, tsFormat string) core.ThreadReplySendInFunc {
	return func(teamID string, channelID ids.ChannelID, threadTS ids.ThreadTS, text string, broadcast bool) core.Msg {
		chID, thread := string(channelID), string(threadTS)
		sent, err := postIn(router, teamID, chID, thread, text, broadcast, tsFormat)
		if err != nil {
			log.Printf("Warning: failed to send thread reply: %v", err)
			return ui.ThreadReplySendFailedMsg{ChannelID: chID, ThreadTS: thread, Reason: err.Error()}
		}
		return ui.ThreadReplySentMsg{ChannelID: chID, ThreadTS: thread, Broadcast: broadcast, Message: sent}
	}
}

// postIn posts text to the conversation (a thread when threadTS is set)
// in teamID's workspace, and answers the message as Slack took it.
func postIn(router *workspaceRouter, teamID, channelID, threadTS, text string, broadcast bool, tsFormat string) (messages.MessageItem, error) {
	wctx := router.ByID(teamID)
	if wctx == nil {
		return messages.MessageItem{}, errWorkspaceGone
	}
	client := wctx.Client
	ts, sentMrkdwn, sentBlock, err := sendWithDraft(context.Background(), client, wctx.Drafts, channelID, threadTS, text, broadcast)
	if err != nil {
		return messages.MessageItem{}, err
	}
	userName := "you"
	if resolved, ok := wctx.UserNames.Get(client.UserID()); ok {
		userName = resolved
	}
	// A reply also sent to the channel shows in the channel's feed as a
	// thread_broadcast row: the answer carries the subtype the socket's
	// echo would have.
	subtype := ""
	if broadcast {
		subtype = "thread_broadcast"
	}
	return messages.MessageItem{
		TS:        ts,
		UserID:    client.UserID(),
		UserName:  userName,
		Text:      sentMrkdwn,
		Blocks:    blockkit.ParseSent(sentBlock),
		Timestamp: formatTimestamp(ts, tsFormat),
		ThreadTS:  threadTS,
		Subtype:   subtype,
	}, nil
}

// editIn is MessageServiceFuncs.EditIn.
func editIn(router *workspaceRouter) core.MessageEditInFunc {
	return func(teamID string, channelID ids.ChannelID, ts ids.MessageTS, text string) core.Msg {
		chID, tsStr := string(channelID), string(ts)
		wctx := router.ByID(teamID)
		if wctx == nil {
			return ui.MessageEditedMsg{ChannelID: chID, TS: tsStr, Err: errWorkspaceGone}
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		// The text Slack stored comes with the socket's message_changed
		// event; this answer says only whether the edit was taken.
		_, err := wctx.Client.EditMessage(ctx, chID, tsStr, text)
		if err != nil {
			log.Printf("Warning: failed to edit message %s/%s: %v", chID, tsStr, err)
		}
		return ui.MessageEditedMsg{ChannelID: chID, TS: tsStr, Err: err}
	}
}

// deleteIn is MessageServiceFuncs.DeleteIn.
func deleteIn(router *workspaceRouter) core.MessageDeleteInFunc {
	return func(teamID string, channelID ids.ChannelID, ts ids.MessageTS) core.Msg {
		chID, tsStr := string(channelID), string(ts)
		wctx := router.ByID(teamID)
		if wctx == nil {
			return ui.MessageDeletedMsg{ChannelID: chID, TS: tsStr, Err: errWorkspaceGone}
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		err := wctx.Client.RemoveMessage(ctx, chID, tsStr)
		if err != nil {
			log.Printf("Warning: failed to delete message %s/%s: %v", chID, tsStr, err)
		}
		return ui.MessageDeletedMsg{ChannelID: chID, TS: tsStr, Err: err}
	}
}

// uploadIn is the App's upload of a send with files (ui.App.SetUploadIn),
// written from upstream's upload closure in main.go as the four above
// were from theirs. send is the program's Send, for the progress.
func uploadIn(router *workspaceRouter, send func(tea.Msg)) core.FileUploadInFunc {
	return func(teamID, channelID, threadTS, caption string, attachments []core.PendingAttachment) core.Cmd {
		return func() core.Msg {
			wctx := router.ByID(teamID)
			if wctx == nil {
				return ui.UploadResultMsg{Err: errWorkspaceGone}
			}
			ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
			defer cancel()

			// One files.completeUploadExternal for the whole batch, so
			// Slack posts one message carrying every attachment.
			files := make([]slackclient.FileUpload, 0, len(attachments))
			var opened []*os.File
			defer func() {
				for _, f := range opened {
					f.Close()
				}
			}()
			for _, att := range attachments {
				var reader io.Reader
				if att.Bytes != nil {
					reader = bytes.NewReader(att.Bytes)
				} else {
					f, err := os.Open(att.Path)
					if err != nil {
						return ui.UploadResultMsg{Err: fmt.Errorf("opening %s: %w", att.Filename, err)}
					}
					opened = append(opened, f)
					reader = f
				}
				files = append(files, slackclient.FileUpload{Filename: att.Filename, Reader: reader, Size: att.Size})
			}
			err := wctx.Client.UploadFiles(ctx, channelID, threadTS, caption, files, func(done, total int) {
				send(ui.UploadProgressMsg{Done: done, Total: total})
			})
			return ui.UploadResultMsg{Err: err}
		}
	}
}
