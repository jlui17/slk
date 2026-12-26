## The click guard

  - **A click acts only on what the reader aimed at** (`page.js`, "A
    click on what the reader aimed at"). A press acts only on a control
    that has lain under that point, unmoved, for 400 ms from the frame
    that showed it there, whoever moved it; the click must land on the
    control its press (or, for Enter and Space on a button, its key)
    began on, the same element with the
    identity it had then; the second press of a multi-click acts only on
    the control the first one hit. Otherwise the rest of the act does
    nothing and the toast says "The page moved. Click again." ("Press
    again." for a key).
    The words leave the key line with the click that acts: the next
    click the gate lets act on a control takes them off before the
    control's own listener runs (`refusalSaid`, set in `refuse`, read
    in the gate; `slk.untoast`). The key line keeps a word 4 s
    (`toasts.js`), and in the T3 look a confirmation shows as a card in
    the corner and never takes the key line's place, so left to that
    time "Click again." stood beside a button he had clicked again and
    whose click had run: on main, 3.4 s after a second press on a code
    block's Copy had copied the code. A click on no control acts on
    nothing and leaves the words, as does one that is swallowed (a
    press that only closed a layer, a drag's release); with no such
    click they go by their time. `still-shown.mjs` holds both rows.
    A control his own click changed in place is still the control he
    aimed at (`clickChangedAim`): a list section's header turns its
    `aria-expanded` as it folds, and the draft preview's button its
    `aria-pressed`, both part of the identity. The change counts when
    the page made it after the click was let through, on the element
    he pressed, with the act still open; slk's apply never counts, and
    a control drawn again is another element. The control keeps its
    record, and with it the box it stood still in: the still time
    holds for what moved under the pointer, not for the thing just
    pressed that stayed under it. A second press acts at once where
    that box and the control's box now both hold the point (a pinned
    group's header ends 3 px lower after its own fold and still holds
    the point pressed), and waits the still time anywhere else: a
    control its own change took elsewhere (the Snoozed shelf's header,
    which opens upward from the sidebar's foot and ends 165 px higher;
    a sticky header, a list that scrolls to keep its header in view)
    is pressed at a point its still box does not hold. The point is
    all that tells the two apart (`groups.mjs` holds both). Both clicks of a
    double click on a section header now act, as in the Slack app.
    Before, the second was refused with the toast on the very header
    the first had folded (`listsort.mjs`, 0 of 5 double clicks, now 5
    of 5), and a second click on the draft preview's button was
    refused whenever it came inside the browser's 500 ms multi-click
    time (`draftpreview.mjs`, 3 runs of 7).
    *When a change showed* (`page.js`, `whenShown`) is the time every
    still rule reads: when a control moved; the first paint waits for
    it too. It is
    the presentationTime element timing gives for the frame that
    painted the change, plus `shownSlack`, 17 ms. A move has no text of
    its own to time, so `whenShown` puts a marker in the page in the
    same script run (`.shown-mark` in `page.css`): one dot of 1px type
    at 1% ink, fixed in the window's top-left corner above everything,
    under no pointer, inert, hidden from the accessibility tree, outside
    the body. It paints in the frame that paints the change or a later
    one; its 'element' entry gives that frame's time, and the marker
    goes. Only painted text gets an entry: a marker with transparent
    ink, opacity 0 or at the window's bottom edge got none, so the 1%
    ink is load-bearing, and static pins the rule as it is. A marker
    serves the calls of the script run that put it in (it ends with that
    run's microtasks, so no frame can come between); a hidden page draws
    no frames, so there one marker serves every call until the first
    frame after it shows. The page so holds one marker for each script
    run that asked while entries were still to come (12 to 16 in a
    burst of 40 changes at about four a frame), and one while hidden. A
    marker shared across a frame that could paint it would give a stamp
    up to a frame early, inside the slack, so the checks hold each stamp
    less the slack to the change's own presentationTime within Chrome's
    4 ms grain, not merely to "not before". A marker whose entry does
    not come (one taken out before it painted) takes the time of a
    newer marker's entry: the newer marker's frame began after both
    went in, so it showed the older change too; if the older one had
    already shown, the later time is the safe side. An entry whose time
    is not after its marker went in (none, or 0) stands for no frame of
    it, and the time the entry came stands in. The page takes
    `performance.now()`, an event's timeStamp and an entry's times as
    one clock, as a browser gives them; a check that moves time moves
    all of them (`read.mjs`, held to it by static). Until its entry
    comes a stamp is pending: the change counts as just made, so a
    press then is refused. Chrome gives the time in whole 4 ms; it
    looks rounded up (in
    a run of 200 no entry's presentationTime was below its paintTime),
    not proven, and the slack covers it either way, as it covers the
    step from Chromium's frame to the terminal's screen, which the page
    cannot see. Measured in the checks' headless Chrome (`still-clock`):
    the stamp less the slack fell on the change's own
    presentationTime in every change compared (372, among them 56 whose
    frame repainted 160 blurred boxes and took about 0.9 s to paint, 56
    second moves across one such slow frame, and 28 made in a press's
    own task; and 400 more in a probe before); an entry reached the page
    0.6 to 166.1 ms after its presentation. Measured in
    terminal-browser (0.19.0, Chrome 156), the pane the thread page
    opens in, by a probe page with `.shown-mark` as built: 240 of 240
    entries came (light changes, 160 blurred boxes and long text, on a
    dark and on a white background), each presentationTime non-zero,
    after its marker went in, equal to renderTime, in the same 4 ms
    grain and never below paintTime (0.6 to 27.1 ms after it); an entry
    came 0.2 to 22.6 ms after its presentation, one marker at most was
    live and none was left. An earlier probe there, with a 7px opaque
    marker, found 120 of 120 at about 120 frames a second.
    The rule before: `performance.now()` three frames deep (three
    nested `requestAnimationFrame` callbacks) plus the slack. It held
    under busy work on this machine (never early in 1,761 changes quiet
    and 1,742 under 16 to 36 busy threads or processes), but a slow paint
    beat it: with those 160 boxes repainted in the task of the move its
    stamp came before the presentation in 40 of 40 changes, by 622 to
    1,107 ms; the page checker found it early in 9 of 40 with a lighter
    layer. It stays only where the browser has no 'element' entries,
    decided once at load: there a marker's stamp would never come. A
    frame's own time, which the
    page read before that, came before the change itself in 12 of 20
    tries; no asset script reads one (static).
    The first cost is the over-hold. A correct click on a control that moved
    waits past the 400 ms until its stamp comes: 17 to 151 ms past it
    in 40 tries (the checks accept 240); after the answer to his own
    switch a press on a control that did not move is first taken 17 to
    133.2 ms after the paint in 130 switches (the checks accept 220; 20
    to 266 under the rule before). In terminal-browser the entries come
    within 22.6 ms, so there the wait is about the slack and that; this
    is reasoning from the probe's delivery times, not clicks measured
    there. Keys in fast use wait for nothing.
    A second cost: when a message moved under his resting pointer and
    then changes in place without moving under the point, it keeps its
    still box only once 400 ms have passed from the first move's stamp
    to the second move's measure. The measure runs in a frame's
    callback, before that frame is shown. So the still box comes later
    than the two stamps would grant it, by that frame's lag to the
    screen plus the slack. A press in that time is refused with the
    toast, where the rule before let it act. It never lets a press act
    early.
    Known: on a visible page in a browser that has 'element' entries,
    if none came at all, every stamp would stay pending: a click on what
    moved is refused ("The page moved. Click again.") until an entry
    comes. No case of it was found. The bound on markers holds only
    while frames come: on a
    page the browser calls visible that draws no frame, each script run
    that asks puts in a marker of its own, and so does each run of
    microtasks in one task after the last one's ended; they would add
    up. No such state was found. A key in the 17 ms between the first
    paint's presentation and its stamp does nothing: the page has no
    choice of his yet. Time the page
    spends behind another tab counts as still time: a control that
    moved less than 400 ms before the page went behind another tab can
    be pressed at once when it comes back. The page before this change
    did the same; the next change fixes it.
    What acts is one test, `slk.acting`: a link, a button, a field, or
    what the stylesheet gives the pointer cursor; a control is named by
    `slk.identity`, the same names the keys' place uses: what it belongs
    to, what its handler reads, its pressed or current state and its
    label, so for the keys' place and the still time one the page draws
    again in its place is the same, and one slk drew again with another
    meaning is not; a click needs the element itself. Each control in
    view keeps its box, when it last moved, and the box it had when last
    still for 400 ms, measured at most once a frame and only after a
    change: the DOM, an image or a font that loaded, a transition that
    ended, a resize, a scroll the reader did not make. What his own act
    draws or moves is dated like any other move, at the frame that shows
    it: the menu his click opens, the action bar his pointer shows, the
    question his key opens and what his key scrolls each wait 400 ms
    under the pointer. Before, a measure while an act of his was open
    (a 1 px move of the pointer opens one for 100 ms) took every move
    it saw as his and still at once, whatever made it: a control a
    script moved under the resting pointer right after that 1 px move
    acted at once, 10 of 10 (`still-bless.mjs`), and so did one an
    image, loading in that act, pushed there (`still-real.mjs`). A
    layer that closes uncovers what lay under its box, which is then
    new under any pointer (the message it was opened for stays, as a
    press on its text). His own scroll, his wheel, a scroll key of his
    (see "His scroll keys", below) or a drag
    of a scroll bar while his press is down, moves the boxes with the
    content; a script's scroll moves
    them. A scroll is his drag only if
    its event came after his press went down, and the press is gone at
    whatever ends it (the window's blur, the page hidden, a move with no
    button down, a pointercancel, another pointer), so a release the
    page never got leaves no scroll his (`still-held.mjs`). His drag's
    last scroll can reach the page after his release: the browser sends
    the pointerup at once and the scroll's event with the next frame.
    So a scroll whose event's time (when the scroll was made) is after
    his press went down and before his pointerup is his too
    (`heldScroll`). A scroll made after the pointerup has a later time
    and is not his. Of the window's four rules, two have a cell and a
    mutant that fails it (`still-scrollown.mjs`). Only a release the
    page saw opens it: a press that ends otherwise opens none
    (drag-late-gone, his press ended by a move with no button down).
    His window's blur and the page hidden end the press (`pressGone`)
    and close the window, so a scroll whose event comes after he left
    the window is not his (drag-late-then-gone: his release, then his
    window's blur, then the scroll's event). Two only limit how long the window lives, and no check fails
    without them: the first frame after the pointerup closes it (that
    frame's scroll events come before its animation callbacks, the
    first of which is the close), and his next pointerdown closes it.
    Chrome sends a scroll's event in the first frame after the scroll,
    and a scroll made after his next pointerdown is that press's, so no
    case is known where either changes a result; they can only take a
    scroll from him. Before, the press's end was read when the scroll's event came, so
    his drag's last step before his release was not his: a click on
    what it brought under the pointer was refused (`still-scrollown.mjs`,
    his-drag-late). A key's
    scroll was a move for a while (still rule A dropped the scroll keys
    because the page's own scroll in a key's act counted as his); with
    the page's part taken out, his End that brings a message under the
    pointer acts again. Of a scroll,
    only what the page did not make itself can be his: every scroll the
    page makes (`scrollIntoView`, a `scrollTop` it sets, a focus that
    scrolls) goes through `slk.ownScroll`, which notes how far it moved
    each scroller, and the scroll event (`scrolledBy`) takes that part
    out first, then the browser's pull back into range when what the
    scroller holds got shorter; only what is left, with his wheel, his
    key or his held press there for it, moves the boxes with the
    content, and the rest is a move. Before, a scroll was his by the
    time alone: any scroll within 1 s of his wheel, inside an act of
    his, or while his press was down, slk's own included: in
    `still-scrollown.mjs` a click 150 ms after the stream's own
    keepScroll brought the mention under the resting pointer, 100 to 900
    ms after his wheel, acted 24 or 25 of 25 per delay, after the
    browser's pull back into range 22 to 25 of 25, and after slk's
    scroll while his button was down 25 of 25; now each is refused,
    and a click after his own End or drag acts. A scroll's owner is
    known by who made it, not by the time it came: any window of time
    left slk's scroll inside it his.
    A scroll of his moves every box the scroller holds, but those in a
    sticky or fixed box inside it, which the scroll leaves where they
    stand (the list's header with the workspace picker and the
    new-message button, its filter, its presence foot): the measure
    notes that box when it makes a record (`pin`, `pinOf`), so a scroll
    reads no style. While a measure is due (something changed since the
    last one), a scroll is his only if every other box it holds now
    stands where the scroll moved it (`movedWithScroll`); else it is the
    browser's scroll anchoring (on in every scroller but a stream), which
    keeps the rows in view in place when slk changes what is above them,
    and it is measured. Before, that anchoring scroll inside his wheel's
    second was his: in `still-anchor.mjs` a click 150 ms after slk swapped
    a row above the list's view, so the row above his came under the
    pointer, acted 25 of 25 at 100, 300 and 600 ms after his wheel, and
    one on the row his wheel brought under the pointer, after slk added
    rows above, was refused 25 of 25. Without the pin the check took
    every scroll of the list as not his while a measure was due, for its
    sticky header stood (208 of 208 in a probe): a click on the row his
    wheel brought under the pointer waited 232 to 248 ms (25 of 25), and
    the picker's record, carried along by his scroll though the picker
    stood, made a click on it wait 400 ms after a tick of 2 scroll events
    (25 of 25; 3 of 10 in a probe of ticks of 1 or 2). A sticky box that
    is not stuck does move with the scroll. Its record, left in place,
    then differs from the control at a press, which measures it and
    refuses the press: slk's own case is the filter's field above the
    presence foot, which moves with the list's last 66 px of scroll
    (refused with the pin and without it), and the cost is a sticky box
    that is not stuck and goes with the whole scroll, whose click waits
    400 ms where the scroll used to carry its record along (a box of the
    test's own: acted 25 of 25 without the pin, refused 25 of 25 with it;
    slk draws no such control). A cost the anchoring commit's message
    did not name: when slk's change to the list lands in the same frame
    as his wheel's scroll, a click on a row that moved only with his
    scroll waits, for `scrolledBy` takes the whole scroll as not his when
    any box moved otherwise, so the measure counts that row's move as
    slk's. In the checker's cell slk moves a row from above the view to
    just above the row his wheel brings under the pointer, which stays
    where it was: a click sent right after his wheel was refused 3 of 3
    (clickWaits 242 to 245 ms; on ff497ebe it acted 3 of 3), and one sent
    100 or 300 ms later acts 6 of 6. A rule per box (a box that moved
    exactly by his scroll stays his) would remove it; it is not built, as
    the cost is one wait of about 245 ms when a change to the list and
    his wheel share a frame. The cost of the check, under 20 to 22
    page tests at once: one pass is under 0.1 ms at the median and 0.2
    ms at most on the stream with 1,040 messages (67 boxes measured, 31
    in the stream), about 12 µs in a timed loop, and the scroll event's
    whole time with and without it differs within the noise. In the
    stream a measure is due at every scroll of his wheel while the
    pointer rests on messages (the action bar follows the pointer), so
    the pass runs at each scroll event there; in the list with nothing
    changing it never runs. The pin reads take at most 0.1 ms in a
    measure, 37 µs for all 65 records read anew.
    `static.mjs` fails a scroll call in the assets that goes around
    `slk.ownScroll`, and a focus outside it that does not say
    `preventScroll: true`, in every script of the assets folder: a write
    of `scrollTop` or `scrollLeft` (`=`, `+=`, `-=`), `scrollIntoView`
    and `scrollIntoViewIfNeeded`, and `scroll`, `scrollTo` and
    `scrollBy` on an element, on `window` or bare (the scripts are
    classic, so a bare call is the window's; the one bare call is
    ownScroll's own of the scroll it is given, named by its text); and
    it fails a write of `location.hash` or of a location with a `#`.
    This rule carries the window of his wheel and of his scroll keys
    (under "His wheel" and "His scroll keys"): a scroll the page made and did not mark
    is the one kind that could use it. Not held by it: a scroll through
    a computed name (`el[k] = 0`, `el[name]()`); `select()` and
    `setSelectionRange`, which the focus rule holds to the caret's
    choke points and which scroll no pane (the checker's figures under
    "His scroll keys"). The cost: everything his own act draws or
    moves under the pointer waits 400 ms (the hover bar's React, the
    Delete his d opens, a row the page scrolls under the pointer for
    his j), and so does the viewer's Next after his step, which acted
    3 to 20 ms after the first on b64afe4d and waits 404 to 420 ms
    since 6a035705, whose message named it only through its general
    sentence. A second click on a section header waited the same way
    until `clickChangedAim` (above). His scroll's
    delta is taken from where each scroller stood at the last measure,
    which records every scroller's position again (`scrollers`): a
    scroll put back within one frame sends no scroll event (slk takes
    the last message away and puts it back in one pull, and keepPlace
    returns the stream to its bottom), and the position the last event
    left was then stale by that message's height, 56 px in one scene and
    103 px in `still-wheel-keep.mjs`'s, standing at his wheel in about
    13 of 36 loads. With it stale, a button his plain wheel brought
    under the pointer was refused for longer than 400 ms (13 of 13
    clicks at 60, 150 and 300 ms, by mouse and pen; it acted at 450 ms,
    4 of 4), and a real move in his wheel's frame within about 12 px of
    the stale amount was let through: a 28 px button moved 44 to 68 px
    against a stale 56 acted, and moved 41 or 71 px was refused. Within
    0.5 px the page saw no move; further off it saw the move, but the
    still box (the box before his wheel shifted by his scroll and the
    stale amount) sat where the button arrived, so the press counted as
    aimed at where it had stood still. `still-wheel-keep.mjs` checks
    the click 150 ms after his wheel (it acts) and a block coming in
    above the control in his wheel's frame, moving it by that message's
    height or by a third of the control's height more (both refused;
    before, both acted, and the plain wheel's click was refused, 30 of
    30 cells each in five runs). A press is judged by what is on screen
    at the press. A scroll shows in the frame that makes it, and its
    event reaches the page only with a later frame: when slk's note
    under the box made the channel's stream shorter, the stream's own
    keepScroll, run inside the frame's update, brought the mention under
    a resting pointer, and a press 1 to 11 ms after that scroll, its
    event still 30 to 152 ms away, was judged by the boxes from before
    it and acted. So at each pointerdown, first in the gate, the page
    takes in every scroll whose event has not come, through the scroll
    listener's own code (`scrollsSeen`, `scrolledBy`): his own wheel
    still moves the boxes with the content, and a scroll of the page's
    is a move. And a press on a control whose box differs from its
    record (the layout changed with no event the page listens for, or
    the control is new since the last measure) measures first
    (`stillLeft`). `slk.clickWaits` does both. A picture whose size
    arrives before its body moves what lies below it with no such event
    (its load waits for the body). `still-unseen.mjs` presses in the
    picture's window by construction: before, the press acted, 25 of 25
    cells each in five runs; now it does nothing and says why, and his
    own wheel's press acts as before. The scroll's window it no longer
    reaches: in every try slk's note scrolled the stream outside a
    frame's update, so its cell could not set up its moment and was
    cut; no check fails with `scrollsSeen` taken out. Not covered: a change that leaves a
    control's box where it was but changes what is drawn over it with
    no DOM change, and a control the measure does not take, which
    `stillLeft` takes as unmoved. A control still
    on screen for 400 ms is never refused, whatever moved elsewhere:
    `layers-still-controls.mjs` opens every layer kind in each column at
    1440 and 760, waits, and right-presses each of its controls and the
    links and reactions beside it. A
    click on no control acts as before (a field that grew as the press
    gave it the cursor leaves its click on the column), and so do a
    label's click on its control, Enter's on its form's submit button
    and an arrow's on the next radio of its group. Whether the pointer
    rested or moved is not used. 400 ms is the
    gate's figure, about the time a reader takes to see a move and aim
    again; nothing measured here pins it closer (the walk clicks at
    0 ms and after 600 ms). The gate's cases moved Delete 31 px and the
    emoji picker 66 to 196 px under a pointer at rest. `pointer.mjs`
    walks every acting control in the stream (read with `slk.acting`,
    so a new kind of control is walked with no edit) by construction:
    a dry run drops a message above or below and learns where each
    control lands, and the real run rests the pointer on that spot
    before the message goes, so every control that moves comes under
    the pointer (21 of 21 tries), and the click at once does nothing.
    It also clicks the gate's Drafts question at 0 ms and after 600 ms,
    and checks the emoji picker's full grid from the gate, a click on a
    question a key opened, and a double click on a list row.
    It also clicks after a 1 px move before the press, on two controls
    with the same name in one message, on a control changed in place
    between press and release, after an image load shifts the list,
    after a script scroll (nothing), after the reader's wheel scroll
    (acts) and after a key of his in the frame slk moved the control
    (nothing), and the Drafts question at 1100 and 760 wide too. Its cost (`pointer-cost.mjs` prints
    it, and `pointer.mjs` holds its counts that no clock decides): with nothing changing it measures nothing; on a stream of
    1,000 messages with ten arriving it measures at most once an
    arrival, 3 to 6 ms each on average and 7.5 ms at the slowest seen,
    as it walks only the controls outside messages and in the messages
    in view, and since 2026-12-24 the Claude Code transcript's blocks
    the same way (`blockSel`): with a transcript of 12,000 elements a
    measure costs 1.2 to 1.6 times one with a short transcript, where it
    cost 2.8 to 3.9 times, several times a letter typed. The
    work of a turn that is open is blocks of its own, one a piece: as one
    block a turn running with 9,400 elements was searched whole, 4.4 to
    4.8 times the short transcript's measure, and is now 1.9 to 2.1
    times. A turn that is shut is one block: with its pieces as blocks
    too, each measure asked for the box of work the page does not show,
    and 60 shut turns of 12 pieces cost 17 ms where they cost 12. One block in
    view is still searched whole, and a text of 12,160 elements costs
    10.4 ms a measure. A block
    out of view is skipped with all it holds, which is right only while
    no control lies above or below its block. `guard-long-transcript.mjs`
    holds the times (under 2, and 3 for the long turn), that at every 43 px of four transcripts
    with their folds open, in two window sizes, the guard measures what
    one search of the whole page finds in view (what holds `blockSel`
    and `controlsOutside` as they are written), that with the folds shut
    whatever the guard leaves out is hidden, that a measure asks for no
    box inside a shut turn out of view, and that no control of
    any session fixture lies above or below its block. The blocks and the
    controls outside them are kept from one measure to the next
    (`foundNow`) until something changes that is not inside a block: a
    scroll of his changes nothing but the bar that follows his pointer,
    which sits in a message, and each measure of it searched the whole
    page again. The lists are exact because what is a block or a control
    follows from an element's own attributes and its ancestors': no
    selector of a control names a sibling, looks inside or asks for a
    state. So a change that no selector sees leaves them too: an
    attribute none names, a text, an element with no control and no block
    in it, and one that is back as it was. That is all a commit from slk
    with nothing new in it does, some 20 writes, and each had the guard
    search the page again, three times for a letter in a box; with a long
    transcript in the panel that was the largest part of what the letter
    cost. The key line's hints, new buttons after each commit, are a block
    of their own for it. `guard-keeps-found.mjs` holds that, no search for
    his wheel, his pointer, a letter or such a commit, and after 35 kinds
    of change, asked in the same task, what a search finds then. What
    went is known by the lists themselves: a line of the transcript is a
    block, and some controls are controls, only by where they stand, so
    the selectors say nothing of them once they are out of the page. A
    fast wheel scroll of 30 turns measures at most once a frame, each measure asked by his scroll or by the action bar
    following the message under the pointer: 30 or 31 measures, the
    31st when the bar moves in a frame after the scroll's, 3 to 6 ms
    each on average and 11.1 ms at the slowest seen. Those are headless
    Chrome's figures on the development Mac, with 1 to 5 other checks
    running beside it; `pointer-cost.mjs` bounds the mean of each at 8 ms,
    the slowest measure of each under 3 times its gesture's median and
    under that median + 8 ms (the gesture tried up to 4 times, as a
    stall of the machine's lands on one), and each measure of the
    wheel's to a cause the check heard an event for since the measure
    before (a scroll, the pointer onto another message, a mutation, a
    page event), and prints every measure. Where the bounds stand (the
    checker's runs on the page before the held-Space change, page.js md5
    cead8812, with the machine under load 2.5 to 3.9 throughout): one
    measure about 8 ms or more above its gesture's median fails; a
    12 ms spike added to one measure failed both cells on 24 of 24
    tries; a 9 ms spike passed the arrivals cell (3 of 3 runs) and
    failed the wheel cell (12 of 12 tries); a 7 ms spike passed both
    (3 of 3 runs). The 3 times bound decides only when the median is
    under 4 ms (above it, 3 times the median is more than the median +
    8 ms); loaded runs have had medians of 3.15 to 3.6 ms. A spike the
    cells let through kept every measure at 13.5 ms or less, below one frame
    (16.7 ms); the 12 ms spike they catch put the slowest measure at
    15.3 to 18.7 ms, past a frame in 14 of 24 tries. Nobody has compared
    a quiet machine with a loaded one cleanly: those runs were never
    quiet, and the least loaded had the slowest measure. The cost is
    held in two checks, by what a busy machine breaks. `pointer.mjs`,
    in every landing's gate, holds what no clock decides: nothing
    measured while nothing changes, every measure of the ten arrivals
    and of the wheel scroll in the check's log, and each measure of
    the wheel's asked by a cause the check heard. Those held in every
    run named here. `pointer-thread-time.mjs`, in every landing's gate
    too, holds the slowest of 150 arrivals' measures under 3 times
    their median in the page thread's CPU time (the thread ticks of a
    `devtools.timeline` trace, between two `console.timeStamp` marks
    around each measure), which a stalled thread does not add to. Each
    try's first measure is left out of the ratio and printed: the
    try's first arrival schedules a restyle of the whole frame (a
    `:has()` invalidation on `#frame`, from `picker.css`'s
    `.frame:has(#pinned .pn)`, with the arrival's append on the stack;
    the frame's `has-pinned` class has since taken its place, see "The
    picker and plain Slack (P1.5)"),
    up to 36 ms of the thread on a median of 7.5 to 12, and it was
    the slowest measure in 15 of 30 tries that counted it; a warm-up
    arrival before each try's trace left it the slowest in 6 of 16. So
    the row holds the arrivals that follow one another, and
    `arrival-restyle.mjs` holds what an arrival after a quiet moment
    restyles. A restyle can still land in one later measure, so the
    arrivals are tried up to 2 times and the row fails only when both
    tries do. Fifteen runs at loads of 11 to 28: every first try
    passed, at 1.45 to 2.34 times the median in thread time, where
    wall time in the same tries went to 17.7; measures every 30th 4
    times and 5 times the median, and 40 more layouts every 30th,
    failed both tries at 4.64 to 8.54. A guard slower on every measure
    alike passes it, and passes `pointer-cost.mjs`'s mean (12
    references, the real page at 3.7) below about 3.2 times: made 3
    times slower on every measure the guard read 9.8 and 10.0
    references and passed both rows. `pointer-cost.mjs` makes the same gestures and
    holds the rest, and a landing's gate does not run it (it is not in
    the per-commit tier, the default gate's list; it says
    `// page-test: alone` and runs by name,
    `tools/page-test.sh --lanes 1 pointer-cost`): the mean and the
    slowest against the median, which are wall time, and on a busy
    machine wall time cannot tell a measure the machine stalled from a
    guard that is slow; at most one measure an arrival (11 measures
    for 10 arrivals in two tries of four, in the run on a quiet slot
    below); and at most one a frame (two in a frame in two tries of
    four, in the run beside a landing's gate). Beside a landing's
    gate one measure in about sixty of a wheel scroll took 70 to
    110 ms on a median of 12 to 17 ms, in each of the four tries, and
    the row failed. Measured and rejected:
    keeping those in the gate, alone on a quiet slot. One run on a quiet
    slot (3 other checks held one), the machine busy outside the page
    checks, failed both timed rows: the slowest measure was 66 to
    324 ms on medians of 17 to 21 ms in eight tries of eight, 26 of
    289 measures were over 3 times their gesture's median (one in
    eleven, near the rate of the fault the bound was chosen to catch,
    12 ms in every 8th measure), and two tries made 11 measures for 10
    arrivals; the mean held in every try (2.6 to 7.4 references, 12
    allowed). The same rows, then inside `pointer.mjs`, passed on the lanes
    beside 5 other checks half an hour before (slowest 2.2 times the
    median): what decides is what the whole machine does
    in that minute, which a slot for page checks does not hold. The
    bound is each gesture's slowest measure against the same gesture's
    median, so both are taken in the same moment already, and that
    does not help: a busy machine slows one measure, not all of them.
    What brings the check back into the gate is a clock that a stalled
    thread does not add to (the thread's CPU time), not built here.
    Rejected: marking `pointer.mjs` itself alone, which takes the
    still rule's own rows out of every list's run outside a landing.
    Not tried, each for a reason seen without a run: a reference pass
    timed beside each measure (the machine's stall lands on single
    measures, and would land on the reference beside one as seldom);
    counting how many measures are slow in place of the slowest (it
    lets through a cost hidden in one measure of a gesture). Rejected: measuring only
    where parts and late arrivals are applied; telling a move from the
    pointer resting (the old guard's test: a page that moved under a
    pointer the reader had just moved there went through). It misses what moves with no part: the emoji picker's grid
    the page fetches itself, a layer `slk.placeLayer` moves with its
    message on a scroll or a resize, an image that loads and pushes the
    rows under it, and a note fading. What his scroll brings into view
    is still only when nothing else can have brought it: see "What his
    scroll brings into view", below. The action
    bar that follows the pointer is new under it, so a click on its
    buttons within 400 ms of the bar arriving asks for a second one.
    The same rule holds for a press on a message: selecting is an act,
    so a press acts only on what it would act on (`pressOn`: the control
    under it, else the stream message it lies in, its text, image or
    replies line), judged against the still time at the pointerdown by
    one code path (`stillUnder`), which the checks' own wait
    (`slk.clickWaits`) asks too. A check sleeps its answer and asks
    again until it says 0 (`untilClickActs`, `lib.mjs`): Node's sleep
    clock is not the clock of the event's timeStamp, and a press after
    sleeping exactly 69.1 ms came 1 ms early and was refused.
    `static.mjs` fails a check that sleeps one answer, or that waits out
    the still time with a sleep of its own before a press, except the
    sleeps its `stillSleeps` table lists, each with its reason. A message is recorded by its name, so a
    reaction or an edit in it, or slk drawing it again, keeps its
    record: a press where it lay still acts, and one on what it grew
    into is refused. Before, the rule took only controls, and a press on
    a message's text that slk moved under a resting pointer selected
    the message that came under it. A press's click is then checked
    against its aim, the control under the pointerdown and the message
    it lay in, with the identity it had: a click in another message is
    refused, whatever it lands on, and a layer opened for a message
    outside it (the delete question, More, React, Forward, the profile
    card, the shortcuts) names that message in its controls' identity
    (`data-of`, `slk.layerOf`), so the same Yes for another message is
    another control. A late click (a busy page delays a tap's) is
    checked against its aim the same way before it is admitted again,
    so what slk changed after the press's backstop is judged there: a
    tap on a link whose message slk removed is refused once. A late
    click of a press that only closed a layer lands
    nothing, as its click at once does. Chrome sends no click when the
    release lands on another element than the press, so the page judges
    the release itself: a mouse let go within 4 px of where it pressed,
    off its control or message (`releasedOffAim`), is refused at its
    mouseup; a finger is refused at its pointerup, judged by what lies
    where it lifted (a touch's pointerup goes to its pointerdown's
    element wherever that is now), before its mousedown, mouseup and
    click come on what lies there and move the cursor. Chrome moves a
    tap near a control onto it (its touch adjustment), so the
    pointerdown also notes what lies at its point (`aim.under`), and the
    same element there at the pointerup is the press's own target
    (`liftedOn`): judged by the point alone, a tap Chrome had moved onto
    a message's author name was refused with nothing moved. At a zero
    contact radius Chrome puts only the pointerdown on the control beside
    the point (within about 8 px) and the mousedown, mouseup and click on
    the element at the point: that click is a press on that text, never
    the control's, and selects its message when the message there was
    still at the pointerdown (the still rule) and the element was never
    taken out since; before, 21 of 30 such taps beside a link, a name, a
    reaction or a Block Kit button said "The page moved." with nothing
    moving (the checker's run 297). The check comes before the one for
    another message: the point is his aim for a press on text. In the
    page a message below another starts 10 px or more under the other's
    lowest control, and at radius 0 Chrome put no pointerdown across that
    gap (`press-still.mjs`, nine taps).
    `press-still.mjs` moves
    what a resting pointer is over (a message at the end, a photo above,
    a message removed above, an edit below) and presses 0, 100 and 300 ms
    after and after the still time, with the mouse and with a finger,
    and presses what did not move while another part changed.
    Between the pointerdown and the click, the rule is the one in the
    act paragraph above: the same element still under the point acts,
    however far it moved; another element there, or the pressed one
    gone or drawn again in its place, even with the same identity,
    refuses the click ("The page moved. Click again."), sends
    nothing and selects nothing. Chrome also sends no click for a mouse
    press whose element left the page while the button was down, even
    if it was put back, so such a press (`detached` on its aim, noted
    by a MutationObserver) is refused at its mouseup too. A finger on
    such an element is refused at its pointerup: Chrome would send its
    click to what was put back, but slk took what he pressed out from
    under him, as with the mouse. What his button is down on stays in
    the page through slk's redraw: a commit takes out only the messages
    and rows it changed (`slk.keyed`, below), and an open question stays
    where it is while its message does (`ask.js`). Before,
    a press on a reaction, a button or a link in the channel, held while
    slk applied anything to the channel, and Delete pressed with the
    mouse while anything came (someone typing, a count on another list
    row, a message out of view), got no click and said nothing. What is
    still taken out (a message slk drew anew, such as the one under a
    question when his own request added a reaction to it) is refused at
    the release: a redraw of the message
    under a press refuses that press once, mouse or finger, and he
    clicks again: a finger's click, which comes after its pointerup on
    what lies there then, is refused when what it pressed was taken out
    at any time before it (`detached` is watched until the next press)
    or the click lands on another element than the one pressed (`isAim`
    takes no control drawn again in its place), where Chrome would send
    it; before, a tap on a reaction or a Block Kit button whose message
    slk drew again between the pointerup and the click sent it, and a
    tap on the text selected the message. `press-still.mjs` replaces the
    pressed message while the mouse or the finger is down, and for a
    finger after its pointerup. The page putting the cursor back in the
    top layer after a refusal (`cursorToTop`) keeps where the layer
    gives the cursor back on close: before, a refused press on a link
    under the delete question left the question giving his keys to that
    link's column when it closed. A question open in the channel moved
    the channel 20 to 70 px on every commit while it was taken off and
    put back around slk's redraw; it now stays in the page (below).
    Escape while his button is down cuts the press (`escapeCutsPress`): its release and
    click land nothing and send nothing (a finger's mousedown too, which
    comes after its pointerup), what its
    pointerdown already did stays, and Escape then acts as Escape (it
    closes the top layer, as Slack's dialog does); any other key during
    a press that began over a layer is dropped until the press's click
    or its end, also after its pointerup ("Finish the click first.").
    `press-commit.mjs` is the matrix: every layer kind and none, a press
    with the mouse and with a finger on each kind of target (each box, a
    channel link, a message's text, a reaction, a Block Kit button, a
    list row, the top layer's own first control), and slk's commit 120
    ms into it, of each kind (another person's message in the thread, in
    the channel out of view, at the channel's end with the stream at its
    bottom; someone typing; a mention count on another list row; a
    reaction count and an edit in the thread; the answer to his own
    request; slk switching the channel or closing the thread; the
    press's target removed), each against the same press with no commit,
    and a refused press under a layer that stays open against the same
    commit with no press. Under each layer over a list or a stream (the
    workspaces, the status menu, More, the picker, the delete and the
    Drafts questions) a press on the layer's own control meets a commit
    to another row of that list, which must give what no commit gives,
    and one to the row or message the layer was opened for, which must
    act on what he pressed or refuse.
    Every press ends in one result: it acts, or one toast (`refuse` is
    the one place a refused press says so).
    The second press of a double click is a press like any other: the
    end its first click had due is judged before it (`judgeDue`), and a
    message that came under the resting pointer inside the still time
    refuses it once, whatever the first click's end did. A press
    his keys' wait stops (a Block Kit button's press waits for slk's
    answer, "Opening…") is judged all the same (`waited`): `aimed`
    judges its pointerdown, and `waitedEnd` its release and click, also
    when slk's commit cut it in two (`restOf`) or closed it. Before, the
    second press of a double click on a Block Kit button had no still
    check while the wait stood, and once slk's answer closed its act its
    click started a press of its own on the button of the message that
    came under it (3 of 6 such double clicks on 7d641633), or, with the
    message landing between its mousedown and mouseup, ended in silence.
    Such a press gets no mouseup (the gate prevented its pointerdown's
    default), and no click either once what it pressed was taken out of
    the page while its button was down, even if put back (a Jump to
    result or a row of the workspace menu, which slk's change draws
    anew): it is refused at its pointerup, which always comes, by the
    rule of an admitted press's release (its aim's `detached`). Before,
    that press ended with no word and no toast
    (`press-double.mjs`: "late" on a Jump to result and on a row of the
    workspace menu, 8 of 8, and "put back", 12 of 12).
    A Space on a control stays his press until its keyup (`spaceDue`):
    a control drawn again or changed since the keydown refuses it there
    ("The page moved. Press again."), and a message slk drew again gives
    the cursor back to the control with the same identity (`slk.keep`).
    A Space whose keydown acted already (a question's answer or its
    dismissal, which take their own button out) has no click left, and
    its keyup refuses nothing, whatever it sent (`spaceActed`: the
    keydown's default was prevented, so the browser clicks nothing at
    the keyup). Before, only an act that sent was spared: Space on a
    question's dismissing answer closed it and, in 25 of 35 (every
    question), toasted "The page moved. Press again." at its keyup
    (`questions-answers.mjs`, Space on each dismissing answer). A refused Space whose control slk
    drew again, the cursor given back to a control of the same
    identity, ends in the toast alone: the place the page gives the
    cursor back to is his choice (W8). One whose control slk drew again
    with a new address, so that no control of its identity came back and
    the cursor left it, ends in the toast too, and his next key acts
    where his keys then are (`press-key-commit.mjs`, the Block Kit
    button and the reaction). A Space whose control the page changed in
    place under it (the same button, Archive turned Delete) is refused
    with the toast as well (`pointer.mjs`). slk's swap replaces a
    message whole when anything
    of it changed, so a control slk changed is always a new element,
    and only the page's own code changes one in place. The cost: an edit
    of a message's words between a Space's keydown and its keyup
    replaces its buttons too, and a Space on a button nothing changed is
    refused with the same toast (`press-key-commit.mjs`, another
    person's edit of the message's words).
    That Space is one act that ends at its click, whatever event comes
    between its keydown and its keyup (`actEnded` marks it,
    `endsAtClick`, by `spaceClicks`: a button, a summary, a check box, a
    radio button or an input of a button's type, where the browser
    clicks at the keyup; a link scrolls on Space, so it is not one). Its
    keyup and its click are the act's own, so a change of the control
    before the click refuses it at the keyup with the key's words, in
    every order. Before, the exception skipped only the keydown: the
    keypress that comes with it ended the act a task later, and a keyup
    that found the act judged but not closed was refused by no one, so
    its click started a press of its own, which said nothing when
    the control changed after the judging, and said "The page moved.
    Click again." when it changed before (`pointer.mjs`, 3 of 55 logs,
    and every forced order). A check box and a radio button are inputs,
    which the keyup's refusal (`aimed`, `spaceOff`) left out as fields
    where Space types: a changed one said the click's words ("Click
    again.") in most orders. Both now ask `spaceClicks`; the act's end
    at its click needs them to, for with it alone a changed radio
    button was checked. Naming the keypress beside the keydown was
    rejected: a repeat or another event between would open the hole
    again, where the mark holds for the act whatever comes. When no
    click comes (the control went or was disabled), the act's 100 ms
    backstop closes it, as before, and nothing is said: Space pressed
    nothing. A Space held past the backstop is closed by it before the
    keyup, and the keyup refuses a changed control (`spaceDue`), as
    before. A held Space is one key: its repeats keep the aim of the
    last keydown the page saw that was no repeat (`keyDown`), its own
    first keydown whenever the page saw it, and leave its click due at
    the keyup to that keydown's act (`aimed`), so a control changed
    before or between the repeats is judged at the keyup against the
    control the key went down on. The repeat's key is not compared with
    that keydown's: a repeat whose first keydown the page never saw
    takes the aim of the last other key. A check box or a radio button
    changed in place, a reaction pill slk drew again for a new count and
    a Block Kit button changed in place end in "The page moved. Press
    again." once, nothing checked or sent (a held Space's rows are in
    `press-key-commit.mjs`). Before, each repeat took its aim from the
    control as it was then: the check box and the radio button were
    checked at the keyup with nothing said, and the pill ended in
    silence (that check with the repeats' own aim back: 6 of 6).
    A change after his last repeat comes when no act of his is open: by
    slk's commit (the star its starred commit turns, a Block Kit button
    slk draws again changed) or by a script of the page in place, it
    ends in "The page moved. Press again." once, nothing sent.
    A script's change in place inside an act of his that is still open
    (between its click and its end) is approved by that act's end as
    his, by the act rule, a script-only order: his next Space presses
    the changed control. A write of the page's own in a POST's
    continuation is outside the commit path: a track callback, when
    slk's outcome reaches the page before the 202 (by reading slk writes
    the 202 right after it queues the action, so this is a race the 202
    should usually win; not measured), and the box's handling of an
    answer that is not 202. On the page before this change a second
    reader staged each such write (Send's words after a failed or a
    settled send, the presence pick, the thread header's back link,
    the workspace pick), each forced inside another act's gap and
    outside one, and every mouse press on the changed control inside
    the still time was refused ("Click again." once, nothing sent);
    they were not run on this page. Enter in the box right after
    a failed send's answer sends the draft again, by design: the key's
    aim did not change, at most one message goes out, and the Slack app
    does the same.
    Enter needs neither rule: the browser clicks a control in
    the task of Enter's keydown (with its keypress), before the act's
    end task runs, and a held Enter's repeats are dropped (Keys) and
    click nothing.
    slk's data that comes while a press of his is in flight and takes
    out what his keys were on (his selected message, or the control his
    Space was on) changes nothing of the rule: the press acts or is
    refused by its aim, a refused one says its toast, once, and his next
    key acts where his keys then are (the page's own selection in that
    column, as after his own delete). Where slk drew the control again
    and the page gave the cursor back to one of the same identity, his
    keys are on it (W8, `givenBack`). The buttons the
    page puts in the two headers stay in the page through a commit of
    any part: the star and each header's commands button (⋯,
    `header.js`), the thread header's close button (`columns.js`), its
    full-screen button (`zoom.js`) and a pinned thread's controls
    (`threadstate.js`). The marks' `clear` takes none of them out, and
    `apply` moves one only when it is not in its place; each header is
    drawn again only when slk's HTML for it is another than slk last
    gave (`headSent`, `chanHeadSent`), and then in place
    (`slk.drawHead`): slk's words go into the header that stands and
    the buttons stay in it, so the thread header's count going up with
    a reply takes no button out. The pinned thread's controls are drawn
    again only when the part words them another way. So a Space or a
    mouse press on one of them while a commit lands gets its click: the
    star is sent, the ⋯ opens its menu, the thread goes full screen,
    with no toast. Since the element stays, what it acts on must be
    part of what it is: each button names its conversation or thread
    (`data-for`, read by `slk.identity`), so the star of another
    conversation whose header reads the same (same name and topic) is
    another control, and a press that began on the first sends nothing
    for the second (`press-removed-held.mjs`: a key during the press,
    then slk shows the other place, for the star and for the close
    button; and for the thread's back link, which closes the thread in
    a window under 1280 px and names its thread the same way). A button
    that changed under the press is refused the same
    way: when slk turns the star while his button is down on it, the
    control under the pointer at the mouseup is not the one the press
    aimed at (`releasedOffAim`, `isAim`: the identity holds its pressed
    state and its label), so `refuse` runs, no click reaches the star,
    nothing is sent and the page says "Click again." once
    (`header.mjs`). The price of
    `data-for`: after a switch to another conversation or thread the
    buttons are new controls and wait the still time (400 ms) before a
    press acts, his own switch included, where the ⋯, close and
    full-screen buttons, standing in the same spot, took a press at
    once. Sparing his own switch was looked at and left out: the still
    rule times a changed control from when it changed, whoever changed
    it (`measure`), and `slkApplies` tells the answer to his own
    request from slk's own change only for the scrolls. The full-screen
    button
    gives the cursor up when it turns (`zoom.js`), as it did when it
    was drawn anew, so a Space after his click does not turn it back.
    Before, each was taken out and put back at every commit, and such a
    press got no click
    (for Space, Chrome clicks nothing at the keyup once the control has
    left the page, even if put back: `detached`, `spaceOff`) and said
    "Press again." or "Click again." once. That was about 1 press in
    100 with a message every 10 seconds, and every press with a letter
    typed in the other column's box under it once a box asked slk how
    its text will read at each change: slk's answer is a commit.
    Rejected: bending the check round it (a press on a message's
    button in its place), which leaves the lost click. Still taken out
    and put back at every commit: the pinned thread's sentence under
    the header and its line above the box, with their controls
    (`threadstate.js`).
    A mouse press that ends anywhere still gets a click, on the element
    its press and its release share, so it has no end with no click:
    released outside the window, below the page, on the list and on the
    key line, each was clicked. `press-removed-held.mjs` has a cell for
    each end (refused with its toast, acted, clicked, a Space whose
    keydown acted), each followed by j, which acts;
    `hold-gate-press-key.mjs` presses each header's ⋯, types a letter
    in the other column's box and lets go after slk's answer is drawn,
    and the menu opens. A multi-click's next press is the same
    act: `press-double.mjs` lands a row above the one he double clicks,
    in the workspace menu (whose rows have number keys) and in the
    channel list, during the second press and between the clicks, and
    the second press says "Click again." once and sends nothing. So
    does one that comes after the first press's act ended, which his
    keys' wait stops ("late"), and one whose row the page took out and
    put back while its button was down ("put back"). A
    press refused inside his own request's wait says its toast too, and
    the wait goes on until slk answers or his Esc.
    Some controls the page keeps while slk shows another place under
    them: each header's ⋯ (slk's commands) and the channel header's
    star; each box's Send and its emoji, mention, attach and preview
    tools; the thread box's #broadcast; and the list's presence button.
    They are the same element after slk's switch, their identity does
    not name the place, and the box's text becomes the new place's
    draft (`box.js`, show), so neither the still rule nor the identity
    check refuses a press on one. Send is kept back by the send guard:
    the first send from a box slk gave another place is refused once,
    and the box says where it would go ("The one send guard", above).
    The others act on the place the page shows: a press on the star
    after slk's switch stars the conversation slk switched to.
    `press-kept-switch.mjs` presses Send with a draft in each place and
    the star, with no switch and after slk's.
    A question's key caps are all as wide as Esc, and a button with no
    key keeps an empty one (`ask.css`), so ↵ moving with the cursor
    moves no button: at 760 the hide question's Cancel took ↵ at a
    press's focus step, fitted on the first row and left the pointer,
    and every first press on it was refused. A pointer's click acts
    only if its own pointerdown was judged and let through (`ownDown`,
    against `downJudged`, which the gate records for every pointerdown
    it decides); a pointerdown the gate stops (his keys' wait) is judged
    and refused, so its click is too. Before,
    a second pointerdown stopped by the wait sent no mousedown, and its
    click, once slk's answer had ended the wait, opened the row that
    landed under it (C9 over C3, 3 of 10 double clicks on 316aa1cd);
    `static.mjs` pins the rule, and that no return in the gate before
    its decision is one a pointer's press can take. A pointerdown inside
    the multi-click time and place of the last press is that press's
    next click even when slk's answer to the first click already ended
    its act (`nextClickOf`): it acts only on the control and in the
    message the first one hit, and only if what the first one pressed
    never left the page (`detached`), else it is refused once with the
    toast; a link it lands on is not followed. Before, what the
    first click's own answer moved under the resting pointer counted as
    his: a double click on the Drafts question's Delete opened the draft
    that came under it. The workspace menu draws its rows keyed by team
    (`slk.keyed`), so a row landing in the menu takes no other row out
    of the page. A redraw of the message a layer was opened for (an
    edit, someone's reaction, a reply count) is no change for the layer,
    which acts on the message by its name, as Slack's menu and picker
    do; a question lives inside its message, so a press on it is refused
    once when slk draws the message anew under it. Its known cost: he
    may confirm a question about a message whose words changed after he
    opened it. `press-double.mjs`
    double clicks a message's text, a link, a reaction, a Block Kit
    button, a replies line, a list row, a row of the workspace menu, a
    Threads view row and a Jump to result, with a message or row landing
    between the clicks or between the second press and its release, and
    a neighbour's count changing between the clicks; and each question's
    first answer, slk's answer to the first click coming before, during
    or after the second press, which must end in exactly one result;
    `press-key-commit.mjs` presses Space and Enter on a Block
    Kit button and a reaction while slk commits nothing, another
    message, the target itself (its address, its words, its count), the
    thread closed, or both.
    Decided: a press 80 ms after his key answered a question, where
    the pointer rests on what the question covered, is refused once
    with the toast, but on the plain text of the very message the
    question was about: there it selects that message and does nothing
    else (`measure` leaves the message a layer was opened for out of
    what its closing uncovers). A press on a message's text does that
    anywhere, and refusing it would say "The page moved. Click again."
    after every menu or picker of a message closes. A control of that
    message the question covered is refused as any other
    (`press-after-answer.mjs`).
    `press-ends.mjs` presses Escape during a press on the top layer's
    first button (delete's Delete, More's first row) and on a Block Kit
    button with no layer. Rejected: taking a
    control drawn again in its place with the same identity as the one
    pressed (Chrome clicks it for a finger, but not for a mouse, and the
    press would rest on the identity naming everything that matters);
    refusing every press whose element moved at all between its
    pointerdown and its click (a message slid by a commit elsewhere is
    still what he pressed, and the browser clicks it); making the rest
    of the press a new act that copies the press's fields (it lost five:
    the layer its click closes, the layer outside which it began, the
    layer it began over, its pointer and its number).

    What his scroll brings into view. A control the measure draws with
    no record (in view now, not drawn since the last measure) is still
    where it is, as his scroll brought it, only when all of these hold;
    otherwise it moved now and waits the 400 ms. Each row's mutant takes
    out that part alone and fails the cells named, 3 of 3
    (`still-scrollown.mjs`):

    | it needs | how the page knows | fails without it alone |
    |---|---|---|
    | his scroll taken in before the measure judges | `scrollsSeen` at the measure's start | measure-takes-own |
    | a place his first scroll of a scroller counts from | `scrollersHeld`: a scroller is taken in the first time a measure draws a control it holds | first-wheel-450, first-wheel-at-once |
    | nothing the page heard of since the last measure | `measureSoon` marks every cause (`changedSince`) but his own two: the bar following his pointer (`his-hover`) and his scroll (`his-scroll`); slk's changes and a timer of the page's (one that clears a note) come in through the DOM's mutation observer | wheel-timer-same-frame |
    | no stream's box or content changed size since the last measure | `paneSizesSeen` at the measure: each stream's client width and height and its content's offset width and height | wheel-far-picture-same-frame |
    | the measure is the one in the frame after his scroll | `measureSoon('his-scroll')`: his scroll's mark (`hisScroll`) ends there | wheel-far-then-move-300 |
    | it stood out of view before the scrolls since the last measure | `cameFrom`: its box moved back by how far each scroller holding it scrolled since the last measure (`measuredAt`), whoever scrolled it | hover-same-frame, hover-after-wheel |
    | no sticky or fixed box holds it still in a scroller that scrolled | `pinned` in `cameFrom`, from the record's `pin` (`pinOf`): such a scroller's scroll is left out of the move-back, so the box stands where it was drawn, in view | pinned-after-wheel, picker-sticky |

    Most cells are stopped by two of these, so one taken out fails only
    the cells where it stands alone. The move-back also stops
    wheel-then-move-300 and wheel-picture-same-frame: the box moved back
    by his 300 px wheel lies in the window. So each has a far twin whose
    600 px wheel leaves the moved-back box above the window. The
    stream's size also stops wheel-change-same-frame and
    wheel-then-shrink-*. The mark and the measure after his scroll each stop
    wheel-then-timer (a note a timer of the page's clears 395 ms after
    his wheel; the check's own note, since what an action did is said in
    a toast and no script clears a note by a timer): with both taken
    out, it acts, 3 of 3. A control the browser shows on hover after his wheel (a Drafts
    row's Delete) is caught by the move-back: moved back by his scroll it
    stood in the window, in place all along (without the move-back both
    hover cells act, the measure after his scroll in place). On the page before this
    change every one of these cells acted, 5 of 5, and a click 450 ms
    or 2 s after his first wheel in a view just opened was refused
    (first-wheel-450, first-wheel-at-once: clickWaits 400); now that
    click and one his wheel alone brings under the pointer
    (wheel-brings-unseen) act at once.

    What a fold shows waits the 400 ms when the page or slk's redraw
    opened the fold, and acts at once when his own press or key did
    (`hisFolds`). Chrome lays out what a shut fold hides, so it has a box
    in the window all along: judged by that box alone, a click acted
    about 10 ms after a redraw opened the fold under the pointer
    (`still-folds.mjs`). The page cannot see who opened a fold, only when:
    one it opens itself from the moment he lets the button go to the end
    of that click, or up to 100 ms after a key of his goes down, counts
    as his. slk's redraw never does.

    What comes back. A control the measure saw in view and a later one
    out of view or hidden (display, the hidden attribute, a look whose
    rules make it no control) has left (`left`), and the box it stood
    still in goes with it. When it is in view again, wherever it stands,
    it came now and waits the 400 ms, unless his scroll brought it back
    by the rules above: then it is still wherever it stands, as a
    control with no record is, and a click acts at once. Its record held
    where it stood when it left, so until his scroll put it back in that
    very place it read as moved, and any message, link or line of the
    Claude Code panel he scrolled away from and back to refused his
    click for 400 ms (`still-back-in-view.mjs`: his wheel and his
    PageDown in a channel, his wheel in the panel). A control whose
    label alone changed while it was out of view (one more reply) comes
    back the same way (stream-renamed); one that acts on something else
    by then (its data attributes, its link, whether it is pressed or his)
    is another control and waits (stream-retargeted), and so does a line
    of a fold that the page opened out of his sight (panel-fold) and a
    message with another name (message-renamed). What it takes to be his is the table above and nothing less:
    the page's own scroll waits even in his wheel's window or in the
    task of his scroll's event (stream-own, stream-newest, panel-own),
    and so do his scroll within 400 ms of the page's
    (stream-own-before), his scroll with any change in its frame
    (stream-change, panel-change), and what a style sheet had hidden in
    place and shows in that frame (stream-hidden). The panel's j, k and
    G scroll by the page's own hand (`slk.ownScroll`), so what they
    bring waits, as before. Before, the measure kept its record from
    when it was last in view, so a control back in that very box counted
    as still, though another stood there meanwhile: the Claude Code
    panel shown and hidden again under the thread, g g then G, a thread
    taking the conversation's column and q (session.mjs, pinflow.mjs; a
    message selected and a reaction pill's react posted 40 to 360 ms
    after). One exception: a measure that sees a control out of view
    while its stream's keep is due (`slk.keepDue`: the content changed
    height and `keepPlace` has not run yet) does not count it, and the
    next measure judges it again. The frame's measure runs before the
    ResizeObserver that keeps the place, so it can see a message out of
    view that the reader never sees out: press-still's "a photo above
    every note loading, X in the middle", where X stays in place. In
    view means in the window and in what the control's stream, or the
    Claude Code panel's transcript (`.sp-scroll`), shows: one in the
    window but clipped there (`unseen`) has left too, by the same rules
    and the same exception (the transcript has no keep). A card over the
    panel's box takes room from the transcript and covers its last
    lines; when slk took the card away, a click at once acted on the
    line that came under his pointer, where it now waits (panel-card).
    One the card covered in part waits in that part alone: where a
    stream or the transcript shows more of a control than at the last
    measure (`showedIn`), its still box is cut to what showed then, so a
    click on the part he saw all along acts (panel-card-part,
    panel-card-seen; thread-line-part for a line over the thread, as the
    state line is).
    At 500 px the state line's "Waits for you" takes three rows, the
    thread's top edge goes down 42 px and the messages there stay where
    they stood, clipped; when the ask ends a reaction pill comes back in
    its box, and a press on it 40 to 350 ms after posted a react
    (session.mjs, "what the state line uncovered"). What a layer covered
    comes the same way when the layer closes, and so does what the
    completion list covered: it is no layer, drawn over the page and
    taking no room.

    A pin counts only between the control and the scroller that scrolled
    (`pinned`): a box that is fixed or sticky outside it, or the scroller
    itself fixed (the presence menu), moves with nothing and says nothing
    of that scroller's scroll. At first every pin above the control
    counted, so in every scroller that sits in a fixed box (Jump, the
    forward, marks and New message pickers, the shortcuts menu, the
    profile card, the form, the presence menu) a control his wheel alone
    brought up was refused (clickWaits about 390 ms), where in a pane it
    acted. `still-scrollers.mjs` has a cell for each scrolling element of
    the page, from a table of every stylesheet rule that lets a box
    scroll (`scrollers/table.mjs`, checked against the stylesheets by
    `static.mjs`): his wheel alone brings a control with no record (wholly
    past the window before it) under his resting pointer, and a click at
    once acts. The measure's view is the window, not the scroller's clip:
    a control the clip hides inside the window has a record, which his
    scroll moves as before. Where slk's own content cannot reach past the
    window the cell adds copies of the scroller's last control (the
    presence menu, the form, the draft preview). The More menu and the
    emoji picker have no cell: no fixed or sticky box holds them or
    anything above them (`static.mjs` checks the chain), so the pin never
    counted there, and slk's own content in them never reaches past the
    window, so no control with no record can be brought up in them; they
    are not covered until the measure's view is the scroller's box. Two
    cells of the test's own: a scroller inside a sticky box in a stream
    (nested-inner) acts, for the sticky box holds its controls still for
    the stream's scroll, not for the inner one's; a sticky box at the
    foot of Jump's rows (picker-sticky) is still refused, as it stands
    still inside the scroller that scrolled.

    Why the size is read at the measure and not heard from the streams'
    ResizeObservers: an observer's callback runs after the frame's
    animation callbacks, so it marks after the measure of the frame it
    reports, and with it (and no size read) wheel-picture-same-frame
    acted. The size read cannot see a change that keeps all four sizes
    (a transform, a style that only moves). Such a change after his
    scroll's frame is caught by the measure in that frame, which ended
    his scroll's mark: what it brings is a move.

    Why the move-back refuses nothing his scroll brought: a no-record
    control that only scrolled was outside the window at the last
    measure, since the measure records every control whose box meets
    the window, and its box moved back by the scrolls since then is that
    box. The move-back adds up every scroller holding the control, his
    scroll and the page's (a script's scroll is refused by
    `scrolledByScript` anyway). The action bar that follows his pointer
    is drawn anew on each hover, so it never reaches this branch.

    Not covered: a change heard of by nothing, keeping every stream's
    size, in the very frame of his scroll, that brings in a control
    which stood out of view before (a transform moving a control in from
    outside the window). slk's assets have none: slk's changes go
    through the DOM, and the only CSS motion is two chevrons turning for
    0.12 s and the hints' 150 ms show, each started by a change the page
    hears. A scroller that holds no control in view is taken in at its
    first scroll event, with no delta: a control his first scroll of it
    brings under the pointer waits once (`.dpreview`, the draft preview,
    whose visible part may have no link). A code block is no scroller:
    `.code` hides its overflow and wraps every line (page.css), so it
    holds nothing his scroll could bring in.

    Every caller of `measureSoon`, and whether it marks:

    | caller | what it hears | marks |
    |---|---|---|
    | `changed`, from the DOM's mutation observer | slk's changes, the page's own (its timers' notes among them), his act's | yes |
    | `slkApplies`, before and after slk's apply | slk's changes | yes |
    | `slk.hisHover` (select.js, session.js) | the bar following his pointer; the Claude Code transcript's scroll anchoring turned on or off as his scroll leaves or reaches its end | no (`his-hover`) |
    | the document's `load`, `transitionend`, `animationend`, `resize`, the fonts' `loadingdone` | a picture, a motion that ended, the window, a font | yes |
    | `scrolledBy`: slk's own apply's scroll, a scroll not his, one in his act that is no wheel or key of his, the page's or the browser's part of his, an anchoring scroll | a scroll that is not his | yes |
    | `scrolledBy`: his scroll | his wheel, scroll key or drag | no (`his-scroll`) |
    | `slk.ownGlideEnd` (session.js) | the end of a scroll the page made frame by frame, the transcript following a new line | yes |

    A step of such a scroll (`slk.ownGlide`) asks for no measure and
    marks nothing ("The transcript follows a new line by a short glide").
    `paneSizesSeen` marks at the measure itself. The marker that tells
    when a change showed (`whenShown`) is no change: `changed` and
    `slkApplies` leave its coming and going out (`isMarker`). Before, every
    move was measured three times, once for itself, once as its marker
    went in and once as it went, on a wheel turn, j and the bar following
    his pointer alike; and what his wheel brought up in a frame with a
    marker (his turns one after another, each with a move) was not his and
    waited. `guard-own-marker.mjs` holds one measure for each, and that a
    real change in such a frame still makes the click wait.

    What the marker's extra measures also did, and no longer do. A move
    no event reports (a rule put into a style sheet by a script, say), in
    the frames after a move the page heard, was found by them; now it is
    found at the press. With one such move and a press 600 ms after it,
    the press acted; now it is refused, says why, and the next one acts.
    A control that such moves take away and bring back is taken as never
    moved, so a press on it acts at once; that hole is older: the
    marker's extra measures only closed it for the first frames after a
    heard move. And they made a scroll that nobody marked wait when it
    came after his scroll key's own (still-back-in-view.mjs:
    key-other-way): with the marker left out and a key's scroll still his
    in every pane and both ways, a click on what it brought acted. So the
    marker is left out only together with the key's rule below, one pane
    and one way.

    The costs: a control a change brought into view in the frame of his
    scroll waits the 400 ms, as do the controls in the older messages
    slk loads when his wheel reaches the top; a pinned control that
    shows after his scroll waits (slk's two sticky boxes, the list's
    header and foot, are always in view, so none does today). Pictures
    with no size loading while he scrolls make some controls wait, and
    this change adds nothing to that wait. slk gives no size to a Block Kit image block and to a legacy
    attachment's image (an unfurl, a bot card, a forwarded message); a
    file's picture has its size, and the small images of a context block
    or a section are sized by the style sheet. How common the unsized
    ones are in his channels is not known. Measured in probes (not
    checks): his wheel steps a channel 100 px up every 350 ms, 50 steps,
    and at 80 and 300 ms after each step the controls in view whose
    click would wait are counted, summed over the steps. With the
    pictures in ordinary messages, whose place keepPlace holds as they
    load, the page waits as the one before this change did: 27 of 396
    controls at 300 ms on both, 30 of 390 at 80 ms against 74 of 393.
    A second probe samples clicks after each 100 px wheel step, at 3
    points across and a row every 23 px, so a control under all three
    points counts three times; these figures are of the page before the
    held Space kept its first keydown's aim. With no pictures, 0 of 681
    to 804 sampled clicks on a control his scroll brought would wait, at
    click delays of 80, 300 and 600 ms. With pictures (9 load in a
    pass), the page makes 7 to 9 scrolls of its own in a pass, and 30 of
    345, 18 of 399 and 3 of 396 sampled clicks on a control his scroll
    brought would wait at 80, 300 and 600 ms; each figure is one pass,
    and the 80 ms figure moved between 42 of 288 and 59 of 300 on one
    earlier commit. Where loading pictures push the
    view (one message of 300 linked lines with a 480 px picture after
    every 6th, which no place-keeping holds), about 88 to 107 of 355
    wait at 300 ms against 53 to 61 before, and the difference is no
    cost: it is clicks on controls a loading picture had just pushed
    into view, which the page before let act (the fault this change
    closes), and controls that moved with his scroll alone counted at
    two readings when the measure of the picture's move landed late,
    260 to 303 ms after the step, so one move was still inside its 400
    ms at the next reading. The measure after his scroll costs one
    measure in each frame he scrolls, where with his pointer on no
    message (no hover bar asking) there was none: 20 wheel ticks of 40 px made 20 measures,
    14.5 to 15.2 ms in all, where they made 0 before (with his pointer
    on the messages, 20 against 19). A measure of 61 controls takes 0.29 to 0.30
    ms at the median here, 0.25 to 0.29 ms before (5 batches of 100).
    Rejected: marking from the streams' ResizeObservers (above); keeping
    his scroll's mark until the next measure, however late (before this
    change a change of slk's seconds after his wheel gave what it
    brought under the pointer as his).

    His wheel. A wheel makes a scroll his for one scroller and one way
    (`wheelHeard`, `willScroll`): the nearest scroller round the pointer
    that has room that way, for 500 ms (`hisScrollMs`) from when the page heard the wheel.
    A wheel over a pane at its end or over what cannot scroll opens
    nothing, and an unmarked scroll of another pane, or of that one the
    other way, is no scroll of his (still-back-in-view.mjs:
    stream-wheel-header, panel-wheel-top, panel-wheel-thread,
    stream-wheel-other-way), nor is one 600 ms after it
    (stream-unmarked). Over a box that stands at its end, the pane round
    it scrolls, and that is his (stream-over-inner). Before, any wheel anywhere made
    every scroll of the next 1000 ms his. 500 ms: after one wheel in
    headless Chrome the last scroll event came 57 to 147 ms after the
    page heard it, and 300 to 304 ms after with the page busy for 300 ms.
    A trackpad's momentum needs no more, as it is a run of wheels, and
    each opens the window again. Not verified: a real trackpad, and a
    gesture that Chrome keeps on the pane it began in while another
    scroller comes under the pointer; if Chrome names the new one as the
    wheel's target, that scroll counts as a move and a click waits.

    His scroll keys. A key makes a scroll his the same way (`keyHeard`),
    for one scroller, one way and 500 ms, when `scrollKeyScrolls` says
    so, asked once at the top of `actEnded`,
    when the key's event is done; nothing else tests a key against the
    scroll keys (`static.mjs`). It asks that the key is PageUp,
    PageDown, Home, End or Space; that its default is not prevented
    (neither the page nor a layer took it); that it is held with no
    modifier but Shift on Space; that it is not in a field (an input, a
    text area, a select, editable text); and, for Space, that it is on
    the page, on a link or on an element that takes no focus of its own
    (a button presses on Space and keeps it). It scrolls the nearest
    pane with room round what has the keyboard, or with nothing there
    round what he pressed last (`pressPath`; once slk drew that anew,
    round what held it), as Chrome does: measured with the keyboard on
    the page after a press in each column, on a button of the header
    (nothing scrolls), on a stream, with nothing pressed yet (nothing
    scrolls), and after what he pressed was replaced. The last scroll
    event of a key came 152 to 251 ms after the page heard it. Before, a
    key made every scroll of the next 1000 ms his, in every pane and both
    ways (still-back-in-view.mjs: key-late, key-on-header and
    panel-key-thread, each red then; key-other-way, green then for the
    marker's extra measures alone, and red without them;
    key-pressed-drawn-anew for the pane he pressed in). The page's own
    scroll inside a key's 500 ms is the page's (key-own). `willScroll`
    alone writes what his wheel and his keys scroll, and only the wheel's
    listener and `keyHeard` call it (`static.mjs`). The static
    rule holds every scroll the page makes to the mark (`slk.ownScroll`,
    above), `scrolledBy` takes the browser's pull back into range out,
    and the browser's scroll anchoring moves nothing under the pointer;
    the checker found no unmarked scroll, fragment link, smooth scroll
    or `reportValidity`. Its figures on 360163df, not rerun here: the
    page's `select()` and `setSelectionRange` (the caret's moves in
    page.js) scroll no pane (the field partly below the view, and its
    end with the field's top 300 px under the view's bottom, 2 of 2
    each); the only pane move there is the focus inside
    `slk.ownScroll` (1572 px, all of it marked), and a click on what it
    brought acted 0 of 8, with his wheel over the header and without.
    The window growing taller with the channel near its end (pulled
    back 100 px), wider from 1100 to 1440 px with no thread open, or
    taller with the list at its end (pulled back 200 px): the click on
    what came under the pointer was refused 12 of 12, 2 of 2 in each
    case with his wheel over the header inside the second it then opened
    and 2 of 2 without. Not verified: a real
    trackpad gesture that runs on after the pointer leaves the pane. By
    where his cursor is, with the `still-scrollown.mjs` cell for each:

    | where his cursor is | PageUp, PageDown, Home, End | Space | Shift+Space | an arrow | with Ctrl, Alt or Cmd |
    |---|---|---|---|---|---|
    | the page or a pane | his: the pane scrolls (his-end, his-pagedown) | his (his-space) | the page takes it (shift-space-on-pane) | the page takes it, j and k (down-on-pane) | not his |
    | a link his Tab focused | his: the pane holding it scrolls | his (his-space-on-link) | the page takes it | the page takes it | not his |
    | a button | his: the pane holding it scrolls (his-pagedown-on-button) | the button presses (space-on-star, space-on-button-in-channel) | the page takes it | the page takes it | not his |
    | a text box (the message box) | the box's caret or text (pageup-, pagedown-, home-, end-in-box) | types (space-in-box) | types (shift-space-in-box) | the caret (up-, down-, left-, right-, shift-down-in-box) | the box (cmd-down-, alt-up-in-box) |
    | a one-line field (the emoji picker's search; Jump's, the forward and New message pickers', search's) | Home and End move the caret; PageUp and PageDown are not the field's: the pane holding it scrolls, not his, so what it brings waits | types | types | the caret or the picker's rows (down-in-jump) | not his |

    The one-line field's PageUp is the checker's on 360163df: in the
    emoji picker's search it scrolled the stream that holds the picker,
    and the page counted it not his (a field takes every key, for
    `scrollKeyScrolls`). A named cost: what that scroll brings waits
    400 ms. Its PageDown, Home and End, and the other one-line fields,
    are from reading: the same kind of input; which pane each scrolls,
    if any, is not measured.

    Shift+Space outside a field is the page's wherever his cursor is:
    the page's listener for Enter or Space with Ctrl, Alt or Shift (in
    the keys section, after the held keys) stops it outside a field,
    and on a select, and does nothing else, so it scrolls nothing and
    opens nothing, and its default is prevented before `actEnded` asks.
    The Shift that `scrollKeyScrolls` lets by on Space is therefore met
    only where the page has stopped the key already. No cell covers
    Shift+Space on a link.

    The arrows are not scroll keys: wherever the page lets one by, a
    listener takes it (select.js's j and k on the streams and the page,
    the list's rows, the pickers' rows, the menus) or a field does.
    With a modifier an arrow can scroll a pane natively: Alt with an
    arrow, and on a Mac Cmd+Up and Cmd+Down, which the page lets by and
    Chrome turns into a scroll to the pane's top or end. A key with a
    modifier is never his: a hold on the safe side, where what that
    scroll brings waits 400 ms. A link takes no key of these, so Space
    on a link scrolls its pane; a button takes Space alone. Each
    not-his cell is refused 5 of 5 (361 to 378 ms) and each gain cell
    acts 5 of 5, clickWaits 0; on ff497ebe every not-his cell acted, 5
    of 5. The box and the star stand outside the channel's stream, so a
    key that reached them opens nothing there whatever `scrollKeyScrolls`
    says; what it says of a target is held where the target stands in the
    pane that then scrolls. With the target test out,
    space-on-button-in-channel and end-in-field-in-channel fail; with
    the field test alone out, the second; with a button taking no Space,
    the first. The link allowance out fails his-space-on-link; a button
    taking every key fails his-pagedown-on-button.
