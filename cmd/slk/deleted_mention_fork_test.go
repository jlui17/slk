package main

import (
	"context"
	"database/sql"
	"errors"
	"testing"
	"time"

	"github.com/gammons/slk/internal/cache"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/usernames"
	"github.com/slack-go/slack"
)

// deletedFixture is onMessageMentionFixture with a sender, which a
// deletion needs, and the helpers these tests say things with: arrive
// (a message from author at ts), del (Slack deletes the message at ts),
// and state (the conversation's mention count and unread flag).
type deletedFixture struct {
	t    *testing.T
	h    *rtmEventHandler
	db   *cache.DB
	sent *captureSender
}

// newDeletedFixture is a handler on its first connection, after a boot
// that wrote Slack's counts to the cache: C1 is read.
func newDeletedFixture(t *testing.T, chType string) *deletedFixture {
	t.Helper()
	return connectDeletedFixture(t, chType, true)
}

// connectDeletedFixture connects the handler for the first time, after
// a boot that did or did not write Slack's counts.
func connectDeletedFixture(t *testing.T, chType string, bootCountsWritten bool) *deletedFixture {
	t.Helper()
	h, db := onMessageMentionFixture(t, chType, "")
	sent := &captureSender{}
	h.program = sent
	h.wsCtx = &WorkspaceContext{bootCountsWritten: bootCountsWritten}
	h.OnConnect()
	sent.sent = nil
	return &deletedFixture{t: t, h: h, db: db, sent: sent}
}

// reconnect is the socket coming up again, as syncOnReconnect starts
// its pass: the handler notes it may have missed messages and asks
// Slack's counts. What it returns is those counts being answered and
// written, for the test to run when they are to land.
func (f *deletedFixture) reconnect(counts *fakeCounts) (land func()) {
	f.t.Helper()
	f.h.mayHaveMissedMessages()
	r := &reconnectSync{
		client: counts, db: f.db, workspaceID: "T1", program: f.sent,
		activeChannel:      func() string { return "" },
		refreshChannel:     func(context.Context, string) {},
		afterCountsWritten: f.h.unreadRuns.countsAskedNow(),
	}
	return func() {
		f.t.Helper()
		if err := r.run(context.Background()); err != nil {
			f.t.Fatal(err)
		}
	}
}

func (f *deletedFixture) arrive(author, ts, text string) {
	f.h.OnMessage("C1", author, ts, text, "", "", false, false, nil, slack.Blocks{}, nil, "", "")
}

func (f *deletedFixture) del(ts string) { f.h.OnMessageDeleted("C1", ts) }

func (f *deletedFixture) want(when string, mentions int, unread bool) {
	f.t.Helper()
	st, err := f.db.GetChannelReadState("C1")
	if err != nil {
		f.t.Fatal(err)
	}
	if st.MentionCount != mentions || st.HasUnread != unread {
		f.t.Errorf("%s: %d mentions, unread %v; want %d mentions, unread %v", when, st.MentionCount, st.HasUnread, mentions, unread)
	}
}

const (
	ts0 = "1700000000.000100"
	ts1 = "1700000100.000100"
	ts2 = "1700000200.000100"
	ts3 = "1700000300.000100"
)

// Slack deletes a message that mentioned the reader and that he has not
// read: the conversation's mention count goes down by that mention, in
// the cache every slk and the page read it from. When it was the last
// unread message of a conversation that was read before these arrived,
// the conversation is read again. The UI is told to read the state
// again.
func TestDeletedMentionLeavesTheBadge(t *testing.T) {
	f := newDeletedFixture(t, "channel")
	f.arrive("UOTHER", ts1, "<@USELF> can you sign for the banner?")
	f.arrive("UOTHER", ts2, "<@USELF> and the paint, today?")
	f.want("two mentions arrived", 2, true)
	f.sent.sent = nil // the arrivals told the UI too

	f.del(ts2)
	f.want("the newer mention deleted", 1, true)
	told := 0
	for _, m := range f.sent.sent {
		if c, ok := m.(ui.ReadStateChangedMsg); ok && c.WorkspaceID == "T1" && c.ChannelID == "C1" {
			told++
		}
	}
	if told != 1 {
		t.Errorf("the UI was told of a read-state change %d times, want once", told)
	}

	f.del(ts1)
	f.want("the last mention deleted", 0, false)
}

