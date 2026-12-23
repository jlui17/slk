package main

import (
	"database/sql"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/cache"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/usernames"
)

// An ephemeral reaches the UI flagged, named by its bot, and leaves
// SQLite as it was: no message row, no latest_synced_ts, no unread. The
// same message delivered as an ordinary one writes all three, which is
// what the assertions would catch.
func TestOnEphemeralMessage_DispatchesWithoutPersisting(t *testing.T) {
	db := newTestDB(t)
	seedBootChannel(t, db, "C1")
	sender := &captureSender{}
	h := &rtmEventHandler{
		program:      sender,
		workspaceID:  "T1",
		db:           db,
		userNames:    usernames.FromMap(nil),
		isActive:     func() bool { return true },
		channelTypes: map[string]string{"C1": "channel"},
	}
	persisted := func() (row bool, latest string, unread bool) {
		_, err := db.GetMessage("C1", "1787400000.000200")
		rs, _ := db.GetChannelReadState("C1")
		return err == nil, db.GetChannelLatestSyncedTS("C1"), rs.HasUnread
	}

	h.OnEphemeralMessage(slackclient.EphemeralMessage{ChannelID: "C1", BotID: "B1", Username: "Colony", TS: "1787400000.000200", ThreadTS: "1787300000.000100", Subtype: "bot_message", Text: "Your annotation was sent."})

	if row, latest, unread := persisted(); row || latest != "" || unread {
		t.Errorf("ephemeral persisted: message row %v, latest_synced_ts %q, has_unread %v", row, latest, unread)
	}
	msgs := sentOfType[ui.NewMessageMsg](sender)
	if len(msgs) != 1 {
		t.Fatalf("want 1 NewMessageMsg, got %d", len(msgs))
	}
	m := msgs[0]
	if !m.Message.Ephemeral || m.TeamID != "T1" || m.ChannelID != "C1" || m.Message.ThreadTS != "1787300000.000100" || m.Message.UserName != "Colony" {
		t.Errorf("NewMessageMsg = %+v, want an ephemeral reply in C1 by Colony", m)
	}

	h.OnMessage("C1", "", "1787400000.000200", "Your annotation was sent.", "", "bot_message", false, false, nil, slack.Blocks{}, nil, "B1", "Colony")
	if row, latest, unread := persisted(); !row || latest == "" || !unread {
		t.Errorf("control: OnMessage wrote message row %v, latest_synced_ts %q, has_unread %v; want all three", row, latest, unread)
	}
}

// A background workspace's reactions reach the UI only for the tracked
// agent thread's ack, which only a bot gives; each one sent costs a full
// Update and View. The active workspace's reach it whoever reacts.
func TestReactionsReachUIFromBackgroundWorkspaceOnlyForBots(t *testing.T) {
	for _, tc := range []struct {
		name     string
		active   bool
		wantFrom []string
	}{
		{name: "background", active: false, wantFrom: []string{"UBOT"}},
		{name: "active", active: true, wantFrom: []string{"UHUMAN", "UBOT"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := newTestDB(t)
			for _, u := range []cache.User{{ID: "UBOT", WorkspaceID: "T1", Name: "claude", IsBot: true}, {ID: "UHUMAN", WorkspaceID: "T1", Name: "justin"}} {
				if err := db.UpsertUser(u); err != nil {
					t.Fatal(err)
				}
			}
			sender := &captureSender{}
			active := tc.active
			h := &rtmEventHandler{program: sender, workspaceID: "T1", db: db, isActive: func() bool { return active }}

			for _, user := range []string{"UHUMAN", "UBOT"} {
				h.OnReactionAdded("C1", "1.0", user, "eyes")
				h.OnReactionRemoved("C1", "1.0", user, "eyes")
			}

			var added, removed []string
			for _, m := range sentOfType[ui.ReactionAddedMsg](sender) {
				added = append(added, m.UserID)
			}
			for _, m := range sentOfType[ui.ReactionRemovedMsg](sender) {
				removed = append(removed, m.UserID)
			}
			if !slices.Equal(added, tc.wantFrom) || !slices.Equal(removed, tc.wantFrom) {
				t.Errorf("reactions sent to the UI from added %v, removed %v; want %v for both", added, removed, tc.wantFrom)
			}
		})
	}
}

