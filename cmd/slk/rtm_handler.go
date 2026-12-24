package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/notify"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
	"github.com/gammons/slk/internal/usernames"
	"github.com/slack-go/slack"
)

// rtmEventHandler bridges WebSocket events into bubbletea messages via p.Send()
// and caches all incoming messages to the SQLite database.
type rtmEventHandler struct {
	// program is the running *tea.Program, narrowed to teaSender so
	// tests can capture what the handler dispatches.
	program          teaSender
	userNames        *usernames.Store
	tsFormat         string
	db               *cache.DB
	workspaceID      string
	connected        bool
	sectionRefreshAt time.Time
	isActive         func() bool

	// fork: the Unix second since which every message reached this
	// handler (mayHaveMissedMessages, rtm_handler_fork.go).
	everyMessageSince atomic.Int64
	// fork: the conversations this handler saw turn unread
	// (rtm_handler_deleted_fork.go).
	unreadRuns unreadRuns

	presenceDedupe presenceDedupe

	// Notifications
	notifier        *notify.Notifier
	notifyCfg       config.Notifications
	currentUserID   string
	channelNames    map[string]string
	channelTypes    map[string]string
	workspaceName   string
	activeChannelID func() string

	// suppressed reports whether a message by authorID (messageAuthor's
	// answer: the user, else the bot ID) in channelID is hidden by one
	// of this workspace's rules (suppressStore.Hides). A hidden message
	// is cached but neither notifies nor marks its channel unread. nil
	// hides nothing.
	suppressed func(channelID, authorID string) bool

	// cfg is the loaded user config; used by OnConversationOpened to
	// resolve sidebar section + section order via buildChannelItem.
	cfg config.Config

	// Back-reference for self-presence/DND state mutation.
	wsCtx *WorkspaceContext

	// emojiLister refetches emoji.list for an emoji_changed event that
	// can't be applied as a delta.
	emojiLister customEmojiLister
	// gridSiblings returns the workspace IDs of every session on this
	// handler's Enterprise Grid, its own included; empty off a grid.
	// OnMessage consults it only to tell whether this session is on a
	// grid with another one: the rail refresh it sends is a single
	// ReadStateChangedMsg whose receiver refreshes every workspace's
	// dot, so the sibling list itself is never fanned out over.
	gridSiblings func() []string

	// starWake is the shared pending-events wake channel: the star
	// queue below and the user resolver's resolved-peer queue both
	// signal it, and PendingEvents hands it to the client's dispatcher
	// so OnPendingEvents drains both on the serialized event owner.
	// Nil in tests constructed without wiring, which disables the wake
	// (the dispatcher treats a nil channel as no pending handler).
	// starMu guards starApplies, the queued star-state changes a
	// successful stars.add / stars.remove hands over from the command
	// goroutine: the rows it updates (wsCtx.Channels) belong to this
	// handler's event owner.
	starWake    chan struct{}
	starMu      sync.Mutex
	starApplies []starApply

	// backfillGate enforces a 30 s minimum between reconnect-driven
	// catch-up passes. Per-handler so each workspace has its own gate.
	// Initialized at construction with window = 30 * time.Second.
	backfillGate dedupeGate

	// refreshChannel reloads one channel from the server through the
	// same path a channel switch uses, and pushes the result into the
	// UI. The reconnect handler calls it for the channel on screen and
	// for nothing else — that is the whole of slk's post-reconnect
	// network work, alongside one client.counts.
	//
	// nil in tests that construct a handler for unrelated events.
	refreshChannel func(ctx context.Context, channelID string)

	// resolveConversation is conversations.info, for discoverConversation.
	// nil in tests that construct a handler for unrelated events.
	resolveConversation func(ctx context.Context, channelID string) (*slack.Channel, error)
	// fetchView is views.get's raw view object, for a view event Slack
	// sent without its view (OnView, rtm_handler_fork.go). nil in tests
	// that construct a handler for unrelated events.
	fetchView func(ctx context.Context, viewID string) (json.RawMessage, error)
	// followedThreads answers on_thread_reply for a thread with no
	// thread_subscriptions row (followed_threads_fork.go).
	followedThreads followedThreadLookup
	// lookupRetryAt holds when a refused or rate-limited discovery
	// lookup may run again. WebSocket goroutine only.
	lookupRetryAt map[string]time.Time

	// pendingRooms holds the `room` object of a message frame between
	// OnMessageRoom (called just before OnMessage by the dispatcher) and
	// the OnMessage that consumes it, keyed by channel/ts. WebSocket
	// goroutine only.
	pendingRooms map[string]json.RawMessage
}

