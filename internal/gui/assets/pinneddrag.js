// Dragging the pinned sidebar's rows with the mouse (docs/fork.md,
// "Thread groups"): a row of the list or a group's header, held and
// moved more than a few pixels, is lifted; a line shows the slot between
// two rows it would be dropped in, or a group takes an outline; the
// release posts place-thread or place-thread-group naming the slot's two
// neighbours, and slk gives the row its place. No row moves here: slk
// draws the list again. The press, the lift, the line, the chip and
// every way a drag ends are dragrows.js's, which every list whose rows
// he drags shares; here is where a row of the sidebar may go, and what
// its drop sends. While a row is held the key line names the one key
// that works, Esc, and no row shows its buttons.
//
// There are no slots among the rows that need him (slk orders those),
// on the shelves, or for a group inside another group. A release among
// the rows that need him says why nothing moved; one over a shelf or off
// the sidebar says nothing.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const slot = document.getElementById('pinned');
  const chipClear = 8; // px from the sidebar's edge to the chip, with the pointer over the sidebar
  // What slk says when it refuses such a drop (pinnedthreads_place_fork.go).
  const needsHim = 'Rows that need you stay on top in their own order, so nothing was moved.';
  const visible = (el) => !!el && el.getClientRects().length > 0;

  const listEl = () => slot.querySelector('.pn-list');
  const isGroup = (el) => el.matches('.pn-group');
  const idOf = (el) => (isGroup(el) ? `group:${el.dataset.group}` : el.dataset.key);
  const needs = (el) => (isGroup(el) ? el.querySelector(':scope > .pn-ghead') : el)?.dataset.rank === 'needs';
  const entries = () => [...(listEl()?.children || [])].filter((el) => el.matches('.pn-row:not([data-early]), .pn-group') && visible(el)); // not a row that waits for slk (pinned.js, moveEarly)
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
  // drop of what the drag holds: the two neighbours it names, what is
  // held and skip left out; null where slk orders the rows, or where the
  // drop would change nothing.
  function slotIn(drag, els, i, group, skip) {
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

  // targetAt is where a release at x, y would drop what the drag holds,
  // or null; drag.among then says the pointer is among the rows that
  // need him.
  function targetAt(drag, x, y) {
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
    if (i < 0) return slotIn(drag, top, top.length, 0, skip);
    const r = top[i].getBoundingClientRect();
    if (!isGroup(top[i]) || drag.isGroup) return slotIn(drag, top, y < (r.top + r.bottom) / 2 ? i : i + 1, 0, skip);
    const g = top[i];
    const head = g.querySelector(':scope > .pn-ghead').getBoundingClientRect();
    const band = head.height / 4;
    const folded = g.classList.contains('folded');
    // The header's edges are the slots over and under the group. Among
    // the rows that need him the list has no such slot, and there the
    // whole header takes the row into the group.
    const edge = y < head.top + band ? i : folded && y > head.bottom - band ? i + 1 : -1;
    if (edge >= 0) {
      const beside = slotIn(drag, top, edge, 0, skip);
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
    return slotIn(drag, shown, j, Number(g.dataset.group), null);
  }

  // While a row is held the key line names Esc alone (dragrows.js takes
  // every other key).
  slk.modes.unshift({ active: () => !!slk.dragRows.held()?.closest('#pinned'), hints: () => [{ keys: ['Esc'], label: 'Cancel' }] });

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

  slk.dragRows({
    root: slot,
    // A press on one of its buttons or in its menu is that button's, and
    // a row that waits for slk (pinned.js, moveEarly) is not held.
    rowAt: (e) => (e.target.closest('button, input, .pn-rowmenu, .pn-gask') ? null : e.target.closest('.pn-list .pn-row:not([data-early]), .pn-list .pn-ghead')),
    // A group is held by its header, and lifted whole.
    lifted: (el) => (el.matches('.pn-ghead') ? el.closest('.pn-group') : el),
    title: (el) => (el.matches('.pn-ghead') ? el.querySelector('.nm') : el.querySelector('.ttl'))?.textContent || '',
    begin: (d) => Object.assign(d, { isGroup: d.el.matches('.pn-ghead'), among: false }),
    order,
    observe: [slot, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-rank'] }],
    scroller: listEl,
    targetAt,
    // The chip is beside the sidebar's edge while the pointer is over
    // the sidebar, so it covers nothing of the list, and beside the
    // pointer past that edge.
    chipClear: () => slot.getBoundingClientRect().right + chipClear,
    why: (d) => (d.among ? needsHim : ''),
    drop,
  });
})();
