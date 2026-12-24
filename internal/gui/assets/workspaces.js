// Switching workspace. With slk signed in to more than one, the
// workspace's name at the top of the list is a button: a dot beside it
// says another workspace has unread messages, and a click opens a small
// menu of the workspaces slk is signed in to, as slk's rail lists them,
// each with its unread dot and its number. 1 to 9 switch to the
// workspace of that number, as in slk, from anywhere on the page; in the
// menu ↑ ↓ (or j k) and Enter, or a click, switch too, and Esc closes
// it. slk switches through its own switch, and the page follows slk to
// the other workspace. With one workspace nothing of this shows.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  let rows = null; // the workspaces part's .wss, or null with one workspace

  const menu = document.createElement('div');
  menu.className = 'ws-menu';
  menu.tabIndex = -1; // the cursor's place in it, as in More's
  menu.hidden = true;
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-label', 'Switch workspace');
  menu.innerHTML = '<div class="ws-rows" role="listbox"></div><p class="note ws-note" role="status"></p>';
  document.body.append(menu);
  const menuRows = menu.querySelector('.ws-rows');
  const menuNote = menu.querySelector('.ws-note');
  // kb is the keyboard's row in the menu, kept by its workspace (page.js).
  const kb = slk.rows('workspaces', () => [...menuRows.children], (r) => r.dataset.team, { wrap: true });

  // workspaceName names workspace team as slk's rail does, or ''.
  slk.workspaceName = (team) => rows?.querySelector(`.wsrow[data-team="${CSS.escape(team)}"] .nm`)?.textContent || '';

  slk.part('workspaces', (html) => {
    rows = html.firstElementChild;
    if (!rows) close();
    else if (!menu.hidden) drawMenu();
  });

  const pickHTML = '<span class="ws-nm"></span><span class="dot" role="img" aria-label="Another workspace has unread messages"></span>'
    + '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6 3.5 3.5L11.5 6"/></svg>';

  // The list's header keeps its element while slk draws it the same
  // (slk.keyed): put the button in it, and with one workspace take it out
  // again, after every batch.
  slk.marks.push({
    clear() {},
    apply() {
      const ws = document.querySelector('#list .ls > .ws');
      if (!ws) return;
      let pick = ws.querySelector(':scope > .ws-pick');
      if (!rows) {
        pick?.replaceWith(pick.querySelector('.ws-nm').textContent);
        return;
      }
      if (!pick) {
        pick = document.createElement('button');
        pick.type = 'button';
        pick.tabIndex = -1;
        pick.className = 'ws-pick';
        pick.setAttribute('aria-haspopup', 'dialog');
        pick.innerHTML = pickHTML;
        pick.querySelector('.ws-nm').textContent = ws.textContent;
        ws.replaceChildren(pick);
        pick.addEventListener('click', (e) => {
          e.stopPropagation();
          if (menu.hidden) open();
          else close();
        });
      }
      pick.classList.toggle('unread', !!rows.querySelector('.wsrow.unread'));
      pick.setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) place();
    },
  });

  function open() {
    if (!rows) return;
    menu.hidden = false;
    say('', '');
    drawMenu();
    kb.set(menuRows.querySelector('[aria-current]') || menuRows.firstElementChild);
    slk.keyline();
  }

  function close() {
    if (menu.hidden) return;
    menu.hidden = true;
    document.querySelector('#list .ws-pick')?.setAttribute('aria-expanded', 'false');
    slk.keyline();
  }

  // place puts the menu under the workspace's name, inside the list.
  function place() {
    const ws = document.querySelector('#list .ls > .ws');
    if (!ws || !ws.getClientRects().length) return close();
    const r = ws.getBoundingClientRect();
    const list = document.getElementById('list').getBoundingClientRect();
    menu.style.top = `${r.bottom}px`;
    menu.style.left = `${list.left + 8}px`;
    menu.style.width = `${Math.max(200, list.width - 16)}px`;
  }

  // A row slk did not change keeps its element (slk.keyed), by its
  // workspace.
  function drawMenu() {
    slk.keyed(menuRows, [...rows.children].map((r) => r.cloneNode(true)), (el) => el.dataset.team || '');
    kb.mark();
    place();
  }

  function say(kind, text) {
    menuNote.dataset.kind = kind;
    menuNote.textContent = text;
  }

  // switchTo asks slk to switch to the workspace of row r. slk refusing,
  // or not switching, says why in the menu when it is open, else under
  // the column's header.
  async function switchTo(team) {
    const id = newID();
    const from = rows?.querySelector('[aria-current]')?.dataset.team || '';
    const tell = (kind, text) => (menu.hidden ? slk.sayMove?.(text, kind) : say(kind, text));
    say('', '');
    const res = await slk.post({ type: 'switch-workspace', id, team: from, channel: '', thread: '', message: '', to: team });
    if (res?.status !== 202) {
      tell('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'done') close();
      else if (state === 'refused' || state === 'failed') tell(state, reason);
      else if (!menu.hidden) say('', 'Switching…');
    });
  }

  const byKey = (k) => rows?.querySelector(`.wsrow[data-key="${k}"]`)?.dataset.team;

  menuRows.addEventListener('click', (e) => {
    const r = e.target.closest('.wsrow');
    if (r) switchTo(r.dataset.team);
  });
  menuRows.addEventListener('mouseover', (e) => {
    const r = e.target.closest('.wsrow');
    if (r && slk.pointerMoved()) kb.set(r);
  });
  addEventListener('resize', () => requestAnimationFrame(() => menu.hidden || place()));

  // The menu's keys, ahead of every other while it is open. Any other key
  // closes it and does nothing else.
  const layer = slk.layer({ name: 'workspaces', row: () => kb.el(), label: 'the workspaces menu', rank: slk.rank.menu, open: () => !menu.hidden, el: () => menu, repeats: ['j', 'k'], close: () => close() });
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey || inField()) return;
    if (e.key === 'Tab') return;
    const keys = {
      ArrowDown: () => kb.move(1),
      j: () => kb.move(1),
      ArrowUp: () => kb.move(-1),
      k: () => kb.move(-1),
      Enter: () => kb.el() && switchTo(kb.el().dataset.team),
      Escape: close,
    };
    const plain = !e.ctrlKey && !e.altKey;
    const fn = (plain && (keys[e.key] || (byKey(e.key) && (() => switchTo(byKey(e.key)))))) || close;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
  }, true);

  // The menu opens from the list of actions where its button shows
  // (slk.runnable).
  slk.more((place) => (place === 'everywhere' && rows && document.querySelector('#list .ws-pick')?.getClientRects().length ? [{ label: 'Switch workspace…', run: open }] : []));

  // 1 to 9 switch from anywhere, as in slk; listed in All keys only with
  // more than one workspace.
  for (let i = 1; i <= 9; i++) {
    slk.key(String(i), () => {
      const team = byKey(i);
      if (team) switchTo(team);
    });
  }
  layer.mode = slk.mode({
    group: 'Move',
    active: () => !menu.hidden,
    hints: () => [
      { keys: ['↑', '↓'], label: 'Move' },
      { keys: ['↵'], label: 'Switch', run: () => kb.el() && switchTo(kb.el().dataset.team) },
      { keys: ['Esc'], label: 'Close', run: close },
    ],
    all: () => (rows ? [{ keys: ['1', '…', '9'], label: 'Switch workspace' }] : []),
  });
})();
