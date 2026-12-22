package main

import (
	"errors"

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
