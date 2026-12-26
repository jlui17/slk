// Full screen for the thread: t, or the button in the thread's header,
// makes the open thread fill the page: the channel list and the channel
// column go, and the thread stays one reading column with its box, its
// header naming the channel. In the t3 look the pinned sidebar stays at
// the left, and the thread fills the room right of it. t again, or
// closing the thread, goes back.
// The zoom is the page's own: slk's terminal does not zoom with it, and
// slk's own t does not zoom the page. A column the zoom hides takes no
// space, so the page's look report (look.js) does not count it seen.
// In the t3 look's Slack view and thread view the full screen is the
// thread view itself (unpinned.js): t and the button go there and back,
// and nothing zooms.
(() => {
  let zoomed = false;
  let listWasHidden = false; // Ctrl+B's state when the zoom began, given back after

  const hasThread = () => frameEl.classList.contains('has-thread');

  function set(on) {
    if (on === zoomed) return;
    zoomed = on;
    if (on) {
      listWasHidden = frameEl.classList.contains('list-hidden');
      frameEl.classList.add('list-hidden'); // the list's keys leave it as Ctrl+B's hide does
      slk.list?.leave();
      slk.focusColumn(thread);
    } else {
      frameEl.classList.toggle('list-hidden', listWasHidden);
    }
    frameEl.classList.toggle('thread-zoom', on);
    // The button that turns is another control: the cursor leaves it, so
    // a Space after his click does not turn the zoom back.
    b.blur();
    // Every batch's end, as a cover does: the header's buttons, the
    // keyboard's column and the look report follow.
    slk.redrawMarks();
    slk.keyline();
  }
  // viewed says the frame's views take t (unpinned.js); full, that the
  // thread fills the page now, by the thread view or the zoom.
  const viewed = () => !!slk.threadFull?.applies();
  const full = () => (viewed() ? slk.threadFull.on() : zoomed);
  function toggle() {
    if (!viewed()) return set(!zoomed && hasThread() && frameEl.classList.contains('has-channel'));
    slk.threadFull.toggle();
    b.blur(); // the button that turned is another control, as in set
  }
  slk.zoomed = () => zoomed;

  const svg = (d) => `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
  const grow = svg('M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9');
  const shrink = svg('M13 7H9V3M3 9h4v4M9 7l4.5-4.5M7 9l-4.5 4.5');

  // One button, left in the header through a redraw of the marks (as
  // header.js leaves its ⋯): a press a commit of slk's spans keeps its
  // click. It changes only when the zoom does, or the thread it is for
  // (data-for: the button for another thread is another control).
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'zoom';
  slk.marks.push({
    clear() {},
    apply() {
      if (zoomed && (!hasThread() || viewed())) set(false); // the thread closed, or a view took its place
      const inner = hasThread() ? head.firstElementChild : null;
      if (!inner) return void b.remove();
      const place = slk.place(thread.firstElementChild);
      if (b.dataset.for !== place) b.dataset.for = place;
      if (b.getAttribute('aria-pressed') !== String(full())) {
        b.title = full() ? 'Back to the columns   t' : 'Full screen   t';
        b.setAttribute('aria-label', full() ? 'Back to the columns' : 'Full screen');
        b.setAttribute('aria-pressed', String(full()));
        b.innerHTML = full() ? shrink : grow;
      }
      if (b.parentElement === inner) return;
      const x = inner.querySelector(':scope > .cmd-more') || inner.querySelector(':scope > .x');
      if (x) x.before(b);
      else inner.append(b);
    },
  });
  head.addEventListener('click', (e) => {
    if (e.target.closest('.zoom')) toggle();
  });

  // t, in the key line beside q while a thread is open.
  slk.action({
    name: 'zoom-thread',
    get label() {
      return zoomed ? 'Leave full screen' : 'Show thread full screen';
    },
    get hint() {
      return full() ? 'Leave full screen' : 'Full screen';
    },
    key: 't',
    order: 89,
    group: 'Thread',
    applies: () => hasThread() && frameEl.classList.contains('has-channel'),
    run: toggle,
  });
})();
