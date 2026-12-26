## Checking the page in a browser

Checking the page in a browser (`tools/page-test.sh`, `tools/pagetest/`):

- **One command, by hand.** `tools/page-test.sh` runs every check in
  `tools/pagetest/`, one after another; `tools/page-test.sh edit list`
  runs those two. `pointer-cost`, which times single measures of the
  click guard in wall time, runs alone, never beside another check, and
  is not in the per-commit tier, the default gate's list: run it by
  name ("A click acts only on what the reader aimed at" says why;
  "Running the page checks at once" says how a check runs alone).
  Each check serves
  the page's real assets from `internal/gui/assets` through a stub
  that plays slk (`lib.mjs`: the parts, their versions on the event
  stream, every action POST recorded and answered, never sent
  on, and the page's look reports kept apart from them), drives
  headless Chrome over the DevTools protocol with real key and mouse
  events, and prints PASS or FAIL per expectation. The script
  exits non-zero on any failure. Screenshots go to a temporary folder it
  removes at the end (`PAGE_TEST_KEEP=1` keeps it and names it), or to
  `PAGE_TEST_SHOTS`, which it keeps.
- **It needs Node.js 22 or newer and Chrome**, and nothing of slk's: no
  build, no docker, no Slack. Without either it says which is missing
  and stops; `CHROME` names another Chrome or Chromium binary. Chrome
  resolves no host but 127.0.0.1, and nothing at port 7740, where a
  person's own signed-in app answers (`lib.mjs`, `browser()`, which a
  check cannot override; `shortaddress` alone also resolves
  `t3slack.localhost` and `other.localhost`; `reach.mjs` holds it). So
  no check reaches an app running on the machine, whatever it opens.
  Chrome runs in a process group of its own on
  a temporary profile, and both go when the check ends, however it
  ends: done, a thrown step, a signal, or the 4-minute deadline.
- **The content is invented.** Most checks build their parts in the
  file; `fixture/` holds parts internal/gui rendered from invented
  content when the checks were written (`scenes`, `merged`, `button`,
  `list`). A change to how internal/gui renders a part does not reach
  those files: a check of such a change writes the new HTML into its
  stub.
