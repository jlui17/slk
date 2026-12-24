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
// The Claude Code panel's transcript has the same button (session.js,
// slk.session.end): "2 new lines" for the lines of the transcript that
// came in or changed below, and a press on it, or G in the panel, puts
// the transcript at its end.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const arrow = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M4 9l4 4 4-4"/></svg>';
  // A place that has the button says of itself: the stream it scrolls
  // (s); where the button's holder goes (put); what one and many of what
  // comes in are called; how many came in below since he left its end
  // (count, asked at each draw and told whether the stream shows: a view
  // in the place's stead hides it, and it is where he left it); what a
  // press on the button does (go); and whether G would do that now
  // (takesG).
  //
  // A column: its messages (col), and the last message of the
  // conversation conv that he has seen (seen). G goes to a column's
  // newest message while the keyboard is in that column: not in a field,
  // which takes the letter, nor in a list or the panel beside the columns.
  const columns = [[thread, 'reply', 'replies'], [channel, 'message', 'messages']].map(([col, one, many]) => {
    const s = col.closest('.stream');
    let conv = null, seen = '';
    return {
      s, one, many,
      // A box of no height at the top of the dock's column, above the box
      // and all the dock stacks over it: the button stands on it (toend.css).
      put: (at) => col.closest('.colbody').querySelector('.dock-in').prepend(at),
      count(shown) {
        const root = col.firstElementChild;
        const now = root?.dataset.thread ? slk.place(root) : '';
        const msgs = [...col.querySelectorAll('article.msg')];
        let from = msgs.findIndex((m) => m.id === seen);
        // Another conversation opens at its end.
        if (now !== conv || from < 0 || (shown && slk.atEnd(s))) from = msgs.length - 1;
        else if (shown) {
          // A message he has scrolled down to, its last line in view, is seen.
          const foot = s.getBoundingClientRect().bottom;
          while (from + 1 < msgs.length && msgs[from + 1].getBoundingClientRect().bottom <= foot) from++;
        }
        conv = now;
        seen = msgs[from]?.id || '';
        return msgs.slice(from + 1).filter((m) => !m.matches('.own, .pending')).length;
      },
      go: () => slk.newest(col),
      takesG: () => slk.col === col && !inField() && !slk.list?.active() && !slk.pinnedList?.active() && !slk.session?.active(),
    };
  });
  // Each place with its button.
  const places = [...columns, ...(slk.session?.end ? [slk.session.end] : [])].map((p) => {
    const at = document.createElement('div');
    at.className = 'to-end';
    at.hidden = true;
    at.innerHTML = `<button type="button">${arrow}<span></span><kbd>G</kbd></button>`;
    p.put(at);
    const b = at.firstElementChild;
    const c = { ...p, at, words: b.querySelector('span'), cap: b.querySelector('kbd') };
    // The cursor stays where it is: in the box he writes in.
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      // Pressed by Enter with the cursor on it: the cursor leaves it as
      // his press does, not when the button goes from under it, which
      // the page would take for a move that is not his.
      b.blur();
      c.go();
      slk.keyline();
    });
    c.s.addEventListener('scroll', () => draw(c), { passive: true });
    new ResizeObserver(() => draw(c)).observe(c.s);
    return c;
  });

  function draw(c) {
    const shown = c.s.clientHeight > 0;
    const n = c.count(shown);
    const words = n === 1 ? `1 new ${c.one}` : `${n} new ${c.many}`;
    // Each written only when it changes: the page takes a write as a
    // change to what he sees.
    if (n && c.words.textContent !== words) c.words.textContent = words;
    const cap = c.takesG();
    if (c.cap.hidden === cap) c.cap.hidden = !cap;
    const shows = n > 0 && shown;
    if (c.at.hidden === shows) {
      c.at.hidden = !shows;
      c.s.classList.toggle('has-to-end', shows); // the stream fades out above it (toend.css)
    }
  }
  const drawAll = () => places.forEach(draw);

  // After every batch of parts (a message came in), and after each key,
  // click and move of the cursor (where the keyboard is).
  slk.marks.push({ clear() {}, apply: drawAll });
  const keyline = slk.keyline;
  slk.keyline = function () {
    drawAll();
    return keyline.call(this);
  };
})();
