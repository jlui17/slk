package main

import (
	"encoding/json"
	"time"

	"github.com/gammons/slk/internal/bootstrap"
	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/slack-go/slack"
)

// persistBootstrapHistory writes the opened channel's bootstrap-fetched
// history into the message cache and stamps the channel synced, so the
// channel-open tier dispatch renders it as fresh instead of refetching
// the history bootstrap.Run just fetched. Success means the server sent
// messages or confirmed cached ones unchanged (the incremental history
// fallback); empty on both means the load failed — nothing is stamped
// and the UI falls back to its own fetch. Nor is it stamped when the
// cache did not keep the messages (stampSyncedIfKept).
//
// RawJSON keeps the server's original bytes rather than a re-encoded
// slack.Message, so the cached render loses nothing slack-go doesn't
// model.
func persistBootstrapHistory(db *cache.DB, teamID string, res *bootstrap.Result) {
	if res == nil || res.OpenedChannelID == "" {
		return
	}
	if len(res.Messages) == 0 && len(res.UnchangedTS) == 0 {
		return
	}
	now := time.Now().Unix()
	batch := make([]cache.Message, 0, len(res.Messages))
	for _, raw := range res.Messages {
		var m slack.Message
		if err := json.Unmarshal(raw, &m); err != nil {
			debuglog.Cache("persistBootstrapHistory: channel=%s decode: %v", res.OpenedChannelID, err)
			continue
		}
		if m.Timestamp == "" {
			continue
		}
		authorID := m.User
		if authorID == "" {
			authorID = core.BotAuthorID(m.BotID, m.Username)
		}
		batch = append(batch, cache.Message{
			TS:          m.Timestamp,
			ChannelID:   res.OpenedChannelID,
			WorkspaceID: teamID,
			UserID:      authorID,
			Text:        m.Text,
			ThreadTS:    m.ThreadTimestamp,
			ReplyCount:  m.ReplyCount,
			Subtype:     m.SubType,
			RawJSON:     string(raw),
			CreatedAt:   now,
		})
		for _, r := range m.Reactions {
			_ = db.UpsertReaction(m.Timestamp, res.OpenedChannelID, r.Name, r.Users, r.Count)
		}
	}
	if err := stampSyncedIfKept(db, res.OpenedChannelID, now, keepFetched(db, res.OpenedChannelID, batch)); err != nil { // history_fork.go
		debuglog.Cache("persistBootstrapHistory: SetChannelSyncedAt %s: %v", res.OpenedChannelID, err)
	}
}
