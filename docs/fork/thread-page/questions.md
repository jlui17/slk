## Questions

- **A question never outlives what it asks about, by construction.**
  The page runs signed in to a real Slack, so "Delete this message?"
  left open after its message left the screen deletes a message nobody
  can see. Three rounds fixed this one hiding event at a time (a
  resize; then a click elsewhere and Enter off the buttons; then a
  thread slk opens, a scroll, a second question), and each round's
  checker found another event of the same class. So every question
  (delete, remove a preview, load held images and Trust, hide an author,
  join a mentioned channel, the Block Kit confirmation, the Drafts
  view's delete, an App Home button that asks first, the forward
  picker's question) goes through one
  primitive, `slk.ask` (`ask.js`), and keeps no state, key handling or
  key line of its own. A script declares its kind once
  (`slk.ask.kind(name)`, which registers its layer) and asks with the
  question's element, the message it asks about (or, for a view's row,
  a `selected()` test), where the question goes (`put`), and its
  answers as one table: key, label, button, the action it sends, what
  it does. `slk.ask` then holds these rules for every question:
  - **One at a time**: asking ends the open question.
  - **The check at answer time.** Every way to answer (a click, Enter
    or Space on its focused button, its letter) first checks, at that
    moment, that the question is in the page inside what it belongs
    to, at least half of it on screen inside every box that clips it,
    the window and, under a pinch zoom, the part of the page the window
    shows (`visualViewport`), its message still the page's selected
    message and drawn, and the question the top layer. If not, the question ends
    and nothing is sent. This is what holds the rule for a hiding event
    nobody thought of.
  - **Ending early**, so the screen never shows a question that cannot
    be answered: a MutationObserver on the whole page while a question
    is open (a part's refresh, the frame's column classes, the
    selection, a layer or a cover opening) and an IntersectionObserver
    on the question (a scroll, a resize) run the same check, and the
    question ends when it fails. A refresh takes the question off and
    puts it back; the stream keeps its place with it off, so one at the
    bottom of its stream would come back below the fold and end: one
    that was on screen is scrolled back into view instead. A change of
    the window's width is treated the same way: a narrower thread wraps
    the question's words, the stream keeps its place by a message above,
    and a question that was whole on screen is then mostly under the
    fold. While everything else in the check still holds, the question
    is scrolled back into view first and ends only if it still fails
    (its message hidden at that width, or no room for half of it). The
    width reaches the page in steps (the resize event, each media
    query's change event, which moves the columns, then that frame's
    observers) and each lays the question out again, so this holds from
    the first step that sees the new width until two frames are drawn
    at it (`widthMoves`, ask.js). Rejected: comparing the window's size
    with the one the question last fitted at, which put it back at the
    first step and ended it at the next, the size by then the same. A
    window made shorter still ends a question it cuts off.
  - **Late answers.** A question that opens on slk's answer (`x` asks
    slk about the message's previews first, a join asks first) opens
    only if the reader did nothing since asking (no key, no press, no
    layer or other question open, no cursor in a field; the ask's token,
    below)
    and its message is still selected and some of it on screen when the
    answer comes; then it scrolls into view. So it never takes a key
    meant for something else, ends another question, closes a menu or
    leaves a field. When it cannot open, nothing is asked and a quiet
    note under the message says to press the key again.
  - **One answer at a time per target.** While an answer slk took is
    still pending (no outcome yet, or `pending`), the same question on
    the same target does not open again, and a quiet note says why:
    asked again after a refresh, hide, load images, remove a preview,
    forward and the Drafts delete each sent twice. The target is the
    kind and its message, or what the question names (`target`: a
    Drafts row, a forward's destination, a Block Kit button, a mentioned
    channel). The answer's run posts at once, so `slk.ask` records the
    action id `slk.post` sends while it runs. slk refuses the same forward
    to the same conversation while Slack answers the first, too.
  - **Keys and the key line from the one table**: a letter answers
    from anywhere on the page while the question is the top layer and
    no field has the cursor; Enter and Space answer only for the
    focused button, and with Ctrl, Alt or Shift they do nothing; a
    letter answers only in the case the terminal binds (`Y` is not
    `y`); Tab and the arrows move between its buttons and stay in it;
    Esc and any other key dismiss it. The key line shows ↵ exactly for
    the focused button's answer, each other answer's letter, Tab
    named for the button it goes to when an answer has no letter (Join,
    a Block Kit OK), and Esc for the dismissal, last, whichever button
    has the focus (the Join question opens on Cancel: its line read "↵
    Cancel, Tab Join" and named no Esc; it reads "Tab Join, ↵ Esc
    Cancel", the one action named once); each button's own key cap says
    the same, and a
    click on a hint does what its key does (a hint keeps the focus where
    it is on a press, since the line redraws on every focus change; under
    the forward picker's shade the line is dimmed and the shade takes the
    click). A focused answer button
    shows its focus ring however the focus got there, a click included.
  A question opens only on the selected message, so a click that asks
  (a message's bar, a Block Kit button, a mention, a Load button)
  selects its message first, as a click on the message does. The
  forward picker's question ranks just above the picker it sits in
  (`slk.ask.kind(name, { over })`), and the picker selects its message
  again when it comes back to the page after leaving it. `questions-answers.mjs`,
  `questions-lost.mjs` and `questions-late.mjs` walk `slk.ask.kinds`, so
  a question added later is walked as soon as it has an opener in
  `tools/pagetest/questions/stub.mjs` (until then they fail and name
  it, as they do for an opener whose question does not ask through
  `slk.ask`): each answer each way with the target in view, the key line for
  the focus on each button and off them, every way to lose the target
  (a resize to 760 and back, a thread slk opens at 1100 and at 760, slk
  switching the conversation, a part update removing it, a click on
  another message, `k` (which moves the selection while slk's answer
  is on its way, and dismisses an open question), a wheel or a script scrolling it away,
  another question on another message or the same one, the workspace
  menu opened by a click, a cover, the image viewer, the column's bottom
  edge cutting off three quarters of it or all of it with its message on
  screen, a pinch zoom, and for Load images the held image changing), the target lost and the answer in the same task, letters typed
  into the channel box, Enter and Space with Ctrl, Alt or Shift, a held
  key whose repeats come after the question opens, a second answer
  while the first is pending, and
  each loss while slk's answer is on its way. An answer way that asks
  afresh (Enter on a Block Kit button that has the keyboard again
  presses it) opens a new question on screen; the walk closes it before
  the next way, which would answer it and not the lost one. Every
  action POST of the walk is kept in `<shots>/questions-*-posts.jsonl`. Not covered: once a
  question has ended, its letter is a page key again (`y` copies the
  selected message's text, `1` switches workspace), as any key is with
  no layer open; and a question does not open on a selected message
  scrolled out of view: the key does nothing until it is back on
  screen.
Rejected for questions:

- **One more event per fix.** Three rounds closed the cases their
  checkers had found (a resize, a click elsewhere, Enter off the
  buttons) with a call at each place (`dropQuestions` on resize and on
  a selection), and each next checker found a hiding event with no call
  (a thread slk opens under 1280 px, a second question, a scroll). The
  check at answer time holds for events nobody listed.
- **slk refusing a channel message's action while the page's look
  report says the channel is hidden.** The look report lists a column
  only while someone looks at it and it shows its newest message, so a
  reader scrolled up, or a page whose window lost focus, would have an
  honest delete refused; two pages report apart, and a report can be
  seconds old. The page's own check is exact and immediate; slk's
  check stays what slk can know (the message is in the pane it shows,
  the draft shows what the page showed).
- **Checking on every animation frame** while a question is open: it
  would hold too, at a layout each frame; the two observers fire only
  on a change.
