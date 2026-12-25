// Long cards, plans and containers fold as in slk's terminal and in
// Slack. A plan shows its title until a click on the title opens its
// tasks; a card whose text runs long shows its first lines and a row
// under it saying how many more there are; a container that folds
// (container.go) shows its header, and what it holds when it is open.
// z on the selected message opens every fold of the message when any is
// shut and shuts them all otherwise, as the terminal's z does. A click
// on a plan's title or on a card's fold row opens or folds every card
// and plan of that message at once, as the terminal's click does; a
// click on a container's header turns that container alone, as in
// Slack. The fold is the page's own: slk is told nothing.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // The terminal's rule for a long card (blockkit's foldMinBodyLines and
  // foldPreviewLines; TestPageCardFoldIsTheTerminals holds them
  // together): it folds once its body has this many lines of text, an
  // image's height not counted, and folded shows the first lines, up to
  // its first image.
  const foldMinBodyLines = 6, foldPreviewLines = 3;

  // opened is the messages whose cards and plans show whole, by element
  // id: a thread's parent folds apart in the channel and in the thread,
  // as the terminal's z does in each pane.
  const opened = new Set();
  // turned is the containers he opened or shut, by their message's
  // element id and their place among the message's containers that
  // fold: one he never turned shows as slk drew it, shut or open as its
  // app asked. The place and not the block's id: Slack has an app give
  // its blocks new ids when it updates its message, and a fold he opened
  // stays open through that.
  const turned = new Map(); // `${message's id} ${place}` -> open
  const containers = (msg) => [...msg.querySelectorAll('.cb.folds')];
  const shutFold = '.att.folds.shut, .plan.folds.shut, .cb.folds.shut';

  // A card's head is its author and title, its first children; the rest
  // is its body.
  function bodyOf(card) {
    const all = [...card.children];
    let i = 0;
    while (i < all.length && all[i].matches('.caption, b')) i++;
    return all.slice(i);
  }
  const isImage = (el) => el.matches('.shot, img') || !!el.querySelector('img');

  // fold measures card and, when it is long, folds it (shut) or leaves it
  // open, with its fold row after it. Folded, the card ends under its
  // first lines, counted down its body's blocks.
  function fold(card, shut) {
    const lh = parseFloat(getComputedStyle(card).lineHeight);
    const body = bodyOf(card);
    if (!lh || !body.length) return false;
    let lines = 0;
    let shown = -1; // the lines before the first image
    const blocks = []; // { el, n }: each block of text and its lines
    for (const el of body) {
      if (isImage(el)) {
        if (shown < 0) shown = lines;
        continue;
      }
      const n = Math.round(el.getBoundingClientRect().height / lh);
      blocks.push({ el, n, before: shown < 0 });
      lines += n;
    }
    if (lines < foldMinBodyLines) return false;
    shown = Math.min(foldPreviewLines, shown < 0 ? lines : shown);
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'fold-row';
    if (shut) {
      const top = card.getBoundingClientRect().top;
      let end = body[0].getBoundingClientRect().top;
      let need = shown;
      for (const b of blocks) {
        if (!need || !b.before) break;
        const r = b.el.getBoundingClientRect();
        end = r.top + Math.min(need, b.n) * lh;
        need -= Math.min(need, b.n);
      }
      card.classList.add('shut');
      card.style.maxHeight = `${end - top}px`;
      row.textContent = `${lines - shown} more lines · z to expand`;
    } else {
      row.textContent = 'z to collapse';
    }
    card.classList.add('folds');
    card.after(row);
    return true;
  }

  // unfold takes a card's fold off: its row, its height and its marks.
  function unfold(card) {
    if (card.nextElementSibling?.matches('.fold-row')) card.nextElementSibling.remove();
    card.classList.remove('folds', 'shut');
    card.style.maxHeight = '';
    delete card.dataset.fold;
    delete card.dataset.foldW;
  }
  // refold brings every card's and plan's fold up to date. A card stays
  // as it is folded while it is the same element, folded the same way at
  // the same width: taken off around slk's redraw, its fold row left the
  // page under his press, and the stream's content changed size for a
  // moment. all (a resize of the window) folds every card again.
  function refold(all) {
    // A container slk drew again comes shut or open as its app asked:
    // what he chose goes back on it.
    for (const [at, open] of turned) {
      const [id, place] = at.split(' ');
      const msg = document.getElementById(id);
      if (msg) containers(msg)[place]?.classList.toggle('shut', !open);
    }
    for (const row of document.querySelectorAll('.fold-row')) if (!row.previousElementSibling?.matches('.att.folds')) row.remove();
    for (const plan of document.querySelectorAll('article.msg .plan')) {
      const folds = !!plan.querySelector(':scope > h3') && !!plan.querySelector(':scope > .task');
      plan.classList.toggle('folds', folds);
      plan.classList.toggle('shut', folds && !opened.has(plan.closest('article.msg').id));
    }
    // A card in a column the frame hides has no size: it folds at the
    // first redraw after the column shows.
    for (const card of document.querySelectorAll('article.msg .att:not(.att .att)')) {
      const want = opened.has(card.closest('article.msg').id) ? 'open' : 'shut';
      const w = String(Math.round(card.getBoundingClientRect().width));
      if (!all && w !== '0' && card.dataset.foldW === w && (card.dataset.fold === want || card.dataset.fold === 'short')) continue;
      unfold(card);
      if (!card.getClientRects().length) continue;
      card.dataset.fold = fold(card, want === 'shut') ? want : 'short';
      card.dataset.foldW = w;
    }
  }
  const foldMark = { clear() {}, apply: () => refold(false) };
  slk.marks.push(foldMark);
  const redraw = (all = false) => {
    refold(all);
    slk.keyline();
  };
  addEventListener('resize', () => requestAnimationFrame(() => redraw(true)));

  function toggle(id) {
    if (!opened.delete(id)) opened.add(id);
    redraw();
  }

  for (const col of document.querySelectorAll('.stream-in')) col.addEventListener('click', (e) => {
    // As the terminal's click on a fold row, it selects the message too.
    const at = e.target.closest('.plan.folds > h3, .fold-row');
    if (!at) return;
    select(at.closest('article.msg'));
    toggle(at.closest('article.msg').id);
  });

  // held runs turn, which opens or shuts folds of the message at is in,
  // and leaves at (the header he pressed, the message z is on) where it
  // stood in the window, at y: a fold opens downward, under a header
  // that stays under his pointer. Left alone, a stream at its newest
  // message stays at its end and carries the header up (page.js,
  // keepPlace), and the click's selection scrolls a message that
  // reaches past the stream's edge into view. Where the stream has
  // become too short for that (a fold shut near its end), the browser's
  // pull into range stands, as the page's own scroll.
  function held(at, y, turn) {
    turn();
    redraw();
    const s = at.closest('.stream');
    if (s) slk.keepScroll(s, s.scrollTop + at.getBoundingClientRect().top - y);
  }

  // A click on a container's header turns that container alone, as in
  // Slack; a click on a link or a mention in its title, or one that ends
  // a selection of its text, does what it does anywhere (pressSelects).
  // Where the header stands is read as the click goes down the page, and
  // the fold turns as it comes back up, after the column's own listeners
  // (select.js selects the message there, and may scroll it).
  let pressed = null; // { head, y }
  document.addEventListener('click', (e) => {
    const head = e.target.closest?.('.stream-in .cb.folds > .cb-head');
    pressed = head && slk.pressSelects(e.target) ? { head, y: head.getBoundingClientRect().top } : null;
  }, true);
  document.addEventListener('click', () => {
    if (!pressed) return;
    const { head, y } = pressed;
    pressed = null;
    const c = head.parentElement;
    const msg = c.closest('article.msg');
    held(head, y, () => turned.set(`${msg.id} ${containers(msg).indexOf(c)}`, c.matches('.shut')));
  });

  // z on the selected message, as in slk: it applies only to a message
  // with a card long enough to fold, a plan, or a container that folds.
  // It opens them all when any is shut and shuts them all otherwise. Shut
  // from under him (he had scrolled past the first fold's header, which
  // is now wholly above the stream's edge), the message comes back into
  // view, as a selection does; with that header in view nothing moves,
  // so z and z again leave the stream where it was, at its end too.
  const folds = (msg) => !!msg?.el.querySelector('.att.folds, .plan.folds, .cb.folds');
  function turnAll(el) {
    const open = !!el.querySelector(shutFold);
    held(el, el.getBoundingClientRect().top, () => {
      if (open) opened.add(el.id);
      else opened.delete(el.id);
      containers(el).forEach((c, i) => turned.set(`${el.id} ${i}`, open));
    });
    const head = el.querySelector('.cb.folds > .cb-head, .plan.folds > h3, .att.folds');
    if (!open && head?.getBoundingClientRect().bottom <= el.closest('.stream')?.getBoundingClientRect().top) slk.ownScroll(el, (m) => m.scrollIntoView({ block: 'nearest' }));
  }
  slk.action({
    name: 'fold',
    label: 'Expand or collapse folded parts',
    get hint() {
      return slk.target.message?.()?.el.querySelector(shutFold) ? 'Expand' : 'Collapse';
    },
    inActions() {
      return `${this.hint} folded parts`;
    },
    key: 'z',
    order: 76,
    group: 'On the selected message',
    // z on a folded message opens and closes the message (foldrules.js).
    applies: (msg) => folds(msg) && !slk.foldrules?.turns(msg),
    run: (msg) => turnAll(msg.el),
  });
})();