// What a deletion must leave alone.
func TestDeletedMessageGuards(t *testing.T) {
	t.Run("a message already read changes nothing", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.arrive("UOTHER", ts1, "<@USELF> first")
		if err := f.db.UpdateChannelReadState("C1", ts1, false); err != nil { // he read it
			t.Fatal(err)
		}
		if err := f.db.SetChannelMentionCount("C1", 0); err != nil {
			t.Fatal(err)
		}
		f.arrive("UOTHER", ts2, "<@USELF> second")
		f.del(ts1)
		f.want("the read mention deleted", 1, true)
	})
	t.Run("an unread message that did not mention him leaves the count", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.arrive("UOTHER", ts1, "the van is late")
		f.arrive("UOTHER", ts2, "<@USELF> and the paint, today?")
		f.del(ts1)
		f.want("the plain message deleted", 1, true)
	})
	t.Run("a mention deleted with a plain unread message left stays unread", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.arrive("UOTHER", ts1, "<@USELF> and the paint, today?")
		f.arrive("UOTHER", ts2, "the van is late")
		f.del(ts1)
		f.want("the mention deleted", 0, true)
	})
	t.Run("his own message left does not hold the conversation unread", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.arrive("UOTHER", ts1, "<@USELF> and the paint, today?")
		f.arrive("USELF", ts2, "on it")
		f.del(ts1)
		f.want("the mention deleted", 0, false)
	})
	t.Run("a thread reply that mentioned him: slk keeps no count for a thread", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.arrive("UOTHER", ts1, "<@USELF> can you sign for the banner?")
		f.h.OnMessage("C1", "UOTHER", ts2, "<@USELF> in the thread too", ts1, "", false, false, nil, slack.Blocks{}, nil, "", "")
		f.want("a mention and a reply that mentions him", 1, true)
		f.del(ts2)
		f.want("the reply deleted", 1, true)
	})
	t.Run("the count stays at zero when Slack's own was already lower", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.arrive("UOTHER", ts1, "<@USELF> first")
		f.arrive("UOTHER", ts2, "the van is late")
		if err := f.db.SetChannelMentionCount("C1", 0); err != nil { // Slack's count, from a snapshot
			t.Fatal(err)
		}
		f.del(ts1)
		f.want("the mention deleted", 0, true)
	})
	t.Run("a direct message: every unread message counts", func(t *testing.T) {
		f := newDeletedFixture(t, "dm")
		f.arrive("UOTHER", ts1, "are you in today?")
		f.arrive("UOTHER", ts2, "never mind")
		f.del(ts2)
		f.want("one of two deleted", 1, true)
		f.del(ts1)
		f.want("both deleted", 0, false)
	})
	t.Run("a second slk on the same cache takes the mention off once", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		second := &rtmEventHandler{ // another slk: its own handler, the same cache
			db: f.db, workspaceID: "T1", currentUserID: "USELF", program: &captureSender{},
			channelTypes: map[string]string{"C1": "channel"}, channelNames: map[string]string{"C1": "general"},
			userNames: usernames.NewStore(), isActive: func() bool { return false }, activeChannelID: func() string { return "" },
		}
		f.arrive("UOTHER", ts1, "<@USELF> first")
		f.arrive("UOTHER", ts2, "<@USELF> second")
		second.OnMessage("C1", "UOTHER", ts1, "<@USELF> first", "", "", false, false, nil, slack.Blocks{}, nil, "", "")
		second.OnMessage("C1", "UOTHER", ts2, "<@USELF> second", "", "", false, false, nil, slack.Blocks{}, nil, "", "")
		f.del(ts2)
		second.OnMessageDeleted("C1", ts2)
		f.want("both slks applied the deletion", 1, true)
	})
	t.Run("a conversation unread since before slk connected stays unread", func(t *testing.T) {
		// Slack's counts said it was unread when slk came up: slk does
		// not hold those messages, so it cannot know none is left.
		f := newDeletedFixture(t, "channel")
		if err := f.db.UpdateChannelReadState("C1", "1700000000.000100", true); err != nil {
			t.Fatal(err)
		}
		f.arrive("UOTHER", ts1, "<@USELF> first")
		f.del(ts1)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("after the socket came up again slk may have missed messages, and it stays unread", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.arrive("UOTHER", ts1, "<@USELF> first")
		f.h.mayHaveMissedMessages()
		f.del(ts1)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("read since, then unread again by a new message", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.arrive("UOTHER", ts1, "<@USELF> first")
		if err := f.db.UpdateChannelReadState("C1", ts1, false); err != nil { // he read it
			t.Fatal(err)
		}
		if err := f.db.SetChannelMentionCount("C1", 0); err != nil {
			t.Fatal(err)
		}
		f.arrive("UOTHER", ts2, "<@USELF> second")
		f.arrive("UOTHER", ts3, "the van is late")
		f.del(ts3)
		f.want("the plain message deleted", 1, true)
		f.del(ts2)
		f.want("the mention deleted too", 0, false)
	})
}

// A deletion reads a conversation again only on the cache's word that
// it was read when the unread messages began, and that the cache has
// had every message since. In each case here that word is not Slack's:
// Slack holds an unread message of C1 that slk does not have, so C1
// stays unread when the one message slk does hold is deleted.
func TestDeletedMessageLeavesUnreadWhatSlkDoesNotHold(t *testing.T) {
	// Slack's counts after a message came to C1 while the socket was
	// down: unread, from the cursor he read it to.
	missedOne := &fakeCounts{unreads: []slackclient.UnreadInfo{{ChannelID: "C1", HasUnread: true, LastRead: ts0}}}
	allRead := &fakeCounts{unreads: []slackclient.UnreadInfo{{ChannelID: "C1", LastRead: ts0}}}

	t.Run("a message arrives before the reconnect's counts are written", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		land := f.reconnect(missedOne)
		f.arrive("UOTHER", ts2, "the van is late") // the cache still says C1 is read
		land()
		f.del(ts2)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("the reconnect's counts failed", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.reconnect(&fakeCounts{err: errors.New("ratelimited")})()
		f.arrive("UOTHER", ts2, "the van is late")
		f.del(ts2)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("the reconnect's counts named no conversation", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.reconnect(&fakeCounts{})()
		f.arrive("UOTHER", ts2, "the van is late")
		f.del(ts2)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("the reconnect asked no counts: a second drop inside 30 s", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		f.h.mayHaveMissedMessages()
		f.arrive("UOTHER", ts2, "the van is late")
		f.del(ts2)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("counts asked before the socket dropped again", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		land := f.reconnect(allRead)
		f.h.mayHaveMissedMessages() // dropped and up again, its own counts skipped
		land()
		f.arrive("UOTHER", ts2, "the van is late")
		f.del(ts2)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("boot's counts were not written", func(t *testing.T) {
		f := connectDeletedFixture(t, "channel", false)
		f.arrive("UOTHER", ts2, "the van is late")
		f.del(ts2)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("a mark from Slack moves the read cursor back over messages slk does not hold", func(t *testing.T) {
		f := newDeletedFixture(t, "channel")
		if err := f.db.UpdateChannelReadState("C1", ts1, false); err != nil { // read up to ts1
			t.Fatal(err)
		}
		f.arrive("UOTHER", ts2, "the van is late")
		f.h.OnChannelMarked("C1", ts0, 2, 0) // marked unread in the Slack app, from an older message
		f.del(ts2)
		f.want("the only message slk holds deleted", 0, true)
	})
	t.Run("the cache refused the message that turned it unread", func(t *testing.T) {
		f, path := newDeletedFixtureOnFile(t)
		refuseMessageWrites(t, path)
		f.arrive("UOTHER", ts1, "the van is late")
		allowMessageWrites(t, path)
		f.arrive("UOTHER", ts2, "and the paint is short")
		f.del(ts2)
		f.want("the only message the cache kept deleted", 0, true)
	})
	t.Run("the cache refused a later message", func(t *testing.T) {
		f, path := newDeletedFixtureOnFile(t)
		f.arrive("UOTHER", ts1, "the van is late")
		refuseMessageWrites(t, path)
		f.arrive("UOTHER", ts2, "and the paint is short")
		allowMessageWrites(t, path)
		f.del(ts1)
		f.want("the only message the cache kept deleted", 0, true)
	})
}

// newDeletedFixtureOnFile is newDeletedFixture on a cache whose file the
// test can reach, to make it refuse messages (refuseMessageWrites).
func newDeletedFixtureOnFile(t *testing.T) (*deletedFixture, string) {
	t.Helper()
	f := newDeletedFixture(t, "channel")
	db, path := cacheFile(t)
	f.db, f.h.db = db, db
	return f, path
}

// allowMessageWrites undoes refuseMessageWrites.
func allowMessageWrites(t *testing.T, path string) {
	t.Helper()
	raw, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	if _, err := raw.Exec(`DROP TRIGGER refuse_messages`); err != nil {
		t.Fatal(err)
	}
}

// Once the counts a reconnect asked are in the cache, the cache's word
// is Slack's again: a message that arrives in a read conversation and
// is deleted leaves it read. This goes through syncOnReconnect, which
// hands the pass what to call when the counts are written.
func TestDeletedMessageReadsAgainAfterAReconnectsCounts(t *testing.T) {
	srv := newFakeSlack(t, map[string]string{"/api/client.counts": `{"ok":true,
		"channels":[{"id":"C1","has_unreads":false,"last_read":"` + ts0 + `"}]}`})
	f := newDeletedFixture(t, "channel")
	// A workspace of its own: the first connect's presence goroutine
	// still holds the fixture's.
	f.h.wsCtx = &WorkspaceContext{Client: newTestClient(t, srv.Server)}

	if !f.h.syncOnReconnect("reconnect") {
		t.Fatal("syncOnReconnect did not start its pass")
	}
	written := func() bool {
		f.sent.mu.Lock()
		defer f.sent.mu.Unlock()
		for _, m := range f.sent.sent {
			if c, ok := m.(ui.ReadStateChangedMsg); ok && c.WorkspaceID == "T1" && c.ChannelID == "" {
				return true
			}
		}
		return false
	}
	for deadline := time.Now().Add(2 * time.Second); !written(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the reconnect's counts were not written within 2 s")
		}
	}

	f.arrive("UOTHER", ts2, "the van is late")
	f.want("a message arrived", 0, true)
	f.del(ts2)
	f.want("that message deleted", 0, false)
}
