// still-wheel-keep: slk applies two commits in one pull, with the
// channel at its newest message: the first takes the last message away
// (the stream, shorter, is held in range: its scroll top drops by that
// message's height) and the second puts it back (keepPlace scrolls the
// stream back to its bottom). The stream ends where it was, so no scroll
// event comes. His wheel then brings a control under his resting pointer.
//   wheel: a click 150 ms after it arrives acts, and clickWaits says 0.
//   unsafe: in the frame of his wheel a block as tall as that message
//     comes in above the control, in its message, and the control lands
//     under the pointer by his wheel and by that block: a click 150 ms
//     after it arrives does nothing and says why.
//   unsafe, off by a third: the same, with the block moving the control
//     a third of its height further than that message's height: a move
//     near the stale amount, not equal to it, is refused as well.
// Mouse and pen, WK_REPS (3) each.
import { setup, state, sleep, check } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('still-wheel-keep');
const { js, page } = h;
const REPS = +(process.env.WK_REPS || 3);
const SAID = 'The page moved. Click again.';
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list'];
const ptr = (type, [x, y], pt, buttons = 0) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1, pointerType: pt });
const untilFast = async (expr, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) if (await js(expr)) return true;
  return false;
};
// Frames all the time, as a foreground window draws them; his presses,
// and the toasts.
const REC = `(() => {
  if (window.__wk) return 0;
  window.__wk = { downs: [], toasts: [] };
  const tick = () => requestAnimationFrame(tick);
  tick();
  addEventListener('pointerdown', (e) => { if (e.isTrusted) window.__wk.downs.push(e.timeStamp); }, true);
  const t = slk.toast;
  slk.toast = (x, k) => (window.__wk.toasts.push(String(x)), t.call(slk, x, k));
  return 0;
})()`;

