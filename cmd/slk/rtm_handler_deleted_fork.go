package main

import (
	"cmp"
	"log"
	"sync"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui"
)

// A message Slack deletes stops counting as unread and as a mention, as
// in the Slack app. slk keeps both in its cache (channels.mention_count,
// channels.has_unread), which every slk on the machine and the page
// read, so the deletion is applied there, from what the cache holds,
// with no question to Slack:
//
//   - the mention count goes down by the mention slk counted for the
//     message, when the reader has not read it (cache.UncountChannelMention);
//   - the conversation is read again when the message was its last
//     unread one, where slk can know that (nothingUnreadLeft).
//
// slk keeps no count of its own for a thread (the Threads badge is
// Slack's count), so a deleted reply takes nothing off.

// unreadRuns is, for each conversation this handler saw turn unread,
// the ts of the message that turned it. The conversation was read when
// that message arrived and slk has had every message since, so the
// unread messages of that conversation are all in the cache. A
// conversation Slack's counts said was unread when slk came up has
// none: it holds unread messages slk never got.
//
// "Was read" is the cache's word, and the cache is Slack's only once
// Slack's counts are in it. So a record is made only while the cache
// holds the counts of this connection: forget, called when the socket
// may have missed messages (mayHaveMissedMessages) and when the cache
// refused an arrival (keepArrived), drops every record and makes no
// new one until counts asked after it are written (countsAskedNow). A
// reconnect whose counts failed, named no conversation or were skipped
// makes none until the next. A mark from Slack drops the
// conversation's record (OnChannelMarked): it can move the read cursor
// back over messages the cache does not hold.
type unreadRuns struct {
	mu    sync.Mutex
	first map[string]string
	// forgotten counts the calls of forget; counted says Slack's
	// counts, asked since the last of them, are in the cache.
	forgotten int
	counted   bool
}

func (u *unreadRuns) begin(channelID, ts string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if !u.counted {
		return
	}
	if u.first == nil {
		u.first = map[string]string{}
	}
	u.first[channelID] = ts
}

func (u *unreadRuns) of(channelID string) string {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.first[channelID]
}

func (u *unreadRuns) forgetConversation(channelID string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	delete(u.first, channelID)
}

func (u *unreadRuns) forget() {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.first = nil
	u.forgotten++
	u.counted = false
}

// countsAskedNow is called when Slack's counts are about to be asked,
// and returns what to call once they are written to the cache. Counts
// asked before a later forget are older than what it may have missed,
// and their write changes nothing here.
func (u *unreadRuns) countsAskedNow() (written func()) {
	u.mu.Lock()
	defer u.mu.Unlock()
	asked := u.forgotten
	return func() {
		u.mu.Lock()
		defer u.mu.Unlock()
		if asked == u.forgotten {
			u.counted = true
		}
	}
}

// bootCountsStand is the first connect's counts: boot wrote Slack's
// counts to the cache moments before the socket came up, and OnConnect
// asks for none then.
func (h *rtmEventHandler) bootCountsStand() {
	if h.wsCtx != nil && h.wsCtx.bootCountsWritten {
		h.unreadRuns.countsAskedNow()()
	}
}

// noteUnreadRun records the message at ts as the one that turns
// channelID unread, when the cache holds the conversation as read and
// holds Slack's counts of this connection (unreadRuns). OnMessage calls
// it ahead of its own write of has_unread.
func (h *rtmEventHandler) noteUnreadRun(channelID, ts string) {
	if st, err := h.db.GetChannelReadState(channelID); err == nil && !st.HasUnread {
		h.unreadRuns.begin(channelID, ts)
	}
}

// uncountDeleted applies the deletion of the message at ts to the
// conversation's read state, after the cache marked the message
// deleted, and tells the UI when the state moved. A message the reader
// had read (a read conversation, or one read past ts) changes nothing.
func (h *rtmEventHandler) uncountDeleted(channelID, ts string) {
	if h.db == nil {
		return
	}
	st, err := h.db.GetChannelReadState(channelID)
	if err != nil || !st.HasUnread || ts <= st.LastReadTS {
		return
	}
	took, err := h.db.UncountChannelMention(channelID, ts)
	if err != nil {
		log.Printf("Warning: failed to take the deleted mention %s/%s off the count: %v", channelID, ts, err)
	}
	read := h.nothingUnreadLeft(channelID, st.LastReadTS)
	if read {
		if err := h.db.UpdateChannelReadState(channelID, "", false); err != nil {
			log.Printf("Warning: failed to clear has_unread for %s after its last unread message was deleted: %v", channelID, err)
			read = false
		}
	}
	if (took || read) && h.program != nil {
		h.program.Send(ui.ReadStateChangedMsg{WorkspaceID: h.workspaceID, ChannelID: channelID})
	}
}

// nothingUnreadLeft reports whether slk knows channelID holds no unread
// message: this handler saw it turn unread after lastRead (unreadRuns),
// so its unread messages are all cached, and none of those past
// lastRead is left that makes a conversation unread. Where slk cannot
// know (no record: see unreadRuns), the conversation stays unread
// until a mark or Slack's counts say otherwise.
func (h *rtmEventHandler) nothingUnreadLeft(channelID, lastRead string) bool {
	if first := h.unreadRuns.of(channelID); first == "" || first <= lastRead {
		return false
	}
	msgs, err := h.db.GetMessagesSince(channelID, cmp.Or(lastRead, "0"))
	if err != nil {
		return false
	}
	for _, m := range msgs {
		if m.TS > lastRead && h.makesUnread(m) {
			return false
		}
	}
	return true
}

// makesUnread reports whether m, a cached message of the conversation
// (not a reply in a thread, not deleted), is one whose arrival made its
// conversation unread: OnMessage's rule (shouldMarkChannel), read from
// the cache's copy. The reader's own message, a join or leave notice
// and a hidden author's message do not.
func (h *rtmEventHandler) makesUnread(m cache.Message) bool {
	own := m.UserID != "" && m.UserID == h.currentUserID
	hidden := h.suppressed != nil && h.suppressed(m.ChannelID, m.UserID)
	return !own && !hidden && !core.IsSystemNoticeSubtype(m.Subtype)
}
