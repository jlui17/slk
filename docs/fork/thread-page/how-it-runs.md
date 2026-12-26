## How the page runs

How it runs:

- **`internal/gui` holds the page and no terminal code**
  (`TestPageHoldsNoTerminalCode` names the one function it shares).
  `Thread` is one thread's messages and the name and emoji lookups they
  need, `Box` what the reply box needs, `Outcome` where an action the
  page sent stands; `Store` renders each to the HTML of a named part
  and wakes its listeners when a part's HTML changed; `Server` serves
  them. A program with no terminal interface could feed the same
  `Store`.
- **The store holds named parts, each with its own version**: `head`
  (the column header), `thread` (the messages), `box` (the thread a
  reply goes to, slk's draft, why the box is off) and `outcomes` (where
  the page's actions stand); the list, the channel view and the actions
  on messages add `list`, `channel-head`, `channel`, `channel-box`,
  `links`, `emoji`, `edit`, `gone`, `more` and `forward`, each
  described below. A part's
  version moves only when its HTML differs from the one held, so a
  refused send moves `outcomes` and re-renders nothing else. Each part
  has one `Set` call in `internal/gui` and one feeder in `internal/ui`
  (`pagePart`, listed in `threadPageParts`) that compares a small key of
  what it last fed, so a cursor move feeds nothing.
- **One hook feeds it, and only for a reader.** `App.Update` calls
  `followThreadPage` after every message. Until the first `w` or `W`, and
  whenever no page holds the event stream open (`Store.Reading`), it
  returns at once and renders nothing. With a page reading, each part's
  feeder compares its key with what it last fed; the thread's is the
  thread panel's channel, thread and `ContentVersion()` (and the day,
  for "Today"), and it calls `Store.SetThread` on a difference. `ContentVersion` (`thread/contentversion_fork.go`) moves
  on every path that has the terminal pane draw a message again
  (`dropCache`, `invalidateLayout`, `markStale`) and not on a cursor
  move or a scroll, which move only `Version()`. A focus change,
  turning reaction navigation on or off, a theme change and an arriving
  image move it too, so each renders the thread for a reader (3.9 ms at
  1,000 replies); the store wakes the page only when a part's HTML differs. A page that starts
  reading has the store signal the App's channel
  (`Store.NotifyReaders`); the first `w` or `W` starts a command that waits on
  it (`listenThreadPage`), so nothing runs before, and
  `reduceThreadPage` waits again. The Update the signal brings feeds
  the reader every part as it is, even when it is what was last fed,
  since a reload finds the store emptied, and then says so
  (`Store.Fed`). The store starts empty, empties every part (and moves
  its version) when the last reader leaves and keeps none that a `Set`
  was rendering as it left, so a page that connects never shows a
  thread from before. A page that connects after that (a reload, a
  reconnect) is told the versions only once fed, or after a second
  (`feedWait`) if slk is too busy to feed: told them at once, it read
  every part empty, dropped its selection and its place, and opened
  again at the newest message when the feed came. A `Set` renders
  before it returns and keeps only the HTML, so the panel's live maps
  are read on the UI goroutine and nothing is copied. Measured on a
  1000-reply thread: a cursor move with the page open cost 4.2 ms when
  every move rendered the thread (3000 replies: 11.7 ms), and costs
  0.64 µs now, 0.50 µs with the page closed;
  `BenchmarkThreadPageCursorMove` keeps it.
- **The server starts on the first `w` or `W`**, on a free port of `127.0.0.1`,
  or on every interface at the port of `SLK_THREAD_PAGE_ADDR` when a
  relay names one (see the URL host below), with every path
  under a random 128-bit token, and stops when slk exits. slk sends
  what changed as commits: each is one update of slk's, with every
  part it changed, slk's place counter, and who made it (`by`: the id
  of a request of the page's, `terminal`, or nothing). The event
  stream (`events`, server-sent events) names the last commit and the
  slk that counts it (`event: commit`, `{"version":12,"process":"…"}`);
  the page fetches every commit after the last it applied in one
  request, naming the slk that made it (`commits?since=N&process=P`;
  its `lines=1` is in "A commit sends the lines that changed"),
  and applies each in its own `slk.watchTyping`, in order, so one
  update's parts are never split across applies and no part rendered
  before a change lands after it. A page further behind than slk's log
  (16 commits), one that comes back after the last page stopped
  reading, or one whose slk started again, gets a snapshot: every part,
  by no one. Before this, the
  page fetched each part on its own (`part/<name>`) as the stream named
  its version, so one switch of slk's woke the stream ten times and
  the page could apply its request's outcome in one batch and the new
  conversation in the next, which took his own switch for slk's move
  or blessed a stranger's change. It swaps
  in only the messages that differ, so loaded images stay, keeps the
  reader's place, and stays at the newest message only when the reader
  was already there.
