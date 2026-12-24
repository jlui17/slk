package main

import (
	"context"
	"errors"
	"time"
)

// nameAtSlackWait is how long nameAtSlack waits for Slack. The reader's
// click waits on it with a line that says so, and an answer counts as
// that click's own for 10 s (pageCauseLasts in internal/ui): the wait
// ends inside that, with Slack's name or with why there is none.
const nameAtSlackWait = 8 * time.Second

// nameAtSlack is what Slack calls channel channelID, asked now, for a
// mention the reader acted on (ui.SetChannelNameAtSlack): the name the
// resolver already holds, or one conversations.info, whose name it then
// holds and tells the UI as resolve does. A channel Slack does not show,
// or a conversation that is no channel, is an error.
//
// It is apart from Request, which asks in the background for a mention
// with no label as messages load: this one answers its caller, asks once
// each time it is called, and neither reads nor writes Request's wait
// after a failure. Nothing is written to the cache.
func (r *channelResolver) nameAtSlack(ctx context.Context, channelID string) (string, error) {
	if r == nil || r.lookup == nil {
		return "", errors.New("slk cannot ask Slack for a channel's name here")
	}
	if name, ok := r.names.Get(channelID); ok && name != "" {
		return name, nil
	}
	ctx, cancel := context.WithTimeout(ctx, nameAtSlackWait)
	defer cancel()
	ch, err := r.lookup(ctx, channelID)
	if err != nil {
		return "", err
	}
	// resolve's test of what Slack answered.
	if ch == nil || ch.ID != channelID || ch.Name == "" || ch.IsIM || ch.IsMpIM || !(ch.IsChannel || ch.IsGroup || ch.IsPrivate) {
		return "", errors.New("Slack's answer names no channel")
	}
	r.names.Set(channelID, ch.Name)
	return ch.Name, nil
}

// channelNameAtSlack is nameAtSlack for the workspace the mention is in.
func channelNameAtSlack(ctx context.Context, router *workspaceRouter) func(teamID, channelID string) (string, error) {
	return func(teamID, channelID string) (string, error) {
		wctx := router.ByID(teamID)
		if wctx == nil {
			return "", errors.New("slk is not signed in to that workspace")
		}
		return wctx.ChannelResolver.nameAtSlack(ctx, channelID)
	}
}
