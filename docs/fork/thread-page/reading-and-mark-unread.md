## Reading on the page, and mark unread

Reading on the page, and mark unread (`threadpage_look_fork.go`,
`threadpage_unread_fork.go`, `internal/gui/look.go` and `unread.go`,
`look.js`, `unread.js`):

- **Reading on the page counts as reading.** slk marks read what arrives
  in the conversation and the thread it shows while someone can see
  them: an arrival is staged (`recordChannelMark`, `recordThreadMark`)
  and sent after the 5 s debounce while the terminal has focus and the
  herdr tab is viewed, else when focus comes back. With the keyboard in
  the page's pane the terminal has no focus, so the page reports what
  someone is looking at (`look`): which of its columns shows its newest
  message, by the column's place (`C1/`, `C1/1.0`). slk takes a page's
  look where it takes the terminal's focus: `scheduleMarkFlush`, where it
  arms no tick of its own, arms the page's (`schedulePageMarkFlush`), and
  the page's tick sends through `flushPendingMarks` only the staged marks
  a looked-at page shows (`flushPageSeenMarks`); the others stay staged.
  The arrival's own check (`reduceNewMessage`, `arrivalSeen`) takes the
  look too, so a looked-at arrival draws no unread dot, as a focused one
  draws none. It draws none only while the mark can go out: the
  terminal's focus counts there as it counts for the flush (in tmux once
  a focus report has come, and while the herdr tab is viewed), where
  upstream takes the focus it assumes. An arrival nobody can see is
  staged and its dot shows at once, in the page's list and the
  terminal's (`TestAnArrivalNobodySeesShowsItsDot`). Before, an slk in
  tmux that had no focus report yet, or one with focus in a hidden tab,
  staged the mark and drew nothing: the dot waited for the next re-read
  of read state, which for the page's list could be never.
  A thread opened from the page while the terminal has no focus is
  staged (`markFetchedThreadRead`) and sent the same way. The list's dot
  and count go with the mark's echo (`ChannelMarkedReadMsg`, then
  `notifyReadStateChanged`), and the "New" line stays where it was, as
  the terminal's divider does after a focused arrival.
