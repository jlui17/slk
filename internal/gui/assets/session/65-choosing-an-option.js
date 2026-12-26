  // choose sends the item's option and name: only inside his own act,
  // only a name the page offers, and only once the item has been still
  // for the still time, so a key or a click as the menu opens or changes
  // chooses nothing (a mode that asks less included). Enter in the
  // search field (typed) acts at once on a model his own typing left
  // (leftByTyping): that one change he made himself.
  // A choice in the menu's first column of several (a model) keeps the
  // menu open and takes the keyboard to the next (its effort), as T3
  // Code's picker does; every other choice closes it. The choice the
  // thread already has sends nothing; any other shows on its chip at
  // once (showPick).
  function choose(item, t = stillAt(), typed = false) {
    const option = item?.dataset.option;
    if (!item || item.hidden || !slk.inAct() || pickerOf(option) !== menuFor || !offered[option]?.includes(item.dataset.value)) return;
    if (!slk.keyStill(item, t) && !(typed && leftByTyping(item, t))) {
      slk.toast(`The menu just opened or changed. Look, then ${again('Enter')}.`, 'refused');
      return;
    }
    const next = option === menuFor && columns()[1];
    if (searching()) endSearch();
    // A choice of a model takes the keyboard to the effort's list, which
    // the mode's box lies over: the box goes, and the key line names the
    // lists' keys again.
    if (next) {
      toModes(false);
      toColumn(next);
      slk.keyline();
    } else closeMenu();
    if (item.getAttribute('aria-checked') === 'true') return;
    // A refusal that comes with another thread's panel showing is not of
    // what the panel shows now: it puts back no chip there and says
    // nothing of that thread's option.
    const box = boxKey();
    const chip = showPick(item);
    markPicks();
    const value = item.dataset.value;
    // The choice names the panel it was made in (data-for: the session's
    // own row by its start, or the new session's), which slk checks: the
    // two panels hold two choices.
    send('set-session-option', { option, value, for: partSays('for') }, () => {
      if (boxKey() !== box) return;
      unpick(chip);
      draw();
    }, (state) => {
      // slk took a choice its drawing shows already (one taken back
      // before slk answered the first): no new drawing of the chip comes
      // to end what is on its way, so slk's word that it is done does.
      const picks = onItsWay.get(chip)?.picks;
      if (state !== 'done' || boxKey() !== box || picks?.[option] !== value || !slkMarks(option, value)) return;
      delete picks[option];
      if (Object.keys(picks).length) return markPicks();
      unpick(chip);
      draw();
    }, () => (boxKey() === box ? stillSays(option) : ''), null);
  }
  // stillSays is what option still is, by slk's own drawing of its menu
  // ("Mode is still Auto."): a refusal's toast ends with it, since the
  // chip showed the choice from the press on and a message sent meanwhile
  // went by what slk has.
  const stillSays = (option) => {
    const src = dock.querySelector(`.sp-optmenu[data-option="${option}"]`);
    const at = src?.querySelector('.sp-oi[aria-checked="true"] .sp-oil')?.textContent.trim();
    return at ? `${src.getAttribute('aria-label')} is still ${at}.` : '';
  };
  // A choice shows at once on its chip, in the item's own words and
  // shape, dim (aria-busy) as what is on its way: slk's answer comes
  // later, and a press that showed nothing would look lost. It is what
  // the chip shows and nothing else: slk's next drawing of the chip or of
  // its menus (pickedFrom), a refusal, or another thread takes it away
  // (unpick: the piece of its slot the chip is in goes, what slk.keyed
  // keeps or draws anew, and the draw puts slk's own in its place). Each
  // chip has its own (onItsWay, by the chip's option): a refusal of a
  // choice on one chip leaves another chip's choice on its way.
  const onItsWay = new Map();
  const pieceOf = (el) => el.querySelector('.sp-opt')?.dataset.option || '';
  const pickedFrom = (chip) => (newPart() || root)?.querySelector(`:scope > [data-slot] .sp-opt[data-option="${chip}"]`)?.parentElement.innerHTML || '';
  function unpick(name) {
    if (!onItsWay.delete(name)) return;
    const chip = dock.querySelector(`.sp-opt[data-option="${name}"][aria-busy]`);
    [...(chip?.closest('.sp-opts, .sp-foot')?.children || [])].find((c) => c.contains(chip))?.remove();
  }
  // showPick shows item's choice on its chip, and answers the chip's
  // option ('' when nothing is shown).
  function showPick(item) {
    const option = item.dataset.option;
    const chip = optBtn(menuOf(option));
    const says = item.querySelector('.sp-oil');
    if (!chip || !says) return '';
    const shape = says.querySelector('.sp-ois')?.innerHTML || '';
    if (option === chip.dataset.option) {
      chip.querySelector('b').textContent = says.textContent;
      const lead = chip.querySelector('.sp-ico, .sp-mark');
      if (lead && shape) {
        lead.innerHTML = shape;
        lead.className = item.dataset.value === 'bypassPermissions' ? 'sp-mark' : 'sp-ico';
      }
    } else {
      // An option in another's chip (the effort, the speed): its word
      // after the name, where slk draws it; standard speed has none.
      let also = chip.querySelector(`.sp-also[data-option="${option}"]`);
      if (option === 'fast' && item.dataset.value !== 'on') also?.remove();
      else {
        if (!also) {
          also = make('span', 'sp-also');
          also.dataset.option = option;
          chip.insertBefore(also, option === 'effort' ? chip.querySelector('.sp-also, .sp-opens') : chip.querySelector('.sp-opens'));
        }
        also.innerHTML = shape;
        also.append(says.textContent);
      }
    }
    const before = onItsWay.get(chip.dataset.option);
    onItsWay.set(chip.dataset.option, { box: boxKey(), drawn: pickedFrom(chip.dataset.option), picks: { ...(before?.box === boxKey() ? before.picks : null), [option]: item.dataset.value } });
    // The chip carries the page's sign from the press on, until slk's
    // drawing takes the chip's place (unpick): the pressed fill, and the
    // turning arc in its chevron's place, so its shape stays (Bypass
    // permissions' triangle). A chip folded to no chevron (fitControls)
    // has the fill alone.
    slk.sign.off(chip);
    chip.setAttribute('aria-busy', 'true');
    fitControls();
    const opens = chip.querySelector('.sp-opens');
    slk.sign.on(chip, performance.now(), opens?.getClientRects().length ? opens : false);
    return chip.dataset.option;
  }
  // slkMarks says slk's own drawing of option's menu marks value.
  const slkMarks = (option, value) => dock.querySelector(`.sp-optmenu[data-option="${option}"] > .sp-oi[data-value="${CSS.escape(value)}"]`)?.getAttribute('aria-checked') === 'true';
  // markPicks shows a choice on its way in the open menu as its chip
  // shows it: the check is on the row chosen, dim (aria-busy), and off
  // the row slk still marks, from the press on; a row with no choice on
  // its way is checked as slk drew it, so a refusal puts the check back.
  // It marks the rows where they are: no row is drawn anew for it, so
  // none starts its still time over.
  function markPicks() {
    for (const row of menu.querySelectorAll('.sp-oi')) {
      const { option, value } = row.dataset;
      const picked = onItsWay.get(menuOf(option))?.picks[option];
      const on = picked === undefined ? slkMarks(option, value) : picked === value;
      row.setAttribute('aria-checked', String(on));
      row.toggleAttribute('aria-busy', on && picked !== undefined);
    }
  }
  // moveRow moves the keyboard d rows in its column, round its ends;
  // moveColumn to the column d on, on that option's choice.
  function moveRow(d) {
    const at = menuKb.el();
    const of = typing() ? menuFor : at?.dataset.option; // from the search field, among the models it leaves
    const all = [...menu.querySelectorAll('.sp-oi:not([hidden])')].filter((i) => !of || i.dataset.option === of);
    if (all.length) onRow(all[at ? (all.indexOf(at) + d + all.length) % all.length : d > 0 ? 0 : all.length - 1]);
    reveal();
  }
  // moveShape moves the keyboard d shapes on in the mode's row, and
  // stays at its ends.
  function moveShape(d) {
    const all = [...menu.querySelectorAll('.sp-modes .sp-oi:not([hidden])')];
    const to = all[all.indexOf(menuKb.el()) + d];
    if (to) onRow(to);
  }
  function moveColumn(d) {
    const all = columns();
    const to = all[all.indexOf(menuKb.el()?.dataset.option) + d];
    if (!to) return;
    toModes(to === 'mode');
    toColumn(to);
  }
  // A click on an arrow (session.css: its band takes the click, which
  // comes here as a click on the list itself) shows the next row the
  // arrow hides and chooses nothing: no row under an arrow is chosen by a
  // pointer. The rows it moves are judged by the still time as any moved
  // control is.
  function showHidden(list, y) {
    const box = list.getBoundingClientRect();
    const tall = parseFloat(getComputedStyle(list).getPropertyValue('--sp-more'));
    const under = list.querySelector(':scope > .sp-ml')?.getBoundingClientRect().bottom ?? box.top;
    const rows = [...list.querySelectorAll(':scope > .sp-oi')];
    const more = (list.dataset.more || '').split(' ');
    let to = null;
    if (more.includes('below') && y >= box.bottom - list.clientTop - tall) to = rows.find((r) => r.getBoundingClientRect().bottom > box.bottom - list.clientTop - tall);
    else if (more.includes('above') && y >= under && y <= under + tall) to = rows.findLast((r) => r.getBoundingClientRect().top < under + tall);
    if (to) slk.ownScroll(to, (e) => e.scrollIntoView({ block: 'nearest' }));
    sayMore();
  }
  menu.addEventListener('click', (e) => {
    if (e.target === menu || e.target.classList.contains('sp-mc')) showHidden(e.target, e.clientY);
    else if (e.target.closest('.sp-mode')) {
      // The foot's button shows the mode's list and hides it; the keyboard
      // goes with it.
      const on = !modeOpen;
      modeDoor = false;
      // The keyboard goes to the list: the cursor does not stay in the
      // search field, whose ↑, ↓ and Enter are the models'.
      if (on && typing()) slk.cursor(menu);
      if (on) toModes(true);
      else leaveModes();
      if (on) toColumn('mode');
      slk.keyline();
    } else {
      // A shape says its mode's name only under the row: a press on one
      // the words do not name (the list came to show under a pointer at
      // rest, which then did not move) names it and chooses nothing.
      const item = e.target.closest('.sp-oi');
      const shape = item?.dataset.option === 'mode' && modeOpen;
      if (shape && item !== menuKb.el()) {
        onRow(item);
        namedAt = pointedAt = slk.shownStamp();
        slk.toast(`${item.title} is now named under the row. Read it, then click again.`, 'refused');
        slk.keyline();
        return;
      }
      // The name that press put under the row has its still time too.
      if (shape && e.timeStamp - Math.min(namedAt.at, e.timeStamp) < pressStillMs) {
        slk.toast('The name under the row just changed. Read it, then click again.', 'refused');
        return;
      }
      choose(item, e.timeStamp);
    }
  });
  // A press in the menu moves no cursor, but one in the search field,
  // which takes it; a press on the field's cap leaves it where it is.
  menu.addEventListener('mousedown', (e) => {
    if (!e.target.closest('.lfilter') || e.target.closest('kbd')) e.preventDefault();
  });
  // pointTo puts the keyboard on the row the pointer is on. Where that
  // changes the name under the mode's row, Enter's wait starts.
  const pointTo = (item) => {
    const was = modeSays.dataset.of;
    onRow(item);
    if (modeSays.dataset.of !== was) pointedAt = slk.shownStamp();
  };
  // enterShape is Enter on the keyboard's shape of the mode's row.
  function enterShape(t = stillAt()) {
    if (t - Math.min(pointedAt.at, t) < pressStillMs) {
      slk.toast(`The name under the row just changed. Read it, then ${again('Enter')}.`, 'refused');
      return;
    }
    choose(menuKb.el(), t);
  }
  menu.addEventListener('mouseover', (e) => {
    const item = e.target.closest('.sp-oi');
    if (item && slk.pointerMoved()) pointTo(item);
  });
  // The pointer in a shape the keyboard is not on (the list came to show
  // under a pointer at rest, or an arrow key took the keyboard away): its
  // next move inside the shape puts the keyboard on it, so the words
  // under the row name the mode a press there would choose.
  menu.addEventListener('mousemove', (e) => {
    const item = e.target.closest('.sp-modes .sp-oi');
    if (item && item !== menuKb.el() && slk.pointerMoved()) pointTo(item);
  });
  const menuLayer = slk.layer({ name: 'session-option', label: "the session's option menu", rank: slk.rank.menu, open: () => !menu.hidden, el: () => menu, row: () => menuKb.el(), repeats: ['j', 'k'], close: closeMenu });
  menuLayer.mode = slk.mode({
    active: () => !menu.hidden,
    // In the search field the line names what each key does there: ← and
    // → move its caret, Enter chooses only while a model is found, and
    // Esc clears the search or, from an empty field, goes back to the
    // picker (All keys' words, allkeys.js).
    hints: () => (inModes() ? [
      { keys: ['←', '→'], label: 'Move' },
      { keys: ['↵'], label: 'Choose', run: () => enterShape() },
      { keys: ['Esc'], label: leavesModes() ? 'Back' : 'Close', run: escMenu },
    ] : [
      ...(typing() && !found().length ? [] : [{ keys: ['↑', '↓'], label: 'Move' }]),
      ...(columns().length > 1 && !typing() ? [{ keys: ['←', '→'], label: columns().map((o, i) => (i ? offeredNoun(o).toLowerCase() : offeredNoun(o))).join(', ').replace(/, ([^,]*)$/, ' or $1') }] : []),
      ...(typing() && !found().length ? [] : [{ keys: ['↵'], label: 'Choose', run: () => choose(menuKb.el()) }]),
      ...(searchable() && !typing() ? [{ keys: ['/'], label: 'Search', run: search }] : []),
      { keys: ['Esc'], label: !searching() ? (leavesModes() ? 'Back' : 'Close') : searchField.value ? 'Clear' : 'Back', run: escMenu },
    ]),
  });
  // Its keys, ahead of every other while it is open: ↑ ↓ (or j k) move
  // in a list, ← → (or h l) between the lists of a menu that has
  // several, Enter chooses, Esc closes; any other key closes it and does
  // nothing else (y and n answer no ask from here). In the model's
  // picker any other key does nothing and the picker stays: a letter
  // there may be one he meant for its search field, and closing on it
  // would give the rest of the word to the panel (s shows or starts a
  // session). Cmd and Alt keys are the browser's and the page's.
  addEventListener('keydown', (e) => {
    if (slk.top() !== menuLayer || e.isComposing || e.metaKey || e.altKey) return;
    if (e.key === 'Tab') return;
    // In the search field ↑, ↓, Enter and Esc are the picker's, and every
    // other key types.
    const inField = typing();
    if (inField && !['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) return;
    const cols = columns().length > 1;
    // In the mode's row the arrows move among its shapes (↑ and ↓ as ←
    // and →, as on the speed's switch), Enter chooses and Esc leaves;
    // every other key does nothing.
    const own = inModes() ? {
      ArrowRight: () => moveShape(1),
      l: () => moveShape(1),
      ArrowDown: () => moveShape(1),
      j: () => moveShape(1),
      ArrowLeft: () => moveShape(-1),
      h: () => moveShape(-1),
      ArrowUp: () => moveShape(-1),
      k: () => moveShape(-1),
      Enter: () => enterShape(e.timeStamp),
      Escape: escMenu,
    } : {
      ArrowDown: () => moveRow(1),
      j: () => moveRow(1),
      ArrowUp: () => moveRow(-1),
      k: () => moveRow(-1),
      ArrowRight: cols && (() => moveColumn(1)),
      l: cols && (() => moveColumn(1)),
      ArrowLeft: cols && (() => moveColumn(-1)),
      h: cols && (() => moveColumn(-1)),
      '/': searchable() && search,
      Enter: () => choose(menuKb.el(), e.timeStamp, inField),
      Escape: escMenu,
    };
    const fn = (!e.ctrlKey && own[e.key]) || (inField || searchable() ? () => {} : closeMenu);
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
    slk.keyline();
  }, true);

