// The hold walk's layers (holdwalk/table.mjs): every layer of the page
// whose keys are its own, no field in it, open, crossed with every change
// slk can make (one view of the four, which are alike to the hold).
// Invented content.
import { layerRows, fieldRows, keysLasts, changes, cell, summary, check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { js, s } from './layers/setup.mjs';
import { done, sleep, deadlineIn } from './lib.mjs';

deadlineIn(1_200_000);

// Its layers are the page's table of layer kinds (layerKinds): each is a
// row here, or a field's (hold-walk-fields), and a kind with neither
// fails.
const walked = new Set([...layerRows.map((r) => r.layer), ...fieldRows.map((r) => r.layer).filter(Boolean)]);
const unwalked = Object.keys(await js('slk.layerKinds')).filter((k) => !walked.has(k));
check('every kind of layer in the page\'s table is a row of the hold walk (a layer\'s or a field\'s)', !unwalked.length, unwalked);

const none = Object.entries(keysLasts)[0];
for (const row of layerRows.filter((r) => r.deps)) {
  for (const change of changes.filter((c) => !c.alike)) await cell(row, none, change);
}
summary('the layers');

// A click outside a layer that closes it as the button goes down does
// nothing else (page.js, a press outside the top layer): his keys
// (keysIn) and slk's keyboard column are what they were when the layer
// opened, nothing is asked of slk, and nothing holds. Every layer of the
// walk, each pressed outside on each kind of place, at the point that
// place had before the layer opened (under a shade, the press meets the
// shade there; a point the layer itself covers is no cell). Only the
// layers whose outside press closes them and does nothing else
// (outsidePress, 'closes it'); the other two outcomes are layers-outside's.
// A layer the press leaves open as it goes down is no cell either
// (logged).
const outside = {
  "a thread message's text": '#thread article.msg .body p',
  "a channel message's text": '#channel article.msg .body p',
  'the reply box': '#box',
  'the message box': '#col-chan textarea',
  "the thread's title": '#head h2',
  "the channel's title": '#chan-head h2',
  'a row of the list': '#list .lrow',
  "the page's margin": '',
};
const pointOf = (q) => js(q ? `(() => { for (const e of document.querySelectorAll(${JSON.stringify(q)})) { const r = e.getBoundingClientRect(); const x = Math.round(r.left + Math.min(20, r.width / 2)), y = Math.round(r.top + r.height / 2); if (r.width && y > 0 && y < innerHeight && e.contains(document.elementFromPoint(x, y))) return [x, y]; } return null; })()`
  : `(() => { for (let y = innerHeight - 40; y > 40; y -= 40) for (let x = 4; x < innerWidth; x += 40) { const e = document.elementFromPoint(x, y); if (e && !e.closest('#list, #col-main, #col-chan, #keyline, button, a, input, textarea, article')) return [x, y]; } return null; })()`);
const at = () => js("JSON.stringify({ keysIn: slk.keysIn(), col: slk.list?.active() ? 'list' : slk.col?.id || '' })");
const quietTypes = new Set(['seen', 'look', 'typing', 'read', 'draft', 'older', 'emoji-list', 'forward-list', 'people-list', 'jump-list', 'shortcut-list', 'marks-list', 'presence-open', 'pins-list', 'hidden-list', 'message-more', 'complete-list']);
const closeBad = [];
const closedBy = [];
const leftOpen = [];
for (const row of [...layerRows, ...fieldRows.filter((r) => r.layer)]) {
  for (const [tn, q] of Object.entries(outside)) {
    const step = `${row.name}, closed by a click on ${tn}`;
    if ((await js(`outsidePress[${JSON.stringify(row.layer)}]`)) !== 'closes it') continue;
    try {
      await reset({ thread: true });
      const xy = await pointOf(q);
      if (!xy) { leftOpen.push(`${step}: no such place shows`); continue; }
      await row.enter();
      await caughtUp();
      await page.endHold();
      await sleep(100);
      if (!(await js(`slk.layers.some((l) => l.open() && l.name === ${JSON.stringify(row.layer)})`))) { leftOpen.push(`${step}: the ${row.layer} did not open`); continue; }
      const isOpen = () => js(`slk.layers.some((l) => l.open() && l.name === ${JSON.stringify(row.layer)})`);
      if (await js(`(() => { const l = slk.layers.find((l) => l.open() && l.name === ${JSON.stringify(row.layer)}); return !!l?.el?.()?.contains(document.elementFromPoint(${xy[0]}, ${xy[1]})); })()`)) { leftOpen.push(`${step}: the ${row.layer} covers that point`); continue; }
      const was = await at();
      const n = s.posts.length;
      // Whether the layer is still open once the page's listeners of the
      // mousedown ran, before the browser's focus step: one a listener
      // stopped never reaches this one, and one closed then went as the
      // button went down; one that goes later goes for what the press did.
      await js(`(ownAdd.call(window, 'mousedown', () => { window.__openAtDown = slk.layers.some((l) => l.open() && l.name === ${JSON.stringify(row.layer)}); }, { once: true }), window.__openAtDown = null, 0)`);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xy[0], y: xy[1] });
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
      await sleep(60);
      const goneAtDown = (await js('window.__openAtDown')) !== true && !(await isOpen());
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: xy[0], y: xy[1], button: 'left', clickCount: 1 });
      await sleep(250);
      await caughtUp();
      if (!goneAtDown) { leftOpen.push(`${step}: ${(await isOpen()) ? 'it stays open' : 'it went for what the click did'}`); continue; }
      closedBy.push(step);
      const why = [];
      const now = await at();
      if (now !== was) why.push(`at open ${was}, after the click ${now}`);
      const asked = s.posts.slice(n).filter((p) => !quietTypes.has(p.type)).map((p) => p.type);
      if (asked.length) why.push(`slk was asked ${JSON.stringify(asked)}`);
      if (await js('slk.holding()')) why.push(`it holds: ${JSON.stringify((await page.banner())?.text || '')}`);
      if (why.length) closeBad.push([step, ...why]);
    } catch (e) {
      closeBad.push([step, String(e).slice(0, 200)]);
    }
  }
}
console.log('INFO', JSON.stringify({ closedBy: closedBy.length, leftOpen }));
const kinds = new Set(closedBy.map((c) => c.split(', closed by')[0]));
check(`a click outside a layer that closes it as the button goes down does nothing else: his keys and slk's keyboard column are as when it opened, nothing is asked, nothing holds (${closedBy.length} presses, ${kinds.size} layers: ${[...kinds].join('; ')})`, !closeBad.length && kinds.size >= 8, closeBad);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
