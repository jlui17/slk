// sidebar-drag: dragging the pinned sidebar's rows and group headers
// with the mouse (pinneddrag.js; docs/fork.md, "Thread groups"), driven
// with real pointer events as resize.mjs drags the dividers. A drop
// posts one action that names the slot's two neighbours, from inside the
// press's own release; slk redrawing the sidebar while the button is
// down ends the drag and nothing is sent. Run on lib.mjs's stub with
// fixture/pinned/groups.html and headless Chrome; every name is invented.
//
//   tools/page-test.sh sidebar-drag
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => {
  const f = path.join(fixture('merged', 'thread'), `${n}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const fx = (n) => fs.readFileSync(fixture('pinned', n), 'utf8');
// groups.html's list, top to bottom: the group Kiosk launch (it holds a
// row that needs him), two loose rows that need him, then the list's own
// rows: VAN and SPRING, the second group (RACK, STAFF), COPY and DOCK.
const K = (n) => `C12/17652000${n}.000100`;
const [VAN, SPRING, RACK, STAFF, DOCK] = [K('06'), K('04'), K('07'), K('09'), K('10')];
const COPY = 'C14/1765200008.000100';

// next is how the stub answers the next place it is sent, once: { part }
// draws the sidebar again as slk does after a drop, { refuse } refuses
// it with that reason.
const state = { pinned: fx('groups.html'), outcomes: [], next: null };
const parts = {
  ...Object.fromEntries(['head', 'thread', 'box', 'list', 'channel-head', 'channel', 'channel-box'].map((n) => [n, () => base(n)])),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  pinned: () => state.pinned,
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    const next = /^place-thread/.test(b.type) ? state.next : null;
    if (next) state.next = null;
    state.outcomes.push(next?.refuse ? [b.id, 'refused', next.refuse] : [b.id, 'done']);
    if (next?.part) {
      state.pinned = next.part;
      s.push('pinned');
    }
    s.push('outcomes');
  },
});

// Tall enough that the whole list shows: no row is under the shelves.
const page = await browser({ width: 1440, height: 1300 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
await until(() => js("!!document.querySelector('#pinned .pn-row')"));
if (look !== 't3') {
  check('slk: the slk look draws no pinned sidebar, so nothing is dragged', !(await js("[...document.querySelectorAll('#pinned .pn-row')].some((r) => r.getClientRects().length)")), null);
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}
await page.asReader("slk.pinned.view('thread')");
await js('(window.__toasts = [], (() => { const own = slk.toast; slk.toast = (t, k) => (window.__toasts.push(String(t)), own(t, k)); })(), 1)');
await sleep(150);

const groupSel = (id) => `#pinned .pn-group[data-group="${id}"]`;
const headSel = (id) => `${groupSel(id)} > .pn-ghead`;
// held is what a drag shows while the button is down: what is lifted (a
// row's key, "g<id>" for a group), the line's box, the group outlined,
// the chip's words, box and opacity, the sidebar's box, the pointer, the key line's words
// from end to end, how many of the sidebar's hover buttons show, and the box drawn round
// a held group (liftedBox) and round a group that would take the drop
// (onBox), as "<width> <style>" with the px it stands out of the group.
const held = () => js(`(() => {
  const b = (e) => { if (!e || e.hidden || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
  const l = document.querySelector('#pinned .pn-lifted');
  const on = document.querySelector('#pinned .pn-droptarget');
  const chip = document.querySelector('.pn-dragchip');
  const up = chip && !chip.hidden;
  const edge = (e) => { const c = e && getComputedStyle(e, '::after'); return c && c.content !== 'none' && c.position === 'absolute' ? c.borderTopWidth + ' ' + c.borderTopStyle + ' ' + c.top + ' ' + c.left + ' ' + c.right + ' ' + c.bottom : ''; };
  return {
    lifted: l ? l.dataset.key || 'g' + l.dataset.group : '',
    line: b(document.querySelector('.pn-dropline')),
    on: on?.dataset.group || '',
    chip: up ? chip.textContent : '',
    chipBox: up ? b(chip) : null,
    chipOpacity: up ? getComputedStyle(chip).opacity : '',
    side: b(document.getElementById('pinned')),
    cursor: getComputedStyle(document.body).cursor,
    keys: document.getElementById('keyline').innerText.replace(/\\s+/g, ' ').trim(),
    part: document.getElementById('keys-part')?.textContent || '',
    mark: [...document.querySelectorAll('.has-keys')].map((e) => e.id || e.className.split(' ')[0]).join(),
    buttons: [...document.querySelectorAll('#pinned .pn-more, #pinned .pn-act')].filter((e) => e.getClientRects().length && getComputedStyle(e).opacity !== '0').length,
    liftedBox: l?.matches('.pn-group') ? edge(l) : '',
    onBox: edge(on),
  };
})()`);
// The key line while something is held: the name of the part with the
// keys, as on every key line (haskeys.js), which is the sidebar while it
// has a drag, then Esc Cancel alone, then the line's fixed end (Ctrl+K
// Actions, ? All keys).
const onlyEsc = (h) => !!h.part && h.keys === `${h.part} Esc Cancel Ctrl+K Actions ? All keys`;
const [boxHeld, boxTarget] = ['1px dashed -1px -1px -1px -1px', '2px solid -1px -1px -1px -1px'];
const idle = (h) => !h.lifted && !h.line && !h.on && !h.chip && h.cursor !== 'grabbing' && h.cursor !== 'no-drop';
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
const toasts = (from = 0) => js(`window.__toasts.slice(${from})`);
const rowSel = (key) => `#pinned .pn-row[data-key="${key}"]`;
// pageOrder is the list's headers ("g<id>") and rows as the page shows them.
const pageOrder = () => js("[...document.querySelectorAll('#pinned .pn-list .pn-ghead, #pinned .pn-list .pn-row')].map((e) => e.classList.contains('pn-ghead') ? 'g' + e.dataset.group : e.dataset.key).join(' ')");
// show has slk draw the sidebar part html, and waits for its order.
const show = async (html, was) => {
  state.pinned = html;
  s.push('pinned');
  await until(async () => (await pageOrder()) !== was, 1500);
  await sleep(80);
};
// box is el's box, or null while it does not show.
const box = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })()`);
// grip is where the reader takes a row: 40 px in, on its first line.
const grip = async (sel) => {
  const b = await box(sel);
  return [Math.round(b[0] + 40), Math.round(b[1] + 10)];
};
// between is the point between two rows that sit one over the other.
const between = async (above, below) => {
  const [a, b] = [await box(above), await box(below)];
  return [Math.round(a[0] + 60), Math.round((a[3] + b[1]) / 2)];
};
// drag presses at from, moves to to in steps with the button down, and
// lets go there. during runs with the button still down at to.
async function drag(from, to, { steps = 8, during = null, release = true } = {}) {
  await page.mouse(from[0], from[1]);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: from[0], y: from[1], button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= steps; i++) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from[0] + ((to[0] - from[0]) * i) / steps, y: from[1] + ((to[1] - from[1]) * i) / steps, button: 'left', buttons: 1 });
    await sleep(20);
  }
  await sleep(40);
  const mid = during ? await during() : null;
  if (release) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to[0], y: to[1], button: 'left', buttons: 0, clickCount: 1 });
  await page.ended();
  await sleep(120);
  return mid;
}
// inView is the selector of a row of the list that shows whole, clear of
// the list's edges: one to take hold of wherever the list is scrolled.
const inView = async () => rowSel(await js(`(() => {
  const l = document.querySelector('#pinned .pn-list').getBoundingClientRect();
  return [...document.querySelectorAll('#pinned .pn-list .pn-row')].find((r) => { const b = r.getBoundingClientRect(); return b.height > 0 && b.top >= l.top + 40 && b.bottom <= l.bottom - 40; })?.dataset.key || '';
})()`));
// rest puts the pointer over the thread's column, off the sidebar.
const rest = async () => {
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1100, y: 450 });
  await sleep(60);
};

// ---------- The write rule: a drop posts at its release ----------
{
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  const [van, spring] = [await box(rowSel(VAN)), await box(rowSel(SPRING))];
  const to = await between(rowSel(VAN), rowSel(SPRING));
  const { keys: rested, part, mark: restMark } = await held();
  const mid = await drag(await grip(rowSel(DOCK)), to, { during: held });
  check('while the row is held it stays in its place marked as lifted, a chip with its title is up, a line shows between the two rows the drop would go between, and the pointer is a closed hand',
    mid.lifted === DOCK && !!mid.chip && !!mid.line && mid.line[1] >= van[3] - 3 && mid.line[3] <= spring[1] + 3 && mid.line[0] >= van[0] && mid.line[2] <= van[2] && !mid.on && mid.cursor === 'grabbing', { mid, van, spring });
  check('with the pointer over the sidebar the chip is 8 px past the sidebar\'s right edge with its top level with the pointer, so it covers nothing of the list, and it is whole where a drop has somewhere to go',
    to[0] + 12 < mid.side[2] + 8 && mid.chipBox[0] === mid.side[2] + 8 && mid.chipBox[1] === to[1] && mid.chipOpacity === '1', { to, side: mid.side, chip: mid.chipBox, opacity: mid.chipOpacity });
  const { keys: after, mark: afterMark } = await held();
  // The drag takes every key, so the sidebar has the keys while it
  // lasts: the key line names it, where it named the thread whose keys
  // did nothing and whose Esc was not this one, and the mark of the part
  // with the keys is on it.
  check('while a row is held, with the keyboard in another part, the key line names the Sidebar, whose drag takes every key, and one key after it, Esc Cancel, before the fixed end of the line ("Esc Sidebar" is gone from its right end), and the sidebar wears the mark of the part with the keys; after the release the line and the mark are as they were',
    onlyEsc(mid) && mid.part === 'Sidebar' && mid.mark === 'pinned' && part !== 'Sidebar' && restMark !== 'pinned' && /Esc Sidebar/.test(rested) && after === rested && afterMark === restMark, { rested, part, restMark, held: mid.keys, heldMark: mid.mark, after, afterMark });
  const sent = posted(from);
  const place = sent.find((p) => p.type === 'place-thread');
  check('a row dragged to the line between two rows posts place-thread for it at the release, naming the two rows it was dropped between, and nothing else',
    sent.length === 1 && !!place && `${place.channel}/${place.thread}` === DOCK && place.group === 0 && place.above === VAN && place.below === SPRING, { sent, toasts: await toasts(t0) });
  check('the post is the reader\'s own act: nothing was refused and no toast shows', !(await toasts(t0)).length && !page.scriptErrors().length, { toasts: await toasts(t0), errors: page.scriptErrors() });
  await rest();
}

// ---------- slk redraws the sidebar while the button is down ----------
{
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  // The same rows in another order, as an Order of slk's would send.
  const moved = fx('groups-risen.html');
  const lifted = await drag(await grip(rowSel(DOCK)), await between(rowSel(VAN), rowSel(SPRING)), {
    during: async () => {
      const was = await js("!!document.querySelector('#pinned .pn-row.pn-lifted')");
      await show(moved, await pageOrder());
      return { was, still: await js("!!document.querySelector('#pinned .pn-row.pn-lifted')") };
    },
  });
  const said = await toasts(t0);
  check('slk drawing the sidebar again while a row is held ends the drag: the release sends nothing and the page says "The list changed. Drag again."',
    lifted.was && !lifted.still && !posted(from).length && said.length === 1 && said[0] === 'The list changed. Drag again.', { lifted, sent: posted(from), said });
  await show(fx('groups.html'), await pageOrder());
  await rest();
}
// The same list drawn again with the held row's own words changed (its
// age ticks from 3d to 4d; a reply changes its title too): the drag goes
// on, and its release is a drop, not a click on a row that changed under
// the press, so the page does not say "The page moved. Click again."
for (const [name, was, now] of [
  ['its age and its title', '<span class="st time">3d</span></span><span class="ttl">Dock lights timer</span>', '<span class="st time">4d</span></span><span class="ttl">Dock lights timer, again</span>'],
  ['its age alone, as at the minute\'s tick', '<span class="st time">3d</span></span><span class="ttl">Dock lights timer</span>', '<span class="st time">4d</span></span><span class="ttl">Dock lights timer</span>'],
]) {
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  const again = fx('groups.html').replace(was, now);
  const age = `document.querySelector(${JSON.stringify(rowSel(DOCK) + ' .st.time')})?.textContent`;
  const mid = await drag(await grip(rowSel(DOCK)), await between(rowSel(VAN), rowSel(SPRING)), {
    during: async () => {
      state.pinned = again;
      s.push('pinned');
      await until(async () => (await js(age)) === '4d', 1500);
      await sleep(120);
      return { age: await js(age), held: await held() };
    },
  });
  const sent = posted(from);
  check(`slk drawing the same list again while a row is held, with the held row's own words changed (${name}), keeps the drag: the row stays lifted with its line, the release posts the place, and no toast shows`,
    again !== fx('groups.html') && mid.age === '4d' && mid.held.lifted === DOCK && !!mid.held.line && sent.length === 1 && sent[0].type === 'place-thread' && sent[0].above === VAN && sent[0].below === SPRING && !(await toasts(t0)).length,
    { mid, sent, toasts: await toasts(t0) });
  state.pinned = fx('groups.html');
  s.push('pinned');
  await until(async () => (await js(age)) === '3d', 1500);
  await rest();
}