// maxPendingRooms bounds pendingRooms against frames whose OnMessage never
// follows (a message_changed dropped as ephemeral, say).
const maxPendingRooms = 32

// OnMessageRoom implements slackclient.RoomObserver.
func (h *rtmEventHandler) OnMessageRoom(channelID, ts string, room json.RawMessage) {
	if h.pendingRooms == nil || len(h.pendingRooms) >= maxPendingRooms {
		h.pendingRooms = map[string]json.RawMessage{}
	}
	h.pendingRooms[channelID+"/"+ts] = room
}

// takeRoom returns and forgets the room OnMessageRoom stored for a message.
func (h *rtmEventHandler) takeRoom(channelID, ts string) json.RawMessage {
	k := channelID + "/" + ts
	room := h.pendingRooms[k]
	delete(h.pendingRooms, k)
	return room
}

var _ slackclient.RoomObserver = (*rtmEventHandler)(nil)

const discoveryRetryAfter = time.Minute

// discoverConversation adds a conversation the first time a message
// arrives on one slk does not know, and reports whether it did. The
// conversation-opened events are not enough: a group DM another user
// created mid-session delivered its messages here without ever getting
// a sidebar row. The message is the signal proven to arrive.
//
// A delivered message is treated as membership, so there is no
// is_member check (conversations.info has none for ims anyway).
func (h *rtmEventHandler) discoverConversation(channelID string) (sidebar.ChannelItem, core.ChannelFinderItem, bool) {
	if h.resolveConversation == nil {
		return sidebar.ChannelItem{}, core.ChannelFinderItem{}, false
	}
	if _, known := h.channelTypes[channelID]; known {
		return sidebar.ChannelItem{}, core.ChannelFinderItem{}, false
	}
	if time.Now().Before(h.lookupRetryAt[channelID]) {
		return sidebar.ChannelItem{}, core.ChannelFinderItem{}, false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	ch, err := h.resolveConversation(ctx, channelID)
	if err != nil {
		log.Printf("workspace %s: looking up the conversation of an incoming message: %v", h.workspaceID, err)
		// A refusal or a rate limit will not clear by the next message,
		// and retrying each one would cost a blocking request per message
		// on a busy channel. A network error or timeout may clear, and a
		// quick burst of messages can be the only retry it gets.
		var rateLimited *slack.RateLimitedError
		var refused slack.SlackErrorResponse
		var wait time.Duration
		switch {
		case errors.As(err, &rateLimited):
			wait = rateLimited.RetryAfter
		case errors.As(err, &refused):
			wait = discoveryRetryAfter
		}
		if wait > 0 {
			if h.lookupRetryAt == nil {
				h.lookupRetryAt = map[string]time.Time{}
			}
			h.lookupRetryAt[channelID] = time.Now().Add(wait)
		}
		return sidebar.ChannelItem{}, core.ChannelFinderItem{}, false
	}
	delete(h.lookupRetryAt, channelID)
	debuglog.WS("discovered conversation from message: team=%s channel=%s mpim=%v im=%v", h.workspaceID, ch.ID, ch.IsMpIM, ch.IsIM)
	return h.addConversation(*ch)
}

// discoverAndPublish runs the message-start discovery block for
// channelID: learn a conversation this session has never seen - a
// group DM another user created mid-session arrives only as messages,
// never as a conversation-opened event - and publish it to the sidebar
// and finder when it is new. OnMessage runs the same two steps inline
// (discovery early, the publish late, after the read-state write); the
// grid event gate calls this for a message frame it dropped, so the
// session that lost the delivery race still learns the conversation.
// The gate runs on the same serialized event-owner goroutine as every
// other handler callback, and the shared unread state the publish
// wants was already written by whichever session won the race.
func (h *rtmEventHandler) discoverAndPublish(channelID string) {
	discovered, discoveredFinder, isNew := h.discoverConversation(channelID)
	if isNew {
		h.publishConversation(discovered, discoveredFinder)
	}
}

func (h *rtmEventHandler) OnMessage(channelID, userID, ts, text, threadTS, subtype string, changed, edited bool, files []slack.File, blocks slack.Blocks, attachments []slack.Attachment, botID, username string) {
	// Bot messages (bot_message) carry no user, only a bot_id + username.
	// Key the row on core.BotAuthorID and resolve its avatar/name via bots.info,
	// mirroring the fetch path's messageAuthor (cmd/slk/users.go).
	authorID := h.messageAuthor(userID, botID, username)
	if h.wsCtx != nil {
		h.wsCtx.Subteams.Request(subteamIDsInMessage(text, blocks, attachments))
	}
	room := h.takeRoom(channelID, ts)
	// Synchronous, so the channel's row and type exist before the writes
	// below. The UI hears of it only after the unread write.
	discovered, discoveredFinder, isNew := h.discoverConversation(channelID)
	hidden := h.suppressed != nil && h.suppressed(channelID, authorID)
	// Cache every message to SQLite, regardless of active workspace.
	// Guard against nil db so handlers constructed in tests (without
	// real persistence) don't panic.
	if h.db != nil {
		// A change echo carries only content; caching it whole would
		// reset the reply count and subtype (see cacheChange). Nor is
		// it a new arrival, so it leaves the sync state alone: a
		// change of an old message in a channel reconnect marked
		// stale would make it look fresh, and the next open would
		// skip the fetch of what was missed.
		if changed {
			h.cacheChange(channelID, ts, text, threadTS, files, blocks, attachments, room)
			h.cacheEdited(channelID, ts, edited) // fork: history_edited_fork.go
		} else {
			synthetic := slack.Message{Msg: slack.Msg{
				Type:            "message",
				Timestamp:       ts,
				User:            userID,
				BotID:           botID,
				Username:        username,
				Text:            text,
				ThreadTimestamp: threadTS,
				SubType:         subtype,
				Files:           files,
				Blocks:          blocks,
				Attachments:     attachments,
			}}
			rawBytes, _ := json.Marshal(synthetic)
			rawBytes = slackclient.MergeRoom(rawBytes, room)
			keepErr := h.keepArrived(cache.Message{ // fork: rtm_handler_fork.go
				TS:          ts,
				ChannelID:   channelID,
				WorkspaceID: h.workspaceID,
				UserID:      authorID,
				Text:        text,
				ThreadTS:    threadTS,
				Subtype:     subtype,
				RawJSON:     string(rawBytes),
				CreatedAt:   time.Now().Unix(),
			})
			if err := h.keepSyncedOnArrival(channelID, keepErr); err != nil { // fork: rtm_handler_fork.go
				debuglog.Cache("OnMessage: SetChannelSyncedAt %s: %v", channelID, err)
			}
			// Advance the per-channel ts watermark used by reconnect
			// backfill. Slack delivers WS messages in order, so receipt
			// of a message with ts=X implies we have no missing messages
			// with ts <= X on this channel: that is exactly the
			// invariant latest_synced_ts encodes. AdvanceChannelLatestSyncedTS
			// is no-regress, so out-of-order replay (e.g., a delayed
			// duplicate after reconnect) won't move the cursor backward.
			if _, err := h.advanceLatestIfKept(channelID, ts, keepErr); err != nil { // fork: rtm_handler_fork.go
				debuglog.Cache("OnMessage: AdvanceChannelLatestSyncedTS %s ts=%s: %v", channelID, ts, err)
			}
		}
	}

	isThreadReply := threadTS != "" && threadTS != ts

	// Check if this message should trigger a desktop notification.
	// Do this before the active workspace check so inactive workspaces
	// can still trigger notifications. A change echo (an edit, an unfurl
	// arriving, a preview removed) re-delivers a message that already
	// had its chance to notify, so it never does. A join/leave notice is
	// never notification-worthy either -- Slack doesn't notify on them,
	// and an invitation join's text mentions the inviter, which would
	// otherwise false-positive OnMention for whoever did the inviting.
	//
	// Not unit-tested here: *notify.Notifier is a concrete type whose only
	// effect is an OS notification or a shell command, and OnMessage needs a
	// full handler (db, caches, program), so faking the gate is
	// disproportionate. The subtype list itself is pinned by the notice
	// tests in messages and slackclient.
	//
	// A suppressed author's message never notifies, mention or not.
	if !changed && !hidden && h.notifier != nil && h.notifyCfg.Enabled && !core.IsSystemNoticeSubtype(subtype) {
		isActiveWS := h.isActive != nil && h.isActive()
		activeChID := ""
		if h.activeChannelID != nil {
			activeChID = h.activeChannelID()
		}
		var isDND bool
		if h.wsCtx != nil {
			st := h.wsCtx.selfStatus.Snapshot()
			isDND = st.DNDEnabled && (st.DNDEndTS.IsZero() || time.Now().Before(st.DNDEndTS))
		}

		// Fork: shouldNotify (followed_threads_fork.go) looks the thread
		// up only when it alone decides.
		inSubscribedThread := false

		ctx := notify.NotifyContext{
			CurrentUserID:      h.currentUserID,
			ActiveChannelID:    activeChID,
			IsActiveWS:         isActiveWS,
			OnMention:          h.notifyCfg.OnMention,
			OnDM:               h.notifyCfg.OnDM,
			OnKeyword:          h.notifyCfg.OnKeyword,
			OnThreadReply:      h.notifyCfg.OnThreadReply,
			OnActiveChannel:    h.notifyCfg.OnActiveChannel,
			IsDND:              isDND,
			IsMuted:            h.wsCtx != nil && h.wsCtx.MuteStore != nil && h.wsCtx.MuteStore.IsMuted(channelID),
			InSubscribedThread: inSubscribedThread,
		}
		chType := h.channelTypes[channelID]
		// Pass the raw userID (not authorID): ShouldNotify's self-message
		// suppression keys on the human sender, and a bot message
		// (userID == "", authorID == botID) can never be "you" — so the
		// empty userID is intentional, not a bug to "fix" later.
		if h.shouldNotify(ctx, isThreadReply, channelID, threadTS, userID, text, chType) {
			senderName := authorID
			if resolved, ok := h.userNames.Get(authorID); ok {
				senderName = resolved
			} else if username != "" {
				senderName = username
			}
			chName := h.channelNames[channelID]
			title := h.workspaceName + ": #" + chName
			if chType == "dm" || chType == "group_dm" {
				title = h.workspaceName + ": " + senderName
			}
			var groupNames map[string]string
			if h.wsCtx != nil {
				groupNames = h.wsCtx.UserGroups()
			}
			body := senderName + ": " + notify.StripSlackMarkupWithUserGroups(text, h.userNames.Current(), groupNames)
			// One notification per message. On a grid an inactive
			// sibling's copy of the frame can reach this path first,
			// and the active socket's copy (never gated) reaches it
			// again; notifyOnce keeps the second one silent. Keyed by
			// (channel, ts), unique per message.
			if notifyOnce(channelID, ts) {
				go func() {
					if err := h.notifier.Notify(title, body); err != nil {
						debuglog.Notify("notification failed: %v", err)
					}
				}()
			}
		}
	}

	// Read-state: mark the channel has_unread=true for every eligible
	// message. Mirrors Slack's channel-unread semantics — non-broadcast
	// thread replies do not mark the parent channel unread (only
	// top-level messages and thread_broadcast subtypes do), and neither
	// your own sends nor edits of existing messages do (see the two
	// exclusions below).
	//
	// There is deliberately NO active-channel exemption here. Whether
	// the user can actually see the active channel depends on terminal
	// focus, which is only known on the UI goroutine. reduceNewMessage
	// owns that decision and clears this flag by marking read when the
	// terminal is focused; if the mark fails, or the terminal is
	// blurred, the flag correctly stands.
	//
	// This write runs for BOTH active and inactive workspaces; the
	// active/inactive split below only governs the UI dispatch path,
	// not durable read state.
	isBroadcast := subtype == "thread_broadcast"
	channelEligible := !isThreadReply || isBroadcast
	// Self-sends and change echoes are excluded because reduceNewMessage
	// returns BEFORE its read-state tail for both (reducer_send.go, the
	// Changed and IsSelfSent arms). Nothing on the UI side would ever
	// clear a flag set here, so it would stick until the next channel
	// entry — the dot would appear on the channel you just posted in.
	//
	// Your own message never makes a channel unread on Slack, whichever
	// client sent it, so the exclusion is global rather than scoped to
	// the active channel.
	//
	// The userID != "" guard is defensive, not load-bearing. A bot
	// message carries userID == "", so a bare equality would treat
	// every one of them as self-authored — and silently stop flagging
	// their channels — the moment h.currentUserID were empty. That
	// cannot happen today: currentUserID is assigned once in the
	// handler's struct literal (main.go:2076) from wctx.UserID and is
	// never reassigned, so no message can reach this handler before it
	// is populated. The adjacent notification path ships the unguarded
	// form (internal/notify/notifier.go:68) without incident, which
	// corroborates that. The guard is kept anyway because the failure
	// it prevents is silent, it costs one comparison, and it matches
	// App.isOwnMessage (internal/ui/app.go:3082).
	//
	// Keyed on the raw userID for the same reason the notification
	// block above is: "did I write this" is a question about the human
	// sender. authorID would behave identically today, since it only
	// diverges for bot messages and a B-prefixed bot ID cannot equal a
	// U-prefixed user ID — the choice is about intent, not a
	// behavioral difference.
	isSelfMessage := userID != "" && userID == h.currentUserID
	// changed is true only for message_changed (dispatchWebSocketEvent):
	// a re-delivery of a message the channel already accounted for.
	// Editing it, or an unfurl landing on it, does not make the channel
	// unread on Slack. It is not `edited`: an unfurl is a change nobody
	// edited, and would otherwise mark the channel unread again.
	//
	// A join/leave notice doesn't make the channel unread on Slack
	// either -- excluded here so the mention-badge check below (nested
	// in this same gate) inherits it for free, same as isSelfMessage.
	//
	// Nor does a suppressed author's message: the user asked not to
	// see it, so it must not draw them to the channel either.
	shouldMarkChannel := channelEligible && !isSelfMessage && !changed && !hidden && !core.IsSystemNoticeSubtype(subtype)
	if h.db != nil && shouldMarkChannel {
		h.noteUnreadRun(channelID, ts) // fork: rtm_handler_deleted_fork.go, ahead of the write it reads
		if err := h.db.UpdateChannelReadState(channelID, "", true); err != nil {
			log.Printf("Warning: failed to set has_unread for %s: %v", channelID, err)
		}
		// Mention badge: bump the count when this message mentions the
		// user. Deliberately nested inside the has_unread write's own
		// gate rather than repeating its conditions, so the dot and the
		// badge can never disagree about whether a message "arrived
		// unread". Everything shouldMarkChannel excludes -- thread
		// replies that are not broadcasts, self-authored messages, and
		// changes -- is excluded from the badge for free.
		//
		// That an edit cannot badge is inherited, not incidental: a
		// message_changed re-delivery does not make a channel unread on
		// Slack, so a mention added by editing an existing message
		// surfaces at the next client.counts refresh rather than
		// immediately. Consistency with the dot is worth more than
		// immediacy here.
		//
		// Conversation type decides what counts. Slack reports every
		// unread message in mention_count for ims and mpims, and only
		// @-mentions for channels; matching that split here keeps local
		// increments consistent with the server value that will later
		// overwrite them. That split is unverified against a live
		// capture — see UnreadInfo's doc in internal/slack/client.go.
		//
		// "app" belongs in the DM branch because it is not one of
		// Slack's conversation kinds: buildChannelItem invents it for an
		// is_im conversation whose peer is a bot, purely so the sidebar
		// can group Apps separately. Slack reports human DMs and app DMs
		// alike in the `ims` block, so omitting "app" here would badge
		// an app DM from the server at boot and then never increment it
		// live. See "Conversation types: Slack's three kinds vs slk's
		// five" in docs/superpowers/specs/2026-09-09-mention-badges-design.md.
		//
		// No self-author check here: isSelfMessage above already
		// excludes it from shouldMarkChannel, so a duplicate test would
		// be dead code that a future reader could "fix" in one place and
		// not the other. A bot message still reaches this line, since
		// isSelfMessage's userID != "" guard lets it through, and
		// mention.InText's empty-self guard makes the direct-mention
		// probe a no-op for it while still honouring @here/@channel.
		if messageMentionsSelf(h.channelTypes[channelID], text, h.currentUserID) {
			if err := h.db.CountChannelMention(channelID, ts); err != nil { // fork: channels_read_state_fork.go
				log.Printf("Warning: failed to increment mention count for %s: %v", channelID, err)
			}
		}
	}

	if isNew {
		// The sidebar's staleness filter reads read state when the row
		// arrives, and hides a never-opened DM that is not yet unread.
		h.publishConversation(discovered, discoveredFinder)
	}

	if h.isActive != nil && !h.isActive() {
		// Inactive workspace — durable read state is already settled
		// above (written, or deliberately skipped). Fire a
		// ReadStateChangedMsg so the workspace rail refreshes its dot
		// through railUnreadWorkspaces. The sidebar's Invalidate is
		// a no-op here because the active workspace's sidebar isn't
		// showing this channel anyway.
		switch {
		case shouldMarkChannel:
			debuglog.Cache("OnMessage: team=%s channel=%s ts=%s subtype=%q thread_ts=%s decision=inactive_workspace_persisted",
				h.workspaceID, channelID, ts, subtype, threadTS)
		case !channelEligible:
			debuglog.Cache("OnMessage: team=%s channel=%s ts=%s subtype=%q thread_ts=%s decision=skipped_thread_reply_inactive",
				h.workspaceID, channelID, ts, subtype, threadTS)
		default:
			debuglog.Cache("OnMessage: team=%s channel=%s ts=%s subtype=%q thread_ts=%s decision=skipped_self_or_change_inactive",
				h.workspaceID, channelID, ts, subtype, threadTS)
		}
		// One message, not one per grid sibling: the receiver ignores
		// WorkspaceID and refreshes every rail dot each time, so a
		// per-sibling fan-out from whichever session survived the
		// dedupe would just repeat the same refresh N times.
		if h.program != nil {
			h.program.Send(ui.ReadStateChangedMsg{
				WorkspaceID: h.workspaceID,
				ChannelID:   channelID,
			})
		}
		if isThreadReply {
			h.dispatchBackgroundThreadReply(channelID, authorID, userID, botID, username, ts, text, threadTS, subtype, edited, files, blocks, attachments, room) // fork: rtm_handler_fork.go
		}
		return
	}

	item := h.messageItemFromEvent(authorID, userID, username, ts, text, threadTS, subtype, edited, files, blocks, attachments)
	item.BotID = botID
	var request func(string)
	if h.wsCtx != nil && h.wsCtx.UserResolver != nil {
		request = h.wsCtx.UserResolver.Request
	}
	fill := newUserNameFill(h.userNames) // fork: users_fork.go
	item.HuddleRoom = resolveHuddleUsers(core.ParseHuddleRoom(room), fill, h.db, request)
	fill.apply()
	debuglog.Cache("OnMessage: team=%s channel=%s ts=%s subtype=%q thread_ts=%s decision=dispatched_to_app",
		h.workspaceID, channelID, ts, subtype, threadTS)
	if h.program != nil {
		h.program.Send(ui.NewMessageMsg{TeamID: h.workspaceID, ChannelID: channelID, Message: item, Changed: changed})
		// Off a grid the active arm sends no ReadStateChangedMsg of
		// its own (the NewMessageMsg path owns the visible update), but
		// on a grid this may be the only handler whose copy of the
		// frame survived the dedupe, so the rail dots refresh from
		// here - once, for the same reason as the inactive arm above.
		if onGrid := h.gridSiblings != nil && len(h.gridSiblings()) > 1; onGrid {
			h.program.Send(ui.ReadStateChangedMsg{
				WorkspaceID: h.workspaceID,
				ChannelID:   channelID,
			})
		}
	}
}

// cacheChange writes a message_changed echo (an edit, an unfurl
// landing, a preview removed) to the cache. What reaches OnMessage of
// it is partial: no reply count, and the dispatcher passes no subtype. So it
// changes only the content of the cached row (ApplyMessageChange) and
// keeps the reply count of a thread parent and the subtype of a
// broadcast, which a reload from cache reads back. The echo's thread_ts
// only fills a row that has none.
//
// A change for a message the cache does not hold is not written: the
// next fetch that reaches it caches the whole message.
func (h *rtmEventHandler) cacheChange(channelID, ts, text, threadTS string, files []slack.File, blocks slack.Blocks, attachments []slack.Attachment, room json.RawMessage) {
	change := cache.MessageChange{Text: text, ThreadTS: threadTS, Room: room}
	if len(files) > 0 {
		change.Files, _ = json.Marshal(files)
	}
	if len(blocks.BlockSet) > 0 {
		change.Blocks, _ = json.Marshal(blocks)
	}
	if len(attachments) > 0 {
		change.Attachments, _ = json.Marshal(attachments)
	}
	found, err := h.db.ApplyMessageChange(channelID, ts, change)
	switch {
	case err != nil:
		debuglog.Cache("OnMessage: team=%s channel=%s ts=%s change not cached: %v", h.workspaceID, channelID, ts, err)
	case !found:
		debuglog.Cache("OnMessage: team=%s channel=%s ts=%s change for no live cached row, not cached", h.workspaceID, channelID, ts)
	}
}

// messageAuthor returns the ID a WebSocket message is attributed to. A
// bot message carries no user, only a bot_id and username: it is keyed
// on core.BotAuthorID and its avatar/name resolved via bots.info, mirroring
// the fetch-path messageAuthor helper.
func (h *rtmEventHandler) messageAuthor(userID, botID, username string) string {
	if userID != "" || botID == "" {
		return userID
	}
	if h.wsCtx != nil && h.wsCtx.UserResolver != nil {
		h.wsCtx.UserResolver.RequestBot(botID, username)
	}
	return core.BotAuthorID(botID, username)
}

// messageItemFromEvent builds the UI's MessageItem for a message that
// arrived over the WebSocket: resolves the author's display name
// (requesting it when unknown; a bot's username stands in until
// bots.info answers) and converts files, blocks and legacy attachments.
// Shared by OnMessage and OnEphemeralMessage.
func (h *rtmEventHandler) messageItemFromEvent(authorID, userID, username, ts, text, threadTS, subtype string, edited bool, files []slack.File, blocks slack.Blocks, attachments []slack.Attachment) messages.MessageItem {
	userName, ok := resolveUserCached(authorID, h.userNames, h.db)
	if !ok {
		userName = authorID
		if userID != "" {
			if h.wsCtx != nil && h.wsCtx.UserResolver != nil {
				h.wsCtx.UserResolver.Request(userID)
			}
		} else if username != "" {
			userName = username
		}
	} else if userID != "" && h.wsCtx != nil && h.wsCtx.UserResolver != nil {
		h.wsCtx.UserResolver.CheckFresh(userID)
	}
	item := messages.MessageItem{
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
	}
	var resolver *userResolver
	var channels *channelResolver
	if h.wsCtx != nil {
		resolver = h.wsCtx.UserResolver
		channels = h.wsCtx.ChannelResolver
	}
	fill := newUserNameFill(h.userNames) // fork: users_fork.go
	resolveMessageMentions(item, fill, h.db, resolver, channels)
	fill.apply()
	return item
}

// OnEphemeralMessage handles a message only the current user can see:
// Slackbot's "not in this channel" notice, an app's slash-command
// reply. Slack never returns these from history, so nothing durable is
// touched -- no cache row, no sync watermark, no unread or mention
// write, no conversation discovery, no notification. It goes to the UI
// only, tagged with its workspace: the UI keeps a background
// workspace's ephemerals for the session too (fork: ephemeral_fork.go).
func (h *rtmEventHandler) OnEphemeralMessage(m slackclient.EphemeralMessage) {
	authorID := h.messageAuthor(m.UserID, m.BotID, m.Username)
	item := h.messageItemFromEvent(authorID, m.UserID, m.Username, m.TS, m.Text, m.ThreadTS, m.Subtype, false, nil, m.Blocks, m.Attachments)
	applyActionIDs(item.LegacyAttachments, m.ActionIDs)
	item.Ephemeral = true
	item.BotID = m.BotID
	debuglog.Cache("OnEphemeralMessage: team=%s channel=%s ts=%s thread_ts=%s decision=dispatched_to_app",
		h.workspaceID, m.ChannelID, m.TS, m.ThreadTS)
	if h.program != nil {
		h.program.Send(ui.NewMessageMsg{TeamID: h.workspaceID, ChannelID: m.ChannelID, Message: item})
	}
}

func (h *rtmEventHandler) OnMessageDeleted(channelID, ts string) {
	if err := h.db.DeleteMessage(channelID, ts); err != nil {
		log.Printf("Warning: failed to soft-delete cached message %s/%s: %v", channelID, ts, err)
	}
	h.uncountDeleted(channelID, ts) // fork: rtm_handler_deleted_fork.go
	// Dispatched for every workspace, tagged (contract:
	// ui.NewMessageMsg.TeamID): a deletion in a background workspace
	// must retract from thread-scoped consumers what the tagged reply
	// dispatch delivered. Deletions are rare, so none of OnMessage's
	// background-volume narrowing applies.
	h.program.Send(ui.WSMessageDeletedMsg{TeamID: h.workspaceID, ChannelID: channelID, TS: ts})
}

func (h *rtmEventHandler) OnReactionAdded(channelID, ts, userID, emojiName string) {
	// Update cache regardless of active state
	h.cacheReaction(channelID, ts, userID, emojiName, false) // fork: rtm_handler_fork.go

	// Tagged like NewMessageMsg: the reducer skips background-team pane
	// updates itself, and the tracked agent thread's ack hook runs ahead
	// of that skip, so a background workspace sends bots' reactions.
	if !h.reactionReachesUI(userID) { // fork: herdr_wiring.go
		return
	}
	h.program.Send(ui.ReactionAddedMsg{
		TeamID:    h.workspaceID,
		ChannelID: channelID,
		MessageTS: ts,
		UserID:    userID,
		Emoji:     emojiName,
	})
}

func (h *rtmEventHandler) OnReactionRemoved(channelID, ts, userID, emojiName string) {
	// Update cache regardless of active state
	h.cacheReaction(channelID, ts, userID, emojiName, true) // fork: rtm_handler_fork.go

	if !h.reactionReachesUI(userID) { // fork: herdr_wiring.go
		return
	}
	h.program.Send(ui.ReactionRemovedMsg{
		TeamID:    h.workspaceID,
		ChannelID: channelID,
		MessageTS: ts,
		UserID:    userID,
		Emoji:     emojiName,
	})
}

func (h *rtmEventHandler) OnUserTyping(channelID, userID string) {
	if h.program == nil {
		return
	}
	h.program.Send(ui.UserTypingMsg{
		ChannelID:   channelID,
		UserID:      userID,
		WorkspaceID: h.workspaceID,
	})
}

func (h *rtmEventHandler) OnAssistantStatus(s slackclient.AssistantStatus) {
	// The status names the app; one slk has not seen yet is fetched,
	// as an unknown message author is, so it does not stay a raw ID.
	if s.Status != "" {
		if _, ok := resolveUserCached(s.BotUserID, h.userNames, h.db); !ok && h.wsCtx != nil && h.wsCtx.UserResolver != nil {
			h.wsCtx.UserResolver.Request(s.BotUserID)
		}
	}
	h.sendAssistantStatus(s) // fork: rtm_handler_fork.go, the tracked agent thread's turn
	if h.program == nil {
		return
	}
	h.program.Send(ui.BotStatusMsg{
		WorkspaceID: h.workspaceID,
		ChannelID:   s.ChannelID,
		ThreadTS:    s.ThreadTS,
		BotUserID:   s.BotUserID,
		Status:      s.Status,
	})
}
