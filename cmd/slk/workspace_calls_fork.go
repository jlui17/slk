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

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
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
			return ui.MessageSendFailedMsg{ChannelID: chID, Reason: err.Error(), Err: err}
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
			return ui.ThreadReplySendFailedMsg{ChannelID: chID, ThreadTS: thread, Reason: err.Error(), Err: err}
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

// callsIn is the App's other calls that change something at Slack
// (ui.App.SetCallsIn, core.CallsIn): a reaction, a status text, a press
// of a button on an attachment, a join, and a mark as read or unread.
// Each was written from upstream's closure of the same call in main.go,
// as the calls above were, and the same test holds them to it.
//
// ctx is the one upstream's closures hold. program is main.go's
// variable for the program, which it sets after it has wired the App:
// nil until then, as upstream's closures find it.
func callsIn(ctx context.Context, router *workspaceRouter, db *cache.DB, program **tea.Program) core.CallsIn {
	return core.CallsIn{
		AddReaction:           addReactionIn(ctx, router),
		RemoveReaction:        removeReactionIn(ctx, router),
		SetCustomStatus:       setCustomStatusIn(router, program),
		PressAttachmentAction: pressAttachmentActionIn(ctx, router),
		Join:                  joinIn(router),
		MarkRead:              markReadIn(ctx, router, db, program),
		MarkUnread:            markUnreadIn(router, db),
		MarkThread:            markThreadIn(router, db),
		AskName:               askNameIn(router),
	}
}

// addReactionIn is CallsIn.AddReaction. Upstream's answers that all
// went well when there is no workspace, and the reaction stays drawn.
func addReactionIn(ctx context.Context, router *workspaceRouter) func(string, ids.ChannelID, ids.MessageTS, string) error {
	return func(teamID string, channelID ids.ChannelID, messageTS ids.MessageTS, emojiName string) error {
		wctx := router.ByID(teamID)
		if wctx == nil {
			return errWorkspaceGone
		}
		return wctx.Client.AddReaction(ctx, string(channelID), string(messageTS), emojiName)
	}
}

// removeReactionIn is CallsIn.RemoveReaction.
func removeReactionIn(ctx context.Context, router *workspaceRouter) func(string, ids.ChannelID, ids.MessageTS, string) error {
	return func(teamID string, channelID ids.ChannelID, messageTS ids.MessageTS, emojiName string) error {
		wctx := router.ByID(teamID)
		if wctx == nil {
			return errWorkspaceGone
		}
		return wctx.Client.RemoveReaction(ctx, string(channelID), string(messageTS), emojiName)
	}
}

// setCustomStatusIn is CallsIn.SetCustomStatus: a status from the status
// dialog, off the UI goroutine, with upstream's failure toast. A
// workspace that is gone is said in the same toast.
func setCustomStatusIn(router *workspaceRouter, program **tea.Program) func(teamID, text, emoji string, expiration int64) {
	failed := func(err error) {
		if p := *program; p != nil {
			p.Send(ui.ToastMsg{Text: "Status change failed: " + err.Error()})
		}
	}
	return func(teamID, text, emoji string, expiration int64) {
		wctx := router.ByID(teamID)
		if wctx == nil || wctx.Client == nil {
			// Send blocks until the update loop takes the message, and
			// this is called on it.
			go failed(errWorkspaceGone)
			return
		}
		client := wctx.Client
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			if err := client.SetCustomStatus(ctx, text, emoji, expiration); err != nil {
				failed(err)
			}
		}()
	}
}

// pressAttachmentActionIn is CallsIn.PressAttachmentAction.
func pressAttachmentActionIn(ctx context.Context, router *workspaceRouter) func(string, ids.ChannelID, ids.MessageTS, int, string, string, blocks.LegacyAction, bool) error {
	return func(teamID string, channelID ids.ChannelID, messageTS ids.MessageTS,
		attachmentID int, callbackID, serviceID string, action blocks.LegacyAction, ephemeral bool) error {
		wctx := router.ByID(teamID)
		if wctx == nil {
			return errWorkspaceGone
		}
		ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		return pressAttachmentAction(ctx, wctx.Client, channelID, messageTS, attachmentID, callbackID, serviceID, action, ephemeral)
	}
}

// joinIn is CallsIn.Join.
func joinIn(router *workspaceRouter) func(string, ids.ChannelID, string) core.Msg {
	return func(teamID string, channelID ids.ChannelID, channelName string) core.Msg {
		chIDStr := string(channelID)
		wctx := router.ByID(teamID)
		if wctx == nil {
			return ui.ChannelJoinFailedMsg{ID: chIDStr, Name: channelName, Err: errWorkspaceGone}
		}
		ctx := context.Background()
		if err := wctx.Client.JoinChannel(ctx, chIDStr); err != nil {
			return ui.ChannelJoinFailedMsg{ID: chIDStr, Name: channelName, Err: err}
		}
		return ui.ChannelJoinedMsg{ID: chIDStr, Name: channelName}
	}
}

