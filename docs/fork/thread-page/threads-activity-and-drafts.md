## Threads, Activity and Drafts on the page

Threads, Activity and Drafts on the page (`threadpage_views_fork.go`,
`threadpage_threadsview_fork.go`, `threadpage_activityview_fork.go`,
`threadpage_draftsview_fork.go`, the views' `page_fork.go` files,
`internal/gui/views.go`, `threadsview.go`, `activityview.go`,
`draftsview.go`, `views.js`, `views-*.js`, `views.css`):

- **One state: the page shows the view slk shows.** While slk's
  messages pane shows Threads, Activity or Drafts, the view's part
  (`view-threads`, `view-activity`, `view-drafts`) takes the
  conversation's place in the channel column, with its header and no
  box; every other view part is empty. `pageViews` is the table: a
  later view (an app's Home) is a row there, a feeder in
  `threadPageParts` and a part in `internal/gui`, and `views.js` takes
  its script from `slk.viewDefs`. slk's own search in the terminal
  covers any view (`shownPageView`), and the page then says so in the
  column, as for an app's Home.
- **One place, one way back.** The column shows one thing: the
  conversation, slk's view, or the page's own search, which
  `slk.cover({head, body, closed})` puts over whatever slk shows. The
  page's search goes on Esc (`slk.cover(null)`), and when slk moves
  (another conversation, view or thread), so the column always comes
  back to what slk shows, scrolled where it was and with its selected
  row. slk's views have no Esc in slk, so on the page
  too they are left by opening something else. A thread opened from a
  view under 1280px names the view in its back link ("‹ Threads"), and
  `q` goes back to it.
- **The list marks what the column shows**: the conversation's row, the
  view's row, or no row while the page's search covers the column.
- **The list's top rows are the sidebar's**: Threads with the count of
  threads with new replies, bright; Drafts with how many drafts, grey;
  Activity with the unread items addressed to the reader in the amber
  pill. The row of the view slk shows is filled. A click or Enter on one
  sends `open-view`, which runs Enter on the sidebar row
  (`pageOpenView`): the sidebar's cursor goes to the row and the view's
  own `…ViewActivatedMsg` goes into its reducer, keeping slk's focus.
  Threads' activation opens its selected thread, as in the terminal.
  Refused while slk is busy in the terminal (`pageTerminalBusy`), and
  Drafts with draft sync off, as the sidebar refuses it.
- **Each view's feeder keys on little and returns early.** A view's
  `Version()` moves on every cursor move in slk's view too, so when only
  it moved the feeder compares the rows it last fed with the view's
  (`slices.Equal` on the summaries, `PageRows`, the drafts' rows and
  ids) and returns: a cursor move renders nothing. Threads shows a
  window of `threadsWindow` (50) rows, widened by 50 as the reader nears
  its end, and once it holds every loaded row, slk asks Slack for its
  next page by the call its own view makes (`threads-more`,
  `RequestNextPage`, `ListFetch`). The page asks once per row count:
  again only after slk gave more rows, or refused or failed the ask.
  Activity holds at most 50 items and
  Drafts a few, so they show all of theirs.
- **Rows say what slk's rows say.** Threads: where, when it started,
  who started it and its first message, and the replies line as the
  channel draws it ("new replies" in amber beside a dot). Activity: the
  card's author and its "what, where" (`PageRows`, held to the card's
  own words by `TestPageRowsHeadItemsAsTheCardsDo`), when, "unread" in
  amber, the message. Drafts: the destination, age and marker slk's row
  shows, over the text. `TestPageViews_RowsAreSlksRows` holds the rows,
  their order and their unread marks to the views'.
- **Enter or a click on a row is the view's Enter**, for the row the
  page names, with the view's cursor moved to it: `threads-open` runs
  `openSelectedThreadCmd` past its dedup (`handleEnter`),
  `activity-open` the same `ActivitySelectedMsg`, `drafts-open`
  `jumpToDraft`. slk's focus stays where it was. Each is refused while
  slk is busy in the terminal. The `*MatchesThe…Enter` tests run both
  ways through `App.Update` and compare what slk shows. A click on a
  mention in a row's text is a click on the row, in the Inbox too: slk
  draws a person's mention as a button, which opens the person's card
  only in a message (`people.js`), and the row's click left out every
  button, so a click on "@Rowan Ashby" at the start of an Activity row
  did nothing (`commit-keeps.mjs`, the Activity row pressed with no
  commit, once the fixture drew the mention as slk does).
- **The views' other keys** are actions where slk has them: in
  Activity `U` (`activity-read`, toward the state the page asks for,
  Pending until Slack answers, put back on its refusal) and `u`
  (`activity-unread-only`), which the view's header also shows as a
  button, "Unread only", drawn in Go from the view's state: pressed
  and led by a check while it is on, so the view says it is filtered
  when the key line does not show. A click on a header button that
  names a key of the view (`data-key`) does what the key does
  (`views.js`); in Drafts `d` asks under the draft on the
  page, then `drafts-delete` runs the step after slk's prompt
  (`reduceDraftDeleteConfirmed`), Pending until Slack answers. slk's
  prompt never opens. A delete empties slk's box for the draft, so it is
  refused while slk is busy in the terminal, as an open is. It names
  what the row showed (`shown`, a hash of the row's conversation, kind
  and text, not its age) and slk refuses it when the draft no longer
  shows so: edited on another device after the page asked, the question
  was about other words. The Threads
  view has no other keys in slk. A press on a row's button for a key
  (an item's Mark read, a draft's Delete) brings the keyboard to the
  view first, wherever it was, as a press on the row does
  (the `go` of `slk.columns`): the question holds only while the keyboard is in
  the view. The page's own rule brings it there at the mouse's release
  only from the list or another column with the cursor on no control;
  from the pinned sidebar, or with the cursor in the thread's reply
  box, the draft's question was dropped as it was asked, and the press
  did nothing (`views.mjs`).
- **Cost**: a `j` / `k` in the Activity view with a full feed costs
  0.5 µs with no page and 8 to 11 µs with one reading (`PageRows`
  rebuilt and compared, all of it); in the Threads view a move also
  opens the thread under the cursor, in slk (40 to 60 µs) and on the
  page (about 100 µs, the thread part).

Rejected for the views:

- **Keying on `Version()` alone.** Every cursor move in a view would
  render it.
- **A content version on each view**: each marks itself dirty from
  every setter, cursor moves among them; splitting them takes a hook in
  each upstream setter.
- **The search results in the same part.** Search has its own worker
  and answers only the page that asked; it only covers the column.
- **Search over the columns, as a layer of its own** (how the search
  branch first drew it): from 1280px Threads opens a thread beside it,
  and the layer covered that thread, and its Esc and the views' way back
  differed. One place (`slk.cover`) gives every view one way back.
