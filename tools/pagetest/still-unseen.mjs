// still-unseen: a press is judged by what is on screen at the press. A
// scroll shows in the frame that makes it; its event reaches the page
// with the next frame, and a press can come between.
//   wheel: his wheel tick scrolls the mention under his resting pointer;
//     he presses as soon as it lies there: the press acts (his own scroll
//     moves what he sees with the content). The row says whether the page
//     saw the scroll before its event, and in how many places the stream
//     stood after the tick (more than one: Chrome animated it).
//   wheel-gesture: 240 px of his wheel over 2 s; he presses as the
//     mention passes under the pointer, while the stream still moves: the
//     press acts.
//   picture: a picture above the mention's text, in its message, whose
//     size arrives before its body (the PNG's header only): the browser
//     lays it out, the mention moves under his resting pointer, and no
//     event the page listens for comes (its load waits for the body). He
//     presses with no measure since the header: the press does nothing
//     and says why.
// A rep that misses the moment it needs says so and is tried again.
// SU_REPS (5) each.
import { setup, state, sleep, check, pictureHeader } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('still-unseen');
const { js, page } = h;
const REPS = +(process.env.SU_REPS || 5);
const SAID = 'The page moved. Click again.';
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list'];
const ev = (type, [x, y], o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'mouse', ...o });
const untilFast = async (expr, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) if (await js(expr)) return true;
  return false;
};
// Frames all the time, as a foreground window draws them; the toasts;
// and for the order a cell needs, on the page's clock: the stream's
// scroll events as they reach the page, and the stream's place at each
// frame.
const REC = `(() => {
  if (window.__su) return 0;
  const su = window.__su = { toasts: [], scrolls: [], downs: window.__suDowns, tops: [] };
  const s = document.querySelector('#chan-stream');
  const tick = () => { su.tops.push([performance.now(), s.scrollTop]); if (su.tops.length > 200) su.tops.shift(); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const t = slk.toast;
  slk.toast = (x, k) => (su.toasts.push(String(x)), t.call(slk, x, k));
  s.addEventListener('scroll', () => su.scrolls.push(performance.now()));
  return 0;
})()`;
// His pointerdowns, from a listener before the page's (a press the page
// refuses goes no further than its own listener).
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.__suDowns = []; addEventListener('pointerdown', (e) => e.isTrusted && window.__suDowns.push(performance.now()), true)" });
// The page's measures so far at each of his pointerdowns, before the
// page's own listener (which may measure for the press).
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.__suMeasures = []; addEventListener('pointerdown', (e) => e.isTrusted && window.__suMeasures.push(slk.clickGuardCost().measures), true)" });
const toBottom = "(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight; })()";
const centre = "(() => { const b = document.querySelector('[data-su]').getBoundingClientRect(); return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2)]; })()";
const near = (xy) => `(() => { const b = document.querySelector('[data-su]')?.getBoundingClientRect(); return !!b && b.left <= ${xy[0]} && b.right >= ${xy[0]} && b.top <= ${xy[1]} && b.bottom >= ${xy[1]}; })()`;
const missed = (why) => new Error(`the test missed its moment: ${why}`);
const reset = () => js("(Object.assign(window.__su, { toasts: [], scrolls: [] }), window.__su.downs.length = 0, 0)");

// fresh: a new page (the still records of the time before would hold a
// press), the channel at its newest, the mention marked.
async function fresh() {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(400);
  const ok = await js(`(() => {
    const s = document.querySelector('#chan-stream').getBoundingClientRect();
    const e = document.querySelector('#chan-stream button.mention');
    const b = e?.getBoundingClientRect();
    if (!b?.width || b.top < s.top + 140 || b.bottom > s.bottom - 20) return false;
    e.dataset.su = '1';
    return true;
  })()`);
  if (!ok) throw new Error('the mention is not in view, clear of the stream\'s top');
}
async function pressAt(xy, r) {
  const n0 = h.s.posts.length;
  page.refusedPress(`still-unseen (${r.kind}): a press the cell judges`);
  await ev('mousePressed', xy, { buttons: 1 });
  // The gate's verdict on the pointerdown itself, and whether the mention
  // still lay under the pointer at the release (a stream still moving can
  // take it away, and a click off what the press began on is refused).
  r.downAdmitted = await js('downJudged.ok');
  await sleep(30);
  r.offAtRelease = !(await js(near(xy)));
  await ev('mouseReleased', xy);
  await sleep(400);
  const su = await js('window.__su');
  r.sent = h.s.posts.slice(n0).map((p) => p.type).filter((x) => !QUIET.includes(x));
  const refused = su.toasts.includes(SAID);
  r.out = refused && !r.sent.length ? 'refused' : r.sent.length && !refused ? 'acted' : refused ? 'both' : 'neither';
  return su;
}

