## Only the reader's act moves the cursor

  - **Only the reader's act moves the cursor, the selection or the
    keys; slk's answers move them only with the token of their ask.**
    Each of these is one function every script goes through, and
    `tools/pagetest/static.mjs` reads the scripts and fails on any
    script that goes around it:
    - *The act* (`page.js`, "The reader's input, ahead of everything").
      An act is one input of the reader's and everything the browser
      does for it: a key, with its typing, its paste and the click Enter
      or Space makes on a button; a press, with its mouse events and
      clicks, and the presses of one multi-click; a drop; a move of the
      pointer (Chrome sends mouse events under a pointer at rest too, and
      those are none). `trusted(e)` is the one test that an event is his
      (`static.mjs`: nothing else reads `isTrusted`). `gate`, the first
      listener the page adds, on window in capture for every act's
      event, opens the act an event starts, asks whether it may act
      (`admit`, below: always, but before the first paint and while his
      own request is on its way), and stops every event of an act it
      may not;
      keyup, input and the wheel alone start none. Every listener the
      page adds for an act's event or a focus event runs wrapped, and
      after the last one of each dispatch `actEnded` notes whether the
      act's end event has come. An act is judged at its two ends and
      never in its middle (addendum 3, after gate 9): at its first event
      the gate admits it and takes the place as it is then; at its end
      `judgeEnd` lands his keys, once, where the act left them. The end
      is an event, never a timer: a press's
      release (its click comes in the same task; a press released off
      its control gets no click and ends there), a key's keydown with
      the text it types in the same task (Space on a control: the click
      its keyup makes), a drop's, a composition step's or text's input,
      a select's change (an act of its own; a refused change puts the
      old value back). `judgeEnd` runs in a task queued then on a
      `MessageChannel`, which a hidden page does not throttle as it does
      a timer, after the browser's own steps for the input (Tab's focus
      move, a press's focus, the menu its click opens). A place in the
      middle (a field blurred before a layer opens, the cursor at
      mousedown) is never judged: at gate 9 such places landed his keys
      in slk's column.
      slk's data that comes while his button is down leaves the press
      his: what his pointerdown did is his move, and the data is judged
      as one that comes after an act of his. The rest of the press, to
      its release, is the same press (`restOf` makes its act from the
      press's own, `{ ...mid }`, so the layer its click closes, the layer
      it began over, its pointer and its aim all stay), let act whatever
      the data moved. What
      decides the click itself is where it lands: on what the press
      aimed at, it acts; on something else, it is refused (below, "A
      click acts only on what the reader aimed at"). Before, on
      fe30793e, the rest was a new act that lost the press's fields:
      under a question, a press outside it while a count changed sent
      nothing and the question stayed; a link outside it opened its tab
      and the question stayed; and a list row asked to open its
      conversation and the filter stayed.
      The safety rests on a flush, not on the task's timing: an end that
      is due is judged first when the next act starts and when slk's
      data is applied, so neither is ever measured before it. Anything
      else that ends the act (its backstop, a mover outside it, a
      refused click) judges nothing, and an end whose window changed
      size or zoom before its task judges nothing: the next act is
      judged against what that moved. Nor does the end of a move of the
      pointer that finds his keys in another part than it began in: a
      move puts his keys in no part. Before, a window made 250 px high
      over an open question took his choice to the channel with no act
      of his, when Chrome sent a mouse event at the resting pointer's
      new place in the page before the page heard of the size: the
      move was let act with the question still open, what it drew
      again ran the check that a layer's message is on screen
      (`target.js`), which closed the question at the new height, and
      the move's end took the channel as where he chose. Once judged,
      an act takes no more
      events (a move of the pointer after a click is a hover of its
      own) but the next click of a multi-click. The act ends at the
      first of: the next act, slk's data applied (`slk.watchTyping`), a
      mover called outside it (`slk.may`), and 100 ms (a press's,
      counted from its release; one that began with no button down, the
      second click of a double click whose first was refused or the
      context menu key, is released at its start, else it would stay
      open and bless every later change as his). `slk.inAct()` is true
      while it is open. A token `{ at, acted() }` is taken only inside an
      act; `acted()` turns true at the reader's next key or press, the
      gate's stopped ones too, but for those stopped while the keys wait
      for his request. `slk.may(since)` is the one test: with a token,
      only while it has not acted; without, only inside an act. No other
      script names the token's maker or the reader's last act.
    - *The cursor* (`slk.cursor(el, since)`): the only call of `focus()`,
      `select()` or `setSelectionRange()` in the page (`slk.caret` moves
      the caret in the field that has the cursor). What the page takes
      off and draws again keeps the cursor (`slk.keep`, the marks), but
      only to where the reader had it, and not once the page moved it
      since. A layer gives the cursor back on close with the token of
      the reader's last act in it, to where the cursor left to go into
      it: the cursor coming back into it from nowhere keeps that, so
      a form slk opened over his box gives the cursor back to his box.
      A layer with nowhere to give the cursor back to (opened with the
      cursor nowhere, or its opener hidden by now, as the channel
      header's commands button under a view) takes it out of what it
      drew as it closes: the cursor is nowhere, as after his Enter on the
      same row, and his keys land as they do after that Enter. Before,
      his press on the row left the cursor on the hidden row, which reads
      as the ground column it sits in (`layers-key-opener-press.mjs`).
      A press on a control that is no field (a button, a summary) takes
      the cursor at its click, through `slk.cursor`, where the browser
      would take it at mousedown: what the cursor leaving a field redraws
      (the key line, the selection bar) cannot move under the pointer
      while the button is down, so his own press is never refused as
      "The page moved", and a press he releases off the control leaves
      the cursor where it was. The other way, the page's redraws waiting
      for the act's end, would have to reach every script that redraws
      on a focus change. A row of a list in a column that is a button
      only to a screen reader (a search result, a pin, the first line of
      a view's row: `role="button"` with no tabindex, named by
      `rowButton` in `page.js`) is no such control: it cannot take the
      cursor, so its press stays the browser's, which takes the cursor
      out of a field at mousedown and selects the row's text on a drag
      (`pins.mjs`, `views.mjs`). Held as a control, a click on a pin with
      the cursor in the pins' filter left the cursor in the field and the
      next j typed there, and a tabindex put the cursor and the browser's
      focus ring on the row's first line.
      `static.mjs` also fails an opener that blurs a
      field before it opens its layer. What slk's apply takes from under his
      keys lets go of them inside the apply (`letGo`), not in an
      observer's later microtask or at the browser's next frame: a layer
      whose message is no longer the target closes, and a field the
      apply hid (the reply box when the thread closes, the message box
      under a view) gives up the cursor, so a writer takes the place his
      keys are in, not one they are about to leave. Something that
      cannot take the cursor opens without it and says how to take it:
      the edit box ("Press E to go on editing.", also when slk draws an
      edit again after a reconnect took it away), a form slk opens of
      its own accord ("A form from <app> is open. Your next key goes to
      it; Esc closes it."), a form that came after the reader went on
      (it waits for Ctrl+O, which stays).
    - *The selection and the keyboard's column* (`select.js`: `select`,
      `slk.focusColumn`; `slk.col` is written nowhere else) and *a list's
      keyboard row* (`slk.rows`' `set`): moved inside an act or with a
      live token. The keyboard leaves a column the frame stops showing
      all the same (the column, not its messages: a view or a cover hides
      the conversation's messages while the keyboard is in it), and a
      list's row is let go when its row goes. A
      thread slk opens of its own accord at 1440 leaves the keyboard in
      the channel; one the reader asked for (Enter, a Threads row, an
      Inbox row) takes it, with the ask's token. The sidebar and search's hits keep a row
      of their own that only their keys and clicks move.
    - *A token per request* (`slk.post`, `slk.late`): every request gets
      its own token, handed to the late arrivals that answer that type
      (`slk.late(name, { asks })`: the form, a landing, a jump to a mark,
      More's answers, the edit text, the join question, a thread, a
      picker's results). There is no global "last ask". A query a
      results field sends after a pause in typing carries the token of
      the reader's last change to its text. `late.mjs` walks the
      registry against a reader who did nothing, typed, pressed a
      posting key, clicked another message or opened Jump, and fails on
      an arrival it does not walk. It walks each one again against a
      reader who went on in every place that hides the conversation's
      column (each of `slk.viewDefs`, each script that calls
      `slk.cover`), and presses Enter in every view against a reader who
      did nothing, moved in the view or opened Jump, expecting what the
      arrivals answering its action bring; a view or cover it does not
      walk fails. Round 5 walked every arrival from the conversation
      only, and the keyboard's "column no longer shows" exception asked
      about the messages, which a view hides: a thread slk opened late
      for a Threads row took the keyboard after the reader pressed j.
    - *An action runs on what is the target when it acts*
      (`slk.runAction`): `slk.action` keeps an action's run apart, so a
      key line hint, a bar button or More's row cannot run it on the
      message it was drawn for; it runs on the target as the click lands
      (selected, on screen, uncovered), or on none. The target moves only
      in the reader's acts or on a live token, the key line is drawn
      again with it, and More closes when its message stops being the
      target, so what a hint was drawn for is the target at its click.
      Round 5 also compared the two (`drawnFor`); taken out, no check
      failed (the gate's mutation run, `hints` 0), and this round removed
      it rather than keep a rule nothing holds. A view's hint
      acts on its row only while that row is still the keyboard's and on
      screen. A focused control inside a message that is lost is blurred
      (`target.js`), and Enter on a Block Kit button acts only on screen.
      `hints.mjs` clicks every hint and presses Enter and Space on every
      control of each kind of message after losing it by a wheel scroll,
      a script scroll, a pinch zoom and a cover.
    - *What a letter acts on is part of the place* (`page.js`,
      `lettersOf` and `samePlace`). A control's identity leaves its key
      cap (`<kbd>`) out of its label: the page turns a question's caps
      to ↵ as the cursor moves through its buttons, and a press on
      "Join" would otherwise change the button between its press and
      its click. What the caps say is still part of the place: it
      carries the top layer's letters, each cap with the identity of
      the shown control that carries it, and two places are the same
      only when the same letters act on controls with the same
      identities (a layer that says `lettersArriveLater`, the profile
      card, compares one way: a letter that arrives later is no other
      place). A difference stops no key: the reader's choice follows
      the place as it is (below). What keeps a letter that arrives in a
      layer from turning a key he knew into another act is the layer
      itself, which swallows every key it does not claim:
      `layers-keys.mjs` presses every letter and digit such a layer
      does not claim and fails if any sends, closes the layer or moves
      the keys.
    - *Keys go where the reader chose, and follow slk without a word*
      (`page.js`, "The keys go where the reader chose"). Where a key
      goes is one description, `keyboardAt`: in a field, which field it
      is (its id, or its place in the page and the layer that owns it),
      what it writes to (`slk.writesTo`: a box's thread or
      conversation; a form's field, its view, its block and the step as
      the reader reads it, `slk.reading`), whether it shows, and a
      layer over it; otherwise the layer on top, the view or cover over
      the conversation's column, the column the keyboard is in, the
      conversation the page shows (with its workspace) and the thread
      the thread column shows. The focus comes from the state of what
      has the keys, never from what the DOM holds or shows
      (`selectedEl`, which `static.mjs` keeps from looking): the open
      top layer's own `row()`, the list's stop, the row of the cover or
      view over the conversation (`slk.overRow`), else the selected
      message. The place's key is built in `keyboardAt` and nowhere
      else (`static.mjs`).
      *When slk moves, nothing is said and no key is kept back.* slk
      opens a thread, switches the conversation or the workspace, shows
      a view, opens or closes a form, takes a message away, starts
      again, or the page is loaded again: the page shows what slk
      shows, and his next key does what that key does in the place the
      keyboard is. There is no notice, nothing to dismiss, and no key
      or press is dropped or made to wait because slk moved. The gate
      (`admit`) lets every act of his act, with two exceptions: before
      the first paint the page shows nothing he could have chosen, and
      while his own request that moves the keys is on its way an act
      does nothing and the key line says "Opening…" (below). Where the
      place or slk's counter is not the one his last act left, the gate
      first takes the place as it is (`choice.follows`, W4: where his
      keys are now, at the counter of the last commit applied, every
      part the page shows approved) and the act then acts there; the
      end of an act does the same for where that act left his keys
      (`judgeEnd`). Where the keyboard is has to be plain from the page
      itself: the part that has the keys carries the one mark for it
      ("One mark for the part that has the keys", below).
      `moved-keys-act.mjs` makes every move slk makes by no one's
      request (each view, the conversation, the workspace, a thread
      opened at 1100 and at 760, closed and changed, the window
      narrowed, every part drawn again) from a channel message, a
      thread message and both boxes with text typed, then a form slk
      opens and closes, the conversation changed under All keys, the
      selected message taken out, a key in slk's terminal, a reload
      after slk moved, slk started again, and a request of his that
      crossed slk's move: none of the old words is on the page, and his
      next key acts where the keyboard is (a letter goes into the field
      that has the cursor, Esc closes the layer on top, `j` or `k`
      moves the selection, Ctrl+P opens Jump over a view).
      *Why the notice went.* Until this change the page held his keys
      whenever they were not where his last act had left them: "Keys
      held · slk moved on its own." over the column, everything else
      inert, until Esc or Go on. The owner's case showed what that cost:
      he stops a Claude Code session from following a thread (End
      session, the header's chip, the panel's hide button, or Unpin, by
      a click) with his cursor in the panel's own box; the page
      disables or hides that box, the browser takes the cursor out of
      it, and the page read its own answer to his press as slk moving
      on its own and held his keys behind the notice
      (`session-stop-keys.mjs`: each way of stopping, from the box, the
      panel and the thread, then two keys, which act). The decision: no
      notice, and no key held or dropped because slk moved; where the
      keyboard is must be plain from the page itself. Rejected: drawing
      the notice again as a quieter card (the parked branch
      `hold-is-a-notice`), which still stops him for a move he often
      made himself; and keeping the hold only for keys that write,
      which keeps the same false alarm on every such key and needs the
      page to know of each key whether it writes. Two cases are kept
      back, each without a notice and with nothing to end: letters he
      types on after his box closed, and a send from a box slk pointed
      elsewhere.
      *Keys typed on after his box closed* (`page.js`, `typedOn`). When
      a text field he was typing in loses the cursor by something that
      is not his own act (slk's commit disabled, hid or removed it, or
      moved the cursor) and no text field has it, a typing key (one
      character, Space, Enter, Backspace, with no Ctrl, Meta or Alt)
      does nothing for up to three seconds, while he has not paused a
      second since the field lost the cursor or since his key before;
      the key dropped says, in a toast that goes by itself, "The box
      closed while you were typing. Those keys did nothing.", and says
      it again if the words have left the key line. The first key after
      a pause of a second acts, every key acts once three seconds
      passed, whatever his rhythm, and so does at once any key that is
      no typing (Esc, an arrow, a chord) and any press; it starts only
      from typing in a field, never from a key pressed anywhere else,
      and never after a box he left himself (an act of his that began
      with the cursor in a field and took it out, Enter, Esc or Tab in
      the field, a press, a move of his own that slk commits). A field
      the page draws again with the cursor put back in it (an app
      form's next gen) he never left. Without it the letters were page
      keys where the keyboard then was: a session that stopped while he
      typed "check" in its box took `h` (out of the panel) and `e` (the
      thread settled), and `f` unpins a thread and ends its session,
      `y` allows what a session asks. The three seconds are measured
      from the moment the field lost the cursor (`noteFieldLost`, after
      every change of the page), so a pause of his before slk's change
      does not let the next key by, and a steady `j` is not dropped for
      as long as he presses it. A session that stops where slk can run
      one no longer closes its box ("A session starts on his first
      message", below): the box stays with his cursor and his words,
      and the letters go on into it. The rule holds where a box still
      closes under his typing: a session that stops where slk can run
      none (`[claude_code]` no longer set: the box takes nothing), a
      thread another slk unpins (the panel goes with its box), a form
      its app closes. `box-closed-while-typing.mjs`: such a
      session stopping under "check", `h f`, and `y` with a permission
      card on screen (slk draws a card only while the session runs,
      when the box takes text; the row has the box close and the
      session ask again while he types); a pause, Esc and a click, each ending it;
      a pause of his before the stop, and the mouse moving after it,
      which end nothing; twenty `j` at 340 ms, which act again after
      three seconds, each dropped one with the words on the key line; a
      form drawn again under his typing, which takes his next letters;
      and a box he left with Esc or with his own Enter, and a key
      pressed outside a field, which start nothing; a form closed and
      a thread unpinned under his typing; and a session that stops
      where slk can run one, whose box takes every letter he types on
      and sends them with Enter, and which puts no cursor in the box by
      itself. A box slk points at
      another thread keeps the cursor, and the next guard is for that
      case.
      *The one send guard* (`page.js`, `retargeted`). The page is
      signed in as him and a send is a real Slack message, so one thing
      is kept back: the first send or reply from a box that slk gave
      another thread or conversation to write to with no press of his,
      and the first prompt or answer from the Claude Code panel's box
      after slk gave it another thread's session (a prompt there is
      acted on: the worst wrong send the page has).
      A commit that changes what a box writes to (`slk.writesTo` with
      `sends`, compared before and after the apply: `noteRetargeted`),
      made by no request of this page that moves his keys (`hisMove`:
      a switch, an open, the requests slk marks as moving; slk may
      carry out in the answer to another request of his, a reply say,
      a change someone else set up, and that move is not his; nor is a
      move he stopped waiting for with Esc on "Opening…", `givenUp`,
      which lands under what he does now) and by no key in slk's
      terminal that he pressed after his last act in the page
      (`keyLaterThanAct`, the time proof W3 uses: a terminal key from
      before that, whose change lands while he types here, is not
      proven his), marks the box. A box that wrote to nothing before
      the commit (the page has just loaded, its thread was closed) is
      opened, not pointed elsewhere, and is not marked: nothing in it
      was typed for another place, and a reply put back in the box
      after a reload sends at its first Enter (`reply-at-once.mjs`).
      `slk.post` refuses the first `send` or `reply` from a
      marked box, once, with the page's own answer, which the box shows
      in its own note, amber with its mark, his text kept: "Not sent:
      this box now replies to <thread>. Press Enter again to send."
      (for the conversation's box "this box now sends to
      <conversation>", for the panel's box "this box now writes to
      <thread>", said where the panel says every refusal, its words
      given back to the box, and for a click on Send "Click Send
      again.").
      The same Enter or click again sends it where the box writes now.
      Nothing shows before he sends. The mark goes with that one
      refusal, when he puts the cursor in the box himself after the
      change (`tookBox`: his press on the box, or his key pressed with
      the cursor in no field and no layer open, `i`: he looked at it; a
      cursor the page gives back to the box, as a layer of his closes
      over it or as text that came with no key goes into it, clears
      nothing), when a
      commit of his own moving request or of such a key in slk's
      terminal changes what the box writes to, and when the box closes. Typing on in the
      box does not clear it: a box that changes its target keeps the
      cursor, leaves his text with the thread it was for as that
      thread's draft and shows the new one's (`box.js`, `show`), so the
      letters he types next, or a draft slk had saved for the new
      thread, are what an Enter would send, and he may never have
      looked up. The guard reads the box the send names (`field`, which
      `box.js` passes), not where the cursor is: Send may have it. The
      thread or conversation is named by `boxNow` through `nameOfPart`
      (the record of names, below). Not covered: an edit's Save. A
      `draft-preview`, which draws his words and
      sends nothing, is never kept back. `send-box-retargeted.mjs`:
      both boxes, by Enter and by a click on Send; his own click or `i`
      into the box after the change (sent at once); the cursor put in
      the box by text that came with no key (refused once); his own
      switch and
      his key in slk's terminal pressed after his last act here (no
      refusal); a switch he stopped waiting for, landing as he types
      (refused once); a terminal key from before his last act here
      (refused once); a change that leaves the box's target as it was;
      and the panel's box as slk shows another thread with a session
      of its own.
      `choice.mjs` walks the kinds of commit (by no one, a terminal key
      proven or not, his own request that moves his keys or does not,
      the counter alone) against a reply typed on in the box.
      *The reader's choice names slk's place counter.* slk counts every
      change of its place (`pagePlace`: the workspace, the
      conversation, the thread, the view, the Home, the open form, the
      edit, and any move it has set up for later) with a counter that
      is a pair, a random id per slk process and a number, and each
      commit carries the counter before it and after it (`Commit`,
      `internal/gui/commits.go`). `chosen` is `{ place, gen }`: where
      his keys were at his last act, and the counter that refers to. It
      lives in one closure (`choice`) with the counter of the last
      commit applied, frozen through (what `choice.chosen()`,
      `slk.chosen()` and `slk.placeChosen()` hand out cannot be written
      through), and only its writers write it (`static.mjs` names each
      and fails on any other):
      - `firstPaint`: the page he opened, or the tab he reloaded, with
        the counter the tab kept (`sessionStorage`). A reload puts his
        keys back in the ground part he last put them in himself while
        it shows the same target, also when slk had moved them since
        and he pressed nothing between (a thread slk opened, then a
        reload: his keys are in the channel again). The notice said
        that move; nothing says it now, and in a window that shows one
        column it is the channel that shows (`look-t3.mjs` goes to the
        thread with `l` there).
      - `actEnds` (W1): his act, where it left the keys; and `actSent`,
        a request his last act sent.
      - `moverCommit` (W2): slk's answer to a moving request of his
        last act, and to the requests whose answer the page itself
        lands his keys on (`slk.pageLands`: a pin opened, a search
        match and its next, a saved edit closing its box, his deleted
        message going).
      - `terminalCommit` (W3): his own key in slk's terminal, proven
        later than his last act in the page (`t0 - age - 1 - 1000 >
        actedAt`, with `t0` taken right before each fetch and `age`
        reckoned by slk as it writes the answer).
      - `follows` (W4): slk moved, or the browser took the cursor from
        where his act left it; the place as it is now.
      - `stayPut` (W5): his request refused or failed, slk settling it
        where W2 could not take it, or his Esc on "Opening…".
      - `ownCommit` (W6): slk's answer to a request of his last act
        that moved nothing of slk's (Star turns Unstar).
      - `windowMoves` (W7): his own window's width moved his keys to
        the column that shows (`slk.windowMoved`, which `columns.js`
        and `ask.js` call).
      - `givenBack` (W8): his press refused where slk drew what he
        pressed again; the place the page gave the cursor back to.
      - `pressAnswered` (W9): the app's answer to his own press of a
        button on its message. An app answers a press by changing its
        message or taking it away, which Slack sends as an event of its
        own, so it reaches the page as a commit by no request and takes
        the button from under his keys. When that commit is by no
        request, the press is a request of his last act, slk has not
        refused it, and it is no older than 10 s (`answerWithin`,
        `press.js`), the page selects the message he pressed in, where
        it still shows (`button-answer.mjs`).
      Every act's first event marks the time of his last act
      (`markActed`): a key and each of its repeats, a press, a paste, a
      drop, a composition and each of its steps, text put in with no
      key.
      *What the writers still keep, and what it decides.* `choice`
      also keeps what he approved, part by part (`approved`, with
      `approved.keysIn`, the ground focus he last put his keys in,
      which only `land` writes, from a declaration: each act's own,
      each request's in `landings`, and `groundMoves`, `namesPlace`,
      `slashMoves` and `threadsViewMoves` for what a request may
      change) and slk's count of moves of his keys (`keysMovedBySlk`,
      `mayTake`). It stops no key: `choice.follows` approves every
      part the page shows. It decides three things. A reload puts his
      keys back in the ground part `keysIn` names, when that part
      still shows the same target (`firstPaint`). It says which writer
      writes. `actEnds` (W1) writes only where the part his keys end
      in is approved; where it is not, `judgeEnd` has the choice
      follow and writes the end again, at that same end, unless the
      act was refused. `moverCommit`, `terminalCommit`, `ownCommit`
      and `pressAnswered` (W2, W3, W6, W9) write only when the gate
      admitted just before their commit (`seen.admitted`, which asks
      approval; W9 asks it of the place after as well). `windowMoves`
      and `givenBack` (W7, W8) write only in a part he approved
      (`mayTake`). A writer that writes nothing leaves `chosen` as it
      was, and `choice.follows` takes the place at his next act. And
      the record of names never lets go of a target he approved
      (`keptNameKeys`), so the send guard's words name it as before.
      What only the hold's gate read is gone: the ground parts a
      layer's acts work on (`layerActs`, `actsOnParts`), the part a
      layer was opened on (`originOf`, `originAtOpen`, `originAt`,
      `openerNow`, `pressedPart`, `dispatchedOn`, `dispatchOver`, and
      the `origin` a layer could declare), the count of his wheel
      turns in a place (`wheels`), the marks of a layer closed or a
      width moved since he chose (`closedLayer`, `widthMoved`, with
      `closedLayerNow` and `widthMovedNow`), and `choice`'s handing
      out of `groundOk` and `closedOverNow`, which only `choice`
      asks. `static.mjs` fails a script that names one of them.
      *Every request names the counter.* Every request the page sends
      names `chosen.gen` as `place` (an upload as `place.process` and
      `place.n` in its query), and slk refuses one whose counter is not
      its own, before any other check, with "slk moved; nothing was
      sent." (`refuseOldCounter`,
      `internal/ui/threadpage_actions_fork.go`). The page's choice
      follows slk at each act, so that refusal comes only when his
      request and slk's move cross on the way; its sender says slk's
      words as it says any refusal (a toast, or the note of what he
      pressed), nothing else is said, and his next key acts. The
      counter is taken at his act and carried with the action, however
      long it waits (a reply waits for its draft write). A request
      posted with no act behind it (a read, a save, a look:
      `postedAlone`) is about what the page shows, so it names the
      counter of the last commit the page applied. A draft, the
      completion lists, a draft's preview and the pane's show are
      exempt (slk's table marks them). An upload slk refuses that way
      keeps its bytes and offers Retry, a new act with the counter of
      that act, to the box it was added for. The click guard checks the
      control's identity at the click against the one at its press or
      key, whether or not that act is still open, however long the
      press. An action on a message never reaches slk naming a message
      the page does not show: `slk.post` sends each type in
      `onAMessage` only when its `message` is the id of a message the
      page shows in the conversation or thread the action names
      (`shownMessage`), and `static.mjs` reads that list from slk's own
      handlers (each row of `pageActions` whose handler looks its
      message up), so a new one cannot be left out.
      *His own request.* slk marks the action types that move the keys
      in `<meta name="moves">`, beside `postedAlone`; a send or a reply
      whose text is a slash command is a mover too (`slk.movesPlace`,
      the test of slk's `parseSlashCommand`, checked against the wire
      fixture's cases by `wire.mjs`). An act that sends a mover leaves
      `chosen` waiting for it: every input until slk answers does
      nothing, and the key line says a quiet "Opening…" ("Sending…" for
      a form's Submit and a slash command); Esc stops waiting, which is
      an act (W5, `giveUpWait`). Refused or failed, or answered with no
      202, or let go of before the page saw how it ended: its sender
      says slk's reason (a toast says one slk let go of unsaid), and
      his next key acts. A form slk opens after he stopped waiting does
      not open on the page: a toast offers it, and Ctrl+O opens it
      (`forms.js`).
      *Where his keys land.* slk's keyboard column follows the cursor
      his act put in a field or on a control of a column, at the act's
      end event or as Tab moves it (`followCursor`): a click into the
      reply box, `i`, Tab into a box, a drop into a box and a layer
      that gives the cursor back to a box all leave the box and slk's
      keyboard column in agreement, so his Esc then leaves his keys in
      the box's column. The other way too: his act that moves the keys
      to a column (`h` to the list, a key or press that picks a
      message) lets go of a cursor left on a control of another column
      (`letGoOutside`). A cursor left on the body names nothing, but
      for these acts, which name a column (`keysToColumn`, the page's
      own column move, the one `h` and `l` make): his key that lets go
      of a ground field and opens nothing (Esc in a box, Enter on an
      App Home select, or his press on its hint in the key line); his
      Tab off the page's last control, or onto a control outside every
      column (the pinned sidebar's, the stop before the search field at
      1440), which keep the keyboard's column; and his press anywhere
      in the thread or the channel that leaves the cursor on the body
      (the title, the empty ground, a message's text dragged over to
      copy it or released off the message), which names the column he
      pressed in, as a click that selects a message does. His keys go
      to the column he pressed in or stay where they were, never to a
      third column. A press into a view slk shows over the channel, or
      the page's cover there, takes his keys into it, as his key into
      that column does (`press-into-view.mjs`, `pressinto/walk.mjs`). A
      press on empty ground outside the columns and every open layer
      (the page's margin, the list's empty space, the key line's empty
      space) takes the cursor nowhere: his box keeps it. Nor does a
      press of any button on the key line (its hints, All keys, the
      bare line): each is its key, and a key leaves the cursor where it
      is. His keys are never left in a column the page hides: at 760
      the page shows the thread alone, and an act that leaves the
      cursor on the body with slk's keyboard on the channel puts them
      in the thread; when his window's width hides the column his keys
      are in, the column that shows takes them, under any layer. In a
      column, what his next key acts on is the selected message or the
      list's stop whatever control has the cursor, so a button whose
      menu gives the cursor back to none (the header's ⋯, the status
      button) leaves his keys on what they were on. A layer opened from
      the list by a key (Ctrl+P, Ctrl+N, `:`, the status menu's form)
      keeps slk's keyboard in the list while its field has the cursor
      (`list.js`), so it closes back onto the list; a request from that
      field that may move slk's place (Jump's Enter) takes the keyboard
      to the conversation with him (`jump.mjs`, `presence.mjs`,
      `searchhere.mjs`). This is slk's own way: its compose box belongs
      to the pane that has the focus. A cursor put in a box by what is
      no act of his (slk's apply, a redraw) moves slk's keyboard
      nowhere until his next act.
      *The cursor and the layers.* With a layer open, the cursor is
      inside the top one at the end of every act of his
      (`cursorToTop`), where it last was in that layer, else its field,
      else the layer itself; a layer that takes his next key is the
      focus even while a ground field has the cursor (a form slk opens
      takes any key; its line says so). A layer gives the cursor back
      on close to where it was before the layer opened
      (`giveFocusBack`), also when slk opens and closes it of its own
      accord. Esc with a
      layer on top and the cursor outside it still closes that layer
      (one rule by the layer stack, not each layer's listener on its
      own element). Every walk checks the rule after each key and press
      it sends (lib's `layerRule`, on in `layers/setup.mjs`), and every
      reset checks that one Esc closes the top layer, or the cell fails
      naming the open layers. A press outside the layer on top (the key
      line and its keys are not outside) has one outcome per kind of
      layer, declared in `outsidePress` and done by one pointerdown
      listener, whichever the button (left, middle, right) and the
      pointer: it closes the layer and does nothing else (the menus,
      the panels, the image viewer, the wait for a mark letter: its
      pointerdown's default is prevented, so no mousedown moves the
      cursor, its click, auxclick or contextmenu is swallowed, and his
      keys and slk's keyboard column stay as they were); or it closes
      the layer and acts where it lands (every question, as any key but
      its own answers it, and the command line and the list filter,
      fields he clicks out of), closing it at the press's click, after
      what he pressed has acted on what he saw, with the cursor left
      where his press put it and his keys there, never back on the
      layer's opener (`outsideOf`); or it does nothing and the layer
      keeps the cursor (an app's form, which only slk closes). The
      layer staying while the cursor leaves is no outcome. What closes
      at the click is the question that was open at the pointerdown:
      every question of a kind is one layer, so the layer says which of
      its questions is open (`which`), and a question his press itself
      asked since stays open with the cursor in it
      (`questions-second.mjs`). Before, the page asked only whether the
      layer was open, so one click on an app's other button that asks
      first, on the same message or on another, closed the open
      question and then the one it had just asked. The key line is no
      outside: a press there closes no layer and takes no cursor, and a
      click on a hint is its key. A layer that
      draws nothing but its key line (the wait for a mark letter) says
      so (`drawsNothing`, the one kind today): its cursor stays where
      it was when it opened and its key line shows its prompt;
      `placeIn` and the checks' layer rule pass over a layer with no
      element only when it says so, and `static.mjs` fails a layer with
      neither. `static.mjs` checks the table names every kind once, and
      `layers-outside.mjs` presses each kind of target outside every
      layer (a channel message, a link, the thread's title, both boxes,
      the key line and its Esc hint, the channel list) with the left
      button and, taking turns, the middle and the right, checks a
      press that acts against the same press with no layer open, and
      sizes the window to 760 and back. Each cell starts with no
      message selected, so a press that selects one is seen to select
      it; each press is aimed at least 12 px clear of the layer's box;
      each target is pressed where its column's stream shows it, and a
      channel message is not the first one, whose selection also asks
      slk for older messages. `layers-outside-rests.mjs` presses
      outside the More menu, the remove-preview question and the delete
      question on seven targets, released after 0 to 700 ms or with his
      y or j during the press: it does what its `outsidePress` row says
      every time (a key during the press is dropped with "Finish the
      click first."), and one the page refuses ("The page moved. Click
      again.") closes no layer and leaves the cursor in the top one. A
      width that closes a layer (a question about a channel message,
      which the page at 760 no longer shows, or one about a thread
      message that has no room on screen there even scrolled back into
      view) puts his keys in the
      column that shows (`ask.js` calls `slk.windowMoved`).
      *A press, from its down to its end.* A key while his button is
      down (not a modifier, not a repeat), in a press that began with
      no layer open, ends the press's landing, as its release would
      (`keyEndsPress`): where its mousedown left the cursor (the other
      box), or the message the click would select (by the click's own
      rule, `slk.pressSelects` in select.js, which both call), or else
      the column it pressed in (a title, empty ground), is where his
      keys are then, and the key is his next act there; the release
      lands nothing more. His x while pressing on a channel message's
      text from the reply box acts on that message, as a click there
      and then x would; a letter while pressing on the other box goes
      into that box. In a press that began with a layer open
      (`overLayer`, the gate) the key is dropped instead, with its
      keyup, and the toast says "Finish the click first.": the press
      lands exactly as its release does, by the layer's `outsidePress`
      row outside it and by the layer inside it, and the key answers no
      question and acts nowhere. `hold-gate-press-key.mjs` presses each
      key that acts on a message with the other column's selection
      where the start leaves it, on another message, and on none. A
      press whose mousedown the page prevents (a button, empty ground
      outside the columns) moved nothing: the key is its own act where
      his keys are, and the press goes on, its click running at the
      release. A press lasts from its pointerdown to its end
      (`pressDown`): the click, auxclick or contextmenu after its
      pointerup; with none of those, its own end a moment after the
      pointerup: in the next task for a mouse or a pen, whose click
      comes in the pointerup's own task, and at the act's backstop
      (100 ms) for a touch, whose click comes in an input event of its
      own. Presses with no click: a drag from a message onto the delete
      question's Yes, a press whose message slk removes while the
      button is down, two fingers at once. A move of his mouse or pen
      with no button down while the press is on ends it as the window's
      blur does: its release came over a frame or outside the window
      (`press-ends.mjs` puts a frame in to try it). A pointercancel
      ends it the same way, and with it the act and a key dropped in
      it. One press at a time: another pointer's pointerdown during it
      ends it, and is swallowed with every event of its own to its
      click, with "Finish the click first."; the same pointer's
      pointerdown with no pointerup between ends it and starts a new
      one. A press that ends that way, by a move with no button down, a
      pointercancel, the blur or the page hidden, lands where its down
      left the cursor: a layer it would have closed at its click stays,
      and with a layer open the cursor is in the top one; its release
      and its click, if they come, land nothing. What a press's focus
      or blur would redraw (a box taking its focused shape) waits for
      its end (`slk.afterPress`), so nothing he pressed moves under the
      pointer before its click (`layers-outside.mjs` presses both boxes
      and the key line every way under every kind). A drag's click goes
      to what holds both ends, which is no control here, so it acts on
      nothing and says nothing (`layers-press-pointers.mjs`,
      `press-under-blur.mjs`). A tap's click belongs to the press whose
      pointerup it follows (the same pointer, no pointerdown between),
      however late it comes, and does what it does when it comes at
      once: the backstop (`backstopPress`) closes the press's act, and
      the press's click, coming after it, opens the same act again
      (`pressClickAgain`), so it runs the same code with the same state
      as a click at once: refused, swallowed (`swallowClick`), closing
      the layer the press closes at its click, or acting. Nothing is
      handed from the backstop to the click (`static.mjs` pins
      `backstopPress`'s body). A tap's late click has no check: its
      check went with touch input from the checks, as the reader uses a
      mouse. Only his own events end a press: the pointercancel, window
      blur and page hidden listeners ask `trusted(e)` first, as the
      gate does (`static.mjs` lists every listener that ends a press).
      `press-ends.mjs` ends a press each way (Escape, another tab in
      front, a pointercancel, a move with no button down, another
      pointer's pointerdown) under no layer, More and delete's
      question, by mouse. The checks blur his window one way
      (`windowAway` in `tools/pagetest/lib.mjs`): a second tab is
      activated and then the page's again, and the helper fails unless
      the page heard a trusted blur before the hide. Every way a press
      ends goes through one end (`endPress`): its click or release, its
      backstop, gone (`pressGone`), and his key while the button is
      down; `static.mjs` fails on an end written elsewhere. A press
      that ends with no click leaves his keys where its down put the
      cursor; with no layer open, a link, a button, a reaction or a box
      of the ground the cursor is on takes his keys to its column
      (`followCursor`). A modifier alone (Cmd, Shift, Ctrl, Alt, Caps
      Lock, Fn, AltGr, and every other modifier key of the UI Events
      list) is no act, in a press or not: its keydown and keyup start
      none and end none, and the key it modifies is the act. The gate
      stops them before any listener (`modifierAlone`, the one test of
      it), so no layer or field keeps a list of modifier names of its
      own. A modifier held over the whole press (a Cmd+click, a
      Shift+click) or let go after its release lands the press as a
      plain one does, and a click on a link is left to the browser
      alike. On a Mac the browser takes a click with Ctrl down at its
      release as the secondary click, so that one sends nothing. The
      page tests' reader key, which runs a script inside an act of his,
      is Cmd+F24 (`BLANK`, lib.mjs). A key he held since before the
      press repeats while the button is down: a repeat ends nothing and
      cuts nothing, and the press lands at its release.
      *Two places never read the same.* The sentence the send guard
      says names a thread or a conversation, and the page keeps a
      record of names for that (`nameRecord` in page.js): one per page,
      in sessionStorage (`slk.names`) so a reload keeps it, and in
      memory, so a page whose sessionStorage throws keeps it for as
      long as it stays open. It holds conversations, threads, views and
      forms, each with the parts its name is built from (title,
      workspace, id; a thread's conversation, author, time stamp and
      words; a form's app, title and open time), and the one target
      each name line it has shown stands for. A name is a function of
      the place's parts and the record, and nothing else: it takes the
      rungs of its ladder, readable first and an id last, only as far
      as it must to read unlike its rivals, the record's places of its
      kind and, for a conversation, the channel-list rows that read the
      same; for a thread, every thread root loaded on the page. A
      root shown as a row of Threads or the Inbox has its conversation
      read as a thread's header names it (the name, with "#" for a
      channel or a private channel), where the row's text was read: a
      private channel's row draws a lock and a group's Inbox row its
      count before its people, so those never tied with the header's
      words and the name got no detail. A
      thread's rungs: its workspace when a rival is in another one,
      then the day, the date, the time with seconds, more of its words
      up to about 120 characters, then the seconds with the Slack time
      stamp's fraction. A conversation's: its workspace, then its id in
      brackets ("Ana Ruiz (D04QX7K2LM)"). A view's and a search's: the
      workspace. A form's: the time it opened, with seconds, then its
      view id. Quoted words are untrusted: on one line, with a space
      where the message breaks a line (`wordsIn`, `plain`), stripped of
      direction controls, cut at a word's end. `nameOfPart`, the one
      function that finishes a part's name line, climbs again when the
      line is already the record's for another place; `static.mjs`
      fails if a name is made any other way than through it, from
      `boxNow`. Conversations stay in the record until the page closes;
      threads and forms are capped at 500, the least recently used
      going first, but never one his choice names. The record is one
      page's at one address: slk serves its page under a new token at
      each start, so a restarted slk's page starts a new record.
      *The stub the checks run on* (`tools/pagetest/lib.mjs`) is never
      kinder than slk by default: it ignores a type with no row and an
      id taken, then refuses an old counter (uploads too), reads its
      exempt and quiet types from slk's table, moves its counter by
      itself when its place parts change (`s.moved` for a move they do
      not show: the app, an edit, a move set up for later), and settles
      a mover in the commit of its move; slk's split order, the move
      after the settle, is a named option (`splitSettle`), and the move
      without the name throws. A check that stands in for a feature's
      action gives it a row (`rows`). `wire.mjs` holds its counter rule
      and its order to slk's, and counts the table's anyCounter and
      quiet fields a second way, so the stub's reader of the table
      misses no row. `b.seen` only brings a page behind another tab to
      the front.
    Not covered: `moves` is the page tests' list until slk serves it
    with each update's author (the commits of one update applied as one,
    each saying which request made it): until then an apply that
    settles his request and carries a change slk made on its own in the
    same update takes that change as his, and a box it gave another
    thread is not marked; a request whose outcome the page never saw
    and slk still holds waits until Esc; what the browser does with
    keys during a pinch zoom in terminal-browser; how late slk's
    answers come in practice; a thread slk opens while the page's own
    cover (Inbox, pins, search) is up at 1100 or 760 does not show
    until the cover closes, so the keys stay in the cover, which is
    where they were.
