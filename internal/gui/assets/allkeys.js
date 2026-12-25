// All keys: ? (or "? All keys" at the key line's right) opens every key
// of the page over it, in its groups, built from what the scripts
// register (slk.key, slk.action and slk.mode with a group), so a new key
// shows here as it shows in the key line. Esc, ? or a click beside it
// closes it; the keys behind it do nothing while it is open.
//
// / puts the cursor in the field at its top, and what he types there
// leaves only the rows it finds, as / narrows the channel list
// (listfilter.js): Enter keeps the rows, with the keys back on the
// sheet, and Esc clears the search before it closes the sheet.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const groups = ['Move', 'Write', 'On the selected message', 'Image viewer', 'Thread', 'Threads, Activity and Drafts', 'Inbox', "slk's commands", 'Marks'];
  groups.push('Pins and bookmarks', 'Search in the conversation', 'Look'); // pins.js, searchhere.js, look-t3.js
  groups.push('Pinned threads', 'New thread', 'Claude Code panel'); // pinned.js and threadstate.js, picker.js, session.js
  groups.push('Widths', 'Settings'); // resize.js, settings.js
  const shown = { ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→', Enter: '↵', Escape: 'Esc' };

  const shade = document.createElement('div');
  shade.className = 'allkeys';
  shade.hidden = true;
  shade.innerHTML = '<div class="panel" role="dialog" aria-modal="true" aria-label="All keys" tabindex="-1"><div class="top"><h2>All keys</h2>'
    + '<label class="lfilter"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>'
    + '<input type="text" placeholder="Search keys" aria-label="Search keys" autocomplete="off" spellcheck="false"><kbd>/</kbd><kbd>Esc</kbd></label></div>'
    + '<div class="groups"></div><p class="none">Nothing matches.</p></div>';
  document.body.append(shade);
  const list = shade.querySelector('.groups');
  const panel = shade.querySelector('.panel');
  const head = shade.querySelector('.top');
  const field = shade.querySelector('input');
  const none = shade.querySelector('.none');

  // rows is each group's keys: a label met again adds its keys to its row
  // (h and l, Move between columns), and keys met again add the label
  // (i: Reply, Write).
  function rows() {
    const by = new Map(groups.map((g) => [g, []]));
    const add = (group, keys, label) => {
      const rs = by.get(group);
      if (!rs) return;
      const same = rs.find((r) => r.labels.includes(label)) || rs.find((r) => r.keys.join() === keys.join());
      if (!same) return rs.push({ keys: [...keys], labels: [label] });
      for (const k of keys) if (!same.keys.includes(k)) same.keys.push(k);
      if (!same.labels.includes(label)) same.labels.push(label);
    };
    for (const k of slk.keys) add(k.group, k.keys.flatMap((x) => x.split(' ')).map((x) => shown[x] || x), k.label);
    for (const a of slk.actions) add(a.group, [a.keyLabel || shown[a.key] || a.key], a.label);
    for (const m of slk.modes) if (m.group) for (const h of (m.all || m.hints)()) add(m.group, h.keys, h.label);
    return by;
  }

  function draw() {
    list.replaceChildren(...[...rows()].map(([group, rs]) => {
      const g = document.createElement('section');
      const h = document.createElement('h3');
      h.textContent = group;
      g.append(h);
      for (const r of rs) {
        const row = document.createElement('div');
        row.className = 'row';
        const keys = document.createElement('span');
        keys.className = 'keys';
        r.keys.forEach((k, i) => {
          const kbd = slk.keyCap(k);
          keys.append(...(i ? [' ', kbd] : [kbd]));
        });
        const what = document.createElement('span');
        what.className = 'what';
        what.textContent = r.labels.join(', ');
        row.append(keys, ' ', what);
        g.append(row);
      }
      return g;
    }));
  }

  // words is text as the search compares it: case aside, and a cap no
  // key types by its name, so "enter" finds ↵.
  const named = { '↵': 'enter', '↑': 'up', '↓': 'down', '←': 'left', '→': 'right', '⌫': 'backspace' };
  const words = (s) => s.toLowerCase().replace(/[↵↑↓←→⌫]/g, (c) => named[c]);

  // find leaves the rows the field's text finds, and the groups that
  // have one: a row whose label holds the text or whose keys do, as shown
  // (g g) or run together (gg), and every row of a group that has a word
  // starting with it ("marks" is Marks, not Pins and bookmarks). One
  // character is a key, and finds the rows of that key alone (r: r, R
  // and Ctrl+R): nearly every label holds it. The sheet shows them from
  // its top.
  function find() {
    const q = words(field.value.trim());
    for (const g of list.children) {
      const whole = q.length > 1 && ` ${words(g.firstChild.textContent)}`.includes(` ${q}`);
      for (const row of g.querySelectorAll('.row')) {
        const keys = [...row.querySelectorAll('kbd')].map((k) => words(k.textContent));
        const found = q.length > 1 ? `${keys.join(' ')}\n${keys.join('')}\n${words(row.lastChild.textContent)}`.includes(q) : keys.some((k) => k.split('+').includes(q));
        row.hidden = !!q && !whole && !found;
      }
      g.hidden = !g.querySelector('.row:not([hidden])');
    }
    none.hidden = !!list.querySelector('.row:not([hidden])');
    slk.ownScroll(panel, (p) => { p.scrollTop = 0; });
    slk.keyline();
  }
  field.addEventListener('input', find);
  const search = () => slk.cursor(field, null, { all: true });
  // found says a search shows rows: what Enter in the field keeps.
  const found = () => !!field.value.trim() && none.hidden;
  // Esc clears the search first, from the field or after Enter, and
  // leaves the field (from an empty one it only leaves it); with none it
  // closes the sheet.
  const searching = () => document.activeElement === field || !!field.value;
  function esc() {
    if (!searching()) return close();
    field.value = '';
    find();
    slk.cursor(panel);
  }
  // A click on the field's cap is its key, / or Esc. The press moves no
  // cursor, so the cap is still the one he pressed at its click.
  field.parentElement.addEventListener('mousedown', (e) => {
    if (e.target.closest('kbd')) e.preventDefault();
  });
  field.parentElement.addEventListener('click', (e) => {
    const cap = e.target.closest('kbd');
    if (!cap) return;
    e.preventDefault(); // the label's own click puts the cursor in the field
    (cap.textContent === 'Esc' ? esc : search)();
  });

  // The cursor is on the sheet, not in its field, where the page would
  // put it (page.js, placeIn): j and k scroll until / is pressed.
  function open() {
    field.value = '';
    draw();
    shade.hidden = false;
    slk.cursor(panel);
    find();
  }
  function close() {
    shade.hidden = true;
    slk.keyline();
  }
  const toggle = () => (shade.hidden ? open() : close());

  slk.key('?', toggle, { label: 'Show all keys', at: 'everywhere' }); // no group: the sheet does not list itself
  const layer = slk.layer({
    name: 'all-keys', label: 'All keys',
    rank: slk.rank.sheet,
    open: () => !shade.hidden,
    el: () => panel,
    repeats: ['j', 'k', ' '],
    mode: slk.mode({
      active: () => !shade.hidden,
      // The line names what each key does now: Enter only while a search
      // shows rows, and Esc by what it does (esc).
      hints: () => {
        const typing = document.activeElement === field;
        return [
          ...(panel.scrollHeight > panel.clientHeight ? [{ keys: ['↑', '↓'], label: 'Scroll' }] : []),
          ...(!typing ? [{ keys: ['/'], label: 'Search', run: search }] : found() ? [{ keys: ['↵'], label: 'Done', run: () => slk.cursor(panel) }] : []),
          { keys: ['Esc'], label: field.value ? 'Clear' : typing ? 'Back' : 'Close', run: esc },
        ];
      },
    }),
  });
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey) return;
    // The sheet is taller than a short window: the keys scroll it, Space
    // too, held as well (repeats). In the field the arrows and the page
    // keys still do, and every other key but Enter and Esc types: j, k
    // and Space, / and ? too. Enter gives the keys back to the sheet
    // while a search shows rows.
    const typing = document.activeElement === field;
    const page = panel.clientHeight - head.offsetHeight - 40;
    const by = { ArrowDown: 40, ArrowUp: -40, PageDown: page, PageUp: -page }[e.key] || (!typing && { j: 40, k: -40, ' ': e.shiftKey ? -page : page }[e.key]);
    if (typing && !by && e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (by) slk.ownScroll(panel, (p) => p.scrollBy({ top: by }));
    else if (e.key === 'Escape') esc();
    else if (typing && found()) slk.cursor(panel); // Enter
    else if (e.key === '?') close();
    else if (e.key === '/') search();
    else if (e.key === 'Home') slk.ownScroll(panel, (p) => { p.scrollTop = 0; });
    else if (e.key === 'End') slk.ownScroll(panel, (p) => { p.scrollTop = p.scrollHeight; });
  }, true);
  shade.addEventListener('click', (e) => {
    if (!e.target.closest('.panel')) close();
  });

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'all-keys';
  button.innerHTML = '<kbd>?</kbd> All keys';
  button.addEventListener('click', toggle);
  document.getElementById('keyline-right').append(button);
})();
