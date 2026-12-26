### A session belongs to its pinned thread

A Claude Code session is the pinned thread's, not slk's: slk keeps a
record of it per thread, and after slk quits and starts again the
panel shows what the session did. A session the reader or Claude Code
ended reads stopped, with **Continue** `c` beside **Start a new
session** `s`; Continue resumes the same Claude Code conversation, and
nothing else does: no restart, reload, pin or reconnect makes a host
call for an ended session. A session nobody ended comes back ("A
session comes back when its thread is opened" below).

**The id is slk's.** slk makes a version 4 UUID for each new session
(`claudesession.NewSessionID`) and the host passes it to claude as
`--session-id`; Continue passes it as `--resume`. slk keeps the record
before claude has said anything, so a session that dies in its first
second still has an id. Each hop takes only an id of that shape (the
page sends none: Continue names the thread alone; slk checks the
record's id, the host checks it again and refuses a start that names
both). Rejected: reading the id from claude's first `init` line, which
comes only with the first turn, after work may have started.

**The record** is a row of `pinned_thread_sessions` in the cache
(`internal/cache/claudesessions_fork.go`, one hook line in
`db_fork.go`), keyed by workspace, channel and thread: the session's
id, folder, worktree, the options it ran with (model, effort, mode,
Chrome), when it started, its last running state (working, waits for
you, following) and when that began, why it ended (slk's words, ''
while it runs or when nobody ended it), who ended it (`ended_by`), the
question it waited on, the times slk continued it by itself (the
last three, and whether the last is still open), why slk decided
not to (`halt_why`), and the session those five from `ended_by` on are
of (`end_written_for`, "A cache from before this" below). slk writes it
through `writePinnedThreads`, so the version moves and every slk reads
it again. The slk that started or continued the session writes the
whole row when the host says it started; after that every slk attached
writes only what it knows: the state when it changes (a turn starts or
ends, an ask opens or closes, it exits), and each option claude took,
from the host's `options` event, which every connection gets, by the
name slk's table has (the event's `names`; a full model name claude
reports is kept as the name asked). Rejected: each slk writing the
whole row from its own copy, as before: with the app and a pane
attached, a copy older than the other's put back a mode the reader had
narrowed in the other, and Continue then resumed wider
(`TestSharedSession_AModeNarrowedInOneSlkStaysNarrowInTheRecord`). A
new line of output writes nothing
(`TestSessionRecord_KeptAtStartAndAtEachStateNotAtEachLine`). A write
that changes nothing leaves the version. A new session on the thread
replaces the row. Each read of the records first deletes those nothing
shows any more: a thread unpinned more than an hour ago (past the
unpin's Undo) and not pinned again, and any that ended (a slk saw why)
with its state unmoved for 30 days (Claude Code deletes its own session
files after 30 days, so Continue could not resume it); a stopped session
whose row went is no longer shown
(`TestSessionRecord_AReadDeletesWhatNothingShows`). A session no slk saw
end keeps its row however old, since it may still run (between turns
for a month) and its later writes need the row: a limit, as such a row
of a pinned thread stays until the thread is unpinned. The column
`unpinned_at` is added as the cache opens when a table made by an
earlier build of this branch lacks it
(`TestSessionRecords_ATableWithoutUnpinnedAtGainsIt`).

**The panel's text: slk keeps its own copy.** With the record slk keeps
the session's last 200 items, what the panel shows, as JSON
(`{"v":1,"items":[...]}`) in the row's `items_json`, written with a
plain UPDATE that leaves the version, when the transcript comes to
rest (a turn ends, an ask opens, it stops) and at most every 10 s while
a turn runs. After a restart the panel shows them. A crash loses at
most 10 s of a turn's lines. Rejected: having
the host read Claude Code's own session file. It is complete, but its
format is internal to Claude Code and changes between versions, files
reach hundreds of MB, and it would be a second parser on the Mac.

**After a restart** a thread whose record this slk does not run shows
as the record left it until the host's welcome, which takes up a
session the host still runs. An ended one reads Stopped, and says why
in the words it stopped with: "Stopped by you." as its transcript's
last line, Claude Code's exit or the host's refusal on a card ("A
session he ended has no card", below). Any ended session with a record
can be continued, while `[claude_code]` is set. One nobody ended is
lost, and comes back (the next section).

**Continue** (page action `continue-session`, the `Target` and, as
for Start, `shown`, what the options' chips showed; the page's still gate
and `slk.inAct` rule as for Start, the chips held still too, the key `c`
in the panel). slk refuses it with no host, with `[claude_code]` unset,
while a session starts or runs on the thread, without a record, and
when the row changed as the reader pressed. Continue runs with exactly
what the row shows, never wider: while a stopped session can be
continued, the row shows the record's options, and a choice made in it
then goes to the record too (every slk shows it) as well as to the
thread's choice; Start, pressed then, runs with the same row (where a
new session runs is the thread's choice). An option name slk no longer
offers falls back, and the card says so before the press: the
permission mode to Ask first, the narrowest, never a wider one; another
option to the default. slk then sends `start` with `resume: <id>`, the
config's words, the record's folder and worktree, those options
(claude's `-p` resume keeps the model but not the mode, so all of them
go again), and a
first message only when the session was working or waited for the
reader when it stopped: `[claude_code] continue_message`, by default
T3 Code's careful wording (the next section). A session that was
between turns, or that the reader
stopped, continues waiting for his prompt ("Continued. It waits for
your prompt."). The host refuses, and the card says why, when Claude
Code no longer has the session's file (`<config>/projects/*/<id>.jsonl`,
with `$CLAUDE_CONFIG_DIR` or `~/.claude`; the card then offers a new
session alone, "A resume the host refuses" below), when a live Claude Code
process holds it (`<config>/sessions/<pid>.json` naming the id), and
when the worktree is gone; a worktree session resumes with the
worktree as its folder, with no `--worktree`. A refusal by claude
itself ends the session with its stderr on the card, as for a start.

**Bugs fixed with it.** An unpin that arrives from another slk through
the store now stops the thread's session here too. `:agent` on a
thread while pinned threads are on is the pin and the unpin, with the
notice, its Undo and the session's stop
(`TestAgentUnmarkOfAPinnedThread_IsItsUnpin`); before, its unmark
removed the pin with none of them.

**Keys.** `c` is Continue in the panel; the options' Chrome
moved from `c` to `b`.

Checks: `internal/claudesession/record_test.go` (the id, the kept
items, a restored and a continued transcript, the resume request),
`internal/cache`'s `TestSessionRecords_KeptPerThreadAcrossSlks`,
`TestSessionRecords_StateAndOptionWritesLeaveTheRest` and
`TestPruneSessionRecords`,
`internal/ui/threadpage_sessionrecord_fork_test.go` (the record's
writes, a restart's panel, Continue and every refusal, the two bugs),
`threadpage_sessionshared_fork_test.go` (Continue runs with what the
row shows, a mode no longer offered, the welcome's options, the
deletes),
the host's resume tests in `test_host.py` against the fake claude
(which keeps a session file under `$CLAUDE_CONFIG_DIR` and refuses a
`--resume` without one, as claude does), the session fixture `ended`,
and `tools/pagetest/session.mjs`'s Continue rows (c and a click
continue; a c the page made, a c on a card with no Continue, and a c
just as Continue appears continue nothing). At the short address,
`internal/gui/apphost_session_fork_test.go` (the panel's part, its move
on the event stream, start, Continue, a prompt and stop with the
cookie, nothing without it) and `tools/pagetest/shortaddress.mjs`'s
Continue rows.
