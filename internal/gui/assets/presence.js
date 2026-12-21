// Your status and presence. The channel list's footer shows them, as
// slk's status bar does: Active, Away or Do not disturb (a shape and a
// word), and your status's emoji and text. A click on it, or Ctrl+S as in
// slk, opens slk's status menu over the list: Active and Away, the preset
// statuses, the recent ones, clearing yours, the snoozes and ending one,
// each in slk's words and order. ↑ ↓ (or j k) and Enter, or a click,
// choose a row; slk changes it through its own code, and the menu closes
// once Slack has answered, or says why not. "Set a status…" turns the
// menu into slk's dialog: an emoji (Tab, or the button, opens the page's
// emoji picker), a text, ↑ ↓ for when it clears, and Enter or Save sets
// it. "Snooze for a number of minutes…" asks for them. Esc closes.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  let data = null; // the presence part's .me, or null with none

  const foot = document.createElement('div');
  foot.className = 'me-foot';
  foot.innerHTML = '<button type="button" class="me-pick" tabindex="-1" aria-haspopup="dialog" aria-expanded="false" title="Your status and presence (Ctrl+S)"></button><p class="note me-foot-note" role="status"></p>';
  const pick = foot.querySelector('.me-pick');
  const footNote = foot.querySelector('.me-foot-note');
  pick.addEventListener('click', (e) => {
    e.stopPropagation();
    if (menu.hidden) open();
    else close();
  });

  const menu = document.createElement('div');
  menu.className = 'me-menu';
  menu.tabIndex = -1; // the cursor's place in it, as in More's
  menu.hidden = true;
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-label', 'Your status and presence');
  menu.innerHTML = '<div class="me-head"></div><div class="me-body"></div><p class="note me-note" role="status"></p>';
  document.body.append(menu);
  const head = menu.querySelector('.me-head');
  const body = menu.querySelector('.me-body');
  const note = menu.querySelector('.me-note');

  // view is what the menu shows: 'rows', 'form' (Set a status) or
  // 'snooze' (a number of minutes).
  let view = 'rows';
  // kb is the keyboard's row, kept by its kind and label (page.js).
  const kb = slk.rows('presence', () => rows(), (r) => `${r.dataset.kind}\n${r.dataset.label}`, { wrap: true });
  // waiting is the actions sent and not yet answered, by id: the row
  // each came from ({kind, label}), for its "Waiting" mark.
  const waiting = new Map();
  // The form's state: the emoji picked ({ name, html }) and the
  // clear-after choice.
  let form = null;

  slk.part('presence', (html) => {
    data = html.firstElementChild;
    if (!data) close();
    else if (!menu.hidden) redraw();
  });

  // The list's content is drawn again with every list part: put the
  // footer back after every batch, with the face slk last fed.
  slk.marks.push({
    clear() {},
    apply() {
      const list = document.getElementById('list');
      if (!data || !list.querySelector(':scope > .ls')) {
        foot.remove();
        return;
      }
      if (foot.parentElement !== list || foot.nextElementSibling) list.append(foot);
      const face = data.querySelector('.me-face');
      if (pick.dataset.face !== face.innerHTML) {
        pick.dataset.face = face.innerHTML;
        pick.replaceChildren(...face.cloneNode(true).childNodes);
      }
      pick.setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) place();
    },
  });

  // ---------- open, close, draw ----------

  function open() {
    if (!data) return;
    menu.hidden = false;
    view = 'rows';
    say('', '');
    footSay('', '');
    pick.setAttribute('aria-expanded', 'true');
    redraw();
    kb.set(null);
    kb.set(rows()[0]); // slk's menu starts on its first row
    // slk fetches the recent statuses again, as Ctrl+S does; the part
    // brings them.
    slk.post({ type: 'presence-open', id: newID(), ...target() });
    slk.keyline();
  }

  // backTo is the message box Ctrl+S opened the menu from: the cursor
  // goes back to it when the menu closes, as slk goes back to Insert mode.
  let backTo = null;
  function close() {
    if (menu.hidden) return;
    menu.hidden = true;
    form = null;
    if (menu.contains(document.activeElement)) document.activeElement.blur();
    pick.setAttribute('aria-expanded', 'false');
    const back = backTo;
    backTo = null;
    if (back?.isConnected && back.getClientRects().length && !inField()) slk.cursor(back);
    slk.keyline();
  }

  function target() {
    return { team: data?.dataset.team || '', channel: '', thread: '', message: '' };
  }

  function redraw() {
    head.replaceChildren(...data.querySelector('.me-now').cloneNode(true).childNodes);
    if (view === 'rows') drawRows();
    place();
  }

  function rows() {
    return [...body.querySelectorAll('.me-row')];
  }

  // drawRows shows slk's rows, the keyboard on the row it was on when
  // slk draws them again, or on none once that row is gone.
  // A row slk did not change keeps its element (slk.keyed), by the name
  // the keyboard keeps it by; its group by its label. The wait mark is
  // the page's own: set or cleared on the row as it stands.
  function drawRows() {
    const key = (el) => (el.matches('.me-row') ? `${el.dataset.kind}\n${el.dataset.label}` : el.matches('.me-group') ? el.getAttribute('aria-label') : '');
    slk.keyed(body, [...data.querySelector('.me-rows').cloneNode(true).children], key, (el) => el.matches('.me-group'));
    for (const r of rows()) {
      const busy = [...waiting.values()].some((w) => w.kind === r.dataset.kind && w.label === r.dataset.label);
      const had = r.querySelector(':scope > .me-wait');
      if (busy && !had) {
        r.setAttribute('aria-busy', 'true');
        const s = document.createElement('span');
        s.className = 'me-wait';
        s.textContent = 'Waiting for Slack';
        r.append(s);
      } else if (!busy && had) {
        r.removeAttribute('aria-busy');
        had.remove();
      }
    }
    mark();
  }

  function mark() {
    slk.ownScroll(kb.mark(), (m) => m.scrollIntoView({ block: 'nearest' }));
  }

  // place puts the menu over the list, above the footer's control, or
  // at the window's bottom left while the list is hidden.
  function place() {
    const list = document.getElementById('list');
    const shown = pick.isConnected && pick.getClientRects().length;
    const bottom = shown ? pick.getBoundingClientRect().top - 6 : document.getElementById('keyline').getBoundingClientRect().top - 8;
    const left = shown ? list.getBoundingClientRect().left + 8 : 8;
    const width = Math.min(innerWidth - 16, Math.max(300, shown ? list.getBoundingClientRect().width - 16 : 0));
    menu.style.left = `${left}px`;
    menu.style.width = `${width}px`;
    menu.style.bottom = `${innerHeight - bottom}px`;
    menu.style.maxHeight = `${Math.max(160, bottom - 8)}px`;
  }

  function say(kind, text) {
    note.dataset.kind = kind;
    note.textContent = text;
  }

  // footSay says what became of a change the menu was closed on, under
  // the control.
  function footSay(kind, text) {
    footNote.dataset.kind = kind;
    footNote.textContent = text;
  }

  // ---------- acting ----------

  function choose(row) {
    if (!row) return;
    const { kind, label } = row.dataset;
    if (kind === 'set-status') return openForm();
    if (kind === 'snooze-custom') return openSnooze(label);
    // A row that already waits on Slack (a double click) asks nothing again.
    if ([...waiting.values()].some((w) => w.kind === kind && w.label === label)) return;
    send({ type: 'presence', kind, label, minutes: 0 }, { kind, label });
  }

  // send asks slk for a change. It waits on Slack's answer: the menu
  // closes when slk says it took, and says why when it did not.
  async function send(fields, from) {
    const id = newID();
    waiting.set(id, from);
    // In the rows, the row it came from says so; the form and the
    // snooze field say it under them.
    if (view === 'rows') drawRows();
    else say('', 'Waiting for Slack…');
    const res = await slk.post({ id, ...target(), ...fields });
    const settle = (state, reason) => {
      if (state === 'pending') return;
      waiting.delete(id);
      if (state === 'done') {
        if (!waiting.size) close();
        return;
      }
      if (menu.hidden) footSay(state, reason);
      else {
        say(state, reason);
        if (view === 'rows') drawRows();
      }
    };
    if (res?.status !== 202) settle('failed', res?.text || 'slk did not answer. Look at your status in slk, then try again.');
    else slk.track(id, settle);
  }

  // ---------- Set a status ----------

  const smiley = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M5.9 9.6c.5.7 1.2 1.1 2.1 1.1s1.6-.4 2.1-1.1M6.2 6.6h.01M9.8 6.6h.01"/></svg>';

  function openForm() {
    view = 'form';
    form = { emoji: null, clear: Number(data.querySelector('.me-clear').dataset.default) };
    say('', '');
    body.innerHTML = '<p class="me-title">Set a status</p>'
      + '<div class="me-line"><button type="button" class="me-emoji" tabindex="-1" title="Pick an emoji (Tab)" aria-label="Pick an emoji"></button>'
      + '<input type="text" class="me-text" maxlength="100" placeholder="What is your status?" aria-label="Status text" autocomplete="off" spellcheck="false"></div>'
      + '<p class="me-lab" id="me-clear-lab">Clear after</p><div class="me-clears" role="radiogroup" aria-labelledby="me-clear-lab"></div>'
      + '<div class="me-btns"><button type="button" class="btn me-cancel">Cancel</button><button type="button" class="btn main me-save">Save <kbd>↵</kbd></button></div>';
    const clears = body.querySelector('.me-clears');
    for (const c of data.querySelectorAll('.me-clear > i')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'me-choice';
      b.setAttribute('role', 'radio');
      b.dataset.i = c.dataset.i;
      b.textContent = c.textContent;
      clears.append(b);
    }
    drawForm();
    place();
    slk.cursor(body.querySelector('.me-text'));
    slk.keyline();
  }

  function drawForm() {
    const em = body.querySelector('.me-emoji');
    if (form.emoji) {
      const t = document.createElement('template');
      t.innerHTML = form.emoji.html;
      em.replaceChildren(t.content);
      em.title = `:${form.emoji.name}: (Tab picks another)`;
    } else {
      em.innerHTML = smiley;
      em.title = 'Pick an emoji (Tab)';
    }
    for (const b of body.querySelectorAll('.me-choice')) b.setAttribute('aria-checked', String(Number(b.dataset.i) === form.clear));
  }

  function moveClear(d) {
    const n = body.querySelectorAll('.me-choice').length;
    form.clear = Math.max(0, Math.min(n - 1, form.clear + d));
    drawForm();
  }

  function pickEmoji() {
    const text = body.querySelector('.me-text');
    slk.pickEmoji?.({
      anchor: body.querySelector('.me-emoji'),
      ask: (id) => slk.post({ type: 'status-emoji-list', id, ...target() }),
      pick: (e) => {
        if (!form) return;
        form.emoji = { name: e.react, html: e.html };
        drawForm();
      },
      closed: () => !menu.hidden && text?.isConnected && slk.cursor(text),
    });
  }

  function save() {
    const text = body.querySelector('.me-text').value;
    send({ type: 'set-status', text, emoji: form.emoji?.name || '', clear: form.clear }, { kind: 'set-status', label: '' });
  }

  // ---------- Snooze for a number of minutes ----------

  function openSnooze(label) {
    view = 'snooze';
    say('', '');
    body.innerHTML = '<p class="me-title">Snooze for how many minutes?</p>'
      + '<div class="me-line"><input type="text" class="me-mins" inputmode="numeric" maxlength="6" placeholder="Minutes" aria-label="Minutes" autocomplete="off"></div>'
      + '<div class="me-btns"><button type="button" class="btn me-cancel">Cancel</button><button type="button" class="btn main me-save">Snooze <kbd>↵</kbd></button></div>';
    body.dataset.label = label;
    place();
    slk.cursor(body.querySelector('.me-mins'));
    slk.keyline();
  }

  function snooze() {
    const mins = body.querySelector('.me-mins').value;
    send({ type: 'presence', kind: 'snooze-custom', label: body.dataset.label, minutes: Number(mins) || 0 }, { kind: 'snooze-custom', label: body.dataset.label });
  }

  // ---------- events ----------

  body.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('.me-row')) return choose(t.closest('.me-row'));
    if (t.closest('.me-cancel')) return close();
    if (t.closest('.me-save')) return view === 'form' ? save() : snooze();
    if (t.closest('.me-emoji')) return pickEmoji();
    const c = t.closest('.me-choice');
    if (c) {
      form.clear = Number(c.dataset.i);
      drawForm();
      slk.cursor(body.querySelector('.me-text'));
    }
  });
  body.addEventListener('mouseover', (e) => {
    const r = e.target.closest('.me-row');
    if (r && slk.pointerMoved()) kb.set(r);
  });
  // Only digits go into the minutes, as slk's field takes only digits.
  body.addEventListener('input', (e) => {
    if (e.target.matches('.me-mins')) e.target.value = e.target.value.replace(/\D/g, '');
  });
  // The fields' keys, as slk's dialog and snooze field have them.
  body.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + e.key;
    const keys = e.target.matches('.me-text') ? {
      Enter: save,
      Escape: close,
      Tab: pickEmoji,
      ArrowUp: () => moveClear(-1),
      ArrowDown: () => moveClear(1),
      'Ctrl+p': () => moveClear(-1),
      'Ctrl+n': () => moveClear(1),
    } : e.target.matches('.me-mins') ? { Enter: snooze, Escape: close } : {};
    const fn = !e.shiftKey && keys[k];
    if (!fn) return;
    e.preventDefault();
    e.stopPropagation();
    fn();
  });
  addEventListener('resize', () => requestAnimationFrame(() => menu.hidden || place()));

  // The menu's keys, ahead of every other while it is open. In the rows
  // any other key closes it and does nothing else; in the form or the
  // snooze field, a key while the cursor is out of the field puts it
  // back, and Esc closes.
  const layer = slk.layer({ name: 'presence', row: () => kb.el(), label: 'the presence menu', rank: slk.rank.menu, open: () => !menu.hidden, el: () => menu, repeats: ['j', 'k'], close: () => close() });
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey) return;
    if (e.key === 'Tab') return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + e.key;
    if (view !== 'rows') {
      if (menu.contains(document.activeElement) && (inField() || (e.key === 'Enter' || e.key === ' '))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') close();
      else slk.cursor(body.querySelector('input'));
      slk.keyline();
      return;
    }
    if (inField()) return;
    const step = (d) => () => slk.ownScroll(kb.move(d), (m) => m.scrollIntoView({ block: 'nearest' }));
    const keys = {
      ArrowDown: step(1), j: step(1), 'Ctrl+n': step(1),
      ArrowUp: step(-1), k: step(-1), 'Ctrl+p': step(-1),
      Enter: () => choose(kb.el()),
    };
    const fn = (!e.altKey && keys[k]) || close;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
    slk.keyline();
  }, true);

  // Ctrl+S opens it from anywhere, as in slk, and closes it again; in a
  // message box too, where slk's Insert mode takes it only with
  // stay_in_insert_after_send on and the box empty.
  slk.key('Ctrl+S', () => (menu.hidden ? open() : close()), { label: 'Your status and presence', group: "slk's commands" });
  for (const api of slk.boxes) {
    api.area.addEventListener('keydown', (e) => {
      if (e.isComposing || keyName(e) !== 'Ctrl+S' || e.metaKey || e.altKey || !data) return;
      e.preventDefault(); // the browser's Save
      e.stopPropagation();
      // The menu opens before the box lets go of the cursor: in between,
      // his keys would be in the column, with no layer over it.
      open();
      backTo = api.area;
      api.area.blur();
    });
  }

  layer.mode = slk.mode({
    active: () => !menu.hidden,
    hints: () => (view === 'form' ? [
      { keys: ['↵'], label: 'Save', run: save },
      { keys: ['Tab'], label: 'Emoji', run: pickEmoji },
      { keys: ['↑', '↓'], label: 'Clear after' },
      { keys: ['Esc'], label: 'Close', run: close },
    ] : view === 'snooze' ? [
      { keys: ['↵'], label: 'Snooze', run: snooze },
      { keys: ['Esc'], label: 'Close', run: close },
    ] : [
      { keys: ['↑', '↓'], label: 'Move' },
      { keys: ['↵'], label: 'Choose', run: () => choose(kb.el()) },
      { keys: ['Esc'], label: 'Close', run: close },
    ]),
  });
})();