const rows = [];
const cells = {
  // wheel: the pointer rests `under` px below the mention; his wheel tick
  // of `by` px scrolls the stream up, and he presses as soon as the
  // mention lies under the pointer. The row says when the page first saw
  // the stream's new place (a frame's callback, or the press) against its
  // scroll event, and whether Chrome animated the scroll.
  async wheel(r, by = 120, under = 120, gesture = false) {
    await fresh();
    const c0 = await js(centre);
    const bottom = await js("document.querySelector('#chan-stream').getBoundingClientRect().bottom");
    const xy = [c0[0], Math.min(c0[1] + under, Math.floor(bottom) - 12)];
    await ev('mouseMoved', xy, { button: 'none' });
    await sleep(600);
    await reset();
    const top0 = await js("document.querySelector('#chan-stream').scrollTop");
    // A gesture is his wheel turned over many frames (Chrome sends its
    // ticks as it goes); its command returns when it ends, so it runs on
    // while he presses.
    const going = gesture
      ? page.cdp('Input.synthesizeScrollGesture', { x: xy[0], y: xy[1], xDistance: 0, yDistance: by, gestureSourceType: 'mouse', speed: 120 }).catch((e) => e)
      : page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: xy[0], y: xy[1], deltaX: 0, deltaY: -by, pointerType: 'mouse' });
    if (!gesture) await going;
    if (!(await untilFast(near(xy), 3000))) {
      const tops = (await js('window.__su.tops')).filter(([, y]) => y !== top0);
      throw missed(`the mention never lay under the pointer (the stream's place at each frame since the wheel: ${JSON.stringify(tops.slice(0, 12))})`);
    }
    const su = await pressAt(xy, r);
    await going;
    const [down] = su.downs;
    const [scroll] = su.scrolls;
    if (down == null || scroll == null) throw missed(`no press or no scroll event: ${JSON.stringify({ downs: su.downs, scrolls: su.scrolls })}`);
    const tops = su.tops.filter(([, y]) => y !== top0);
    r.pressAfterEvent = Math.round(down - scroll);
    r.firstFrameSeeingIt = tops.length ? Math.round(tops[0][0] - scroll) : null;
    // Whether Chrome animated the scroll: the stream's places frame by
    // frame from the wheel on, and whether it still moved after the press.
    r.places = [...new Set(tops.map(([, y]) => y))].length;
    r.movedAfterPress = tops.filter(([t]) => t > down).map(([, y]) => y).some((y, i, a) => i > 0 && y !== a[i - 1]);
    if (gesture && !r.movedAfterPress) throw missed('the press came after the stream stopped');
  },
};
// picture: the stream 120 px up from its newest (a stream at its newest
// stays there, and the mention, below the picture, would not move); a
// dry run learns where the header puts the mention, and the pointer rests
// there before the header comes. Lines below the mention's text keep that
// place in the mention's message, so the action bar, which follows the
// message under the pointer, is on it already: moving there at the press
// it would make a measure due, and the press would be refused for that.
let pictures = 0;
let pictureMoves = null; // the mention's centre before the header and after
async function picturePlaced(name) {
  await fresh();
  await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop -= 120; })()");
  state.mentionAbove = `<img src="img/png-${name}" alt="">`;
  state.mentionBelow = Array.from({ length: 6 }, (_, i) => `<p>Retro note ${i + 1}: the kiosk queue at the pier.</p>`).join('');
  h.s.push('channel');
  await h.until(() => js("!!document.getElementById('c-5.0')?.querySelector('img')"), 3000);
  await js("(document.getElementById('c-5.0').querySelector('button.mention').dataset.su = '1', 0)");
  await sleep(600);
  return js(centre);
}
async function pictureAt() {
  if (!pictureMoves) {
    const name = `p${++pictures}`;
    const c0 = await picturePlaced(name);
    if (!pictureHeader(name, 400, 100)) throw new Error('the page did not ask for the picture');
    if (!(await untilFast(`JSON.stringify(${centre}) !== ${JSON.stringify(JSON.stringify(c0))}`, 3000))) throw new Error('the picture\'s header did not move the mention');
    await sleep(300);
    pictureMoves = [c0, await js(centre)];
  }
  return pictureMoves;
}
cells.picture = async (r) => {
  const [c0, at] = await pictureAt();
  const name = `p${++pictures}`;
  if (JSON.stringify(await picturePlaced(name)) !== JSON.stringify(c0)) throw new Error('the mention is not where the dry run had it before the header');
  await ev('mouseMoved', at, { button: 'none' });
  await sleep(600);
  if (await js(near(at))) throw new Error('the mention lies under the pointer before the header');
  await reset();
  const m0 = await js('slk.clickGuardCost().measures');
  if (!pictureHeader(name, 400, 100)) throw new Error('the page did not ask for the picture');
  if (!(await untilFast(near(at), 3000))) throw new Error('the header did not bring the mention under the pointer');
  const su = await pressAt(at, r);
  r.moved = at[1] - c0[1];
  r.measuresBeforePress = (await js('window.__suMeasures.at(-1)')) - m0;
  r.loaded = await js("document.getElementById('c-5.0').querySelector('img').complete");
  r.scrolls = su.scrolls.length;
  if (r.measuresBeforePress) throw missed(`the page measured ${r.measuresBeforePress} times between the header and the press`);
};
// wheel-gesture: 240 px of wheel ticks over 2 s (slow enough that the
// mention, 16 px tall, lies under the pointer at some frame even when
// frames come 100 ms apart); it passes under the pointer half way, and he
// presses there, as the stream moves.
cells['wheel-gesture'] = (r) => cells.wheel(r, 240, 120, true);