// Every slk running on the machine shares one cache and gets every
// reaction event, so the cache sees each event once per slk. The bot's
// ack (:eyes: added on start, removed when done, added again) must still
// leave one entry for the bot, as Slack shows: "eyes ×1".
func TestOnReaction_CacheCountsEachUserOnce(t *testing.T) {
	const ch, ts, bot = "C1", "1.0", "UBOT"
	db := newTestDB(t)
	panes := []*rtmEventHandler{
		{program: &captureSender{}, workspaceID: "T1", db: db},
		{program: &captureSender{}, workspaceID: "T1", db: db},
	}
	added := func() {
		for _, h := range panes {
			h.OnReactionAdded(ch, ts, bot, "eyes")
		}
	}
	removed := func() {
		for _, h := range panes {
			h.OnReactionRemoved(ch, ts, bot, "eyes")
		}
	}
	wantEyes := func(step string, users []string, count int) {
		t.Helper()
		rows, err := db.GetReactions(ts, ch)
		if err != nil {
			t.Fatalf("GetReactions: %v", err)
		}
		if len(users) == 0 {
			if len(rows) != 0 {
				t.Fatalf("after %s: cached %+v, want no reaction", step, rows)
			}
			return
		}
		if len(rows) != 1 || !slices.Equal(rows[0].UserIDs, users) || rows[0].Count != count {
			t.Fatalf("after %s: cached %+v, want eyes %v ×%d", step, rows, users, count)
		}
	}

	added()
	wantEyes("add", []string{bot}, 1)
	removed()
	wantEyes("add, remove", nil, 0)
	added()
	removed()
	added()
	panes[0].OnReactionAdded(ch, ts, bot, "eyes") // a duplicate delivery
	wantEyes("add, remove, add, remove, add, add", []string{bot}, 1)

	// A row an earlier build stored once per slk mends on the next event.
	if err := db.UpsertReaction(ts, ch, "eyes", []string{bot, bot, bot, "U2"}, 4); err != nil {
		t.Fatalf("UpsertReaction: %v", err)
	}
	added()
	wantEyes("add over a row stored once per slk", []string{bot, "U2"}, 2)
	removed()
	wantEyes("remove", []string{"U2"}, 1)
}

// Slack lists only some of a busy reaction's users, with the count of
// them all. Every slk on the machine shares the cache and gets every
// reaction event, so one removal reaches the cache once per slk, and it
// must take one off the count, whether or not the list names the user;
// an add by a user the list does not name must add one.
func TestOnReaction_TruncatedListCountsEachEventOnceHoweverManySlks(t *testing.T) {
	const ch, ts = "C1", "1.0"
	path := filepath.Join(t.TempDir(), "cache.db")
	var db *cache.DB
	var slks []*rtmEventHandler
	for range 3 {
		h, err := cache.New(path)
		if err != nil {
			t.Fatalf("cache.New: %v", err)
		}
		t.Cleanup(func() { h.Close() })
		db = h
		slks = append(slks, &rtmEventHandler{program: &captureSender{}, workspaceID: "T1", db: h})
	}
	if err := db.UpsertReaction(ts, ch, "fire", []string{"U0BEN", "U0CLEO"}, 30); err != nil {
		t.Fatalf("UpsertReaction: %v", err)
	}
	event := func(removed bool, user string) {
		for _, h := range slks {
			if removed {
				h.OnReactionRemoved(ch, ts, user, "fire")
			} else {
				h.OnReactionAdded(ch, ts, user, "fire")
			}
		}
	}
	wantFire := func(step string, users []string, count int) {
		t.Helper()
		rows, err := db.GetReactions(ts, ch)
		if err != nil {
			t.Fatalf("GetReactions: %v", err)
		}
		if len(rows) != 1 || !slices.Equal(rows[0].UserIDs, users) || rows[0].Count != count {
			t.Errorf("after %s, each event delivered to 3 slks: cached %+v, want fire %v ×%d", step, rows, users, count)
		}
	}

	event(true, "U0DAN")
	wantFire("one reaction_removed from a user the list does not name", []string{"U0BEN", "U0CLEO"}, 29)
	event(true, "U0FAY")
	wantFire("a second user's reaction_removed", []string{"U0BEN", "U0CLEO"}, 28)
	event(false, "U0EVE")
	wantFire("one reaction_added from a user the list does not name", []string{"U0BEN", "U0CLEO", "U0EVE"}, 29)
	event(true, "U0BEN")
	wantFire("one reaction_removed from a user the list names", []string{"U0CLEO", "U0EVE"}, 28)
	event(false, "U0DAN")
	event(true, "U0DAN")
	wantFire("the first user's add and second removal", []string{"U0CLEO", "U0EVE"}, 28)
}