// markReadIn is CallsIn.MarkRead. It answers nothing when the workspace
// is gone, as upstream's does when there is none: a mark that was not
// made says nothing, and the conversation stays unread.
func markReadIn(ctx context.Context, router *workspaceRouter, db *cache.DB, program **tea.Program) func(string, ids.ChannelID, ids.MessageTS) core.Msg {
	return func(teamID string, channelID ids.ChannelID, ts ids.MessageTS) core.Msg {
		wctx := router.ByID(teamID)
		if wctx == nil || wctx.Client == nil {
			return nil
		}
		markChannelReadAsync(ctx, wctx.Client, db, *program, string(channelID), string(ts))
		return nil // ChannelMarkedReadMsg is emitted from inside the goroutine
	}
}

// markUnreadIn is CallsIn.MarkUnread.
func markUnreadIn(router *workspaceRouter, db *cache.DB) func(string, ids.ChannelID, ids.ThreadTS, ids.MessageTS, int) core.Msg {
	return func(teamID string, channelID ids.ChannelID, threadTS ids.ThreadTS, boundaryTS ids.MessageTS, unreadCount int) core.Msg {
		chIDStr := string(channelID)
		threadTSStr := string(threadTS)
		boundaryTSStr := string(boundaryTS)
		answer := func(err error) core.Msg {
			return ui.MessageMarkedUnreadMsg{
				ChannelID:   chIDStr,
				ThreadTS:    threadTSStr,
				BoundaryTS:  boundaryTSStr,
				UnreadCount: unreadCount,
				Err:         err,
			}
		}
		wctx := router.ByID(teamID)
		if wctx == nil {
			return answer(errWorkspaceGone)
		}
		client := wctx.Client
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		var err error
		if threadTSStr == "" {
			err = client.MarkChannelUnread(ctx, chIDStr, boundaryTSStr)
			if err == nil {
				if dbErr := db.UpdateChannelReadState(chIDStr, boundaryTSStr, true); dbErr != nil {
					log.Printf("Warning: failed to update read state on mark-unread %s/%s: %v", chIDStr, boundaryTSStr, dbErr)
				}
				// The badge is counted again from the new boundary
				// (upstream's closure says why). A failure leaves the
				// count there was.
				chType := ""
				if wctx.RTMHandler != nil {
					chType = wctx.RTMHandler.channelTypes[chIDStr]
				}
				n, cntErr := countMentionsSince(db, chType, chIDStr, boundaryTSStr, wctx.Client.UserID())
				if cntErr != nil {
					log.Printf("Warning: failed to count mentions on mark-unread %s: %v", chIDStr, cntErr)
				} else if dbErr := db.SetChannelMentionCount(chIDStr, n); dbErr != nil {
					log.Printf("Warning: failed to set mention count on mark-unread %s: %v", chIDStr, dbErr)
				}
			} else {
				log.Printf("Warning: failed to mark channel %s as unread (boundary %s): %v", chIDStr, boundaryTSStr, err)
			}
		} else {
			// No write to the cache for a thread: its row's last_read
			// comes with Slack's thread_marked event.
			err = client.MarkThreadUnread(ctx, chIDStr, threadTSStr, boundaryTSStr)
			if err != nil {
				log.Printf("Warning: failed to mark thread %s/%s as unread (boundary %s): %v", chIDStr, threadTSStr, boundaryTSStr, err)
			}
		}
		return answer(err)
	}
}

// markThreadIn is CallsIn.MarkThread. It answers no command when the
// workspace is gone, as upstream's does when there is none: the App
// takes that to mean no mark was made.
func markThreadIn(router *workspaceRouter, db *cache.DB) func(string, ids.ChannelID, ids.ThreadTS, ids.MessageTS) core.Cmd {
	return func(teamID string, channelID ids.ChannelID, threadTS ids.ThreadTS, ts ids.MessageTS) core.Cmd {
		chIDStr, threadTSStr, tsStr := string(channelID), string(threadTS), string(ts)
		wctx := router.ByID(teamID)
		if wctx == nil {
			return nil
		}
		client := wctx.Client
		return func() core.Msg {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			// markThreadRead persists the cursor only after Slack
			// accepts; see its doc comment.
			if err := markThreadRead(ctx, client, db, teamID, chIDStr, threadTSStr, tsStr); err != nil {
				log.Printf("Warning: MarkThread(%s, %s): %v", chIDStr, threadTSStr, err)
				return ui.ThreadMarkedLocalMsg{
					ChannelID: chIDStr, ThreadTS: threadTSStr, TS: tsStr, Err: err,
				}
			}
			return ui.ThreadMarkedLocalMsg{
				ChannelID: chIDStr, ThreadTS: threadTSStr, TS: tsStr,
			}
		}
	}
}