// ---------- Where a drop goes ----------
{
  const from = s.posts.length;
  const g2 = await box(headSel(2));
  const mid = await drag(await grip(rowSel(DOCK)), [Math.round(g2[0] + 60), Math.round((g2[1] + g2[3]) / 2 + 3)], { during: held });
  const sent = posted(from);
  check('a row dragged onto a group\'s header outlines the group, header and rows, in a 2 px box and shows no line; the release posts place-thread with the group and no row on either side: the top of its rows',
    mid.on === '2' && mid.onBox === boxTarget && !mid.line && mid.lifted === DOCK && sent.length === 1 && sent[0].type === 'place-thread' && `${sent[0].channel}/${sent[0].thread}` === DOCK && sent[0].group === 2 && sent[0].above === '' && sent[0].below === '', { mid, sent });
  await rest();
}
{
  const from = s.posts.length;
  const rack = await box(rowSel(RACK));
  const mid = await drag(await grip(rowSel(DOCK)), await between(rowSel(RACK), rowSel(STAFF)), { during: held });
  const sent = posted(from);
  check('a row dragged between two rows of a group shows the line there, inset under the header; the release posts place-thread with the group and its two rows',
    !!mid.line && mid.line[0] === rack[0] && mid.line[2] === rack[2] && mid.line[0] > (await box(headSel(2)))[0] && !mid.on && sent.length === 1 && sent[0].type === 'place-thread' && `${sent[0].channel}/${sent[0].thread}` === DOCK && sent[0].group === 2 && sent[0].above === RACK && sent[0].below === STAFF, { mid, rack, sent });
  await rest();
}
{
  const from = s.posts.length;
  await drag(await grip(rowSel(RACK)), await between(rowSel(VAN), rowSel(SPRING)));
  const sent = posted(from);
  check('a group\'s row dragged to a line outside the group posts place-thread with no group: it leaves the group for that place',
    sent.length === 1 && sent[0].type === 'place-thread' && `${sent[0].channel}/${sent[0].thread}` === RACK && sent[0].group === 0 && sent[0].above === VAN && sent[0].below === SPRING, { sent });
  await rest();
}
{
  const from = s.posts.length;
  const head = await box(headSel(2));
  const name = await js(`document.querySelector(${JSON.stringify(headSel(2) + ' .nm')}).textContent`);
  state.next = { part: fx('groups-group-placed.html') };
  const mid = await drag([Math.round(head[0] + 60), Math.round((head[1] + head[3]) / 2)], await between(rowSel(VAN), rowSel(SPRING)), { during: held });
  const sent = posted(from);
  check('a group\'s header dragged to a line lifts the whole group as one block, one dashed box round its header and its rows, with its name on the chip; the release posts place-thread-group with the two rows, and folds nothing',
    mid.lifted === 'g2' && mid.liftedBox === boxHeld && mid.chip === name && !!mid.line && sent.length === 1 && sent[0].type === 'place-thread-group' && sent[0].group === 2 && sent[0].above === VAN && sent[0].below === SPRING
    && !(await js(`document.querySelector(${JSON.stringify(groupSel(2))}).classList.contains('folded')`)), { mid, name, sent });
  // After the drop the ring is round the whole group, in the box it had
  // while it was held: the group moved, not its first row.
  await until(() => js("!!document.querySelector('#pinned .pn-ring')"), 1500);
  const ring = await js(`(() => {
    const on = [...document.querySelectorAll('#pinned .pn-ring')];
    const c = on[0] && getComputedStyle(on[0]);
    return { on: on.map((e) => (e.matches('.pn-group') ? 'g' + e.dataset.group : e.dataset.key || e.className)), radius: c?.borderTopLeftRadius || '', shadow: c?.boxShadow || '', rows: on[0]?.querySelectorAll('.pn-row').length || 0 };
  })()`);
  check('after a group\'s drop the ring is round the whole group, its header and its rows, and round no one row of it',
    ring.on.join() === 'g2' && ring.rows === 2 && ring.radius === '10px' && / 2px/.test(ring.shadow), ring);
  await js("(document.getElementById('pn-toast').querySelector('.pn-close')?.click(), 1)");
  await show(fx('groups.html'), await pageOrder());
  await rest();
}
{
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  const nowhere = (h) => h.lifted === DOCK && !h.line && !h.on && h.cursor === 'no-drop' && h.chipOpacity === '0.5';
  const overNeeds = await drag(await grip(rowSel(DOCK)), await between(rowSel(K('02')), rowSel(K('03'))), { during: held });
  const saidNeeds = await toasts(t0);
  const kind = await js("document.querySelector('#keyline .toast:not([hidden])')?.dataset.kind || ''");
  const shelf = await box('#pinned .pn-shelf[data-shelf="snoozed"] .pn-shead');
  const overShelf = await drag(await grip(rowSel(DOCK)), [Math.round(shelf[0] + 60), Math.round((shelf[1] + shelf[3]) / 2)], { during: held });
  const off = await drag(await grip(rowSel(DOCK)), [1100, 450], { during: held });
  const said = await toasts(t0);
  check('there is no slot among the rows that need him, on a shelf or off the sidebar: no line shows, the pointer is the no-drop sign, the chip is at half strength, and a release there sends nothing',
    nowhere(overNeeds) && nowhere(overShelf) && nowhere(off) && !posted(from).length, { overNeeds, overShelf, off, sent: posted(from) });
  check('past the sidebar\'s edge the chip is 12 px to the right of the pointer, its top level with it',
    off.side[2] + 8 < 1100 + 12 && off.chipBox[0] === 1100 + 12 && off.chipBox[1] === 450, { side: off.side, chip: off.chipBox });
  check('letting go among the rows that need him says why nothing moved, where a refusal shows; letting go over a shelf or off the sidebar says nothing',
    saidNeeds.join('|') === 'Rows that need you stay on top in their own order, so nothing was moved.' && kind === 'refused' && said.length === 1, { saidNeeds, kind, said });
  await rest();
}
{
  // The window's right edge: the chip is on the pointer's other side.
  const at = [1432, 450];
  const mid = await drag(await grip(rowSel(DOCK)), at, { during: held });
  check('near the window\'s right edge the chip is 12 px to the left of the pointer, whole inside the window',
    mid.chipBox[2] === at[0] - 12 && mid.chipBox[1] === at[1] && mid.chipBox[0] > 0, { at, chip: mid.chipBox });
  await rest();
}
{
  // The first group holds a row that needs him, so it is among the rows
  // slk orders and has no slot over it: its header takes the row into
  // the group over its whole height, the top quarter included.
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  const head = await box(headSel(1));
  const rank = await js(`document.querySelector(${JSON.stringify(headSel(1))}).dataset.rank`);
  const mid = await drag(await grip(rowSel(DOCK)), [Math.round(head[0] + 60), Math.round(head[1] + 2)], { during: held });
  const sent = posted(from);
  check('the header of a group with a row that needs him takes a drop at its top edge too: the group has its box, the pointer is the closed hand, the release posts place-thread on the group, and nothing is refused',
    rank === 'needs' && mid.on === '1' && !mid.line && mid.cursor === 'grabbing' && mid.chipOpacity === '1' && sent.length === 1 && sent[0].type === 'place-thread' && sent[0].group === 1 && sent[0].above === '' && sent[0].below === '' && !(await toasts(t0)).length,
    { rank, mid: { on: mid.on, line: mid.line, cursor: mid.cursor }, sent, said: await toasts(t0) });
  await rest();
}
{
  // What the key line still says of the drop before goes when the next
  // drag starts.
  const from = s.posts.length;
  await drag(await grip(rowSel(DOCK)), await between(rowSel(K('02')), rowSel(K('03'))));
  const said = await js("(() => { const t = document.querySelector('#keyline .toast'); return t && !t.hidden ? t.title : ''; })()");
  const mid = await drag(await grip(rowSel(DOCK)), await between(rowSel(VAN), rowSel(SPRING)), { during: held, release: false });
  await page.key('Escape', { unseen: true });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1100, y: 450, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(120);
  check('a refusal still on the key line goes when the next drag starts: after the name of the part with the keys the line names Esc Cancel alone',
    /^Rows that need you/.test(said) && mid.lifted === DOCK && onlyEsc(mid) && !posted(from).length, { said, part: mid.part, keys: mid.keys });
  await rest();
}
{
  // A row that needs him is held like any row: its place is for when it
  // no longer needs him.
  const from = s.posts.length;
  const NEEDS = K('02');
  const mid = await drag(await grip(rowSel(NEEDS)), await between(rowSel(VAN), rowSel(SPRING)), { during: held });
  const sent = posted(from);
  check('a row that needs him is lifted like any row and takes a slot of the list: the release posts place-thread for it with the two rows',
    mid.lifted === NEEDS && !!mid.line && mid.cursor === 'grabbing' && sent.length === 1 && sent[0].type === 'place-thread' && `${sent[0].channel}/${sent[0].thread}` === NEEDS && sent[0].above === VAN && sent[0].below === SPRING, { mid, sent });
  await rest();
}
{
  // A group's bottom edge has two slots, one pointer step apart: the
  // last of the group's rows, and the list's slot under the group.
  const from = s.posts.length;
  const [staff, copy, head] = [await box(rowSel(STAFF)), await box(rowSel(COPY)), await box(headSel(2))];
  const inGroup = await drag(await grip(rowSel(DOCK)), [Math.round(staff[0] + 60), Math.round(staff[3] - 4)], { during: held });
  const under = await drag(await grip(rowSel(DOCK)), [Math.round(copy[0] + 60), Math.round(copy[1] + 4)], { during: held });
  const sent = posted(from);
  check('the lower half of a group\'s last row is the slot at the end of the group, its line inset under the header; the upper half of the row under the group is the list\'s slot after the group, its line as wide as the list\'s rows',
    inGroup.line[0] === Math.round(staff[0]) && inGroup.line[0] > head[0] && under.line[0] === Math.round(copy[0]) && under.line[0] < inGroup.line[0]
    && sent.length === 2 && sent[0].group === 2 && sent[0].above === STAFF && sent[0].below === '' && sent[1].group === 0 && sent[1].above === 'group:2' && sent[1].below === COPY, { inGroup: inGroup.line, under: under.line, staff, copy, sent });
  await rest();
}
{
  // During a drag no row offers its buttons and no key of the sidebar's
  // acts: the pointer holds a row.
  const from = s.posts.length;
  const width = () => js(`document.querySelector(${JSON.stringify(rowSel(COPY) + ' .ttl')}).clientWidth - parseFloat(getComputedStyle(document.querySelector(${JSON.stringify(rowSel(COPY) + ' .ttl')})).paddingRight)`);
  const resting = await width();
  // The key line is read below. One drawn while a refusal still shows
  // on it has lost the hints the refusal left no room for (page.js drops
  // them as it draws), so the refusal of the rows above goes first.
  await until(() => js("document.querySelector('#keyline .toast')?.hidden !== false"), 6000);
  await page.asReader(`slk.pinnedList.enter(${JSON.stringify(COPY)})`);
  await page.mouse(...(await grip(rowSel(COPY))));
  // The buttons fade in (motion.css, --reveal), and a button counts as
  // shown once its opacity is not 0: the fade starts at 0 and moves with
  // the page's frames, so a read after a set time found none shown when
  // the page had drawn no frame by then.
  await until(async () => (await held()).buttons > 0);
  const bar = () => js(`getComputedStyle(document.querySelector(${JSON.stringify(rowSel(COPY))}), '::before').content`);
  // A row that shows its buttons hides its slot, or all of it but its
  // icon, and ends its first line before them (pinned.css); a row held
  // shows none and keeps its slot and its line whole.
  const fade = () => js(`(() => { const top = document.querySelector(${JSON.stringify(rowSel(COPY) + ' .top')}), st = top.querySelector('.st'); return parseFloat(getComputedStyle(top).paddingRight) > 0 || !st.getClientRects().length || parseFloat(getComputedStyle(st).fontSize) === 0; })()`);
  const hovered = { width: await width(), bar: await bar(), fade: await fade(), ...(await held()) };
  const at = () => js("document.querySelector('#pinned .pn-row.at, #pinned .pn-ghead.at')?.dataset.key || ''");
  const mid = await drag(await grip(rowSel(COPY)), await between(rowSel(VAN), rowSel(SPRING)), {
    release: false,
    during: async () => {
      const h = { ...(await held()), width: await width(), bar: await bar(), fade: await fade() };
      for (const k of ['j', 'e', 'Enter']) await page.key(k, { unseen: true });
      await sleep(80);
      return { ...h, at: await at(), still: (await held()).lifted };
    },
  });
  await page.key('Escape', { unseen: true });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1100, y: 450, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(120);
  check('during a drag no row or header shows its hover buttons, the row under the pointer and the row with the keys included, and the held row\'s title keeps its width and its first line its slot and its whole width, where the row with its buttons hid the slot and ended the line before them',
    hovered.buttons > 0 && hovered.fade && mid.buttons === 0 && !mid.fade && mid.width === resting, { resting, hovered: { buttons: hovered.buttons, width: hovered.width, fade: hovered.fade }, held: { buttons: mid.buttons, width: mid.width, fade: mid.fade } });
  check('what is held shows no bar of the row with the keys, which it had at rest: its dashed edge stands alone, and the key line still names the sidebar, then Esc Cancel alone',
    hovered.bar !== 'none' && mid.bar === 'none' && /Esc Back to the thread/.test(hovered.keys) && onlyEsc(mid) && mid.part === 'Sidebar', { rested: hovered.keys, before: hovered.bar, held: mid.bar, keys: mid.keys });
  check('during a drag a key of the sidebar\'s does nothing: the keys stay on their row, the row stays held, and nothing is sent',
    mid.at === COPY && mid.still === COPY && !posted(from).length, { at: mid.at, still: mid.still, sent: posted(from) });
  await page.asReader('slk.pinnedList.leave()');
  await rest();
}

