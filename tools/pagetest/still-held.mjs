// still-held: the still rule and a press whose release is lost. He
// pressed on a message's text and let go outside the window (the release
// never reached the page), and came back to rest with no button down.
// Then the stream scrolls by none of the page's scripts (the test's own,
// as the browser scrolls it for a drag of its bar), bringing the mention
// under his resting pointer. A scroll while his press is down is his (the
// scroll listener): the lost release must not leave this one his, so a
// click 100 ms after the scroll's event reached the page does nothing and
// says why. The scroll is the test's and not the page's own (keepScroll),
// which the page takes out whatever his press does: the page's own scroll
// under a press kept alive was a cell of a check now gone. Each rep
// asserts that order, or says the test missed its moment. HL_REPS (3).
import { setup, sleep, check } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('still-held');
const { js, page } = h;
const REPS = +(process.env.HL_REPS || 3);
const SAID = 'The page moved. Click again.';
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list'];
const ev = (type, [x, y], o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'mouse', ...o });
const untilFast = async (expr, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) if (await js(expr)) return true;
  return false;
};
// The toasts; and for the order the cell needs, on the page's clock: each
// scroll the page keeps in the stream (keepScroll: there must be none),
// the stream's scroll events as they reach the page, and his pointerdowns.
const REC = `(() => {
  if (window.__hl) return 0;
  const hl = window.__hl = { toasts: [], keeps: [], scrolls: [], downs: [] };
  const t = slk.toast;
  slk.toast = (x, k) => (hl.toasts.push(String(x)), t.call(slk, x, k));
  const keep = slk.keepScroll;
  slk.keepScroll = (s, top) => { const was = s.scrollTop; keep(s, top); if (s.id === 'chan-stream' && s.scrollTop !== was) hl.keeps.push(performance.now()); };
  document.querySelector('#chan-stream').addEventListener('scroll', () => hl.scrolls.push(performance.now()));
  return 0;
})()`;
// His pointerdowns, from a listener before the page's (a press the page
// refuses goes no further than its own listener).
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "addEventListener('pointerdown', (e) => e.isTrusted && window.__hl?.downs.push(performance.now()), true)" });
const toBottom = "(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight; })()";
const centre = "(() => { const b = document.querySelector('[data-hl]').getBoundingClientRect(); return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2)]; })()";
const near = (xy) => `(() => { const b = document.querySelector('[data-hl]')?.getBoundingClientRect(); return !!b && Math.abs(b.left + b.width / 2 - ${xy[0]}) <= 2 && Math.abs(b.top + b.height / 2 - ${xy[1]}) <= 2; })()`;
const missed = (why) => new Error(`the test missed its moment: ${why}`);

const rows = [];
for (let rep = 1; rep <= REPS; rep++) {
  const r = { rep };
  try {
    await page.reload();
    await page.seen();
    await h.reset({ width: 1440, thread: true });
    await js(REC);
    await page.asReader(toBottom);
    await sleep(400);
    const c = await js(`(() => {
      const s = document.querySelector('#chan-stream').getBoundingClientRect();
      const e = document.querySelector('#chan-stream button.mention');
      const b = e?.getBoundingClientRect();
      if (!b?.width || b.top < s.top + 80 || b.bottom > s.bottom - 20) return false;
      e.dataset.hl = '1';
      return true;
    })()`);
    if (!c) throw new Error('the mention is not in view, clear of the stream\'s top');
    // Where the mention shows at the bottom is where it comes: the channel
    // scrolled up first, as his own scroll would.
    const xy = await js(centre);
    await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight - s.clientHeight - 120; })()");
    await sleep(400);
    if (await js(near(xy))) throw new Error('the mention did not leave the place');
    const now = await js(centre);
    // His press, on a message's text away from the mention; he lets go
    // outside the window, and comes back with no button down.
    const T = await js(`(() => { for (const p of document.querySelectorAll('#chan-stream article.msg .body p')) { const r = p.getBoundingClientRect(); const x = Math.round(r.left + 6), y = Math.round(r.top + Math.min(8, r.height / 2)); if (r.width && y > 80 && Math.abs(y - ${xy[1]}) > 40 && Math.abs(y - ${now[1]}) > 40 && !slk.acting(document.elementFromPoint(x, y))) return [x, y]; } return null; })()`);
    if (!T) throw new Error('no message text away from the mention');
    await ev('mouseMoved', T, { button: 'none' });
    await sleep(300);
    page.refusedPress('still-held: his press on a message\'s text, whose release is lost');
    await ev('mousePressed', T, { buttons: 1 });
    await sleep(100);
    await ev('mouseMoved', [-40, T[1]], { button: 'none', buttons: 1 });
    await sleep(100);
    await ev('mouseMoved', xy, { button: 'none' });
    await sleep(600);
    if (await js(`!!slk.acting(document.elementFromPoint(${xy[0]}, ${xy[1]}))`)) throw new Error('the place the mention comes to is a control before');
    // For reading a failure: whether page.js takes his press as down.
    r.held = await js('pressDown && !pressUpSeen');
    await js('(Object.assign(window.__hl, { toasts: [], keeps: [], scrolls: [], downs: [] }), 0)');
    await js("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight; return 0; })()");
    if (!(await untilFast(near(xy), 3000))) throw new Error('the mention did not come under the pointer');
    if (!(await untilFast('window.__hl.scrolls.length > 0', 3000))) throw new Error('no scroll event came');
    await sleep(100);
    const n0 = h.s.posts.length;
    page.refusedPress('still-held: a click on the mention the test\'s scroll brought under the pointer');
    await ev('mousePressed', xy, { buttons: 1 });
    await sleep(30);
    await ev('mouseReleased', xy);
    await sleep(400);
    const hl = await js('window.__hl');
    const down = hl.downs[0];
    const scroll = hl.scrolls[0];
    if (down == null || scroll == null) throw missed(`no press or no scroll event: ${JSON.stringify({ downs: hl.downs, scrolls: hl.scrolls })}`);
    // What the click opens may scroll the stream after it: only a keep
    // before his press could have brought the mention.
    r.keptAfterPress = hl.keeps.filter((t) => t >= down).length;
    if (hl.keeps.some((t) => t < down)) throw missed(`the page kept a scroll of its own before the press: ${JSON.stringify({ keeps: hl.keeps, down })}`);
    r.pressAfterScroll = Math.round(down - scroll);
    if (!(scroll < down)) throw missed('the press came before the scroll event reached the page');
    r.sent = h.s.posts.slice(n0).map((p) => p.type).filter((x) => !QUIET.includes(x));
    const refused = hl.toasts.includes(SAID);
    r.out = refused && !r.sent.length ? 'refused' : r.sent.length && !refused ? 'acted' : refused ? 'both' : 'neither';
  } catch (e) {
    r.error = String(e).slice(0, 300);
  }
  rows.push(r);
  console.log('INFO', JSON.stringify(r));
}
check('his press\'s release is lost outside the window; a scroll by none of the page\'s scripts then brings the mention under his resting pointer: a click 100 ms after the scroll\'s event reached the page does nothing and says why',
  rows.every((r) => !r.error && r.out === 'refused'), rows);
done();
// page-test: gate areas=hold-press
