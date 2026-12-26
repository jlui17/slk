## The message's More menu

The message's More menu (`threadpage_more_fork.go`, `threadpage_copy_fork.go`,
`threadpage_openin_fork.go`, `threadpage_forward_fork.go`,
`threadpage_preview_fork.go`, `channelfinder/pageforward_fork.go`,
`internal/gui/more.go`, `copy.go`, `openin.go`, `forward.go`,
`preview.go`, `more.js`, `forward.js`, `more.css`):

- **One list under the message.** More on the bar, or `M` (a key slk
  does not use), opens it: Copy text `y`, Copy link `Y`, a code block or
  URL `c`, open a Slack link in a new herdr tab `O` or a pane to the
  right `Alt+O`, Who reacted `L`, the files' View image `v`, Download
  `d` and Load images `I`, Mark unread `U`, and under "Cannot be
  undone" Forward `F` and Remove link preview `x`. Each key works on the
  selected message without the menu too; `C` copies the link as in slk.
  Copy link is also on the bar. The rows that cannot be undone come
  last, so the keyboard never starts on one.
- **slk says what the menu offers** (`message-more`): the `more` part
  carries, for the page that asked, the pieces `c` lists
  (`messages.Copyables`, labelled as `c`'s picker labels them), the
  links `O` opens (`linkOpensInApp`, less `slack://`), each named by
  the conversation slk knows for it, who reacted (`buildReactionGroups`,
  as `L`), and on your own message the previews `x` removes
  (`RemovablePreviews`). A copy of a piece names the list it chose from
  by a digest, and slk refuses it when the message changed since.
- **Who reacted names everyone Slack names** (`reactors_fork.go`). slk
  has a name for whoever it has shown a message of; someone who only
  reacted was listed by her id, in `L`'s list and the page's, for as
  long as slk ran. Asking who reacted now asks Slack who each such
  person is (`askReactorNames`, `core.CallsIn.AskName`): each once
  when the list is asked for, however many reactions she left, and
  never when the list is drawn again, so the resolver sends thirty
  reactors in its batch and their answers ask nothing. The open list
  takes each name as it comes. In the terminal `L`'s list is drawn
  again from the reactions it opened on, scrolled where it was
  (`showReactors`, `nameShownReactors`, `reactionsview.SetGroups`; one
  hook in `openReactionsView`, one where a name arrives). On the page
  the more part keeps the reactions its answer was made from and is
  fed again, under the same id, only when a name in it changed
  (`morePart.nameReactors`); `more.js` gives the open menu made from
  that answer the new names, its rows where they were. The list is
  fed once per name that changes it, as a pane is drawn once per name:
  thirty answers are thirty small feeds, not one.
  `TestWhoReactedOnThePageAsksSlackForAReactorWithNoName`,
  `TestWhoReactedAsksForEachReactorOnce`,
  `TestWhoReactedInTheTerminalAsksSlackForAReactorWithNoName`,
  `TestAskNameSendsManyPeopleInOneBatch`, and the page check
  `tools/pagetest/more.mjs` hold it.
- **Copy goes through slk's copy, then the browser's** (`copy`). Text
  is `y`'s (`copyMessageText`), the link `Y`'s (Slack's permalink, then
  the write), a piece `c`'s (`copyCopyable`). slk's copy reaches the
  Mac's clipboard through pbcopy or the terminal (OSC 52), and `slk gui`
  has no terminal (its program writes to `io.Discard`), so the outcome
  also gives the page what slk copied (`Outcome.Copied`, `data-copied`;
  `TestPageCopyGivesThePageWhatSlkCopied`), and the page writes it with
  the Clipboard API (`slk.copy`, `copy.js`), on its `localhost` or
  `t3slack.localhost` address, a secure context. Chrome takes a write only inside the reader's press,
  for about 5 s after it, and only with no permission override (measured
  in headless Chrome: a write 6 s after a click, or with no click, got
  "Write permission denied"; one started in the click with a
  `ClipboardItem` whose text came 6 s later was taken). So the write
  starts in the press, with the text a promise that slk's answer keeps;
  slk refusing rejects it, and the clipboard keeps what it had. The page
  says "Copied" only once the write is done; refused, it says "Not
  copied" with the browser's reason and offers the text in the key
  line, where a click writes it again inside that click and selects it
  for ⌘C. Header `H` and the card's Copy huddle link copy the same way;
  Copy email writes the email the card shows, which stays out of the
  outcomes. With a terminal beside the page both copies land, with the
  same text. `tools/pagetest/copy.mjs` runs on the checks' stand-in
  clipboard ("Checking the page in a browser", below), which refuses a
  write as Chrome was measured to here, so a write outside the press
  fails there as it does for the reader.
- **Open in herdr** (`open-link-in`) runs `O`'s and `alt+o`'s path
  (`reduceLinks` with `OpenLinkMsg.InHerdr`), for a link slk itself
  found in the message. Outside herdr it is refused, and the menu has
  no such row; the terminal's keys open the link as `o` does there.
- **Forward** (`forward-list`, `GET forward?q=`, `forward`): the page has
  its own picker, in Jump's look. Each open has slk copy its finder's
  list, and the GET ranks it with the finder's forwarding filter
  (joined, not a hidden conversation), never asking Slack. Choosing a
  row asks "Forward to <name>? It posts there at once and cannot be
  undone."; Enter or a click forwards. slk checks the destination
  against the same filter and forwards through `F`'s call
  (`chat.shareMessage`, `forwardSource`); its finder never opens and
  `pendingForward` is not touched. Pending until Slack answers; the same
  message to the same conversation is refused until then
  (`forwardedKey`), since Slack would post it twice. If the
  message leaves the page while the picker is open, the picker says so
  and forwards nothing until it comes back.
- **Remove link preview** (`remove-preview`) asks under the message,
  naming the preview, as `x`'s prompt does, then runs `removePreview`
  with the same checks (your own message, the preview still there, the
  copies agreeing, one removal at a time). Pending until Slack answers.
- **None undoes anything in the terminal**, so none is refused while it
  is busy (`TestPageMoreActionsWorkWhileTheTerminalWrites`).
- **Cost**: nothing renders until a page asks; each feeder compares a
  counter. A cursor move costs what it did before the menu: 0.70 µs on
  the thread and 0.76 µs on the channel with a page reading, 0.53 and
  0.58 µs with none (`BenchmarkThreadPageCursorMove`,
  `BenchmarkChannelPageCursorMove`).

Rejected for the More menu:

- **Writing the clipboard when slk answers** (`writeText` then): Chrome
  refuses it once 5 s have passed since the press, which a slow Slack
  permalink can take.
- **`document.execCommand('copy')`**: the Clipboard API does every case,
  and its refusals say why.
- **Opening slk's finder for Forward**: it moves slk's mode, and the
  terminal's own forward (`pendingForward`) would be overwritten.
- **Falling back to `o` outside herdr**, as the terminal does: the row
  would promise a tab and open the browser.
- **A copy button on each code block**: nothing ties a block the page
  draws to one of `Copyables`, so a button could copy the wrong block;
  the menu lists slk's own pieces instead.