// ---------- After the drop: slk's notice, its Undo, and a refusal ----------
{
  const from = s.posts.length;
  const was = await pageOrder();
  state.next = { part: fx('groups-placed.html') };
  await drag(await grip(rowSel(DOCK)), await between(rowSel(VAN), rowSel(SPRING)));
  await until(async () => (await pageOrder()) !== was, 1500);
  await sleep(200);
  const toast = await js("(() => { const t = document.getElementById('pn-toast'); return t && !t.hidden ? { text: t.querySelector('.t')?.innerText.replace(/\\s+/g, ' ').trim() || '', undo: !!t.querySelector('.pn-undo') } : null; })()");
  const order = (await pageOrder()).split(' ');
  check('after the drop slk draws the row in its place and its notice shows as the toast, "Moved" over the thread\'s title and "· stays here", with Undo',
    order.indexOf(DOCK) === order.indexOf(VAN) + 1 && order.indexOf(SPRING) === order.indexOf(DOCK) + 1 && toast?.text === 'Moved Dock lights timer · stays here' && toast.undo, { toast, order });
  await rest();
  await page.click('#pn-toast .pn-undo');
  await sleep(150);
  const undo = posted(from, 'undo-thread-move');
  check('Undo on the toast posts undo-thread-move for the notice\'s move and the row it names',
    undo.length === 1 && undo[0].move === 12 && `${undo[0].channel}/${undo[0].thread}` === DOCK, { undo });
  await show(fx('groups.html'), await pageOrder());
  await rest();
}
{
  // The toast's two lines are one line each, whatever they name: of the
  // first, a group's name is cut and slk's words are whole; of the
  // second, the title is cut for the words after it, with no gap before
  // them. noticeOf is the toast slk's notice in part shows as.
  const noticeOf = async (part) => {
    state.pinned = fx(part);
    s.push('pinned');
    await until(() => js("!document.getElementById('pn-toast').hidden"), 1500);
    await sleep(120);
    const got = await js(`(() => {
      const t = document.getElementById('pn-toast');
      const [b, tt, gn, nm, tail] = ['.t b', '.tt', '.t b .gn', '.tt .nm', '.tt .tail'].map((q) => t.querySelector(q));
      const w = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width; };
      const box = (e) => e.getBoundingClientRect();
      return {
        height: Math.round(box(t).height), first: b.innerText.replace(/\\s+/g, ' ').trim(), firstLines: Math.round(box(b).height / 18), secondLines: Math.round(box(tt).height / 18),
        words: gn ? w(b.firstElementChild) <= box(b.firstElementChild).width + 0.5 : w(b) <= box(b).width + 0.5, nameCut: !!gn && w(gn) > box(gn).width + 0.5,
        title: nm?.textContent || '', whole: nm?.title || '', titleFits: !!nm && w(nm) <= box(nm).width + 0.5, gap: nm && tail ? Math.round((box(tail).left - box(nm).left - w(nm)) * 10) / 10 : null,
        tail: tail?.textContent || '', tailWhole: !!tail && w(tail) <= box(tail).width + 0.5,
      };
    })()`);
    await js("(document.getElementById('pn-toast').querySelector('.pn-close')?.click(), 1)");
    await show(fx('groups.html'), await pageOrder());
    return got;
  };
  const plain = await noticeOf('groups-placed.html');
  const needs = await noticeOf('groups-needs-placed.html');
  check('the notice of a row that needs him is "Placed for later" on one line, over its title cut for "· still needs you", in a toast as tall as the one of any drop',
    needs.first === 'Placed for later' && needs.firstLines === 1 && needs.secondLines === 1 && needs.tail === ' · still needs you' && needs.tailWhole && needs.height === plain.height && plain.firstLines === 1 && plain.secondLines === 1, { needs, plain });
  const left = await noticeOf('groups-left.html');
  check('a long group name keeps the notice\'s first line to one line: the name is cut and slk\'s words before it are whole',
    /^Moved out of /.test(left.first) && left.firstLines === 1 && left.nameCut && left.words && left.height === plain.height, { left, plain: plain.height });
  check('a title cut for the words after it ends with an ellipsis and leaves no gap before them, and keeps its whole words in its tooltip',
    [needs, left].every((n) => n.title.endsWith('…') && n.titleFits && n.gap !== null && Math.abs(n.gap) <= 0.5 && n.whole.startsWith(n.title.slice(0, -1)) && n.whole.length > n.title.length) && plain.title === 'Dock lights timer' && plain.whole === '', { needs, left, plain });
  await rest();
}
{
  // Into a folded group: its rows do not show, so the header says where
  // the row went.
  await page.click(headSel(2));
  await sleep(150);
  const head = await box(headSel(2));
  state.next = { part: fx('groups-joined.html') };
  const mid = await drag(await grip(rowSel(DOCK)), [Math.round(head[0] + 60), Math.round((head[1] + head[3]) / 2)], { during: held });
  await until(() => js("!!document.querySelector('#pinned .pn-ring')"), 1500);
  const after = await js(`(() => {
    const ring = document.querySelector('#pinned .pn-ring');
    const t = document.getElementById('pn-toast');
    return { ring: ring ? (ring.matches('.pn-ghead') ? 'g' + ring.dataset.group : ring.dataset.key || ring.className) : '', folded: document.querySelector(${JSON.stringify(groupSel(2))}).classList.contains('folded'), row: !!document.querySelector(${JSON.stringify(rowSel(DOCK))})?.getClientRects().length, toast: t && !t.hidden ? t.querySelector('.t b')?.textContent || '' : '' };
  })()`);
  check('a folded group that would take the drop has the same 2 px box round its header; after the drop the group stays folded, the ring is on its header, and the toast names the group',
    mid.on === '2' && mid.onBox === boxTarget && after.ring === 'g2' && after.folded && !after.row && /^Moved to /.test(after.toast), { mid: { on: mid.on, onBox: mid.onBox }, after });
  await js("(document.getElementById('pn-toast').querySelector('.pn-close')?.click(), 1)");
  await show(fx('groups.html'), await pageOrder());
  await page.click(headSel(2));
  await sleep(150);
  await rest();
}
{
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  const was = await pageOrder();
  state.next = { refuse: 'The list changed. Drag again.' };
  await drag(await grip(rowSel(DOCK)), await between(rowSel(VAN), rowSel(SPRING)));
  await until(async () => (await toasts(t0)).length > 0, 1500);
  check('a drop slk refuses says why in a toast and moves nothing', posted(from).length === 1 && (await toasts(t0)).join('|') === 'The list changed. Drag again.' && (await pageOrder()) === was, { sent: posted(from), toasts: await toasts(t0) });
  await rest();
}