const rows = [];
const OFF = 'unsafe, off by a third';
for (const kind of ['wheel', 'unsafe', OFF]) {
  for (const pt of ['mouse', 'pen']) {
    for (let rep = 1; rep <= REPS; rep++) {
      const r = { kind, pt, rep };
      try {
        await h.reset({ width: 1440, thread: true });
        state.drop.clear();
        await js(REC);
        await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight; })()");
        await sleep(600);
        // The control: one in the stream's upper half that his wheel's
        // 120 px brings down inside the stream.
        const t = await js(`(() => {
          document.querySelectorAll('[data-wk]').forEach((e) => delete e.dataset.wk);
          const s = document.querySelector('#chan-stream').getBoundingClientRect();
          for (const e of document.querySelectorAll('#chan-stream button.mention, #chan-stream .react, #chan-stream .buttons button')) {
            const b = e.getBoundingClientRect();
            if (b.width && b.top > s.top + 40 && b.bottom + 240 < s.bottom - 20) { e.dataset.wk = '1'; return { name: e.textContent.trim().slice(0, 20), box: [b.left, b.top, b.right, b.bottom].map(Math.round) }; }
          }
          return null;
        })()`);
        if (!t) throw new Error('no control in the upper half of the stream');
        r.target = t.name;
        // The control's message is selected: the stream keeps it where it
        // is (keepPlace's anchor), so the block in it moves the control.
        await h.sel(await js("document.querySelector('[data-wk]').closest('article.msg').id"));
        await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight; })()");
        await sleep(600);
        if (JSON.stringify(t.box) !== JSON.stringify(await js("(() => { const b = document.querySelector('[data-wk]').getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); })()"))) throw new Error('selecting the message moved the control');
        const last = await js("[...document.querySelectorAll('#chan-stream article.msg')].at(-1).id");
        // What the last message adds to the stream's height, its gap too.
        const lastH = await js("(() => { const l = [...document.querySelectorAll('#chan-stream article.msg')].at(-1); return Math.round(l.getBoundingClientRect().bottom - l.previousElementSibling.getBoundingClientRect().bottom); })()");
        // The block's move: lastH, or a third of the control's height more.
        const move = kind === 'wheel' ? 0 : lastH + (kind === OFF ? Math.round((t.box[3] - t.box[1]) / 3) : 0);
        // The block's height that moves the control by exactly move (a
        // block before the paragraph also ends its margin's collapse).
        let blockH = 0;
        if (move) {
          blockH = await js(`(() => {
            const c = document.querySelector('[data-wk]');
            const y0 = c.getBoundingClientRect().top;
            const d = document.createElement('div');
            d.style.height = '${move}px';
            c.closest('.body > *').before(d);
            const moved = c.getBoundingClientRect().top - y0;
            d.remove();
            return Math.round(${move} - (moved - ${move}));
          })()`);
          await sleep(600);
        }
        r.move = move;
        r.blockH = blockH;
        // Under the pointer it lands by his wheel (120 px), and in the
        // unsafe cells by the block too.
        const by = 120 + move;
        const xy = [Math.round((t.box[0] + t.box[2]) / 2), Math.round((t.box[1] + t.box[3]) / 2) + by];
        await ptr('mouseMoved', xy, pt);
        await sleep(600);
        // Two commits of slk's, fetched in one pull and applied in one task.
        const v0 = h.s.version;
        state.drop.add(last);
        h.s.push('channel');
        state.drop.delete(last);
        h.s.push('channel');
        await h.until(() => js(`!!document.getElementById(${JSON.stringify(last)})`), 3000);
        await sleep(600);
        r.commits = h.s.version - v0;
        r.lastH = lastH;
        // For reading a failure: how far page.js's last noted scroll of the
        // stream (its top-level scrolledTo) is from where it stands.
        r.stale = await js("(() => { try { const s = document.querySelector('#chan-stream'); return Math.round(scrolledTo.get(s)[1] - s.scrollTop); } catch (e) { return String(e); } })()");
        if (move) {
          // In the frame of his wheel's first scroll (its scroll event,
          // before the page's next measure): a block as tall as the last
          // message comes in above the control, in its message.
          await js(`(() => {
            const s = document.querySelector('#chan-stream');
            let wheel = false;
            addEventListener('wheel', (e) => { if (e.isTrusted) wheel = true; }, { capture: true, once: true });
            s.addEventListener('scroll', function once() {
              if (!wheel) return;
              s.removeEventListener('scroll', once, true);
              const d = document.createElement('div');
              d.style.height = '${blockH}px';
              d.dataset.wkBlock = '1';
              document.querySelector('[data-wk]').closest('.body > *').before(d);
            }, true);
            return 0;
          })()`);
        }
        await js('(window.__wk.toasts = [], window.__wk.downs = [], 0)');
        await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: xy[0], y: xy[1], deltaX: 0, deltaY: -120, pointerType: pt });
        const near = `(() => { const b = document.querySelector('[data-wk]')?.getBoundingClientRect(); return !!b && Math.abs(b.left + b.width / 2 - ${xy[0]}) <= 2 && Math.abs(b.top + b.height / 2 - ${xy[1]}) <= 2; })()`;
        if (!(await untilFast(near, 1500))) throw new Error(`the control did not come under the pointer: at ${await js("JSON.stringify([...Object.values(document.querySelector('[data-wk]').getBoundingClientRect().toJSON())].map(Math.round))")}, pointer ${xy}, inserted ${await js("String(document.querySelectorAll('#chan-stream .body > div:not([class])').length)")}`);
        const [arrive, w] = await js(`[performance.now(), slk.clickWaits(${xy[0]}, ${xy[1]})]`);
        r.waitsAtArrive = Math.round(w);
        const now = await js('performance.now()');
        if (150 - (now - arrive) > 0) await sleep(150 - (now - arrive));
        const n0 = h.s.posts.length;
        page.refusedPress('still-wheel-keep: a click 150 ms after the control came under the pointer');
        await ptr('mousePressed', xy, pt, 1);
        await sleep(30);
        await ptr('mouseReleased', xy, pt, 0);
        await sleep(400);
        const wk = await js('window.__wk');
        r.downAfterArrive = wk.downs.length ? Math.round(wk.downs.at(-1) - arrive) : null;
        r.sent = h.s.posts.slice(n0).map((p) => p.type).filter((x) => !QUIET.includes(x));
        const refused = wk.toasts.includes(SAID);
        r.out = refused && !r.sent.length ? 'refused' : r.sent.length && !refused ? 'acted' : refused ? 'both' : 'neither';
      } catch (e) {
        r.error = String(e).slice(0, 200);
      } finally {
        state.drop.clear();
        await js("(document.querySelectorAll('[data-wk-block]').forEach((d) => d.remove()), 0)").catch(() => {});
      }
      rows.push(r);
      console.log('INFO', JSON.stringify(r));
    }
  }
}
const of = (k) => rows.filter((r) => r.kind === k);
check('slk puts the last message back in the pull that took it away, the channel at its newest: his wheel then brings a control under his resting pointer, and a click 150 ms after acts, with clickWaits 0 when it came (mouse and pen)',
  of('wheel').every((r) => !r.error && r.out === 'acted' && r.waitsAtArrive === 0), of('wheel'));
check('... and a block comes in above the control in the frame of his wheel, moving it by that message\'s height or by a third of the control\'s height more: a click 150 ms after it came under the pointer does nothing and says why (mouse and pen)',
  [...of('unsafe'), ...of(OFF)].every((r) => !r.error && r.out === 'refused'), [...of('unsafe'), ...of(OFF)]);
done();
