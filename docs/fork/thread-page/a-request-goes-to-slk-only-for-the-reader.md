## A request goes to slk only for the reader

  - **A request goes to slk only for the reader** (`slk.post`). Every
    action type is refused when no act of the reader's is behind it,
    unless the request answers one of his whose token is still live
    (`since`), or holds the ticket of the act that opened what sends it
    (`slk.ticket(el)`: a native select's change comes from the
    browser's own list, after the act; the ticket has acted once the
    reader acts again or the select is no longer the control it was;
    a file the browser's file dialog gives back holds the ticket of the
    click on Attach, taken over where the box writes, so if slk moved
    the box meanwhile nothing is attached and the box says to attach
    it again),
    or slk lists the type as one the page posts alone:
    `postedAlone` in `internal/gui/actions.go`, beside `actionArgs`,
    each with its reason, served to the page in its template. The list
    is what the page may send with no act of the reader's: reads; the
    page's own saves (`draft` writes slk's box for that conversation,
    which slk's draft sync then saves to Slack, as the terminal's box
    does); and what the reader sees (`look` marks read what the page
    shows, as the terminal's focus does).
    `TestPostedAloneOnlyReadsSavesOrReportsWhatTheReaderSees`
    (`internal/ui`) posts each listed type with real arguments and fails
    on what its kind may not do: a read that calls Slack to write, sends
    a read mark, or changes the terminal but for rows added to a list; a
    draft that changes more than its target's box and draft; a look that
    marks more than what the page saw. A new action is guarded with
    no one remembering to list it. A refusal reaches no slk and logs a
    fault, so a check fails on it. `postguard.mjs` posts every action
    type in `actionArgs` from a script and inside a key of the reader's,
    and checks the token each request gets: its own, spent by his next
    act; and, posted alone, one that has always acted. `static.mjs`
    fails on any other `fetch` of the action endpoint, and on a listener
    for an event that is neither an act's nor on its short list of
    passive ones, each with its reason. Every write asks one test,
    `slk.mayWrite`: `slk.post` for an action, and `files.js` before it
    queues a file's upload, which goes by its own request (for its
    progress) and wrote with no test before, so a file picked while
    slk switched went into the new conversation's box.
    `static.mjs` names every place the page POSTs (the action, a
    file's upload, and two searches, which read) and fails on another.
    `chosen-races.mjs` picks a file while slk switches, and pastes and
    drops one from a script. Why: the gate
    posted `form-submit` from the form part with no act behind it, and
    nothing refused it. A scroll event comes after the wheel's act is
    over, so a list that loads more as the reader scrolls posts alone:
    `scroll-more.mjs` scrolls every list on the page with the wheel
    alone and checks that each whose part carries `data-more` loads its
    next rows and that nothing is refused. Its rows are the page's: the
    views in `slk.viewDefs`, the scripts that call `slk.cover`, the Go
    files that render `data-more`, and the element of every scroll,
    wheel and intersection listener the scripts add (noted before they
    run); one with no row fails. The Threads view's `threads-more` was
    refused that way and no check scrolled it. Rejected: listing the
    writing actions in the script (a second list that a new write would
    miss).