// ---------- Giving a place up: "Put back in activity order" ----------
{
  await show(fx('groups-placed.html'), await pageOrder());
  await js("(document.getElementById('pn-toast').querySelector('.pn-close')?.click(), 1)");
  const from = s.posts.length;
  const items = (key) => js(`[...document.querySelectorAll(${JSON.stringify(rowSel(key) + ' .pn-rowmenu > .pn-ri')})].map((i) => i.textContent.trim())`);
  const [placed, other] = [await items(DOCK), await items(VAN)];
  await page.mouse(...(await grip(rowSel(DOCK))));
  await sleep(120);
  await page.click(`${rowSel(DOCK)} .pn-more`);
  await sleep(150);
  const shown = await js("[...document.querySelectorAll('.pn-menu:not([hidden]) .pn-ri')].map((i) => i.querySelector('.nm')?.textContent.trim() || '')");
  await page.click('.pn-menu:not([hidden]) .pn-ri[data-action="order-auto"]');
  await sleep(150);
  const sent = posted(from);
  check('a row he placed has "Put back in activity order" in its menu, and a row he did not has not; choosing it posts place-thread with auto for that row and names no slot',
    placed.includes('Put back in activity order') && !other.includes('Put back in activity order') && shown.includes('Put back in activity order')
    && sent.length === 1 && sent[0].type === 'place-thread' && sent[0].auto === true && `${sent[0].channel}/${sent[0].thread}` === DOCK && sent[0].above === undefined, { placed, other, shown, sent });
  await show(fx('groups.html'), await pageOrder());
  await rest();
}

