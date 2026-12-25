// Completion in the page's boxes and its edit box, as slk's own box
// completes: @ and a name lists people and groups, # lists channels, a
// colon with two letters lists emoji, and / typed into an empty box
// lists the slash commands, the workspace's and slk's own. The lists
// open, filter and close on the keys slk's do: they open on what slk's
// open on, ↑ ↓ (or Ctrl+P, Ctrl+N) move, Enter or Tab puts the row in
// the box in the form slk puts it, Esc closes, and any other key that
// moves the caret closes.
// slk ranks every row with its own lists' code, from what the box's
// terminal list searches (complete-list, then GET complete): the page
// asks once as a list opens, as the terminal works its @ list out again
// each time @ opens it, and each letter typed after that is a search
// that no key waits on.
//
// slk.complete(area, list) opens a list in a box, as its buttons and the
// key line's Mention and Emoji do, putting the trigger in at the caret.
(() => {
  const triggers = { mention: '@', channel: '#', emoji: ':', command: '/' };
  const heads = { mention: 'People and groups', channel: 'Channels', emoji: 'Emoji', command: 'Commands' };
  const none = { mention: 'Nobody matches', channel: 'No channel matches', emoji: 'No emoji matches', command: 'No command matches' };
  // A row's mark for a private channel; the rest are characters.
  const LOCK = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/></svg>';

  const pop = document.createElement('div');
  pop.className = 'complete';
  pop.hidden = true;
  pop.setAttribute('role', 'listbox');
  pop.innerHTML = '<div class="lab"></div><div class="rows"></div>';
  document.body.append(pop);
  const lab = pop.querySelector('.lab');
  const rows = pop.querySelector('.rows');

  // at is the open list: { area, list, start, end, sticky, put, box, target,
  // rows, i, said }: the box, which list, where what was typed after the
  // trigger starts and where the caret ended it, whether a button opened
  // it (an emoji list a button opened stays open under two letters), how
  // many characters opened it (the trigger, and the space a button put
  // before it),
  // which of slk's boxes it completes for ('thread' or 'channel') and
  // what that box shows, slk's rows and the text they are for (q), and
  // what to say with no rows. null when closed.
  let at = null;
  // The list says it is searching (page.js); its text is what is typed
  // after the trigger.
  const results = slk.results(pop, () => (at ? query() : null), { field: () => at?.area || null, row: () => kb.el() });

  // A box the lists work in: the page's boxes and the edit box.
  const isBox = (el) => el instanceof HTMLTextAreaElement && !!el.closest('.box, .editor');
  // A character an emoji's name can hold, as slk's list reads it.
  const nameChar = (c) => /[A-Za-z0-9_+-]/.test(c);

  // emojiQuery is the emoji name typed before the caret after a colon
  // that starts a word, as slk finds it: { start, q }, or null.
  function emojiQuery(v, pos) {
    let i = pos;
    while (i > 0 && nameChar(v[i - 1])) i--;
    if (i === 0 || v[i - 1] !== ':') return null;
    if (i > 1 && !' \t\n'.includes(v[i - 2])) return null;
    return { start: i, q: v.slice(i, pos) };
  }

  function open(area, list, start, sticky, put = 1) {
    const col = area.closest('.col');
    const box = col?.id === 'col-chan' ? 'channel' : 'thread';
    const [team, where] = slk.place(col?.querySelector('.msgs')).split(' ');
    const [channel, thread] = (where || '/').split('/');
    at = { area, list, start, end: area.selectionStart, sticky, put, box, target: { team, channel, thread }, rows: [], q: null, said: '' };
    slk.enterKey.listOver(area, true);
    lit();
    ask();
    search();
  }

  // lit gives the button of the open list the look of a button that is
  // on, as Preview's (draftpreview.css): its second click closes the list.
  function lit() {
    for (const b of document.querySelectorAll('.box .tool[data-list]')) b.classList.toggle('on', !!at && at.list === b.dataset.list && b.closest('.box').contains(at.area));
  }

  function close() {
    if (!at) return;
    slk.enterKey.listOver(at.area, false);
    at = null;
    lit();
    results.reset();
    pop.hidden = true;
    slk.keyline();
  }

  // ask has slk hand the page what the box's lists search now.
  function ask() {
    slk.post({ type: 'complete-list', id: newID(), ...at.target });
  }

  // The complete part moves each time slk hands over what a box's lists
  // search: an open list of that box searches again. An emptied part
  // means slk let it go (the page reconnected): ask again.
  slk.part('complete', (html) => {
    const fed = html.firstElementChild?.dataset.box;
    slk.richView.fed(fed);
    if (!at) return;
    if (!fed) ask();
    else if (fed === at.box) search();
  });

  function query() {
    return at.area.value.slice(at.start, at.area.selectionStart);
  }

  async function search() {
    const ask = results.ask();
    const q = ask.text;
    const res = await fetch(`complete?box=${at.box}&list=${at.list}&q=${encodeURIComponent(q)}`, { cache: 'no-store' }).catch(() => null);
    if (!ask.fresh() || !at || !res?.ok) return; // no list yet: the complete part brings it
    const got = await res.json();
    if (!ask.fresh() || !at) return;
    // With no command to list (slk has not fetched the workspace's) the
    // list stays shut, as slk's does; the command still runs as typed.
    if (at.list === 'command' && !got.length && !q) return close();
    // New text, or the first answer with rows, starts at the first row;
    // slk handing the list over again keeps the row.
    const again = q === at.q && at.rows.length > 0;
    at.q = q;
    at.rows = got;
    draw(q);
    if (!again) kb.set(rows.querySelector('.row'), ask.since);
    ask.show();
  }

  // draw shows slk's rows above the box.
  function draw(q) {
    lab.textContent = q ? `${heads[at.list]} matching “${q}”` : heads[at.list];
    rows.replaceChildren();
    if (!at.rows.length) {
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = `${none[at.list]}. Keep typing, or press Esc.`;
      rows.append(p);
    }
    at.rows.forEach((r, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.setAttribute('role', 'option');
      row.dataset.i = i;
      row.dataset.k = r.insert;
      const g = document.createElement('span');
      g.className = 'g';
      // An emoji is drawn as slk drew it (its HTML is escaped in Go).
      if (r.html) g.innerHTML = r.html;
      else if (r.glyph === 'private') g.innerHTML = LOCK;
      else g.textContent = r.glyph;
      const name = document.createElement('span');
      name.className = at.list === 'emoji' ? 'n mono' : 'n';
      name.textContent = r.name;
      row.append(g, name);
      if (r.detail) {
        const d = document.createElement('span');
        d.className = 'd';
        d.textContent = r.detail;
        row.append(d);
      }
      rows.append(row);
    });
    pop.hidden = false;
    mark();
    place();
    slk.keyline();
  }

  // kb is the keyboard's row, kept by what it puts in the box (page.js).
  const kb = slk.rows('complete', () => [...rows.querySelectorAll('.row')], (r) => r.dataset.k);
  const mark = () => kb.mark();

  // place puts the list over the box it completes in, at its left edge,
  // or under it when the window has no room above (an edit box near the
  // top).
  function place() {
    if (!at) return;
    const r = (at.area.closest('.box, .editor') || at.area).getBoundingClientRect();
    pop.style.left = `${r.left}px`;
    pop.style.width = `${Math.min(r.width, 560)}px`;
    const below = r.top - 6 < pop.offsetHeight;
    pop.style.bottom = below ? '' : `${innerHeight - r.top + 6}px`;
    pop.style.top = below ? `${r.bottom + 6}px` : '';
  }

  function move(d) {
    kb.move(d);
  }

  // pick puts the keyboard's row (or row i) in the box in place of the
  // trigger and what was typed after it, and closes. With the caret no
  // longer where the typing left it, it puts nothing in: what lies
  // between is not the name being typed.
  function pick(i = kb.el()?.dataset.i) {
    // While the rows shown are not yet for what is typed, nothing goes
    // in; a list that has shown nothing yet just closes, as before.
    if (!results.ready()) return pop.hidden && close();
    const r = at?.rows[i];
    if (!r && at?.rows.length) return; // the keyboard's row is gone: until it moves, nothing
    const area = at?.area;
    if (r && area.selectionStart === at.end && area.selectionEnd === at.end) {
      const from = at.start - 1;
      const to = area.selectionStart;
      // Written as typing is (typinghelp.js), so one undo takes the pick
      // back; the box has the cursor while its list is open.
      const put = slk.richView.arrives(area, r.insert, from, to);
      slk.writeText(area, area.value.slice(0, from) + put + area.value.slice(to), [from + put.length]);
    }
    close();
  }

  // The keys, before the box's own: while a list is open its keys are the
  // list's, as in slk.
  document.addEventListener('keydown', (e) => {
    if (!at || e.target !== at.area || e.isComposing) return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + e.key;
    const keys = {
      ArrowUp: () => move(-1),
      'Ctrl+p': () => move(-1),
      ArrowDown: () => move(1),
      'Ctrl+n': () => move(1),
      Enter: () => pick(),
      // Ctrl+Enter sends from a box (enterkey.js, sends): with a list
      // open it is the list's, as ⌘+Enter is, and no Enter passes an
      // open list to send the box.
      'Ctrl+Enter': () => pick(),
      Tab: () => pick(),
      Escape: close,
    };
    if (keys[k]) {
      e.preventDefault();
      e.stopPropagation();
      keys[k]();
      slk.keyline();
      return;
    }
    // A key that types or deletes goes to the box, and the list follows
    // its text; any other key closes the list and does what it does.
    if (e.key.length === 1 || e.key === 'Backspace') return;
    close();
  }, true);

  // The text: a list opens on its trigger and follows what is typed after
  // it.
  document.addEventListener('input', (e) => {
    const area = e.target;
    if (!isBox(area)) return;
    const v = area.value;
    const pos = area.selectionStart;
    if (at && at.area === area) {
      if (e.inputType === 'insertLineBreak' || pos < at.start || v[at.start - 1] !== triggers[at.list]) return close();
      // A command's name ends at a space, which closes its list.
      if (at.list === 'command' && /\s/.test(v.slice(0, pos))) return close();
      if (at.list === 'emoji') {
        const found = emojiQuery(v, pos);
        if (!found || found.start !== at.start || (found.q.length < 2 && !at.sticky)) return close();
      }
      at.end = pos;
      search();
      return;
    }
    if (at) close();
    // @ and # open as they are typed at the start of a word, / as it is
    // typed into an empty box (not the edit box).
    const c = e.inputType === 'insertText' ? e.data : '';
    if (c === '/' && v === '/' && area.closest('.box')) {
      open(area, 'command', 1, false);
      return;
    }
    if ((c === '@' || c === '#') && v[pos - 1] === c && (pos === 1 || ' \n'.includes(v[pos - 2]))) {
      open(area, c === '@' ? 'mention' : 'channel', pos, false);
      return;
    }
    const found = emojiQuery(v, pos);
    if (found && found.q.length >= 2) open(area, 'emoji', found.start, false);
  }, true);

  // A click on a row picks it; the list keeps the cursor in the box.
  pop.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const row = e.target.closest('.row');
    if (row) pick(Number(row.dataset.i));
  });
  // The mouse moves the keyboard's row, as in Jump: one row is lit, and
  // Enter takes the one pointed at.
  rows.addEventListener('mouseover', (e) => {
    const row = e.target.closest('.row');
    if (row && row !== kb.el() && slk.pointerMoved()) kb.set(row);
  });
  document.addEventListener('focusout', (e) => {
    if (at && e.target === at.area) close();
  });
  // A press anywhere else closes the list and leaves the text as typed,
  // as in the Slack app. One on empty ground moves no cursor (page.js),
  // so the box keeps it and no focusout comes. The box is the list's
  // field, and the key line holds the list's own keys (Choose, Close).
  document.addEventListener('pointerdown', (e) => {
    if (at && !e.target.closest('.complete, #keyline') && !(at.area.closest('.box, .editor') || at.area).contains(e.target)) close();
  });
  // The caret leaving the end of what is typed (a click elsewhere in the
  // box, a selection) closes the list, as a key that moves it does.
  document.addEventListener('selectionchange', () => {
    if (at && document.activeElement === at.area && (at.area.selectionStart !== at.end || at.area.selectionEnd !== at.end)) close();
  });
  // A box's buttons open its lists (box.js keeps the cursor in the box),
  // and a click on the button whose list is open, with nothing typed
  // after its trigger, closes it and takes the trigger back out.
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('.box .tool[data-list]');
    const area = b?.closest('.box').querySelector('textarea');
    if (!area || area.disabled) return;
    if (at?.area !== area || at.list !== b.dataset.list || area.selectionStart !== at.start || area.selectionEnd !== at.start) return slk.complete(area, b.dataset.list);
    area.setRangeText('', at.start - at.put, at.start, 'end');
    // The input closes the list: its trigger is gone.
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
  addEventListener('resize', place);
  document.addEventListener('scroll', place, true);

  // While a list is open the key line names its keys. All keys lists
  // them, and / for the command list, which has no hint of its own;
  // there Enter says where it chooses, since it stands beside the Enter
  // of a box with no list (enterkey.js).
  const hints = (all = false) => [
    { keys: ['↑', '↓'], label: 'Move' },
    { keys: ['↵'], label: all ? 'Choose, in an open list' : 'Choose', run: () => pick() },
    { keys: ['Esc'], label: 'Close', run: close },
  ];
  slk.modes.unshift({
    group: 'Write',
    active: () => !!at && document.activeElement === at.area,
    hints: () => hints(),
    all: () => [...hints(true), { keys: ['/'], label: 'Commands, in an empty box' }],
  });

  // complete opens list in area from its button: the trigger goes in at
  // the caret, after a space when the caret ends a word.
  slk.complete = (area, list) => {
    slk.cursor(area);
    const pos = area.selectionStart;
    const before = area.value.slice(0, pos);
    const t = (before && !/\s$/.test(before) ? ' ' : '') + triggers[list];
    area.setRangeText(t, pos, area.selectionEnd, 'end');
    if (at) close();
    area.dispatchEvent(new Event('input', { bubbles: true }));
    open(area, list, pos + t.length, true, t.length);
  };
})();