- **One update is one commit, and each commit names its author**
  (`internal/gui/commits.go`, `threadpage_commit_fork.go`). The page
  decides whether a key acts by asking whether the reader made the last
  change of what his keys act on, so it must see each change of slk's
  whole, and who made it. The store is batched from the first `w` or `W`:
  a `Set` holds its part until `followThreadPage` commits at the end of
  the Update, which moves the store's version once, keeps the commit
  (its version, its author, slk's place counter before and after it, the
  HTML of each part it changed) and wakes the stream once. The counter
  is a pair, `{"process","n"}`: a random id slk draws at start and a
  number that starts at 0, so a counter from before a restart of slk
  never matches one after it, even at the same number. The author is the id of the
  page's request the Update handled, or whose commands answered with
  its message (`pageCausedMsg`), `terminal` for a key or mouse message
  of slk's terminal, and nobody for anything else. slk's place
  (`pagePlace`: workspace, conversation, open thread, view and the
  app of a Home, the page's form and its step, the page's edit, and
  every move slk keeps to make later: a thread close an upload put off,
  a permalink's pending navigation, a startup link's and the finder's,
  and a conversation slk asked Slack to open, which it switches to when
  Slack answers)
  moves a counter in the commit that changed it. A deferred move is in
  the place because the page must hold from the moment slk takes it on,
  not only when it lands; `TestDeferredMovesArePartOfThePlace` walks
  `App` and the ui structs it holds, and fails on a field whose name or
  type says it holds something for later (pending, later, after,
  deferred, queued, scheduled, inflight) that is neither in `pagePlace`
  nor on its list of fields that are not moves, each with its reason. It
  skips the place itself (`threadPage.place`, the copy as of the last
  commit). A field named otherwise escapes it. The stream's event `commit`
  says the last version; `commits?since=N` answers every commit after N,
  in order, from a log of the last 16 that exists only while a page
  reads, or one snapshot of every part with no author when the log does
  not reach back (a reconnect after the last reader left moves the
  version past the log). A version counts only in the slk that made
  it. Every slk counts its commits from 1, so a page left open over a
  restart holds a number the new slk may be past, at or behind, and
  only behind did the numbers alone give it a snapshot: past it (the
  first slk had made few commits, so the new one's first few passed
  the page's number before its ask arrived), the page got the new
  slk's later commits without the conversation its first commit held,
  and kept the old slk's messages for good; at it, the page asked
  nothing. So the event names slk's process beside the version, the
  page asks when either is not what it applied, and its ask names the
  process of the last commit it applied (`&process=P`): slk answers a
  page that names another process with a snapshot, whatever the
  numbers (`TestServerGivesASnapshotToAPageOfAnotherSlk`,
  `restarted-slk.mjs`). A page that names none has applied nothing and
  asks from 0, which the numbers answer in full. Rejected: the page
  dropping its number when the stream names another process, with slk
  deciding by numbers as before, since an ask sent on the old
  stream's word can reach the new slk (a tab frozen over the
  restart). The new slk's snapshot holds only the parts it has set:
  what its feeder sets for a page that joins, and none of the lists
  slk feeds when asked (the finder's `jump`, `emoji`, `complete`,
  `forward`, `people`, and `hidden`, `pins`, `draft-preview`). A page
  that had one open kept the old slk's copy: the finder open over a
  restart showed the old rows, and typing changed nothing, since
  `jump?q=` answers 404 until the new slk is asked for its list. So on
  a snapshot of another slk the page applies an empty fragment to each
  part it has seen and the snapshot lacks, after the snapshot's own,
  which is what slk does to its parts when the last page stops
  reading: each part's owner treats it as let go, and an open finder,
  emoji picker or completion list asks the new slk again. That ask is
  posted from inside the apply with no act behind it, and names the
  counter of the commit being applied, not of the one before (the old
  slk's, which the new slk refuses with "slk moved; nothing was
  sent."). `restarted-slk.mjs` holds both, on the finder and the emoji
  picker. Not covered, and the same when the same slk empties the
  part: `forward-list` and `people-list` are not reads, so the page
  may not post them with no act (`postedAlone`), and an open forward
  finder or people picker says "The page sends this only for your own
  key or click." until he opens it again; the hidden people menu and
  the pins view have no ask of their own on an emptied part, and show
  no one hidden, and "Asking slk…", until he opens them again.
  Measured in the parity world: a conversation
  switch from the page was 10 wakes and 11 part fetches over six
  updates, and is now 2 commits; the largest part, a channel of 1,000
  messages, is 114 KB at the page's window of 200 and 568 KB scrolled
  through all of them, so the log holds at most about 9 MB more than
  the store. Rejected: per-part versions with `X-Versions` (the page
  applied halves of one update apart, and mixed two in one apply), and
  one merged set of parts with one author over the span the page
  missed (two authors in the span made it say nobody, and it could not
  tell the page which change was whose). No hook opens the batch: every
  `Set` runs inside an Update on slk's loop, so committing at its end
  is enough. Each row of `pageActions` that may move the place, in its
  own update or a later one, is marked `moves`, served to the page as
  `<meta name="moves">` beside `posted-alone`;
  `TestPageActionsNotMarkedMovesLeaveThePlace` does every parity row on
  the page and posts every action bare, and fails when an unmarked
  action moves the place. An action whose switch lands a step later (a
  link, back and forward, a row of Activity or Drafts, a pin, a pasted
  link, a Jump that joins first) stays pending until it lands
  (`landsLater`, `threadpage_lands_fork.go`): its commands' answers go
  through `landing`, which turns the switch into `pageSwitchMsg` carrying
  the outcome it settles, and settles with the last answer when no
  switch comes, a timer not waited for. So the outcome and the move are
  one commit, by the request. A form a run or a press of the page's
  opens comes from Slack's socket, not from the request's commands; slk
  ties it by its client token or its ask, and that commit names the
  request (`threadPage.tiedTo`); a press on an app's Home keeps its
  request's id on the click (`homeClick.pageID`) for the same tie.
  Measured before: each of these settled `done` one commit before its
  move. The redraw of a form the page submitted, with slk's own
  errors or the app's, names the submit, in its own update or a later
  one; a view update the app sends on its own names nobody. A view the
  app pushes or updates to after a submit it took comes over the socket
  like any other, so slk cannot tell it is the submit's answer, and
  names nobody. A terminal key's switch most often lands a step later
  too (Enter in the sidebar, ctrl+p, a workspace's number): while a page
  reads, `terminalCaused` (`threadpage_terminalcause_fork.go`, one hook
  in `App.Update`) holds the answers of an update that handled a key or
  click as `terminalCausedMsg`, down the chain for 10 s as the page's
  own chain, so their commits name `terminal`, with `age`, the
  milliseconds on slk's clock from the key to the moment the server
  writes the commit to the page (reckoned in the handler, not kept in
  the log, and the answer is `no-store`, so a commit read late or from
  a cache never looks fresh). The key's time is slk's clock when
  `App.Update` takes the key, before any reducer runs (one hook line,
  `threadPage.updateAt`), the same for the key's own commit and its
  chain, so the time slk spends on the key never makes it look newer.
  Known limit: slk stamps a key when its Update takes it, not when it
  is pressed, so a key that waits behind
  a stalled loop for more than the page's second, with a page action
  sent in between, looks newer than it is. A lower bound slk could
  prove instead, not built: read the terminal through a reader
  (`tea.WithInput`) that stamps each `Read`'s return; a key's bytes
  arrived after the previous `Read` returned, when that one did not
  fill its buffer. bubbletea does not say which `Read` a key came from,
  so the bound is exact only while one `Read` is outstanding. A timer,
  Slack's socket and a page request never start one, and the chain ends
  at bubbletea's own messages and at a timer, as a text cursor's blink
  would carry it on. Measured before: of the terminal's moves only
  opening and closing a thread and leaving Activity named the terminal;
  every switch came with no author. Rejected: naming the terminal for
  any update within a time of its key (a Slack message landing then
  would have been the terminal's). The page's own chain ends at a timer
  too: nothing the reader waits on comes through one (the presence wait
  and the mark flush settle by what their message names, and a toast's
  clear is no one's). **A move of slk's place is a request's only when
  the request was sent as one that may move it.** `commitThreadPage`
  sends a commit that moves the place under a page request's id only
  when the request is marked `moves`, or is a send or a reply whose text
  is a slash command (`pageActionMoves`, by `pageSlashCommand`, the
  test `pageCompose` runs the text with), or slk tied the commit to it;
  any other move in a request's update is no one's: the page follows it
  as it follows any move of slk's, and a box it gave another thread
  refuses its first send once ("The one send guard"). It came from
  gate 4: Slack's delete of a
  thread's parent while the reader's file uploads put the close off to
  the upload's answer, the reply's own update, which named the reader as
  the author of Slack's move (from the terminal, `terminal`). That close
  now runs as its own update outside every chain
  (`threadpage_closelater_fork.go`), and the flag that puts it off stays
  set until that update, so the place does not move in the upload's
  answer. The other places slk keeps a move
  to make later: `pendingLinkNav` (a permalink's message or thread, made
  when the conversation's messages land) is made in an answer of
  whoever opened the link: a mover's request (a press of a link button
  on an app's Home from the page is one), a terminal key, or no one
  for `slk open` and a startup link; `pendingFinderPermalink`
  is made in an answer of the finder's Enter, the terminal's; the debounced
  thread open of a cursor move comes after a timer, so no one's (the page
  holds).
  **A mover settles in the commit of its last move.** A link that names
  a message or a thread switches the conversation, then opens the thread
  when the messages land: the outcome waits for the navigation
  (`pageNavLanding`) and settles `done` in the update that ends it when
  slk shows what the link names (the message selected or the thread
  open); it fails with "slk went to another conversation before the link
  opened." when something else replaced it, and with "slk could not open
  the linked message." when slk dropped it unfound, where the terminal
  toasts. A link slk cannot open itself (a conversation it does not
  have, a workspace it is not signed in to) goes to the browser, as in
  the terminal, and moves nothing: it is `done` when the browser opened,
  and fails with "slk could not open the link, in slk or in the
  browser." when it did not (`ToastMsg.landFailed`: the opener's "Failed
  to open link" as the move's last answer). The sentence names no
  cause, because the opener's answer does not say why slk handed the
  link over, and a link button on an app's Home ends there too. A press
  on an app's Home settles when its answers do, the same
  as a link, and a link it opens into another workspace goes to the
  browser, as Enter's does, and moves nothing. A form slk ties to a
  request settles in the commit that opens it.
  **Every page action names the place it was sent from** (`place`, the
  same pair as a commit's; an upload names it in its query), and slk
  refuses one that names another, with "slk moved; nothing was sent.",
  at the one entry of page actions, after it drops an unknown type and a
  resend of an id it took, and before any other check (`refuseOldCounter`).
  Without it a reply typed into one thread could land in another that
  slk switched to while it was in flight. The rows exempt carry
  `anyCounter` and its reason: the draft, its preview and the
  completion list write to the box of the conversation they name,
  wherever slk is, and showing slk's pane is herdr's, not slk's place.
  `TestEveryPageActionNamesSlksCounter` posts every row with six wrong
  counters and fails on a row that is neither refused nor marked.
  **A form with no client token** (a shortcut's or a slash command's
  form, which Slack opens with none) is tied to the page's ask only
  while that request is still pending; once it has settled, a form
  that comes is no one's. **Leave, hide and delete of the open thread's
  parent never move under their id.** `/leave`, `/close` and `/part`
  are slash commands slk refuses, so they move nothing. Hiding an
  author leaves the thread open. Deleting the parent from the page asks
  Slack, and the thread closes when Slack's echo of the delete comes,
  the same path as someone else's delete, so that close is no one's.
  Rejected: tying the echo to the delete by its ts, which needs a mover
  rule that depends on the message, shared with the page.
  `TestPageWireFixture` keeps
  `tools/pagetest/fixture/wire/scene.json`, the bytes the server sends
  for one scene of each kind, the same as the server, and the cases of
  the slash command rule (`wireSlashCases`), which the page checks its
  own rule against.
- **Images come through slk.** `img/<id>` serves an image the current
  page shows, by its image cache key, from the image fetcher, which
  holds the Slack token and `d` cookie: `Fetch`, then `Bytes`. `Fetch`
  comes first even for an image on disk, because it is where
  `image_loading` refuses a gated image (a disk hit makes no request),
  so the page follows the policy as the panes do. The fetch runs on a
  context the page's request cannot cancel: the fetcher shares one fetch
  of a key among its callers, and a page dropping its `<img>` must not
  fail a pane's fetch of the same thumbnail. The page never holds a
  Slack file URL or a credential. An id that is not on the page gets a
  404, so the path fetches nothing else.
- **Message text stays text.** Every message string is HTML-escaped,
  links are made only for `linkscheme`'s schemes, a
  Content-Security-Policy allows only the page's own script, style,
  images and requests and lets no page frame it (`frame-ancestors
  'none'`: the page only ever opens top-level), and `no-referrer` keeps the token out of linked
  sites' logs. Rendering costs time in proportion to the text: the quote,
  emphasis and `<...>` passes never scan a line again for each marker,
  so a bot's message cannot stall slk, which renders on its UI
  goroutine (`TestMrkdwnWorstCasesRenderFast`).
- **A panic in rendering stays on the page.** Every part renders
  through `Store.render`, on the UI goroutine, and it recovers: the
  part says slk could not draw it and slk goes on. The only other
  `recover` in the package is `MentionedChannel`'s, which renders one
  message to check an action; the server's handlers run under
  `net/http`'s own.
- **The pane** opens through alt+o's split (`OpenPane`), running
  `[herdr] browser_command` (default `terminal-browser open`, in
  terminal-browser's default presenter) on the page URL. slk remembers
  the pane: a second `W` finds it (`pane.get`, or `pane.focus`) instead
  of opening another. `W` and a clean quit let go of the pane by one
  rule (`slkOwns`), from what `pane.process_info` says it runs in front
  of its shell: slk closes it only when it still runs the browser on
  the page or is a bare shell (the browser was quit); any other pane is
  the user's, and slk leaves it and forgets it. The quit waits on herdr
  for a second at most (`threadPageCloseWait`) and past it leaves the
  pane open, so a herdr that does not answer cannot hold the quit for
  the 5 s of each call's timeout. `W` reveals a pane still
  on the page, and otherwise opens the page in a new one. **The pane takes focus only when slk's tab is viewed**
  (`PaneViewed`): a focused `pane.split` in a hidden tab made that tab
  herdr's focused one when measured, so a `W` an agent sends to a
  hidden slk would pull the user's view away.
- **`w` opens the page in the reader's own browser** (on the Mac,
  Chrome, its default for http): `openThreadPageInBrowser` starts the
  server `W` starts (`startThreadPage`) and hands its URL, token and
  all, to the opener links use (`openURLCmd`: `$BROWSER`, in docker
  `tools/spool-open`, which the bridge opens on the Mac with `open`).
  It needs no herdr, and each `w` opens one more tab on the same
  address. Alt+W (show slk's terminal full size) and closing the page
  on quit belong to the pane road (`W`) only: in a browser window
  Alt+W zooms slk's herdr pane, not the window, and a quit leaves the
  tab open on a page that no longer answers.
- **The URL host is `localhost`.** It is the one name where Chrome on
  the Mac turns everything on: a secure context (the clipboard API), and
  WebAssembly, which a managed policy allows at `http://localhost` only.
  `127.0.0.1` is a secure context but has WebAssembly off, and
  `<backend>.orb.local` is neither. A native slk listens on a free port
  of `127.0.0.1` and names it `localhost`. In docker no port is
  published: each launch's bridge (`tools/host-bridge.py`, `page=`)
  listens on the Mac at a port free on both `127.0.0.1` and `::1` (so
  the browser's IPv6 try meets the relay and nothing else), passes
  `SLK_THREAD_PAGE_ADDR=localhost:<port>` into the exec, and relays
  each connection, bytes unchanged, to that port at
  `<backend>.orb.local`, where slk listens on every interface. The
  relay ends with the bridge, so with the launch. The URL, and the Host
  and Origin every write must carry, are the public address; a write
  that names `127.0.0.1`, another port or the container's name is
  refused (`TestWriteChecksFollowTheAddress`). Measured with slk's page
  server in a throwaway container behind a bridge: a page GET took 5 ms
  through the relay, an event stream held 30 s with its keep-alive
  arriving on time, and headless Chrome at `localhost` saw
  `isSecureContext` true, `navigator.clipboard` and WebAssembly, and its
  write was taken, while the same page at `127.0.0.1` had no
  WebAssembly and its write got "Wrong host.".
  Limits: a non-slk listener in the backend that holds the bridge's
  port makes `w` or `W` fail ("Failed to start the thread page"; a
  second press
  tries again on the same port); terminal-browser at `localhost` is
  untested.
  Rejected:
  - **`<backend>.orb.local` as the URL** (the page's first address):
    not a secure context, so no clipboard API or WebAssembly.
  - **Publishing ports on the backend.** The shared backend would have
    to be recreated, with every session in it stopped, and the range
    caps the number of pages.
  - **A standalone proxy on the Mac.** One more process to start and
    stop, where the per-launch bridge already runs.
  - **The page at `localhost` writing cross-origin to slk.** A second
    allowed Origin and CORS answers: a weaker check.
