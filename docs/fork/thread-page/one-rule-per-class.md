## One rule per class, not per case

- **One rule per class, not per case.** Round 4's two reviews found
  cases the earlier rounds had fixed one at a time; each was one case
  of a class, and fixing the listed cases left the next one open. So
  each class has one piece of code every case goes through, and one
  check that walks every case from the page's own registry, so a case
  added later is walked, or fails and names itself, without an edit:
  - **The target of a message action** (`target.js`).
    `slk.target.message()` is the message every key, menu row, button
    and panel acting on "the selected message" gets: the keyboard
    column's selected message while it is on screen by `slk.ask`'s rule,
    else nothing. A view or a cover hides the column's messages, so
    under the Home, Drafts, Activity, Threads, search or pins a message
    key finds none and does what the terminal does there. A layer
    opened for a message declares it (`target()`), and the layer system
    ends it as soon as that message is not the target (after any change,
    scroll or resize; a key or a press that comes first ends it and
    does nothing else). The shortcuts and forward panels, which cover
    the message, name it (author and an excerpt). Why: on the Home `U`
    marked a hidden message unread in Slack and `.` then Enter ran a
    shortcut on it. `targets.mjs` presses every key the page has and
    every key the terminal's `messageActingKeys` names under every view
    and cover, and walks every layer that declares a target through
    every loss `questions-lost.mjs` walks; the terminal's list and the
    keys each view keeps come from
    `tools/pagetest/fixture/keys/hidden-pane.json`, which
    `TestPageHiddenPaneKeysFixture` writes from the terminal's code and
    fails on when stale, and the parity table has a row for each
    message key under each view. Not covered: the page has no Activity
    `y`/`o`/`O`/`Alt+O`, Home `o`/`O` or Drafts `i` of its own (the
    terminal's views keep them; under the page's views they do
    nothing); `t` zooms the page's own thread under a view, where the
    terminal swallows it; the image viewer declares no target (it
    sends slk nothing). slk does not refuse a page action for a resize
    or a scroll: what slk shows has not changed (see the look report
    above).
  - **A field with results** (`slk.results`, `page.js`). Every field
    that shows what slk found for its text (the emoji pickers, New
    message, the list filter, Jump, the forward picker, the box's
    completion, search) numbers its queries, shows only the newest
    answer, and acts on Enter or a click on a row only while the rows
    shown are for the text in the field; while a query is on its way
    the field carries `aria-busy` and says "Searching…" after 150 ms.
    Why: Set a status posted the emoji of the search before the last
    letter, New message opened a DM with the previous match, the list
    filter opened the previous match. `results.mjs` walks
    `slk.results.fields` with a slow stub. Not covered: the pins
    filter and the command line's completion filter what the page
    holds, with nothing on its way, so neither registers; a click on a
    search result whose query the field no longer holds still opens
    it, as the result is labelled with its own query.
  - **A list that redraws** (`slk.rows`, `page.js`). Every menu and
    list keeps the keyboard's row by what the row is; once that row is
    gone the keyboard is on none until the next move, and Enter does
    nothing. A field's list keeps its row through another answer for
    the same text, and starts at the first row for new text. Why: the
    status menu redrew and Enter posted the row that took the old
    one's place. `rows.mjs` walks `slk.rows.lists`, redrawing each
    with its rows reordered, a row added above, and its row gone. Not
    covered: More draws once per open and per view, so nothing redraws
    it while open; the channel list keeps its own row by key (it falls
    back to a section's header, as slk's sidebar does) and does not
    register; a file pinned with no link is kept by its place.
  - **A held key** (`page.js`, Keys). The browser repeats a held key's
    keydown; one listener ahead of every other drops each repeat but
    for the keys that move: the arrows, PgUp, PgDn, Home, End, Ctrl+N
    and Ctrl+P, `j` and `k` with no layer open, the keys the open layer
    names in its `repeats` (`j`/`k` in the menus, Space in All keys,
    `h`/`l` in the viewer), and typing in a field the hold began in. No
    handler keeps its own `e.repeat` test. Why: a held Enter posted 16
    status changes, 16 jumps to a mark, 16 pins and 16 App Home
    presses, each found and guarded one at a time before. `layers-held.mjs`
    holds every layer's own keys, Enter, Space, Esc and Backspace over
    it, and every page key with a message selected, and expects one
    action at most, no second layer and no typed text (a held `i`
    opens the box once); it holds `j` in the thread, ↓ in More and a
    letter and Backspace in the box and expects them to go on;
    `apps.mjs`, `pins.mjs` and `presence.mjs` hold Enter on a Home
    button, a pin and the status form and snooze field. Not covered:
    the arrows go on in every layer, so a held ↓ in a question goes on
    moving between its buttons (it answers nothing).
  - **Every layer alike** (`page.js`). A layer declares `el()`, what it
    draws. One trap keeps Tab and Shift+Tab in the open layer's `el`
    (after a layer that takes Tab itself), stopping only where the
    browser's own order would (a row with tabindex -1, which the
    keyboard's row moves through, is no stop: a redraw of the list took
    the cursor off it, to the page); a layer of rank menu closes
    on a press outside its `el`, and that press and its click reach
    nothing (its row of `outsidePress`, done by the one listener for a
    press outside the top layer; `slk.endBy` does the same for the
    target guard), but for the
    list filter and the command line (`inPlace`), where a click
    elsewhere is the reader's next act; Enter or Space with Ctrl, Alt
    or Shift is no press of a row, a button or an answer, and Enter
    with a modifier does not act in a one-line field; the key line
    draws above every shade, and All keys, the one sheet tall enough to
    reach it, ends above it at every window size (`layers-review.mjs`).
    Why: Tab left eleven layers (from the
    profile card it scrolled the thread and posted `older`), a click
    outside a menu pressed the button under it, Shift+Enter answered a
    question and ran a shortcut, and the key line read at 1.41:1 to
    1.99:1 under the shades. `layers-alike.mjs` walks every registered layer
    for Tab, every menu for a click outside, and the key line and the
    layer's text for 4.5:1 (`lib.mjs` `unreadable`), and `rows.mjs` each
    list's keyboard row. A control that is off and dim to say so
    (`aria-disabled`, drawn under its full strength: the rule dialog's
    Save before the rule can be saved, a choice of Where that names
    nothing) is not measured there, and the row names each it left
    out, as `settings-states.mjs` leaves out the Mode's dimmed choices;
    one that is off and drawn at full strength is measured as any text. Not covered: whether Slack's own menus swallow
    the first click outside them (the review inferred they do; the page
    follows that); text drawn by `::after` (the "Searching…" mark) is not
    measured.
  - **A menu cannot be left out of the rule** (`static.mjs`). What a
    press outside a layer does is read from `outsidePress` by the
    layer's name, and `static.mjs` holds that table and `layerKinds`
    to the names it reads in the source. So a layer is
    named with a string where it registers, its name first, and
    `static.mjs` fails one whose name it cannot read. Why: the
    sidebar's five menus (a row's "…", Snooze until, the sessions list,
    a thread's group menu, a group's menu) registered as
    `pinned-${name}`, `static.mjs` read no name and passed, and with no
    row the one listener stopped a press outside one and closed
    nothing: the menu stayed until Esc, and a second click on "…" did
    not close it. `layers-alike.mjs` failed for all five but runs only
    in the full tier. `static.mjs` also names every element a script
    appends to the body (`overPage`) with the layer that draws it, or
    as no layer with why, so a new one fails until it is named.
    `menus-outside.mjs` opens every menu by the mouse and by its key
    and clicks once on each kind of place outside it (a button and a
    message in the channel, the channel list, empty ground, another
    sidebar row, the sidebar's empty space, a thread message, the reply
    box, the Claude Code panel's text and box), then a second time on
    what opened it; `row-actions.mjs`, in the fast tier, holds the
    sidebar's "…" menu by name. Not covered: a popup a script draws
    inside a column is named by no rule (More and the emoji picker are
    layers); a box's completion list is no layer, and closes on a press
    outside it and its box by its own listener (`complete.js`,
    `complete.mjs`).
  - **A layer for a message never scrolls its message away**
    (`slk.placeLayer`, `target.js`). Every layer that declares a
    `target()` is put on screen by this one function: the stream keeps
    the message's last line (or all of a shorter message) in view, and
    the layer takes at most the room left under it, with its own scroll
    inside when it is taller (its list scrolls the keyboard's row into
    view). More and the emoji picker hang under the message, a
    question under the message's text, the mark wait scrolls the message
    into view; the forward, profile and shortcuts panels stay centred
    over their shade, sized by their stylesheet, and only record the
    message. Why: in a window too short for a layer and its message,
    showing the layer whole scrolled its message off screen, and the
    target rule above closed it as it opened (at 420 tall the emoji
    picker never opened, More showed two thirds of itself). The rule
    that a layer whose message is gone closes stays as it is.
    `placement.mjs` (`placement/walk.mjs`) takes the layers for a
    message from the registry, fails on one it does not open, and opens
    each on the newest, the oldest shown and a middle message at 760 x
    420, 1440 x 420 and 1440 x 900: it stays open, its message shows, it
    shows whole, `slk.placeLayer` placed it for that message, the keys
    reach every item and the keyboard's item shows, and Esc gives the
    cursor back. A walk rather than a static rule: placing is what the
    page does at run time, and no reading of the scripts tells a
    layer's own scroll from a list scrolling its row into view. Not
    covered: the edit box is not a layer and keeps its own scroll; a
    resize while a layer is open is not walked.
  - **A kind of control looks one way: menus** (`controlKinds`,
    `static.mjs`). A menu is a card of rows, the same card and row
    whichever script opens it: the card's fill, border, 12 px corners
    and shadow, a row 32 px high with 8 px corners, the row under the
    pointer and the row the keys are on. Its look is written in three
    stylesheets (the list in `look-t3-panels.css`, `.pn-menu`,
    `.sp-menu`), so the rule is on what they say: `static.mjs` reads
    the default look's rules and fails a menu that lacks one of the
    kind's declarations or has a second height, with what to write.
    Every layer of the menus' rank is a menu there or says why it is
    no card of rows (a field, the emoji picker), so a new menu cannot
    be left out. Found when it landed: the workspaces menu's rows were
    34 px high; they are 32 now, and `kindsKnown` is empty. Not
    read: a rule for a size of window (`@media`), the slk look, and
    what a row holds (its icon, its key cap). Rejected: one rule in
    one stylesheet that lists every menu, which is the stronger form
    and waits for the three files to leave other branches; and a read
    of computed styles in Chrome, which costs a browser for what the
    stylesheets say outright. Other kinds (a main button, a panel) are
    not in the table yet.
  - **One function puts a layer on screen** (`slk.placeLayer`,
    `target.js`). Besides a message's layer it places a layer opened
    from a control: `slk.placeLayer(layer, { beside, side, align, gap })`
    puts it under or over that control, on the other side where the
    window ends first, and 8 px inside the window. Why: each menu had
    its own few lines for this (eight copies, with gaps of 4 or 6 px,
    some flipping at the window's edge and some not, two not kept
    inside the window), so a fix to one never reached the others.
    `static.mjs` fails on a line of a script that sets an element's
    left, top, right, bottom, inset or transform outside `target.js`
    unless `tools/pagetest/placers/table.mjs` names it: what places no
    layer (a drag's line and chip, the stack of toasts, the field
    that renames a pinned thread), each with why, and the layers
    that still place themselves, each with the branches its fold waits
    for. The emoji picker opened from a control is folded in. Seven are
    not yet: the command line's list, a box's completion list, a head's
    commands menu, a pinned row's menus, the presence menu, the
    session's option menu and the workspaces menu, whose files other
    branches were changing when this landed. A row whose file sets
    nothing any more fails the check, which says to take it out.
    Rejected: a second function beside `placeLayer`, which would be two
    routines again; and folding all seven at once across files in
    flight on other branches.
  - **A key has one spelling.** A key cap names its key the one way
    the page does (`capSpelling`, `static.mjs`): a modifier by its word
    and a plus (Shift+↵, Ctrl+P, Alt+O; the Mac's command key by its
    sign, ⌘+↵), Enter as ↵, Escape as Esc.
    Why: the reply box and an edit said Shift+↵ where the Claude Code
    panel's box said ⇧↵ for the same key. `static.mjs` reads every key
    a script or a Go template writes in a cap (`<kbd>`, `slk.keyCap`, a
    hint's keys; 310 when this landed) and fails on another spelling.
    `capsKnown` is a cap that still spells its key another way (none
    now). Rejected for now: one helper for every
    cap and no `<kbd>` written by hand (about 40 are, in 21 scripts
    that other branches were changing, most inside a line of markup):
    the spelling is what drifted, and the rule reads both.
