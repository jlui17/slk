// The message shortcuts: `.` on the selected message, or Message
// shortcuts in its More menu, lists the workspace's message shortcuts
// as slk's terminal `.` does, in a panel over the page, and a pick runs
// one on the message through slk. slk loads the list once per workspace
// and draws it in the shortcuts part. While the app answers the panel
// says so; the app's form, if it opens one, opens on the page over
// everything (forms.js) and the panel goes. A run slk refuses, or one
// that fails or opens no form in time, says why at the panel's foot.
//
// The arrows (or j and k) move, Enter or a click runs the shortcut, Esc
// or a click outside closes the panel. No key reaches anything under it.
// The panel names its message, and closes once it is no longer the
// target (target.js).
// A form that comes after Esc still opens, as in Slack.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const usable = (msg) => !!msg && !msg.pending;

  const shade = document.createElement('div');
  shade.className = 'app-shade sc-shade';
  shade.hidden = true;
  const panel = document.createElement('div');
  panel.className = 'form-panel sc-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'sc-title');
  panel.tabIndex = -1;
  panel.innerHTML = '<div class="form-head"><h2 class="form-title" id="sc-title">Message shortcuts</h2></div><p class="target-of"></p>'
    + '<div class="sc-list" role="menu" aria-labelledby="sc-title"></div><p class="note form-note" role="status"></p>';
  const list = panel.querySelector('.sc-list');
  const noteEl = panel.querySelector('.form-note');
  shade.append(panel);
  document.body.append(shade);

  // at is the open panel: { msg, listed (its rows have come), run (the
  // action id of the run on its way) }, or null.
  let at = null;
  // part is the shortcuts part as slk last drew it.
  let part = null;

  function say(kind, text) {
    noteEl.dataset.kind = kind;
    noteEl.textContent = text;
  }

  const rows = () => [...list.querySelectorAll('.sc-row')];
  // kb is the keyboard's row, kept by its app and shortcut (page.js).
  const kb = slk.rows('shortcuts', rows, (b) => `${b.dataset.app} ${b.dataset.action}`, { wrap: true });

  function draw() {
    const d = part?.firstElementChild;
    // A row slk did not change keeps its element (slk.keyed), by the name
    // the keyboard keeps it by.
    if (d && d.dataset.team === slk.target(at.msg).team) slk.keyed(list, [...d.cloneNode(true).children], (el) => (el.matches('.sc-row') ? `${el.dataset.app} ${el.dataset.action}` : ''));
    else list.replaceChildren(Object.assign(document.createElement('p'), { className: 'sc-none', textContent: 'Loading shortcuts…' }));
    // The keyboard starts on the first row once the rows come.
    if (!at.listed && rows().length) {
      at.listed = true;
      kb.set(null); // a list just opened starts afresh
      kb.set(rows()[0]);
    }
    mark();
  }

  function mark() {
    const el = kb.mark();
    for (const b of rows()) b.setAttribute('aria-current', String(b === el));
    slk.ownScroll(el, (e) => e.scrollIntoView({ block: 'nearest' }));
  }

  slk.part('shortcuts', (html) => {
    part = html;
    if (at) draw();
  });

  async function open(msg) {
    if (!usable(msg)) return;
    at = { msg, listed: false, run: '' };
    slk.layerOf(panel, msg);
    kb.set(null);
    panel.querySelector('.target-of').textContent = slk.target.label(msg);
    say('', '');
    draw();
    shade.hidden = false;
    slk.placeLayer(layer);
    slk.cursor(panel, null, { scroll: false });
    slk.keyline();
    const id = newID();
    const res = await slk.post({ type: 'shortcut-list', id, ...slk.target(msg) });
    if (!at || at.msg !== msg) return;
    if (res?.status !== 202) return say('failed', res?.text || 'slk did not answer. Try again.');
    slk.track(id, (state, reason) => {
      if ((state === 'refused' || state === 'failed') && at?.msg === msg) say(state, reason);
    });
  }

  function close() {
    at = null;
    slk.layerOf(panel, null);
    shade.hidden = true;
    list.replaceChildren();
    say('', '');
    if (shade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }

  // run runs the row b's shortcut on the panel's message.
  async function run(b) {
    if (!at || at.run || !b) return;
    const msg = at.msg;
    const id = newID();
    at.run = id;
    say('', `Waiting for ${b.dataset.appName}…`);
    const res = await slk.post({ type: 'shortcut-run', id, ...slk.target(msg), app: b.dataset.app, action: b.dataset.action });
    if (at?.run !== id) return;
    if (res?.status !== 202) {
      at.run = '';
      return say('failed', res?.text || 'slk did not answer, so the shortcut may not have run. Look for the app\'s answer before you run it again.');
    }
    slk.track(id, (state, reason) => {
      if (state === 'pending' || at?.run !== id) return;
      if (state === 'done') return close();
      at.run = '';
      say(state, reason);
    });
  }

  list.addEventListener('click', (e) => run(e.target.closest('.sc-row')));
  list.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.sc-row');
    if (b && at && slk.pointerMoved()) {
      kb.set(b);
      mark();
    }
  });

  // The panel takes every key while it is on top.
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const step = e.ctrlKey || e.altKey || e.metaKey ? undefined : { ArrowDown: 1, j: 1, Tab: e.shiftKey ? -1 : 1, ArrowUp: -1, k: -1 }[e.key];
    if (e.key === 'Escape') close();
    else if (step !== undefined && !at.run) {
      kb.move(step);
      mark();
    } else if (e.key === 'Enter') run(kb.el());
  }, true);

  const layer = slk.layer({ name: 'shortcuts', row: () => kb.el(), label: 'the shortcuts menu', rank: slk.rank.panel, open: () => !!at, el: () => panel, repeats: ['j', 'k'], target: () => at?.msg, close });
  layer.mode = slk.mode({
    active: () => !!at,
    hints: () => [
      ...(rows().length && !at.run ? [{ keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Run', run: () => run(kb.el()) }] : []),
      { keys: ['Esc'], label: 'Close', run: close },
    ],
  });

  const applies = () => usable(slk.target.message()) && !slk.list?.active();
  slk.key(['.'], () => applies() && open(slk.target.message()), { label: 'Open message shortcuts…', group: 'On the selected message', applies });

  slk.shortcuts = { open };
})();
