## Threads load on demand

The Threads view loads the way it does in the Slack app, and boot makes
no `subscriptions.thread.getView` call.

- **The Threads badge and the rail's thread dot come from Slack.** Boot
  and reconnect ask `client.counts` with `thread_counts_by_channel`, as
  the web client does, and the `update_global_thread_state` event keeps
  them current (`threadsBadge`, `cmd/slk/thread_subscriptions.go`). The
  badge counts unread followed threads: the sum of
  `unread_count_by_channel` (`ThreadsAggregate`).
- **Opening Threads fetches one getView page** (`limit=8`,
  `_x_reason=fetch-threads-view-via-refresh`), and moving near the end of
  the loaded rows fetches the next (`fetch-threads-view-via-load-more`).
  While the view is open, a change Slack reports refetches the first
  page, at most once a second.
- **A page's people are asked for.** A row names who started its thread
  and who replied last, and either can be someone slk met in no
  conversation it showed. Each page that loads hands those ids to the
  workspace's user resolver (`askThreadsPagePeople`, one hook in the
  list fetch), as a message's author is handed to it: the resolver asks
  Slack only for those it has no fresh name for, once each, and for a
  bot with no user through `bots.info`. Until the answer comes the row
  shows the id, in the terminal and on the page alike, as a message
  from an author slk has no name for does. The name's arrival is all it
  takes for both to show it
  (`TestThreadsPageAsksSlackForThePeopleItNames`,
  `TestThreadsRowShowsANameThatArrives`).
- **`thread_subscriptions` is only a cache of per-thread read cursors**,
  for the thread panel's `── new ──` line. `thread_marked` events,
  getView pages and the root of each replies fetch feed it.

Upstream sweeps every followed thread with getView at boot and on
reconnect, to count the badge and the rail from that table. **The sweep
was about 70% of a boot's requests**: 88–116 of 126–160 on a large
workspace, and 18–21s of paging. Without it, boot on that workspace
makes 40 requests warm and 41–43 cold, where it made 51–56 and 86–133
with the fork's cross-pane sweep claim.

Upstream loaded on demand once and went back to the sweep (`2693c094`):
the view and badge read the table, the socket replays nothing after an
offline gap, and the one getView ran once per session, so after a gap
the table stayed stale for the rest of the session. **Here nothing reads
the table for the list or the badge**: the list comes from Slack on
every open, and the badge from Slack at boot, on every reconnect and on
every event. A stale cursor in the table can misplace a `── new ──`
line, and for a thread whose read mark did not go out it can leave the
thread's Threads row read or turn it unread until the next page of
Threads (`showUnsentThreadMarkUnread`).

**A page load never opens a thread.** Slack lists unread threads first.
When a page load opened the selected thread, slk marked it read, the
next first-page refresh no longer held it, the selection fell to the
next unread thread, and the page load opened that one too: a cascade
that marked real threads read in testing. Now only the user opens a
thread, a refresh keeps every loaded row the new page doesn't hold, and
the end-of-list guard accepts the cursor's forward jump where a page
crosses from unread to read threads. `TestThreadsPageLoad_OpensNoThread`,
`TestThreadsRefresh_ReadThreadLeavingFirstPageOpensNothing` and
`TestGetThreadsView_CursorJumpingForwardContinues` pin it.

Rejected: keeping the sweep behind its cross-pane claim (every pane
restart outside its 30-minute window still paid about 100 calls), and
fetching several pages on open (Slack loads on scroll). Not yet done:
dropping `thread_subscriptions` and taking every cursor from the root's
`last_read`, which would also change `OnThreadMarked` and
`markThreadRead`.

**`on_thread_reply` without the sweep.** Upstream decides whether a
reply is in a followed thread from that table, which its sweep fills.
Here the table holds only the threads Slack told this session about,
and a reply event carries no subscription field. So
`inFollowedThread` (`cmd/slk/followed_threads_fork.go`) asks, in order:
the table's row (`ThreadSubscriptionState`, which tells no row from an
unfollowed one), the session's earlier answer for the thread, then one
`conversations.replies` call for the root (limit 2), whose `subscribed`
flag answers and is kept for the session; a followed thread's cursor
goes into the table, as every replies root's does. `shouldNotify` asks
only when the option is on and the answer alone decides, after the
other triggers, the user's own message, DND, mute and the channel on
screen, so a session pays at most one lookup per thread it might
notify about. The lookup runs on the event goroutine with a 10s
timeout; a failed one is logged and not remembered. Rejected:
upstream's sweep (above), and leaving the option blind to threads the
table lacks, which never notified for a followed thread slk had not
heard about since it started.

The same change, cut from `upstream/main`, is on
`threads/on-demand-upstream` and not yet offered (see "Changes offered
upstream").
