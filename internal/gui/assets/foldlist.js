// The list of the rules that fold messages here (docs/fork.md, "Folded
// messages"): a press on the count in a column's header, "Folded in
// this thread…" in a message's More menu and "List rules that fold
// here…" in the list of actions open it under the count, or where the
// count would stand. It has no key of its own.
//
//   A row is a rule that folds messages in the conversation: a box with
//   a check, its name, how many messages it folds here and how far it
//   reaches ("Review updates  18 folded · rule for #dock-scheduler").
//   Two kinds of change are in it, and they reach differently:
//
//   Show and fold change only what this conversation looks like. That
//   is the row: a press on it, or Enter, shows that rule's messages
//   whole while the others stay folded ("18 shown", the box empty), and
//   folds them again. It lasts as V's does and changes nothing in the
//   rule (foldrules.js).
//
//   Off and on change the rule, wherever it reaches. That is the row's
//   button "Turn off rule", or o. How far that goes is said before the
//   press (the key line, the button's title) and after it (the line in
//   the list's head, with Undo and u).
//
//   A rule that is off and would fold something here is listed under
//   "Turned off", dimmed and with no box, so it can be turned on where
//   it was turned off: Enter, o and a press all turn it on. While the
//   list is open no row moves: a rule turned off stays where it is and
//   says "Off · would fold 18", and its button is "Turn on rule" in the
//   same spot. The next time the list opens it is under "Turned off".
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
// button's title say the reach whole. Every row keeps the room of its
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
  const offHead = make('div', 'fl-head fl-off-head', 'Turned off');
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
  // rules it lists, in the two blocks they stood in when it opened
  // (upper: folding here; lower: off). null when closed.
  let at = null;
  const rows = new Map(); // rule id -> its row
  // said is the line of the list's head that says what a change did
  // (foldrules.js, which runs after this script: made when first asked).
  let sayer = null;
  const said = () => (sayer ||= slk.foldrules.sayer(saidEl));

  const ruleOf = (id) => slk.foldrules.rules().list.find((r) => r.id === id) || null;
  const hereOf = (id) => slk.foldrules.here(at.col).find((h) => h.id === id) || { id, n: 0, would: 0, shown: false };
  const headOf = (col) => (col === channel ? chanHead : head);
  const stops = () => [...list.querySelectorAll('.fl-row'), newRow, allRow];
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
    acts.append(button('fl-btn fl-edit', 'Edit rule'), button('fl-btn fl-onoff'));
    row.append(main, acts);
    rows.set(id, row);
    return row;
  }
  // word puts the rule r on its row, in the block it stands in: what it
  // does here, and how far it reaches.
  function word(row, r, block) {
    const h = hereOf(r.id);
    row.classList.toggle('fl-off', !r.on);
    const main = row.firstElementChild;
    const [box, name, n, reach] = main.children;
    attr(main, 'role', r.on ? 'menuitemcheckbox' : 'menuitem');
    attr(main, 'aria-checked', r.on ? String(!h.shown) : null);
    attr(main, 'title', r.on ? (h.shown ? 'Fold here' : 'Show here') : `Turn on in ${r.reach}`);
    box.classList.toggle('on', r.on && !h.shown);
    // fit writes the name and the reach, cut to their room.
    attr(name, 'data-whole', r.name);
    attr(name, 'title', r.name);
    // Under "Turned off" the heading says it is off; a rule turned off
    // just now still stands in the upper block, where "Off" is the only
    // sign.
    set(n, r.on ? `${h.n} ${h.shown ? 'shown' : 'folded'}` : `${block === 'upper' ? 'Off · ' : ''}would fold ${h.would}`);
    attr(reach, 'data-whole', `· rule for ${r.reach}`);
    // A reach that names a channel may be cut inside the channel's name;
    // one that names none is short, and stays whole in the list at its
    // own width.
    main.classList.toggle('fl-short', r.rule.where !== 'channel');
    const [edit, onoff] = row.lastElementChild.children;
    attr(edit, 'title', `Edit ${r.name}`);
    set(onoff, r.on ? 'Turn off rule' : 'Turn on rule');
    attr(onoff, 'title', `${r.on ? 'Turn off' : 'Turn on'} in ${r.reach}`);
  }

  function draw() {
    // A rule that came to fold here since the list opened joins the end
    // of its block; one that is gone leaves it.
    for (const h of slk.foldrules.here(at.col)) {
      const r = ruleOf(h.id);
      if (!r || at.upper.includes(h.id) || at.lower.includes(h.id)) continue;
      if (r.on ? h.n : h.would) (r.on ? at.upper : at.lower).push(h.id);
    }
    at.upper = at.upper.filter(ruleOf);
    at.lower = at.lower.filter(ruleOf);
    const next = [];
    for (const [block, ids] of [['upper', at.upper], ['lower', at.lower]]) {
      if (block === 'lower' && ids.length) next.push(offHead);
      for (const id of ids) {
        word(rowOf(id), ruleOf(id), block);
        next.push(rows.get(id));
      }
    }
    // In place: rows that stand where they stood are not touched.
    const same = next.length === list.children.length && next.every((el, i) => list.children[i] === el);
    if (!same) list.replaceChildren(...next);
    for (const id of [...rows.keys()]) if (!ruleOf(id)) rows.delete(id);
    const none = !at.upper.length && !at.lower.length;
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
    at = { col, place: slk.place(root), upper: [], lower: [] };
    // In the order of the rules, the oldest first: a rule stands where
    // it stood the last time, whatever came in since.
    const here = new Map(slk.foldrules.here(col).map((h) => [h.id, h]));
    for (const r of slk.foldrules.rules().list) {
      const h = here.get(r.id);
      if (r.on && h?.n) at.upper.push(r.id);
      else if (!r.on && h?.would) at.lower.push(r.id);
    }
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
  // no row moves. A column that shows another conversation takes the
  // list with it.
  function sync() {
    if (!at) return;
    const root = at.col.firstElementChild;
    if (!root?.matches('.msgs') || slk.place(root) !== at.place) return close();
    draw();
    place();
    said().back((id) => rows.get(id));
    slk.keyline();
  }
  const mark = () => slk.ownScroll(kb.mark(), (m) => m?.scrollIntoView({ block: 'nearest' }));

  // ---------- What a row does ----------

  const turn = (id, on) => said().write({ type: 'set-fold-rule-on', rule_id: id, on });
  // act is Enter (at the time t of its key) and a press on the row el:
  // a rule that is on shows its messages here or folds them again, one
  // that is off is turned on. Enter on "All rules…" opens all rules with
  // the cursor on a rule Enter turns off: an Enter typed with this one
  // does nothing there (page.js, slk.rowRan).
  function act(el, t) {
    const r = el?.dataset.rule && ruleOf(el.dataset.rule);
    if (r) return r.on ? slk.foldrules.showRule(at.col, r.id) : turn(r.id, true);
    if (el === newRow) return leaveFor((back) => slk.folddialog.blank(back));
    if (el === allRow) {
      close();
      if (t !== undefined) slk.rowRan('All rules', t);
      slk.foldall.open();
    }
  }
  const onOff = (id) => ruleOf(id) && turn(id, !ruleOf(id).on);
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
    else if (e.target.closest('.fl-onoff')) onOff(row.dataset.rule);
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
    const step = plain ? { ArrowDown: 1, j: 1, Tab: e.shiftKey ? -1 : 1, ArrowUp: -1, k: -1 }[e.key] : undefined;
    const keys = {
      Enter: () => act(kb.el(), e.timeStamp),
      o: () => id && onOff(id),
      e: () => id && edit(id),
      n: () => act(newRow),
      V: () => folds() && slk.foldrules.showAll(at.col),
      u: () => said().undo(e.timeStamp),
      Escape: close,
    };
    e.preventDefault();
    e.stopImmediatePropagation();
    if (step !== undefined) {
      kb.move(step);
      mark();
      slk.keyline();
    } else ((plain && keys[e.key]) || close)();
  }, true);
  layer.mode = slk.mode({
    active: () => !!at,
    // The first hint is what Enter does on the cursor's row. Where o does
    // the same (a rule that is off), Enter alone shows. V has the words
    // it has in the thread's own key line.
    hints: () => {
      const el = kb.el();
      const r = el?.dataset.rule && ruleOf(el.dataset.rule);
      const out = [];
      const enter = () => act(kb.el());
      if (r?.on) out.push({ keys: ['↵'], label: hereOf(r.id).shown ? 'Fold here' : 'Show here', run: enter });
      else if (r) out.push({ keys: ['↵'], label: `Turn on in ${r.reach}`, run: enter });
      else if (el) out.push({ keys: ['↵'], label: el === newRow ? 'New rule' : 'All rules', run: enter });
      if (said().offers()) out.push({ keys: ['u'], label: 'Undo', run: () => said().undo() });
      if (r?.on) out.push({ keys: ['o'], label: `Turn off in ${r.reach}`, run: () => onOff(r.id) });
      if (folds()) out.push({ keys: ['V'], label: slk.foldrules.allShown(at.col) ? 'Fold shown' : 'Show folded', run: () => slk.foldrules.showAll(at.col) });
      if (r) out.push({ keys: ['e'], label: 'Edit rule', run: () => edit(r.id) });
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
