// What the page says in answer to something the reader did, in two
// places.
//
// A confirmation (kind 'done': "Copied the text", "Marked unread") is a
// toast: a card in the window's top right corner, where T3 Code shows
// its toasts and where the notice of a pinned move shows (pinned.js,
// whose card sits in the same stack, #toasts). It goes by itself after
// 2.5 s, not while the pointer or the keyboard is on the stack, at
// once by its close button, and when the reader opens a menu or a
// dialog over it. One shows at a time: a later one takes the place of
// the one that shows, with its own time, so the corner never says what
// a later action made untrue; the same words said again while they show
// start their time again. A toast and an open menu or dialog are never
// in the same place: a confirmation that comes where one stands is said
// in the key line. Two toasts show at most, the later under the earlier:
// a confirmation that would be the third is said in the key line too.
// Its first sentence is its title,
// without the full stop, and the rest sits under it, as the pinned
// move's title sits under its words; a key it names is drawn as a key
// cap. The slk look draws no cards: there a confirmation shows in the
// key line.
//
// Anything else (a refusal, a failure, a hint) shows in the key line, as
// slk shows its toasts in its status bar: one line, the newest only,
// gone after a few seconds. It takes room from the key line's hints, so
// the line is drawn again when one shows and when it goes: a hint it
// leaves no room for goes whole, and comes back with the room.
//
// What slk says in its status bar because of something the page did
// ("Marked unread", "Couldn't set star") comes as the toasts part, with
// no kind, and shows as a toast too, for 4 s: the page cannot tell which
// of them are failures, to be read, so each is held as one. No
// confirmation takes the place of slk's word, of a refusal or of a
// failure: beside slk's toast it goes under it, and in the key line it
// waits for the word there to go. slk keeps only the toasts the page
// says nowhere else (threadpage_toasts_fork.go), so none shows twice;
// the terminal's own toasts stay in the terminal.
//
//   slk.toast(text, kind)  says text: kind 'done' as a toast, 'refused'
//                          or 'failed' in the key line, marked as a note
//                          under a message is marked, '' in the key line;
//                          text is words, or a list of words and key
//                          caps (slk.keyCap)
//   slk.saying(text)       whether the key line shows text now
//   slk.untoast(text)      takes text off the key line if it still
//                          shows: what it says is no longer so (a form
//                          it names closed); with no text, whatever
//                          shows there (a drag starts)
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const shows = 4000;
  const el = document.createElement('span');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.hidden = true;
  const words = el.appendChild(document.createElement('span'));
  document.getElementById('keyline-right').prepend(el);

  // fit cuts the words at a word's end when the line is too narrow for
  // them all, as the banner's quotes are (the title keeps them whole).
  function fit() {
    const text = el.title;
    words.textContent = text;
    if (el.hidden || words.scrollWidth <= words.clientWidth) return;
    const w = text.split(' ');
    for (let n = w.length - 1; n > 0; n--) {
      words.textContent = `${w.slice(0, n).join(' ').replace(/[,;:.]$/, '')}…`;
      if (words.scrollWidth <= words.clientWidth) return;
    }
  }
  addEventListener('resize', fit);

  // ---------- The toasts in the corner ----------

  const stack = document.getElementById('toasts');
  const cardShows = 2500;
  // The cards that show, one of a kind at most: the page's confirmation
  // (done) and slk's own word (slk). Each is { card, text, left, from,
  // timer }: its words, its time left, since when that runs (0: held),
  // its timer.
  const cards = {};
  const closeIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/></svg>';
  // The stack is held (.pointer-on) once the reader moves his pointer on
  // it. A toast that comes under a pointer at rest is not held by it: it
  // would stay until he moved the pointer away.
  const kept = () => stack.matches('.pointer-on:hover, :focus-within');
  function drop(kind) {
    if (!cards[kind]) return;
    clearTimeout(cards[kind].timer);
    cards[kind].card.remove();
    delete cards[kind];
  }
  function run(kind) {
    const c = cards[kind];
    c.from = performance.now();
    c.timer = setTimeout(() => drop(kind), c.left);
  }
  function hold(kind) {
    const c = cards[kind];
    if (!c?.from) return;
    clearTimeout(c.timer);
    c.left -= performance.now() - c.from;
    c.from = 0;
  }
  for (const on of ['mouseover', 'mousemove']) stack.addEventListener(on, () => slk.pointerMoved() && stack.classList.add('pointer-on'));
  stack.addEventListener('mouseleave', () => stack.classList.remove('pointer-on'));
  for (const on of ['mouseover', 'mousemove', 'focusin']) stack.addEventListener(on, () => kept() && Object.keys(cards).forEach(hold));
  // After the event: the cursor has moved by then.
  for (const off of ['mouseleave', 'focusout']) stack.addEventListener(off, () => setTimeout(() => kept() || Object.keys(cards).forEach((kind) => cards[kind].from || run(kind))));
  // A press keeps the cursor where it is (a box keeps it).
  stack.addEventListener('mousedown', (e) => e.preventDefault());
  stack.addEventListener('click', (e) => {
    const card = e.target.closest('.toast-x')?.parentElement;
    for (const kind of Object.keys(cards)) if (cards[kind].card === card) drop(kind);
  });
  const visible = (e) => e.getClientRects().length > 0;
  const showing = () => [...stack.children].filter(visible);
  // underLayer says whether a toast stands where an open menu or dialog
  // does. The two are never in the same place: a toast would cover a row
  // of what the reader opened and take his press on it.
  function underLayer(toast) {
    const b = toast.getBoundingClientRect();
    return slk.layers.some((l) => {
      const r = l.open() && l.el?.()?.getBoundingClientRect();
      return r && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
    });
  }
  const plain = (said) => [].concat(said || []).map((p) => p.textContent ?? p).join('');
  // card shows said (words, or words and key caps) as a toast of its
  // kind for life ms, in the place of the one of its kind that shows, or
  // says that it shows none and the key line is to say it: in the slk
  // look, where an open menu or dialog stands in its place, and for a
  // confirmation that would be the third toast. slk's word takes the
  // confirmation's place then: the reader has seen that one.
  function card(said, life = cardShows, kind = 'done') {
    if (document.documentElement.dataset.look !== 't3') return false;
    const text = plain(said);
    const was = cards[kind];
    if (was?.text === text) hold(kind);
    else {
      if (!was && showing().length >= 2) {
        if (kind === 'done') return false;
        drop('done');
      }
      const it = document.createElement('div');
      it.className = 'toast-card';
      const words = it.appendChild(document.createElement('div'));
      words.className = 't';
      const title = words.appendChild(document.createElement('b'));
      const rest = Object.assign(document.createElement('span'), { className: 'tt' });
      for (const p of [].concat(said)) {
        const cut = !rest.parentNode && typeof p === 'string' && p.match(/^(.*?[.!?])\s+(.*)$/s);
        if (!cut) (rest.parentNode ? rest : title).append(p);
        else {
          title.append(cut[1]);
          words.append(rest);
          rest.append(cut[2]);
        }
      }
      if (title.lastChild?.nodeType === Node.TEXT_NODE) title.lastChild.data = title.lastChild.data.replace(/\.$/, '');
      const x = it.appendChild(document.createElement('button'));
      x.type = 'button';
      x.className = 'toast-x';
      x.tabIndex = -1;
      x.title = 'Dismiss';
      x.setAttribute('aria-label', 'Dismiss');
      x.innerHTML = closeIcon;
      clearTimeout(was?.timer);
      if (was) was.card.replaceWith(it);
      else stack.append(it);
      cards[kind] = { card: it };
    }
    Object.assign(cards[kind], { text, left: life, from: 0, timer: 0 });
    place();
    if (underLayer(cards[kind].card)) {
      drop(kind);
      return false;
    }
    if (!kept()) run(kind);
    return true;
  }

  // place puts the stack 12 px under the headers of what lies under its
  // corner: the columns' headers and the open thread's line under its
  // header (threadstate.js), which holds Un-settle or Wake at its right.
  // Where a message's bar (the selected message's, or that of the message
  // under the pointer: one shows at a time, select.js) or the control the
  // reader pressed with the pointer stands in that place, the stack
  // starts 4 px under it: between the message's name and its first line
  // of text, so it hides whole lines. Its place is where those stand now,
  // so it steps down for a bar that opens under it and back when the bar
  // goes; never while the pointer is on it. It says whether a toast shows.
  // A list's row that is a button to a screen reader (page.js, rowButton)
  // is no control here either: a toast stands over it as over any row.
  let pressed = null; // the control his pointer pressed last, until a key
  addEventListener('pointerdown', (e) => {
    pressed = stack.contains(e.target) ? pressed : e.target.closest?.(`button, a, [role="button"]:not(${rowButton})`) || null;
  }, true);
  addEventListener('keydown', () => {
    pressed = null;
  }, true);
  function place() {
    if (!showing().length) {
      stack.classList.remove('pointer-on');
      return false;
    }
    if (stack.matches(':hover')) return true;
    const right = innerWidth - 16;
    const left = right - stack.offsetWidth;
    let top = 52;
    for (const e of document.querySelectorAll('#head, #chan-head, .ts-row')) {
      if (!visible(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.right > left && r.left < right && r.top < 120) top = Math.max(top, r.bottom);
    }
    top += 12;
    const inPlace = [pressed, ...document.querySelectorAll('.msg > .acts')].filter((e) => e?.isConnected && visible(e)).map((e) => e.getBoundingClientRect());
    for (const r of inPlace.sort((a, b) => a.top - b.top)) {
      if (r.right > left && r.left < right && r.bottom > top && r.top < top + stack.offsetHeight) top = r.bottom + 4;
    }
    stack.style.top = `${Math.round(top)}px`;
    return true;
  }
  // While a toast shows, each frame: nothing tells a script that a bar
  // was drawn, that a header moved, or that a layer opened. A menu or a
  // dialog the reader opens where a card shows takes the card away, and
  // the pinned move's toast, when it comes as the third, the confirmation.
  // The pinned move's toast is only out of sight (.under-layer) while a
  // layer stands where it is, and back when the layer goes, for the time
  // it has left: its Undo is not lost to a menu.
  let watching = false;
  function watch() {
    watching = place();
    if (!watching) return;
    for (const toast of showing()) {
      const kind = Object.keys(cards).find((k) => cards[k].card === toast);
      if (!kind) toast.classList.toggle('under-layer', underLayer(toast));
      else if (underLayer(toast)) drop(kind);
    }
    if (showing().length > 2) drop('done');
    requestAnimationFrame(watch);
  }
  new MutationObserver(() => watching || watch()).observe(stack, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });

  // ---------- The key line's word ----------

  let timer = 0;
  let firm = false; // the word on the line is a refusal, a failure or slk's own, which may be one: a confirmation waits for it to go
  let next = ''; // the confirmation that waits
  function hide() {
    clearTimeout(timer);
    el.hidden = true;
    slk.keyline();
    const waited = next;
    next = '';
    if (waited) line(waited, '');
  }
  function line(text, kind, own = false) {
    firm = own || kind === 'refused' || kind === 'failed';
    el.dataset.kind = kind;
    el.title = text;
    el.hidden = false;
    fit();
    slk.keyline();
    clearTimeout(timer);
    timer = setTimeout(hide, shows);
  }
  function toast(said, kind = '') {
    const text = plain(said);
    if (!text) return;
    if (kind !== 'done') line(text, kind);
    else if (card(said)) return;
    else if (!el.hidden && firm) next = text;
    else line(text, '');
  }

  // seen is the ids shown already; the first part only fills it, so a
  // page opened or reloaded does not say again what slk said before.
  let seen = null;
  slk.part('toasts', (html) => {
    const all = [...(html.firstElementChild?.children || [])].map((i) => ({ id: i.dataset.id, text: i.textContent }));
    if (!seen) {
      seen = new Set(all.map((t) => t.id));
      return;
    }
    const fresh = all.filter((t) => !seen.has(t.id));
    for (const t of fresh) seen.add(t.id);
    // slk's words keep the key line's time, and no confirmation takes
    // their place: some are failures, to be read.
    for (const t of fresh) card(t.text, shows, 'slk') || line(t.text, '', true);
  });
  slk.toast = toast;
  slk.saying = (text) => !el.hidden && el.title === text;
  slk.untoast = (text) => {
    if (text === undefined) next = '';
    if (el.hidden || (text !== undefined && el.title !== text)) return;
    hide();
  };
})();