- **What a change ran**: `node tools/page-test-lists.mjs RUN KNOWN`
  prints its checks in three lists, run, known to fail and not run,
  from a file of the checks run with their tallies and a file of the
  ones known to fail. It fails when a check that reaches a file the
  change touches did not run (it, or a module it imports by `import …
  from` or `await import`, imports the file, names its path to read it
  (`fixture('inbox', 'list.html')`), or lists the
  folder it is in with `fs.readdirSync`: lib.mjs lists internal/gui, so
  a change to a Go file there reaches every check that imports lib.mjs;
  a listing the script cannot place from the code is placed by hand in
  its `placedByHand`, or fails it), and when a check failed and is not
  in the known list. Every check reaches a page asset: it says so, and
  counts the checks not run as owed to the full pass after the commit.
  The checks are the directory's, in git or not. `node
  tools/page-test-lists.mjs --reaches PATH...` names the checks that
  reach one of the files; static.mjs asks it about one file for each way
  above that a plain import does not show, and `page-test.sh --changed`
  about every file a landing changes.
- **Openers**: a check opens a layer the way a reader can, by a press
  on its opener or his key; a script's click inside his key
  (`clickJS`, `page.asReader`) only where a cell names it as its made
  case. The stub's headers' commands follow its place and come again
  with every column change, as slk sends them. A press into a view slk
  showed under his keys puts his keys in the view.
- **A check waits for the page's first draw, never for a time**: a
  check loads the page with `open` and loads it again with `reload`
  (`lib.mjs`), and both end in `drawn`: the new document loaded, slk's
  first commits applied, and what they show painted, which is when the
  page sets where his keys are (`paintFirst`). A page whose commits
  show nothing to choose is drawn two frames after them. `seen` after
  it brings a page behind another tab to the front, for a check that
  reads or presses what a reader would. How long a page takes to draw is the
  machine's: a landing gate's `button` read no buttons 1000 ms after
  `Page.navigate` while 15 other checks held slots. After 30 s `drawn`
  throws what the page still waits for. `PAGE_TEST_SLOW_START=1500`
  answers each page's first pull that much later, and a check that
  waits for a time fails under it. `static.mjs` refuses a
  `Page.navigate`, `Page.reload` or `location.reload` in a check but
  in the files its `rawLoads` lists with their reasons (an address
  that must not load, a cell that acts before the first paint), and a
  sleep after one of those. A sleep right after `open` or `reload`
  comes after the first draw, and stands for something the check does
  not name: 22 files have one (`sleepsAfterLoad` counts them by file),
  each owed a wait for the thing itself, and no file gains one.
  Rejected: longer sleeps, which only move the load at which the check
  fails and cost every run their length.
- **Adding a check**: a file in `tools/pagetest/` that calls `stub()`
  and `browser()` from `lib.mjs`, then `check(name, ok, detail)` for
  each expectation, and ends with `done()`.
- **The clipboard in a check is a stand-in, never the Mac's.** Headless
  Chrome on a Mac works on the system pasteboard: a check that copied
  put its text where the person at the Mac pastes from, a failing row
  printed what he had copied, and two such checks at once failed each
  other's rows. So `browser()` puts a stand-in (`clipboardStandIn`,
  `lib.mjs`) in every document of the check's tab before the page's
  scripts: `navigator.clipboard`, and `document.execCommand`'s copy,
  cut and paste. Its text is kept in the check's own process, where
  `clipboardOf` reads it, marks it, denies the page's write
  (`denyWrites`) and presses the reader's own ⌘C (`copyKey`). It refuses
  a write as Chrome does: with the document not focused, with the
  permission denied, and with no press of the reader's behind the call
  (measured: "Copy goes through slk's copy", above); a page that is not
  a secure context has no clipboard. `b.cdp` refuses Chrome's own copy,
  cut and paste commands, and `static.mjs` fails on a check file that
  reaches for the Mac's clipboard. The limit: no check exercises
  Chrome's own clipboard permission, its prompt or the real pasteboard,
  so a change in how Chrome judges a write shows in no check. A second
  tab (a link the page opened) has Chrome's own clipboard still; no
  check sends input there, and Chrome took no write without a press.
- **Each look and theme is a run of its own**: `tools/page-test.sh`,
  then `PAGE_TEST_THEME=dark`, then `PAGE_TEST_LOOK=slk`, with
  `PAGE_TEST_CONTRAST=1` on the t3 runs to measure every screenshot's
  text (`<shots>/contrast.jsonl` keeps each lowest ratio).
  `PAGE_TEST_ASSETS` serves another folder of assets, as an older
  commit's, to compare screenshots of two versions.
- **A press meant for a moment carries its time** (a timed press,
  `lib.mjs`). A row that presses so long after a change (a click 30 ms
  after the button changed, a key 250 ms after a card opened) names the
  moment on the page's clock: `page.whenTrue(test)` gives the time the
  document first held the change, and `page.key(k, { unseen: true, at })`
  or `page.refusedPress(why, { at })` sends the press with that time.
  Chrome gives the event the named time as its `timeStamp`, which is
  what the page judges a press by, so the press is inside the still
  time however late it reaches the page; the press goes out once the
  page's clock is at its moment, and the row sleeps nothing before it
  (`static.mjs`). A row that says a press acts after the still time
  waits on the page's own word (`untilClickActs`, `slk.keyStill`): the
  page counts the still time from its paint of the change, later than
  the change itself. Before, a row slept on Node's clock and then
  pressed, and beside other checks the press went out 400 to 750 ms
  late, past the 400 ms it was for. `page.timedPresses()` is the first
  row of a check that times presses: a key sent with a time 300 ms back
  must reach the page with that time, so a Chrome that stops keeping it
  fails that one row. `PAGE_TEST_LATE=500` sends every press a check
  times itself 500 ms late; a row that fails under it still counts on
  the press arriving in time. `session.mjs` and `session-composer.mjs`
  are converted, and `resize.mjs`'s two clicks after a drag, which
  count from the page's own time for the control's last move
  (`slk.movedAt`); then `session-options.mjs`, `session-groups.mjs`,
  `notice-toast.mjs`, `pinflow.mjs` and `still-wheel-keep.mjs`, each
  row that failed under the knob. A press a check sends through
  `page.cdp` (a pen's, one with no release) takes the named time as
  `page.mouse`'s does. Nothing in the page changed for it, so only a
  debugger's client can name a press's time. Rejected: reading back
  what the page saw and running a late row again, which still races and
  on a loaded machine runs until the check's deadline; and a clock in
  the page that the checks step, because the still time compares the
  event's `timeStamp` with paint times, both Chrome's, so the page
  would need a seam for each and a guard to keep all but checks out
  (a check that skips the time it sleeps, below, moves both from
  outside the page, and nothing steps).
