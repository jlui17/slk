// Forward: F on the selected message, or Forward in its More menu
// (more.js), opens the page's own picker of the conversations slk's F
// offers (the ones the user is in), ranked by slk's channel finder as F
// ranks them, in Jump's look. Enter or a click on one asks, naming it,
// since Slack posts a forward at once and cannot take it back: Enter or y
// forwards, Esc or n goes back to the list. slk forwards through its own
// call for F; its finder never opens and its mode never moves. The
// message says where the forward stands.
//
// The picker names its message, and closes once that message is no
// longer the target (target.js): it left the page, or the screen.
//
// Its shade is Jump's look under a class of its own, so nothing that
// finds Jump's finds it. It loads before look.js, which counts it as
// covering the columns. Its names stay inside this function: every feature's script
// shares the page's global scope.
(() => {
  // tell puts words under msg; a passing one goes after a while, unless
  // something else was said there since.
  function tell(msg, kind, text, passing = false) {
    const n = note(msg.id, kind, text);
    if (passing) {
      setTimeout(() => {
        if (notes.get(msg.id) !== n) return;
        notes.delete(msg.id);
        redraw();
      }, 4000);
    }
  }

  const shade = document.createElement('div');
  shade.className = 'forward-shade';
  shade.hidden = true;
  shade.innerHTML = '<div class="jump-panel" role="dialog" aria-modal="true" aria-label="Forward this message">'
    + '<div class="lab forward-what">Forward this message</div><p class="target-of"></p>'
    + '<label class="field"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 3.5 13 7l-3.5 3.5"/><path d="M13 7H7a4 4 0 0 0-4 4v1.5"/></svg>'
    + '<input type="text" placeholder="Forward to a channel or a person" aria-label="Forward to a channel or a person" autocomplete="off" spellcheck="false"></label>'
    + '<div class="jump-rows" role="listbox"></div>'
    + '<p class="note jump-note" role="status"></p></div>';
  document.body.append(shade);
  const panel = shade.querySelector('.jump-panel');
  const input = shade.querySelector('input');
  const rowsEl = shade.querySelector('.jump-rows');
  // The question before a forward, put in the picker over its note.
  const askEl = document.createElement('div');
  askEl.className = 'notice forward-ask';
  askEl.setAttribute('role', 'alertdialog');
  askEl.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2z"/><path d="M8 6.6v2.9M8 11.3h.01"/></svg>'
    + '<span class="txt"><b>Forward to <span class="to"></span>?</b> It posts there at once and cannot be undone.</span>'
    + '<span class="do"><button type="button" class="btn main yes">Forward <kbd>↵</kbd></button>'
    + '<button type="button" class="btn no">Back <kbd>Esc</kbd></button></span>';
  const yes = askEl.querySelector('.yes');
  const no = askEl.querySelector('.no');
  const noteEl = shade.querySelector('.jump-note');

  const layer = slk.layer({ name: 'forward', row: () => kb.el(), label: 'the forward picker', rank: slk.rank.panel, open: () => !!at, el: () => panel, target: () => at?.msg, close: () => shut() });

  // at is the open picker: the message, the rows slk ranked for what is
  // typed and the keyboard's row. null when closed.
  let at = null;
  const results = slk.results(input, undefined, { row: () => kb.el() });

  function open(msg) {
    if (at) return;
    at = { msg, rows: [], q: null, said: 'Loading…' };
    slk.layerOf(panel, msg);
    shade.querySelector('.target-of').textContent = slk.target.label(msg);
    input.value = '';
    say('', '');
    shade.hidden = false;
    draw();
    slk.placeLayer(layer);
    slk.cursor(input);
    slk.keyline();
    list();
    search();
  }

  function shut() {
    if (!at) return;
    at = null;
    slk.layerOf(panel, null);
    results.reset();
    shade.hidden = true;
    if (shade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }

  function say(kind, text) {
    noteEl.dataset.kind = kind;
    noteEl.textContent = text;
  }

  // list has slk take its finder's list as it stands, as F does each
  // time it opens the finder.
  async function list() {
    const id = newID();
    const res = await slk.post({ type: 'forward-list', id, ...slk.target(at.msg) });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (at && (state === 'refused' || state === 'failed')) say(state, reason);
      });
    } else if (at) {
      say('failed', res?.text || 'slk did not answer. Press Esc and try again.');
    }
  }

  slk.part('forward', (html) => {
    if (!at) return;
    if (html.firstElementChild) search();
    else list();
  });

  async function search() {
    const ask = results.ask();
    const q = ask.text;
    let got = null;
    try {
      const res = await fetch(`forward?q=${encodeURIComponent(q)}`, { cache: 'no-store' });
      if (res.ok) got = await res.json();
    } catch {}
    if (!ask.fresh() || !at || !got) return;
    // New text, or the first answer with rows, starts at the first row;
    // slk's list moving keeps the row.
    const again = q === at.q && at.rows.length > 0;
    at.q = q;
    at.rows = got.rows;
    at.said = q ? 'Nothing matches. Slack forwards only to conversations you are in.' : 'slk has no conversations to offer yet.';
    draw();
    if (!again) kb.set(rowsEl.querySelector('.jump-row'), ask.since);
    mark();
    ask.show();
  }

  function draw() {
    rowsEl.replaceChildren();
    if (!at.rows.length) {
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = at.said;
      rowsEl.append(p);
      return;
    }
    at.rows.forEach((r, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = `jump-row${r.unread ? ' unread' : ''}`;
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
  }

  // kb is the keyboard's row, kept by its conversation (page.js).
  const kb = slk.rows('forward', () => [...rowsEl.querySelectorAll('.jump-row')], (b) => b.dataset.id);

  function mark() {
    slk.ownScroll(kb.mark(), (m) => m.scrollIntoView({ block: 'nearest' }));
  }

  function move(d) {
    if (!at) return;
    kb.move(d);
    mark();
  }

  // choose asks about the keyboard's row (or row i): Enter or y forwards,
  // Esc, n or any other key goes back to the list. It holds while the
  // picker is open and its message is the selected one, shown (slk.ask).
  const ask = slk.ask.kind('forward-ask', { over: layer });
  function choose(i = kb.el()?.dataset.i) {
    const r = results.ready() && at?.rows[i];
    if (!r) return;
    askEl.querySelector('.to').textContent = r.name;
    const target = `forward ${at.msg.place} ${at.msg.id} ${r.id}`;
    const asked = ask({
      msg: at.msg, el: askEl, focus: yes, target,
      put: (el) => {
        panel.insertBefore(el, noteEl);
        return panel;
      },
      answers: [{ key: 'y', label: 'Forward', button: yes, sends: 'forward', run: () => go(r) }],
      dismiss: { label: 'Back', button: no, run: () => slk.cursor(input) },
    });
    if (!asked && slk.ask.waiting(target)) say('refused', `slk is still forwarding this message to ${r.name}. Forward it there again once that one is done.`);
    else if (!asked) say('refused', 'That message is not on screen now, so it cannot be forwarded. Press Esc.');
  }

  // go forwards to r: the picker closes, and the message says where the
  // forward stands.
  async function go(r) {
    if (!at) return;
    const msg = at.msg;
    shut();
    tell(msg, 'busy', `Forwarding to ${r.name}…`);
    const id = newID();
    const res = await slk.post({ type: 'forward', id, ...slk.target(msg), to: r.id });
    if (res?.status !== 202) {
      tell(msg, 'failed', res?.text || `slk did not answer, so the message may not be forwarded. Look in ${r.name} before you forward it again.`);
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'done') tell(msg, 'done', `Forwarded to ${r.name}`, true);
      else if (state !== 'pending') tell(msg, state, reason);
    });
  }

  input.addEventListener('input', () => {
    slk.ask.end('forward-ask');
    search();
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + e.key;
    const act = {
      ArrowDown: () => move(1), 'Ctrl+n': () => move(1),
      ArrowUp: () => move(-1), 'Ctrl+p': () => move(-1),
      Enter: choose,
      Escape: shut,
    }[k];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  });
  shade.addEventListener('mousedown', (e) => {
    if (e.target !== input && !e.target.closest('.forward-ask')) e.preventDefault();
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
    if (b) choose(Number(b.dataset.i));
  });

  slk.keepField(layer, panel, input, shut);
  layer.mode = slk.mode({
    active: () => !!at,
    hints: () => [{ keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Choose', run: () => choose() }, { keys: ['Esc'], label: 'Close', run: shut }],
  });

  slk.forward = { open };
})();
