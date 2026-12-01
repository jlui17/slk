package main

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/slack-go/slack"
)

// dispatchBackgroundThreadReply sends a thread reply that arrived in a
// background workspace to the UI, tagged with its workspace, so
// thread-scoped consumers (the tracked agent thread) see it. Background
// dispatch is thread-replies-only (contract: ui.NewMessageMsg.TeamID):
// dispatching top-level messages would force a discarded Update+View
// cycle per message the user can't see. The name is a store lookup with
// the raw ID as fallback — resolveUserCached would SELECT on misses
// that can never be repaired here (the resolver fill is active-only) —
// so it does not go through messageItemFromEvent, and the huddle room's
// participants are not looked up either (resolveHuddleUsers).
func (h *rtmEventHandler) dispatchBackgroundThreadReply(channelID, authorID, userID, botID, username, ts, text, threadTS, subtype string, edited bool, files []slack.File, blocks slack.Blocks, attachments []slack.Attachment, room json.RawMessage) {
	if h.program == nil {
		return
	}
	userName := authorID
	if resolved, ok := h.userNames.Get(authorID); ok {
		userName = resolved
	} else if userID == "" && username != "" {
		// A bot message's author ID carries its username
		// (core.BotAuthorID); until bots.info answers, the message's
		// own username names it, as messageItemFromEvent does.
		userName = username
	}
	debuglog.Cache("OnMessage: team=%s channel=%s ts=%s subtype=%q thread_ts=%s decision=dispatched_background_thread_reply",
		h.workspaceID, channelID, ts, subtype, threadTS)
	h.program.Send(ui.NewMessageMsg{
		TeamID:    h.workspaceID,
		ChannelID: channelID,
		Message: messages.MessageItem{
			TS:                ts,
			UserID:            authorID,
			UserName:          userName,
			Text:              text,
			Timestamp:         formatTimestamp(ts, h.tsFormat),
			ThreadTS:          threadTS,
			Subtype:           subtype,
			IsEdited:          edited,
			Attachments:       extractAttachments(files),
			Blocks:            extractBlocks(blocks),
			LegacyAttachments: extractLegacyAttachments(attachments),
			BotID:             botID,
			HuddleRoom:        core.ParseHuddleRoom(room),
		},
	})
}

func (h *rtmEventHandler) OnView(evt slackclient.ViewEvent) {
	if h.program == nil {
		return
	}
	view := evt.View
	if view == nil {
		view = h.fetchViewFor(evt.ViewID)
		if view == nil {
			return
		}
	}
	h.program.Send(ui.AppViewMsg{
		TeamID:      h.workspaceID,
		ClientToken: evt.ClientToken,
		Updated:     evt.Updated,
		View:        view,
	})
}

// eventFetchTimeout caps a Slack call made on a workspace's WebSocket
// event goroutine (fetchViewFor, inFollowedThread). The API client has
// no timeout of its own, and until the call returns that workspace
// handles no other event. A var so tests can shorten it.
var eventFetchTimeout = 10 * time.Second

// fetchViewFor loads a view Slack announced without sending it (a
// view_updated with "view":null), as upstream's AppViewNeedsRefreshMsg
// did. It runs on the event goroutine, so the fetched view cannot land
// after a later event's inline one. nil when it cannot be fetched: the
// open form then stays as it is.
func (h *rtmEventHandler) fetchViewFor(viewID string) json.RawMessage {
	if viewID == "" || h.fetchView == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), eventFetchTimeout)
	defer cancel()
	view, err := h.fetchView(ctx, viewID)
	if err != nil {
		debuglog.General("app view: fetch failed view=%s team=%s err=%q", viewID, h.workspaceID, err)
		return nil
	}
	return view
}

func (h *rtmEventHandler) sendAssistantStatus(s slackclient.AssistantStatus) {
	if h.program == nil {
		return
	}
	h.program.Send(ui.AssistantStatusMsg{
		TeamID:    h.workspaceID,
		ChannelID: s.ChannelID,
		ThreadTS:  s.ThreadTS,
		BotUserID: s.BotUserID,
		Status:    s.Status,
	})
}

// reactionReachesUI reports whether a reaction event is sent to the UI. A
// background workspace's reactions matter there only as the tracked agent
// thread's ack, which only a bot gives, and each one sent costs a full
// Update and View. Bot-ness is read where agent-thread detection reads it,
// the user cache, so the tracked thread's bot always passes.
func (h *rtmEventHandler) reactionReachesUI(userID string) bool {
	if h.isActive == nil || h.isActive() {
		return true
	}
	u, err := h.db.GetUser(userID)
	return err == nil && u.IsBot
}

// cacheReaction applies one reaction event to the cached reactions with
// the panes' rule (messages.ApplyReaction): one entry per user per emoji.
// Every slk on the machine shares the cache and gets every event, so
// the cache sees each event once per slk. A row an earlier build stored
// once per slk is first cut back to one entry per user, taking the
// repeats off its count.
func (h *rtmEventHandler) cacheReaction(channelID, ts, userID, emoji string, remove bool) {
	rows, err := h.db.GetReactions(ts, channelID)
	if err != nil {
		return
	}
	var msg messages.MessageItem
	for _, r := range rows {
		if r.Emoji != emoji {
			continue
		}
		var users []string
		for _, id := range r.UserIDs {
			users = messages.AppendUserID(users, id)
		}
		msg.Reactions = []messages.ReactionItem{{
			Emoji:   emoji,
			Count:   r.Count - (len(r.UserIDs) - len(users)),
			UserIDs: users,
		}}
		// Slack truncates the user list of a busy reaction, so a remover
		// it does not list may still hold the reaction, and the count
		// comes off anyway. On a grid a sibling session's copy of the
		// event may already have taken it off, and the two cannot be
		// told apart, so there the unlisted removal is skipped; the count
		// heals at the next history fetch (upstream's grid rule).
		if remove && !slices.Contains(users, userID) && h.onGrid() {
			return
		}
	}
	messages.ApplyReaction(&msg, emoji, userID, "", remove)
	if len(msg.Reactions) == 0 {
		_ = h.db.DeleteReaction(ts, channelID, emoji)
		return
	}
	r := msg.Reactions[0]
	_ = h.db.UpsertReaction(ts, channelID, emoji, r.UserIDs, r.Count)
}

// onGrid reports whether this workspace has grid siblings connected. The
// test is the result, not the field: main.go wires gridSiblings onto
// every handler, and off a grid it returns nil.
func (h *rtmEventHandler) onGrid() bool {
	return h.gridSiblings != nil && len(h.gridSiblings()) > 0
}
