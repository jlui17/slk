  // ---------- The options' menu ----------

  // offered is every name the page sends for each option: slk's table
  // (internal/claudesession/options.go) and the claude host's (host.py)
  // hold the same, and each refuses any other. bypassPermissions is
  // sent only as the reader's own choice in the mode's menu; slk holds
  // it for the thread's next start or continue alone (docs/fork.md,
  // "Bypass permissions is chosen for one session").
  const offered = {
    model: ['default', 'opus', 'sonnet', 'haiku', 'fable'],
    effort: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
    mode: ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'],
    where: ['folder', 'worktree'],
    chrome: ['on', 'off'],
    fast: ['off', 'on'],
  };
  // The key that opens each option's menu in the panel. None is a key
  // that acts on a thread in the sidebar (slk.pinned.keys: e settles, w
  // snoozes; tools/pagetest/static.mjs holds the two apart): the effort
  // is reached through m, and where it runs is W.
  const optionKeys = { m: 'model', p: 'mode', W: 'where', b: 'chrome' };

  const menu = make('div', 'sp-menu');
  menu.hidden = true;
  menu.tabIndex = -1; // the open menu takes the cursor, as every layer does (page.js, cursorToTop)
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  let menuFor = ''; // the option whose menu is open
  let menuClosedAt = -Infinity; // when the menu last closed, a choice included
  const stillAfterMenu = 400; // ms: the press's still time (page.js, clickStill)
  const menuGap = 6; // px between a chip and its open menu
  const menuKb = slk.rows('session options', () => [...menu.querySelectorAll('.sp-oi:not([hidden])')], (i) => `${i.dataset.option} ${i.dataset.value}`, { wrap: true });
  const optBtn = (o) => dock.querySelector(`.sp-opt[data-option="${o}"]`);
  // menuOf is the option whose button and menu hold option: its own, or
  // the one slk drew it in (the effort is in the model's, as in T3
  // Code's composer). columns is the open menu's options, in order.
  const menuOf = (o) => dock.querySelector(`.sp-optmenu[data-option="${o}"]`)?.dataset.in || o;
  const columns = () => [...new Set([...menu.querySelectorAll('.sp-oi')].map((i) => i.dataset.option))];
  // The mode's list is in the model's picker, as T3 Code's picker has its
  // permissions: a button at the right of the picker's foot says the mode
  // (modeBtn) and shows the list over itself (modeOpen), and the mode's
  // own chip and key open the picker with the list shown (modeDoor). The
  // mode keeps its chip (menuOf), which shows a choice at once, and which
  // is in the box only while the mode is not the default (session.css,
  // data-default); pickerOf is the option whose menu holds option's
  // list. The list is one row of shapes, a mode each, and under it the
  // name and the line of the one the keyboard or the pointer is on
  // (modeSays; the session's mode while the keyboard is elsewhere). Its
  // rows are hidden rows of the picker until it shows: the keyboard
  // reaches no hidden row, and a row that comes to show has its still
  // time from then (page.js, stillLeft).
  let modeOpen = false;
  let modeDoor = false;
  const pickerOf = (o) => (o === 'mode' && optBtn('model') && !optBtn('model').dataset.fixed && dock.querySelector('.sp-optmenu[data-in="model"]') ? 'model' : menuOf(o));
  const menuShows = (o) => (pickerOf(o) === menuOf(o) ? menuFor === o : modeOpen);
  const modeBtn = make('button', 'sp-mode');
  modeBtn.type = 'button';
  modeBtn.setAttribute('aria-haspopup', 'menu');
  const modeOpens = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 9.5 3.5-3.5 3.5 3.5"/></svg>';
  const modeSays = make('p', 'sp-msay');
  const inModes = () => modeOpen && !typing() && menuKb.el()?.dataset.option === 'mode';
  // sayMode shows the name and the line under the shapes. Every mode's
  // words lie in the one place, one of them showing (session.css): the
  // place is as tall as the tallest of them at the box's width, and no
  // taller, so the box is one height and no shape moves as the keyboard
  // does.
  function sayMode() {
    const list = menu.querySelector('.sp-modes');
    if (!list || !modeOpen) return;
    if (list.lastElementChild !== modeSays) list.append(modeSays); // under the shapes, also once slk drew more of them
    const wordsOf = (row) => [row.title, row.querySelector('.sp-oin')?.textContent || ''];
    const all = JSON.stringify([...list.querySelectorAll('.sp-oi')].map((row) => [row.dataset.value, ...wordsOf(row)]));
    if (modeSays.dataset.all !== all) {
      modeSays.dataset.all = all;
      modeSays.replaceChildren(...JSON.parse(all).map(([value, name, line]) => {
        const words = make('span', 'sp-mof');
        words.dataset.value = value;
        words.append(Object.assign(make('b', ''), { textContent: name }), line);
        return words;
      }));
    }
    const row = inModes() ? menuKb.el() : list.querySelector('.sp-oi[aria-checked="true"]');
    // The name of a mode that is not the session's is quiet (session.css).
    modeSays.toggleAttribute('data-preview', !!row && row.getAttribute('aria-checked') !== 'true');
    modeSays.dataset.of = row ? wordsOf(row).join('\n') : '\n';
    for (const words of modeSays.children) words.toggleAttribute('data-on', words.dataset.value === row?.dataset.value);
  }
  // onRow puts the keyboard on a row of the open menu.
  const onRow = (el) => {
    const at = menuKb.set(el);
    sayMode();
    return at;
  };
  // showModes shows the mode's list in the open picker, or hides it, as
  // modeOpen says: every draw of the picker applies it again.
  function showModes() {
    const list = menu.querySelector('.sp-modes');
    if (!list) modeOpen = false;
    if (!list) return;
    list.hidden = !modeOpen;
    for (const row of list.querySelectorAll('.sp-oi')) {
      row.hidden = !modeOpen;
      if (!modeOpen) row.classList.remove('at');
    }
    modeBtn.setAttribute('aria-expanded', String(modeOpen));
    // The mode's chip is marked open while its list shows, as the
    // model's is while its picker does.
    if (modeOpen) optBtn('mode')?.setAttribute('aria-expanded', 'true');
    else optBtn('mode')?.removeAttribute('aria-expanded');
    sayMode();
  }
  // toModes shows the list, or hides it, in the open picker: a change of
  // the picker under the pointer, which starts its still time.
  function toModes(on) {
    if (modeOpen === on || !menu.querySelector('.sp-modes')) return;
    modeOpen = on;
    showModes();
    fitModes();
    menuChangedAt = slk.shownStamp();
  }
  // fitMode says the mode on the foot's button by its name where that
  // fits whole on the switch's line, else by its shape alone, never by a
  // part of the name ("Accept" on a button at a popup's foot reads as the
  // button that confirms it); and where the shape alone has no room
  // either (a picker under some 270 px wide), the speed's noun gives its
  // own (session.css, data-fold). The button's title says the name whole.
  function fitMode() {
    const foot = modeBtn.parentElement;
    if (!foot) return;
    // Its right edge stands at the foot's, inside the foot's padding, while
    // it fits; a button too wide for the line ends past that.
    const end = foot.getBoundingClientRect().right - parseFloat(getComputedStyle(foot).paddingRight);
    // What a running session's speed is set to gives way before the
    // button does, its name cut short: the button folds for that too.
    const set = foot.querySelector('.sp-oset .sp-oil');
    for (const fold of ['', '1', '2']) {
      if (fold) modeBtn.dataset.fold = fold;
      else delete modeBtn.dataset.fold;
      if (modeBtn.getBoundingClientRect().right <= end + 0.5 && !(set && set.scrollWidth > set.clientWidth)) break;
    }
  }
  // fitModes lays the mode's box over the lists (session.css). It takes
  // the picker's inner width where a model's name would show in part
  // beside it (sp-mfull). It is as tall as what is in it where its top
  // edge then stands at the top of a row of both lists: the stylesheet
  // makes it three of the usual rows tall. Else (the closer rows of a
  // short window, a list that scrolled, words on two lines in a narrow
  // picker) the edge goes up to the next row's top, under a row's height
  // away, so it crosses no word of a list. Its heading, its shapes and
  // its words stay together at its top, and the room it gains is its
  // padding under the words. A box taller than the lists is over the
  // search field and has nothing to cross.
  function fitModes() {
    const box = menu.querySelector('.sp-modes');
    if (!box || box.hidden) return;
    const lists = [...menu.querySelectorAll('.sp-mc')].slice(0, 2);
    if (lists.length < 2) return;
    box.style.paddingBottom = '';
    menu.classList.remove('sp-mfull');
    const wordsOf = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect();
    };
    const names = [...lists[0].querySelectorAll('.sp-oi:not([hidden]) > .sp-oil, .sp-nofind:not([hidden])')].map((el) => wordsOf(el).right);
    if (box.getBoundingClientRect().left < Math.max(0, ...names) + 8) menu.classList.add('sp-mfull');
    const b = box.getBoundingClientRect();
    const area = lists[0].getBoundingClientRect();
    if (b.top <= area.top + 0.5) return;
    const under = lists.map((l) => ({ at: l.getBoundingClientRect(), head: l.querySelector(':scope > .sp-ml')?.getBoundingClientRect().bottom ?? area.top, rows: [...l.querySelectorAll(':scope > .sp-oi:not([hidden]), :scope > .sp-nofind:not([hidden])')].map((r) => r.getBoundingClientRect()) }))
      .filter((l) => l.at.left < b.right && l.at.right > b.left && l.rows.length);
    // y is a clean place for the edge in a list: the top of one of its
    // rows that shows under its heading, or under its last row.
    const clean = (l, y) => y >= l.rows.at(-1).bottom - 1 || l.rows.some((r) => Math.abs(r.top - y) < 1 && r.top >= l.head - 1);
    const tops = under.flatMap((l) => l.rows.map((r) => r.top)).filter((y) => y <= b.top + 0.5 && y > area.top).sort((x, y) => y - x);
    const to = tops.find((y) => under.every((l) => clean(l, y))) ?? area.top;
    const grow = b.top - to;
    if (grow >= 0.5) box.style.paddingBottom = `${parseFloat(getComputedStyle(box).paddingBottom) + grow}px`;
  }
  const offeredNoun = (o) => dock.querySelector(`.sp-optmenu[data-option="${o}"]`)?.getAttribute('aria-label') || '';
  // toColumn puts the keyboard on option's choice in the open menu.
  // reveal brings the keyboard's row into view in a list that scrolls (a
  // window too short for the menu whole): the menu itself, or the row's
  // own list of the model's picker (session.css), under the heading that
  // stays in place (scroll-padding).
  const wholeOf = new WeakMap(); // a picker row's name, whole, by the element that shows it
  // The mode's list, where it scrolls, shows its end: the shapes and the
  // words under them (modeSays), its heading out of view.
  const reveal = () => {
    const at = menuKb.el();
    const list = at?.closest('.sp-mc, .sp-modes') || menu;
    if (at && list.scrollHeight > list.clientHeight) slk.ownScroll(list.contains(modeSays) ? modeSays : at, (e) => e.scrollIntoView({ block: 'nearest' }));
    sayMore();
  };
  // sayMore marks the edges of each list that hide rows, above and below:
  // session.css draws an arrow at each.
  function sayMore() {
    for (const list of [menu, ...menu.querySelectorAll('.sp-mc')]) {
      const more = [list.scrollTop > 1 && 'above', list.scrollHeight - list.clientHeight - list.scrollTop > 1 && 'below'].filter(Boolean).join(' ');
      if ((list.dataset.more || '') !== more) list.dataset.more = more;
    }
  }
  // A scroll does not bubble: the lists' are heard on their way down. A
  // list that scrolled has other rows under the mode's box (fitModes).
  menu.addEventListener('scroll', (e) => {
    sayMore();
    if (e.target.classList?.contains('sp-mc')) fitModes();
  }, { capture: true, passive: true });
  const toColumn = (o) => {
    onRow(menu.querySelector(`.sp-oi[data-option="${o}"][aria-checked="true"]:not([hidden])`) || menu.querySelector(`.sp-oi[data-option="${o}"]:not([hidden])`));
    reveal();
  };

  // The model's picker has a search field at its top, as T3 Code's has:
  // / puts the cursor in it (a click too), and what he types leaves the
  // models whose name holds each word of it, case aside, with the
  // keyboard on the one he named (landOn); "No models found." when none
  // does. It is the
  // channel list's filter field (listfilter.js), as All keys' is
  // (allkeys.js): in it ↑ and ↓ move among the models left, Enter chooses
  // and every other key types; Esc clears the search and leaves the
  // field, and Esc again closes the picker. The efforts and the speed
  // are not searched. The picker opens with the cursor on it, not in the
  // field: its keys move as in every other menu until / is pressed.
  const searchBox = make('label', 'lfilter');
  searchBox.id = 'sp-search';
  searchBox.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>'
    + '<input type="text" placeholder="Search models" aria-label="Search models" autocomplete="off" spellcheck="false"><kbd>/</kbd><kbd>Esc</kbd>';
  const searchField = searchBox.querySelector('input');
  const noneFound = make('p', 'sp-nofind');
  noneFound.textContent = 'No models found.';
  const searchable = () => searchBox.parentElement === menu && !menu.hidden;
  const typing = () => document.activeElement === searchField;
  const searching = () => searchable() && (typing() || !!searchField.value);
  const found = () => [...menu.querySelectorAll(`.sp-oi[data-option="${menuFor}"]:not([hidden])`)];
  // narrow leaves the picker's models the field's text finds: a name is
  // read whole, as its row's title says it where the row cuts it, with
  // the word beside it after it ("default" finds the model Default runs).
  const typedWords = () => searchField.value.toLowerCase().split(/\s+/).filter(Boolean);
  const nameOf = (row) => {
    const name = row.querySelector('.sp-oil');
    return [wholeOf.get(name) || name?.textContent || '', row.querySelector('.sp-otag')?.textContent || ''].join(' ').trim().toLowerCase();
  };
  function narrow() {
    if (!searchable()) return;
    const words = typedWords();
    for (const row of menu.querySelectorAll(`.sp-oi[data-option="${menuFor}"]`)) {
      const name = nameOf(row);
      row.hidden = !words.every((w) => name.includes(w));
      // menuKb marks the rows left only: a row narrowed away is not the
      // keyboard's when it comes back.
      if (row.hidden) row.classList.remove('at');
    }
    noneFound.hidden = found().length > 0;
  }
  // landOn puts the keyboard on the model he named: the first one left
  // whose name starts with what he typed ("s" is Sonnet 5.5, not Opus
  // 5.6 above it), else the first one left; with nothing
  // typed, the session's model, as the picker opens. The rows keep their
  // order.
  function landOn() {
    const typed = typedWords().join(' ');
    if (!typed) return toColumn(menuFor);
    const rows = found();
    onRow(rows.find((row) => nameOf(row).startsWith(typed)) || rows[0] || null);
    reveal();
  }
  // typedLeft is the models his own typing in the field left (every one,
  // so the one landOn put the keyboard on and any ↑ or ↓ takes it to),
  // each with the box it then had: Enter on one acts at once (choose),
  // as Jump's and All keys' Enter does on what a search found, since the
  // row is where his own letters put it. Only his input in the field
  // writes it, and it holds for a row only while the row is where it was
  // then.
  // menuChangedAt is when the picker last opened, moved, or had a row
  // drawn anew by slk (drawMenu), as the page's still rule counts it:
  // from when the change is on screen (slk.shownStamp), not from the
  // draw. None of those is his typing, and Enter inside the still time
  // of one is refused as before, whatever he typed since.
  let typedLeft = new WeakMap();
  let menuChangedAt = { at: -Infinity };
  // A press on the mode's row waits when the name under the row was
  // changed by something other than the device he presses with. namedAt
  // is when a press on a shape last put that shape's name under the row
  // (the menu's click, for a pointer at rest): a click on a shape inside
  // the still time from then chooses nothing. pointedAt is when the
  // pointer last changed the name, by that press or by coming onto a
  // shape (pointTo): Enter inside the still time from then chooses
  // nothing (enterShape). A click on a shape the pointer came onto is his
  // own aim at a shape he sees, and waits for neither.
  let namedAt = { at: -Infinity };
  let pointedAt = { at: -Infinity };
  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height].map(Math.round).join(' ');
  };
  const leftByTyping = (item, t) => typedLeft.get(item) === boxOf(item) && t - menuChangedAt.at >= stillAfterMenu;
  searchField.addEventListener('input', () => {
    const his = slk.inAct();
    narrow();
    landOn();
    typedLeft = new WeakMap();
    if (his) for (const row of found()) typedLeft.set(row, boxOf(row));
    slk.keyline();
  });
  // search puts the cursor in the field, with the keyboard among the
  // models: on its row there, or on the session's model.
  const search = () => {
    toModes(false);
    if (menuKb.el()?.dataset.option !== menuFor) toColumn(menuFor);
    slk.cursor(searchField, null, { all: true });
  };
  // endSearch clears the search and takes the cursor out of the field,
  // to the picker; the keyboard stays on its row, or goes to the model
  // chosen when the search left none.
  function endSearch() {
    searchField.value = '';
    typedLeft = new WeakMap();
    narrow();
    if (!menuKb.el()) toColumn(menuFor);
    slk.cursor(menu);
  }
  // Esc from the mode's list goes back to the picker it was opened in;
  // from the list the mode's own chip or key opened, it closes the
  // picker, as it closed the mode's menu.
  const leavesModes = () => modeOpen && !modeDoor;
  function leaveModes() {
    toModes(false);
    toColumn(columns().filter((o) => o !== 'mode').at(-1));
  }
  const escMenu = () => (searching() ? endSearch() : leavesModes() ? leaveModes() : closeMenu());
  // The cursor comes into the field by a click, or by Tab, while the
  // mode's list shows: the list goes and the keyboard is on the session's
  // model, as after / (search), so ↑, ↓ and Enter in the field act among
  // the models and never on a mode.
  searchField.addEventListener('focus', () => {
    if (!modeOpen) return;
    toModes(false);
    toColumn(menuFor);
    slk.keyline();
  });
  // A click on the field's cap is its key, / or Esc (allkeys.js).
  searchBox.addEventListener('click', (e) => {
    const cap = e.target.closest('kbd');
    if (!cap) return;
    e.preventDefault(); // the label's own click puts the cursor in the field
    (cap.textContent === 'Esc' ? escMenu : search)();
    slk.keyline();
  });

  // openMenu opens the menu that holds option, with the keyboard on the
  // thread's choice of it, inside his act.
  function openMenu(option) {
    const own = menuOf(option);
    const of = pickerOf(option);
    if (!shows() || !optBtn(own) || connecting()) return;
    // A fixed option (Where or Chrome while a session runs, Chrome on a
    // Mac without it) opens nothing; its title says why, and its key says
    // the same, plainly: nothing is wrong.
    if (optBtn(own).dataset.fixed) {
      slk.toast(`${optBtn(own).title.replace(/ \(\w\)$/, '')}.`);
      return;
    }
    closeMenu();
    menuFor = of;
    modeOpen = modeDoor = of !== own;
    menu.hidden = false;
    searchField.value = '';
    typedLeft = new WeakMap();
    drawMenu();
    menuChangedAt = slk.shownStamp();
    toColumn(option);
    if (searchable()) slk.cursor(menu); // where the page would put it in the field (page.js, placeIn)
    slk.keyline();
  }
  // Each option's menu is a row of the list of actions (slk.runnable):
  // the key line names the options' keys together ("m p Model, mode")
  // with nothing to run, and a row opens the menu its key opens. An
  // option that is set (Where and Chrome while a session runs) has no
  // row: its key only says so. While slk is connecting to the session
  // no option opens, and none has a row.
  const optionRows = { model: 'Choose the model and effort…', mode: 'Choose the permission mode…', where: 'Choose where it runs…', chrome: 'Choose the Chrome setting…' };
  slk.more((place) => (place !== 'session' ? [] : Object.entries(optionKeys)
    .filter(([, o]) => !connecting() && optBtn(menuOf(o)) && !optBtn(menuOf(o)).dataset.fixed)
    .map(([k, o]) => ({ label: optionRows[o], keys: [k], run: () => here() && openMenu(o) }))));
  // The follow has no letter (Tab reaches it): while it shows it is a
  // row of the list of actions with no key, which presses it as a click
  // does (start: his own act, on a button and a row that held still).
  slk.more((place) => (place === 'session' && followShown() ? [{ label: 'Follow this thread', keys: [], run: () => here() && start(followBtn()) }] : []));
  // Beside a stopped session his message would continue, a new session
  // is a row of the list of actions with no key, and nothing in the
  // panel: it shows the panel as a new session's (newSession), and while
  // that shows, the row is the way back to the stopped one.
  slk.more((place) => {
    if (place !== 'session') return [];
    if (newPart()) return [{ label: 'Back to the stopped session', keys: [], run: () => here() && toSession() }];
    return offersNew() ? [{ label: 'Start a new session', keys: [], run: () => here() && newSession() }] : [];
  });
  function closeMenu() {
    if (menu.hidden) return;
    menuClosedAt = performance.now();
    menu.hidden = true;
    underMenu = false;
    fitPlaceholder();
    optBtn(menuFor)?.removeAttribute('aria-expanded');
    optBtn('mode')?.removeAttribute('aria-expanded');
    menuFor = '';
    modeOpen = modeDoor = false;
    slk.keyline();
  }
  // drawMenu draws the open menu from the items slk drew last; an item
  // drawn as before keeps its element, and so its still time.
  function drawMenu() {
    if (menu.hidden) return;
    // What the picker is before the draw: where it is and which rows it
    // has, by their elements (one drawn as before keeps its own).
    const shape = () => [boxOf(menu), ...menu.querySelectorAll('.sp-oi')];
    const was = shape();
    const btn = optBtn(menuFor);
    const srcs = [...dock.querySelectorAll(`.sp-optmenu[data-option="${menuFor}"], .sp-optmenu[data-in="${menuFor}"]`)];
    if (!btn || !srcs.length) return closeMenu();
    // A list has its noun over it, but for the chip that says its noun
    // itself (Where, Chrome: .sp-on): the menu opens right over the word.
    const list = (src) => {
      const items = [...src.children].map((c) => c.cloneNode(true));
      if (btn.querySelector('.sp-on')) return items;
      const lab = make('p', 'sp-ml');
      lab.dataset.key = `lab-${src.dataset.option}`;
      lab.textContent = src.getAttribute('aria-label') || '';
      return [lab, ...items];
    };
    // One option: its list. More (the model, its effort and its speed): a
    // list each, the first the menu's own; session.css puts the first two
    // side by side and the speed under both, as T3 Code's model picker.
    const cols = srcs.length > 1;
    menu.classList.toggle('sp-cols', cols);
    if (!cols) slk.keyed(menu, list(srcs[0]));
    else {
      // The picker's search field is the page's own, first in it: slk's
      // drawing of the lists leaves it, and the "No models found." line
      // at the models' foot, as they are, and the search is applied to the
      // rows drawn anew.
      // The mode's list is the picker's last piece, over its foot's right
      // end (session.css), and the foot's last piece is the button that
      // shows it, the page's own as the search field is.
      const group = (src, cls) => {
        const col = make('div', cls);
        col.setAttribute('role', 'group');
        col.setAttribute('aria-label', src.getAttribute('aria-label') || '');
        col.append(...list(src));
        return col;
      };
      // A shape says its mode's name in its title and its label, and its
      // line as its description.
      const shapes = (src) => {
        const col = group(src, 'sp-modes');
        for (const row of col.querySelectorAll('.sp-oi')) {
          row.title = row.querySelector('.sp-oil').textContent;
          row.setAttribute('aria-label', row.title);
          row.setAttribute('aria-description', row.querySelector('.sp-oin')?.textContent || '');
        }
        return col;
      };
      const modes = pickerOf('mode') === menuFor && dock.querySelector('.sp-optmenu[data-option="mode"]');
      slk.keyed(menu, [searchBox, ...srcs.map((src) => group(src, 'sp-mc')), ...(modes ? [shapes(modes)] : [])], undefined, (el) => el.classList.contains('sp-mc') || el.classList.contains('sp-modes'));
      menu.querySelector('.sp-mc').append(noneFound);
      // The foot is the speed's list, which slk draws for every model
      // (sessionoptions.go).
      const foot = [...menu.querySelectorAll('.sp-mc')].at(-1);
      if (!modes) modeBtn.remove();
      else if (foot.lastElementChild !== modeBtn) foot.append(modeBtn);
      narrow();
    }
    menu.setAttribute('aria-label', btn.title.replace(/ \(\w\)$/, ''));
    btn.setAttribute('aria-expanded', 'true');
    markPicks();
    // The foot's button says the mode as the list marks it, a choice on
    // its way included, by its shape and its name; where the list marks
    // none (a config that names Bypass permissions, which he has not
    // chosen), the mode its chip says. It is drawn anew only when that
    // changes.
    const shapeRows = [...menu.querySelectorAll('.sp-modes .sp-oi')];
    const chipSays = optBtn('mode')?.querySelector('b')?.textContent || '';
    const mode = shapeRows.find((row) => row.getAttribute('aria-checked') === 'true') || shapeRows.find((row) => row.title === chipSays);
    const says = mode ? mode.dataset.value : `:${chipSays}`;
    if (shapeRows.length && modeBtn.dataset.says !== says) {
      modeBtn.dataset.says = says;
      modeBtn.dataset.value = mode?.dataset.value || '';
      const name = mode ? mode.title : chipSays;
      modeBtn.replaceChildren(...(mode ? [mode.querySelector('.sp-ois').cloneNode(true)] : []), Object.assign(make('span', 'sp-mname'), { textContent: name }));
      modeBtn.insertAdjacentHTML('beforeend', modeOpens);
      modeBtn.title = name;
      modeBtn.setAttribute('aria-label', `${offeredNoun('mode')}: ${name}`);
    }
    // Before a session a list that marks no mode says so beside its noun:
    // a config that names Bypass permissions, which he has not chosen,
    // starts nothing until he chooses one here.
    const noun = menu.querySelector('.sp-modes > .sp-ml');
    const nounSays = offeredNoun('mode') + (!running() && !shapeRows.some((row) => row.getAttribute('aria-checked') === 'true') ? ' · none chosen yet' : '');
    if (noun && noun.textContent !== nounSays) noun.textContent = nounSays;
    showModes();
    menuKb.mark();
    sayMode();
    // A search keeps the keyboard on a model while one is left: when slk
    // took its row away, it goes where what he typed puts it (landOn),
    // not to none as in a list (slk.rows), where Enter would do nothing
    // under a key line that says Choose. slk put that row there, so its
    // still time holds for Enter.
    if (searching() && !menuKb.el()) landOn();
    // A popover over its chip, 6 px above it (slk.placeLayer): its left
    // edge at the chip's where it then ends inside the box, else its
    // right edge at the box's, so every menu too wide for that ends at
    // one edge. It is at most as wide as the box, so it never hangs off
    // the panel (session.css draws the model's picker in less width),
    // and takes at most the room between the thread's header and its
    // chip, scrolling inside itself when it is taller (a short window):
    // it is whole or it scrolls, never off the window. The box has no
    // hint while a menu lies over it.
    const a = btn.getBoundingClientRect();
    const head = document.getElementById('head').getBoundingClientRect();
    const box = fieldRow.getBoundingClientRect();
    menu.style.maxWidth = `${box.width}px`;
    // The foot folds at that width before the picker is placed: a fold
    // can give the speed's line a second line, and the picker is placed
    // by the height it then has.
    fitMode();
    menu.style.maxHeight = `${Math.max(0, a.top - menuGap - Math.max(8, head.bottom < a.top ? head.bottom + 4 : 0))}px`;
    const edge = box.right;
    const fromChip = a.left + menu.offsetWidth <= edge;
    const beside = fromChip ? btn : { getBoundingClientRect: () => ({ top: a.top, bottom: a.bottom, left: a.left, right: edge }) };
    slk.placeLayer(menuLayer, { beside, side: 'over', align: fromChip ? 'left' : 'right', gap: menuGap });
    // A name too long for its row of the picker is cut as the chip's is
    // (cutAtWord), and the row's title says it whole.
    for (const l of menu.querySelectorAll('.sp-mc .sp-oi > .sp-oil')) {
      if (l.childElementCount) continue;
      if (!wholeOf.has(l)) wholeOf.set(l, l.textContent);
      // The word beside the name gives way before the name is cut.
      const tag = l.parentElement.querySelector('.sp-otag');
      if (tag) {
        l.textContent = wholeOf.get(l);
        tag.hidden = false;
        tag.hidden = l.scrollWidth > l.clientWidth;
      }
      cutAtWord(l, wholeOf.get(l));
      if (l.textContent === wholeOf.get(l)) l.parentElement.removeAttribute('title');
      else l.parentElement.title = wholeOf.get(l);
    }
    sayMore();
    fitModes();
    const m = menu.getBoundingClientRect();
    const f = field.getBoundingClientRect();
    underMenu = f.left < m.right && m.left < f.right && f.top < m.bottom && m.top < f.bottom;
    fitPlaceholder();
    const now = shape();
    if (now.length !== was.length || now.some((x, i) => x !== was[i])) menuChangedAt = slk.shownStamp();
  }
  addEventListener('resize', () => drawMenu());

