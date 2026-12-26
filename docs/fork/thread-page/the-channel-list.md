## The channel list

The channel list (`threadpage_list_fork.go`, `sidebar/pagelist_fork.go`, `internal/gui/list.go`, `list.js`, `list.css`):

- **What it shows is slk's sidebar** for the active workspace: its
  sections in its order (custom sections and Slack's included), and in
  each the conversations the sidebar lists, under its hidden
  (deactivated, stale, `active_only`), name filter and muted rules. A row
  has a shape for its kind (`#`, a lock, presence as a filled dot, a
  ring or a ring with a slash, a box with a group's size, a rounded
  square for an app), unread as weight and a dot, the mention badge as
  an amber pill with the number (99+ past 99, quiet on a muted row, which
  slk badges too), and muted as grey with a crossed bell. The
  conversation slk shows is filled and follows slk.
  `TestPageListMatchesTheSidebar` holds the list to the sidebar's own
  `nav` in config mode and with Slack's sections. "Jump to…" sits under
  the workspace's name, and Threads, Drafts and Activity head the list
  (the views, below); the footer holds your status ("Your status and
  presence", below).
- **Folding is the page's own.** Each section starts folded as slk
  collapses it, and a click on its name, or Enter or Space on it, folds
  or opens it on the page only. A folded section keeps the rows slk keeps
  in a collapsed one (the active conversation, and with
  `show_unread_in_collapsed` the unread ones) and its header carries the
  amber count, else a dot and the number of unread conversations.
- **`/` filters the list in place, as `/` in slk's sidebar does**
  (`listfilter.js`, `internal/gui/listfilter.go`). With the keyboard in
  the list, `/` opens a field at the list's foot, where the terminal
  draws its filter line, and every letter narrows the list: each section
  shows its matches, a folded one too, a section with none goes, and the
  keyboard goes to the first match. ↑ ↓ (or Ctrl+N, Ctrl+P) move over
  the rows and the headers that show, as the sidebar's cursor does;
  Enter opens the row (on a header or with no match it only closes), Esc
  clears, and either puts the whole list back with the keyboard in it.
  The field goes when the keyboard leaves the list. The match is slk's:
  `GET <token>/list-filter?q=` answers with the conversations of the list
  the store rendered last whose names hold the query, case and accents
  not counted (`text.Fold`, the sidebar's rule), on the server's
  goroutine; `TestPageFilterMatchesTheSidebarFilter` types the same
  queries into slk's sidebar filter and the page's and compares what each
  keeps. It moves nothing in slk and calls nobody, so it is a GET. The
  three ways to find a conversation each have one key, named in the key
  line: `/` narrows the list, `Ctrl+P` (Jump) asks slk's finder, `Ctrl+F`
  searches messages.
- **`/` in All keys searches the sheet, by the list filter's habits**
  (`allkeys.js`, `allkeys.mjs`). The sheet lists more keys than a window
  shows, so `/` there puts the cursor in a field at its top, and every
  letter leaves only the rows it finds and the groups that have one: a
  row whose label or keys hold the text (case aside, the keys as shown
  or run together, `g g` or `gg`, and `enter`, `up` or `backspace` for a
  cap no key types), every row of a group that has a word starting with
  it (`marks` is Marks, not Pins and bookmarks), and for one character
  the rows of that key alone (`r`: `r`, `R` and `Ctrl+R`), since nearly
  every label holds any one letter.
  It is the list filter's field (its class, so one look), its key and
  its Esc: Esc clears the search and leaves the field, and Esc again
  closes the sheet. Three things differ, each because the sheet is not
  a list of rows to open. The field is always drawn, with `/` in its cap
  at rest and Esc with the cursor in it, so the mouse can reach it.
  Enter has no row to open: it keeps the rows and gives the keys back
  to the sheet ("↵ Done"), where `j` and `k` scroll them, and Esc there
  still clears first. And in the field ↑ ↓ PgUp PgDn scroll, where the
  list's move a row. The key line names only what a key does now: Enter
  while a search shows rows (with none, or an empty field, it does
  nothing), and Esc as Clear with text, Back from an empty field, Close
  on the sheet. With the cursor in the field the blue edge is the
  field's, as the list filter's is, and the sheet has none
  (`haskeys.css`): two states that take `j` differently look different.
  The sheet's name and field stay at its top while rows
  scroll, and the panel hangs from the shade's top as Jump's does, so
  the field does not move when a search leaves two rows. Opened with
  the cursor on the sheet, not in the field: `open` puts it there, where
  the page's rule for a layer (`placeIn`) would pick the field.
- **Opening a conversation is the sidebar's Enter**
  (`pageOpenConversation`): slk's sidebar cursor goes to the row
  (`SelectByID`, as the finder does) and the same `ChannelSelectedMsg`
  goes into `reduceChannels`, its only reducer, in the step that checks
  the terminal is not busy, with `KeepFocus` as under
  `enter_keeps_focus`, so the terminal, herdr's tab title and the page
  move together, and an open thread closes as it does from the sidebar.
  A click on a row, or Enter on it, sends it, and the page follows slk
  to the conversation: its row filled, its header, its messages and its
  box. Its target is any conversation in the active workspace's sidebar
  (`conversationTargets`). It is refused while slk is busy in the
  terminal (above): a switch while writing there would carry the
  writing to the other conversation, and a picker or prompt belongs to
  the conversation it opened in.
  `TestPageOpenConversationMatchesTheEnterKey` holds it to Enter.
- **Cost: a cursor move in slk's sidebar renders nothing and reads no
  database.** The sidebar's `Version()` moves on every cursor move, and
  its read state is a sqlite read (175 µs for 300 conversations,
  measured on a file database). The feeder's key has two steps: while
  `Version()`, `readStateGen` (moved by `notifyReadStateChanged`, the
  one hook every read state change goes through), the workspace and its
  name are what it last fed, it returns at once; when only `Version()`
  moved, it takes the sidebar's rows without read state
  (`sidebar.PageList`, one read of the sections provider) and returns if
  they are the rows it last fed. Read state is read and the list
  rendered only when the rows or the read state changed. Measured with
  300 conversations (`BenchmarkThreadPageListSidebarMove`): one `j` or
  `k` in the sidebar costs 0.50 µs with the page closed and 13 µs with it
  open, in config mode and with Slack's sections; rendering the list
  (`BenchmarkThreadPageListRender`) costs 0.23 ms plus the sqlite read,
  and happens only on a change. A thread cursor move is unchanged
  (`BenchmarkThreadPageCursorMove`: 0.50 µs closed, 0.64 µs open).

Rejected for the channel list:

- **Keying the list on `Version()` alone.** Every cursor move would read
  sqlite and render the list (about 0.4 ms for 300 conversations, the
  sum of the two measured above); the
  store's compare would stop the page waking, not the work.
- **A content version on the sidebar**, as the thread has: the sidebar
  marks itself dirty in 53 places, cursor moves among them, so
  it would take a hook in each.
- **Calling `sectionFor` per row**: with Slack's sections each call asks
  the provider, which locks the section store and rebuilds its ordered
  list; `pageSections` asks once per feed.