- **What "looked at" means.** On the page: visible, and the reader's
  key, click, wheel or mouse within the last minute (`lookIdle`), with no
  blur since; after a blur only a focus, a click or a key counts again,
  since a mouse or wheel passing over the page on the way to another app
  is not a reader. A column counts while it is shown, its newest
  message's bottom on screen, and not under a shade (Jump, All keys),
  whatever is typed in the shade. The end of the scroll was the test
  until a message's bar, drawn half below or under the newest message,
  was found to make room to scroll past it: with the mouse on the newest
  message the column stopped counting. terminal-browser's focus and visibility events were not
  measured, so the page trusts none of them to start a look
  (`document.hasFocus()` is not read): input proves a reader, and a blur
  or a hidden page, if they come, end the look at once. In slk: the
  report is renewed within `pageLookLasts` (35 s; the page sends it on
  every change and every 15 s while it sees anything), a page still
  holds the event stream open (`Store.Reading`), the report names the
  active workspace, and slk's herdr tab is viewed (`PaneViewed`): the
  page's pane is split beside slk's, so a hidden tab hides it whatever
  the browser says. A look counts for the conversation only while slk
  shows it: not while slk shows Threads, Activity, Drafts, an app's
  Home or its search in its place (`TestPagePairs_ALookInAViewMarksNothing`).
  The terminal's focus counts only for a pane that is drawn, too: an
  arrival in the active conversation while Threads, Activity or Drafts
  is drawn in its place stages no mark and shows its dot at once, and so
  does one under a picture opened full screen, which is drawn in place
  of the conversation and of the open thread (`withoutCoveredPanes`,
  one hook in upstream's `contentPanesDrawn`, which took only a pane the
  layout hides and an app's Home;
  `TestArrivalUnderAnotherViewStaysUnread`,
  `TestReplyInTheOpenThreadUnderAnotherView`). Before, the terminal
  marked such an arrival read after the wait, unseen. The open thread
  stays drawn beside those views, and a reply there is marked as
  before. A mark staged with no focus is dropped when the focus returns
  to a view (`TestCatchUpFlushSkipsAConversationUnderAnotherView`), and
  one staged for an arrival seen in the conversation still goes out when
  a view comes up inside the wait.
  A return is an entry: a pane that was not drawn before an update and
  is drawn after it, the same conversation or thread in it, is marked
  read up to the newest message it holds, as the Slack app marks a
  conversation when the reader comes back to it (`enterPanesDrawnAgain`,
  two hooks in `App.Update`: ctrl+a back from Activity, in the terminal
  or on the page, Esc on a picture, and a pane the layout brings back in
  front). The mark is staged in the arrival's slot and goes out by the
  arrival's rule, the terminal's focus or a page's look, and only when
  the pane's newest message is past the stored read cursor, so a way
  back with nothing new sends nothing
  (`TestAReturnToTheConversationMarksWhatArrivedUnderneath`,
  `TestAReturnsMarkWaitsForSomeoneToSee`,
  `TestAReturnMarksOnlyWhatIsNew`). What was hidden is read before the
  update and compared after, 21 ns an update and 37 ns with a pane
  hidden, no allocation. A conversation selected in the update is
  entered by its selection alone, whose fetch marks it at Slack's newest
  message, and the way back stages nothing beside it:
  `reduceChannelSelected` counts its selections, the one thing slk keeps
  for this, and a count that moved in the update says a selection ran,
  whatever message carried it (a key's answer held as
  `terminalCausedMsg` while a page reads, a page command's as
  `pageCausedMsg`, the page's click on a row inside its own action;
  `TestASelectionFromAViewIsNotAlsoAReturn`). Told by the message's
  type, those three staged a second mark from the cache the selection
  drew, sent after the fetch's: a step back when the cache was behind
  Slack. An app's Messages tab is entered by `markAppMessagesRead`, as
  before.
  A way back that ends no mark unread's hold (Esc on a picture, a pane
  the layout brings back) stages nothing for what is held: the return
  stages through `recordChannelMark` and `recordThreadMark`, which the
  hold guards (`TestAWayBackThatEndsNoHoldMarksNothingHeldUnread`). The
  hold's own endings (ctrl+a back, the page's toggle, a jump, the
  window's focus) end it first, and the return then marks as an entry
  does.
  A staged mark behind the stored read cursor is not sent
  (`dropMarksBehindTheReadCursor`, one hook in `flushPendingMarks`, the
  one place staged marks go out): a mark staged before its pane was
  covered is not advanced by what arrives underneath, and sent after he
  read further on another client it moved Slack's cursor back
  (`TestAStagedMarkBehindTheStoredCursorIsNotSent`). slk's herdr tab
  viewed again is a catch-up as the focus's return is, and drops a mark
  staged while the tab was away for a pane not drawn now
  (`TestViewingTheTabAgainMarksOnlyWhatIsDrawn`).
  A thread fetched while its pane is not drawn at the terminal (the
  Threads view too narrow for the list and the thread, full screen on
  the conversation and a reconnect's fetch) is not marked read, and the
  list's open leaves its row unread; its pane drawn again is its entry
  (`markFetchedThreadRead`, `markOpenedThreadReadLocally`,
  `TestAThreadFetchedOffScreenIsMarkedWhenItsPaneIsDrawn`). Before, the
  fetch marked it read with only the list on screen. A fetch's mark
  takes the place of one staged for the same thread from older replies,
  which sent after it would move Slack's cursor back
  (`TestAFetchedThreadsMarkTakesThePlaceOfTheReturns`). With no focus at
  the terminal the fetch stages as before, for a page's look: a page
  draws the thread whatever the terminal's layout does.
  In slk gui the layout of its own terminal hides no pane
  (`withoutGUIStacking`, in the fork's `withoutCoveredPanes`). slk gui
  sizes that terminal 160x48 and nobody looks at it; with the workspace
  rail, or a sidebar of 40, its layout has no room for the open thread
  beside the conversation and draws only the pane slk's focus is on, so
  an arrival in the other pane staged nothing and stayed unread though
  the page showed both columns and he looked at them
  (`TestSlkGUIMarksAnArrivalInThePaneItsLayoutStacksBehind`). There both
  panes count as drawn for staging, an arrival in either is staged with
  its dot as a drawn pane's is, and slk's focus moving between them is
  no return; a view drawn in the conversation's place still hides it
  (`TestSlkGUIsLayoutHidesNoPaneButAViewDoes`). Sending is as it was:
  with no terminal focus the one sender is `sendPageSeenMarks`, which
  asks the page's look for each pane, so a column the page does not
  show, or shows scrolled up, keeps its staged mark and its dot until
  he looks at its newest message
  (`TestAPageShowingOneColumnMarksOnlyThatColumn`). A look report stages
  nothing and is no entry (`TestALookThatEndsAndBeginsAgainMarksNothing`,
  `TestAFirstLookMarksNothingSlkDidNotStage`). A slk in a terminal with
  a page also open keeps its layout's rule
  (`TestATerminalSlkWithAPageKeepsItsLayoutsRule`). Rejected: taking the
  page's look as what is drawn everywhere (`pageSees` in the arrival,
  the catch-up and the return). It made a look that begins an entry, so
  a message marked unread, or a conversation restored unread at start,
  was marked when his look ended and began again, and only in the
  column the unseen layout stacked behind.
  Typing in either box is input, so it counts. No report means nobody is looking, and with no page,
  or none looked at, slk does what it did before
  (`TestPageLook_NoLookWaitsForFocus`; the focus tests in
  `reducer_focus_test.go` are unchanged).
- **A mark unread drops the staged mark.** An arrival someone saw stages
  a read mark that goes out 5 s later. A mark unread inside that wait,
  U in the terminal or the page's, drops the mark staged for its
  conversation or its thread at the press (`dropStagedMarkOf`), since a
  tick between the press and Slack's answer would send the read mark
  after the mark unread. The other one's staged mark still goes out.
  Dropping the conversation's mark re-reads read state, so its dot shows
  even when Slack refuses the mark unread, and dropping a thread's mark
  turns the thread's row in Threads unread by the rule below
  (`showUnsentThreadMarkUnread`)
  (`TestMarkUnreadDropsTheStagedReadMark`,
  `TestMarkUnreadRefusedShowsTheDot`,
  `TestMarkUnreadRefusedTurnsTheThreadsRowUnread`). From the press on
  nothing more is staged for it: "A mark unread holds until entered
  again" below. Upstream leaves the mark staged, and its flush undoes
  the mark unread.
- **Focus that leaves inside the wait.** An arrival the terminal's focus
  saw draws no dot, and its mark goes out 5 s later. When that tick
  finds the focus gone (a blur) or slk's herdr tab hidden, no mark goes
  out, and the conversation would look read while Slack holds it unread.
  The tick goes to the page's flush (`flushWithoutFocus`, one hook in
  `reduceFocus`): a page still looked at sends the mark, and otherwise
  the mark stays staged and read state is re-read, so the dot shows in
  the terminal's list and the page's until the focus is back
  (`TestFocusLeavingInsideTheWaitShowsTheDot`). A page's own tick in
  flight is left as it is, so the arrivals after it arm no second one
  and the 5 s cap on marks holds
  (`TestTheTerminalsTickLeavesThePagesTickAlone`). Upstream keeps the
  mark staged and re-reads nothing.
