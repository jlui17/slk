package main

import (
	"errors"
	"log"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/avatar"
	"github.com/gammons/slk/internal/cache"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/usernames"
)

// fetchThreadReplies is fetchThreadRepliesErr (history.go) without the
// error, under the name and signature upstream gives the fetch: upstream's
// tests call it, and stay as upstream has them.
func fetchThreadReplies(client *slackclient.Client, channelID, threadTS string, db *cache.DB, userNames *usernames.Store, tsFormat string, avatarCache *avatar.Cache, router *workspaceRouter) []messages.MessageItem {
	replies, _ := fetchThreadRepliesErr(client, channelID, threadTS, db, userNames, tsFormat, avatarCache, router)
	return replies
}

// threadGone says whether err, a thread fetch's, is Slack answering that
// it has no such thread: its first message was deleted. Any other
// failure (the network, a rate limit) says nothing about the thread.
func threadGone(err error) bool {
	var refused slack.SlackErrorResponse
	return errors.As(err, &refused) && refused.Err == "thread_not_found"
}

// keepFetched writes batch, the messages a fetch of channelID got from
// Slack, to the cache, and answers what the cache answered. A write
// the cache refused is logged here, once; the fetch's marks on the
// channel (stampSyncedIfKept, noteFetchedLatestIfKept) read the answer
// and are not made. The fetched messages are drawn either way.
func keepFetched(db *cache.DB, channelID string, batch []cache.Message) error {
	err := db.UpsertMessages(batch)
	if err != nil {
		log.Printf("warning: the cache did not keep the messages fetched for %s, which this fetch does not mark synced: %v", channelID, err)
	}
	return err
}

// stampSyncedIfKept stamps channelID synced at the Unix time at, when
// keepErr, what keepFetched answered for the channel's fetched
// messages, is nil. A channel stamped synced is drawn from the cache
// with no fetch while the stamp is fresh, by every slk on the cache:
// stamped with its messages not kept, it drew "No messages yet" and
// asked Slack nothing. Left unstamped, its next open fetches.
func stampSyncedIfKept(db *cache.DB, channelID string, at int64, keepErr error) error {
	if keepErr != nil {
		return nil
	}
	return db.SetChannelSyncedAt(channelID, at)
}

// noteFetchedLatestIfKept is noteFetchedLatest (history.go) when
// keepErr, what keepFetched answered for the fetch's messages, is nil:
// latest_synced_ts says the cache has every message up to it, which a
// fetch the cache did not keep cannot say.
func noteFetchedLatestIfKept(db *cache.DB, channelID, latest string, keepErr error) {
	if keepErr == nil {
		noteFetchedLatest(db, channelID, latest)
	}
}
