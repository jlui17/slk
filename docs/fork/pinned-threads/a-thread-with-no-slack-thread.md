### A thread with no Slack thread

A pinned thread is one of two things under one key (`pinned.Key`): a
Slack thread, named by its workspace, channel and root, or a thread
with no Slack thread, named by its workspace and an id slk makes, `t-`
and twelve lower-case letters and digits, with no channel
(`pinned.IsThreadID`, `Key.HasSlack`). It is for a Claude Code session
that follows no Slack thread. Everything that takes a pinned thread
takes either: the rules and the order (`internal/pinned`), the moves
and their Undo, groups, titles, the session's record and options.

Built so far is the store and the rules. Nothing on the page makes such
a thread yet, and nothing starts a session on one (`start-session` is
refused for it), so a pinned Slack thread behaves as before.

**The store.** Its rows are in the pinned threads' own four tables
(`agent_thread_marks`, `pinned_thread_sessions`,
`pinned_thread_session_options`, and `pinned_thread_groups` for its
group), with `t3:` + its workspace's id as `workspace_id`, an empty
`channel_id` and its id as `thread_ts`
(`internal/cache/threadworkspace_fork.go`). Every store function that
takes a thread's key stores under `threadWorkspace` (one line each, in
the functions the service calls); every one that lists a workspace's
threads asks for both values and takes each kind only under its own
(`workspaceThreads`), so a row with no channel under Slack's id, or
with a channel under `t3:`, is no thread. `pinned_thread_groups` keeps
Slack's id, because a group holds both kinds. The one schema change is
a column, `agent_thread_marks.first_prompt` (text, default empty): the
first prompt's line, the thread's title where a Slack thread has its
root. A save fills it only while it is empty, as titles are kept.

**Why the store is shaped this way: older slks on the same cache.**
Several slks share one `cache.db` and one claude host, and after a
merge some of them still run the binary from before it until their
panes restart. An older slk must never see, change, stop or delete a
thread with no Slack thread or its session, and the newer one must
never break an older one's pins. The `t3:` value does that without the
older slk knowing anything:

- Every statement main runs on these tables at `b1fd950b`, and ever
  ran in the 17 commits of the store's files up to it (40 distinct
  statements), names one workspace id, Slack's, except two. So an older slk
  lists no such thread, reads Slack for none, restores no session of
  one as stopped, and no write of its by a thread's key lands on one.
- The two that name no workspace are the prune of session records and
  a one-time `UPDATE` that gives a row with no `pinned_at` its
  `marked_at`, which no such row is.
- What an older slk can still do is two things. Its prune
  (`PruneSessionRecords`) deletes the record of a session that ended
  30 days ago, or whose thread was removed over an hour ago, by the
  same two rules this binary's prune has. And any group write of its
  deletes a group whose only members are threads with no Slack thread,
  because the group is under Slack's id and the older slk counts only
  Slack threads as members: their rows keep the id, which is never
  used again, so they draw ungrouped until the reader groups them
  again.
- The host names the thread's session `<team>//<id>`. main's
  `keyOfSession` wants a channel, so an older slk drops that key in
  each of its four callers: it does not take the session up, show it or
  stop it as one "pinned nowhere". Were it to get that far, its cache
  shows it no record of the session, and it stops only sessions it has
  a record of.
- The migration adds one column with a default. That an older slk
  starts on the file afterwards, and lists and writes as it did, is
  `TestAcrossBinaries`'s to hold, for this migration as for any
  ("Several builds of slk on one cache").

**No Slack step.** slk reads nothing for such a thread: the load skips
its cached thread, the round of reads and a new pin's read skip it,
and a pin another slk made is taken without one (one `HasSlack` line
each in the pinned threads' files). It is drawn from its pin and its
session alone (`noSlackThreadOf`,
`internal/ui/pinnedthreads_noslack_fork.go`): never "Checking", titled
by the typed title, else the model's, else the first prompt. No message
of it ever arrives, so it has no track, and `judgePinned` asks no
verdict for one whatever its track holds. The model's title is asked
only for a thread whose root slk has read.
The three actions that read Slack by the thread's key are refused for
it with "That thread has no Slack thread, so nothing was done."
(`pinnedSlackTargets`): opening it in slk's thread panel, starting a
session with its link, Auto rename. `cmd/slk`'s service refuses both
reads of such a key before the cache or Slack is asked
(`errNoSlackThread`); without that, a caller that forgot `HasSlack`
would send `conversations.replies` with no channel.

**Rejected.**

- *Tables of its own for the new kind.* A pinned Slack thread's state
  has to stay in `agent_thread_marks` while older slks write it, so the
  move would not replace the four tables but double them, and every
  column a branch adds to a pinned thread (a place in the order, a
  session's resume state) would be added twice and every list read
  twice and merged.
- *The same tables under Slack's workspace id, told apart by the empty
  channel.* An older slk would list the thread as a pin: read Slack for
  channel `''` every round, show a row it cannot open, and restore its
  session's record as a stopped session.
- *A kind column.* An older slk does not read it, so it hides nothing
  from one.

**Checks.** The older slk in the tests is main's own store code:
`internal/cache/olderslk_b1fd950b_fork_test.go` is the functions of the
four tables as `b1fd950b` has them, copied by
`internal/cache/testdata/olderslk.py` with only the receiver's type and
clashing names changed (run it and `git diff` shows nothing), on a
database the newer binary wrote. `TestOlderSlk_NeverSeesAThreadWithNoSlackThread`,
`TestOlderSlk_ItsWritesLeaveAThreadWithNoSlackThreadAsItWas` and
`TestOlderSlk_WhatItCanStillDo` fail with the rows under Slack's id.
`TestMigrateNoSlackThreads_FromMainsSchema` starts from
`testdata/schema-main-b1fd950b.sql`, the schema main's `cache.New`
makes. `TestNoSlackThread_KeptAsAPinnedSlackThreadIs` (cache) and
`TestPinnedService_AThreadWithNoSlackThreadIsKeptAndNeverRead`
(`cmd/slk`, on the fake Slack) keep one through the same functions;
`internal/ui`'s `TestNoSlackThread_*` make the page's moves on one
beside a Slack thread and record every step toward Slack;
`TestKeyOfSession_AThreadWithNoSlackThread` holds main's `keyOfSession`
verbatim.

**Limits.** A statement a later change adds on these tables by a
thread's key needs the `threadWorkspace` line, and a list needs
`workspaceThreads`: without it the statement misses these threads, it
does not harm them. The `:agent` mark and the verdict claim have no
such line, and need none: `:agent` marks the thread slk's thread panel
shows, which is a Slack thread, and `judgePinned` asks no verdict for a
thread with no Slack thread. The prune needs none: it matches a record
to its thread by the row's own values.