// ---------- What a drag leaves alone ----------
{
  const from = s.posts.length;
  const at = await grip(rowSel(DOCK));
  const mid = await drag(at, [at[0] + 3, at[1] + 3], { steps: 2, during: held });
  const sent = posted(from);
  check('a press that moves less than 6 px is a click: nothing is lifted, and it opens the thread',
    idle(mid) && sent.length === 1 && sent[0].type === 'open-pinned-thread' && `${sent[0].channel}/${sent[0].thread}` === DOCK, { mid, sent });
  await rest();
}
{
  const from = s.posts.length;
  await page.mouse(...(await grip(rowSel(COPY))));
  await sleep(120);
  const b = await box(`${rowSel(COPY)} .pn-act[data-act="settle-thread"]`);
  const on = [Math.round((b[0] + b[2]) / 2), Math.round((b[1] + b[3]) / 2)];
  const mid = await drag(on, await between(rowSel(VAN), rowSel(SPRING)), { during: held });
  const dragged = posted(from);
  await page.mouse(...(await grip(rowSel(COPY))));
  await sleep(120);
  await page.click(`${rowSel(COPY)} .pn-act[data-act="settle-thread"]`);
  await sleep(150);
  const clicked = posted(from);
  check('a press that starts on one of a row\'s hover buttons starts no drag, wherever it goes, and the button still works: a click on Settle settles the thread',
    idle(mid) && !dragged.length && clicked.length === 1 && clicked[0].type === 'settle-thread' && `${clicked[0].channel}/${clicked[0].thread}` === COPY, { mid, dragged, clicked });
  await rest();
}
{
  const from = s.posts.length;
  const text = await js("(() => { const p = [...document.querySelectorAll('#thread .msg .body p')].find((e) => e.textContent.length > 20 && e.getClientRects().length); if (!p) return null; const r = p.getClientRects()[0]; return [r.left, r.top, r.right, r.bottom]; })()");
  const y = Math.round((text[1] + text[3]) / 2);
  const mid = await drag([Math.round(text[0] + 2), y], [Math.round(Math.min(text[2], text[0] + 220)), y], { during: held });
  const selected = await js('String(getSelection())');
  await js('(getSelection().removeAllRanges(), 1)');
  await drag(await grip(rowSel(DOCK)), await between(rowSel(VAN), rowSel(SPRING)), { release: false });
  const inSidebar = await js('String(getSelection())');
  await page.key('Escape', { unseen: true });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1100, y: 450, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(120);
  check('text still selects: a drag across a message selects its words and lifts nothing, and a drag in the sidebar selects none',
    idle(mid) && selected.length > 3 && inSidebar === '' && !posted(from).length, { mid, selected, inSidebar, sent: posted(from) });
  await rest();
}
{
  const from = s.posts.length;
  const d = await box('.rz-pinned');
  const was = await box('#pinned');
  const on = [Math.round((d[0] + d[2]) / 2), 500];
  const mid = await drag(on, [on[0] + 60, 520], { during: held });
  const now = await box('#pinned');
  check('the sidebar\'s divider still drags: the sidebar is 60 px wider, nothing was lifted and nothing sent',
    idle(mid) && Math.abs(now[2] - was[2] - 60) <= 2 && !posted(from).length, { mid, was, now, sent: posted(from) });
  await drag([Math.round(now[2]), 500], [Math.round(was[2]), 520]);
  await rest();
}
{
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  const was = await pageOrder();
  const to = await between(rowSel(VAN), rowSel(SPRING));
  const before = await drag(await grip(rowSel(DOCK)), to, { during: held, release: false });
  await page.key('Escape', { unseen: true });
  await sleep(80);
  const after = await held();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to[0], y: to[1], button: 'left', buttons: 0, clickCount: 1 });
  await page.ended();
  await sleep(150);
  const sent = posted(from);
  check('Esc while a row is held puts everything back: the lifted look, the line and the chip go, the list is as it was, and the release sends nothing and opens nothing',
    before.lifted === DOCK && !!before.line && idle(after) && (await pageOrder()) === was && !sent.length && !(await toasts(t0)).length, { before, after, sent, toasts: await toasts(t0) });
  await rest();
  await page.click(rowSel(DOCK));
  await sleep(150);
  const next = posted(from);
  check('the click after it is a click again: it opens the thread', next.length === 1 && next[0].type === 'open-pinned-thread' && `${next[0].channel}/${next[0].thread}` === DOCK, { next });
  await rest();
}
{
  // Left of the window, level with a slot of the list: the sidebar's own
  // width is where a drop lands, and no further.
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  const level = (await between(rowSel(VAN), rowSel(SPRING)))[1];
  const mid = await drag(await grip(rowSel(DOCK)), [-40, level], { during: held });
  const after = await held();
  check('a release left of the window, level with a slot of the list, places nothing: no line shows there, nothing is sent or said, and nothing stays held',
    mid.lifted === DOCK && !mid.line && idle(after) && !posted(from).length && !(await toasts(t0)).length, { mid, after, sent: posted(from), toasts: await toasts(t0) });
  await rest();
}
{
  // The browser takes the pointer away while a row is held: no release
  // comes, so the drag ends there. Chrome's mouse is pointer 1.
  const from = s.posts.length;
  const t0 = (await toasts()).length;
  const to = await between(rowSel(VAN), rowSel(SPRING));
  const before = await drag(await grip(rowSel(DOCK)), to, { during: held, release: false });
  await js("(window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true })), 1)");
  await sleep(80);
  const after = await held();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to[0], y: to[1], button: 'left', buttons: 0, clickCount: 1 });
  await page.ended();
  await sleep(150);
  check('a pointer the browser takes away while a row is held (pointercancel) ends the drag at once: nothing stays lifted, and neither it nor the release after it sends or says anything',
    before.lifted === DOCK && idle(after) && !posted(from).length && !(await toasts(t0)).length, { before, after, sent: posted(from), toasts: await toasts(t0) });
  await rest();
}
{
  const from = s.posts.length;
  const [a, b] = [await grip(rowSel(DOCK)), await between(rowSel(VAN), rowSel(SPRING))];
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a[0], y: a[1] }] });
  for (let i = 1; i <= 6; i++) {
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a[0] + ((b[0] - a[0]) * i) / 6, y: a[1] + ((b[1] - a[1]) * i) / 6 }] });
    await sleep(20);
  }
  const mid = await held();
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(150);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  check('a finger drags nothing: nothing is lifted and no place is sent', idle(mid) && !posted(from, 'place-thread').length, { mid, sent: posted(from) });
  await rest();
}

