  // ---------- Keys ----------

  // The panel's keys, ahead of the page's while the keyboard is here.
  // h and l (the columns), ?, [ and ], Tab and the Ctrl keys go on to the
  // page; every other key does nothing here. n is Deny here, never New
  // thread: a deny pressed just as the card went must not open the
  // picker.
  const step = 64; // px a j or k scrolls the transcript
  const toPage = ['?', ',', 'h', 'l', 'ArrowLeft', 'ArrowRight', 'Tab', keys.prevThread, keys.nextThread, keys.undo];
  slk.letsThrough.push(() => (inPanel ? toPage : null));
  document.addEventListener('keydown', (e) => {
    if (!inPanel || e.defaultPrevented || e.isComposing || e.metaKey || e.altKey || e.ctrlKey || inField() || slk.top()) return;
    // The panel went with his keys in it (slk drew no session for the
    // thread): they are in the thread, and the key is the thread's.
    if (!reachable()) {
      leave();
      return;
    }
    // A key that comes within the still time of a menu's choice or close
    // was typed fast after it: it does nothing (a second Enter starts
    // nothing, an s starts nothing).
    if (e.timeStamp - menuClosedAt < stillAfterMenu) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const k = e.key;
    // Enter or Space presses the button of the card the cursor is on, as
    // a button anywhere: the follow, which has no letter and is reached
    // with Tab, and Allow, Deny and Continue too. It is
    // the browser's click on it, so the button's own rules hold: one that
    // just came takes no press inside the still time.
    if ((k === 'Enter' || k === ' ') && cardSlot.contains(document.activeElement)) return;
    // Tab with the keyboard on nothing in the panel goes to the follow,
    // while it shows: the key line names Tab for it.
    if (k === 'Tab' && followShown() && !panel.contains(document.activeElement)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      slk.cursor(followBtn());
      slk.keyline();
      return;
    }
    let fn = null;
    if (k === 'j' || k === 'ArrowDown') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop += step; });
    else if (k === 'k' || k === 'ArrowUp') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop -= step; });
    else if (k === 'G') fn = goEnd; // as in a column: to the newest, where it follows again
    else if (k === 'i' || k === 'Enter') fn = () => !field.disabled && slk.cursor(field);
    else if (k === 'x') fn = () => interrupt(e.timeStamp);
    else if (k === 'o') fn = foldInView;
    else if (k === 'r') fn = toggleWork;
    else if (k === 'X') fn = () => stop(e.timeStamp);
    else if (k === 'y') fn = () => answer(true, e.timeStamp);
    else if (k === 'n') fn = () => answer(false, e.timeStamp);
    else if (k === keys.session) fn = () => toggle(key());
    else if (k === 'c') fn = () => cont(e.timeStamp);
    else if (optionKeys[k]) fn = () => openMenu(optionKeys[k]);
    else if (k === 'Escape') fn = newPart() ? toSession : back; // out of the new session he asked for, to the stopped one
    // keys.undo goes on to the notice's Undo (pinned.js), which takes it only while a notice with Undo shows.
    else if (toPage.includes(k)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn?.();
    slk.keyline();
  }, true);

  // While the keyboard is in the panel, the key line names its keys.
  const here = () => slk.keyboardIn('session', inPanel) && reachable() && !slk.top();
  slk.mode({
    group: 'Claude Code panel',
    active: () => here() && !inField(),
    all: () => [
      { keys: ['j', 'k'], label: 'Scroll' },
      { keys: ['G'], label: 'Newest' }, // the columns' word for G
      { keys: ['i'], label: 'Write to Claude Code' },
      { keys: ['o'], label: 'Open or fold the newest line in view that opens' },
      { keys: ['r'], label: 'Open or fold what runs in the background' },
      { keys: ['y', 'n'], label: 'Allow or deny what it asks' },
      { keys: ['x'], label: 'Interrupt its turn' },
      { keys: ['X'], label: 'End the session' },
      { keys: [keys.session], label: 'Hide the panel' },
      { keys: ['c'], label: 'Continue a session that stopped' },
      { keys: ['m'], label: 'Model, effort and speed' },
      { keys: ['p'], label: 'Permission mode' },
      { keys: ['W', 'b'], label: 'Where it runs and Chrome, before a session starts' },
      { keys: ['Esc'], label: 'Back to the thread or to the stopped session' },
    ],
    // The session's own acts come first: a line too narrow for every hint
    // drops hints whole from its end (page.js, keyline), Esc, Scroll and o
    // before a key that acts on the session.
    hints: () => {
      oSaid = oSays();
      const o = oSaid ? [{ keys: ['o'], label: oSaid, inActions: `${oSaid} ${oTurns()}`, run: () => here() && foldInView() }] : [];
      // The thread's own s hides the same panel (threadstate.js): the
      // list of actions names the two once, in the thread's words
      // ("Claude Code" alone before a session).
      const hide = { keys: [keys.session], label: 'Hide', inActions: `Hide Claude Code${hasSession() || starting() ? ' session' : ''}`, same: `session ${key()}`, run: () => here() && toggle(key()) };
      if (connecting()) {
        return [...o, { keys: ['j', 'k'], label: 'Scroll' }, hide, { keys: ['Esc'], label: 'Back to the thread', run: back }];
      }
      const out = [];
      // The follow has no letter: Tab reaches it, and Enter presses it
      // while the keyboard is on it.
      const onFollow = followShown() && document.activeElement === followBtn();
      if (onFollow) out.push({ keys: ['↵'], label: 'Follow this thread', run: () => here() && start(followBtn()) });
      if (askBtn(true)) {
        // same names the request: a row of the list of actions drawn
        // for one question answers no other (palette.js).
        const request = askBtn(true).dataset.request;
        out.push({ keys: ['y'], label: 'Allow', same: `allow ${request}`, run: () => here() && answer(true) });
        out.push({ keys: ['n'], label: 'Deny', same: `deny ${request}`, run: () => here() && answer(false) });
      }
      if (takes()) out.push({ keys: ['i'], label: 'Write', run: () => here() && slk.cursor(field) });
      if (workFold()) {
        workSaid = workInView();
        out.push({ keys: ['r'], label: `${workSaid ? 'Fold' : 'Show'} background work`, run: () => here() && toggleWork() });
      }
      // The line names only keys that act: one interrupt is on its way.
      if (working() && !interrupting) out.push({ keys: ['x'], label: 'Interrupt', run: () => here() && interrupt() });
      if (stopBtn()) out.push({ keys: ['X'], label: 'End session', run: () => here() && stop() });
      if (continues()) out.push({ keys: ['c'], label: 'Continue', inActions: 'Continue this session', run: () => here() && cont() });
      // While it runs W and b change nothing (set at start), and so for
      // a stopped one his message continues; for one that comes back, W
      // alone.
      if (running() || ended()) out.push({ keys: ['m', 'p'], label: 'Model, mode' });
      else if (resumes()) out.push({ keys: ['m', 'p', 'b'], label: 'Model, mode, Chrome' });
      else out.push({ keys: ['m', 'p', 'W', 'b'], label: 'Model, mode, where, Chrome' });
      // Tab's hint stands after the options' keys: m and p are the one
      // sign of a mode at its default, which has no chip, so in a narrow
      // line the follow's hint, whose button is in sight, goes first.
      if (followShown() && !onFollow && !panel.contains(document.activeElement)) out.push({ keys: ['Tab'], label: 'To Follow this thread' });
      out.push(hide);
      out.push(...o);
      // An empty transcript has nothing to scroll (the new session's has
      // its way back alone).
      if (talk.querySelector(':scope > :not(.sp-toold)')) out.push({ keys: ['j', 'k'], label: 'Scroll' });
      // The Esc of a new session's panel stays where the line has no
      // room: the others give way to it, from the line's end. "Back to
      // the thread" is the line's last and the first to go, a stopped
      // session's too: the options' keys outlast it.
      out.push(newPart() ? { keys: ['Esc'], label: 'Back to the stopped session', run: toSession, stays: true } : { keys: ['Esc'], label: 'Back to the thread', run: back });
      return out;
    },
  });
  // In the box: the key that sends does what the box's button says: it
  // sends, queues while a turn runs, or denies the open ask in his
  // words.
  const enterSays = () => {
    const mode = modeNow();
    if (mode === 'deny') return primaries.deny.title;
    return mode === 'queue' || mode === 'interrupt' ? primaries.queue.word : primaries.send.word;
  };
  slk.mode({
    active: () => document.activeElement === field,
    // While a start is on its way Enter sends nothing, so the line does
    // not name it (the box's own words say when it will). The follow has
    // no letter: Shift+Tab goes to it from the box, while it shows; its
    // hint is the line's last, so a line too narrow for all of it keeps
    // Esc, the way out.
    hints: () => [
      ...slk.enterKey.hints(enterSays(), () => submit()).slice(starting() || continuing() ? 1 : 0),
      { keys: ['Esc'], label: 'Stop writing', run: () => field.blur() },
      ...(followShown() ? [{ keys: ['Shift+Tab'], label: 'To Follow this thread' }] : []),
    ],
  });

