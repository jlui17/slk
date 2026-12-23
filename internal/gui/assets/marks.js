// slk's marks, with slk's keys: m then a letter marks the selected
// message, or the list's row while the keyboard is in the list; ' (or `)
// then a letter jumps to a mark, and '' goes back to where the last jump
// left. As in slk, ' opens the marks list (unless slk's show_jump_overlay
// is off, when it waits for the letter alone), and "Marks…" in the ⋯
// menu always opens it: a letter or Enter jumps, Backspace deletes. The
// marks are slk's own, one store with the terminal's: a lowercase mark
// lasts until slk quits (unless persist_all keeps it), an uppercase one
// is kept across restarts.
//
// m and ' wait for one more key, as a layer: the key line says what they
// wait for, any key that is not a letter (Esc among them) ends the wait
// and does nothing else, and m's wait ends, setting no mark, once what it
// marks is no longer the selected message (or the list's conversation) or
// no longer on screen.
//
// The list's shade has a class of its own, which jump.css draws as Jump's,
// so a script that finds Jump's shade (moves.js) never finds this one,
// whatever order the scripts load in; look.js counts it as covering the
// columns.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const group = 'Marks';
  const isLetter = (e) => e.key.length === 1 && /[a-z]/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey;

  // marks is the marks part: how marks behave, and once the page asked,
  // the workspace's marks.
  let marks = { team: '', jumpList: true, keptAll: false, listed: false, rows: [], error: '', landed: 0, landedAt: '' };
  let jumpFrom = null; // the landed count when the page sent its jump, null with none on its way
  const late = slk.late('jump', { asks: ['jump-to-mark', 'back-jump'] }); // a jump's landing answers the page's last jump
  let landing = null; // { id, place, until, since }: the message a jump went to, selected once it shows
  slk.part('marks', (html) => {
    const root = html.firstElementChild;
    const d = root?.dataset || {};
    marks = {
      team: d.team || '', jumpList: 'jumpList' in d, keptAll: 'keptAll' in d, listed: 'listed' in d, error: d.error || '',
      landed: Number(d.landed) || 0, landedAt: d.landedAt || '',
      rows: [...(root?.children || [])].map((el) => ({ letter: el.dataset.letter, where: el.dataset.where, author: el.dataset.author, at: el.dataset.at, excerpt: el.textContent })),
    };
    if (jumpFrom !== null && marks.landed > jumpFrom) {
      jumpFrom = null;
      const [team, where, ts] = marks.landedAt.split(' ');
      if (ts) landing = { id: (where.endsWith('/') ? 'c-' : 'm-') + ts, place: `${team} ${where}`, until: Date.now() + 10_000, since: late.since() };
    }
    if (list.open) drawList();
  });

  // ---------- Sending ----------

  function team() {
    return document.querySelector('#list .ls')?.dataset.team || marks.team || slk.target().team;
  }

  // send posts one action and has end(state, reason) hear how it ends.
  async function send(action, end) {
    const id = newID();
    const res = await slk.post({ id, team: team(), channel: '', thread: '', message: '', ...action });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => state !== 'pending' && end(state, reason));
      return;
    }
    end('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
  }

  // from is where the keyboard is, for the back-jump: the selected
  // message of the keyboard's column.
  function from() {
    const msg = slk.selected?.();
    return msg && !msg.pending ? slk.target(msg) : {};
  }

  // say puts why slk did nothing where the user acted: under the message,
  // under the list, in the marks list, or under the keyboard's column's
  // header. That a mark is set is said in a toast (toasts.js).
  const sayOn = (msg, kind, text) => note(msg.id, kind, text);
  function sayInList(kind, text) {
    const n = document.querySelector('#list .ls-note');
    if (!n) return slk.sayMove?.(text, kind);
    n.dataset.kind = kind;
    n.textContent = text;
    setTimeout(() => n.textContent === text && (n.textContent = ''), 6000);
  }
  const sayMove = (kind, text) => slk.sayMove?.(text, kind);

  // ---------- m and ': waiting for the letter ----------

  // waiting is what m or ' waits on: { kind: 'mark', msg } for a message,
  // { kind: 'row', id, name } for a list row, { kind: 'jump' }; null when
  // nothing waits.
  let waiting = null;

  function startMark() {
    if (slk.list?.active()) {
      const row = document.querySelector('#list .lrow.kb');
      if (!row || row.dataset.view) return sayInList('refused', 'Move to a conversation to mark it.');
      const g = row.querySelector('.g');
      const hash = g?.textContent.trim() === '#' || g?.getAttribute('aria-label') === 'private channel' ? '#' : '';
      waiting = { kind: 'row', id: row.dataset.id, name: row.querySelector('.nm')?.textContent || 'this conversation' };
      waiting.title = `Prompt for a mark letter for ${row.querySelector('.nm') ? hash + waiting.name : waiting.name}`;
      slk.ownScroll(row, (r) => r.scrollIntoView({ block: 'nearest' }));
    } else {
      const msg = slk.target.message();
      if (!msg) return sayMove('refused', 'Select a message first, then press m and a letter.');
      if (msg.pending) return sayOn(msg, 'refused', 'slk is still sending this message. Mark it once it is sent.');
      waiting = { kind: 'mark', msg };
      slk.placeLayer(waitLayer);
    }
    watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    slk.keyline();
  }

  // holds says m's wait may still set its mark: what it marks is still
  // the target (target.js), or the list's conversation with the keyboard
  // in the list and some of it on screen.
  function holds(w) {
    if (w.kind === 'mark') return slk.target.is(w.msg);
    if (w.kind === 'row') {
      const row = document.querySelector('#list .lrow.kb');
      return !!slk.list?.active() && row?.dataset.id === w.id && slk.ask.onScreen(row);
    }
    return true;
  }
  // recheck ends the wait once it no longer holds: after any change to
  // the page, a scroll or a resize, at most once each microtask.
  let queued = false;
  function recheck() {
    if (!waiting || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (waiting && !holds(waiting)) lostWait();
    });
  }
  const watch = new MutationObserver(recheck);
  addEventListener('scroll', recheck, { capture: true, passive: true });

  function endWait() {
    if (!waiting) return;
    waiting = null;
    watch.disconnect();
    redrawAll();
  }
  // lostWait ends a wait whose message or row went before its letter came:
  // it says so once, and a letter that comes next within 3 s, meant for
  // it, is swallowed rather than taken as a page key. Ended by a key (the
  // guard, target.js), that key was the one meant for it, swallowed there;
  // so it was when a hold began since (page.js), which held it.
  let swallowLetter = 0; // until when, in the page's clock
  let holdsAt = 0;
  function lostWait() {
    if (!waiting) return;
    endWait();
    slk.toast('Not marked.');
    swallowLetter = window.event?.type === 'keydown' ? 0 : performance.now() + 3000;
    holdsAt = slk.holds();
  }
  addEventListener('keydown', (e) => {
    if (e.timeStamp > swallowLetter || e.isComposing) return;
    if (slk.holds() !== holdsAt) {
      swallowLetter = 0;
      return;
    }
    swallowLetter = 0;
    if (!isLetter(e) || inField()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  const redrawAll = () => {
    slk.redrawMarks();
    slk.keyline();
  };

  // That a mark is set is said with its keys as key caps.
  const cap = slk.keyCap;
  function setMark(w, letter) {
    if (w.kind === 'row') {
      sayInList('', '');
      send({ type: 'set-channel-mark', channel: w.id, letter }, (state, reason) => {
        if (state === 'done') slk.toast([`Marked ${w.name} as `, cap(letter), '. Press ', cap("'"), ' then ', cap(letter), ' to come back.'], 'done');
        else sayInList(state, reason);
      });
      return;
    }
    const msg = slk.find(w.msg);
    if (!msg) return;
    notes.delete(msg.id);
    redraw();
    send({ type: 'set-mark', ...slk.target(msg), letter }, (state, reason) => {
      const now = slk.find(msg) || msg;
      if (state === 'done') slk.toast(['Marked as ', cap(letter), '. Press ', cap("'"), ' then ', cap(letter), ' to come back here.'], 'done');
      else sayOn(now, state, reason);
    });
  }

  // jump asks slk to jump to the mark under letter, or back with '';
  // done runs once slk has, tell says why it did not.
  function jump(letter, { done, tell = sayMove } = {}) {
    tell('', '');
    jumpFrom = marks.landed;
    const action = letter ? { type: 'jump-to-mark', letter, from: from() } : { type: 'back-jump', from: from() };
    send(action, (state, reason) => {
      if (state === 'done') return done?.();
      jumpFrom = null;
      tell(state, reason);
    });
  }

  const waitLayer = slk.layer({
    name: 'marks-wait', label: 'a wait for a mark letter',
    rank: slk.rank.question,
    open: () => !!waiting,
    drawsNothing: true, // its key line is all it shows
    target: () => (waiting?.kind === 'mark' ? waiting.msg : null),
    title: () => waiting?.title || '', // a list row's prompt names its conversation
    close: () => lostWait(), // target.js: its message is no longer the target
    mode: slk.mode({
      active: () => !!waiting,
      hints: () => {
        if (waiting?.kind === 'jump') {
          return [
            { keys: ['a–z', 'A–Z'], label: 'Jump to that mark' },
            { keys: ["'"], label: 'Back', run: () => { endWait(); jump(''); } },
            { keys: ['Esc'], label: 'Cancel', run: endWait },
          ];
        }
        return [
          ...(marks.keptAll
            ? [{ keys: ['a–z', 'A–Z'], label: 'Mark it' }]
            : [{ keys: ['a–z'], label: 'Mark until slk quits' }, { keys: ['A–Z'], label: 'Mark and keep' }]),
          { keys: ['Esc'], label: 'Cancel', run: endWait },
        ];
      },
    }),
  });
  addEventListener('keydown', (e) => {
    if (slk.top() !== waitLayer || e.isComposing || e.metaKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const w = waiting;
    const ok = holds(w);
    endWait();
    if (!ok) return;
    if (w.kind === 'jump') {
      if (e.key === "'" || e.key === '`') jump('');
      else if (isLetter(e)) jump(e.key);
    } else if (isLetter(e)) setMark(w, e.key);
  }, true);
  // The cursor going into a field ends the wait, as a click anywhere does
  // (page.js, outsidePress).
  document.addEventListener('focusin', () => inField() && endWait());

  // A jump lands on its message once the page shows it.
  slk.marks.push({
    clear() {},
    apply() {
      if (!landing) return;
      // The reader's own key or press since the jump was asked lets it
      // go: the selection is theirs (slk.may).
      if (Date.now() > landing.until || !slk.may(landing.since)) {
        landing = null;
        return;
      }
      const el = document.getElementById(landing.id);
      if (el && slk.place(el) === landing.place && el.getClientRects().length) {
        const since = landing.since;
        landing = null;
        select(el, since);
      }
    },
  });
  addEventListener('resize', () => requestAnimationFrame(() => {
    if (waiting) redrawAll();
    recheck();
  }));

  slk.key('m', startMark, { label: 'Mark the selected message, or the list’s conversation', group });
  slk.key(["'", '`'], () => {
    if (marks.jumpList) return openList();
    waiting = { kind: 'jump' };
    slk.keyline();
  }, { label: 'Jump to a mark: the marks list, then a letter', group });

  // ---------- The marks list ----------

  const shade = document.createElement('div');
  shade.className = 'marks-shade';
  shade.hidden = true;
  shade.innerHTML = '<div class="jump-panel" role="dialog" aria-modal="true" aria-label="Marks" tabindex="-1">'
    + '<div class="marks-head"><h2>Marks</h2><span class="marks-kept"></span></div>'
    + '<div class="jump-rows" role="listbox" aria-label="Marks"></div><p class="note jump-note" role="status"></p></div>';
  document.body.append(shade);
  const rowsEl = shade.querySelector('.jump-rows');
  const kept = shade.querySelector('.marks-kept');
  const listNote = shade.querySelector('.jump-note');
  // listed: the rows have come since the list opened, and the keyboard
  // started on the first.
  const list = { open: false, listed: false };
  // kb is the keyboard's row, kept by its letter (page.js); kbMark is
  // that row's mark.
  const kb = slk.rows('marks', () => [...rowsEl.querySelectorAll('.marks-row')], (row) => row.dataset.letter);
  const kbMark = () => marks.rows.find((r) => r.letter === kb.el()?.dataset.letter);

  function openList() {
    list.open = true;
    list.listed = false;
    kb.set(null);
    shade.hidden = false;
    sayHere('', '');
    send({ type: 'marks-list' }, (state, reason) => state !== 'done' && sayHere(state, reason));
    drawList();
    slk.keyline();
  }
  function closeList() {
    if (!list.open) return;
    list.open = false;
    shade.hidden = true;
    slk.keyline();
  }
  function sayHere(kind, text) {
    listNote.dataset.kind = kind;
    listNote.textContent = text;
  }

  function drawList() {
    kept.textContent = marks.keptAll ? 'Every mark is kept when slk quits' : 'a–z last until slk quits · A–Z are kept';
    const rows = [];
    if (!marks.listed) rows.push(Object.assign(document.createElement('p'), { className: 'none', textContent: 'Asking slk…' }));
    else if (!marks.rows.length) rows.push(Object.assign(document.createElement('p'), { className: 'none', textContent: 'No marks set. Select a message and press m, then a letter.' }));
    for (const r of marks.rows) {
      const row = document.createElement('div');
      row.className = 'jump-row marks-row';
      row.dataset.letter = r.letter;
      row.setAttribute('role', 'option');
      const txt = document.createElement('span');
      txt.className = 'txt';
      const where = document.createElement('span');
      where.className = 'nm';
      where.textContent = r.where;
      const what = document.createElement('span');
      what.className = 'sub';
      what.textContent = r.author ? `${r.author}: ${r.excerpt}` : r.excerpt || (r.at.split(' ')[2] ? '' : 'The conversation');
      txt.append(where, what);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.title = `Delete mark ${r.letter}   ⌫`;
      del.setAttribute('aria-label', `Delete mark ${r.letter}`);
      del.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        remove(r);
      });
      row.append(slk.keyCap(r.letter), txt, del);
      row.addEventListener('click', () => jumpFromList(r.letter));
      rows.push(row);
    }
    rowsEl.replaceChildren(...rows);
    if (!list.listed && marks.listed) {
      list.listed = true;
      kb.set(null); // a list just opened starts afresh
      kb.set(rowsEl.querySelector('.marks-row'));
    }
    const at = kb.mark();
    for (const row of rowsEl.querySelectorAll('.marks-row')) row.setAttribute('aria-selected', String(row === at));
    if (marks.error) sayHere('failed', marks.error);
    slk.ownScroll(at, (e) => e.scrollIntoView({ block: 'nearest' }));
  }

  // The mouse moves the keyboard's row, as in Jump.
  rowsEl.addEventListener('mouseover', (e) => {
    const row = e.target.closest('.marks-row');
    if (!row || row === kb.el() || !slk.pointerMoved()) return;
    kb.set(row);
    for (const r of rowsEl.querySelectorAll('.marks-row')) r.setAttribute('aria-selected', String(r === row));
    slk.keyline();
  });

  function jumpFromList(letter) {
    jump(letter, { done: closeList, tell: sayHere });
  }
  function remove(r) {
    sayHere('', '');
    send({ type: 'delete-mark', letter: r.letter, shown: target(r.at) }, (state, reason) => state !== 'done' && sayHere(state, reason));
  }
  function target(at) {
    const [team, where, message] = at.split(' ');
    const [channel, thread] = where.split('/');
    return { team, channel, thread, message };
  }

  const listLayer = slk.layer({
    name: 'marks-list', label: 'the marks list',
    row: () => kb.el(),
    rank: slk.rank.panel,
    open: () => list.open,
    el: () => shade.firstElementChild,
    mode: slk.mode({
      active: () => list.open,
      group,
      hints: () => [
        { keys: ['a–z', 'A–Z'], label: 'Jump to that mark' },
        ...(marks.rows.length ? [{ keys: ['↑', '↓'], label: 'Move' }] : []),
        ...(kbMark() ? [{ keys: ['↵'], label: 'Jump', run: () => jumpFromList(kbMark().letter) }] : []),
        ...(kbMark() ? [{ keys: ['⌫'], label: 'Delete', run: () => remove(kbMark()) }] : []),
        { keys: ["'"], label: 'Back', run: () => jump('', { done: closeList, tell: sayHere }) },
        { keys: ['Esc'], label: 'Close', run: closeList },
      ],
      all: () => [
        { keys: ['a–z'], label: 'After m: a mark that lasts until slk quits' },
        { keys: ['A–Z'], label: 'After m: a mark kept when slk quits' },
        { keys: ["'", "'"], label: 'Back to where the last jump left' },
        { keys: ['↵'], label: 'In the marks list: jump to the selected mark' },
        { keys: ['⌫'], label: 'In the marks list: delete the selected mark' },
      ],
    }),
  });
  addEventListener('keydown', (e) => {
    if (slk.top() !== listLayer || e.isComposing || e.metaKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const k = keyName(e);
    const r = kbMark();
    if (k === 'Escape') closeList();
    else if (e.key === "'" || e.key === '`') jump('', { done: closeList, tell: sayHere });
    else if (isLetter(e)) jumpFromList(e.key);
    else if (k === 'ArrowDown' || k === 'Ctrl+N') kb.move(1);
    else if (k === 'ArrowUp' || k === 'Ctrl+P') kb.move(-1);
    else if (k === 'Enter' && r) jumpFromList(r.letter);
    else if ((k === 'Backspace' || k === 'Delete') && r) remove(r);
    else return;
    if (list.open) drawList();
    slk.keyline();
  }, true);

  slk.marksList = { open: openList };
})();
