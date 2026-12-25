// slk's own commands, on the two headers: a star beside the
// conversation's name, as in Slack, and a small menu (⋯) at each header's
// right with what slk's terminal does by a command or a key: in a herdr
// pane, track the thread as the agent's (:agent) and name the tab from
// it (:retitle); save it as a file (S), copy the huddle link (H), hide a person's messages
// (:suppress) and see who is hidden (:suppressed), and reload slk's
// connections (Ctrl+R). The keys slk has work on the page too, and so
// do the commands on slk's ":" line (cmdline.js). Each item sends one
// action naming its thread or conversation, and slk runs its own code for
// it; what slk says back shows under the header.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const group = "slk's commands";
  const cols = {
    channel: { head: document.getElementById('chan-head'), stream: document.getElementById('channel') },
    thread: { head: document.getElementById('head'), stream: document.getElementById('thread') },
  };

  // cmds is the commands part: the workspace's name, the thread file slk
  // saved last, and each column's entry ({ place, where, starred, agent }).
  let cmds = { workspace: '', saved: '', savedName: '', cols: {} };
  slk.part('commands', (html) => {
    const root = html.firstElementChild;
    const d = root?.dataset || {};
    cmds = { workspace: d.workspace || '', saved: d.saved || '', savedName: d.savedName || '', cols: {} };
    for (const el of root?.children || []) {
      cmds.cols[el.dataset.col] = { place: el.dataset.place, where: el.dataset.where, starred: 'starred' in el.dataset, agent: 'agent' in el.dataset, herdr: 'herdr' in el.dataset };
    }
  });

  // hidden is slk's hidden people, once the page asked for them (null
  // before): { author, in, who, where } each.
  let hidden = null;
  slk.part('hidden', (html) => {
    hidden = [...(html.firstElementChild?.children || [])].map((el) => ({ author: el.dataset.author, in: el.dataset.channel, who: el.dataset.who, where: el.dataset.where }));
    if (menu.view === 'hidden') drawMenu();
  });

  // entry is col's commands while the column shows what they are for.
  function entry(col) {
    const e = cmds.cols[col];
    const root = cols[col].stream.firstElementChild;
    return e && root?.dataset.thread && slk.place(root) === e.place ? e : null;
  }
  const colOf = (el) => (el?.id === 'channel' ? 'channel' : 'thread');
  function target(e) {
    const [team, where] = e.place.split(' ');
    const [channel, thread] = where.split('/');
    return { team, channel, thread, message: '' };
  }

  // ---------- What slk says, under each header ----------
  // Where a command stands and why it did nothing; that it is done is
  // said in a toast (toasts.js).

  for (const c of Object.values(cols)) {
    c.note = document.createElement('p');
    c.note.className = 'note head-note cmd-note';
    c.note.setAttribute('role', 'status');
    // The thread's header already has the close button's note under it.
    (c.head.nextElementSibling?.classList.contains('head-note') ? c.head.nextElementSibling : c.head).after(c.note);
  }
  function tell(col, text, kind, link) {
    const n = cols[col].note;
    n.replaceChildren(text);
    n.dataset.kind = kind;
    if (link) {
      const a = document.createElement('a');
      a.href = link.href;
      a.download = link.name;
      a.textContent = link.text;
      n.append(' ', a);
    }
    clearTimeout(n.timer);
    if (text) n.timer = setTimeout(() => n.replaceChildren(), link ? 30000 : 6000);
  }

  // send posts one action for col and says how it ends: settled(state,
  // reason) may say it otherwise.
  async function send(col, action, settled) {
    tell(col, '', '');
    const id = newID();
    const res = await slk.post({ id, ...action });
    const end = settled || ((state, reason) => reason && (state === 'done' ? slk.toast(reason, 'done') : tell(col, reason, state)));
    if (res?.status === 202) {
      slk.track(id, (state, reason, copied) => state !== 'pending' && end(state, reason, copied));
      return;
    }
    end('failed', res?.text || 'slk did not answer. Try it in slk.');
  }

  // shown is the column's entry as the control he pressed showed it: a
  // menu row's is the entry items() drew it from, which slk may have
  // changed since (an open menu is not drawn again).
  function command(col, name, shown = entry(col)) {
    const e = entry(col);
    if (!e) return;
    const t = name === 'reload' ? { team: target(e).team, channel: '', thread: '', message: '' } : target(e);
    let settled;
    if (name === 'save-thread') {
      tell(col, 'Saving the thread…', 'info');
      settled = (state, reason) => {
        if (state !== 'done') return tell(col, reason, state);
        savedFor = col; // the commands part names the file; the marks below say it
      };
    }
    // huddle: slk gives the link it copied, for the browser's clipboard;
    // the write starts here, in his press, and waits for it (copy.js).
    if (name === 'huddle') {
      const text = Promise.withResolvers();
      const written = slk.copy(text.promise);
      settled = async (state, reason, copied) => {
        if (state !== 'done') {
          text.reject();
          return tell(col, reason, state);
        }
        text.resolve(copied);
        const why = await written;
        if (why) tell(col, `Not copied: the browser refused (${why}). It is in the key line below to copy by hand.`, 'refused');
        else slk.toast(reason, 'done');
      };
    }
    // :agent is a toggle: it says which way the menu showed it, and slk
    // refuses it when the mark has moved since.
    send(col, { type: 'command', ...t, name, ...(name === 'agent' ? { marked: !!shown.agent } : {}) }, settled);
  }
  let savedFor = '';

  // star asks for the state the control he pressed promised: the other
  // one than it showed.
  function star(col, shown = entry(col)) {
    const e = entry(col);
    if (e) send(col, { type: 'star', ...target(e), starred: !shown.starred });
  }

  // ---------- The star and the menu button on each header ----------

  const starBtn = document.createElement('button');
  starBtn.type = 'button';
  starBtn.className = 'cmd-btn cmd-star cmd-ctl';
  starBtn.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.9 1.8 3.8 4.1.5-3 2.9.8 4.1L8 11.2l-3.7 2 .8-4.1-3-2.9 4.1-.5z"/></svg>';
  starBtn.addEventListener('click', () => star('channel'));

  const menuBtns = {};
  for (const col of Object.keys(cols)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmd-btn cmd-more cmd-ctl';
    b.title = "slk's commands";
    b.setAttribute('aria-label', "slk's commands");
    b.setAttribute('aria-haspopup', 'menu');
    b.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.2" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.8" cy="8" r="1.2"/></svg>';
    b.addEventListener('click', () => (menu.col === col && !menu.el.hidden ? closeMenu() : openMenu(col, 'commands')));
    menuBtns[col] = b;
  }

  // A redraw of the marks leaves the star and ⋯ where they are: clear
  // takes neither out, and apply moves one only when it is not in its
  // place (slk drew the header again) or its header has none. A press or
  // a Space that a commit of slk's spans is then still on the button it
  // began on, and the browser gives it its click. Each says the place it
  // acts on (data-for, as the pinned thread's controls do): the button
  // for another conversation or thread is another control (slk.identity),
  // though it is the same element in the same spot.
  slk.marks.push({
    clear() {},
    apply() {
      for (const col of Object.keys(cols)) {
        const e = entry(col);
        const inner = e ? cols[col].head.firstElementChild : null;
        if (col === 'channel') {
          const chan = inner?.querySelector(':scope > .chan');
          if (!chan) starBtn.remove();
          else {
            if (starBtn.dataset.for !== e.place) starBtn.dataset.for = e.place;
            if (starBtn.getAttribute('aria-pressed') !== String(e.starred)) {
              starBtn.setAttribute('aria-pressed', String(e.starred));
              starBtn.title = e.starred ? 'Starred. Click to unstar' : 'Star this conversation';
              starBtn.setAttribute('aria-label', e.starred ? 'Starred' : 'Star this conversation');
            }
            if (chan.nextElementSibling !== starBtn) chan.after(starBtn);
          }
        }
        const b = menuBtns[col];
        const x = inner?.querySelector(':scope > .x') || null;
        if (!inner) b.remove();
        else {
          if (b.dataset.for !== e.place) b.dataset.for = e.place;
          if (b.parentElement !== inner || b.nextElementSibling !== x) inner.insertBefore(b, x);
        }
      }
      if (savedFor && cmds.saved) {
        tell(savedFor, `Saved ${cmds.savedName}.`, 'info', { href: `saved/${cmds.saved}`, name: cmds.savedName, text: 'Download' });
        savedFor = '';
      }
      // The menu is for the place it opened on: when slk shows another
      // thread or conversation in its column, or a view over it, it
      // closes with that place.
      if (!menu.el.hidden && entry(menu.col)?.place !== menu.place) closeMenu();
      else if (!menu.el.hidden) place();
    },
  });

  // ---------- The menu ----------

  const menu = { el: document.createElement('div'), col: '', place: '', view: '', items: [] };
  menu.el.className = 'cmd-menu';
  menu.el.tabIndex = -1; // the cursor's place in it, as in More's
  menu.el.setAttribute('role', 'menu');
  menu.el.hidden = true;
  document.body.append(menu.el);

  // author is who wrote msg, as its run shows the name.
  function author(msg) {
    for (let el = msg.el; el; el = el.previousElementSibling) {
      const n = el.matches('article.msg') && el.querySelector(':scope > .main > .who > .name');
      if (n) return n.textContent;
    }
    return 'this person';
  }

  // items is what col's menu offers now, in its order.
  function items(col) {
    const e = entry(col);
    const out = [];
    if (col === 'channel') out.push({ label: e.starred ? 'Unstar this conversation' : 'Star this conversation', run: () => star(col, e) });
    if (col === 'thread') {
      // With slk in no herdr pane (slk gui) these two could only refuse:
      // the menu leaves them out, and typed (cmdline.js) they still go to
      // slk, which says why.
      out.push({ label: e.agent ? 'Unmark agent thread' : 'Mark as agent thread', said: ':agent', unlisted: !e.herdr, run: () => command(col, 'agent', e) });
      out.push({ label: 'Name tab from this thread', said: ':retitle', unlisted: !e.herdr, run: () => command(col, 'retitle') });
      out.push({ label: 'Save thread as a file', key: 'S', run: () => command(col, 'save-thread') });
    }
    out.push({ label: 'Copy the huddle link', key: 'H', run: () => command(col, 'huddle') });
    const msg = slk.col === cols[col].stream ? slk.target.message() : null;
    if (msg && !msg.own && !msg.pending) out.push({ label: `Hide ${author(msg)}'s messages…`, said: ':suppress', run: () => askHide(col, msg) });
    else out.push({ label: msg?.own ? "You can't hide your own messages" : 'Select a message to hide its author', said: ':suppress', off: true });
    out.push({ label: 'Show hidden people…', said: ':suppressed', keep: true, run: () => openMenu(col, 'hidden') });
    if (slk.marksList) out.push({ label: 'Show marks…', said: ':marks', run: () => slk.marksList.open() });
    for (const rows of slk.headerRows || []) out.push(...rows(col)); // other scripts' rows (pins.js)
    out.push({ label: 'Reload connections', key: 'Ctrl+R', run: () => command(col, 'reload') });
    return out;
  }

  function openMenu(col, view) {
    if (!entry(col)) return;
    menu.col = col;
    menu.place = entry(col).place;
    menu.view = view;
    if (view === 'hidden') {
      hidden = null;
      send(col, { type: 'hidden-list', ...target(entry(col)), channel: '', thread: '' });
    }
    drawMenu();
    kb.set(null); // a menu just opened starts afresh
    kb.set(menu.el.querySelector('.cmd-item'));
    menu.el.hidden = false;
    place();
    slk.keyline();
  }
  function closeMenu() {
    menu.el.hidden = true;
    menu.view = '';
    slk.keyline();
  }
  // place puts the menu under its button, its right edge at the button's,
  // and closes it when the page no longer shows the button (a narrower
  // window hid its column).
  function place() {
    if (!menuBtns[menu.col].getClientRects().length) return closeMenu();
    const r = menuBtns[menu.col].getBoundingClientRect();
    menu.el.style.top = `${r.bottom + 6}px`;
    menu.el.style.left = `${Math.max(8, r.right - menu.el.offsetWidth)}px`;
  }

  function drawMenu() {
    const rows = [];
    if (menu.view === 'commands') {
      menu.items = items(menu.col);
      for (const [i, it] of menu.items.entries()) {
        if (it.unlisted) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cmd-item';
        b.dataset.i = i;
        b.dataset.k = it.said || it.key || it.label;
        b.setAttribute('role', 'menuitem');
        b.disabled = !!it.off;
        const label = document.createElement('span');
        label.textContent = it.label;
        b.append(label);
        if (it.key) b.insertAdjacentHTML('beforeend', '<kbd></kbd>');
        else if (it.said) b.insertAdjacentHTML('beforeend', '<span class="said"></span>');
        if (b.lastElementChild !== label) b.lastElementChild.textContent = it.key || it.said;
        b.addEventListener('click', () => runItem(it));
        rows.push(b);
      }
      if (menu.col === 'thread' && cmds.saved) {
        const a = document.createElement('a');
        a.className = 'cmd-item';
        a.dataset.k = 'download';
        a.href = `saved/${cmds.saved}`;
        a.download = cmds.savedName;
        a.textContent = `Download ${cmds.savedName}`;
        rows.push(a);
      }
    } else {
      menu.items = (hidden || []).map((h) => ({ label: `${h.who}, ${h.where}`, rule: h }));
      const h = document.createElement('p');
      h.className = 'cmd-title';
      h.textContent = 'Hidden people';
      rows.push(h);
      if (!hidden) rows.push(Object.assign(document.createElement('p'), { className: 'cmd-empty', textContent: 'Asking slk…' }));
      else if (!hidden.length) rows.push(Object.assign(document.createElement('p'), { className: 'cmd-empty', textContent: 'No one is hidden in this workspace.' }));
      for (const [i, it] of menu.items.entries()) {
        const row = document.createElement('div');
        row.className = 'cmd-item cmd-rule';
        row.dataset.i = i;
        row.dataset.k = `${it.rule.author} ${it.rule.in}`;
        const label = document.createElement('span');
        label.textContent = it.label;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'btn';
        rm.textContent = 'Show again';
        rm.addEventListener('click', () => unhide(it.rule));
        row.append(label, rm);
        rows.push(row);
      }
    }
    menu.el.replaceChildren(...rows);
    kb.mark();
    if (!menu.el.hidden) place();
  }
  // kb is the keyboard's row, kept by what it does (page.js).
  const kb = slk.rows('commands', () => [...menu.el.querySelectorAll('.cmd-item')], (r) => r.dataset.k);
  const atItem = () => menu.items[kb.el()?.dataset.i];

  function runItem(it) {
    if (it.off) return;
    if (!it.keep) closeMenu();
    it.run();
  }

  function unhide(rule) {
    send(menu.col, { type: 'unhide-author', ...target(entry(menu.col)), channel: '', thread: '', author: rule.author, in: rule.in });
  }

  // While the menu is open it takes the keys: ↑ ↓ (or j k) move, ↵ runs,
  // Esc closes, and an item's own key runs it.
  // Its items act on the column whose header opened it (menu.col).
  const menuLayer = slk.layer({ name: 'commands', row: () => kb.el(), label: 'the commands menu', rank: slk.rank.menu, open: () => !menu.el.hidden, el: () => menu.el, repeats: ['j', 'k'], close: () => closeMenu(), origin: () => menu.col });
  addEventListener('keydown', (e) => {
    if (slk.top() !== menuLayer || e.isComposing || e.metaKey || e.altKey || inField()) return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + (e.ctrlKey && e.key.length === 1 ? e.key.toUpperCase() : e.key);
    if (e.key === 'Tab') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const own = menu.view === 'commands' && menu.items.find((it) => it.key === k && !it.off);
    if (k === 'ArrowDown' || k === 'j') kb.move(1);
    else if (k === 'ArrowUp' || k === 'k') kb.move(-1);
    else if (k === 'Enter') {
      const it = atItem();
      if (menu.view === 'hidden') it && unhide(it.rule);
      else if (it) runItem(it);
      else menu.el.querySelector('a.cmd-item.at')?.click();
    } else if (menu.view === 'hidden' && (k === 'Backspace' || k === 'Delete')) {
      const it = atItem();
      if (it) unhide(it.rule);
    } else if (own) runItem(own);
    else if (k === 'Escape' && menu.view === 'hidden') openMenu(menu.col, 'commands');
    else closeMenu();
  }, true);
  addEventListener('resize', () => requestAnimationFrame(() => menu.el.hidden || place()));

  menuLayer.mode = slk.mode({
    active: () => !menu.el.hidden,
    hints: () => (menu.view === 'hidden'
      ? [{ keys: ['↑', '↓'], label: 'Move' }, { keys: ['⌫'], label: 'Show again' }, { keys: ['Esc'], label: 'Back', run: () => openMenu(menu.col, 'commands') }]
      : [{ keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Run' }, { keys: ['Esc'], label: 'Close', run: closeMenu }]),
  });

  // ---------- Hide a person: :suppress's question, under the message ----------

  const el = document.createElement('div');
  el.className = 'notice ask-hide';
  el.setAttribute('role', 'alertdialog');
  el.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8s2.2-4.5 6-4.5S14 8 14 8s-2.2 4.5-6 4.5S2 8 2 8z"/><path d="M3 13 13 3"/></svg>'
    + '<span class="txt"></span><span class="do">'
    + '<button type="button" class="btn here"></button><button type="button" class="btn all"></button>'
    + '<button type="button" class="btn no">Cancel <kbd>Esc</kbd></button></span>';
  const here = el.querySelector('.here');
  const all = el.querySelector('.all');
  const askHideOf = slk.ask.kind('hide');

  function askHide(col, msg) {
    const e = entry(col);
    const name = author(msg);
    notes.delete(msg.id);
    redraw();
    const txt = el.querySelector('.txt');
    txt.replaceChildren();
    const b = document.createElement('b');
    b.textContent = `Hide ${name}’s messages?`;
    txt.append(b, ' slk stops showing them. Hidden people, in the ⋯ menu, shows them again.');
    here.replaceChildren(`Only ${e.where} `, Object.assign(document.createElement('kbd'), { textContent: '1' }));
    all.replaceChildren(`Everywhere in ${cmds.workspace || 'this workspace'} `, Object.assign(document.createElement('kbd'), { textContent: '2' }));
    askHideOf({
      msg, el, focus: here,
      answers: [
        { key: '1', label: 'Only here', button: here, sends: 'hide-author', run: () => hide(col, msg, false) },
        { key: '2', label: 'Everywhere', button: all, sends: 'hide-author', run: () => hide(col, msg, true) },
      ],
      dismiss: { label: 'Cancel', button: el.querySelector('.no') },
    });
  }
  function hide(col, msg, everywhere) {
    send(col, { type: 'hide-author', ...slk.target(msg), everywhere }, (state, reason) => {
      if (state === 'done') slk.toast(reason, 'done');
      else note(msg.id, state, reason);
    });
  }

  // ---------- Keys ----------

  slk.headerMenu = { col: () => colOf(slk.col), items: (col) => (entry(col) ? items(col) : []), run: runItem }; // cmdline.js runs :agent and the rest
  // The ⋯ menu of a column's header, for the list of actions
  // (slk.runnable): each item that can run and has no key of its own
  // (the keys are below), then the menu itself.
  slk.more((place) => {
    const col = place.nodeType ? colOf(place) : '';
    if (!col || !entry(col) || !menuBtns[col].getClientRects().length) return [];
    return [
      ...items(col).filter((it) => !it.off && !it.unlisted && !it.key).map((it) => ({ label: it.label, run: () => runItem(it) })),
      { label: "Open slk's commands…", run: () => openMenu(col, 'commands') },
    ];
  });
  // slk's keys for its commands: H in the column the keyboard is in (the
  // thread's conversation in the thread, as in slk), S in the thread.
  // With no commands for the column (slk has drawn none yet) H and S do
  // nothing, and the list of actions leaves them out (applies).
  const has = () => !!entry(colOf(slk.col));
  slk.key('H', () => command(colOf(slk.col), 'huddle'), { label: 'Copy the huddle link', group, applies: has });
  // S outside a thread says to open one: the list of actions has its row
  // in the thread only, where it saves.
  slk.key('S', () => {
    if (colOf(slk.col) === 'thread') command('thread', 'save-thread');
    else tell('channel', 'Open a thread first.', 'refused');
  }, { label: 'Save thread as a file', group, applies: () => has() && colOf(slk.col) === 'thread' });
  // Before slk has named a conversation's commands the key sends nothing:
  // the list of actions has no row for it then.
  slk.key('Ctrl+R', () => command(entry(colOf(slk.col)) ? colOf(slk.col) : 'thread', 'reload'), { label: 'Reload connections', group, applies: () => has() || !!entry('thread') });
})();
