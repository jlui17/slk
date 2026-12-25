// The list of the rules that fold messages here (docs/fork.md, "Folded
// messages"): a press on the count in a column's header, "Folded in
// this thread…" in a message's More menu and "List rules that fold
// here…" in the list of actions open it under the count, or where the
// count would stand. It has no key of its own.
//
//   It is one list: a row is a rule that folds messages in the
//   conversation, or would if it were on, in the order the reader gave
//   his rules (foldrules.js): a box, its name, how many messages it
//   folds here and how far it reaches ("Review updates  18 folded ·
//   rule for #dock-scheduler"). Two kinds of change are in it, and they
//   reach differently:
//
//   Off and on change the rule, wherever it reaches. That is the box:
//   checked, the rule is on; empty, it is off, and its row says "Off ·
//   would fold 18" in quieter letters. A press on the row or its box,
//   or Enter, turns it off or on. How far that goes is said before the
//   press (the key line, the row's title) and after it (the line in the
//   list's head, with Undo and u). A rule turned off stays where it is.
//
//   Show and fold change only what this conversation looks like. That
//   is the row's button "Show here", or o: that rule's messages show
//   whole while the others stay folded ("18 shown"; the box stays
//   checked, the rule is on), and "Fold here" folds them again. It
//   lasts as V's does and changes nothing in the rule (foldrules.js).
//   A rule that is off has nothing to show.
//
//   K and J move the cursor's rule up and down among his rules (with
//   Shift, the arrows do), and so does a drag of its row (dragrows.js):
//   one change of the rules' order, said in the list's head with Undo.
//   The list shows the rules that fold here, so a rule passes the rows
//   he sees it pass (foldrules.js, moveBefore).
//
//   e, or "Edit rule", opens the rule's dialog (folddialog.js), which
//   comes back to the list; n, or "New rule…", opens it empty; "All
//   rules…" opens every rule (foldall.js). Remove is only there.
//
// What a row's words give way to, in this order: the count never is
// cut. The name is cut first, at 55% of the room the words have, with
// the ellipsis right after its last letter (foldrules.js, cut). The
// reach is then whole, or cut inside the channel's name, or left out
// with its dot when not even "rule for #" and twelve letters of the
// channel fit: the name then has its room. The key line and the
// row's title say the reach whole. Every row keeps the room of its
// two buttons, so the cursor changes no words.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  const button = (cls, text) => {
    const b = make('button', cls, text);
    b.type = 'button';
    b.tabIndex = -1;
    return b;
  };
  const set = (el, text) => {
    if (el.textContent !== text) el.textContent = text;
  };
  const attr = (el, name, value) => {
    if (value === null) el.removeAttribute(name);
    else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg>';

  const pop = make('div', 'fl-pop');
  pop.id = 'fold-list';
  pop.tabIndex = -1; // the cursor's place in it, as in More's
  pop.hidden = true;
  pop.setAttribute('role', 'menu');
  const title = make('span', 'fl-title');
  const saidEl = make('p', 'fm-said');
  const headEl = make('div', 'fl-head');
  headEl.append(title, saidEl);
  const list = make('div', 'fl-list');
  const noneEl = make('p', 'fl-none', 'No rule folds messages here. To make one, open More on a message.');
  const newRow = button('fl-item');
  newRow.dataset.stop = 'new';
  newRow.setAttribute('role', 'menuitem');
  newRow.append(make('span', '', 'New rule…'), slk.keyCap('n'));
  const allRow = button('fl-item');
  allRow.dataset.stop = 'all';
  allRow.setAttribute('role', 'menuitem');
  allRow.append(make('span', '', 'All rules…'));
  pop.append(headEl, list, noneEl, make('div', 'fl-sep'), newRow, allRow);
  document.body.append(pop);

  // at is the open list: the column it is for, its conversation, and the
  // rules it lists (ids): those that fold here or would, and each stays
  // listed while the list is open, whatever a change makes of it. null
  // when closed.
  let at = null;
  const rows = new Map(); // rule id -> its row
  // said is the line of the list's head that says what a change did
  // (foldrules.js, which runs after this script: made when first asked).
  let sayer = null;
  const said = () => (sayer ||= slk.foldrules.sayer(saidEl));

  const ruleOf = (id) => slk.foldrules.rules().list.find((r) => r.id === id) || null;
  const hereOf = (id) => slk.foldrules.here(at.col).find((h) => h.id === id) || { id, n: 0, would: 0, shown: false };
  const headOf = (col) => (col === channel ? chanHead : head);
  const ruleRows = () => [...list.querySelectorAll('.fl-row')];
  const stops = () => [...ruleRows(), newRow, allRow];
  // kb is the keyboard's row, kept by its rule or its name (page.js).
  const kb = slk.rows('fold-list', stops, (el) => el.dataset.stop, { wrap: true });

  // rowOf is the row of the rule id, made once: its elements stay while
  // the list is open, so a press lands on what he aimed at.
  function rowOf(id) {
    let row = rows.get(id);
    if (row) return row;
    row = make('div', 'fl-row');
    row.dataset.stop = `rule:${id}`;
    row.dataset.rule = id;
    const main = button('fl-main');
    const box = make('span', 'fl-box');
    box.innerHTML = CHECK;
    main.append(box, make('span', 'fl-name'), make('span', 'fl-n'), make('span', 'fl-reach'));
    const acts = make('span', 'fl-do');
    acts.append(button('fl-btn fl-edit', 'Edit rule'), button('fl-btn fl-show'));
    row.append(main, acts);
    rows.set(id, row);
    return row;
  }
  // word puts the rule r on its row: whether it is on, what it does
  // here, and how far it reaches.
  function word(row, r) {
    const h = hereOf(r.id);
    row.classList.toggle('fl-off', !r.on);
    const main = row.firstElementChild;
    const [box, name, n, reach] = main.children;
    attr(main, 'role', 'menuitemcheckbox');
    attr(main, 'aria-checked', String(r.on));
    attr(main, 'title', `${r.on ? 'Turn off' : 'Turn on'} in ${r.reach}`);
    box.classList.toggle('on', r.on);
    // fit writes the name and the reach, cut to their room.
    attr(name, 'data-whole', r.name);
    attr(name, 'title', r.name);
    set(n, r.on ? `${h.n} ${h.shown ? 'shown' : 'folded'}` : `Off · would fold ${h.would}`);
    attr(reach, 'data-whole', `· rule for ${r.reach}`);
    // A reach that names a channel may be cut inside the channel's name;
    // one that names none is short, and stays whole in the list at its
    // own width.
    main.classList.toggle('fl-short', r.rule.where !== 'channel');
    const [edit, show] = row.lastElementChild.children;
    attr(edit, 'title', `Edit ${r.name}`);
    // A rule that folds nothing here has nothing to show: its button
    // is not there, and its room stays.
    set(show, h.shown ? 'Fold here' : 'Show here');
    attr(show, 'title', `${h.shown ? 'Fold' : 'Show'} the messages of ${r.name} in this conversation only`);
    show.disabled = !shows(r.id);
  }
  // shows says whether the rule id has messages here to show whole or
  // fold again: it is on, and folds some.
  const shows = (id) => !!ruleOf(id)?.on && hereOf(id).n > 0;

  // listed takes in the rules that fold here now, or would: one that
  // came to since the list opened joins it.
  function listed() {
    for (const h of slk.foldrules.here(at.col)) {
      const r = ruleOf(h.id);
      if (r && (r.on ? h.n : h.would)) at.ids.add(h.id);
    }
  }
  function draw() {
    listed();
    // In the order of his rules; a rule that is gone leaves the list.
    const next = [];
    for (const r of slk.foldrules.rules().list) {
      if (!at.ids.has(r.id)) continue;
      word(rowOf(r.id), r);
      next.push(rows.get(r.id));
    }
    // In place: rows that stand where they stood are not touched.
    const same = next.length === list.children.length && next.every((el, i) => list.children[i] === el);
    if (!same) list.replaceChildren(...next);
    for (const id of [...rows.keys()]) if (!ruleOf(id)) rows.delete(id);
    for (const id of [...at.ids]) if (!ruleOf(id)) at.ids.delete(id);
    const none = !next.length;
    list.hidden = none;
    noneEl.hidden = !none;
    set(title, slk.foldrules.listTitle(at.col));
    attr(pop, 'aria-label', title.textContent);
    fit();
    kb.mark();
  }
  // LEAST is the least of a cut reach: "· rule for #" and twelve letters
  // of the channel's name.
  const LEAST = '· rule for #'.length + 12;
  // fit writes each row's name and reach in the room the row has: the
  // name cut first, the reach whole, cut inside its channel's name, or
  // left out where less than its least fits, and then the name has the
  // room. A row is measured again only when its words or its width
  // change. It marks the rows as scrolling when there are more than
  // show, and cuts the name in the head's line (foldrules.js, sayer).
  function fit() {
    const cut = slk.foldrules.cut;
    for (const row of list.querySelectorAll('.fl-row')) {
      const main = row.firstElementChild;
      const [, name, n, reach] = main.children;
      const of = [main.clientWidth, row.classList.contains('fl-off'), name.dataset.whole, n.textContent, reach.dataset.whole].join('\n');
      if (row.dataset.fitOf === of) continue;
      row.dataset.fitOf = of;
      main.classList.remove('fl-noreach');
      reach.hidden = false;
      // The name is measured beside the reach whole: a short reach
      // keeps its room, and the name has what is left.
      reach.textContent = reach.dataset.whole;
      delete reach.dataset.cutOf;
      cut(name, name.dataset.whole, of);
      cut(reach, reach.dataset.whole, of);
      if (reach.textContent !== reach.dataset.whole && reach.textContent.length - 1 < LEAST) {
        reach.hidden = true;
        main.classList.add('fl-noreach');
        cut(name, name.dataset.whole, `${of}\nalone`);
      }
    }
    list.classList.toggle('fl-more', list.scrollHeight > list.clientHeight);
    said().fit();
  }

  // place puts the list under the count, its right edge at the count's;
  // in a header with no count, where the count would stand.
  function place() {
    const h = headOf(at.col);
    if (!h.getClientRects().length) return close();
    slk.placeLayer(layer, { beside: slk.foldrules.countAt(at.col), side: 'under', align: 'right' });
  }
  const expanded = (col, is) => headOf(col).querySelector('.fm-part')?.setAttribute('aria-expanded', String(is));

  // open opens the list for col's conversation, the cursor on its first
  // row; again is what the rule's dialog gives back when it closes: the
  // rule to put the cursor on, and what a save did.
  function open(col, again) {
    const root = col.firstElementChild;
    if (!root?.matches('.msgs')) return;
    close();
    at = { col, place: slk.place(root), ids: new Set() };
    drags();
    rows.clear();
    pop.hidden = false;
    said().open();
    if (again?.did) said().say(again.did);
    draw();
    place();
    kb.set(null);
    kb.set(rows.get(again?.rule) || stops()[0]);
    mark();
    expanded(col, true);
    slk.cursor(pop, null, { scroll: false });
    slk.keyline();
  }
  function close() {
    if (!at) return;
    const col = at.col;
    at = null;
    said().close();
    pop.hidden = true;
    expanded(col, false);
    if (pop.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }
  // sync brings the open list up to date with what the rules do here
  // now: a message that arrives changes the numbers where they are, and
  // no row moves. A move changes the rows' order: the list then scrolls
  // to the cursor's row, which is the rule he carried, where more rules
  // than it shows at once put that row out of view. A column that shows
  // another conversation takes the list with it.
  function sync() {
    if (!at) return;
    const root = at.col.firstElementChild;
    if (!root?.matches('.msgs') || slk.place(root) !== at.place) return close();
    const order = () => ruleRows().map((r) => r.dataset.rule).join('|');
    const was = order();
    draw();
    if (order() !== was) mark();
    place();
    said().back((id) => rows.get(id));
    slk.keyline();
  }
  const mark = () => slk.ownScroll(kb.mark(), (m) => m?.scrollIntoView({ block: 'nearest' }));

  // ---------- What a row does ----------

  const turn = (id, on) => said().write({ type: 'set-fold-rule-on', rule_id: id, on });
  // act is Enter (at the time t of its key) and a press on the row el:
  // its rule is turned off, or on. Enter on "All rules…" opens all
  // rules with the cursor on a rule Enter turns off: an Enter typed with
  // this one does nothing there (page.js, slk.rowRan).
  function act(el, t) {
    const r = el?.dataset.rule && ruleOf(el.dataset.rule);
    if (r) return turn(r.id, !r.on);
    if (el === newRow) return leaveFor((back) => slk.folddialog.blank(back));
    if (el === allRow) {
      close();
      if (t !== undefined) slk.rowRan('All rules', t);
      slk.foldall.open();
    }
  }
  // show is the row's button and o: the rule's messages show whole
  // here, or fold again. It tells slk nothing.
  const show = (id) => shows(id) && slk.foldrules.showRule(at.col, id);
  // move takes the rule id by places up (-1) or down (1) among the
  // rules the list shows.
  function move(id, by) {
    const ids = ruleRows().map((el) => el.dataset.rule);
    return slk.foldrules.moveRule(said(), id, ids, ids.indexOf(id) + by);
  }
  // drags has the list's rows dragged, from the first time it opens
  // (foldrules.js runs after this script). A row is held by its words
  // too, which are its button.
  let dragged = false;
  function drags() {
    if (dragged) return;
    dragged = true;
    slk.foldrules.dragRules({ root: pop, list, rowsOf: ruleRows, says: said, press: '.fl-main' });
  }
  // leaveFor closes the list for the rule's dialog, which comes back to
  // it: open(back) opens the dialog.
  function leaveFor(openIt) {
    const col = at.col;
    const was = kb.el()?.dataset.rule || '';
    const kept = said().away();
    close();
    openIt({ word: 'Back to the list', again: (did, rule) => open(col, { did: did || kept, rule: rule || was }) });
  }
  const edit = (id) => leaveFor((back) => slk.folddialog.edit(id, back));
  const folds = () => slk.foldrules.here(at.col).some((h) => h.n);

  pop.addEventListener('click', (e) => {
    if (!at) return;
    // The cursor stays the list's, not the pressed button's: the rule's
    // dialog gives it back where it was (page.js).
    slk.cursor(pop, null, { scroll: false });
    const row = e.target.closest('.fl-row');
    if (e.target.closest('.fl-edit')) edit(row.dataset.rule);
    else if (e.target.closest('.fl-show')) show(row.dataset.rule);
    else if (e.target.closest('.fl-main')) act(row);
    else if (e.target.closest('.fl-item')) act(e.target.closest('.fl-item'));
  });
  // The cursor follows the mouse, so one row is lit at a time and the
  // key line speaks for the row under the pointer.
  pop.addEventListener('mouseover', (e) => {
    const el = e.target.closest('.fl-row, .fl-item');
    if (el && slk.pointerMoved() && kb.el() !== el) {
      kb.set(el);
      slk.keyline();
    }
  });
  addEventListener('resize', () => requestAnimationFrame(() => at && (place(), fit())));

  // The list's keys, ahead of every other while it is open. Any other
  // key closes it and does nothing else.
  // The key line names it by its own heading.
  const layer = slk.layer({ name: 'fold-list', row: () => kb.el(), get label() { return title.textContent; }, rank: slk.rank.menu, open: () => !!at, el: () => pop, repeats: ['j', 'k'], close: () => close() });
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey || inField()) return;
    const plain = !e.ctrlKey && !e.altKey;
    const id = kb.el()?.dataset.rule;
    // K and J carry the cursor's rule up and down; with Shift, so do
    // the arrows.
    const carry = plain ? { J: 1, K: -1, ...(e.shiftKey ? { ArrowDown: 1, ArrowUp: -1 } : {}) }[e.key] : undefined;
    const step = plain && carry === undefined ? { ArrowDown: 1, j: 1, Tab: e.shiftKey ? -1 : 1, ArrowUp: -1, k: -1 }[e.key] : undefined;
    const keys = {
      Enter: () => act(kb.el(), e.timeStamp),
      o: () => id && show(id),
      e: () => id && edit(id),
      n: () => act(newRow),
      V: () => folds() && slk.foldrules.showAll(at.col),
      u: () => said().undo(e.timeStamp),
      Escape: close,
    };
    e.preventDefault();
    e.stopImmediatePropagation();
    if (carry !== undefined) {
      // A key held down carries the rule one row: the page lets an
      // arrow's repeats through (they move a cursor), and each would be
      // one more stored move as soon as slk answered the last.
      if (id && !e.repeat) move(id, carry);
    } else if (step !== undefined) {
      kb.move(step);
      mark();
      slk.keyline();
    } else ((plain && keys[e.key]) || close)();
  }, true);
  layer.mode = slk.mode({
    active: () => !!at,
    // The first hint is what Enter does on the cursor's row. V has the
    // words it has in the thread's own key line. While a row is held
    // only Esc works (dragrows.js).
    hints: () => {
      if (slk.dragRows.held()) return [{ keys: ['Esc'], label: 'Cancel' }];
      const el = kb.el();
      const r = el?.dataset.rule && ruleOf(el.dataset.rule);
      const out = [];
      const enter = () => act(kb.el());
      if (r) out.push({ keys: ['↵'], label: `${r.on ? 'Turn off' : 'Turn on'} in ${r.reach}`, run: enter });
      else if (el) out.push({ keys: ['↵'], label: el === newRow ? 'New rule' : 'All rules', run: enter });
      if (said().offers()) out.push({ keys: ['u'], label: 'Undo', run: () => said().undo() });
      if (r && shows(r.id)) out.push({ keys: ['o'], label: hereOf(r.id).shown ? 'Fold here' : 'Show here', run: () => show(r.id) });
      if (folds()) out.push({ keys: ['V'], label: slk.foldrules.allShown(at.col) ? 'Fold shown' : 'Show folded', run: () => slk.foldrules.showAll(at.col) });
      if (r) out.push({ keys: ['e'], label: 'Edit rule', run: () => edit(r.id) });
      if (r && ruleRows().length > 1) out.push({ keys: ['K', 'J'], label: 'Move rule' });
      out.push({ keys: ['j', 'k'], label: 'Move', dropFirst: true }, { keys: ['Esc'], label: 'Close', run: close });
      return out;
    },
  });

  slk.foldlist = {
    open,
    close,
    sync,
    // toggle is a press on the count: it opens the list, and closes the
    // one that is open for that column.
    toggle: (col) => (at?.col === col ? close() : open(col)),
    openOn: (col) => at?.col === col,
  };
})();
