package main

import (
	"testing"

	"github.com/gammons/slk/internal/cache"
)

// Two messages from one bot_id posted under two usernames have two author
// IDs (core.BotAuthorID). Agent-thread detection must see both as the
// bot: the first sender's users row exists, the second's does not yet
// (bots.info has not answered), and a human user stays a human.
func TestAgentUserInfoSeesEveryBotSender(t *testing.T) {
	db := newCacheForTest(t)
	if err := db.UpsertUser(cache.User{ID: "B1/Claude", WorkspaceID: "T1", Name: "Claude", DisplayName: "Claude", IsBot: true}); err != nil {
		t.Fatal(err)
	}
	if err := db.UpsertUser(cache.User{ID: "U1", WorkspaceID: "T1", Name: "alice", DisplayName: "Alice"}); err != nil {
		t.Fatal(err)
	}
	info := agentUserInfo(db)
	for id, wantName := range map[string]string{"B1/Claude": "Claude", "B1/Claude (review)": "Claude (review)"} {
		name, isBot, ok := info(id)
		if !ok || !isBot || name != wantName {
			t.Errorf("userInfo(%q) = (%q, %v, %v); want (%q, bot, known)", id, name, isBot, ok, wantName)
		}
	}
	if _, isBot, ok := info("U1"); !ok || isBot {
		t.Errorf("userInfo(U1) = bot %v known %v; want a known human", isBot, ok)
	}
	if _, _, ok := info("U404"); ok {
		t.Error("userInfo(U404) reported an uncached user as known")
	}
}
