## The Inbox, and the agent's state on a thread

The Inbox, and the agent's state on a thread (`threadpage_inbox_fork.go`,
`threadpage_agents_fork.go`, `internal/cache/inbox_fork.go`,
`internal/gui/inbox.go` and `agents.go`, `inbox.js`, `agents.js`,
`inbox.css`, `agents.css`):

- **A view of the page's own.** slk has no Inbox, so the page has its
  own, as it has search: the list's first row opens it over the
  conversation's column (`slk.cover`, reached from the list through
  `slk.ownViews`), and Esc, or slk moving elsewhere, goes back. The row's
  amber pill counts the rows that wait. The Inbox shows the workspace slk
  shows, in four groups, each conversation or thread in one group only:
  Waiting for you, Agents working, New in Slack, Earlier today. A row
  says where, why (a word beside its own shape: amber for what asks
  something of the reader, blue for an agent at work, the ink's colours
  for the rest), when, and who wrote what. An agent's three states are
  drawn as its pinned row draws them, from the same table
  (`pinnedShapes`): Waits for you the amber pause bars, Working the blue
  arc that turns, Done the bare check in the ink. Before, Done was an
  amber circled check, which is the sidebar's Settle, and Working a blue
  dot.
- **Where each reason comes from.**
  - *Mentioned you*: the cache's `counted_mentions` (the mentions slk
    counted as they arrived, joined with the message for its author and
    text), and the Activity feed's mentions (`at_user`, `at_user_group`,
    `at_channel`, `at_everyone`) for mentions in threads, which
    `counted_mentions` leaves out unless broadcast; only those from the
    last 24 hours, as the cache's asks, since the reader's answers are
    read back only that far.
  - *Direct message*: `counted_mentions` too, which holds every message
    from others in a DM or group DM. A DM with an app is not an ask.
  - *Waits for you*: the tracked agent thread is blocked
    (`agentSidebar`, `effectiveState`).
  - *Done*: the tracked thread is idle with replies the reader
    has not read. The Inbox keeps it from then on, in memory, so reading
    does not close it.
  - *Working*: the tracked thread while it works, and every thread an
    assistant says it composes in (`AssistantStatusMsg`), until it says
    it stopped or says nothing for 10 minutes.
  - *New in Slack*: every other conversation the list shows unread,
    with its newest cached message.
  - *Earlier today*: where the reader wrote, or marked a row done, since
    local midnight, with nothing waiting or working there now.
  - What an author hidden in slk (`:suppress`) wrote is left out, as the
    terminal's panes leave it out: their ask does not wait or count, and
    no row shows their words (`TestInbox_LeavesOutHiddenAuthors`).
- **The leaving rule.** A row stays while one of its reasons is open. A
  reason closes when the reader answers it: a message of theirs after the
  ask where it was asked (the conversation, the thread, or the thread a
  conversation's ask starts), or their reaction on the asking message.
  Reading closes nothing. `e` marks a row done (`inbox-done`): the
  cache's `inbox_done` keeps the newest ask the row held, so a newer ask
  brings the row back; marks go after 7 days. A row shows its strongest
  open reason (agent waits, mention, direct message, agent finished), and
  Waiting is sorted by it, then newest first.
- **Keys.** `j`/`k`, `g g`, `G` move; Enter or a click opens the row
  (`inbox-open`) by the path a search result's Enter takes, at its
  message in its conversation or thread, or by the list's Enter for a
  conversation slk knows no message of; it is refused while slk is busy
  in the terminal, and the Inbox goes once slk has opened the row,
  unless the reader went on since.
  Opening is opening in slk: slk's usual read marks follow, as after
  Enter in the list or on a search result, so the conversation reads as
  read in Slack once slk's rule marks it (a row that waits stays: the
  Inbox does not close a row for being read). `e`
  marks the selected row done (not refused while busy: it moves nothing
  in the terminal), and a row that waits has a button for it ("Mark
  done (e)"), in room the row keeps at the right of its message, shown
  while the row is selected or under the mouse. It is drawn as a pinned
  row's own buttons are (24 px square, a 1 px edge, the open row's
  fill, the bold ink under the mouse): with no edge and no fill its
  check read as the row's state. slk answers a mark with the
  sidebar's notice ("Marked done", the row's name, Undo; an agent's row
  is named by its task as the Inbox draws it, `InboxRow.NoteLine`: one
  plain line, never its mrkdwn markers), in the commit
  that takes the row out of Waiting and one off each count, so the page
  draws the notice and the list together (`inbox.mjs` reads every frame;
  `TestInbox_DoneByHandNoticeComesWithTheRowGone`), and its Undo
  or `u` takes the mark back (`undo-thread-move` with the notice's id,
  `undoInboxDone`: the mark leaves `inbox_done` only while it still
  records that ask, an earlier mark of the row that it replaced is put
  back with its ask and its time (`MarkInboxDone` returns it), so a
  mention marked done before does not wait again, and an agent's
  finished reply it closed waits again), as `e` and `u` do on a pinned
  thread. With no pinned sidebar
  (the slk look, or the pins not read) there is no notice and no Undo.
  The keyboard coming into the Inbox with no row selected starts on the
  first row, so Enter has a row to open. A key that names a row no longer fed, or another
  conversation or thread than the row's, is refused. All keys has an
  Inbox group. `a` and `A` are the terminal's here too, the next and
  previous unread conversation; the Inbox's keys stand aside while any
  layer is open, as the pins' and search's do.
