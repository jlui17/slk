## The channel view

The channel view (`threadpage_channel_fork.go`, `threadpage_send_fork.go`,
`threadpage_threadnav_fork.go`, `internal/gui/channel.go`, `channel.js`,
`columns.js`):

The page shows the conversation of slk's messages pane in a column of
its own (`#col-chan`), and `w` opens the page with no thread open. With
no thread the channel shows alone; with one, the thread sits beside it
from `slk.layout.besideFrom` (1280px, with a close button) and takes
its place under it (with "‹ #channel" to go back). The page shows what
slk shows: it never keeps a thread open that slk closed, or the other
way round.

- **Parts.** `channel-head` (the name and topic; a direct message has
  no `#`), `channel` (the messages) and `channel-box` (the conversation
  a message goes to, slk's draft for it, why slk takes none). The
  messages render through the thread's renderer, grouped by
  `core.Continues` with a divider for each day, with ids of their own
  (`c-<ts>`, `cd-<ts>`), since a thread's parent can show in both
  columns. Under a thread's parent: its reply count, "new replies" when
  slk knows of unread ones, and the time of its last reply when slk
  knows it. A "New" line stands before the first unread message, where
  the terminal draws its own (`NewLineTS`, from `unreadLandmarkAt`).
- **What feeds it.** The feeder compares the active team and channel,
  the focused pane, its `ContentVersion` (`messages/contentversion_fork.go`:
  moved by `dropCache`, `markStale`, `markRelayout`, `markChangedStale`
  and `ReplaceEphemeral`, never by a cursor move, a scroll or a focus
  change), the name and topic, the window, the Threads view's version,
  the open thread's newest reply and the day. A cursor move feeds
  nothing: `BenchmarkChannelPageCursorMove` measured 568-582 ns with the
  page closed and 710-719 ns open (`BenchmarkThreadPageCursorMove` in
  the same run: 500-504 and 643-646), with every part fed. Each
  message slk takes runs every action's `settle`, from a slice built
  once (`pageSettles`): ranging over the `pageActions` map cost a
  cursor move about 70 ns.
- **A window, not every loaded message.** The page renders the newest
  200 messages slk holds (`channelWindow`), on slk's update loop.
  Rendering every one costs, measured (`BenchmarkRenderChannel`): 100
  messages 1.0 ms, 1,000 7.8 ms, 5,000 29.4 ms; the window keeps a
  change at 0.8-1.6 ms however many are loaded
  (`BenchmarkChannelPageChange`). The reader scrolling up near the top
  asks for more (`older`): the window takes 200 more, and once it holds
  every loaded message slk loads older ones by its own scroll-up path
  (`maybeFetchOlderHistory`). Only a scroll up asks, so a message
  arriving at the bottom of a short channel loads nothing; nor does a
  scroll up that ends at the bottom, which is the browser keeping the
  scroll in range as the column shrinks (a question closing under the
  last message of a short channel did ask). While the
  window is wider the root says so (`data-wide`), and the reader back at
  the bottom asks for the newest again (`newest`): the window is the
  newest 200 once more, so a change costs what it did before the reader
  scrolled up. A window left wide grew a change's cost with it: a
  reaction with 5,000 loaded, measured, cost 1.8 ms with the window at
  200, 5.5 ms at 1,000, 9.9 ms at 2,000 and 21.7 ms at 5,000.
- **Splits.** The page shows the focused pane (`a.messagepane`, whose
  channel is `activeChannelID`): it is the one slk's keys, its message
  box and its checks act on, so what the page sends goes where the page
  shows. Focusing another split switches the page.
- **What slk shows instead.** Threads, Drafts and Activity take the
  conversation's place in the column (the views, below). An app's Home
  tab and search results put one line there naming the view ("slk is
  showing search results, which this page can't show yet.") and hide
  the box; in every case an action naming the conversation is refused.
- **Sending** (`pageSend`) runs the Enter key's channel send
  (`mode_insert.go`) through the reply's own checks (`pageCompose`, the
  reply's code, not a copy): an upload, an edit in the messages pane, a
  read-only or archived conversation (`composeDisabled`), slk's box not
  on the conversation, holding other text or a file, nothing to send, a
  slash command (which runs as in "One composer" below); then mention translation, the box emptied, the draft
  marked sent, and the same `SendMessageMsg` into the same reducer.
  Pending and failed reach the page as a reply's do, by the
  placeholder's ts. `TestPageSendMatchesTheEnterKey` sends one message
  each way through `App.Update`. A send names the conversation it was
  written for, and slk refuses it when its focused pane shows another.
- **Opening and closing a thread** (`open-thread`, `close-thread`) run
  slk's own paths: `openThreadPanel` (`openThreadForPermalink` for a
  reply shown in the channel) and `closeThreadByUser`, as Enter and `q`
  do. slk's focus stays where it was. Both are refused while slk is
  busy in the terminal (above), since each would undo something there.

Rejected for the channel view:

- **A last-reply time on `core.MessageItem`** (Slack's `latest_reply`):
  it would change upstream's history parsing and types. The page uses
  what slk already knows instead: the Threads view's rows and the open
  thread.
- **Rendering every loaded message**: 29 ms at 5,000 on slk's update
  loop.
- **Asking for older messages whenever the column sits near its top**:
  each new message in a short channel loaded older history from Slack.