// ---------- A list taller than the window ----------
{
  await page.size(1440, 760);
  await sleep(250);
  const from = s.posts.length;
  const list = await box('#pinned .pn-list');
  const top = () => js("document.querySelector('#pinned .pn-list').scrollTop");
  const was = await top();
  // Every frame while the row is held there, the page says whether a
  // drop has a place and where the line is.
  await js(`(window.__frames = [], window.__sample = true, (function f() { if (!window.__sample) return; const l = document.querySelector('.pn-dropline'), b = document.querySelector('#pinned .pn-list').getBoundingClientRect(), r = l && !l.hidden && l.getClientRects().length ? l.getBoundingClientRect() : null;
    if (document.querySelector('#pinned .pn-lifted')) window.__frames.push({ nowhere: document.documentElement.classList.contains('pn-nodrop'), group: !!document.querySelector('#pinned .pn-droptarget'), line: r && [Math.round(r.top), Math.round(r.bottom)], list: [Math.round(b.top), Math.round(b.bottom)], top: document.querySelector('#pinned .pn-list').scrollTop });
    requestAnimationFrame(f); })(), 1)`);
  await drag(await grip(rowSel(K('02'))), [Math.round(list[0] + 60), Math.round(list[3] - 8)], { release: false });
  await sleep(500);
  const frames = await js('(window.__sample = false, window.__frames)');
  const now = await top();
  const mid = await held();
  await page.key('Escape', { unseen: true });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1100, y: 450, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(120);
  check('a row held near the list\'s bottom edge scrolls the list, so a slot out of sight can be reached; nothing is sent until a release',
    now > was + 20 && mid.lifted === K('02') && !posted(from).length, { was, now, mid, sent: posted(from) });
  // While the list scrolls under the held row, a drop that has a place
  // between rows always shows its line, inside the list he sees.
  // (Three frames with the list moved are enough to say it scrolled
  // while watched: a loaded machine drew 13 frames in the half second, 4
  // of them moved.)
  const moving = frames.filter((f, i) => i > 0 && f.top !== frames[i - 1].top);
  const lost = moving.filter((f) => !f.nowhere && !f.group && !(f.line && f.line[0] >= f.list[0] && f.line[1] <= f.list[1]));
  check('while the list scrolls under a row held at its bottom edge, the drop line shows in every frame, inside the visible list', moving.length >= 3 && lost.length === 0, { frames: frames.length, moving: moving.length, lost: lost.slice(0, 4) });
  await rest();
  // And back: the list is scrolled down now.
  const down = await top();
  await drag(await grip(await inView()), [Math.round(list[0] + 60), Math.round(list[1] + 8)], { release: false });
  await sleep(500);
  const up = await top();
  const back = await held();
  await page.key('Escape', { unseen: true });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1100, y: 450, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(120);
  check('a row held near the list\'s top edge scrolls it back up', down > 20 && up < down - 20 && !!back.lifted && !posted(from).length, { down, up, back, sent: posted(from) });
  await rest();
}

