// Dragging the pinned sidebar's rows with the mouse (docs/fork.md,
// "Thread groups"): a row of the list or a group's header, held and
// moved more than a few pixels, is lifted; a line shows the slot between
// two rows it would be dropped in, or a group takes an outline; the
// release posts place-thread or place-thread-group naming the slot's two
// neighbours, and slk gives the row its place. No row moves here: slk
// draws the list again. A press that moves less is the click it always
// was. Esc, the window losing the focus or changing size, the browser
// taking the pointer away, and slk drawing the list in another order all
// end the drag with nothing sent.
// A finger scrolls: only the mouse drags. While a row is held the key
// line names the one key that works, Esc, and no row shows its buttons.
//
// There are no slots among the rows that need him (slk orders those),
// on the shelves, or for a group inside another group. A release among
// the rows that need him says why nothing moved; one over a shelf or off
// the sidebar says nothing.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const slot = document.getElementById('pinned');
  const startAfter = 6; // px the pointer moves with the button down before the press is a drag
  const scrollEdge = 28; // px from the list's top or bottom where a drag scrolls it
  const scrollStep = 9; // px a frame
  const chipGap = 12; // px from the pointer to the chip beside it
  const chipClear = 8; // px from the sidebar's edge to the chip, with the pointer over the sidebar
  // What slk says when it refuses such a drop (pinnedthreads_place_fork.go).
  const needsHim = 'Rows that need you stay on top in their own order, so nothing was moved.';
  const visible = (el) => !!el && el.getClientRects().length > 0;
  const make = (cls) => {
    const el = Object.assign(document.createElement('div'), { className: cls, hidden: true });
    document.body.append(el);
    return el;
  };
  const line = make('pn-dropline');
  const chip = make('pn-dragchip');

  let press = null; // { el, pointer, x, y }: the mouse's button is down on a row or a header
  let drag = null; // { el, lifted, isGroup, pointer, x, y, order, target, among, chipWidth }
  let ownClick = false; // the click the browser makes of a drag's release is not a click on the row

  const listEl = () => slot.querySelector('.pn-list');
  const isGroup = (el) => el.matches('.pn-group');
  const idOf = (el) => (isGroup(el) ? `group:${el.dataset.group}` : el.dataset.key);
  const needs = (el) => (isGroup(el) ? el.querySelector(':scope > .pn-ghead') : el)?.dataset.rank === 'needs';
  const entries = () => [...(listEl()?.children || [])].filter((el) => el.matches('.pn-row, .pn-group') && visible(el));
  const membersOf = (g) => [...g.querySelectorAll(':scope > .pn-grows > .pn-row')];
  // free is the first slot of els under the rows that need him.
  const free = (els) => {
    let n = 0;
    els.forEach((el, i) => { if (needs(el)) n = i + 1; });
    return n;
  };
  // order is the list as drawn: a drag aims at it, and ends when slk
  // draws another.
  const order = () => [...slot.querySelectorAll('.pn-list .pn-group, .pn-list .pn-row')].map((el) => `${idOf(el)} ${needs(el)} ${el.classList.contains('folded')}`).join('|');

  // slotIn is the slot before els[i] (after the last for i past it) as a
  // drop of what is held: the two neighbours it names, what is held and
  // skip left out; null where slk orders the rows, or where the drop
  // would change nothing.
  function slotIn(els, i, group, skip) {
    const held = drag.isGroup ? drag.lifted : drag.el;
    drag.among = i < free(els);
    if (drag.among || els[i - 1] === held || els[i] === held) return null;
    const out = (el) => el === held || el === skip;
    const above = els.slice(0, i).reverse().find((el) => !out(el));
    const below = els.slice(i).find((el) => !out(el));
    // The line is as wide as the row it sits beside: a group's rows are
    // inset under its header.
    const beside = (els[i] || els[els.length - 1])?.getBoundingClientRect();
    return { group, above: above ? idOf(above) : '', below: below ? idOf(below) : '', y: els[i] ? beside.top : beside?.bottom, left: beside?.left, right: beside?.right };
  }

  // targetAt is where a release at x, y would drop what is held, or
  // null; drag.among then says the pointer is among the rows that need
  // him.
  function targetAt(x, y) {
    drag.among = false;
    const list = listEl();
    if (!list) return null;
    const side = slot.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (x < side.left || x > side.right || y < box.top || y > box.bottom) return null;
    const top = entries();
    const own = drag.isGroup ? null : drag.el.closest('.pn-group');
    // A group whose one row is the row held goes when the row leaves it.
    const skip = own && membersOf(own).length === 1 ? own : null;
    const i = top.findIndex((el) => y < el.getBoundingClientRect().bottom);
    if (i < 0) return slotIn(top, top.length, 0, skip);
    const r = top[i].getBoundingClientRect();
    if (!isGroup(top[i]) || drag.isGroup) return slotIn(top, y < (r.top + r.bottom) / 2 ? i : i + 1, 0, skip);
    const g = top[i];
    const head = g.querySelector(':scope > .pn-ghead').getBoundingClientRect();
    const band = head.height / 4;
    const folded = g.classList.contains('folded');
    // The header's edges are the slots over and under the group. Among
    // the rows that need him the list has no such slot, and there the
    // whole header takes the row into the group.
    const edge = y < head.top + band ? i : folded && y > head.bottom - band ? i + 1 : -1;
    if (edge >= 0) {
      const beside = slotIn(top, edge, 0, skip);
      if (beside || !drag.among) return beside;
      drag.among = false;
    }
    const rows = membersOf(g);
    if (folded || y < head.bottom) {
      // The header: the top of the group's rows, unless the row is there.
      return rows[free(rows)] === drag.el ? null : { group: Number(g.dataset.group), above: '', below: '', on: g };
    }
    const shown = rows.filter(visible);
    let j = shown.findIndex((el) => y < el.getBoundingClientRect().bottom);
    if (j < 0) j = shown.length;
    else if (y >= (shown[j].getBoundingClientRect().top + shown[j].getBoundingClientRect().bottom) / 2) j++;
    return slotIn(shown, j, Number(g.dataset.group), null);
  }

  // mark gives el the class cls once: a class set again is a change of
  // the sidebar to drawn below, which would then never rest.
  const mark = (el, cls) => el && !el.classList.contains(cls) && el.classList.add(cls);

  // show draws where the drop would go: the line in its slot, or the
  // outline on its group; the pointer says when there is nowhere.
  function show() {
    const t = drag.target;
    for (const el of slot.querySelectorAll('.pn-droptarget')) if (el !== t?.on) el.classList.remove('pn-droptarget');
    mark(t?.on, 'pn-droptarget');
    document.documentElement.classList.toggle('pn-nodrop', !t);
    const box = listEl()?.getBoundingClientRect();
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
    // The chip is at the pointer's height, beside the sidebar's edge
    // while the pointer is over the sidebar, so it covers nothing of the
    // list, and beside the pointer past that edge; at the window's right
    // edge it is on the pointer's other side.
    const beside = Math.max(drag.x + chipGap, slot.getBoundingClientRect().right + chipClear);
    chip.style.left = `${beside + drag.chipWidth <= innerWidth ? beside : drag.x - chipGap - drag.chipWidth}px`;
    chip.style.top = `${drag.y}px`;
  }

  function aim() {
    drag.target = targetAt(drag.x, drag.y);
    show();
  }

  // A drag near the list's top or bottom scrolls it, a frame at a time.
  function edgeScroll(d) {
    if (drag !== d) return;
    const list = listEl();
    const box = list?.getBoundingClientRect();
    if (box && drag.x >= box.left && drag.x <= box.right) {
      const by = drag.y < box.top + scrollEdge && drag.y >= box.top ? -scrollStep : drag.y > box.bottom - scrollEdge && drag.y <= box.bottom ? scrollStep : 0;
      const was = list.scrollTop;
      if (by) slk.ownScroll(list, (l) => { l.scrollTop += by; });
      if (list.scrollTop !== was) aim();
    }
    requestAnimationFrame(() => edgeScroll(d));
  }

  // slk drew the sidebar while a row is held: the same list keeps the
  // drag (and the look of what is held, which the draw took), another
  // ends it.
  const drawn = new MutationObserver(() => {
    if (!drag) return;
    if (order() !== drag.order || !drag.el.isConnected) return end('The list changed. Drag again.');
    mark(drag.lifted, 'pn-lifted');
    aim();
  });

  function start(e) {
    const el = press.el;
    const group = el.matches('.pn-ghead');
    drag = { el, lifted: group ? el.closest('.pn-group') : el, isGroup: group, pointer: press.pointer, x: e.clientX, y: e.clientY, order: order(), target: null, among: false, chipWidth: 0 };
    press = null;
    ownClick = true;
    slk.pressDrags();
    drag.lifted.classList.add('pn-lifted');
    document.documentElement.classList.add('pn-dragging');
    chip.textContent = (group ? el.querySelector('.nm') : el.querySelector('.ttl'))?.textContent || '';
    chip.hidden = false;
    drag.chipWidth = chip.offsetWidth;
    el.setPointerCapture(drag.pointer);
    drawn.observe(slot, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-rank'] });
    const d = drag;
    requestAnimationFrame(() => edgeScroll(d));
    aim();
    // What the key line still says of an earlier move (a refusal) is not
    // about this drag.
    slk.untoast();
    slk.keyline();
  }

  // end ends the drag with nothing sent, and says why when slk ended it.
  function end(why = '') {
    if (!drag) return;
    const d = drag;
    drag = null;
    drawn.disconnect();
    d.lifted.classList.remove('pn-lifted');
    for (const el of slot.querySelectorAll('.pn-droptarget')) el.classList.remove('pn-droptarget');
    document.documentElement.classList.remove('pn-dragging', 'pn-nodrop');
    line.hidden = true;
    chip.hidden = true;
    if (d.el.hasPointerCapture(d.pointer)) d.el.releasePointerCapture(d.pointer);
    slk.keyline();
    if (why) slk.toast(why, 'refused');
  }

  // While a row is held the key line names Esc alone (the keydown
  // listener below).
  slk.modes.unshift({ active: () => !!drag, hints: () => [{ keys: ['Esc'], label: 'Cancel' }] });

  // drop posts the place the release chose; a refusal says why.
  async function drop(d, t) {
    const id = newID();
    const team = slot.querySelector('.pn')?.dataset.team || '';
    const where = { group: t.group, above: t.above, below: t.below };
    const res = d.isGroup
      ? await slk.post({ type: 'place-thread-group', id, team, channel: '', thread: '', message: '', ...where, group: Number(d.lifted.dataset.group) })
      : await slk.post({ type: 'place-thread', id, team, channel: d.el.dataset.channel, thread: d.el.dataset.thread, message: '', ...where });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') slk.toast(reason, state);
      });
      return;
    }
    slk.toast(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
  }

  slot.addEventListener('pointerdown', (e) => {
    press = null;
    if (drag || e.button !== 0 || e.pointerType !== 'mouse' || e.ctrlKey || !trusted(e)) return;
    const el = e.target.closest('.pn-list .pn-row, .pn-list .pn-ghead');
    // A press on one of its buttons or in its menu is that button's.
    if (!el || e.target.closest('button, input, .pn-rowmenu, .pn-gask')) return;
    press = { el, pointer: e.pointerId, x: e.clientX, y: e.clientY };
  });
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
    end(!t && d.among ? needsHim : '');
    if (t) drop(d, t);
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
  addEventListener('pointerdown', () => { ownClick = false; }, true);
  // While a row is held Esc ends the drag, and the keys of the sidebar
  // and of the columns do nothing: the key line names Esc alone. The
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