// Several slks apply their copies of the same removals at the same
// moment, each from its own goroutine: 200 removals by 200 users the
// list does not name take 200 off, in every round. A slk that read the
// count before another slk's write must not write it back over it.
func TestOnReaction_SlksAtOnceTakeOneOffPerRemoval(t *testing.T) {
	const ch, ts, slks, removals, start = "C1", "1.0", 3, 200, 1000
	for round := range 5 {
		path := filepath.Join(t.TempDir(), "cache.db")
		var db *cache.DB
		var handlers []*rtmEventHandler
		for range slks {
			h, err := cache.New(path)
			if err != nil {
				t.Fatalf("cache.New: %v", err)
			}
			t.Cleanup(func() { h.Close() })
			db = h
			handlers = append(handlers, &rtmEventHandler{program: &captureSender{}, workspaceID: "T1", db: h})
		}
		if err := db.UpsertReaction(ts, ch, "fire", []string{"U0BEN", "U0CLEO"}, start); err != nil {
			t.Fatalf("UpsertReaction: %v", err)
		}
		var wg sync.WaitGroup
		for _, h := range handlers {
			wg.Go(func() {
				for i := range removals {
					h.OnReactionRemoved(ch, ts, fmt.Sprintf("U%04d", i), "fire")
				}
			})
		}
		wg.Wait()
		rows, err := db.GetReactions(ts, ch)
		if err != nil {
			t.Fatalf("GetReactions: %v", err)
		}
		if len(rows) != 1 || rows[0].Count != start-removals {
			t.Errorf("round %d: %d removals by users the list does not name, applied by %d slks at once to fire ×%d: cached %+v, want ×%d", round, removals, slks, start, rows, start-removals)
		}
	}
}

// A slk that stops after it recorded a removal and before it wrote the
// count must leave the removal for the next slk to count. The first
// slk's write of the count fails here, as a stop would have it.
func TestOnReaction_ARemovalWhoseCountWriteFailedIsCountedByTheNextSlk(t *testing.T) {
	const ch, ts = "C1", "1.0"
	path := filepath.Join(t.TempDir(), "cache.db")
	var handlers []*rtmEventHandler
	for range 2 {
		h, err := cache.New(path)
		if err != nil {
			t.Fatalf("cache.New: %v", err)
		}
		t.Cleanup(func() { h.Close() })
		handlers = append(handlers, &rtmEventHandler{program: &captureSender{}, workspaceID: "T1", db: h})
	}
	if err := handlers[0].db.UpsertReaction(ts, ch, "fire", []string{"U0BEN", "U0CLEO"}, 30); err != nil {
		t.Fatalf("UpsertReaction: %v", err)
	}
	raw, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	if _, err := raw.Exec(`CREATE TRIGGER count_write_fails BEFORE UPDATE ON reactions BEGIN SELECT RAISE(ABORT, 'the slk stopped'); END`); err != nil {
		t.Fatal(err)
	}
	handlers[0].OnReactionRemoved(ch, ts, "U0DAN", "fire")
	if _, err := raw.Exec(`DROP TRIGGER count_write_fails`); err != nil {
		t.Fatal(err)
	}
	handlers[1].OnReactionRemoved(ch, ts, "U0DAN", "fire")

	rows, err := handlers[1].db.GetReactions(ts, ch)
	if err != nil {
		t.Fatalf("GetReactions: %v", err)
	}
	if len(rows) != 1 || rows[0].Count != 29 {
		t.Errorf("one removal, taken by a slk whose write of the count failed and then by a second slk: cached %+v, want fire ×29", rows)
	}
}

