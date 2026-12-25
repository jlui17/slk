// The channel list: slk's sidebar for the workspace slk shows. A click on
// a conversation, or Enter on it, opens it in slk, and the row marked as
// open follows slk. Sections fold and open on the page alone, starting
// from slk's own collapse state.
//
// The keyboard is in the list or on the messages, a state of the page's
// own: h and l (or ← and →) move it between the list and the columns
// (columns.js), as in slk.
// While it is in the list, j and k (or the arrows), g g and G move its
// row, Enter opens a conversation or folds a section, and Space folds a
// section.
//
// Its names stay inside one function, so they meet no other script's.
(() => {
  const listSlot = document.getElementById('list');
  const listNote = document.createElement('p');
  listNote.className = 'note ls-note';
  listNote.setAttribute('role', 'status');

  // folds is the page's own fold of each section it was toggled on, by
  // key; a section never toggled here folds as slk's does.
  const folds = new Map();
  // kbStop is the row or header the keyboard is on in the list: "r:<id>"
  // or "h:<section key>".
  let kbStop = '';
  let inList = false;

  slk.part('list', (html) => {
    const ls = html.firstElementChild;
    if (!ls) {
      listSlot.replaceChildren();
      leaveList();
      return;
    }
    // Only the list is swapped: the filter's field after it keeps the
    // cursor (listfilter.js).
    const was = listSlot.querySelector(':scope > .ls');
    if (was?.dataset.team !== ls.dataset.team) kbStop = ''; // another workspace's list starts afresh
    // Rows by their conversation, sections by theirs: a count takes out
    // only its row, and the note and the filter's field stay.
    const own = was ? [...listSlot.children].filter((el) => el !== was) : [listNote];
    slk.keyed(listSlot, [ls, ...own], (el) => el.dataset.id || el.dataset.key || '', (el) => el.matches('.ls, .lviews, .lsec'));
    drawList();
    placeNote();
  });

  function listShown() {
    return listSlot.childElementCount > 0 && !frameEl.classList.contains('list-hidden');
  }

  function stopKey(el) {
    return el.classList.contains('lhead') ? `h:${el.parentElement.dataset.key}` : `r:${el.dataset.id}`;
  }

  function sectionFolded(sec) {
    const key = sec.dataset.key;
    return folds.has(key) ? folds.get(key) : sec.hasAttribute('data-folded');
  }

  // stops are the headers and rows the keyboard can land on: what shows.
  function stops() {
    return [...listSlot.querySelectorAll('.lhead, .lrow')].filter((el) => el.getClientRects().length > 0);
  }

  // drawList applies the page's folds and the keyboard's row.
  function drawList() {
    for (const sec of listSlot.querySelectorAll('.lsec')) {
      const folded = sectionFolded(sec);
      sec.classList.toggle('folded', folded);
      sec.querySelector(':scope > .lhead').setAttribute('aria-expanded', String(!folded));
    }
    for (const el of listSlot.querySelectorAll('.kb')) el.classList.remove('kb');
    if (!inList) return;
    const el = stopOf(kbStop);
    if (!el) return;
    kbStop = stopKey(el);
    el.classList.add('kb');
    slk.ownScroll(el, (e) => e.scrollIntoView({ block: 'nearest' }));
  }

  // stopOf is the header or row of key among what shows.
  function stopOf(key) {
    const all = stops();
    let el = all.find((s) => stopKey(s) === key);
    if (!el && key.startsWith('r:')) {
      // Its row was folded away or left the list: its section's header,
      // as slk's sidebar falls back.
      const row = listSlot.querySelector(`.lrow[data-id="${CSS.escape(key.slice(2))}"]`);
      el = row?.parentElement.querySelector(':scope > .lhead');
    }
    // With no row yet, the open conversation's, or the first. A row gone
    // with its section is gone: the keyboard is on none until it moves.
    if (!key) el ||= listSlot.querySelector('.lrow[aria-current]') || all[0];
    return el;
  }
  // landing is the header or row the keyboard is on, or, while it has
  // been on none yet, the one it lands on as it enters the list
  // (enterList): the list's hints and the list of actions name that one
  // before the keyboard is there.
  const currentKey = () => {
    const row = listSlot.querySelector('.lrow[aria-current]');
    return row ? stopKey(row) : '';
  };
  const landing = () => stopOf(kbStop || currentKey());

  function enterList() {
    if (!listShown()) return;
    inList = true;
    kbStop ||= currentKey();
    slk.lands('list');
    slk.letGoOutside('list');
    frameEl.classList.add('list-keys');
    drawList();
    slk.keyline();
  }

  function leaveList() {
    if (!inList) return;
    inList = false;
    slk.lands(slk.col?.closest('#col-main') ? 'thread' : 'channel');
    frameEl.classList.remove('list-keys');
    if (listSlot.contains(document.activeElement)) document.activeElement.blur();
    drawList();
    slk.keyline();
  }

  function moveList(d) {
    const all = stops();
    if (!all.length) return;
    let i = all.findIndex((el) => stopKey(el) === kbStop);
    if (d === Infinity) i = all.length - 1;
    else if (d === -Infinity || i < 0) i = 0;
    else i = Math.max(0, Math.min(all.length - 1, i + d));
    kbStop = stopKey(all[i]);
    slk.lands('list');
    drawList();
  }

  function toggleFold(sec) {
    folds.set(sec.dataset.key, !sectionFolded(sec));
    drawList();
  }

  // openConversation asks slk to open the conversation; the list's open
  // row follows slk once it has. A refusal, and no answer, says why under
  // the row.
  async function openConversation(row) {
    const say = (kind, text) => sayList(kind, text, row);
    if (row.dataset.view) return slk.openView(row.dataset.view, say); // a view's row (views.js)
    const id = newID();
    const team = listSlot.querySelector('.ls')?.dataset.team || '';
    sayList('', '');
    const res = await slk.post({ type: 'open-conversation', id, team, channel: row.dataset.id, thread: '', message: '' });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') say(state, reason);
      });
      return;
    }
    // Opening a conversation changes nothing: he can press again.
    say('failed', res?.text || 'slk did not answer. Press ↵ or the row again.');
  }

  // sayList says text under the row it is about (row; by its ids, since
  // slk draws the rows again), or under the list with none.
  let noteFor = null;
  function sayList(kind, text, row) {
    listNote.dataset.kind = kind;
    listNote.textContent = text;
    noteFor = row ? { id: row.dataset.id || '', view: row.dataset.view || '' } : null;
    placeNote();
  }
  function placeNote() {
    const row = listNote.textContent && noteFor && [...listSlot.querySelectorAll('.lrow')].find((r) => (r.dataset.id || '') === noteFor.id && (r.dataset.view || '') === noteFor.view && r.getClientRects().length);
    if (row) row.after(listNote);
    else if (listNote.parentElement !== listSlot) listSlot.querySelector(':scope > .ls').after(listNote);
  }

  // enter is Enter in the list: open the conversation, or fold or open the
  // section.
  function enter() {
    const el = stops().find((s) => stopKey(s) === kbStop);
    if (!el) return;
    if (el.classList.contains('lhead')) toggleFold(el.parentElement);
    else openConversation(el);
  }

  listSlot.addEventListener('click', (e) => {
    const el = e.target.closest('.lhead, .lrow');
    if (!el) return;
    kbStop = stopKey(el);
    enterList();
    if (el.classList.contains('lhead')) toggleFold(el.parentElement);
    else openConversation(el);
  });

  // A click on the messages, or the cursor going into a field, takes the
  // keyboard out of the list. A field a layer has (Jump's, the status
  // form's) takes nothing, so the layer closes back onto the list, until
  // his request from it may move slk's place (Jump's Enter): the keyboard
  // then goes to the conversation, with him.
  const inLayerField = () => {
    const a = document.activeElement;
    return inField() && slk.layers.some((l) => l.open() && l.el?.()?.contains(a));
  };
  document.querySelector('.cols').addEventListener('click', leaveList);
  document.addEventListener('focusin', () => {
    if (inField() && !listSlot.contains(document.activeElement) && !inLayerField()) leaveList(); // the filter's field is the list's
  });
  slk.posted((action) => {
    if (inLayerField() && !listSlot.contains(document.activeElement) && slk.movesPlace(action)) leaveList();
  });

  slk.list = {
    shown: listShown, active: () => slk.keyboardIn('list', inList) && listShown(), enter: enterList, leave: leaveList,
    // For the filter (listfilter.js): move the keyboard's row, put it on
    // el, and open what it is on.
    move: moveList, at: (el) => { kbStop = stopKey(el); drawList(); }, open: enter,
    // stop is the row or header the keyboard is on (page.js, keyboardAt).
    stop: () => kbStop,
    // about is the name of the conversation the list's keys act on, when
    // it is not the open one: the list of actions names it beside
    // "Channels" (slk.runnable).
    about: () => {
      const el = landing();
      return el?.classList.contains('lrow') && !el.hasAttribute('aria-current') ? el.querySelector('.nm')?.textContent || '' : '';
    },
  };

  // The list's own keys, ahead of every other key while the keyboard is in
  // the list, but after a question on a message that takes every key
  // (delete.js). Keys the list does not use go on to the page: h and l
  // among them; the message keys do nothing there (page.js).
  let listChord = '';
  document.addEventListener('keydown', (e) => {
    if (!inList || e.defaultPrevented || e.isComposing || e.metaKey || e.altKey || inField() || slk.top()) return;
    const k = keyName(e);
    // Ctrl+B goes on to the page, which hides the list and has the
    // keyboard leave it, as in slk (page.js).
    if (!listShown()) {
      leaveList();
      return;
    }
    const first = listChord;
    listChord = '';
    const keys = {
      j: () => moveList(1), ArrowDown: () => moveList(1),
      k: () => moveList(-1), ArrowUp: () => moveList(-1),
      G: () => moveList(Infinity),
      Enter: enter,
      ' ': () => {
        const el = stops().find((s) => stopKey(s) === kbStop);
        if (el?.classList.contains('lhead')) toggleFold(el.parentElement);
      },
    };
    let fn = keys[k];
    if (k === 'g') {
      if (first === 'g') fn = () => moveList(-Infinity);
      else {
        listChord = 'g';
        fn = () => {};
      }
    }
    if (!fn) return;
    e.preventDefault();
    fn();
    slk.keyline();
  }, true);

  // While the keyboard is in the list, the key line names the list's keys.
  slk.mode({
    active: () => slk.list.active(),
    hints: () => {
      const el = landing();
      const header = el?.classList.contains('lhead');
      const open = header ? (sectionFolded(el.parentElement) ? 'Open section' : 'Fold section') : 'Open';
      return [
        { keys: ['j', 'k'], label: 'Move' },
        // same names the row: the list of actions runs Open only on
        // the one it was drawn for (palette.js).
        { keys: ['↵'], label: open, same: `list ${el ? stopKey(el) : ''}`, run: enter },
        { keys: ['l'], label: 'Columns', run: () => slk.columns.go(slk.columns.step(1)) },
        ...(slk.jump ? [slk.jump.hint()] : []),
        ...(slk.listFilter ? [slk.listFilter.hint()] : []),
        { keys: ['Ctrl+B'], label: 'Hide list', run: () => {
          frameEl.classList.add('list-hidden');
          leaveList();
        } },
      ];
    },
  });
})();
