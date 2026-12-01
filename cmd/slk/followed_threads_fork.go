package main

import (
	"context"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/notify"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/slack-go/slack"
)

// followedThreadLookup answers "does the user follow this thread" for a
// thread thread_subscriptions holds no row for, by asking Slack once per
// thread: the root conversations.replies returns carries Slack's
// subscribed flag for the user. A reply event carries no such flag, and
// the table holds only the threads Slack told slk about (the fork has
// no boot sweep, see docs/fork.md "Threads load on demand").
type followedThreadLookup struct {
	// root fetches a thread's root message.
	root func(ctx context.Context, channelID, threadTS string) (*slack.Message, error)
	// answers holds each looked-up thread's answer for the session,
	// keyed channel/thread_ts. Event goroutine only, like the handler's
	// other maps.
	answers map[string]bool
}

func newFollowedThreadLookup(client *slackclient.Client) followedThreadLookup {
	return followedThreadLookup{root: func(ctx context.Context, channelID, threadTS string) (*slack.Message, error) {
		return client.GetReplyAt(ctx, channelID, threadTS, threadTS)
	}}
}

// shouldNotify is notify.ShouldNotify with ctx.InSubscribedThread
// filled in only when it alone decides: a message another trigger
// notifies for, or that a check needing no network rules out (the
// option off, the user's own message, DND, a muted conversation, the
// channel on screen), never costs the thread lookup. ShouldNotify
// stays upstream's.
func (h *rtmEventHandler) shouldNotify(ctx notify.NotifyContext, threadReply bool, channelID, threadTS, userID, text, chType string) bool {
	if notify.ShouldNotify(ctx, channelID, userID, text, chType) {
		return true
	}
	if !ctx.OnThreadReply || !threadReply || h.db == nil {
		return false
	}
	ctx.InSubscribedThread = true
	if !notify.ShouldNotify(ctx, channelID, userID, text, chType) {
		return false
	}
	return h.inFollowedThread(channelID, threadTS)
}

// inFollowedThread reports whether the thread threadTS of channelID is
// one the user follows, for notify.on_thread_reply.
// thread_subscriptions answers when it has a row, since
// thread_subscribed, thread_unsubscribed and thread_marked keep it
// current; else Slack is asked once per thread, and a followed thread's
// cursor is written to the table, as every replies root's is.
func (h *rtmEventHandler) inFollowedThread(channelID, threadTS string) bool {
	active, known, err := h.db.ThreadSubscriptionState(h.workspaceID, channelID, threadTS)
	if err != nil {
		debuglog.Cache("OnMessage: ThreadSubscriptionState %s/%s: %v", channelID, threadTS, err)
	}
	if known {
		return active
	}
	l := &h.followedThreads
	key := channelID + "/" + threadTS
	if followed, ok := l.answers[key]; ok {
		return followed
	}
	if l.root == nil {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), eventFetchTimeout)
	defer cancel()
	root, err := l.root(ctx, channelID, threadTS)
	if err != nil {
		// Not remembered: the next reply asks again.
		debuglog.Cache("OnMessage: thread root %s/%s for on_thread_reply: %v", channelID, threadTS, err)
		return false
	}
	followed := root != nil && root.Subscribed
	if followed {
		recordThreadCursor(h.db, h.workspaceID, channelID, *root)
	}
	if l.answers == nil {
		l.answers = map[string]bool{}
	}
	l.answers[key] = followed
	return followed
}