// panesReactionRule is the panes' rule (messages.ApplyReaction) on one
// stored reaction, as cacheReaction applied it before the cache had a
// rule of its own: repeats of a user cut back to one entry first, and
// on a grid a removal by a user the list does not name left alone.
func panesReactionRule(found bool, stored []string, count int, user string, remove, onGrid bool) (bool, []string, int) {
	var msg messages.MessageItem
	if found {
		var users []string
		for _, id := range stored {
			users = messages.AppendUserID(users, id)
		}
		msg.Reactions = []messages.ReactionItem{{Emoji: "fire", Count: count - (len(stored) - len(users)), UserIDs: users}}
		if remove && !slices.Contains(users, user) && onGrid {
			return found, stored, count
		}
	}
	messages.ApplyReaction(&msg, "fire", user, "", remove)
	if len(msg.Reactions) == 0 {
		return false, nil, 0
	}
	return true, msg.Reactions[0].UserIDs, msg.Reactions[0].Count
}

// The reaction rule exists twice: the panes' (messages.ApplyReaction,
// upstream's) and the cache's (cache.ApplyReactionEvent, which applies
// it inside its transaction). They must give the same row for the same
// event, so a change to one that the other lacks fails here. Every
// event (an add or a removal, by a user of the list or by another, on a
// grid or not) is applied to every row a build can store: no row, or a
// list of up to three entries over three names, repeats included, with
// a count of at least one and at least the entries.
func TestApplyReactionEvent_TheCachesRuleEqualsThePanes(t *testing.T) {
	db, err := cache.New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatalf("cache.New: %v", err)
	}
	defer db.Close()
	var lists [][]string
	var build func(list []string)
	build = func(list []string) {
		lists = append(lists, slices.Clone(list))
		if len(list) == 3 {
			return
		}
		for _, name := range []string{"A", "B", "U"} {
			build(append(list, name))
		}
	}
	build(nil)

	rows, differing := 0, 0
	try := func(found bool, stored []string, count int, user string, remove, onGrid bool) {
		t.Helper()
		rows++
		ts := fmt.Sprintf("%d.0", rows)
		if found {
			if err := db.UpsertReaction(ts, "C1", "fire", stored, count); err != nil {
				t.Fatalf("UpsertReaction: %v", err)
			}
		}
		if err := db.ApplyReactionEvent("C1", ts, "fire", user, remove, onGrid); err != nil {
			t.Fatalf("ApplyReactionEvent: %v", err)
		}
		got, err := db.GetReactions(ts, "C1")
		if err != nil {
			t.Fatalf("GetReactions: %v", err)
		}
		gotFound, gotUsers, gotCount := len(got) == 1, []string(nil), 0
		if gotFound {
			gotUsers, gotCount = got[0].UserIDs, got[0].Count
		}
		wantFound, wantUsers, wantCount := panesReactionRule(found, stored, count, user, remove, onGrid)
		if gotFound == wantFound && gotCount == wantCount && slices.Equal(gotUsers, wantUsers) {
			return
		}
		if differing++; differing <= 5 {
			t.Errorf("stored (a row: %t) %v ×%d, then user %s, a removal: %t, on a grid: %t: the cache's rule leaves (a row: %t) %v ×%d, the panes' (a row: %t) %v ×%d",
				found, stored, count, user, remove, onGrid, gotFound, gotUsers, gotCount, wantFound, wantUsers, wantCount)
		}
	}
	for _, user := range []string{"U", "X"} {
		for _, remove := range []bool{false, true} {
			for _, onGrid := range []bool{false, true} {
				try(false, nil, 0, user, remove, onGrid)
				for _, stored := range lists {
					for count := max(1, len(stored)); count <= len(stored)+2; count++ {
						try(true, stored, count, user, remove, onGrid)
					}
				}
			}
		}
	}
	if differing > 0 {
		t.Errorf("the cache's rule and the panes' differ on %d of %d rows a build can store", differing, rows)
	}
	if rows != 960 {
		t.Errorf("the rules were compared on %d rows, want the 960 a build can store", rows)
	}
}

