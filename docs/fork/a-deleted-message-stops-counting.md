## A deleted message stops counting

In the Slack app a message that is deleted stops counting as unread and
as a mention. slk kept counting it: the conversation's mention badge
stayed, and with every mention deleted the Inbox still held a row for
the conversation, with no message to show, until a mark arrived.

The count and the unread flag live in the cache
(`channels.mention_count`, `channels.has_unread`), which every slk on
the machine and the page read, so the deletion is applied there
(`uncountDeleted`, `cmd/slk/rtm_handler_deleted_fork.go`, one hook in
`OnMessageDeleted`), from what the cache holds, and the UI is told to
read the state again. Nothing is sent to Slack.

- **The mention.** The count goes down by one when slk counted the
  message as a mention (its row in `counted_mentions`: a mention in a
  channel, any message in a direct message) and the reader has not read
  it (the conversation is unread and the message is past its read
  cursor). `UncountChannelMention` does both in one transaction, once
  for all the slks on the cache, and stops at zero, where Slack's own
  count was written lower since. A mention slk did not count (it came
  before slk ran, or more than a day before the newest counted one)
  stays in the badge until Slack's counts or a mark correct it.
- **The unread flag.** The conversation is read again when the deleted
  message was its last unread one, and only where slk can know that.
  The cache holds the messages that arrived while slk was connected,
  not those sent while it was away, so "no unread message is left in
  the cache" proves nothing for a conversation Slack's counts said was
  unread when slk came up. Each handler therefore remembers, in memory,
  the message that turned a conversation unread when the cache held it
  as read (`unreadRuns`, one hook in `OnMessage` ahead of upstream's
  write): from that message on, every unread message of the
  conversation is one slk has. With a record that is past the read
  cursor, the conversation is read once the cache holds, past the
  cursor, no message that makes a conversation unread (`makesUnread`,
  OnMessage's rule: not the reader's own, not a join or leave notice,
  not a hidden author's, not a reply in a thread). With none it stays
  unread. The record rests on the cache's word, so it is made and kept
  only while that word is Slack's:
  - A record is made only while the cache holds Slack's counts of this
    connection. When the socket may have missed messages
    (`mayHaveMissedMessages`) every record is forgotten and none is
    made until counts asked after that moment are written: the
    reconnect pass is handed what to call when it wrote them
    (`countsAskedNow`, `reconnectSync.countsWritten`), and on the first
    connect boot's counts stand when boot wrote them
    (`WorkspaceContext.bootCountsWritten`, `bootCountsStand`). Counts
    that failed, that named no conversation, that the 30 s dedupe
    skipped, or that were asked before a later drop of the socket make
    no record possible until the next reconnect. Before this, a message
    that arrived between the socket coming up and its counts landing
    got a record on a stale "read", and its deletion cleared the dot
    over a message sent while slk was away.
  - A mark from Slack drops the conversation's record
    (`OnChannelMarked`): a mark unread made in the Slack app from an
    older message moves the cursor back over messages the cache may not
    hold.
  - An arrival the cache refused to keep (`keepArrived`) forgets every
    record, as a socket that missed messages does: the cache lacks an
    unread message.
- **Threads.** slk keeps no count of its own for a thread: the Threads
  badge is Slack's count, and a reply in a thread counts nothing in its
  conversation. A deleted reply takes nothing off.

`TestDeletedMentionLeavesTheBadge` and `TestDeletedMessageGuards` hold
it: a message already read, an unread message with no mention, a reply
in a thread, a count Slack already wrote lower, a direct message, a
second slk on the cache, a conversation unread since before slk
connected, and one after the socket came up again.
`TestDeletedMessageLeavesUnreadWhatSlkDoesNotHold` holds the record's
rules, each with an unread message at Slack that slk does not have, and
`TestDeletedMessageReadsAgainAfterAReconnectsCounts` that a reconnect
whose counts were written makes records again.

Not fixed:

- **The count can read one too low.** `UncountChannelMention` takes one
  off whenever the deleted message has its row in `counted_mentions`,
  and Slack's own count may have been written since without that
  message: a mention is counted, then edited away; a reconnect writes
  Slack's count, which no longer holds it; a second mention arrives and
  the first message is deleted. The badge shows one fewer than Slack
  until the next mark or reconnect.
- **On Enterprise Grid, and with several slks on one cache, the dot can
  stay.** The record lives in the handler that saw the conversation
  turn unread. When a sibling workspace's handler, or another slk, wins
  the delete frame or wrote `has_unread` first, the handler that
  applies the deletion may hold no record, and the conversation stays
  unread until a mark, as upstream leaves it.
- **A message sent between boot's counts and the socket coming up.**
  Boot asks Slack's counts before the socket is live, and upstream asks
  none on the first connect. A message sent in that gap is in neither,
  so on the first connection a record can rest on a "read" that missed
  it. The same gap leaves such a message without its dot on upstream.

Rejected:

- **Asking Slack for its counts on a deletion.** One request for the
  whole workspace per deleted message, for something the cache answers
  in the common case; and a snapshot applied between two events writes
  over counts newer than it.
- **Reading the conversation as read whenever the cache holds no other
  unread message.** Wrong for a conversation unread from Slack's counts
  at start, the usual state of most conversations in the morning: one
  message arriving there and being deleted would clear the dot over
  messages slk never got.
- **Keeping the record in the cache.** It would need a table and a
  rule for every slk's reconnect to clear it. In memory, the handler
  that saw the conversation turn unread is the one that can read it
  again; when that slk has gone, the conversation stays unread, which
  is what upstream does.
