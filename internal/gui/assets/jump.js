// Jump: slk's channel finder (Ctrl+T in slk) as the page's own picker.
// Ctrl+P (slk's other key for its finder, which terminal-browser leaves
// to the page where it keeps Ctrl+T for a new tab; Ctrl+T works where the
// browser passes it), or "Jump to…"
// at the top of the channel list opens it over the page. slk ranks the
// list with its finder's own order, and once typing pauses asks Slack
// for channels the user is not in, as its finder does; the page only
// draws what slk answers. The arrows or Ctrl+N / Ctrl+P move, Enter or a
// click opens through the finder's own Enter in slk, Esc closes. slk's
// own finder never opens and its mode never moves.

// Its names stay inside this function: every feature's script shares
// the page's global scope.
(() => {
  const shade = document.createElement('div');
  shade.className = 'jump-shade';
  shade.hidden = true;
  shade.innerHTML = '<div class="jump-panel" role="dialog" aria-modal="true" aria-label="Jump to a conversation">'
    + '<label class="field"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>'
    + '<input type="text" placeholder="Jump to a channel or a person" aria-label="Jump to a channel or a person" autocomplete="off" spellcheck="false"></label>'
    + '<div class="jump-rows" role="listbox"></div><p class="note jump-note" role="status"></p></div>';
  document.body.append(shade);
  const panel = shade.querySelector('.jump-panel');
  const input = shade.querySelector('input');
  const rowsEl = shade.querySelector('.jump-rows');
  const note = shade.querySelector('.jump-note');

  // at is the open Jump: the rows slk found for what is typed (q), and
  // the line shown in their place when there are none. null when closed.
  let at = null;
  const results = slk.results(input, undefined, { row: () => kb.el() });
  let pause = 0; // the timer that asks Slack once typing pauses
  let wait = 300; // how long slk's finder waits; the jump part says

  // team is the workspace the page shows.
  function team() {
    return document.querySelector('#list .ls')?.dataset.team || slk.target().team;
  }

  function open() {
    if (at) return;
    at = { rows: [], q: null, said: 'Loading…' };
    input.value = '';
    // P1.5: beside the pinned sidebar, outside the picker, Jump lists
    // pinned threads too (picker.js, jumppinned.go).
    const what = slk.jumpPinned?.() ? 'Jump to a pinned thread, a channel or a person' : 'Jump to a channel or a person';
    input.placeholder = what;
    input.setAttribute('aria-label', what);
    say('', '');
    shade.hidden = false;
    draw();
    slk.cursor(input);
    slk.keyline();
    ask();
    search(false);
  }

  function close() {
    if (!at) return;
    at = null;
    clearTimeout(pause);
    results.reset();
    shade.hidden = true;
    if (shade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }

  // ask has slk take its finder's list as it stands, with what its
  // sidebar shows as unread now, as Ctrl+T does each time it opens.
  async function ask() {
    const id = newID();
    const res = await slk.post({ type: 'jump-list', id, team: team(), channel: '', thread: '', message: '' });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (at && (state === 'refused' || state === 'failed')) say(state, reason);
      });
    } else if (at) {
      say('failed', res?.text || 'slk did not answer. Press Esc and open Jump again.');
    }
  }

  // The jump part moves each time slk takes the list: search again. An
  // emptied part means slk let it go (the page reconnected): ask again.
  slk.part('jump', (html) => {
    const d = html.firstElementChild?.dataset;
    if (d) wait = Number(d.wait) || wait;
    if (!at) return;
    if (!d) return ask();
    search(false);
    if (input.value) later();
  });

  // search asks slk for the rows for what is typed; with remote, slk
  // asks Slack first. An answer for new text, or the first with rows,
  // starts at the first row, as typing in slk's finder does; another
  // answer for the same text (slk's list moved, or Slack's answer) keeps
  // the keyboard's row.
  async function search(remote) {
    if (panel.classList.contains('has-link')) return; // a pasted Slack link is opened, not searched (moves.js)
    const ask = results.ask();
    const q = ask.text;
    let got = null;
    try {
      // The ask that reaches Slack is a POST, under slk's write checks.
      const res = await fetch(`jump?q=${encodeURIComponent(q)}${slk.jumpPinned?.() ? '&pinned=1' : ''}`, remote
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
        : { cache: 'no-store' });
      if (res.ok) got = await res.json();
    } catch {}
    if (!ask.fresh() || !at || !got) return; // no list yet: the jump part brings it
    const again = q === at.q && at.rows.length > 0;
    at.rows = got.rows;
    at.team = got.team;
    at.q = q;
    at.said = q ? 'Nothing matches. Check the spelling, or search messages with Ctrl+F.' : 'slk has no conversations to offer yet.';
    draw();
    if (!again) kb.set(rowsEl.querySelector('.jump-row'), ask.since);
    mark();
    ask.show();
    slk.keyline(); // its keys are the rows', or Ctrl+F's with none
  }

  // later asks Slack once typing pauses as long as slk's finder waits.
  function later() {
    clearTimeout(pause);
    if (input.value) pause = setTimeout(() => search(true), wait);
  }

  function say(kind, text) {
    note.dataset.kind = kind;
    note.textContent = text;
  }

  // Headings with nothing typed: unread first, then the rest, as slk's
  // finder lists them with a rule between; typed, one flat list.
  const headings = { lead: 'Unread', rest: 'Opened lately' };

  function draw() {
    rowsEl.replaceChildren();
    if (!at.rows.length) {
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = at.said;
      rowsEl.append(p);
      return;
    }
    let group = '';
    // P1.5: with pinned threads among the rows, two groups: "Pinned
    // threads" and "Slack", whose own groups keep their rule between them.
    const two = slk.jumpPinned?.() && at.rows.some((r) => r.group === 'pinned');
    let lab = '';
    at.rows.forEach((r, i) => {
      if (two && lab !== (r.group === 'pinned' ? 'Pinned threads' : 'Slack')) {
        lab = r.group === 'pinned' ? 'Pinned threads' : 'Slack';
        rowsEl.append(Object.assign(document.createElement('div'), { className: 'lab', textContent: lab }));
        group = r.group;
      } else if (two && !at.q && r.group !== group) {
        if (group !== 'view') rowsEl.append(Object.assign(document.createElement('div'), { className: 'rule' }));
        group = r.group;
      } else if (!two && !at.q && r.group !== group) {
        if (group && group !== 'view') rowsEl.append(Object.assign(document.createElement('div'), { className: 'rule' }));
        if (headings[r.group]) rowsEl.append(Object.assign(document.createElement('div'), { className: 'lab', textContent: headings[r.group] }));
        group = r.group;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = `jump-row${r.unread ? ' unread' : ''}${r.group === 'other' ? ' other' : ''}`;
      b.setAttribute('role', 'option');
      b.dataset.i = i;
      b.dataset.id = r.id;
      // Each row's HTML is slk's, escaped in Go.
      const t = document.createElement('template');
      t.innerHTML = r.html;
      b.append(t.content);
      rowsEl.append(b);
    });
    mark();
    slk.sign.redraw(); // the row whose Enter waits is drawn again
  }

  // kb is the keyboard's row, kept by its conversation (page.js).
  const kb = slk.rows('jump', () => [...rowsEl.querySelectorAll('.jump-row')], (b) => b.dataset.id);
  const kbRow = () => kb.el()?.dataset.i;

  function mark() {
    const b = kb.mark();
    for (const r of rowsEl.querySelectorAll('.jump-row')) r.setAttribute('aria-selected', String(r === b));
    slk.ownScroll(b, (e) => e.scrollIntoView({ block: 'nearest' }));
  }

  function move(d) {
    if (!at) return;
    kb.move(d);
    mark();
  }

  // pick opens the keyboard's row (or row i) in slk, as Enter on it in
  // slk's finder: Jump closes once slk has, and says why when it would
  // not.
  async function pick(i = kbRow()) {
    const r = results.ready() && at?.rows[i];
    if (!r) return;
    // P1.5: a pinned thread opens as Enter on its sidebar row does.
    if (r.group === 'pinned') {
      close();
      slk.openPinned?.(r.id);
      return;
    }
    // From the thread view, which shows no conversation, it opens in the
    // Slack view (unpinned.js): in his act, before slk answers.
    slk.threadFull?.toSlack();
    const id = newID();
    say('', r.group === 'other' ? 'Joining…' : '');
    const res = await slk.post({ type: 'jump', id, team: at.team || team(), channel: r.id, thread: '', message: '' });
    if (res?.status !== 202) {
      if (at) say('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'done') close();
      else if (at && (state === 'refused' || state === 'failed')) say(state, reason);
    });
  }

  // toSearch is Ctrl+F in Jump, the key its line for no match names:
  // Jump closes and Search opens with what was typed in its field, for
  // Enter to search.
  function toSearch() {
    const q = input.value;
    close();
    slk.search.open();
    slk.search.input.value = q;
    slk.search.input.dispatchEvent(new Event('input'));
  }

  input.addEventListener('input', () => {
    search(false);
    later();
  });
  // The keys follow slk's finder: the arrows and Ctrl+N / Ctrl+P move,
  // Enter opens, Esc closes.
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + e.key;
    const act = {
      ArrowDown: () => move(1), 'Ctrl+n': () => move(1),
      ArrowUp: () => move(-1), 'Ctrl+p': () => move(-1),
      'Ctrl+f': toSearch,
      Enter: () => pick(),
      Escape: close,
    }[k];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  });
  // The field keeps the cursor while the mouse picks.
  shade.addEventListener('mousedown', (e) => {
    if (e.target !== input) e.preventDefault();
  });
  rowsEl.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.jump-row');
    if (b && b !== kb.el() && slk.pointerMoved()) {
      kb.set(b);
      mark();
    }
  });
  rowsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.jump-row');
    if (b) pick(Number(b.dataset.i));
  });

  // Ctrl+P, slk's other key for its finder, is the one the page names:
  // terminal-browser keeps Ctrl+T for a new tab. Ctrl+T, slk's first,
  // works wherever the browser passes it, unnamed. The key line names
  // Jump in the list's keys (list.js), as the design has it; at rest it
  // names only what acts on the conversation.
  slk.key('Ctrl+P', open, { label: 'Jump to a conversation…', group: 'Move' });
  slk.key('Ctrl+T', open);
  // The panel's keys are its field's; with the cursor out of the field,
  // no key reaches what is under it.
  slk.keepField(slk.layer({ name: 'jump', row: () => kb.el(), label: 'Jump', rank: slk.rank.panel, open: () => !shade.hidden, el: () => panel, close }), panel, input, close);
  slk.mode({
    active: () => !!at,
    // With nothing matching what is typed there is no row to move to or
    // open: the line names the key its "Nothing matches" points at.
    hints: () => [
      ...(at.q && !at.rows.length
        ? [{ keys: ['Ctrl+F'], label: 'Search messages', run: toSearch }]
        : [{ keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Open', run: () => pick() }]),
      { keys: ['Esc'], label: 'Close', run: close },
    ],
  });
  slk.jump = { open, hint: () => ({ keys: ['Ctrl+P'], label: 'Jump', run: open }) };

  // "Jump to…" at the top of the channel list, under the workspace's
  // name: put back after every part the list's swap may have dropped it.
  const jumpTo = document.createElement('button');
  jumpTo.type = 'button';
  jumpTo.tabIndex = -1;
  jumpTo.className = 'jump-to';
  jumpTo.innerHTML = '<span>Jump to…</span><kbd>Ctrl+P</kbd>';
  jumpTo.addEventListener('click', (e) => {
    e.stopPropagation();
    open();
  });
  slk.marks.push({
    clear() {},
    apply() {
      const ws = document.querySelector('#list .ls > .ws');
      if (ws && ws.nextElementSibling !== jumpTo) ws.after(jumpTo);
    },
  });
})();