// Every slk running on the machine shares one cache and gets every
// message event, so the cache sees each message once per slk, at about
// the same moment. A DM badges every message, so one message must
// badge 1. A slk that applies the message after the DM was read must
// not badge it again, and the next message must still badge.
func TestOnMessage_MentionCountsEachMessageOnce(t *testing.T) {
	const slks = 17
	const dm, first, second = "D1", "1700000000.000100", "1700000001.000100"
	path := filepath.Join(t.TempDir(), "cache.db")
	var db *cache.DB
	var panes []*rtmEventHandler
	for range slks {
		h, err := cache.New(path)
		if err != nil {
			t.Fatalf("cache.New: %v", err)
		}
		t.Cleanup(func() { h.Close() })
		db = h
		panes = append(panes, &rtmEventHandler{
			db:            h,
			workspaceID:   "T1",
			currentUserID: "USELF",
			channelTypes:  map[string]string{dm: "dm"},
			channelNames:  map[string]string{dm: "alice"},
			userNames:     usernames.NewStore(),
			isActive:      func() bool { return false },
		})
	}
	if err := db.UpsertWorkspace(cache.Workspace{ID: "T1", Name: "T"}); err != nil {
		t.Fatalf("UpsertWorkspace: %v", err)
	}
	if err := db.UpsertChannel(cache.Channel{ID: dm, WorkspaceID: "T1", Name: "alice", Type: "dm"}); err != nil {
		t.Fatalf("UpsertChannel: %v", err)
	}
	deliver := func(panes []*rtmEventHandler, ts string) {
		var wg sync.WaitGroup
		for _, h := range panes {
			wg.Go(func() {
				h.OnMessage(dm, "UALICE", ts, "hi", "", "", false, false, nil, slack.Blocks{}, nil, "", "")
			})
		}
		wg.Wait()
	}

	deliver(panes, first)
	if got := mentionCount(t, db, dm); got != 1 {
		t.Fatalf("after one DM message reached %d slks: mention_count = %d, want 1", slks, got)
	}

	if err := db.UpdateChannelReadState(dm, first, false); err != nil {
		t.Fatalf("UpdateChannelReadState: %v", err)
	}
	if err := db.SetChannelMentionCount(dm, 0); err != nil {
		t.Fatalf("SetChannelMentionCount: %v", err)
	}
	deliver(panes[:1], first) // a slk that lagged behind the read
	if got := mentionCount(t, db, dm); got != 0 {
		t.Fatalf("the read DM's message applied again: mention_count = %d, want 0", got)
	}

	deliver(panes, second)
	if got := mentionCount(t, db, dm); got != 1 {
		t.Fatalf("after the next DM message: mention_count = %d, want 1", got)
	}
}

// A view_updated with no view is fetched on the workspace's event
// goroutine. A views.get that never answers must cost one
// eventFetchTimeout: OnView returns, the open form is left as it is,
// and the next event is handled.
func TestOnView_HungFetchDoesNotStallTheEventLoop(t *testing.T) {
	setEventFetchTimeout(t, 200*time.Millisecond)
	release := make(chan struct{})
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(srv.Close)
	t.Cleanup(func() { close(release) })

	sender := &captureSender{}
	h := &rtmEventHandler{program: sender, workspaceID: "T1", fetchView: newTestClient(t, srv).GetViewRaw}
	done := make(chan struct{})
	go func() {
		defer close(done)
		h.OnView(slackclient.ViewEvent{Updated: true, ViewID: "V2"})
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatalf("OnView still blocked 5s in, on a fetch capped at %s", eventFetchTimeout)
	}
	if len(sender.sent) != 0 {
		t.Errorf("sent %#v for a fetch that failed, want nothing", sender.sent)
	}
	h.OnView(slackclient.ViewEvent{ClientToken: "web-1", View: []byte(`{"id":"V1"}`)})
	if len(sender.sent) != 1 {
		t.Errorf("the next view event sent %d messages, want 1", len(sender.sent))
	}
}