// ---------- Pictures of each state, at 1440 by 900 ----------
// For the judges' packet (PAGE_TEST_SHOTS keeps them; PAGE_TEST_THEME
// picks dark or light). Headless Chrome's pictures carry no pointer, so
// each gets one drawn where the pointer is, in the shape the page asks
// for there: the closed hand, the no-drop sign, the pointing hand over
// something to press, or the arrow. Taking a picture makes headless
// Chrome aim the hover again at half the pointer's place (the pictures
// are taken at two pixels a point), so a row far from the pointer would
// show its hover buttons: for a picture with no button down the real
// pointer is parked where neither place is on anything, and the row
// under the drawn pointer shows no hover (during a drag no row does).
{
  const hand = (d) => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="${d}" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  const POINTERS = {
    grabbing: [hand('M6 10.5V9a1.7 1.7 0 0 1 3.4 0V8a1.7 1.7 0 0 1 3.4 0v.6a1.7 1.7 0 0 1 3.4 0v1a1.6 1.6 0 0 1 3.2 0V15c0 3.6-2.6 6-6.2 6h-1.6C8.2 21 6 19 5.2 16.6L4 13.4c-.5-1.4 1.2-2.3 2-1.2z'), 12, 11],
    pointer: [hand('M8.5 12V4.2a1.7 1.7 0 0 1 3.4 0V10a1.7 1.7 0 0 1 3.3.3v.6a1.7 1.7 0 0 1 3.2.4v.9a1.6 1.6 0 0 1 3 .6V16c0 3.8-2.6 6.5-6.3 6.5h-1.8c-2.8 0-4.6-1.4-5.8-3.8L4 14.6c-.7-1.4 1.1-2.5 2.1-1.3z'), 10, 3],
    'no-drop': ['<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.6" fill="none" stroke="#fff" stroke-width="1.2"/><circle cx="12" cy="12" r="7.6" fill="#fff" stroke="#000" stroke-width="2.6"/><path d="M6.7 6.7l10.6 10.6" stroke="#000" stroke-width="2.6"/></svg>', 12, 12],
    arrow: ['<svg xmlns="http://www.w3.org/2000/svg" width="20" height="26" viewBox="0 0 20 26"><path d="M2 2v18l4.5-4.2 3 7 2.8-1.2-3-6.8H16z" fill="#000" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>', 2, 2],
  };
  // shot takes the picture name with the pointer drawn at at; parked,
  // with the real pointer away.
  const shot = async (name, at, parked = false) => {
    if (parked) {
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1300, y: 700 });
      await sleep(80);
    }
    const asks = await js(`getComputedStyle(document.elementFromPoint(${at[0]}, ${at[1]}) || document.body).cursor`);
    const [svg, hx, hy] = POINTERS[asks] || POINTERS.arrow;
    await js(`(() => { const el = Object.assign(document.createElement('div'), { id: 'shot-pointer' }); el.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;line-height:0;left:${at[0] - hx}px;top:${at[1] - hy}px'; el.append(new DOMParser().parseFromString(${JSON.stringify(svg)}, 'image/svg+xml').documentElement); document.body.append(el); return 1; })()`);
    await page.shot(name);
    await js("(document.getElementById('shot-pointer')?.remove(), 1)");
  };
  // wheel is the reader's wheel bringing the second group and the rows
  // under it up, from wherever the list is.
  const wheel = async () => {
    for (const deltaY of [-2000, 260]) {
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 120, y: 400, deltaX: 0, deltaY });
      await sleep(200);
    }
  };
  // fresh is groups.html again with no toast, wheeled up.
  const fresh = async () => {
    await show(fx('groups.html'), await pageOrder());
    await js("(document.getElementById('pn-toast')?.querySelector('.pn-close')?.click(), 1)");
    await wheel();
  };
  // slot is the point between the two rows over the second group.
  const slot = () => between(rowSel(VAN), rowSel(SPRING));
  // wrong is the pictures that do not show what their names say.
  const wrong = [];
  const esc = async () => {
    await page.key('Escape', { unseen: true });
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1100, y: 450, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(150);
    await rest();
  };
  const holding = async (name, from, to) => {
    await drag(from, to, { release: false });
    if (!(await held()).lifted) wrong.push(name);
    await shot(name, to);
    await esc();
  };
  const center = async (sel, dy = 0) => {
    const b = await box(sel);
    return [Math.round(b[0] + 70), Math.round((b[1] + b[3]) / 2 + dy)];
  };
  // dropped is the sidebar slk draws after a drop, with its notice, the
  // pointer where the release left it.
  const dropped = async (name, part, at) => {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
    state.pinned = fx(part);
    s.push('pinned');
    if (!(await until(() => js("!!document.querySelector('#pinned .pn-ring') && !document.getElementById('pn-toast').hidden"), 1500))) wrong.push(name);
    await sleep(60);
    await shot(name, at, true);
    await rest();
  };
  await page.size(1440, 900);
  await sleep(300);
  await fresh();

  await holding('drag-01-row-held-line-between-two-rows.png', await grip(rowSel(COPY)), await slot());
  await holding('drag-02-row-over-open-group.png', await grip(rowSel(COPY)), await center(headSel(2), 3));
  await holding('drag-03-line-inside-a-group.png', await grip(rowSel(DOCK)), await between(rowSel(RACK), rowSel(STAFF)));
  {
    const [staff, copy] = [await box(rowSel(STAFF)), await box(rowSel(COPY))];
    await holding('drag-04-slot-at-the-end-of-a-group.png', await grip(rowSel(DOCK)), [Math.round(staff[0] + 60), Math.round(staff[3] - 4)]);
    await holding('drag-05-slot-under-a-group.png', await grip(rowSel(DOCK)), [Math.round(copy[0] + 60), Math.round(copy[1] + 4)]);
  }
  await holding('drag-06-member-dragged-out-of-its-group.png', await grip(rowSel(RACK)), await slot());

  // A folded group, and the drop into it.
  await page.click(headSel(2));
  await sleep(200);
  await holding('drag-07-row-over-folded-group.png', await grip(rowSel(COPY)), await center(headSel(2)));
  await dropped('drag-08-after-the-drop-into-a-folded-group.png', 'groups-joined.html', await center(headSel(2)));
  await fresh();
  // Unfolded again by a click: the header is now the row with the keys.
  await page.click(headSel(2));
  await sleep(200);
  await holding('drag-09-group-header-held.png', await center(headSel(2)), await slot());
  await page.asReader('slk.pinnedList.leave()');
  await wheel();

  // The rows that need him.
  const among = () => between(rowSel(K('02')), rowSel(K('03')));
  await holding('drag-10-no-slot-among-rows-that-need-him.png', await grip(rowSel(COPY)), await among());
  // letGo lets a row of the list go among them, and takes the picture
  // name of what the key line then says.
  const letGo = async (name) => {
    const [t0, at] = [(await toasts()).length, await among()];
    await drag(await grip(rowSel(SPRING)), at);
    if (!(await until(async () => (await toasts(t0)).length > 0, 1500))) wrong.push(name);
    await shot(name, at, true);
    await rest();
    await sleep(4500); // the sentence goes before the next picture
  };
  await letGo('drag-11-let-go-among-rows-that-need-him.png');
  // The same with the keyboard in the sidebar, whose key line is the
  // longest: the sentence has the least room there.
  await page.asReader(`slk.pinnedList.enter(${JSON.stringify(SPRING)})`);
  await letGo('drag-12-the-same-with-the-keys-in-the-sidebar.png');
  await page.asReader('slk.pinnedList.leave()');
  await wheel();
  await holding('drag-13-row-that-needs-him-held.png', await grip(rowSel(K('02'))), await slot());
  await dropped('drag-14-after-the-drop-of-a-row-that-needs-him.png', 'groups-needs-placed.html', await slot());

  // After a drop: the notice, and the way back.
  // menu opens the "…" menu of the row or header sel and takes the
  // picture name with the pointer on "Put back in activity order".
  const menu = async (name, sel, over) => {
    await js("(document.getElementById('pn-toast').querySelector('.pn-close')?.click(), 1)");
    await page.mouse(...over);
    await sleep(120);
    await page.click(`${sel} .pn-more`);
    await sleep(200);
    const item = await box('.pn-menu:not([hidden]) .pn-ri[data-action="order-auto"]');
    if (!item) wrong.push(name);
    const on = item ? [Math.round(item[0] + 40), Math.round((item[1] + item[3]) / 2)] : over;
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: on[0], y: on[1] });
    await sleep(120);
    await shot(name, on, true);
    await page.key('Escape', { unseen: true });
    await rest();
  };
  await fresh();
  await dropped('drag-15-after-the-drop-notice-with-undo.png', 'groups-placed.html', await slot());
  await menu('drag-16-row-menu-put-back-in-activity-order.png', rowSel(DOCK), await grip(rowSel(DOCK)));
  await fresh();
  await dropped('drag-17-after-a-row-left-its-group.png', 'groups-left.html', await slot());
  await fresh();
  await dropped('drag-18-after-the-drop-of-a-group.png', 'groups-group-placed.html', await slot());
  await menu('drag-19-group-menu-put-back-in-activity-order.png', headSel(2), await center(headSel(2)));
  await fresh();

  // A drop slk refuses, and the window's right edge.
  {
    state.next = { refuse: 'The list changed. Drag again.' };
    const [t0, at] = [(await toasts()).length, await slot()];
    await drag(await grip(rowSel(RACK)), at);
    if (!(await until(async () => (await toasts(t0)).length > 0, 1500))) wrong.push('drag-20');
    await sleep(150);
    await shot('drag-20-refused-drop.png', at, true);
    await rest();
  }
  await holding('drag-21-chip-at-the-right-edge.png', await grip(rowSel(COPY)), [1432, 450]);

  // The list scrolls under a row held near its edge: two pictures with
  // the pointer in one place, and one at the top edge on the way back.
  {
    const list = await box('#pinned .pn-list');
    const low = [Math.round(list[0] + 60), Math.round(list[3] - 8)];
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 120, y: 400, deltaX: 0, deltaY: -2000 });
    await sleep(200);
    const b = await box(rowSel(K('02')));
    const scrolled = () => js("document.querySelector('#pinned .pn-list').scrollTop");
    await drag([Math.round(b[0] + 40), Math.round(b[1] + 10)], low, { release: false, steps: 3 });
    const first = await scrolled();
    await shot('drag-22-held-near-the-bottom-edge.png', low);
    await sleep(700);
    const second = await scrolled();
    if (!(await held()).lifted || second <= first) wrong.push('drag-23');
    await shot('drag-23-the-list-has-scrolled.png', low);
    await esc();
    const high = [low[0], Math.round(list[1] + 8)];
    await drag(await grip(await inView()), high, { release: false });
    // The picture is of the list back at its top, where the pointer is on
    // the header of a group that holds a row that needs him: a drop there
    // joins the group. However few frames a busy machine draws, wait for
    // the scroll to end.
    for (let n = 0; n < 50 && (await scrolled()) > 0; n++) await sleep(100);
    const back = await held();
    if (!back.lifted || (await scrolled()) !== 0 || back.on !== '1' || back.cursor !== 'grabbing') wrong.push('drag-24');
    await shot('drag-24-held-near-the-top-edge-scrolls-back.png', high);
    await esc();
  }
  check('the pictures of each state were taken, and each shows the state its name says', !wrong.length, wrong);
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=sidebar,keyline