- **The Threads row of a reply whose mark did not go out.** A reply
  seen arriving in the open thread leaves the thread's row in Threads
  read (`applyThreadsReply`), since its mark goes out after the wait.
  When the mark does not go out, Slack holds the thread unread and the
  row turns unread (`showUnsentThreadMarkUnread`,
  `threadrow_unsent_fork.go`), in the two places the conversation's dot
  re-reads read state: the mark is kept (the focus left inside the wait,
  or a page's look ended), or it is dropped because its pane is not
  drawn when the focus returns (`dropMarksForHiddenPanes`, one hook).
  The row follows stored read state as the dot does, and slk remembers
  nothing for it: the row turns unread when the mark is past the
  thread's stored read cursor. A fetch with no focus stages a mark for a
  thread already read that far, and that one leaves the row read. A row
  whose newest reply is the user's own is left too, since his own reply
  turns no row unread, and Slack's cursor is not stored past it
  (`TestFocusLeavingInsideTheWaitTurnsTheThreadsRowUnread`). The Threads
  badge is Slack's own count and is not touched. Seen means what it
  means for the conversation's dot (`arrivalSeen`): the terminal's focus
  where a mark goes out on it (inside tmux only once tmux has reported a
  focus, outside tmux from the start; and only while slk's herdr tab is
  the one viewed), or a page someone looks at that shows the thread. So
  a reply that arrives where no mark goes out on the terminal's focus
  (in tmux before any report, or with slk's herdr tab not the one
  viewed) turns the row unread at once, and a reply a looked-at page
  shows leaves the row read while the terminal has no focus
  (`TestAReplyNobodyIsKnownToSeeTurnsTheThreadsRowUnread`). The rule
  this replaces, the terminal's focus alone, was the fork's own:
  upstream moves no Threads row when a reply arrives.
- **The page marks nothing itself.** No scroll, selection or timer of the
  page marks anything: a look only lets slk send marks its own rule
  staged, for messages that arrived in the conversation and thread slk
  shows while its layout draws them (in slk gui, whatever its layout
  draws: nobody looks at that terminal). A crafted report (anyone with the
  page's URL and its origin) can at worst do what the terminal's focus
  does: mark read the messages that arrive in the conversation and the
  thread slk shows, while slk's tab is viewed. It cannot reach another
  conversation, move a read cursor past the newest arrival, or mark
  anything slk did not stage (`TestPageLook_MarksNothingSlkDidNotStage`).
- **A report is not an action the page waits on.** It goes through the
  same POST and its four checks, but `reducePageAction` hands it to
  `pageLook` before the table: it keeps no outcome and no id, so a
  heartbeat never pushes an action's outcome out of the 16 kept. Each
  page names itself (one name per load), so two pages report apart and
  either one looked at counts; slk keeps 8 pages' reports at most. A
  report costs the update loop 0.43 µs (`BenchmarkPageLookReport`), and
  arrives on a change and every 15 s while someone looks; a page that
  goes away says so (`pagehide`).
- **Mark unread** (`U`, `mark-unread`) sends the `MarkUnreadMsg` that U
  on the same message sends (`markUnreadOfSelected`'s boundary: the
  message before it in its pane, the reply before it in the thread) into
  the same reducer, so Slack gets the same call and slk moves its unread
  line, sidebar and the page's "New" line as for the key
  (`TestPageMarkUnreadMatchesTheUKey`). The outcome stays Pending until
  `MessageMarkedUnreadMsg`; a failure shows Slack's reason under the
  message. A thread's first message has none in the thread, where slk
  cannot select it. It undoes nothing in the terminal, so it is not
  refused while the terminal is busy. It is in the key line, All
  keys and the More menu, not on the bar. slk has no "mark all read" key, so the page
  has none.

Rejected for reading on the page:

- **Treating the page as terminal focus** (setting `terminalFocused`, or
  sending a `FocusMsg`): focus covers the whole screen, while a page
  shows a column at its newest message or not, and the terminal's own
  focus events would overwrite it.
- **Trusting `document.hasFocus()` and visibility alone**: in a browser
  drawn into a terminal pane they may stay true while the reader is in
  another pane or app, and every arrival would be marked.
- **Marking from the page's scroll or a timer of its own**: slk's rule
  decides; the page only says someone is looking.
- **One hook instead of two.** Only `scheduleMarkFlush`'s hook is needed
  for marks; without the arrival's, each looked-at arrival drew the
  unread dot for the 5 s debounce in the list, the sidebar and herdr's
  tab title.

Why:

- **Every herdr integration stays where it is.** The tab title, the
  agent row and the resume command start from the thread panel
  (`setThreadPanel`), and slk still owns the thread panel.
- **slk knows which thread the page shows**, because the page shows the
  thread panel.

Switching between the terminal and the page
(`threadpage_paneswitch_fork.go`, `internal/herdr/panezoom.go`,
`internal/gui/paneswitch.go`, `switch.js`, `switch.css`):

- **One key, alt+w, on both sides.** In slk it fills herdr's tab with
  the page, with the cursor in it, opening the page first when it is
  not open (as `w` opens it). On the page, Alt+W or the "Alt+W
  Terminal" button at the key line's right fills the tab with slk's
  terminal. `w` puts the two side by side again. Both panes stay open
  and slk keeps running in its own, so the tab title, the agent row and
  every other herdr integration stay where they are: only what herdr
  shows changes.
- **What herdr offers** (0.9.5, from `herdr --help`, the bundled API
  schema and its socket API page): `pane.zoom` with a pane and a mode
  (`on`, `off`, `toggle`). Zoom belongs to the tab, the zoomed tab
  shows its focused pane, and zooming a pane focuses it (the answer's
  `changed` covers "either zoom state or focus"). `pane.focus` takes a
  pane id; `pane.swap` swaps two panes' places; `pane.layout` reads
  `zoomed` and `focused_pane_id`. Nothing hides a pane but zoom.
- **The requests.** alt+w in slk: what `w` sends to find or open the
  page's pane (`pane.process_info`, then `pane.focus`, or a new
  `pane.split` when the browser is gone), then `pane.zoom <page> on`.
  The page's switch: `pane.zoom <slk> on`. `w` in the tab on screen:
  its own requests, then `pane.zoom <page> off`.
  `TestPaneSwitch_HerdrRequests` holds the exact list for every start
  state.
- **The key.** alt+w is free in slk's every mode and on the page, pairs
  with `w` as alt+o pairs with o, and is kept by neither Chrome nor a
  terminal. On a Mac, Option+W types "∑", so the page knows it by its
  key's place (`code`) too. In slk it works in every mode, insert
  included: it changes nothing of slk's, so the text being typed, a
  prompt or a picker is there when the terminal comes back. On the page
  it is the one key that acts while a layer is open or a field has the
  cursor (`layers-mods.mjs` checks it as the exception): page.js hands it to
  `slk.switchKey` from a listener registered ahead of every layer's,
  and it leaves the layer, the cursor and the typed text as they were.
- **The page's action** (`show-pane`, with `pane: "terminal"`) names
  the side it asks for, never "toggle", so a late press cannot switch
  back. It takes no target (`herdrTargets`) and is not refused while
  the terminal is busy: it changes nothing of slk's. Pending until
  herdr answers; a failure or refusal shows under the header.
- **Only in the tab on screen.** herdr focuses the pane it zooms, and
  a focused `pane.split` in a hidden tab made that tab herdr's focused
  one when the page's pane was measured (`PaneViewed`), so alt+w sent to a
  hidden slk and the page's switch from a browser elsewhere are
  refused, with the reason, and ask herdr nothing.
- **The button shows while slk runs in herdr and the page has a pane
  there** (the `pane-switch` part). Outside herdr there is no page at
  all; alt+w in slk says slk must run inside herdr.
- **Cost**: the part's feeder compares two booleans. A cursor move with
  a page reading costs 0.79 µs on the thread and 0.86 µs on the channel,
  against 0.77 and 0.84 µs without the part, measured side by side.

Rejected for the switch:

- **Moving the cursor between the two panes, both shown**: it leaves
  the page at half the window, which the switch is for getting past;
  herdr's zoom fills the tab.
- **`pane.swap`**: it swaps the two panes' places, and the one shown
  is still half the window.
- **Focus, then zoom**: herdr's API page says zooming focuses the pane,
  so a `pane.focus` first is one request more. If a real tab shows the
  zoomed pane without the cursor in it, that request comes back.
- **One toggle action**: a press that arrives after another would
  switch back.

Limits of the switch:

- **Not tried in herdr.** The requests are held by tests against a
  fake; nobody has run them in a real tab. A full-window browser pane
  was rejected above because it passed herdr's 30 MiB image cap and
  went dark in the middle; a zoomed page is nearly that size, so the
  same may happen.
- **A browser elsewhere at the page's address** (plain Chrome) shows
  the button too while the page's pane is open, and its switch changes
  what herdr shows in slk's tab, when that tab is on screen.
- **Whether terminal-browser hands Alt+W to the page** was not
  measured; the button is there for when it does not.
