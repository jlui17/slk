## Jump and search

Jump and search (`threadpage_jump_fork.go`, `threadpage_search_fork.go`,
`channelfinder/pagerank_fork.go`, `internal/gui/jump.go` and `search.go`,
`jump.js`, `search.js`):

- **Both are the page's own.** Neither opens slk's finder or search in
  the terminal, and neither moves slk's mode or focus.
- **Jump opens with `Ctrl+P` or "Jump to…"** at the top of the list.
  `Ctrl+P` is slk's other key for its finder, and the one the page names
  (the key line, the button, All keys): terminal-browser keeps `Ctrl+T`
  for a new tab. `Ctrl+T` works where the browser passes it, unnamed.
  The arrows or `Ctrl+N` / `Ctrl+P` move, Enter or a click opens, and
  Esc or a press beside the panel closes.
- **slk ranks Jump with its finder's own filter.** Each open sends
  `jump-list`. The jump part's feeder then copies the finder's rows
  (`PageCopy`, with the sidebar's unread set as `Ctrl+T` takes it) and
  each conversation's look from the list. `GET <token>/jump?q=` ranks
  that copy with the finder's `filter` (`Rank`) on the server's
  goroutine, 500 rows at most.
- **Jump asks Slack as the finder does.** Once typing pauses for the
  finder's debounce (the jump part carries it), the page asks again with
  a `POST <token>/jump?q=`, which passes the four write checks, and slk
  calls `SearchRemote` for the query. A GET only ranks slk's copy and
  calls nobody. The newest answer stays for
  later queries, as `SetBrowseable` keeps it, and an older answer that
  comes late changes nothing. Rows found this way are kept for Enter
  and never join slk's finder.
- **Enter is the finder's Enter** (`pageJump`). Threads shows slk's
  Threads view. A conversation the user is in goes through
  `openChannel`'s switch in the same step. A channel the user is not in
  goes through `openChannel`'s join and stays Pending until Slack
  answers, and a failure says Slack's reason.
  `TestPageJumpMatchesTheTerminalFinder` types the same letters into
  both finders and compares the lists, and
  `TestPageJumpMatchesTheFindersEnter` compares what Enter changes in
  slk.
- **Search opens with `Ctrl+F`** in the conversation's column, where
  Threads, Activity and Drafts show, by the same mechanism
  (`slk.cover`, below): it never moves what slk shows, and Esc goes back
  to it. Under 1280px it takes the column back from an open thread, as
  a view does. While it shows and the keyboard is in its column, the
  key line is search's even with the cursor out of the field, and those
  keys work there; `?` and the Jump key work over it.
- **Each Enter runs one search.** `POST <token>/search` takes the query
  as typed and runs `SearchWorkspace` on the server's goroutine, so
  every modifier Slack's search takes (`from:`, `in:`, `before:`) works
  as in the terminal. Nothing searches while the user types, and no
  second search starts while one is running, as in slk. An Enter on
  another query meanwhile is not lost: the page says it is next and
  runs it once the first is answered. Results never stand under a query
  they are not for: with the field changed since, the count names their
  query. The answer goes only to the page that asked.
- **Results show as messages.** Each sits under a line that says where
  and when it was, with the words the terminal's search lights up
  marked (`workspaceHighlightTerms`, `HighlightSearchTerms`).
- **Enter or a click on a result is the search's Enter**
  (`pageOpenSearchResult`). In the conversation slk shows, the message
  is selected through `completePendingLinkNav`. In another conversation
  slk knows, the message waits in `pendingLinkNav` while slk switches
  there. A channel the user is not in is refused, where the terminal
  shows a toast.
- **Both are refused while the terminal is busy** (`pageTerminalBusy`).
  The refusal uses the same words as opening a conversation from the
  list.
- **Cost.** One Jump open copies the finder and the list's looks once
  on the update loop: 0.24 ms at 300 conversations
  (`BenchmarkPageJumpOpen`). Each search after that runs off the loop
  (0.11 ms, `BenchmarkPageJumpSearch`). Until Jump first opens, neither
  part does anything but compare a counter or a team.

Rejected for Jump and search:

- **Ranking in the page's script.** The finder's tiers, last-visited
  order and rules for deactivated DMs would drift in a copy.
- **Opening slk's own finder or search.** Both move slk's mode and take
  over the terminal.
- **Search, or Jump's ask of Slack, as a GET.** Each spends a Slack
  request under the user's account. Any page in the browser can make a
  GET, so both are POSTs under the write checks. The origin checks alone
  on a GET would not do: a same-origin GET carries no `Origin`, and
  Chrome sends `Sec-Fetch-Site` only to a trustworthy origin, which
  `http://<backend>.orb.local`, the page's address in docker before it
  moved to `localhost`, was not.
- **Results through a part.** Every page would get them, and the store
  would hold them.
