// All rules (docs/fork.md, "Folded messages"): one dialog that lists
// every rule of the workspace slk shows, one line a rule. "All rules…"
// in the list of the rules that fold messages here (foldlist.js), the
// row in Settings and "Open all Folded messages rules" in the list
// of actions open it.
//
//   The rules stand in one list, in the order the reader gave them
//   (foldrules.js): the order they were made in until he moves one, and
//   the order the list of the rules that fold here shows its own in. A
//   row is the rule's name, what it matches in a few words (its title
//   is slk's whole sentence), where it reaches, Off and On, and on the
//   cursor's row Edit and Remove.
//
//   j k move. Enter or o turns the cursor's rule off or on, e edits it
//   in the rule's dialog (folddialog.js), which comes back here with the
//   cursor on that rule, D removes it with no question, n makes a new
//   rule, / goes to the field, Esc closes. K and J move the cursor's
//   rule up and down (with Shift, the arrows do), and so does a drag of
//   its row (dragrows.js); while the field's words find some of the
//   rules, a rule passes the rows he sees it pass (foldrules.js,
//   moveBefore). What a change did is said in
//   the dialog's head, with Undo (u), until the next change: after two
//   rules removed, two Undos bring both back (foldrules.js, sayer). A
//   rule Undo brings back stands where it stood, and the cursor stays on
//   the rule it is on: nothing slk sends moves it to another.
//
//   The field finds a rule by its name, its sender, its words, its
//   channel or its thread. While it has the keys it has a blue edge, no
//   row is lit, and the key line offers only what works there: Enter
//   goes to the list, Esc clears the field, and on an empty field goes
//   to the list too. With nothing found Enter does nothing. The header's
//   key marks and Undo's are hidden meanwhile, their room kept: Esc, n
//   and u do something else there. The mouse never takes the keys from
//   the field: the row under it is lit and shows Edit and Remove for a
//   press, and a press on a row puts the cursor on it.
//
//   One row is lit at a time: the cursor's, which follows the mouse when
//   it moves; while the field has the keys, the row under the pointer. A
//   pointer that rests on a row when the dialog opens lights nothing.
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
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  };

  const shade = make('div', 'app-shade fa-shade');
  shade.hidden = true;
  const panel = make('div', 'form-panel st-panel fa-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'fa-title');
  panel.tabIndex = -1;
  // New rule and Close are in Tab's order, so Tab reaches them from the
  // field with nothing found too.
  panel.innerHTML = '<div class="st-head fa-head"><h2 class="st-title" id="fa-title">All rules<span class="fa-of">Folded messages</span></h2><p class="fm-said"></p>'
    + '<button type="button" class="fl-btn fa-new">New rule<kbd>n</kbd></button><button type="button" class="st-close fa-close">Close <kbd>Esc</kbd></button></div>'
    + '<div class="fa-find"><label class="fa-fbox"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.25"/><path d="m10.25 10.25 3.25 3.25"/></svg>'
    + '<input type="text" class="fa-q" placeholder="Find a rule by its name, sender, channel or thread" aria-label="Find a rule" autocomplete="off" spellcheck="false"><kbd>/</kbd></label>'
    + '<span class="fa-count" role="status"></span></div>'
    + '<div class="fa-row fa-cols" aria-hidden="true"><span>Rule</span><span class="fa-says">Folds a message when</span><span class="fa-where">Where</span><span></span><span></span></div>'
    + '<div class="fa-list"></div>';
  // It joins the page as it first opens, after the panel of Settings
  // whose look it shares (settings.css): Settings stays the page's first
  // such panel.
  shade.append(panel);
  const $ = (sel) => panel.querySelector(sel);
  const field = $('.fa-q');
  const list = $('.fa-list');
  const countEl = $('.fa-count');

  // at is the open dialog: want (the rule the rule's dialog saved, where
  // slk has not sent it yet: the cursor goes to it from none) and last
  // (the rule the cursor was on when the field took the keys). null when
  // closed.
  let at = null;
  const rows = new Map(); // rule id -> its row
  // said is the line of the dialog's head that says what a change did
  // (foldrules.js, which runs after this script: made when first asked).
  let sayer = null;
  const said = () => (sayer ||= slk.foldrules.sayer($('.fm-said')));

  const all = () => slk.foldrules.rules().list;
  const ruleOf = (id) => all().find((r) => r.id === id) || null;
  const finding = () => document.activeElement === field;
  const shownRows = () => [...list.querySelectorAll('.fa-row')];
  // kb is the keyboard's row, kept by its rule (page.js).
  const kb = slk.rows('fold-all', shownRows, (el) => el.dataset.stop);

  // found is the rules the field's words find, all of them with none: a
  // rule is found by its name, its sender, its words, its channel and
  // its thread.
  function found() {
    const q = field.value.trim().toLowerCase();
    if (!q) return all();
    return all().filter((r) => [r.name, r.rule.sender_starts, r.rule.sender_is, r.rule.text_starts, r.rule.text_contains, r.rule.text_matches, r.conversation, r.thread,
      r.rule.where === 'everywhere' ? 'every channel' : ''].join(' ').toLowerCase().includes(q));
  }
  // started is the day the thread of the rule r began, for a thread slk
  // has no title for.
  const started = (r) => `started ${new Date(Number(r.rule.thread) * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  // where is where the rule r reaches, as its row says it: every
  // channel, its channel, or its channel and its thread.
  const where = (r) => (r.rule.where === 'everywhere' ? 'Every channel' : r.rule.where === 'channel' ? r.conversation
    : `${r.conversation} › ${r.thread || (r.reach === 'this thread' ? 'this thread' : started(r))}`);
  // rowOf is the row of the rule id, made once: its elements stay while
  // the dialog is open, so a press lands on what he aimed at.
  function rowOf(id) {
    let row = rows.get(id);
    if (row) return row;
    row = make('div', 'fa-row');
    row.dataset.stop = `rule:${id}`;
    row.dataset.rule = id;
    const seg = make('span', 'st-seg fa-sw');
    seg.setAttribute('role', 'group');
    for (const [on, label] of [['', 'Off'], ['1', 'On']]) {
      const b = button('', label);
      b.dataset.on = on;
      seg.append(b);
    }
    const acts = make('span', 'fa-do');
    acts.append(button('fl-btn fa-edit', 'Edit'), button('fl-btn fa-remove', 'Remove'));
    row.append(make('span', 'fa-name'), make('span', 'fa-says'), make('span', 'fa-where'), seg, acts);
    rows.set(id, row);
    return row;
  }
  function word(row, r) {
    row.classList.toggle('fa-off', !r.on);
    const [name, says, reach, seg] = row.children;
    // fit writes the name, cut to its room.
    attr(name, 'data-whole', r.name);
    attr(name, 'title', r.name);
    set(says, r.short);
    attr(says, 'title', r.says);
    set(reach, where(r));
    attr(reach, 'title', where(r));
    attr(seg, 'aria-label', `${r.name}: off or on`);
    for (const b of seg.children) attr(b, 'aria-pressed', String(!!b.dataset.on === r.on));
  }

  function draw() {
    const rs = found();
    // In the order of his rules.
    const next = [];
    for (const r of rs) {
      word(rowOf(r.id), r);
      next.push(rows.get(r.id));
    }
    const q = field.value.trim();
    if (!rs.length) next.push(make('p', 'fa-none', all().length ? `No rule matches “${q}”.` : 'No rules yet. To make one, press New rule, or open More on a message and choose “Fold messages like this…”.'));
    // In place: a row keeps its element; the line that says there is
    // none is words alone.
    const same = next.length === list.children.length && next.every((el, i) => (el.matches('.fa-row') ? list.children[i] === el : list.children[i].textContent === el.textContent && list.children[i].className === el.className));
    if (!same) list.replaceChildren(...next);
    for (const id of [...rows.keys()]) if (!ruleOf(id)) rows.delete(id);
    const n = all().length;
    set(countEl, q ? `${rs.length} of ${n}` : `${n} ${n === 1 ? 'rule' : 'rules'} · ${all().filter((r) => r.on).length} on`);
    $('.fa-find').hidden = !n;
    $('.fa-cols').hidden = !rs.length;
    panel.classList.toggle('fa-finding', finding());
    fit();
    kb.mark();
  }
  // fit writes each name in the room its row has, cut with the ellipsis
  // right after its last letter, and the name in the head's line
  // (foldrules.js, cut and sayer).
  function fit() {
    // A rule that is off has its name in a lighter weight, which is narrower.
    for (const row of shownRows()) slk.foldrules.cut(row.firstElementChild, row.firstElementChild.dataset.whole, `${row.firstElementChild.clientWidth} ${row.classList.contains('fa-off')}`);
    said().fit();
  }
  addEventListener('resize', () => requestAnimationFrame(() => at && fit()));
  const mark = () => slk.ownScroll(kb.mark(), (m) => m?.scrollIntoView({ block: 'nearest' }));
  // toTop shows the list from its first rule: as it opens, and when the
  // field's words change what it lists.
  const toTop = () => slk.ownScroll(list, (l) => { l.scrollTop = 0; });
  // toList gives the keys to the list: the cursor on el, or on the row
  // it was on (the one it was on when the field took the keys, where the
  // field's words took that row out meanwhile), or on the first.
  function toList(el) {
    slk.cursor(panel, null, { scroll: false });
    if (el) kb.set(el);
    else if (!kb.el()) kb.set((rows.get(at.last)?.isConnected && rows.get(at.last)) || shownRows()[0] || null);
    draw();
    mark();
    slk.keyline();
  }

  // open opens the dialog, its cursor on its first row; again is what
  // the rule's dialog gives back when it closes: the rule to put the
  // cursor on, and what a save did.
  function open(again) {
    if (at) return;
    slk.settings?.close();
    slk.foldlist.close();
    at = { want: again?.rule || '', last: '', mine: false };
    drags();
    field.value = '';
    rows.clear();
    if (!shade.isConnected) document.body.append(shade);
    shade.hidden = false;
    said().open();
    if (again?.did) said().say(again.did);
    kb.set(null);
    draw();
    toTop();
    // A rule the dialog just saved may not be listed yet: the cursor is
    // then on none until slk sends it (sync), or until he moves.
    const want = rows.get(at.want);
    if (want?.isConnected || !at.want || !again?.did) {
      at.want = '';
      toList(want?.isConnected ? want : null);
    } else {
      slk.cursor(panel, null, { scroll: false });
      slk.keyline();
    }
  }
  function close() {
    if (!at) return;
    at = null;
    said().close();
    shade.hidden = true;
    if (shade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }
  // sync draws the rules again when slk sent them anew. The cursor stays
  // on the rule it is on, wherever that row goes: nothing slk sends moves
  // it to another. A rule that goes takes the cursor's row with it. The
  // cursor, then on none, goes to the rule that is wanted (and waits for
  // it). Else, where these rules answer his own D or Undo (at.mine), it
  // goes to the row that takes the gone one's place, or to the last. A
  // rule slk took away with no act of his (the command line, another
  // page) leaves the cursor on no row until his next move, as in every
  // list (page.js, slk.rows): Enter turned the rule that took its place
  // off.
  function sync() {
    if (!at) return;
    const i = shownRows().indexOf(kb.el());
    const mine = at.mine;
    at.mine = false;
    draw();
    const want = rows.get(at.want);
    if (want?.isConnected) at.want = '';
    if (!kb.el() && !finding()) kb.set((want?.isConnected && want) || (!at.want && mine && (shownRows()[Math.max(i, 0)] || shownRows().at(-1))) || null);
    mark();
    said().back((id) => rows.get(id));
    slk.keyline();
  }

  // ---------- What a row does ----------

  const turn = (id) => ruleOf(id) && said().write({ type: 'set-fold-rule-on', rule_id: id, on: !ruleOf(id).on });
  // mine says he asked for a removal or an Undo, either of which may
  // take the cursor's rule away or bring one back to an empty list: the
  // next rules slk sends are the answer (sync). slk refuses one only
  // where its rules are not the page's, so new ones follow then too.
  const remove = (id) => {
    at.mine = true;
    said().write({ type: 'remove-fold-rule', rule_id: id });
  };
  const undo = (t) => {
    at.mine = true;
    said().undo(t);
  };
  // move takes the rule id by places up (-1) or down (1) among the
  // rules the list shows.
  function move(id, by) {
    const ids = shownRows().map((el) => el.dataset.rule);
    return slk.foldrules.moveRule(said(), id, ids, ids.indexOf(id) + by);
  }
  // drags has the list's rows dragged, from the first time it opens
  // (foldrules.js runs after this script). A row is held by its words;
  // a press on one of its buttons is that button's.
  let dragged = false;
  function drags() {
    if (dragged) return;
    dragged = true;
    slk.foldrules.dragRules({ root: panel, list, rowsOf: shownRows, says: said, press: ':not(*)' });
  }
  // leaveFor closes the dialog for the rule's dialog, which comes back
  // to it: openIt(back) opens that one.
  function leaveFor(openIt) {
    const was = kb.el()?.dataset.rule || '';
    const kept = said().away();
    close();
    openIt({ word: 'Back to all rules', again: (did, rule) => open({ did: did || kept, rule: rule || was }) });
  }
  const edit = (id) => leaveFor((back) => slk.folddialog.edit(id, back));
  const newRule = () => leaveFor((back) => slk.folddialog.blank(back));

  panel.addEventListener('click', (e) => {
    if (!at) return;
    // A press on the head's Undo is his Undo too (the line takes it:
    // foldrules.js, sayer). The keys go to the list, as after a press
    // on a row: the Undo goes from under the cursor, which the page
    // then gave to the find field, so the next u typed a letter there.
    if (e.target.closest('.fm-said-undo')) {
      at.mine = true;
      return toList(null);
    }
    if (e.target.closest('.fa-close')) return close();
    if (e.target.closest('.fa-new')) {
      // The cursor leaves the button for the panel first: the rule's
      // dialog gives it back where it was (page.js), and Enter on a
      // button presses it.
      slk.cursor(panel, null, { scroll: false });
      return newRule();
    }
    const row = e.target.closest('.fa-list .fa-row');
    if (!row) return;
    // A press on a row puts the cursor on it, and the keys in the list.
    const id = row.dataset.rule;
    toList(row);
    const sw = e.target.closest('.fa-sw button');
    if (sw) {
      if (!!sw.dataset.on !== ruleOf(id)?.on) turn(id);
    } else if (e.target.closest('.fa-edit')) edit(id);
    else if (e.target.closest('.fa-remove')) remove(id);
  });
  // The cursor follows the mouse while the keys are in the list; while
  // the field has them, the row under the mouse only shows its buttons.
  list.addEventListener('mouseover', (e) => {
    const row = e.target.closest('.fa-row');
    if (row && !finding() && slk.pointerMoved() && kb.el() !== row) {
      kb.set(row);
      slk.keyline();
    }
  });
  field.addEventListener('input', () => {
    draw();
    toTop();
    slk.keyline();
  });
  for (const type of ['focusin', 'focusout']) {
    panel.addEventListener(type, () => {
      // While the field has the keys the cursor is on no row; it goes
      // back to the row it was on (toList).
      if (at && type === 'focusin' && finding() && kb.el()) {
        at.last = kb.el().dataset.rule;
        kb.set(null);
        kb.mark();
      }
      queueMicrotask(() => at && (panel.classList.toggle('fa-finding', finding()), slk.keyline()));
    });
  }

  // ---------- Keys ----------

  // The key line names it by its own title.
  const layer = slk.layer({ name: 'fold-all', row: () => kb.el(), label: 'all rules', rank: slk.rank.panel, open: () => !!at, el: () => panel, repeats: ['j', 'k'], close: () => close() });
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    const stop = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (finding()) {
      // In the field: Enter and the down arrow go to the list, where
      // there is one; Esc clears the field, and goes to the list from an
      // empty one.
      if (e.key === 'Enter' || e.key === 'ArrowDown' || (e.key === 'Escape' && !field.value)) {
        stop();
        if (found().length) toList(null);
      } else if (e.key === 'Escape') {
        stop();
        field.value = '';
        draw();
        slk.keyline();
      }
      return;
    }
    // On a button Tab brought the cursor to, Enter and Space press it.
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('.fa-head button')) return;
    const id = kb.el()?.dataset.rule;
    // K and J carry the cursor's rule up and down; with Shift, so do
    // the arrows.
    const carry = { J: 1, K: -1, ...(e.shiftKey ? { ArrowDown: 1, ArrowUp: -1 } : {}) }[e.key];
    const step = carry === undefined ? { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[e.key] : undefined;
    const keys = {
      Enter: () => id && turn(id),
      o: () => id && turn(id),
      e: () => id && edit(id),
      D: () => id && remove(id),
      n: newRule,
      u: () => undo(e.timeStamp),
      '/': () => all().length && slk.cursor(field, null, { scroll: false }),
      Escape: close,
    };
    if (carry !== undefined) {
      stop();
      // A key held down carries the rule one row (foldlist.js).
      if (id && !e.repeat) move(id, carry);
    } else if (step !== undefined) {
      stop();
      kb.move(step);
      mark();
      slk.keyline();
    } else if (keys[e.key]) {
      stop();
      keys[e.key]();
    }
  }, true);
  layer.mode = slk.mode({
    active: () => !!at,
    // Where o does the same as Enter, Enter alone shows. While a row is
    // held only Esc works (dragrows.js).
    hints: () => {
      if (slk.dragRows.held()) return [{ keys: ['Esc'], label: 'Cancel' }];
      if (finding()) return [...(found().length ? [{ keys: ['↵'], label: 'To the list', run: () => toList(null) }] : []), ...(field.value ? [{ keys: ['Esc'], label: 'Clear' }] : [])];
      const r = kb.el() && ruleOf(kb.el().dataset.rule);
      const out = [];
      if (r) out.push({ keys: ['↵'], label: `${r.on ? 'Turn off' : 'Turn on'} in ${r.reach}`, run: () => turn(r.id) });
      if (said().offers()) out.push({ keys: ['u'], label: 'Undo', run: () => undo() });
      if (r) out.push({ keys: ['e'], label: 'Edit', run: () => edit(r.id) }, { keys: ['D'], label: 'Remove', run: () => remove(r.id) });
      if (r && shownRows().length > 1) out.push({ keys: ['K', 'J'], label: 'Move rule' });
      out.push({ keys: ['n'], label: 'New rule', run: newRule });
      if (all().length) out.push({ keys: ['/'], label: 'Find', run: () => slk.cursor(field, null, { scroll: false }) }, { keys: ['j', 'k'], label: 'Move', dropFirst: true });
      out.push({ keys: ['Esc'], label: 'Close', run: close });
      return out;
    },
  });

  slk.foldall = { open: () => open(), close, sync };
})();