- **Done marks only what the reader sees.** `e` acts at once, with no
  question, so it holds the rule a question holds (`slk.ask`): the page
  sends it, from the key or its key line hint, only for the selected
  row with at least half of it on screen and no layer open; and it names
  the newest ask the row showed (`data-ask`), so slk refuses a done on a
  row that holds a newer ask by then ("That row changed since the page
  showed it"), and an ask the page had not drawn is never marked.
- **The page's rules, as a view's.** The Inbox goes through the choke
  points every script does (page.js "The reader's act"): its keyboard
  row is a `slk.rows` list named `view inbox`, so the checks that walk
  the views walk it (held keys in `layers-held.mjs`, modifiers in
  `layers-mods.mjs`, redraws in `rows.mjs`); its key line hints act on the row as the click lands, and
  only while it is the selected row, on screen, with the keyboard in the
  Inbox (`hints.mjs`); and slk's answer to its Enter is a late arrival
  (`slk.late('inbox open')`, walked by `late.mjs`): the Inbox closes on
  it, and the thread slk opens takes the keyboard (columns.js's thread
  answers `inbox-open`), only while the reader did nothing since. The
  agents strip's Reply puts the cursor in the box
  through `slk.cursor`.
- **The Activity feed is read only when asked.** The page sends
  `inbox-fetch` (quiet) when the Inbox opens and when the workspace's
  activity count moves while it shows, and slk reads the feed by the
  calls its Activity view makes (`activity.Fetch`, then the messages).
  Nothing on the update loop calls Slack. The read feeds the Inbox only:
  slk's Activity view keeps its list and the keyboard's place, so a read
  by the page never moves what the next key in the terminal acts on
  (`TestPageActionsPostedBareLeaveTheTerminalAlone` posts every action
  of the table bare and checks the terminal shows what it showed, but
  for the actions listed as moving it). One read is out at a time; a
  post while it is out reads once more when it lands.
- **Four ranks in the t3 look.** Waiting for you is a card with the
  amber edge, its name amber beside an amber count and its text in the
  full ink; Agents working is a plain group under a name in the full
  ink; New in Slack's name is lighter and its text muted; Earlier today
  is quiet, its rows one line each in the muted ink. With nothing
  waiting the card stays, says "Nothing waits for you." and drops the
  amber. A row's first line is where it is and its note (the agent's
  task, "2 new", how long an agent has worked), with why and when at
  the right, as T3 sets a thread's state. In the slk look the Inbox is
  drawn as slk's views are, each group under a rule.
- **The agent's state on a thread.** The `agents` part names each thread
  slk knows an agent in, with its state. The page puts a pill (the
  state's word and shape, and the task's title) on the replies line
  under the thread's first message in the channel, and a strip over the
  open thread: the state, the agent, the title, and Reply, which puts the
  keyboard in the thread's box. There is no Approve or Deny: slk cannot
  answer an agent's prompt.