for (const kind of (process.env.SU_CELLS || 'wheel wheel-gesture picture').split(' ')) {
  for (let rep = 1; rep <= REPS; rep++) {
    // A rep that missed its moment (the browser's frames fell otherwise)
    // is tried again, up to 4 times, and says how often it missed.
    let r;
    const missedWhy = [];
    for (let tries = 1; tries <= 4; tries++) {
      r = { kind, rep };
      try {
        await cells[kind](r);
      } catch (e) {
        r.error = String(e).slice(0, 300);
      }
      if (!r.error?.includes('missed its moment')) break;
      missedWhy.push(r.error.slice(0, 120));
    }
    if (missedWhy.length) r.missed = missedWhy;
    rows.push(r);
    console.log('INFO', JSON.stringify(r));
  }
}
const of = (k) => rows.filter((r) => r.kind === k);
check('wheel: his wheel tick brings the mention under his resting pointer; a press as soon as it lies there acts',
  of('wheel').every((r) => !r.error && r.out === 'acted'), of('wheel'));
check('wheel-gesture: 240 px of his wheel over 2 s; a press as the mention passes under the pointer, while the stream still moves, is admitted, and its click acts unless the stream took the mention from under the pointer before the release',
  of('wheel-gesture').every((r) => !r.error && r.downAdmitted && (r.offAtRelease ? r.out === 'refused' : r.out === 'acted')), of('wheel-gesture'));
check('picture: a picture above the mention\'s text gets its size before its body; the mention moves under his resting pointer with no event the page listens for; a press before any measure does nothing and says why',
  of('picture').every((r) => !r.error && r.out === 'refused' && r.loaded === false), of('picture'));
done();
// page-test: areas=hold-press
