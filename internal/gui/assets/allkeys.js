// All keys: ? (or "? All keys" at the key line's right) opens every key
// of the page over it, in its groups, built from what the scripts
// register (slk.key, slk.action and slk.mode with a group), so a new key
// shows here as it shows in the key line. Esc, ? or a click beside it
// closes it; the keys behind it do nothing while it is open.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const groups = ['Move', 'Write', 'On the selected message', 'Image viewer', 'Thread', 'Threads, Activity and Drafts', 'Inbox', "slk's commands", 'Marks'];
  groups.push('Pins and bookmarks', 'Search in the conversation', 'Look'); // pins.js, searchhere.js, look-t3.js
  groups.push('Pinned threads', 'New thread', 'Claude Code panel'); // pinned.js and threadstate.js, picker.js, session.js
  groups.push('Widths'); // resize.js
  const shown = { ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→', Enter: '↵' };

  const shade = document.createElement('div');
  shade.className = 'allkeys';
  shade.hidden = true;
  shade.innerHTML = '<div class="panel" role="dialog" aria-modal="true" aria-label="All keys" tabindex="-1"><h2>All keys</h2><div class="groups"></div></div>';
  document.body.append(shade);
  const list = shade.querySelector('.groups');
  const panel = shade.querySelector('.panel');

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

  function open() {
    draw();
    shade.hidden = false;
    slk.ownScroll(panel, (p) => { p.scrollTop = 0; });
    slk.keyline();
  }
  function close() {
    shade.hidden = true;
    slk.keyline();
  }
  const toggle = () => (shade.hidden ? open() : close());

  slk.key('?', toggle);
  const layer = slk.layer({
    name: 'all-keys', label: 'All keys',
    rank: slk.rank.sheet,
    open: () => !shade.hidden,
    el: () => panel,
    repeats: ['j', 'k', ' '],
    mode: slk.mode({
      active: () => !shade.hidden,
      hints: () => [
        ...(panel.scrollHeight > panel.clientHeight ? [{ keys: ['↑', '↓'], label: 'Scroll' }] : []),
        { keys: ['Esc'], label: 'Close', run: close },
      ],
    }),
  });
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape' || e.key === '?') return close();
    // The sheet is taller than a short window: the keys scroll it, Space
    // too, held as well (repeats).
    const page = panel.clientHeight - 40;
    const by = { ArrowDown: 40, j: 40, ArrowUp: -40, k: -40, PageDown: page, PageUp: -page, ' ': e.shiftKey ? -page : page }[e.key];
    if (by) slk.ownScroll(panel, (p) => p.scrollBy({ top: by }));
    else if (e.key === 'Home') slk.ownScroll(panel, (p) => { p.scrollTop = 0; });
    else if (e.key === 'End') slk.ownScroll(panel, (p) => { p.scrollTop = p.scrollHeight; });
  }, true);
  shade.addEventListener('click', (e) => {
    if (!e.target.closest('.panel')) close();
  });

  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = '<kbd>?</kbd> All keys';
  button.addEventListener('click', toggle);
  document.getElementById('keyline-right').append(button);
})();
