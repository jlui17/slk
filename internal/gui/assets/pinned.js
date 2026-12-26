// The pinned threads' sidebar (docs/fork.md, "Pinned threads"): the
// threads the reader pinned, as slk orders, words and times them (the
// pinned part, internal/gui/pinned.go), in the frame's #pinned slot. The
// t3 look draws it, in a view of the frame (look-t3-pinned.css); the slk
// look draws none of it. This script sorts, words and times nothing: it
// draws what slk sent, keeps what is the page's own (which shelf is
// open, how much of Settled shows, the keyboard's row, the menus), and
// sends the actions on a pinned thread.
//
// The keyboard is in the sidebar or not, a state of the page's own, as
// in the channel list (list.js): h at the left edge of the columns moves
// it here (columns.js), Esc moves it back to the messages. While it is
// here: j and k (or the arrows), g g and G (or Home and End) and the
// page keys move its row; Enter or Space opens the
// thread, folds or opens a shelf, does what a nav row says, or on the
// sessions line (stage 2) opens the sessions list, whose Enter opens a
// session's thread with its panel; e settles or un-settles, w snoozes
// (its menu) or wakes, f unpins, s opens the row's thread with its
// Claude Code panel (session.js); [ and ] open
// the previous or next thread. [ and ] also work from the thread view,
// and u, wherever the keyboard is, undoes the move a toast names.
// T on a row opens its group menu (move it to a group, a new group, or
// out of its group), and on a group's header that group's menu (Rename,
// Icon, Ungroup); Enter on a header folds or unfolds the group, which is
// the page's own, kept in a cookie by workspace and group. The keys are
// slk.pinned.keys (look-t3-pinned.js).
//
// slk's part draws when it comes, as every part does: a click whose row
// slk drew again under the press is refused (page.js, the press judge).
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const slot = document.getElementById('pinned');
  const keys = slk.pinned.keys;
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  const visible = (el) => !!el && el.getClientRects().length > 0;

  let root = null; // the part's .pn as drawn, or null while slk draws none
  let inSide = false; // the keyboard is in the sidebar
  let openShelf = ''; // the one open shelf ('' for none), the page's own
  let chunksShown = 1; // how many of Settled's chunks show while it is open
  let lastOpen = null; // the open thread's key at the last draw
  let drawnOnce = false; // a part with rows was drawn since the page loaded
  let notice = null; // { id, at, left, from }: the notice shown, when the page first showed it, its time left, and since when that runs (0: held)
  let noticeTimer = 0;
  let pendingUndo = null; // { key, since }: the row an Undo brings back, for the keyboard
  let folded = new Set(); // the folded groups' ids of the workspace drawn, the page's own
  let foldedTeam = null; // the workspace folded is read for

  // shown says the sidebar is on screen: slk draws it and the frame's
  // view shows its slot.
  const shown = () => !!root && visible(slot);
  // reachable says the keyboard can go into the sidebar: it shows, at
  // every width (picker.css).
  const reachable = shown;
  const stops = () => [...slot.querySelectorAll('.pn-stop')].filter(visible);
  const stopKey = (el) => el.dataset.key || `nav:${el.dataset.nav}`;
  const threadRows = () => [...slot.querySelectorAll('.pn-row:not([data-early])')].filter(visible);
  const rowByKey = (key) => (key ? threadRows().find((r) => r.dataset.key === key) || null : null);
  // stopByKey is a thread's row or a group's header that shows, by its
  // key: what a menu was opened for.
  const stopByKey = (key) => (key ? [...slot.querySelectorAll('.pn-row, .pn-ghead')].filter(visible).find((r) => stopKey(r) === key) || null : null);
  // kb is the keyboard's row in the sidebar, kept by what it is (a
  // thread's "C/ts", a nav row, a shelf's header), so a row that moves
  // keeps it (page.js slk.rows).
  const kb = slk.rows('pinned', stops, stopKey);

  // ---------- Late arrivals ----------

  // The thread slk opens for Enter or a click on a row: the frame shows
  // the thread view, and the keyboard goes to the thread, once slk has
  // opened it and only while the reader did nothing since.
  const opened = slk.late('pinned open', { asks: ['open-pinned-thread'] });
  // The row an Undo brings back: the keyboard goes onto it, under the
  // same rule.
  const undone = slk.late('pinned undo', { asks: ['undo-thread-move'] });
  // The page lands his keys on what an Undo brings back (this row, or the
  // picker's row, picker.js), though slk's place does not move: W2 takes
  // its commit as a mover's (page.js, pageLands).
  slk.pageLands.add('undo-thread-move');

  // ---------- Drawing ----------

  slk.part('pinned', (html) => draw(html.firstElementChild || null));

  // partKey names an element of the part by what it is (a thread's row,
  // a shelf, a nav row), and holdsRows is a box slk draws rows in, whose
  // rows are applied inside it (pinnedHTML, internal/gui/pinned.go). A
  // thread's row is applied inside it too: a title that lands changes its
  // .ttl alone, and the row stays the element a press is on its way to.
  // The "Not pinned" part (its label and its box) has a name of its own:
  // it comes and goes, and the elements after it keep theirs.
  const partKey = (el) => el.dataset.key || (el.dataset.shelf && `shelf ${el.dataset.shelf}`) || (el.dataset.nav && `nav ${el.dataset.nav}`) || (el.matches('.pn-group') && `group ${el.dataset.group}`)
    || (el.matches('.pn-unlab') && 'unpinned label') || (el.matches('.pn-unpinned') && 'unpinned') || '';
  const holdsRows = (el) => el.matches('.pn, .pn-unpinned, .pn-list, .pn-foot, .pn-shelf, .pn-srows, .pn-chunk, .pn-group, .pn-grows, .pn-row');

  function draw(next) {
    const listTop = slot.querySelector('.pn-list')?.scrollTop ?? 0;
    const shelfTop = slot.querySelector('.pn-shelf.open .pn-srows')?.scrollTop ?? 0;
    if (!next) {
      root = null;
      drawNotice();
      lastOpen = null;
      slot.replaceChildren();
      frameEl.classList.remove('has-pinned', 'row-ahead');
      closeMenus();
      leave();
      return;
    }
    // Another workspace's sidebar starts afresh.
    if (root?.dataset.team !== next.dataset.team) {
      openShelf = '';
      chunksShown = 1;
      pendingUndo = null;
      kb.set(null);
    }
    readFolded(next.dataset.team);
    // Keyed (slk.keyed): a row slk drew as before keeps its element, so
    // only a row that changed or moved is new to the reader's press.
    slk.keyed(slot, [next], partKey, holdsRows);
    root = slot.firstElementChild;
    // The frame says the sidebar is drawn (picker.css styles Slack's list
    // by it, resize.css the sidebar's divider and rail). A :has() on the
    // frame did the same, and every message that arrived, every j and
    // every letter typed then restyled a large share of the page.
    frameEl.classList.toggle('has-pinned', !!root);
    applyOwn();
    nameActs();
    const list = slot.querySelector('.pn-list');
    if (list) slk.ownScroll(list, (l) => { l.scrollTop = listTop; });
    const shelf = slot.querySelector('.pn-shelf.open .pn-srows');
    if (shelf) slk.ownScroll(shelf, (l) => { l.scrollTop = shelfTop; });
    markCuts();
    drawNotice();
    keyToUndone();
    kb.mark();
    // Opening a thread, by any way in, scrolls the list just far enough
    // to show its row.
    if (root.dataset.open !== lastOpen) {
      lastOpen = root.dataset.open;
      reveal(rowByKey(lastOpen));
    }
    redrawMenus();
    placeField();
    title();
    drawnOnce = true;
  }

  // ---------- Thread groups: folded or not ----------

  // The folded groups are kept in a cookie, by workspace, as look-t3.js
  // keeps the look: slk's page server takes a free port each start, and
  // the browser keeps localStorage per port. A group that no longer
  // holds a pinned thread is forgotten at the next fold.
  // The open shelf is kept beside them, in a cookie of its own, by
  // workspace: what the reader opened or folded in the sidebar is still
  // so after a reload.
  const foldKey = 'slk.page.folded';
  const shelfKey = 'slk.page.shelf';
  function kept(name) {
    try {
      const v = document.cookie.split('; ').find((c) => c.startsWith(name + '='))?.slice(name.length + 1);
      const all = v ? JSON.parse(decodeURIComponent(v)) : {};
      return all && typeof all === 'object' ? all : {};
    } catch {
      return {};
    }
  }
  function keep(name, all) {
    try {
      document.cookie = `${name}=${encodeURIComponent(JSON.stringify(all))}; path=/; max-age=${400 * 86400}; samesite=strict`;
    } catch {}
  }
  function readFolded(team) {
    if (team === foldedTeam) return;
    foldedTeam = team;
    const ids = kept(foldKey)[team];
    folded = new Set(Array.isArray(ids) ? ids.map(String) : []);
    const shelf = kept(shelfKey)[team];
    openShelf = typeof shelf === 'string' ? shelf : '';
  }
  function storeFolded() {
    const all = kept(foldKey);
    const known = new Set([...(root?.querySelectorAll(':scope > .pn-groups > .pn-gi') || [])].map((g) => g.dataset.group));
    folded = new Set([...folded].filter((id) => known.has(id)));
    if (folded.size) all[foldedTeam] = [...folded];
    else delete all[foldedTeam];
    keep(foldKey, all);
  }
  function storeShelf() {
    const all = kept(shelfKey);
    if (openShelf) all[foldedTeam] = openShelf;
    else delete all[foldedTeam];
    keep(shelfKey, all);
  }

  // toggleGroup folds sec, a group's block, or unfolds it. A folded
  // group shows its header and, as a folded shelf does, the open
  // thread's row.
  function toggleGroup(sec) {
    const id = sec.dataset.group;
    if (folded.has(id)) folded.delete(id);
    else folded.add(id);
    storeFolded();
    applyOwn();
    kb.mark();
  }

  // applyOwn applies what is the page's own to the rows slk drew: the
  // open shelf (only one at a time), how much of Settled shows, and
  // which nav row the frame's view is.
  function applyOwn() {
    if (!root) return;
    const shelves = [...root.querySelectorAll('.pn-shelf')];
    if (!shelves.some((s) => s.dataset.shelf === openShelf)) openShelf = '';
    for (const sec of shelves) {
      const open = sec.dataset.shelf === openShelf;
      sec.classList.toggle('open', open);
      sec.querySelector(':scope > .pn-shead').setAttribute('aria-expanded', String(open));
      for (const c of sec.querySelectorAll('.pn-chunk')) c.hidden = open && Number(c.dataset.chunk) >= chunksShown;
      for (const b of sec.querySelectorAll('.pn-showmore')) b.hidden = Number(b.dataset.chunk) !== chunksShown;
    }
    for (const sec of root.querySelectorAll('.pn-group')) {
      const f = folded.has(sec.dataset.group);
      sec.classList.toggle('folded', f);
      sec.querySelector(':scope > .pn-ghead').setAttribute('aria-expanded', String(!f));
    }
    const view = frameEl.dataset.view || '';
    for (const n of root.querySelectorAll('.pn-nav')) {
      const on = (n.dataset.nav === 'slack' && view === 'slack') || (n.dataset.nav === 'new' && view === 'pick');
      if (on) n.setAttribute('aria-current', 'true');
      else n.removeAttribute('aria-current');
    }
    applyUnpinned();
    markAhead();
    markCuts(); // a fold, a shelf or a chunk changed what there is to scroll to
  }
  // markAhead says, as classes, where the page's own rows are ahead of
  // slk (unpinned.css): on the pinned list, that it holds a row the page
  // drew; on the frame, that the open thread's row is the page's own, or
  // is hidden under "Not pinned" (closed or pinned, before slk answers).
  function markAhead() {
    root.querySelector(':scope > .pn-list')?.classList.toggle('has-early', !!root.querySelector(':scope > .pn-list > .pn-row[data-early]'));
    frameEl.classList.toggle('row-ahead', !!root.querySelector('.pn-row[data-early][aria-current="true"], .pn-unpinned > .pn-row[hidden][aria-current="true"]'));
  }

  // ---------- Threads listed without a pin ----------

  // slk draws the rows under "Not pinned" (internal/gui/unpinned.go;
  // docs/fork.md, "Open threads show in the sidebar"). Three things are
  // the page's own, so that his act shows at once, before slk answers:
  // early, the thread he just showed in the thread view (unpinned.js),
  // drawn as a row until slk's part has a row for it, or slk refuses;
  // closing, the rows he closed, hidden until slk answers; and moving,
  // the rows f moved between "Not pinned" and "Pinned" (a pin, or an
  // unpin of the thread he is in), each drawn in its new part as
  // waiting, with slk's row hidden, until slk draws the move, refuses it,
  // or has not answered for moveBound. A thread listed without a pin has
  // no Claude Code session (a session needs a pin), so a close stops
  // nothing and every closed row hides.
  let early = null; // { key, channel, thread, title, where, glyph, text, waits }
  const closing = new Set();
  const moving = new Map(); // key -> { to: 'pinned' | 'unpinned', timer }
  // ownMoves holds the threads whose row the page moved in his press
  // (moveEarly) until slk's notice of that move comes, or slk refuses or
  // does not answer: that notice rings no open thread's row (drawNotice).
  const ownMoves = new Set();
  const moveBound = 10_000; // ms, as a landing waits (marks.js)
  const slkRow = (key) => root?.querySelector(`.pn-row:not([data-early])[data-key="${CSS.escape(key)}"]`) || null;
  // waits says el is a row the page drew for a move slk has not answered:
  // it takes no key and no click of a row until slk's row stands there.
  const waits = (el) => !!el && 'waiting' in el.dataset;
  const unpinned = (row) => 'unpinned' in row.dataset;
  const unpinnedRow = (key) => root?.querySelector(`.pn-row[data-unpinned]:not([data-early])[data-key="${CSS.escape(key)}"]`) || null;

  // earlyRow is the row of t as slk will draw it (unpinnedHTML), marked
  // as the open thread's unless t.current says not, with no button:
  // slk's row brings them. t.waits draws it as waiting, and t.stop lets
  // the keyboard stand on it.
  function earlyRow(t) {
    const row = make('div', t.stop ? 'pn-row pn-stop' : 'pn-row');
    Object.assign(row.dataset, { early: '', unpinned: '', key: t.key, channel: t.channel, thread: t.thread });
    if (t.waits) row.dataset.waiting = '';
    if (t.current ?? true) row.setAttribute('aria-current', 'true');
    row.title = `${t.title} · ${t.where}`;
    const top = make('span', 'top');
    top.innerHTML = t.glyph; // slk's own icon, from the part it drew
    const ttl = make('span', 'ttl');
    ttl.textContent = t.title;
    top.append(ttl);
    if (t.text) {
      const st = make('span', 'st');
      st.dataset.tone = 'grey';
      st.textContent = t.text;
      top.append(st);
    }
    row.append(top);
    return row;
  }

  // movedRow is the row of from, slk's row of a thread, as the part it
  // moves to will draw it, drawn as waiting: one line under "Not pinned";
  // where it is and its title under "Pinned" (pinnedRowHTML), with no
  // word and no button, which slk's row brings.
  function movedRow(from, to) {
    const { key, channel, thread } = from.dataset;
    const title = from.querySelector('.ttl').textContent;
    const glyph = from.querySelector('.top > svg')?.outerHTML || '';
    const current = from.getAttribute('aria-current') === 'true';
    if (to === 'unpinned') return earlyRow({ key, channel, thread, title, where: from.querySelector('.ch')?.textContent || '', glyph, text: '', waits: true, stop: true, current });
    const row = make('div', 'pn-row pn-stop');
    Object.assign(row.dataset, { early: '', waiting: '', key, channel, thread, rank: 'quiet' });
    if (current) row.setAttribute('aria-current', 'true');
    row.title = title;
    const top = make('span', 'top');
    top.innerHTML = glyph;
    const ch = make('span', 'ch');
    ch.textContent = from.title.slice(title.length + 3); // an unpinned row's title is "Title · where"
    top.append(ch);
    const ttl = make('span', 'ttl');
    ttl.textContent = title;
    row.append(top, ttl);
    return row;
  }

  function applyUnpinned() {
    for (const el of root.querySelectorAll('[data-early]')) el.remove();
    for (const r of root.querySelectorAll('.pn-row[data-unmarked]')) {
      r.setAttribute('aria-current', 'true');
      delete r.dataset.unmarked;
    }
    for (const r of root.querySelectorAll('.pn-row[data-moved]')) {
      r.hidden = false;
      delete r.dataset.moved;
    }
    if (early && root.querySelector(`.pn-row[data-key="${CSS.escape(early.key)}"]`)) early = null; // slk lists it, or it is pinned
    // A move slk drew, or whose row is gone, is over.
    const moves = [];
    for (const [key, m] of moving) {
      const from = slkRow(key);
      if (from && unpinned(from) === (m.to === 'pinned')) moves.push([from, m.to]);
      else endMove(key, m);
    }
    let lab = root.querySelector(':scope > .pn-unlab');
    let box = root.querySelector(':scope > .pn-unpinned');
    if (!box && (early || moves.some(([, to]) => to === 'unpinned'))) {
      lab = make('div', 'pn-lab pn-unlab');
      lab.textContent = 'Not pinned';
      box = make('div', 'pn-unpinned');
      lab.dataset.early = box.dataset.early = '';
      root.querySelector(':scope > .pn-lab:not(.pn-unlab)')?.before(lab, box);
    }
    if (early) {
      // The early row is where he is: the row slk still marks is not,
      // until slk answers (unmarked gives its mark back).
      for (const r of root.querySelectorAll('.pn-row[aria-current="true"]')) {
        r.removeAttribute('aria-current');
        r.dataset.unmarked = '';
      }
      box.prepend(earlyRow(early));
    }
    for (const [from, to] of moves) {
      from.hidden = true;
      from.dataset.moved = '';
      const row = movedRow(from, to);
      if (to === 'unpinned') {
        box.prepend(row);
        continue;
      }
      // Under "Pinned" it stands first of the rows that do not need him:
      // slk sorts the list by each thread's last activity and the places
      // he gave by hand, which the page does not have, so slk's row may
      // stand elsewhere.
      const list = root.querySelector(':scope > .pn-list');
      const under = [...list.children].find((el) => el.matches('.pn-glab') || (el.matches('.pn-row, .pn-group') && (el.matches('.pn-group') ? el.querySelector(':scope > .pn-ghead') : el)?.dataset.rank !== 'needs'));
      list.insertBefore(row, under || null);
    }
    if (!box) return;
    for (const r of box.children) r.hidden = closing.has(r.dataset.key) || 'moved' in r.dataset;
    lab.hidden = box.hidden = ![...box.children].some((r) => !r.hidden);
  }

  // moveEarly draws the row of the thread key in the part f moves it to
  // ('pinned' or 'unpinned') at once, as waiting, and answers what the
  // request's track is to hear: slk's answer ends the wait, and slk's own
  // rows stand. With no answer in moveBound the row goes back and the key
  // line says so. null when slk drew no row to move.
  function moveEarly(key, to) {
    const from = slkRow(key);
    if (!from || unpinned(from) !== (to === 'pinned') || moving.has(key)) return null;
    // The notice of his last move on this thread says what is no longer
    // so ("Pinned in your list" as he unpins): it goes.
    if (!toastEl.hidden && toastEl.dataset.ring === key) hideToast();
    const m = { to, timer: 0, over: null, isOver: null };
    m.over = new Promise((done) => { m.isOver = done; });
    const end = (why = '') => {
      if (moving.get(key) !== m) return;
      endMove(key, m);
      applyOwn();
      kb.mark();
      if (why) {
        ownMoves.delete(key);
        slk.toast(why, 'failed');
      }
      slk.keyline();
    };
    m.timer = setTimeout(() => end('slk did not answer. Look at slk, then try again.'), moveBound);
    moving.set(key, m);
    drawMoving();
    ownMoves.add(key);
    applyOwn();
    kb.mark();
    slk.keyline();
    return (state) => {
      if (state === 'pending') return;
      if (state !== 'done') ownMoves.delete(key);
      end();
    };
  }
  function endMove(key, m) {
    clearTimeout(m.timer);
    moving.delete(key);
    drawMoving();
    m.isOver();
  }
  // The frame says the row of the thread the page shows is on its way,
  // for the key cap of the head's Pin or Unpin (threadstate.css): after
  // every batch too, since the thread shown may be another by then.
  const drawMoving = () => frameEl.classList.toggle('row-moving', moving.has(thread.firstElementChild?.dataset.thread));
  slk.marks.push({ clear() {}, apply: drawMoving });

  // showEarly draws the row of the thread t at once; dropEarly takes it
  // away when slk would not list it.
  function showEarly(t) {
    if (!root || root.querySelector(`.pn-row:not([data-early])[data-key="${CSS.escape(t.key)}"]`)) return;
    early = t;
    applyOwn();
    reveal(root.querySelector('.pn-row[data-early]'));
  }
  function dropEarly(key) {
    if (early?.key !== key) return;
    early = null;
    applyOwn();
  }

  // pinKey pins the thread of an unpinned row where it is: its row moves
  // under "Pinned" at once (moveEarly), and the keyboard's row goes with
  // it (kb, by its key).
  const pinKey = (row) => send('pin-thread-in-place', row.dataset.channel, row.dataset.thread, {}, moveEarly(row.dataset.key, 'pinned'));

  // closeUnpinned takes the thread key out of the sidebar, when it is
  // listed without a pin: its row hides at once, the keyboard on it going
  // to the row after it, and slk is asked. A thread whose unpin in place
  // still waits for slk (moveEarly) is listed as far as he sees: its row
  // goes too, and slk is asked once it answered the unpin. It answers the
  // request as sent (a promise that settles once slk took it), or null
  // when the thread is not listed.
  function closeUnpinned(key) {
    const wasEarly = early?.key === key;
    const row = unpinnedRow(key);
    const unpinning = moving.get(key)?.to === 'unpinned' ? moving.get(key) : null;
    if (!row && !wasEarly && !unpinning) return null;
    if (wasEarly) early = null;
    if (row || unpinning) {
      if (row && inSide && kb.el() === row) {
        const all = stops();
        const i = all.indexOf(row);
        const next = all[i + 1] || all[i - 1];
        moveTo(next);
        // The keyboard came to this row with his q: a second q that came
        // with it is not for this row (the keys' handler).
        if (next) cameTo = { at: performance.now(), key: stopKey(next), says: 'The row just closed. Look, then press again.' };
      }
      closing.add(key);
    }
    applyOwn();
    kb.mark();
    const [channel, ts] = key.split('/');
    return send('close-unpinned-thread', channel, ts, {}, (state) => {
      if (state === 'pending' || !closing.delete(key)) return;
      applyOwn();
      kb.mark();
    }, unpinning ? { after: unpinning.over } : {});
  }
  // closeKey is Close thread on an unpinned row: the thread the page
  // shows is closed as q closes it (columns.js, which asks closeUnpinned
  // here), another only leaves the sidebar.
  const closeKey = (row) => (thread.firstElementChild?.dataset.thread === row.dataset.key ? closeThread() : closeUnpinned(row.dataset.key));

  // reveal scrolls the list (or the open shelf) that holds el by the
  // smallest move that shows it, and not at all when it shows already.
  // It moves no cursor and no keyboard.
  function reveal(el) {
    const box = el?.closest('.pn-list, .pn-srows');
    if (!box || !visible(el)) return;
    showIn(box, el, cutRamp);
    markCut(box);
  }
  // showIn scrolls box by the smallest move that shows el, pad clear of
  // box's top and bottom edges where there is more to scroll to.
  function showIn(box, el, pad = 0) {
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top + pad) slk.ownScroll(box, (x) => { x.scrollTop -= b.top + pad - r.top; });
    else if (r.bottom > b.bottom - pad) slk.ownScroll(box, (x) => { x.scrollTop += r.bottom - b.bottom + pad; });
  }

  // The list, the open shelf and a group menu's groups fade a row their
  // top or bottom edge cuts over cutRamp px (pinned.css), as messages
  // fade above the box: markCut says which edges of el have rows beyond
  // them, after each draw, fold, scroll and resize. A row the keyboard
  // or an open goes to is shown clear of the fade (reveal, showItem).
  const cutRamp = 12;
  function markCut(el) {
    if (!el?.matches?.('.pn-list, .pn-srows, .pn-mlist')) return;
    el.classList.toggle('cut-top', el.scrollTop > 0);
    el.classList.toggle('cut-end', el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  }
  const markCuts = () => slot.querySelectorAll('.pn-list, .pn-srows').forEach(markCut);
  slot.addEventListener('scroll', (e) => markCut(e.target), true);
  addEventListener('resize', markCuts);

  // ---------- The notice of a move: a toast ----------

  // slk's notice of the reader's newest move (the part's .pn-notice)
  // shows as a toast in the window's top right corner, in the stack every
  // toast shows in (toasts.js, toasts.css), where T3 Code shows its
  // toasts: for 5 s from when the page first showed it (twice a plain
  // toast's time: its Undo is to be read and reached), held while the
  // pointer is on the stack, gone at once by its close button. A newer
  // notice takes its place. One there when the page loads is an old one
  // and does not show. Its Undo, or u, takes back that notice's move;
  // a press or a key on it as it shows, or as another takes its place, is
  // refused for the still time (page.js), and what it covered counts as
  // just uncovered when it goes (measure).
  const toastShows = 5000;
  const toastEl = make('div', 'pn-toast');
  toastEl.id = 'pn-toast';
  toastEl.hidden = true;
  const toasts = document.getElementById('toasts');
  toasts.append(toastEl);
  const closeIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/></svg>';
  function hideToast() {
    clearTimeout(noticeTimer);
    toastEl.hidden = true;
  }
  function runToast() {
    notice.from = performance.now();
    noticeTimer = setTimeout(hideToast, notice.left);
  }
  function holdToast() {
    if (!notice?.from) return;
    clearTimeout(noticeTimer);
    notice.left -= performance.now() - notice.from;
    notice.from = 0;
  }
  for (const on of ['mouseover', 'mousemove']) toasts.addEventListener(on, () => slk.pointerMoved() && holdToast());
  toasts.addEventListener('mouseleave', () => notice && !notice.from && !toastEl.hidden && runToast());
  // showToast draws the toast of the notice src: slk's words, its Undo
  // (with its key) and its close button, both naming its move.
  function showToast(src) {
    const button = (cls, name) => {
      const b = make('button', cls);
      b.type = 'button';
      b.tabIndex = -1;
      b.dataset.move = src.dataset.id;
      b.title = name;
      b.setAttribute('aria-label', name);
      return b;
    };
    const kids = [src.querySelector('.t').cloneNode(true)];
    if (src.querySelector('.pn-undo')) {
      const u = button('pn-undo', `Undo (${keys.undo})`);
      u.append('Undo', slk.keyCap(keys.undo));
      kids.push(u);
    }
    const x = button('pn-close', 'Dismiss');
    x.innerHTML = closeIcon;
    kids.push(x);
    for (const k of ['id', 'ring', 'channel', 'thread']) toastEl.dataset[k] = src.dataset[k];
    toastEl.replaceChildren(...kids);
    // Under the toasts that show already: none of them moves for it.
    if (toastEl.hidden) toasts.append(toastEl);
    toastEl.hidden = false;
    // A title with slk's words after it is cut here, at a letter: the
    // browser's own ellipsis leaves the rest of the letter it cut as a
    // gap before those words.
    const nm = toastEl.querySelector('.tt .nm');
    const range = document.createRange();
    const over = () => (range.selectNodeContents(nm), range.getBoundingClientRect().width > nm.getBoundingClientRect().width + 0.01);
    if (nm && over()) {
      const letters = [...nm.textContent];
      nm.title = nm.textContent;
      for (let n = letters.length; n > 0 && over(); n--) nm.textContent = `${letters.slice(0, n - 1).join('').trimEnd()}…`;
    }
  }

  // drawNotice shows the newest notice's toast and rings what it is
  // about for the first 2.4 s: the row, or the folded shelf's or group's
  // header that holds it, or the whole block of a group he placed. The
  // open thread's row has no ring when the page moved it in his press
  // (ownMoves).
  function drawNotice() {
    const el = root?.querySelector('.pn-notice');
    if (!el) {
      notice = null;
      hideToast();
      return;
    }
    const id = el.dataset.id;
    if (notice?.id !== id) {
      hideToast();
      notice = { id, at: drawnOnce ? performance.now() : -Infinity, left: toastShows, from: 0, own: ownMoves.delete(el.dataset.ring) };
      if (drawnOnce) {
        showToast(el);
        if (!toasts.matches('.pointer-on:hover')) runToast();
      }
    }
    const age = performance.now() - notice.at;
    if (age >= 2400) return;
    const row = rowByKey(el.dataset.ring);
    // He is in that thread and saw its row move as he pressed: the row's
    // fill says where he is, and a ring on it reads as the keyboard's.
    if (notice.own && row?.getAttribute('aria-current') === 'true') return;
    const hid = [...slot.querySelectorAll('.pn-row')].find((r) => r.dataset.key === el.dataset.ring);
    const group = el.dataset.ringGroup && [...slot.querySelectorAll('.pn-list .pn-group')].find((g) => g.dataset.group === el.dataset.ringGroup);
    const ring = group || row || hid?.closest('.pn-shelf')?.querySelector(':scope > .pn-shead') || hid?.closest('.pn-group')?.querySelector(':scope > .pn-ghead');
    if (!ring) return;
    ring.classList.add('pn-ring');
    ring.style.animationDelay = `-${Math.round(age)}ms`;
    setTimeout(() => ring.classList.remove('pn-ring'), 2400 - age);
  }

  // title is the browser tab's title in the frame's view: slk sends one
  // for each view (the page knows its view; slk does not). It holds while
  // the sidebar gives its room to another column: what needs him reaches
  // the tab at any width.
  function title() {
    const v = frameEl.dataset.view;
    if (!v || !root || document.documentElement.dataset.look !== 't3') return;
    const t = root.dataset[`title${v[0].toUpperCase()}${v.slice(1)}`];
    if (t) document.title = t;
  }
  // After every batch, after columns.js titles the page for its columns.
  slk.marks.push({ clear() {}, apply: title });
  new MutationObserver(() => {
    applyOwn();
    title();
    if (!shown()) {
      closeMenus();
      leave();
    }
    slk.keyline();
  }).observe(frameEl, { attributes: true, attributeFilter: ['data-view'] });

  // ---------- The keyboard in the sidebar ----------

  // landing is the row the keyboard comes in on with no row asked for:
  // the open thread's, else the row it was on, else the first thread.
  const landing = () => rowByKey(root.dataset.open) || kb.el() || threadRows()[0] || stops()[0];
  // here says the keyboard is in the sidebar, or is supposed there (the
  // list of actions asking what it offers, slk.runnable).
  const here = () => slk.keyboardIn('pinned', inSide) && shown();

  // enter moves the keyboard into the sidebar: onto the row of key, else
  // where it lands. Inside the reader's act, or with since (slk.may).
  function enter(key = '', since = null) {
    if (!reachable() || !slk.may(since)) return false;
    inSide = true;
    slk.list?.leave();
    frameEl.classList.add('pinned-keys');
    const all = stops();
    const want = rowByKey(key) || all.find((s) => stopKey(s) === key) || landing();
    if (want) {
      kb.set(want, since);
      reveal(want);
    }
    slk.keyline();
    return true;
  }

  function leave() {
    if (!inSide) return;
    inSide = false;
    frameEl.classList.remove('pinned-keys');
    kb.mark();
    slk.keyline();
  }

  // back is Esc in the sidebar: the keyboard goes back to the messages it
  // was in, or to the thread when those are hidden now.
  const backTo = () => (visible(slk.col) ? slk.col : thread);
  function back() {
    leave();
    slk.columns.go(backTo());
  }
  // picking says the New thread picker is open (picker.js).
  const picking = () => frameEl.dataset.view === 'pick';
  // backWords is the Esc hint: where back goes now.
  const backWords = () => (backTo() === thread ? 'Back to the thread' : picking() ? 'Back to the picker' : 'Back to the conversation');

  function moveTo(el) {
    if (!el) return;
    kb.set(el);
    reveal(el);
  }

  // pageBy moves the keyboard a page up (-1) or down (1): to the last
  // stop within the list's height of its row, and one stop at least.
  function pageBy(d) {
    const all = stops();
    const i = Math.max(0, all.indexOf(kb.el()));
    const page = slot.querySelector('.pn-list')?.clientHeight || 0;
    const from = all[i].getBoundingClientRect().top;
    let j = i;
    while (all[j + d] && Math.abs(all[j + d].getBoundingClientRect().top - from) <= page) j += d;
    moveTo(all[j === i ? Math.max(0, Math.min(all.length - 1, i + d)) : j]);
  }

  // press is Enter on a stop, or a click on it.
  function press(el) {
    if (waits(el)) return;
    if (el.classList.contains('pn-row')) return openRow(el);
    if (el.classList.contains('pn-shead')) return toggleShelf(el.closest('.pn-shelf'));
    if (el.classList.contains('pn-ghead')) return toggleGroup(el.closest('.pn-group'));
    const nav = el.dataset.nav;
    if (nav === 'new' && picking()) back(); // the picker is open: the keyboard goes back into its list
    else if (nav === 'new') slk.pinned.newThread?.(); // the picker's (picker.js)
    else if (nav === 'jump') slk.jump?.open();
    else if (nav === 'sessions') openMenu('sessions', el, 'row');
    else if (nav === 'slack' && slk.pinned.view('slack')) {
      leave();
      slk.list?.enter();
    }
  }

  // toggleShelf opens sec and folds the others, or folds sec.
  function toggleShelf(sec) {
    openShelf = openShelf === sec.dataset.shelf ? '' : sec.dataset.shelf;
    chunksShown = 1;
    storeShelf();
    applyOwn();
    kb.mark();
  }

  // ---------- Actions ----------

  // send posts an action on the thread channel/ts in the sidebar's
  // workspace; a refusal or failure says why in the key line. track
  // hears where it stands.
  async function send(type, channel, ts, fields = {}, track = null, opts = {}) {
    const id = newID();
    const res = await slk.post({ type, id, team: root?.dataset.team || '', channel, thread: ts, message: '', ...fields }, opts);
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') slk.toast(reason, state);
        track?.(state, id);
      });
      return;
    }
    slk.toast(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
    track?.('failed', id);
  }

  // openRow has slk open row's thread. Once slk has, the frame shows the
  // thread view and, unless stay, the keyboard goes to the thread: only
  // while the reader did nothing since (opened).
  function openRow(row, stay = false) {
    send('open-pinned-thread', row.dataset.channel, row.dataset.thread, {}, (state, id) => {
      const since = opened.of(id);
      if (state !== 'done' || !slk.may(since)) return;
      slk.pinned.view('thread', since);
      if (stay) return;
      leave();
      slk.focusColumn(thread, since);
      slk.keyline();
    });
  }

  // P1.5: Jump's "Pinned threads" opens a pinned thread by its key as
  // Enter on its row does.
  slk.openPinned = (key) => {
    const row = root?.querySelector(`.pn-row[data-key="${CSS.escape(key)}"]`);
    if (row) openRow(row);
  };

  // stepThread opens the thread d rows from the open one, among the rows
  // that show (a folded shelf's are skipped, but for the open thread's);
  // with none open, the first or the last. In the sidebar the keyboard
  // goes along.
  function stepThread(d, stay) {
    const rows = threadRows();
    if (!rows.length) return;
    const i = rows.findIndex((r) => r.dataset.key === root.dataset.open);
    const next = i < 0 ? rows.at(d > 0 ? 0 : -1) : rows[i + d];
    if (!next) return;
    if (stay) moveTo(next);
    openRow(next, stay);
  }

  // act sends a move on row's thread. A row other than the open thread's
  // leaves where it was, so the keyboard goes on to the next row (the open
  // thread's row stays in sight wherever it goes).
  function act(row, action, fields = {}, track = null) {
    if (inSide && kb.el() === row && row.getAttribute('aria-current') !== 'true') {
      const rows = threadRows();
      const i = rows.indexOf(row);
      const next = rows[i + 1] || rows[i - 1];
      if (next) moveTo(next);
    }
    send(action, row.dataset.channel, row.dataset.thread, fields, track);
  }

  const menuAction = (row, ...actions) => row.querySelector('.pn-rowmenu')?.querySelector(actions.map((a) => `[data-action="${a}"]`).join(','))?.dataset.action || '';
  const settleKey = (row) => act(row, menuAction(row, 'settle-thread', 'unsettle-thread'));
  // Unpin on the thread he is in (the thread view shows it) keeps its row
  // in the sidebar, under "Not pinned": stay, and the row moves there at
  // once (moveEarly). On another row the thread leaves the sidebar.
  const unpinStays = (row) => (row.getAttribute('aria-current') === 'true' && frameEl.dataset.view === 'thread' ? { stay: true } : {});
  function unpinKey(row) {
    const fields = unpinStays(row);
    act(row, 'unpin-thread', fields, fields.stay ? moveEarly(row.dataset.key, 'unpinned') : null);
  }
  // A row's thread has a Claude Code session when the sessions list has
  // a row for it; s opens the thread with the session's panel showing
  // (session.js), as the open thread's chip shows it.
  const hasSession = (row) => !!root?.querySelector(`.pn-sesslist > .pn-sr[data-key="${CSS.escape(row.dataset.key)}"]`);
  function showSession(row) {
    slk.session?.unhide(row.dataset.key);
    openRow(row);
  }
  const sessionKey = (row) => hasSession(row) && showSession(row);
  function snoozeKey(row, anchor = 'row') {
    if (menuAction(row, 'wake-thread')) act(row, 'wake-thread');
    else openMenu('snooze', row, anchor);
  }
  // T: a thread's group menu, or a group's own.
  function groupKey(el) {
    if (el?.classList.contains('pn-row')) openMenu('groups', el, 'row');
    else if (el?.classList.contains('pn-ghead')) openMenu('group', el, 'row');
  }

  // undo has slk take back the move the notice confirms. The keyboard
  // goes onto the row it brings back, if it is in the sidebar (undone).
  function undo(n) {
    send('undo-thread-move', n.dataset.channel, n.dataset.thread, { move: Number(n.dataset.id) }, (state, id) => {
      if (state !== 'done') return;
      pendingUndo = { key: n.dataset.ring, since: undone.of(id) };
      keyToUndone();
    });
  }

  // keyToUndone moves the keyboard onto the row an Undo brought back,
  // once slk has said it is done and has drawn the row, in either order,
  // while the keyboard is in the sidebar and the reader did nothing since.
  function keyToUndone() {
    if (!pendingUndo) return;
    if (!slk.may(pendingUndo.since) || !inSide) {
      pendingUndo = null;
      return;
    }
    const row = rowByKey(pendingUndo.key);
    if (!row) return;
    kb.set(row, pendingUndo.since);
    reveal(row);
    kb.mark();
    pendingUndo = null;
  }

  // ---------- The menus: Snooze until, and a row's "…" ----------

  function makeMenu(name, label) {
    const el = make('div', 'pn-menu');
    el.hidden = true;
    el.dataset.menu = name;
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', label);
    // The open menu takes the cursor, as every layer does (page.js,
    // cursorToTop); its keys are the window's either way.
    el.tabIndex = -1;
    document.body.append(el);
    return el;
  }
  const menus = {
    snooze: { el: makeMenu('snooze', 'Snooze until'), item: '.pn-si', itemKey: (i) => i.dataset.until, key: '', anchor: 'row', rows: 'pinned snooze' },
    row: { el: makeMenu('row', 'More for this thread'), item: '.pn-ri', itemKey: (i) => i.dataset.action, key: '', anchor: 'more', rows: 'pinned row menu' },
    // The sessions list (stage 2), opened from the sessions line.
    sessions: { el: makeMenu('sessions', 'Claude Code sessions on this Mac'), item: '.pn-sr', itemKey: (i) => i.dataset.key, key: '', anchor: 'row', rows: 'pinned sessions' },
    // A thread's group menu (T): the workspace's other groups, New
    // group…, and Remove from group for a grouped thread.
    groups: { el: makeMenu('groups', 'Group'), item: '.pn-ri', itemKey: (i) => i.dataset.action + (i.dataset.group || ''), key: '', anchor: 'row', rows: 'pinned groups' },
    // A group's menu (T on its header, or its "…"): Rename…, Icon…,
    // Ungroup…, which asks first in the menu's place (asking).
    group: { el: makeMenu('group', 'More for this group'), item: '.pn-ri', itemKey: (i) => i.dataset.action, key: '', anchor: 'row', rows: 'pinned group menu', asking: false },
  };
  for (const [name, m] of Object.entries(menus)) {
    m.kb = slk.rows(m.rows, () => [...m.el.querySelectorAll(m.item)], m.itemKey, { wrap: true });
    m.el.addEventListener('click', (e) => {
      const item = e.target.closest(m.item);
      if (item) choose(name, item);
    });
    m.el.addEventListener('mouseover', (e) => {
      const item = e.target.closest(m.item);
      if (item && slk.pointerMoved()) m.kb.set(item);
    });
  }
  // The key a row menu's item shows: the sidebar's key for the same move.
  // A group's menu has r for Rename… and i for Icon…, as a thread's has r
  // for its Rename… (pinnedtitle.js).
  const itemKeys = { snooze: keys.snooze, 'wake-thread': keys.snooze, 'settle-thread': keys.settle, 'unsettle-thread': keys.settle, group: keys.group, 'unpin-thread': keys.pin, rename: 'r', icon: 'i', 'pin-thread-in-place': keys.pin, 'close-unpinned-thread': 'q' };
  slk.pinnedItemKeys = itemKeys; // pinnedtitle.js adds its items' keys

  // menuRow is what a menu was opened for: a thread's row, or for the
  // sessions list the sessions line.
  const sessLine = () => [...slot.querySelectorAll('.pn-sessline')].find(visible) || null;
  // The snooze menu the open thread's header opened (its anchor is the
  // header's Snooze) is for that thread's row whether it shows or not:
  // in a folded shelf, with the sidebar closed, in full screen.
  const anyRow = (key) => rowByKey(key) || [...slot.querySelectorAll('.pn-row')].find((r) => r.dataset.key === key) || null;
  const menuRow = (m) => (m === menus.sessions ? sessLine() : m.anchor instanceof Element ? anyRow(m.key) : stopByKey(m.key));
  // A menu's anchor is its row ('row'), the row's "…" ('more') or Snooze
  // ('act'), an element outside the sidebar, or the point { x, y } of a
  // right-click.
  const anchorOf = (m, row) => (m.anchor instanceof Element ? m.anchor : typeof m.anchor === 'object' ? { getBoundingClientRect: () => new DOMRect(m.anchor.x, m.anchor.y, 0, 0) } : m.anchor === 'more' ? row.querySelector('.pn-more') : m.anchor === 'act' ? snoozeAct(row) : row);

  function openMenu(name, row, anchor) {
    closeMenus();
    const m = menus[name];
    m.key = stopKey(row);
    m.anchor = anchor;
    m.el.hidden = false;
    drawMenu(name);
    m.kb.set(m.el.querySelector(m.item));
    showItem(m); // its first item, not the one the keyboard was on when it last closed
    slk.keyline();
  }

  function closeMenu(name) {
    const m = menus[name];
    if (m.el.hidden) return;
    m.el.hidden = true;
    for (const b of menuRow(m)?.querySelectorAll('.pn-more, .pn-act') || []) b.removeAttribute('aria-expanded');
    if (name === 'sessions') sessLine()?.removeAttribute('aria-expanded');
    m.key = '';
    m.asking = false;
    slk.keyline();
  }
  function closeMenus() {
    for (const name of Object.keys(menus)) closeMenu(name);
  }

  // drawMenu draws an open menu from the rows slk drew last: the snooze
  // menu's items (their times are slk's), or the row's own items. A menu
  // whose row is gone, or no longer shows, closes.
  function drawMenu(name) {
    const m = menus[name];
    const row = menuRow(m);
    if (!row) return closeMenu(name);
    if (name === 'snooze') {
      const src = root.querySelector(':scope > .pn-snooze');
      const fn = src?.querySelector('.fn')?.cloneNode(true);
      m.el.replaceChildren(...[...(src?.children || [])].filter((c) => !c.matches('.fn')).map((c) => c.cloneNode(true)), make('div', 'rule'), ...(fn ? [fn] : []));
      if (m.anchor === 'act') snoozeAct(row)?.setAttribute('aria-expanded', 'true');
    } else if (name === 'sessions') {
      const src = row.parentElement.querySelector(':scope > .pn-sesslist');
      if (!src?.querySelector('.pn-sr')) return closeMenu(name);
      m.el.replaceChildren(...[...src.children].map((c) => c.cloneNode(true)));
      row.setAttribute('aria-expanded', 'true');
    } else if (name === 'groups') {
      m.el.replaceChildren(...groupItems(row));
    } else if (name === 'group' && m.asking) {
      const ask = make('div', 'lab ask');
      ask.append(...[...(row.querySelector(':scope > .pn-gask')?.childNodes || [])].map((c) => c.cloneNode(true)));
      m.el.replaceChildren(ask, menuItem('ungroup-yes', 'Ungroup'), menuItem('keep', 'Keep the group'));
      row.querySelector('.pn-more')?.setAttribute('aria-expanded', 'true');
    } else {
      const items = [...row.querySelectorAll('.pn-rowmenu > .pn-ri')].map((c) => c.cloneNode(true));
      for (const it of items) {
        const k = itemKeys[it.dataset.action];
        if (!k) continue;
        const r = make('span', 'r');
        r.append(slk.keyCap(k));
        it.append(r);
      }
      m.el.replaceChildren(...items);
      row.querySelector('.pn-more')?.setAttribute('aria-expanded', 'true');
    }
    m.kb.mark();
    if (name === 'groups') halfRow(m.el.querySelector('.pn-mlist'));
    placePinnedMenu(m.el, anchorOf(m, row));
    showItem(m);
  }
  // halfRow ends the groups that scroll half way down a row, so the row
  // the edge cuts says more groups are beyond it: a part that ended on a
  // whole row read as all the groups there are.
  function halfRow(list) {
    if (!list || list.scrollHeight <= list.clientHeight) return;
    const [first, second] = [...list.querySelectorAll('.pn-ri')].map((i) => i.getBoundingClientRect());
    const lead = first.top - list.getBoundingClientRect().top;
    const pitch = second.top - first.top;
    const whole = Math.floor((list.clientHeight - lead - first.height / 2) / pitch);
    if (whole >= 1) list.style.maxHeight = `${lead + whole * pitch + first.height / 2}px`;
  }
  // showItem keeps the keyboard's item in view in a menu taller than the
  // window, which scrolls (pinned.css): the first item shows the menu's
  // top, with its label, and the last its end. In a thread's group menu
  // only the groups scroll (.pn-mlist): its first and last group show
  // that list's top and end.
  function showItem(m) {
    const it = m.kb.el();
    const box = it?.closest('.pn-mlist') || m.el;
    if (!it || box.scrollHeight <= box.clientHeight) return;
    const items = [...box.querySelectorAll(m.item)];
    if (it === items[0]) slk.ownScroll(box, (x) => { x.scrollTop = 0; });
    else if (it === items.at(-1)) slk.ownScroll(box, (x) => { x.scrollTop = x.scrollHeight; });
    else showIn(box, it, box === m.el ? 0 : cutRamp);
    markCut(box);
  }
  function redrawMenus() {
    for (const [name, m] of Object.entries(menus)) if (!m.el.hidden) drawMenu(name);
  }

  // menuItem is a menu's item of the page's own: what it does and its
  // words.
  function menuItem(action, label, group = '') {
    const it = make('div', 'pn-ri');
    it.setAttribute('role', 'menuitem');
    it.dataset.action = action;
    if (group) it.dataset.group = group;
    const nm = make('span', 'nm');
    nm.textContent = label;
    it.append(nm);
    return it;
  }
  // groupItems is row's group menu: a label, each group of the workspace
  // but its own (slk's list, with their icons and names), New group…,
  // and Remove from group when it is in one. The groups are one list
  // (.pn-mlist) between two lines: it alone scrolls in a menu taller
  // than the window (pinned.css), so the label and the last two stay.
  function groupItems(row) {
    const cur = row.dataset.group || '';
    const lab = make('div', 'lab');
    lab.textContent = cur ? 'Move to group' : 'Add to group';
    const list = make('div', 'pn-mlist');
    list.addEventListener('scroll', () => markCut(list));
    for (const g of root.querySelectorAll(':scope > .pn-groups > .pn-gi')) {
      if (g.dataset.group === cur) continue;
      const it = menuItem('set', '', g.dataset.group);
      it.replaceChildren(...[...g.childNodes].map((c) => c.cloneNode(true)));
      list.append(it);
    }
    const foot = [menuItem('new', 'New group…')];
    if (cur) foot.push(menuItem('remove', 'Remove from group'));
    return list.childElementCount ? [lab, make('div', 'rule'), list, make('div', 'rule'), ...foot] : [lab, ...foot];
  }

  // placePinnedMenu places a menu opened for a row: under what opened it
  // (the row, or its "…"), or over it when there is no room under, and
  // 8 px inside the page's right edge. It is the one place a pinned menu
  // is placed (slk.placeLayer takes it over once the page's base has it).
  function placePinnedMenu(el, anchor) {
    if (!anchor) return;
    const a = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(a.left, innerWidth - 8 - w));
    let top = a.bottom + 4;
    if (top + h > innerHeight - 8) top = Math.max(8, a.top - 4 - h);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }
  addEventListener('resize', () => redrawMenus());

  // choose acts on a menu's item: snooze until it, the row menu's move
  // (Snooze… opens the snooze menu in its place), or open the session's
  // thread with its panel showing.
  function choose(name, item) {
    const m = menus[name];
    const row = menuRow(m);
    if (!row || !item) return;
    if (name === 'sessions') {
      closeMenu(name);
      showSession(item);
      return;
    }
    if (name === 'snooze') {
      closeMenu(name);
      act(row, 'snooze-thread', { until: item.dataset.until });
      return;
    }
    const action = item.dataset.action;
    if (name === 'groups') return chooseGroup(row, item, m.anchor);
    if (name === 'group') return chooseGroupMenu(row, item, m.anchor);
    if (slk.pinnedTitle?.choose(row, action, () => closeMenu(name))) return; // pinnedtitle.js
    if (action === 'snooze') return openMenu('snooze', row, m.anchor);
    if (action === 'group') return openMenu('groups', row, m.anchor);
    closeMenu(name);
    // "Order by activity again": the row gives up the place it was
    // dragged to (pinneddrag.js) and stays where the keyboard is.
    if (action === 'order-auto') return send('place-thread', row.dataset.channel, row.dataset.thread, { auto: true });
    if (action === 'unpin-thread') unpinKey(row);
    else act(row, action);
  }

  // chooseGroup acts on a thread's group menu: into a group, out of its
  // group, or the name field for a new one.
  function chooseGroup(row, item, anchor) {
    closeMenu('groups');
    const action = item.dataset.action;
    if (action === 'new') return openField('new', row, anchor);
    send('set-thread-group', row.dataset.channel, row.dataset.thread, { group: action === 'set' ? Number(item.dataset.group) : 0 });
  }
  // chooseGroupMenu acts on a group's menu: the name's field on the
  // header, the icon field, the Ungroup question in the menu's place, or
  // its answer.
  function chooseGroupMenu(head, item, anchor) {
    const m = menus.group;
    const action = item.dataset.action;
    if (action === 'ungroup') {
      // The question opens on Keep the group: Ungroup has no Undo, so it
      // takes a move of the keyboard or a y.
      m.asking = true;
      drawMenu('group');
      m.kb.set(m.el.querySelector('[data-action="keep"]'));
      slk.keyline();
      return;
    }
    closeMenu('group');
    if (action === 'rename') return slk.pinnedTitle?.renameGroup(head); // in place, on the header (pinnedtitle.js)
    if (action === 'icon') return openField(action, head, anchor);
    if (action === 'order-auto') send('place-thread-group', '', '', { group: Number(head.dataset.group), auto: true });
    if (action === 'ungroup-yes') send('ungroup-threads', '', '', { group: Number(head.dataset.group) });
  }

  // ---------- The group field: a new group's name, an icon ----------

  const fieldEl = make('div', 'pn-menu pn-field');
  fieldEl.hidden = true;
  fieldEl.dataset.menu = 'field';
  fieldEl.setAttribute('role', 'dialog');
  const fieldLab = make('label', 'lab');
  const fieldIn = make('input', 'pn-fin');
  fieldIn.type = 'text';
  fieldIn.autocomplete = 'off';
  fieldIn.spellcheck = false;
  fieldIn.id = 'pn-field-in';
  fieldLab.htmlFor = fieldIn.id;
  const fieldFn = make('p', 'fn');
  fieldEl.append(fieldLab, fieldIn, fieldFn);
  document.body.append(fieldEl);
  // field is what the field is for: its kind ('new', 'icon'), the key
  // of the row or header it was opened for, and its anchor. Its hints
  // name the keys as the title field's does (pinnedtitle.js).
  const field = { kind: '', key: '', anchor: 'row' };
  const fieldWords = {
    new: ['New group', 'A name of a group you have joins it. ↵ saves, Esc cancels.'],
    icon: ['Group icon', 'One emoji, or one or two letters or digits; empty for none. ↵ saves, Esc cancels.'],
  };

  // openField opens the field for el (a thread's row for new, a group's
  // header for icon), with the group's icon in it, and puts the cursor
  // in it: inside the reader's act.
  function openField(kind, el, anchor) {
    closeMenus();
    closeField();
    field.kind = kind;
    field.key = stopKey(el);
    field.anchor = anchor;
    fieldLab.textContent = fieldWords[kind][0];
    fieldFn.textContent = fieldWords[kind][1];
    fieldEl.dataset.kind = kind;
    fieldIn.value = kind === 'icon' ? el.querySelector(':scope > .gi')?.textContent || '' : '';
    fieldEl.hidden = false;
    placeField();
    slk.cursor(fieldIn, null, { all: true });
    slk.keyline();
  }

  // closeField closes the field; with back, the keyboard goes back onto
  // what it was opened for (Enter and Esc in it, the reader's act).
  function closeField(back = false) {
    if (fieldEl.hidden) return;
    const key = field.key;
    fieldEl.hidden = true;
    field.kind = '';
    field.key = '';
    if (fieldEl.contains(document.activeElement)) document.activeElement.blur();
    if (back) {
      enter(key);
      cameTo = { at: performance.now(), key, says: fieldClosed };
    }
    slk.keyline();
  }
  // cameTo is when the page last put the keyboard on a row or header by
  // itself, and on which: the field gave it back, or the row he closed
  // left and the keyboard went to the next. A key on it within fieldStill
  // ms of that (a second Enter that came with the one that saved, a
  // second q) is refused with says, as a click is on a control that just
  // showed (page.js's clickStill).
  let cameTo = { at: -Infinity, key: '', says: '' };
  const fieldStill = 400;
  const fieldClosed = 'The field just closed. Look, then press again.';
  slk.pinnedFieldBack = (key) => { cameTo = { at: performance.now(), key, says: fieldClosed }; }; // pinnedtitle.js's field too

  // placeField keeps the field under what it was opened for, and closes
  // it once that no longer shows; a group's field says the group went.
  function placeField() {
    if (fieldEl.hidden) return;
    const el = stopByKey(field.key);
    if (!el) {
      const gone = field.kind === 'icon';
      closeField();
      if (gone) slk.toast('That group is gone.', 'refused');
      return;
    }
    placePinnedMenu(fieldEl, anchorOf(field, el));
  }

  // saveField sends what the field holds, as typed: slk trims it, holds
  // it to its rules and says why when it refuses it.
  function saveField() {
    const el = stopByKey(field.key);
    const kind = field.kind;
    const v = fieldIn.value;
    closeField(true);
    if (!el) return;
    if (kind === 'new') send('new-thread-group', el.dataset.channel, el.dataset.thread, { name: v });
    else send('edit-thread-group', '', '', { group: Number(el.dataset.group), icon: v });
  }

  // Its keys are the field's: Enter saves, Esc cancels, every other key
  // types. The Enter that ends a composition (an IME's) ends only that.
  fieldIn.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const fn = { Enter: saveField, Escape: () => closeField(true) }[e.key];
    if (!fn || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    fn();
  });
  fieldEl.addEventListener('mousedown', (e) => {
    if (e.target !== fieldIn) e.preventDefault();
  });
  const fieldLayer = slk.layer({ name: 'pinned-field', label: 'the group field', rank: slk.rank.menu, open: () => !fieldEl.hidden, el: () => fieldEl, close: () => closeField() });
  slk.keepField(fieldLayer, fieldEl, fieldIn, () => closeField(true));
  fieldLayer.mode = slk.mode({
    active: () => !fieldEl.hidden,
    hints: () => [
      { keys: ['↵'], label: 'Save', run: saveField },
      { keys: ['Esc'], label: 'Cancel', run: () => closeField(true) },
    ],
  });

  // Each menu is a layer, named in full where it registers: the page's
  // tables of layer kinds are keyed by that name (page.js: outsidePress,
  // layerKinds), and tools/pagetest/static.mjs reads it here to hold
  // them to it.
  const menuLayer = (name) => ({ row: () => menus[name].kb.el(), rank: slk.rank.menu, open: () => !menus[name].el.hidden, repeats: ['j', 'k'], close: () => closeMenu(name) });
  const layers = {
    snooze: slk.layer({ name: 'pinned-snooze', label: 'the snooze menu', el: () => menus.snooze.el, ...menuLayer('snooze') }),
    row: slk.layer({ name: 'pinned-row', label: "the thread's menu", el: () => menus.row.el, ...menuLayer('row') }),
    sessions: slk.layer({ name: 'pinned-sessions', label: 'the sessions list', el: () => menus.sessions.el, ...menuLayer('sessions') }),
    groups: slk.layer({ name: 'pinned-groups', label: "the thread's group menu", el: () => menus.groups.el, ...menuLayer('groups') }),
    group: slk.layer({ name: 'pinned-group', label: "the group's menu", el: () => menus.group.el, ...menuLayer('group') }),
  };
  for (const [name, m] of Object.entries(menus)) {
    layers[name].mode = slk.mode({
      active: () => !m.el.hidden,
      hints: () => [
        { keys: ['↑', '↓'], label: 'Move' },
        { keys: ['↵'], label: { snooze: 'Snooze', sessions: 'Open its thread' }[name] || 'Choose', run: () => choose(name, m.kb.el()) },
        ...(name === 'group' && m.asking ? [{ keys: ['y'], label: 'Ungroup' }, { keys: ['n'], label: 'Keep' }] : []),
        { keys: ['Esc'], label: 'Close', run: () => closeMenu(name) },
      ],
    });
  }
  // A menu's keys, ahead of every other while it is open: ↑ ↓ (or j k)
  // move, Enter chooses, Esc closes; in a thread's menu and a group's
  // their items' keys choose them. Any other key closes it and does nothing else; Cmd and
  // Alt keys are the browser's and the page's (Alt+W, switch.js).
  addEventListener('keydown', (e) => {
    const name = Object.keys(layers).find((n) => slk.top() === layers[n]);
    if (!name || e.isComposing || e.metaKey || e.altKey || inField()) return;
    if (e.key === 'Tab') return; // a modifier alone never comes (page.js, the gate)
    const m = menus[name];
    const move = (d) => (m.kb.move(d), showItem(m));
    const own = {
      ArrowDown: () => move(1),
      j: () => move(1),
      ArrowUp: () => move(-1),
      k: () => move(-1),
      Enter: () => choose(name, m.kb.el()),
      Escape: () => closeMenu(name),
    };
    const answer = { y: 'ungroup-yes', n: 'keep' }[e.key];
    const byKey = ((name === 'row' || (name === 'group' && !m.asking)) && [...m.el.querySelectorAll(m.item)].find((i) => itemKeys[i.dataset.action] === e.key)) || (name === 'group' && m.asking && answer && m.el.querySelector(`[data-action="${answer}"]`));
    const plain = !e.ctrlKey && !e.altKey;
    const fn = (plain && (own[e.key] || (byKey && (() => choose(name, byKey))))) || (() => closeMenu(name));
    e.preventDefault();
    e.stopImmediatePropagation();
    // Ungroup by a key only once its answer has been still on screen as
    // long as a click on it must be (page.js, slk.keyStill): a second
    // Enter or a y that came with the question does nothing.
    const ungroup = (name === 'group' && m.asking && (e.key === 'Enter' ? m.kb.el() : byKey)) || null;
    if (ungroup?.dataset.action === 'ungroup-yes' && !slk.keyStill(ungroup, e.timeStamp)) {
      slk.toast('The question just opened. Look, then press again.', 'refused');
      return;
    }
    fn();
    slk.keyline();
  }, true);

  // ---------- A row's own buttons ----------

  // A hovered row, and the keyboard's row, shows Snooze (Wake on a
  // snoozed row) and Settle (Un-settle on a settled one) beside its "…"
  // (pinned.go, pinnedRowActsHTML). A click on one does what its key
  // does, by the key's own path: Settle is e, Snooze is w, which opens
  // the snooze menu under the button, or wakes. It opens no thread.
  const snoozeAct = (row) => row.querySelector('.pn-act[data-act="snooze"]');
  function pressAct(b) {
    const row = b.closest('.pn-row');
    // An unpinned row's two: Pin (f) and Close thread (q).
    if (unpinned(row)) return b.dataset.act === 'pin-thread-in-place' ? pinKey(row) : closeKey(row);
    if (b.getAttribute('aria-expanded') === 'true') closeMenu('snooze');
    else if (b.dataset.act === 'snooze' || b.dataset.act === 'wake-thread') snoozeKey(row, 'act');
    else settleKey(row);
  }
  // nameActs names each button slk drew since with its key, as the row
  // menu's items show theirs: "Settle (e)". A snoozed row's Wake adds
  // when it wakes (data-tip): the buttons hide the row's wake time.
  function nameActs() {
    for (const b of slot.querySelectorAll('.pn-act:not([title])')) {
      const name = `${b.getAttribute('aria-label')} (${itemKeys[b.dataset.act]})${b.dataset.tip ? ` · ${b.dataset.tip}` : ''}`;
      b.title = name;
      b.setAttribute('aria-label', name);
    }
  }

  // ---------- Presses ----------

  // A press keeps the cursor where it is (a box keeps it).
  for (const el of [slot, ...Object.values(menus).map((m) => m.el)]) el.addEventListener('mousedown', (e) => e.preventDefault());
  addEventListener('resize', () => placeField());
  toastEl.addEventListener('click', (e) => {
    if (e.target.closest('.pn-close')) return hideToast();
    if (!e.target.closest('.pn-undo')) return;
    undo(toastEl);
    hideToast();
  });

  // showMore shows Settled's next chunk, from its "Show more" button sm.
  function showMore(sm) {
    chunksShown = Number(sm.dataset.chunk) + 1;
    applyOwn();
  }
  slot.addEventListener('click', (e) => {
    const own = e.target.closest('.pn-act');
    if (own) return pressAct(own);
    const more = e.target.closest('.pn-more');
    if (more) {
      // The keyboard stays where it is, as for the row's own buttons: a
      // menu opened with the mouse gives it back where it was.
      const row = more.closest('.pn-row, .pn-ghead');
      const name = row.classList.contains('pn-ghead') ? 'group' : 'row';
      if (menus[name].el.hidden || menus[name].key !== stopKey(row)) openMenu(name, row, 'more');
      else closeMenu(name);
      return;
    }
    const sm = e.target.closest('.pn-showmore');
    if (sm) return showMore(sm);
    const el = e.target.closest('.pn-stop');
    if (!el) return;
    // The second click of a double-click on a thread's row opens it no
    // second time.
    if (e.detail > 1 && el.classList.contains('pn-row')) return;
    enter(stopKey(el));
    press(el);
    slk.keyline();
  });

  // A right-click on a thread's row, or on a group's header, opens its
  // menu at the pointer, as Slack's sidebar opens a conversation's; with
  // Shift it is the browser's own menu. The keyboard stays where it is.
  slot.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.pn-row, .pn-ghead');
    if (!row || e.shiftKey || 'unpinned' in row.dataset || waits(row)) return; // an unpinned row has no menu: its two moves are its buttons
    e.preventDefault();
    openMenu(row.classList.contains('pn-ghead') ? 'group' : 'row', row, { x: e.clientX, y: e.clientY });
  });

  // A click elsewhere, or the cursor going into a field, takes the
  // keyboard out of the sidebar. A click on a row of the list of actions
  // is none: the row it ran put the keyboard here, as its Enter does
  // (palette.js). A field a layer has (Jump's) takes
  // nothing, so the layer closes back onto the sidebar's row, until his
  // request from it may move slk's place (Jump's Enter): the keyboard
  // then goes with him, as from Slack's list (list.js).
  const inLayerField = () => {
    const a = document.activeElement;
    return inField() && slk.layers.some((l) => l.open() && l.el?.()?.contains(a));
  };
  document.addEventListener('click', (e) => {
    if (inSide && !slot.contains(e.target) && !e.target.closest('.pn-menu, #toasts, #keyline, .palette-shade')) leave();
  });
  document.addEventListener('focusin', () => {
    if (inField() && !inLayerField()) leave();
  });
  slk.posted((action) => {
    if (inLayerField() && slk.movesPlace(action)) leave();
  });

  // ---------- Keys ----------

  // u while a toast with Undo shows takes its move back, wherever the
  // keyboard is but a field or a layer: only an Undo still for the still
  // time, so u pressed as the toast shows, or as another takes its
  // place, undoes nothing (slk.keyStill).
  const undoShown = () => (!toastEl.hidden && visible(toastEl.querySelector('.pn-undo')) ? toastEl.querySelector('.pn-undo') : null);
  function undoKey(t) {
    if (!slk.keyStill(undoShown(), t)) {
      slk.toast(`The notice just changed. Read it, then press ${keys.undo} again.`, 'refused');
      return;
    }
    undo(toastEl);
    hideToast();
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== keys.undo || e.isComposing || e.metaKey || e.altKey || e.ctrlKey || e.defaultPrevented || inField() || slk.top()) return;
    if (!undoShown()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    undoKey(e.timeStamp);
  }, true);
  // In the list of actions too, while the notice shows (slk.runnable).
  slk.more((place) => (place === 'everywhere' && undoShown() ? [{ keys: [keys.undo], label: 'Undo the move', run: () => undoKey(window.event?.timeStamp ?? performance.now()) }] : []));

  // The sidebar's keys, ahead of the page's while the keyboard is here.
  // The messages keep none of theirs: h and l (the columns), ?, n (New
  // thread), Tab and the Ctrl keys go on to the page.
  const toPage = ['?', ',', 'h', 'l', 'ArrowLeft', 'ArrowRight', 'Tab', keys.newThread];
  let chord = false;
  document.addEventListener('keydown', (e) => {
    if (!inSide || e.defaultPrevented || e.isComposing || e.metaKey || e.altKey || e.ctrlKey || inField() || slk.top()) {
      chord = false;
      return;
    }
    if (!shown()) {
      leave();
      return;
    }
    const first = chord;
    chord = false;
    const k = e.key;
    if (e.timeStamp - cameTo.at < fieldStill && kb.el() && stopKey(kb.el()) === cameTo.key && !['j', 'k', 'ArrowDown', 'ArrowUp', 'Escape'].includes(k)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      slk.toast(cameTo.says, 'refused');
      return;
    }
    const el = kb.el();
    // A row drawn as waiting (moveEarly) takes no key of a row until slk
    // answers: the keys that move the keyboard go on.
    const idle = waits(el);
    const row = el?.classList.contains('pn-row') && !idle ? el : null;
    // A row listed without a pin takes Enter, f (Pin) and q (Close
    // thread); e, w, T and s are a pinned row's.
    const un = !!row && unpinned(row);
    let fn = null;
    if (k === 'g' && !first) chord = true;
    else if (k === 'g' || k === 'Home') fn = () => moveTo(stops()[0]);
    else if (k === 'j' || k === 'ArrowDown') fn = () => reveal(kb.move(1));
    else if (k === 'k' || k === 'ArrowUp') fn = () => reveal(kb.move(-1));
    else if (k === 'G' || k === 'End') fn = () => moveTo(stops().at(-1));
    else if (k === 'PageDown' || k === 'PageUp') fn = () => pageBy(k === 'PageDown' ? 1 : -1);
    else if (k === 'Enter' || k === ' ') fn = () => el && press(el); // press takes none on a waiting row
    else if (k === keys.settle) fn = () => row && !un && settleKey(row);
    else if (k === keys.snooze) fn = () => row && !un && snoozeKey(row);
    else if (k === keys.pin) fn = () => row && (un ? pinKey(row) : unpinKey(row));
    else if (k === 'q') fn = () => un && closeKey(row);
    else if (k === keys.session) fn = () => row && !un && sessionKey(row);
    else if (k === keys.group) fn = () => !un && !idle && groupKey(el);
    else if (k === keys.prevThread) fn = () => stepThread(-1, true);
    else if (k === keys.nextThread) fn = () => stepThread(1, true);
    else if (k === 'Escape') fn = back;
    // New thread while its picker is open goes back into the picker's
    // list; else the key is the page's (picker.js opens the picker).
    else if (k === keys.newThread && picking()) fn = back;
    else if (toPage.includes(k)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn?.();
    slk.keyline();
  }, true);
  // u, while a notice has Undo, is taken before the sidebar's keys (above).
  slk.letsThrough.push(() => (inSide ? [...toPage, keys.undo] : null));

  // [ and ] from the thread view: the previous or next pinned thread.
  for (const [name, key, d, label] of [['pinned-previous', keys.prevThread, -1, 'Go to previous pinned thread'], ['pinned-next', keys.nextThread, 1, 'Go to next pinned thread']]) {
    slk.action({
      name,
      label,
      hint: 'Previous, next thread',
      key,
      order: 97,
      group: 'Pinned threads',
      applies: () => frameEl.dataset.view === 'thread' && shown() && threadRows().length > 0,
      run: () => stepThread(d, false),
    });
  }

  // rowNow is the keyboard's row a hint drawn for el acts on when it is
  // clicked: the same row, still here, with nothing open over it.
  const rowNow = (el) => (inSide && !slk.top() && kb.el() === el && el.isConnected ? el : null);

  // kbRow is the keyboard's row, or the one it would come in on (the
  // list of actions asking from another part, slk.runnable).
  const kbRow = () => (inSide ? kb.el() : landing());
  // about is the title of the thread the sidebar's keys act on, when it
  // is not the open one: the list of actions names it beside "Sidebar".
  const about = () => {
    const el = root && kbRow();
    return el?.classList?.contains('pn-row') && el.dataset.key !== root.dataset.open ? el.querySelector('.ttl')?.textContent || '' : '';
  };
  // What the sidebar has no key for: a thread's "…" menu, and Settled's
  // "Show more", for the list of actions (slk.runnable).
  slk.more((place) => {
    if (place !== 'pinned') return [];
    const out = [];
    const el = kbRow();
    if (el?.classList.contains('pn-row') && el.querySelector('.pn-more')) out.push({ label: 'More for this thread…', same: `more ${el.dataset.key}`, run: () => rowNow(el) && openMenu('row', el, 'more') });
    const sm = [...slot.querySelectorAll('.pn-showmore')].find(visible);
    if (sm) out.push({ label: sm.textContent.trim(), run: () => sm.isConnected && showMore(sm) });
    return out;
  });

  // While the keyboard is in the sidebar, the key line names its keys.
  slk.mode({
    group: 'Pinned threads',
    active: here,
    // All keys has the lines of e, w, f and s from the thread's keys of
    // the same letters (threadstate.js), which do here what they do there.
    all: () => [
      { keys: ['j', 'k'], label: 'Move' },
      { keys: ['↵'], label: 'Open a thread or fold a shelf or group' },
      { keys: ['q'], label: 'Close a thread that is not pinned' },
      { keys: [keys.undo], label: 'Undo the move its notice names, while it shows' },
      { keys: [keys.group], label: "Group a thread… or open a group's menu…" },
      { keys: [keys.prevThread, keys.nextThread], label: 'Previous, next thread' },
      { keys: ['Esc'], label: backWords() },
    ],
    hints: () => {
      const el = kbRow();
      const out = [{ keys: ['j', 'k'], label: 'Move' }];
      if (waits(el)) {
        // A row that waits for slk has no key of its own yet.
      } else if (el?.classList.contains('pn-shead') || el?.classList.contains('pn-ghead')) {
        out.push({ keys: ['↵'], label: el.getAttribute('aria-expanded') === 'true' ? 'Fold' : 'Unfold', run: () => rowNow(el) && press(el) });
        if (el.classList.contains('pn-ghead')) out.push({ keys: [keys.group], label: 'Open group menu…', run: () => rowNow(el) && groupKey(el) });
      } else if (el?.classList.contains('pn-row') && unpinned(el)) {
        // A thread that is not pinned: Enter, Pin and Close thread, as
        // the thread's own keys do to it while it is the open one (same).
        const k = el.dataset.key;
        out.push({ keys: ['↵'], label: 'Open', same: `open ${k}`, run: () => rowNow(el) && press(el) });
        out.push({ keys: [keys.pin], label: 'Pin', same: `pin ${k}`, run: () => rowNow(el) && pinKey(el) });
        out.push({ keys: ['q'], label: 'Close thread', run: () => rowNow(el) && closeKey(el) });
      } else if (el?.classList.contains('pn-row')) {
        // same says what a key does to which thread: the thread's own
        // key does it to the open one (threadstate.js), and the list of
        // actions names the two once (slk.runnable).
        const k = el.dataset.key;
        out.push({ keys: ['↵'], label: 'Open', same: `open ${k}`, run: () => rowNow(el) && press(el) });
        const settle = menuAction(el, 'settle-thread') ? 'Settle' : 'Un-settle';
        out.push({ keys: [keys.settle], label: settle, same: `settle ${k}`, run: () => rowNow(el) && settleKey(el) });
        out.push({ keys: [keys.snooze], ...(menuAction(el, 'wake-thread') ? { label: 'Wake' } : { label: 'Snooze', inActions: 'Snooze…' }), same: `snooze ${k}`, run: () => rowNow(el) && snoozeKey(el) });
        out.push({ keys: [keys.pin], label: 'Unpin', same: `pin ${k}`, run: () => rowNow(el) && unpinKey(el) });
        // s opens the thread with its panel showing, as the thread's own
        // s does while the panel is hidden. On the open thread's row
        // while the panel shows, that is what Enter does.
        const sessionShows = k === root.dataset.open && slk.session?.shows();
        if (hasSession(el)) out.push({ keys: [keys.session], label: 'Open with session', same: `${sessionShows ? 'open' : 'session'} ${k}`, run: () => rowNow(el) && sessionKey(el) });
        out.push({ keys: [keys.group], label: 'Group', inActions: 'Group…', same: `group ${k}`, run: () => rowNow(el) && groupKey(el) });
      } else if (el?.dataset.nav === 'sessions') {
        out.push({ keys: ['↵'], label: 'Show sessions…', run: () => rowNow(el) && press(el) });
      } else if (el && !(el.dataset.nav === 'new' && picking())) {
        out.push({ keys: ['↵'], label: 'Open', run: () => rowNow(el) && press(el) });
      }
      // While the picker is open New thread opens nothing: Enter on its
      // row and n go back into the picker's list, which Esc's hint names.
      if (!picking()) out.push({ keys: [keys.newThread], label: 'New thread', run: () => slk.pinned.newThread?.() }); // P1.5: the picker (picker.js)
      out.push({ keys: ['Esc'], label: backWords(), run: back });
      return out;
    },
  });

  // For the columns (columns.js: h stops here), the picker and the open
  // thread: whether the sidebar shows, whether the keyboard is in it,
  // and moving the keyboard in (onto a row, by its key "C/ts") or out.
  // snooze opens the snooze menu for the row key ("C/ts") under anchor,
  // an element outside the sidebar (the open thread's header): the menu
  // snoozes that row's thread, whatever slk opens meanwhile, and whether
  // or not the row shows (anyRow).
  const snooze = (key, anchor) => {
    const row = anyRow(key);
    if (!row) return false;
    openMenu('snooze', row, anchor);
    return true;
  };
  // quiet says a key on the row or header the page put the keyboard on
  // by itself is still refused (cameTo): for tools/pagetest, which waits
  // it out as a reader does.
  slk.pinnedList = {
    shown, reachable, active: here, enter, leave, snooze, about, quiet: () => performance.now() - cameTo.at < fieldStill,
    showEarly, dropEarly, moveEarly, moving: (key) => moving.has(key), closeUnpinned,
  };
})();
