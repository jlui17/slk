// The new-messages button. A column at its end follows what comes in;
// one whose reader is above its end stays where he reads (page.js,
// keepPlace), and a small button just over the column's box says how
// many came in below since he left the end: a down arrow, "2 new
// replies" in a thread and "2 new messages" in a conversation, and G's
// cap while G would go there. A press on it is G in that column
// (select.js, slk.newest): the newest message selected, the column at
// its end, where it follows again. The count drops as he scrolls down
// past what came in, and the button goes when the column is at its end,
// however he got there. His own messages are not counted, nor one slk is
// still sending. It comes and goes with no animation.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const arrow = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M4 9l4 4 4-4"/></svg>';
  // Each column: its messages (col), their stream, the button, what one
  // and many of its messages are called, and the last message of the
  // conversation conv that he has seen (seen).
  const cols = [[thread, 'reply', 'replies'], [channel, 'message', 'messages']].map(([col, one, many]) => {
    const s = col.closest('.stream');
    // A box of no height at the top of the dock's column, above the box
    // and all the dock stacks over it: the button stands on it (toend.css).
    const at = document.createElement('div');
    at.className = 'to-end';
    at.hidden = true;
    at.innerHTML = `<button type="button">${arrow}<span></span><kbd>G</kbd></button>`;
    col.closest('.colbody').querySelector('.dock-in').prepend(at);
    const b = at.firstElementChild;
    const c = { col, s, at, one, many, words: b.querySelector('span'), cap: b.querySelector('kbd'), conv: null, seen: '' };
    // The cursor stays where it is: in the box he writes in.
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      // Pressed by Enter with the cursor on it: the cursor leaves it as
      // his press does, not when the button goes from under it, which
      // the page would take for a move that is not his.
      b.blur();
      slk.newest(col);
      slk.keyline();
    });
    s.addEventListener('scroll', () => draw(c), { passive: true });
    new ResizeObserver(() => draw(c)).observe(s);
    return c;
  });

  // G goes to a column's newest message while the keyboard is in that
  // column: not in a field, which takes the letter, nor in a list or
  // the panel beside the columns.
  const keysIn = (col) => slk.col === col && !inField() && !slk.list?.active() && !slk.pinnedList?.active() && !slk.session?.active();

  function draw(c) {
    const root = c.col.firstElementChild;
    const conv = root?.dataset.thread ? slk.place(root) : '';
    const msgs = [...c.col.querySelectorAll('article.msg')];
    const shown = c.s.clientHeight > 0; // a view in the column's place hides its stream: it is where he left it
    let from = msgs.findIndex((m) => m.id === c.seen);
    // Another conversation opens at its end.
    if (conv !== c.conv || from < 0 || (shown && slk.atEnd(c.s))) from = msgs.length - 1;
    else if (shown) {
      // A message he has scrolled down to, its last line in view, is seen.
      const foot = c.s.getBoundingClientRect().bottom;
      while (from + 1 < msgs.length && msgs[from + 1].getBoundingClientRect().bottom <= foot) from++;
    }
    c.conv = conv;
    c.seen = msgs[from]?.id || '';
    const n = msgs.slice(from + 1).filter((m) => !m.matches('.own, .pending')).length;
    const words = n === 1 ? `1 new ${c.one}` : `${n} new ${c.many}`;
    // Each written only when it changes: the page takes a write as a
    // change to what he sees.
    if (n && c.words.textContent !== words) c.words.textContent = words;
    const cap = keysIn(c.col);
    if (c.cap.hidden === cap) c.cap.hidden = !cap;
    const shows = n > 0 && shown;
    if (c.at.hidden === shows) c.at.hidden = !shows;
  }
  const drawAll = () => cols.forEach(draw);

  // After every batch of parts (a message came in), and after each key,
  // click and move of the cursor (where the keyboard is).
  slk.marks.push({ clear() {}, apply: drawAll });
  const keyline = slk.keyline;
  slk.keyline = function () {
    drawAll();
    return keyline.call(this);
  };
})();
