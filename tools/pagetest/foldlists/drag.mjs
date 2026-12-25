// A drag of a row of a list of rules, for the checks of the two lists
// (foldlist.mjs, foldall.mjs): dragging(page) gives drag and held.
import { sleep } from '../lib.mjs';

export function dragging(page) {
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
  // held is what a drag shows while the button is down: the rule of the
  // row lifted, the line's box, the chip's words, the pointer, the key
  // line's words, and how many of the rows' buttons show.
  const held = () => page.js(`(() => {
    const b = (e) => { if (!e || e.hidden || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
    const l = document.querySelector('.pn-lifted');
    const chip = document.querySelector('.pn-dragchip');
    return { lifted: l?.dataset.rule || '', line: b(document.querySelector('.pn-dropline')), chip: chip && !chip.hidden ? chip.textContent : '', cursor: getComputedStyle(document.body).cursor,
      keys: [...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim()).join(' / '), buttons: [...document.querySelectorAll('#fold-list .fl-btn, .fa-list .fl-btn')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').length };
  })()`);
  return { drag, held };
}
