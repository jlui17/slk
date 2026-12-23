// The channel list's filter: / with the keyboard in the list opens a
// field at the list's foot, as / in slk's sidebar does, and the list
// narrows in place as the user types: every section shows its matches,
// a folded one too, and a section with none goes. slk's server says
// which conversations match (GET list-filter?q=), by the sidebar's own
// rule, so case and accents do not count. ↑ and ↓ (or Ctrl+N and Ctrl+P)
// move among the rows, Enter opens the row and Esc clears; either one
// puts the whole list back with the keyboard in it, as in slk.
//
// Three keys find a conversation, each its own: / narrows the list,
// Ctrl+P (Jump) asks slk's finder, Ctrl+F searches messages.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const listSlot = document.getElementById('list');
  const box = document.createElement('label');
  box.className = 'lfilter';
  box.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11l-4.25 5v4l-2.5 1.5V8.5z"/></svg>'
    + '<input type="text" placeholder="Filter channels" aria-label="Filter channels" autocomplete="off" spellcheck="false"><kbd>Esc</kbd>';
  const field = box.querySelector('input');

  // matched is the ids slk says match the field, null while it shows the
  // whole list; results drops a late answer (page.js).
  let open = false;
  let matched = null;
  const results = slk.results(field, undefined, { row: () => (open ? slk.list.stop() : null) });
  let listed = null; // the list element the answer was for
  // early: slk answered for another workspace's list than the page shows
  // yet; the page asks again once its list is drawn again.
  let early = false;

  // ask asks slk which rows match the field; first puts the keyboard on
  // the first match once it answers, as each letter typed does in slk.
  // With no answer the field stops saying it searches and the key line
  // says so: Enter opens nothing until he types again.
  async function ask(first) {
    const q = results.ask();
    early = false;
    if (!q.text) {
      matched = null;
      draw(first);
      return q.show();
    }
    let got = null;
    try {
      const res = await fetch(`list-filter?q=${encodeURIComponent(q.text)}`, { cache: 'no-store' });
      if (res.ok) got = await res.json();
    } catch {}
    if (!q.fresh() || !open) return;
    const ls = listSlot.querySelector('.ls');
    if (!got) {
      results.reset();
      slk.toast('slk did not answer, so the list does not follow what you typed. Type again, or press Esc.', 'failed');
      return;
    }
    if (got.team !== ls?.dataset.team) {
      early = true; // slk shows another workspace by now
      return;
    }
    listed = ls;
    matched = new Set(got.ids);
    draw(first);
    q.show();
  }

  // draw hides the rows that do not match and the sections left empty;
  // first puts the keyboard on the first match, as slk's filter does.
  function draw(first) {
    listSlot.classList.toggle('filtering', open && !!matched);
    for (const row of listSlot.querySelectorAll('.lrow:not([data-view])')) row.classList.toggle('out', !!matched && !matched.has(row.dataset.id));
    for (const sec of listSlot.querySelectorAll('.lsec')) sec.classList.toggle('none', !!matched && !sec.querySelector('.lrow:not(.out)'));
    if (first && open) {
      const row = listSlot.querySelector('.lsec .lrow:not(.out)');
      if (row) slk.list.at(row);
    }
    slk.keyline();
  }

  function start() {
    if (!slk.list.active()) return;
    open = true;
    field.value = '';
    matched = null;
    results.ask().show(); // the whole list is the empty field's
    listSlot.append(box);
    slk.cursor(field);
    draw(false);
  }

  // close puts the whole list back; the keyboard stays in it.
  function close() {
    if (!open) return;
    // His keys go to the list, declared before the field goes: its change
    // event, as it goes, ends a part of his act.
    slk.lands('list');
    open = false;
    matched = null;
    results.reset();
    box.remove();
    draw(false);
    slk.list.enter();
  }

  field.addEventListener('input', () => ask(true));
  field.addEventListener('keydown', (e) => {
    if (e.isComposing || e.metaKey) return;
    const k = keyName(e);
    const moves = { ArrowDown: 1, 'Ctrl+N': 1, ArrowUp: -1, 'Ctrl+P': -1 };
    if (!(k in moves) && k !== 'Enter' && k !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (k in moves) {
      slk.list.move(moves[k]);
      return;
    }
    // Enter opens the row the keyboard is on; on a section's header, or
    // with no match, it only closes, as in slk. While slk has not yet
    // answered for what is typed, it does nothing.
    if (k === 'Enter' && !results.ready()) return;
    const on = !!listSlot.querySelector('.lrow.kb')?.getClientRects().length;
    close();
    if (k === 'Enter' && on) slk.list.open();
  });
  // The field goes when the cursor leaves it, but a click in the list
  // lands on the row it was pressed on first: the rows move once it goes,
  // at the press's click (on window, after the row's own listener), an
  // event of the reader's press, so where it leaves the keys is his
  // (page.js, W1). A press with no click to come here (another button,
  // a click something stopped) lets it go once the release is handled.
  let pressed = false;
  listSlot.addEventListener('mousedown', () => {
    pressed = true;
  }, true);
  const released = () => {
    if (!pressed) return;
    pressed = false;
    if (open && document.activeElement !== field) close();
  };
  addEventListener('click', released);
  addEventListener('mouseup', () => setTimeout(released));
  field.addEventListener('blur', () => {
    if (!pressed && !slk.holding()) close(); // the hold gives the cursor back
  });

  // After every part the list may have been drawn again: its rows keep
  // the filter, and a new list asks again.
  slk.marks.push({
    clear() {},
    apply() {
      if (!open) return;
      if (!listSlot.querySelector('.ls')) return close();
      draw(false);
      if (early || (matched && listSlot.querySelector('.ls') !== listed)) ask(false);
    },
  });

  // The filter takes the keys while it shows: its field has them.
  slk.layer({
    name: 'list-filter', label: 'the list filter',
    rank: slk.rank.menu,
    open: () => open,
    el: () => box,
    inPlace: true,
    mode: slk.mode({
      active: () => open,
      hints: () => [
        { keys: ['↑', '↓'], label: 'Move' },
        { keys: ['↵'], label: 'Open' },
        { keys: ['Esc'], label: 'Clear', run: close },
      ],
    }),
  });
  slk.action({
    name: 'list-filter',
    label: 'Filter the channel list',
    key: '/',
    inList: true,
    order: 100,
    group: 'Move',
    applies: () => !!slk.list?.active(),
    run: start,
  });
  slk.listFilter = { hint: () => ({ keys: ['/'], label: 'Filter', run: start }) };
})();