- **Cost.** The Inbox's feeder keys on counters: messages that arrived
  or went in the active workspace and the reader's own reactions
  (`msgGen`), the read state (`readStateGen`), done marks, and the day.
  Only when one of them moves does it read the cache (four queries) and
  the read state. A move of the Activity view's version, which a cursor
  move there makes too, has it compare the feed's mentions and return
  when they are the same. The agent's state, the composing threads and
  the minute ("working 3 min", the window's edge) are in memory. Every
  page feeder reads the clock once per update (`threadPage.now` and
  `day`, set in `followThreadPage`): a clock read costs about what a
  feeder's early return does, and the two new feeders' reads would have
  slowed a cursor move with a page open by 0.12 µs. A cursor move costs
  what it did before the Inbox (0.69 µs in a thread, 0.76 µs in a
  channel, with a page open: `BenchmarkThreadPageCursorMove`,
  `BenchmarkChannelPageCursorMove`). After a message, the four queries
  take 1.2 ms on a busy cache (200 channels, 60,000 messages:
  `BenchmarkInboxQueries`), on the update loop, and the Inbox's rebuild
  and render 0.16 ms (`BenchmarkInboxBuild`).

Gaps, and what stands in for each:

- **Before the cache, slk knows no asks.** `counted_mentions` keeps 24
  hours and starts when slk does. A mention or direct message from
  before shows from the read state alone (a mention badge): the row is
  the conversation, with its newest message for a DM and none for a
  channel, and it closes when the reader reads the conversation, the one
  row reading closes, since slk has no message to see an answer to.
- **Answers slk did not see**: a reply or reaction made while slk was
  not running, and not in the cache since. The row stays until the
  cache has it, or until the reader marks it done.
- **A mention in a thread older than 24 hours is not in the Inbox**,
  even while Slack still calls it unread: an answer from before the
  window would not close it.
- **Mentions in threads wait for the feed.** Until the Inbox first opens,
  slk has not read the Activity feed, so a mention in a thread is not in
  the list's count.
- **Done lives in memory**: it is lost when slk restarts, and
  it is noted only while a page reads.
- **Only the tracked thread has every state.** Another agent shows only
  while it says it composes (Working), and only if slk was running when
  it said so. Tracking an agent's thread needs herdr.
- **A thread's row says "Thread"**, not who started it: the cache's ask
  names only the thread's ts.
- **A rename or a mute in the list** reaches the Inbox at its next
  rebuild.
- **The 10 minutes after which a quiet assistant leaves Working is a
  guess.**
- **The threads where an agent works drop stale entries only while a
  page is open**: the 10-minute expiry runs in the Inbox's feeder, so
  with no page an entry stays in memory until the next page reads.
- **Marking a row done writes the cache on slk's update loop**, so if
  another slk holds the cache's write lock, `e` can hold slk's screen
  for up to the cache's 5-second busy timeout.
- **The t3 Inbox is not the concept mock's.** The mock's rows carry the
  agent's task and what it is doing in a chip under the message; here
  the task is the row's note on its first line and what the agent says
  is its text. The mock's strip has Approve and Deny, the agent's branch
  and its diff, and Show beside; slk has none of them, so the strip has
  the state, the agent, the task, what it says, and Reply. The mock's
  list ends in the agents that need the reader; the page's list does
  not, and Working is a still dot where the mock spins.

Rejected for the Inbox:

- **An Inbox in slk's terminal, fed to the page as one of slk's views**:
  slk has no such view, and the page's own changes nothing in the
  terminal.
- **Closing a row when it is read**: reading is not answering, and a row
  that waits would go the moment the reader glanced at it.
- **Reading the cache on every update**: a cursor move would run four
  queries. The counters move only with what the queries answer for.
- **Fetching the feed from the feeder**: a feeder cannot return a
  command, and fetching on every badge change while nobody looks would
  spend Slack calls for nothing.
- **Done marks in memory**: they would be lost on a restart, and the
  rows would come back.
- **`a` as "next row that waits"** (the Inbox's first key): everywhere
  else `a` is the next unread conversation, on the page and in the
  terminal, and every row that waits is in Waiting, the first group, so
  `g g` and `j` reach them.
- **A question before done**: a row marked done comes back with its
  next ask, and Slack marks Activity items done without asking; the
  check at the key holds what a question would.
- **The t3 look's Inbox rules inside `inbox.css` and `agents.css`**,
  each behind the look's attribute: the slk look's files would carry
  both looks. `look-t3-inbox.css` keeps them apart, as `look-t3.css`
  does for the rest of the page.
