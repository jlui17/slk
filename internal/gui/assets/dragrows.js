// Dragging the rows of a list with the mouse: what every list whose
// rows he drags shares (the pinned sidebar, pinneddrag.js; the rules of
// Folded messages, foldrules.js). A row held and moved more than a few
// pixels is lifted: it stays in its place, dimmed; a chip with its name
// goes with the pointer; a line shows the slot between two rows a
// release would drop it in, or what would take it has an outline; the
// release tells the list, which posts the move. No row moves here: slk
// draws the list again. A press that moves less is the click it always
// was. Esc, the window losing the focus or changing size, the browser
// taking the pointer away, and the list drawn in another order all end
// the drag with nothing sent.
// A finger scrolls: only the mouse drags. While a row is held the one
// key that works is Esc, and the list's key line names it alone: each
// list says so where its key line is made (slk.dragRows.held).
//
// slk.dragRows(of) has the rows of one list dragged. of is the list:
//   root        the element whose rows are pressed
//   rowAt(e)    what a press at e holds, null for none (a press on a
//               row's button is that button's)
//   lifted(el)  what takes the held look for el (default: el)
//   title(el)   the chip's words
//   begin(d)    the drag d starts: the list notes what it needs on it
//   order()     the list as drawn, as a string: a drag aims at it, and
//               ends when it is drawn another
//   observe     [element, MutationObserver's options]: what a draw of
//               the list changes
//   scroller()  the element a row held near its top or bottom edge
//               scrolls; the line stays inside it
//   targetAt(d, x, y)  where a release at x, y would drop what is held:
//               { y, left, right } for a line there, { on } for an
//               outline on that element, null for nowhere
//   chipClear() the x the chip stays right of, where it must cover
//               nothing of the list (default: beside the pointer)
//   why(d)      what a release with nowhere to go says, '' for nothing
//   drop(d, t)  the release, at the target t
// slk.dragRows.held() is the row held now, null for none.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const startAfter = 6; // px the pointer moves with the button down before the press is a drag
  const scrollEdge = 28; // px from the list's top or bottom where a drag scrolls it
  const scrollStep = 9; // px a frame
  const chipGap = 12; // px from the pointer to the chip beside it
  const make = (cls) => {
    const el = Object.assign(document.createElement('div'), { className: cls, hidden: true });
    document.body.append(el);
    return el;
  };
  const line = make('pn-dropline');
  const chip = make('pn-dragchip');

  let press = null; // { of, el, pointer, x, y }: the mouse's button is down on a row
  let drag = null; // { of, el, lifted, pointer, x, y, order, target, chipWidth } and what its list notes on it
  let ownClick = false; // the click the browser makes of a drag's release is not a click on the row

  // mark gives el the class cls once: a class set again is a change of
  // the list to drawn below, which would then never rest.
  const mark = (el, cls) => el && !el.classList.contains(cls) && el.classList.add(cls);
  const unmark = (but) => {
    for (const el of document.querySelectorAll('.pn-droptarget')) if (el !== but) el.classList.remove('pn-droptarget');
  };

  // show draws where the drop would go: the line in its slot, or the
  // outline on what would take the row; the pointer says when there is
  // nowhere.
  function show() {
    const t = drag.target;
    unmark(t?.on);
    mark(t?.on, 'pn-droptarget');
    document.documentElement.classList.toggle('pn-nodrop', !t);
    const box = drag.of.scroller()?.getBoundingClientRect();
    line.hidden = !t || !!t.on || !box || t.y === undefined;
    if (!line.hidden) {
      // A slot whose edge is past the list's visible part (the row under
      // the pointer is cut by the list's edge, as while the list scrolls
      // under a row held there) has its line at that edge: the line
      // stays inside the list he sees.
      const y = Math.min(Math.max(t.y, box.top + 1), box.bottom - 1);
      line.style.left = `${Math.round(t.left)}px`;
      line.style.width = `${Math.round(t.right - t.left)}px`;
      line.style.top = `${Math.round(y) - 1}px`;
    }
    // The chip is at the pointer's height, beside the pointer, and right
    // of what its list keeps clear; at the window's right edge it is on
    // the pointer's other side.
    const beside = Math.max(drag.x + chipGap, drag.of.chipClear?.() ?? 0);
    chip.style.left = `${beside + drag.chipWidth <= innerWidth ? beside : drag.x - chipGap - drag.chipWidth}px`;
    chip.style.top = `${drag.y}px`;
  }

  function aim() {
    drag.target = drag.of.targetAt(drag, drag.x, drag.y);
    show();
  }

  // A drag near the list's top or bottom scrolls it, a frame at a time.
  function edgeScroll(d) {
    if (drag !== d) return;
    const list = d.of.scroller();
    const box = list?.getBoundingClientRect();
    if (box && drag.x >= box.left && drag.x <= box.right) {
      const by = drag.y < box.top + scrollEdge && drag.y >= box.top ? -scrollStep : drag.y > box.bottom - scrollEdge && drag.y <= box.bottom ? scrollStep : 0;
      const was = list.scrollTop;
      if (by) slk.ownScroll(list, (l) => { l.scrollTop += by; });
      if (list.scrollTop !== was) aim();
    }
    requestAnimationFrame(() => edgeScroll(d));
  }

  // The list was drawn while a row is held: the same list keeps the drag
  // (and the look of what is held, which the draw took), another ends
  // it.
  const drawn = new MutationObserver(() => {
    if (!drag) return;
    if (drag.of.order() !== drag.order || !drag.el.isConnected) return end('The list changed. Drag again.');
    mark(drag.lifted, 'pn-lifted');
    aim();
  });

  function start(e) {
    const { of, el } = press;
    drag = { of, el, lifted: of.lifted?.(el) || el, pointer: press.pointer, x: e.clientX, y: e.clientY, order: of.order(), target: null, chipWidth: 0 };
    of.begin?.(drag);
    press = null;
    ownClick = true;
    slk.pressDrags();
    drag.lifted.classList.add('pn-lifted');
    document.documentElement.classList.add('pn-dragging');
    chip.textContent = of.title(el);
    chip.hidden = false;
    drag.chipWidth = chip.offsetWidth;
    el.setPointerCapture(drag.pointer);
    drawn.observe(...of.observe);
    const d = drag;
    requestAnimationFrame(() => edgeScroll(d));
    aim();
    // What the key line still says of an earlier move (a refusal) is not
    // about this drag.
    slk.untoast();
    slk.keyline();
  }

  // end ends the drag with nothing sent, and says why when the list
  // ended it.
  function end(why = '') {
    if (!drag) return;
    const d = drag;
    drag = null;
    drawn.disconnect();
    d.lifted.classList.remove('pn-lifted');
    unmark(null);
    document.documentElement.classList.remove('pn-dragging', 'pn-nodrop');
    line.hidden = true;
    chip.hidden = true;
    if (d.el.hasPointerCapture(d.pointer)) d.el.releasePointerCapture(d.pointer);
    slk.keyline();
    if (why) slk.toast(why, 'refused');
  }

  slk.dragRows = (of) => {
    of.root.addEventListener('pointerdown', (e) => {
      if (drag || e.button !== 0 || e.pointerType !== 'mouse' || e.ctrlKey || !trusted(e)) return;
      const el = of.rowAt(e);
      if (el) press = { of, el, pointer: e.pointerId, x: e.clientX, y: e.clientY };
    });
  };
  slk.dragRows.held = () => drag?.el || null;

  addEventListener('pointermove', (e) => {
    if (press && e.pointerId === press.pointer) {
      if (!e.buttons) press = null;
      else if (Math.hypot(e.clientX - press.x, e.clientY - press.y) >= startAfter && press.el.isConnected) start(e);
      else return;
    }
    if (!drag || e.pointerId !== drag.pointer) return;
    // A move with no button down: the release never reached the page.
    if (!e.buttons) return end();
    drag.x = e.clientX;
    drag.y = e.clientY;
    aim();
  });
  addEventListener('pointerup', (e) => {
    press = null;
    // The release's click, if the browser makes one, comes before this.
    if (ownClick) setTimeout(() => { ownClick = false; }, 0);
    if (!drag || e.pointerId !== drag.pointer) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    aim();
    const d = drag;
    const t = d.target;
    end(t ? '' : d.of.why?.(d) || '');
    if (t) d.of.drop(d, t);
  });
  // The click the browser makes of the release, on the row that was
  // held, opens nothing. A release that makes none, or never reaches the
  // page, leaves the next click alone: the release's own turn ends the
  // wait, and so does the next press.
  addEventListener('click', (e) => {
    if (!ownClick) return;
    ownClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  // A press starts anew: the one before it holds nothing.
  addEventListener('pointerdown', () => {
    ownClick = false;
    press = null;
  }, true);
  // While a row is held Esc ends the drag, and the keys of its list and
  // of the columns do nothing: the key line names Esc alone. The
  // browser's own chords are left to it.
  addEventListener('keydown', (e) => {
    if (!drag) return;
    e.stopImmediatePropagation();
    if (e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (e.key === 'Escape') end();
  }, true);
  // The browser took the pointer away (a system gesture, a pen leaving):
  // no release will come.
  addEventListener('pointercancel', (e) => drag && e.pointerId === drag.pointer && end());
  addEventListener('blur', (e) => e.target === window && end());
  addEventListener('resize', () => end());
})();
