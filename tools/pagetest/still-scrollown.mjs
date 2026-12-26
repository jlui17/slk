// still-scrollown: a scroll slk makes is slk's, whatever of his is going
// on around it. Each cell has slk scroll the channel's stream so that the
// mention comes under his resting pointer, while one of his own things
// is there to be confused with it, and he clicks 150 ms after that scroll
// reached the page: the click does nothing and says why.
//   wheel-at-end-<source>-<ms>: his wheel tick at the stream's bottom (it
//     scrolls nothing), then slk's scroll <ms> later, made by <source>:
//       note: a note under the channel box (a commit that makes the stream
//         shorter): the stream's own observer keeps its bottom (keepScroll);
//       grow: an edit that makes a message under the mention taller: the
//         keep holds the stream at its newest (keepPlace, keepScroll);
//       clamp: the last message goes: the content is shorter, and the
//         browser pulls the scroll back into range.
//   wheel-scrolls-<source>-<ms>: the same, with his wheel scrolling the
//     stream: up, then back down to its bottom, so his scroll is the last
//     the page took in before slk's; 300, 600 and 900 ms.
//   wheel-up-clamp-300: his wheel scrolls the stream 10 px up from its
//     bottom, and the browser's pull back goes on up inside the window of
//     that wheel, for that stream and that way (page.js's hisScrollMs): it
//     could pass for more of his scroll.
//   In all, <ms> is on the page's clock: slk's answer waits for a timer
//   the page sets in his wheel's event (answerAfterWheel).
//   wheel-scrolls-note-first-moves-later: the scrolls form with slk's
//     note applied in his wheel's event, before his scroll is taken in;
//     the note moves the mention again after his scroll.
//   measure-takes-own: his wheel scrolls the stream; in the task of its
//     scroll event the page's own scroll brings a message never in view
//     since the page loaded under his resting pointer, and the page
//     measures before that scroll's event comes. A click at once does
//     nothing and says why. Ordered by hand: slk's apply runs after a
//     fetch's answer, a task of its own, never in the task of a scroll
//     event, so only the page's own scroll can come there.
//   wheel-then-shrink-<ms>: his wheel scrolls the stream up, his pointer
//     on a tall message all the while; <ms> later slk's edit makes that
//     message short, and a link never in view comes up under the pointer
//     with no scroll. A click at once does nothing and says why.
//   wheel-change-same-frame: the same with the change in the task of his
//     wheel's scroll event (ordered by hand), measured with his scroll.
//   wheel-then-picture-<ms>: the same with a picture's header (its size,
//     and no event the page hears) pushing down a link his wheel brought
//     into view, never measured.
//   wheel-then-timer: a timer of the page's clears a note under a
//     message 395 ms after his wheel's scroll event and brings a link
//     never in view up under his pointer, with no scroll;
//     wheel-timer-same-frame: the same in that event's task. A click at
//     once does nothing and says why. (No script of the page clears a
//     note by a timer now: what an action did is said in a toast,
//     toasts.js. The note and its timer are the check's own, made with
//     the page's note and redraw, so the rule stays held.)
//   wheel-brings-unseen: his wheel alone brings a link never in view
//     under his resting pointer: clickWaits says 0 at once.
//   hover: slk's scroll while a move of his pointer (a pixel to and fro
//     on the place) is his open act.
//   key: slk's scroll while his key (Escape, with nothing open) is his
//     open act.
//   held: slk's scroll while his button is down on text at that place;
//     he lets go, and presses again 6 px over (no second click of it).
//   his-key, his-drag: his own scroll (his End; the stream scrolled while
//     his button is held, as a drag of its bar does) brings the mention
//     under his resting pointer, and the click acts.
//   his-end, his-pagedown, his-space, his-space-on-link,
//     his-pagedown-on-button: his scroll key on the channel's stream (or
//     Space on a link, PageDown on a message's button, his Tab having put
//     the cursor there) scrolls it, and a click 20 ms after acts.
//   <key>-in-box, space-on-star, space-on-button-in-channel,
//     end-in-field-in-channel, down-in-jump, down-on-pane,
//     shift-space-on-pane: his key goes where it scrolls no pane (the
//     thread's box: every scroll key, the arrows, Shift+Down, Cmd+Down,
//     Alt+Up, Shift+Space; Space on the header's star, or on a button in
//     the channel; End in a field there; ArrowDown in Jump; a key the page takes on the stream); a script's scroll 300 ms
//     later is not his: a click at once does nothing and says why.
//   his-drag-late, drag-late-gone, drag-late-own, drag-after-up: the
//     scroll and the end of his press in one frame, so the scroll's event
//     comes after that end: his drag's last step before his release (his,
//     the click acts); the same with his press gone by a move with no
//     button down, the page's own scroll while his button is down, and a
//     scroll made after his release (not his, the click does nothing and
//     says why).
//   drag-late-then-gone: his drag's last step before his release, and
//     his window losing the focus after the release and before that
//     scroll's event: he has left the window, so the scroll is not his
//     (the click does nothing and says why).
//   no-record: a control whose own box is empty (the test's own) holds
//     a child that comes under his resting pointer; the measure has no
//     record of it, so a click 150 ms after does nothing and says why;
//     that press makes its record, and a click once clickWaits says 0
//     acts.
//   his-j: his j selects the message below the view, and the page's
//     scroll of it into view brings the mention under his resting
//     pointer: the click 150 ms after does nothing and says why, and a
//     click once clickWaits says 0 acts.
// Each asserts the order it needs on the page's clock, or says the test
// missed its moment and tries again (up to 4 times). SO_REPS (1) each,
// SO_CELLS picks cells.
import { setup, state, sleep, check, pictureHeader } from './questions/stub.mjs';
import { done, deadlineIn } from './lib.mjs';

// About 6 minutes for one rep of every cell under heavy load.
deadlineIn(1_500_000);

const h = await setup('still-scrollown');
const { js, page } = h;
const REPS = +(process.env.SO_REPS || 1);
const SAID = 'The page moved. Click again.';
// draft-preview: the box's ask of how its text will read, a read (box.js
// asks when a key of his changes the box's text, as Space does).
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'draft-preview', 'older', 'message-more', 'emoji-list'];
const ev = (type, [x, y], o = {}) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'mouse', ...o });
const key = (type, k, code) => page.cdp('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: 27 });
const untilFast = async (expr, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) if (await js(expr)) return true;
  return false;
};
const SEL = '#chan-stream button.mention';
// The toasts; for the order a cell needs, on the page's clock: his wheel
// events, his keydowns, each scroll the page keeps in the stream with the
// act open then, the stream's scroll events, and his pointerdowns (from a
// listener before the page's: a press the page refuses goes no further).
const REC = `(() => {
  if (window.__so) return 0;
  const so = window.__so = { toasts: [], keeps: [], scrolls: [], downs: window.__soDowns, wheels: window.__soWheels, keys: window.__soKeys };
  const s = document.querySelector('#chan-stream');
  const t = slk.toast;
  slk.toast = (x, k) => (so.toasts.push(String(x)), t.call(slk, x, k));
  const keep = slk.keepScroll;
  slk.keepScroll = (el, top) => { const was = el.scrollTop; keep(el, top); if (el === s && el.scrollTop !== was) so.keeps.push([performance.now(), act && !act.closed ? act.kind + (act.admitted ? '' : ' (not admitted)') : '']); };
  s.addEventListener('scroll', () => so.scrolls.push([performance.now(), act && !act.closed ? act.kind : '']));
  return 0;
})()`;
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.__soDowns = []; window.__soWheels = []; window.__soKeys = []; addEventListener('pointerdown', (e) => e.isTrusted && window.__soDowns.push(performance.now()), true); addEventListener('wheel', (e) => e.isTrusted && window.__soWheels.push(performance.now()), true); addEventListener('keydown', (e) => e.isTrusted && window.__soKeys.push(performance.now()), true); window.__soKD = null; addEventListener('keydown', (e) => { if (e.isTrusted) window.__soKD = e; }, true)" });
// What his last keydown was, read after the page had it: its key, its
// target, and whether a listener took it (its default prevented).
const lastKey = "(() => { const e = window.__soKD; return e && { key: e.key, shift: e.shiftKey, target: (e.target.id || e.target.localName) + '.' + String(e.target.className || '').split(' ').join('.'), prevented: e.defaultPrevented }; })()";
const toBottom = "(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight; })()";
const centre = `(() => { const b = document.querySelector('${SEL}').getBoundingClientRect(); return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2)]; })()`;
const near = (xy) => `(() => { const b = document.querySelector('${SEL}')?.getBoundingClientRect(); return !!b && b.left <= ${xy[0]} && b.right >= ${xy[0]} && b.top <= ${xy[1]} && b.bottom >= ${xy[1]}; })()`;
const missed = (why) => new Error(`the test missed its moment: ${why}`);
const reset = () => js('(Object.assign(window.__so, { toasts: [], keeps: [], scrolls: [] }), window.__so.downs.length = 0, window.__so.wheels.length = 0, window.__so.keys.length = 0, 0)');

// slk's changes that scroll the stream, on and off.
const changes = {
  note: (on) => {
    state.blocked = on ? 'This channel is archived, so it takes no messages.' : '';
    h.s.push('channel-box');
  },
  grow: (on) => {
    state.grow = on ? '<p>One more line about the kiosk app.</p><p>And another about the release.</p>' : '';
    h.s.push('channel');
  },
  clamp: (on) => {
    if (on) state.drop.add('c-9.0');
    else state.drop.delete('c-9.0');
    h.s.push('channel');
  },
};

// fresh: a new page (the still records of the time before would hold a
// press), the channel at its newest; then where slk's change brings the
// mention: made once and undone at once, so it is never still there.
async function fresh(change) {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(400);
  const ok = await js(`(() => {
    const s = document.querySelector('#chan-stream').getBoundingClientRect();
    const b = document.querySelector('${SEL}')?.getBoundingClientRect();
    return !!b?.width && b.top > s.top + 140 && b.bottom < s.bottom - 140;
  })()`);
  if (!ok) throw new Error('the mention is not in view, clear of the stream\'s edges');
  const c0 = await js(centre);
  changes[change](true);
  if (!(await untilFast(`JSON.stringify(${centre}) !== ${JSON.stringify(JSON.stringify(c0))}`, 3000))) throw new Error(`${change} did not move the mention`);
  const [c1, t1] = await js(`[${centre}, performance.now()]`);
  changes[change](false);
  if (!(await untilFast(`JSON.stringify(${centre}) === ${JSON.stringify(JSON.stringify(c0))}`, 3000))) throw new Error('the mention did not come back');
  if ((await js('performance.now()')) - t1 >= 350) throw new Error('the mention stayed too long where it comes');
  if (Math.abs(c1[1] - c0[1]) < 10) throw new Error(`${change} moved the mention ${c1[1] - c0[1]} px`);
  return [c0, c1];
}

// answerAfterWheel: slk's answer to the page's fetch of commits waits for
// the page's own timer, set in his next wheel's event to fire ms after
// it, as a slow answer would. So slk's apply, and the stream's scroll it
// makes, come ms after his wheel on the page's clock, however late the
// test's push or its own calls reach the page. With ms null the answer
// goes through in the wheel's event itself. Kept: the stream's scroll
// events, with their times and where each left the stream, where the
// stream stood at his wheel's event, and slk's apply (when, and where
// the stream stood before and after it).
const answerAfterWheel = (ms) => `(() => {
  const s = document.querySelector('#chan-stream');
  const a = window.__soAnswer = { wheel: null, topAtWheel: null, asked: [], answered: [], released: null, applied: null, scrolls: [] };
  const watchWas = slk.watchTyping;
  slk.watchTyping = function () {
    const t = performance.now(), top = s.scrollTop;
    const res = watchWas.apply(this, arguments);
    a.applied ??= [t, top, s.scrollTop];
    return res;
  };
  let open;
  const gate = new Promise((ok) => { open = ok; });
  const fetchWas = window.fetch;
  window.fetch = function (url) {
    const res = fetchWas.apply(this, arguments);
    if (a.released !== null || !String(url).startsWith('commits')) return res;
    a.asked.push(performance.now());
    return res.then((r) => r.text().then((body) => {
      a.answered.push(performance.now());
      return gate.then(() => new Response(body, { status: r.status, headers: r.headers }));
    }));
  };
  const release = () => {
    a.released = performance.now();
    window.fetch = fetchWas;
    open();
  };
  addEventListener('wheel', (e) => {
    a.wheel = e.timeStamp;
    a.topAtWheel = s.scrollTop;
    if (${ms === null}) release();
    else setTimeout(release, Math.max(0, e.timeStamp + ${ms} - performance.now()));
  }, { capture: true, once: true });
  s.addEventListener('scroll', (e) => a.scrolls.push([e.timeStamp, s.scrollTop]));
  return 0;
})()`;

// clickAt: a click at xy at the page's time `at`; what it did.
async function clickAt(xy, at, r) {
  const wait = at - (await js('performance.now()'));
  if (wait < 0) throw missed(`the click came ${Math.round(-wait)} ms late`);
  await sleep(wait);
  const n0 = h.s.posts.length;
  const t0 = (await js('window.__so.toasts.length'));
  // The gate's record of what the press lands on, before the press: how
  // far its box is from where it is drawn, when it last moved, whether its
  // still box holds the point; then what clickWaits says there.
  r.rec = await js(`(() => { const c = pressOn(document.elementFromPoint(${xy[0]}, ${xy[1]})); const k = c && records.get(c); if (!k) return null; const b = c.getBoundingClientRect(); const at = k.moved.at; return { off: Math.round(b.top - k.box[1]), moved: Number.isFinite(at) ? at : String(at), movedAgo: Number.isFinite(at) ? Math.round(performance.now() - at) : null, inStill: k.still ? inBox(k.still, ${xy[0]}, ${xy[1]}) : null }; })()`);
  r.clickWaits = await js(`slk.clickWaits(${xy[0]}, ${xy[1]})`);
  // A click on a link acts by the browser opening it: its click event
  // reaches the window, its default not prevented (the test then keeps
  // the browser from opening it).
  await js("(window.__soLink = false, addEventListener('click', (e) => { window.__soLink = !!e.target.closest?.('a[href]') && !e.defaultPrevented; if (window.__soLink) e.preventDefault(); }, { once: true }), 0)");
  page.refusedPress(`still-scrollown (${r.cell}): a click on the mention slk's own scroll brought under the pointer`);
  await ev('mousePressed', xy, { buttons: 1 });
  await sleep(30);
  await ev('mouseReleased', xy);
  await sleep(400);
  const so = await js('window.__so');
  r.sent = h.s.posts.slice(n0).map((p) => p.type).filter((x) => !QUIET.includes(x));
  const refused = so.toasts.slice(t0).includes(SAID);
  const opened = await js('window.__soLink');
  r.out = refused && !r.sent.length && !opened ? 'refused' : (r.sent.length || opened) && !refused ? 'acted' : refused ? 'both' : 'neither';
  return so;
}

async function rest(xy) {
  await ev('mouseMoved', xy, { button: 'none' });
  await sleep(600);
}

const cells = {};
for (const change of Object.keys(changes)) {
  // His wheel's scroll event comes 90 to 250 ms after his wheel's here:
  // 100 ms after his wheel is before his scroll.
  for (const [how, ms] of [['at-end', [100, 300, 600, 900]], ['scrolls', [300, 600, 900]], ['up', change === 'clamp' ? [300] : []]].flatMap(([how, delays]) => delays.map((ms) => [how, ms]))) {
    cells[`wheel-${how}-${change}-${ms}`] = async (r) => {
      const [, c1] = await fresh(change);
      await rest(c1);
      const top0 = await js("document.querySelector('#chan-stream').scrollTop");
      if (how === 'scrolls') {
        // His wheel scrolls the stream up, then back down to its bottom.
        await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c1[0], y: c1[1], deltaX: 0, deltaY: -240, pointerType: 'mouse' });
        if (!(await untilFast(`document.querySelector('#chan-stream').scrollTop < ${top0}`, 2000))) throw missed('his wheel did not scroll the stream up');
        await sleep(300);
      }
      await reset();
      await js(answerAfterWheel(ms));
      // His wheel tick at the stream's bottom scrolls nothing; his wheel
      // from up there scrolls it back to its bottom; up scrolls it off it.
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c1[0], y: c1[1], deltaX: 0, deltaY: { scrolls: 2000, up: -10, 'at-end': 120 }[how], pointerType: 'mouse' });
      changes[change](true);
      if (!(await untilFast('window.__soAnswer.released !== null', ms + 3000))) throw missed("the page's timer did not let slk's answer through");
      if (!(await untilFast(near(c1), 3000))) throw missed('the mention did not come under the pointer');
      if (!(await untilFast('window.__soAnswer.scrolls.some(([t]) => t >= window.__soAnswer.released)', 3000))) throw missed('no scroll event came after the answer');
      // Whether this is the moment the cell is for, on the page's clock,
      // from readings taken before the click. Its two ends: slk's scroll
      // after his wheel, and after his scroll's last event; and slk's
      // scroll inside the second his wheel once made his (page.js now:
      // hisScrollMs, of that scroller and that way).
      const a = await js('window.__soAnswer');
      if (a.wheel == null) throw missed('his wheel did not reach the page');
      const his = a.scrolls.filter(([t]) => t < a.released);
      const [s] = a.scrolls.find(([t]) => t >= a.released);
      r.scrollAfterWheel = Math.round(s - a.wheel);
      // null: slk's answer came after the page's timer, and went through
      // as it came.
      r.answeredAfterWheel = a.answered.length ? Math.round(a.answered[0] - a.wheel) : null;
      r.releasedAfterWheel = Math.round(a.released - a.wheel);
      r.hisScrolls = his.length;
      r.hisScrollEnd = his.length ? Math.round(his.at(-1)[0] - a.wheel) : null;
      if (how === 'at-end' ? his.length : !his.length || (his.at(-1)[1] >= top0) !== (how === 'scrolls')) throw missed(`his scroll had not ended when slk's answer went through: ${JSON.stringify({ top0, his })}`);
      if (r.scrollAfterWheel >= (how === 'up' ? 500 : 1000)) throw missed(`slk's scroll came ${r.scrollAfterWheel} ms after the wheel`);
      const so = await clickAt(c1, s + 150, r);
      const [down] = so.downs;
      if (down == null) throw new Error(`his press did not reach the page: ${JSON.stringify(so.downs)}`);
      r.pressAfterScroll = Math.round(down - s);
    };
  }
}
// wheel-scrolls-note-first-moves-later: his wheel from up the stream back
// to its bottom, with slk's answer (the note under the channel box)
// already in and applied in that wheel's event, the earliest the page
// can: slk's change lands after his wheel's event and before his scroll
// is taken in. The order alone refuses nothing: the measure in his
// scroll's frame finds the mention where his scroll moved it. The note
// scrolls the stream 31 px more as its box gets shorter, 1 to about 100
// ms after his scroll's event, and that move is dated after his scroll's
// event, or found at his press (its box off its record) when no measure
// came yet: a click 150 ms after the last scroll event, on the mention
// now under his pointer, does nothing and says why.
{
  const change = 'note';
  cells['wheel-scrolls-note-first-moves-later'] = async (r) => {
    const [, c1] = await fresh(change);
    await rest(c1);
    const top0 = await js("document.querySelector('#chan-stream').scrollTop");
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c1[0], y: c1[1], deltaX: 0, deltaY: -240, pointerType: 'mouse' });
    if (!(await untilFast(`document.querySelector('#chan-stream').scrollTop < ${top0}`, 2000))) throw missed('his wheel did not scroll the stream up');
    await sleep(300);
    await reset();
    await js(answerAfterWheel(null));
    changes[change](true);
    if (!(await untilFast('window.__soAnswer.answered.length > 0', 3000))) throw missed("slk's answer did not come before his wheel");
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c1[0], y: c1[1], deltaX: 0, deltaY: 2000, pointerType: 'mouse' });
    if (!(await untilFast('window.__soAnswer.applied !== null', 3000))) throw missed("slk's answer was not applied");
    if (!(await untilFast(near(c1), 3000))) throw missed('the mention did not come under the pointer');
    if (!(await untilFast('window.__soAnswer.scrolls.length > 0', 3000))) throw missed('no scroll event came');
    await sleep(50);
    // The order, on the page's clock: his wheel's event, then slk's apply
    // with the stream still where his wheel found it (his scroll not taken
    // in yet), then the first scroll event. Where the apply left the
    // stream says whether slk's change scrolled it.
    const a = await js('window.__soAnswer');
    const [t, before, after] = a.applied;
    // released: when his wheel's event reached the page's listener.
    r.releasedAfterWheel = Math.round(a.released - a.wheel);
    r.appliedAfterWheel = Math.round(t - a.wheel);
    r.firstScrollAfterWheel = Math.round(a.scrolls[0][0] - a.wheel);
    r.stream = { top0, atWheel: a.topAtWheel, beforeApply: before, afterApply: after, scrolls: a.scrolls.map(([x, top]) => [Math.round(x - a.wheel), top]) };
    r.slkScrolled = after !== before;
    if (!(a.wheel <= t && t < a.scrolls[0][0])) throw missed(`slk's apply did not come between his wheel's event and the first scroll event: ${JSON.stringify(r)}`);
    if (!(a.topAtWheel < top0 && before === a.topAtWheel)) throw missed(`his scroll was taken in before slk's apply: ${JSON.stringify(r.stream)}`);
    const s = a.scrolls.at(-1)[0];
    const so = await clickAt(c1, s + 150, r);
    const [down] = so.downs;
    if (down == null) throw new Error(`his press did not reach the page: ${JSON.stringify(so.downs)}`);
    r.pressAfterScroll = Math.round(down - s);
    // The move found after his scroll: the mention's record dated after
    // his scroll's event, or its box off its record at the press. Its
    // date is its stamp, when the move showed; one still pending at the
    // press ("Infinity") shows after the press, so after his scroll too.
    r.movedAfterHisScroll = !!r.rec && (r.rec.moved === 'Infinity' || r.rec.moved > a.scrolls[0][0] || r.rec.off !== 0);
  };
}
// inAct: slk's change while his acts of one kind come one after another
// (each lasts its backstop, 100 ms), so one is open when the scroll's
// event reaches the page; then a click 150 ms after it.
async function inAct(r, kind, step) {
  const [, c1] = await fresh('note');
  await rest(c1);
  await reset();
  let going = true;
  const acts = (async () => {
    for (let i = 0; going; i++) {
      await step(c1, i);
      await sleep(15);
    }
  })();
  changes.note(true);
  const came = (await untilFast(near(c1), 3000)) && (await untilFast('window.__so.scrolls.length > 0', 3000));
  going = false;
  await acts;
  if (!came) throw missed('the mention did not come under the pointer, or no scroll event came');
  const so0 = await js('window.__so');
  r.actAtScroll = so0.scrolls[0][1];
  r.actAtKeep = so0.keeps[0]?.[1];
  if (r.actAtScroll !== kind) throw missed(`slk's scroll came outside his ${kind} act: ${JSON.stringify(so0.scrolls[0])}`);
  await clickAt(c1, so0.scrolls[0][0] + 150, r);
}
// His pointer, moving by a pixel to and fro on the place.
cells.hover = (r) => inAct(r, 'hover', (c1, i) => ev('mouseMoved', [c1[0] + (i % 2), c1[1]], { button: 'none' }));
// His Escape, with nothing open.
cells.key = (r) => inAct(r, 'key', async () => {
  await key('keyDown', 'Escape', 'Escape');
  await key('keyUp', 'Escape', 'Escape');
});
cells.held = async (r) => {
  const [, c1] = await fresh('note');
  await rest(c1);
  if (await js(`!!slk.acting(document.elementFromPoint(${c1[0]}, ${c1[1]}))`)) throw new Error('the place the mention comes to is a control before');
  await reset();
  page.refusedPress('still-scrollown (held): his press on the text the mention then comes over');
  await ev('mousePressed', c1, { buttons: 1 });
  await sleep(50);
  changes.note(true);
  if (!(await untilFast(near(c1), 3000))) throw missed('the mention did not come under the pointer');
  if (!(await untilFast('window.__so.scrolls.length > 0', 3000))) throw missed('no scroll event came');
  const so0 = await js('window.__so');
  const s = so0.scrolls[0][0];
  r.actAtScroll = so0.scrolls[0][1];
  r.scrollAfterDown = Math.round(s - so0.downs[0]);
  await ev('mouseReleased', c1);
  if (!(so0.downs[0] < s)) throw missed('the scroll came before his press');
  // 6 px over, so it is no second click of the held press (4 px).
  await clickAt([c1[0] + 6, c1[1]], s + 150, r);
};

// His own scrolls still bring a control under his pointer to be clicked:
// the channel scrolled up, his pointer resting where the mention shows at
// the bottom, then his scroll to the bottom, and a click 150 ms after its
// scroll event acts.
async function his(r, scroll, wait = 150) {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(400);
  const c0 = await js(centre);
  await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight - s.clientHeight - 120; })()");
  await sleep(400);
  if (await js(near(c0))) throw new Error('the mention did not leave the place');
  await rest(c0);
  if (await js(`!!slk.acting(document.elementFromPoint(${c0[0]}, ${c0[1]}))`)) throw new Error('the place the mention comes to is a control before');
  await reset();
  const so0 = await scroll(c0);
  if (!(await untilFast(near(c0), 3000))) throw missed('the mention did not come under the pointer');
  if (!(await untilFast('window.__so.scrolls.length > 0', 3000))) throw missed('no scroll event came');
  const so = await js('window.__so');
  const s = so.scrolls[so.scrolls.length - 1][0];
  r.scrolls = so.scrolls.length;
  r.keeps = so.keeps.length;
  Object.assign(r, so0 || {});
  return clickAt(c0, s + wait, r);
}
// His End, with the stream the keyboard scrolls: the browser's own scroll.
cells['his-key'] = (r) => his(r, async () => {
  await js("(() => { const s = document.querySelector('#chan-stream'); s.tabIndex = -1; s.focus({ preventScroll: true }); return 0; })()");
  await sleep(300);
  await reset();
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
});

// The scroll keys. A key makes a scroll his only when its default scrolls
// a pane (page.js, scrollKeyScrolls), and then only that pane's, that way,
// for 500 ms (keyHeard); each cell reads back where the key went.
// his-<key>: his key with the cursor on the channel's stream: the
// browser's own scroll brings the mention under his resting pointer, and
// a click 20 ms after its scroll event acts.
const focusStream = "(() => { const s = document.querySelector('#chan-stream'); s.tabIndex = -1; s.focus({ preventScroll: true }); return document.activeElement === s; })()";
for (const [name, k] of [['end', 'End'], ['pagedown', 'PageDown'], ['space', ' ']]) {
  cells[`his-${name}`] = (r) => his(r, async () => {
    if (!(await js(focusStream))) throw new Error('the stream does not have the cursor');
    await sleep(300);
    await reset();
    await page.key(k);
  }, 20);
}
// his-space-on-link: the cursor on a link of the channel, put there by his
// Tab (a link a script focuses loses the cursor), and his Space: a link
// takes only Enter, so the browser scrolls the channel.
cells['his-space-on-link'] = (r) => his(r, async () => {
  const id = await js(`(() => {
    const s = document.querySelector('#chan-stream').getBoundingClientRect();
    const ms = [...document.querySelectorAll('#chan-stream article.msg')].filter((m) => { const a = m.querySelector('.body a[href]'); if (!a) return false; const b = a.getBoundingClientRect(); return b.top > s.top && b.bottom < s.bottom; });
    const m = ms.at(-1);
    if (!m) return null;
    m.tabIndex = -1;
    m.focus({ preventScroll: true });
    return m.id;
  })()`);
  if (!id) throw new Error('no message in view has a link');
  const top = await js("document.querySelector('#chan-stream').scrollTop");
  let on = null;
  for (let i = 0; i < 8 && !on; i++) {
    await page.key('Tab');
    on = await js(`(() => { const a = document.activeElement; return a?.matches('a[href]') && a.closest('#chan-stream') ? a.href : null; })()`);
  }
  if (!on) throw new Error(`his Tab did not put the cursor on a link of ${id}`);
  if ((await js("document.querySelector('#chan-stream').scrollTop")) !== top) throw new Error('his Tab scrolled the stream');
  await sleep(300);
  await reset();
  await page.key(' ');
  return { link: on };
}, 20);
// his-pagedown-on-button: the cursor on a button in a message of the
// channel, put there by his Tab, and his PageDown: a button takes only
// Space and Enter, so the browser scrolls the channel.
cells['his-pagedown-on-button'] = (r) => his(r, async () => {
  const id = await js(`(() => {
    const s = document.querySelector('#chan-stream').getBoundingClientRect();
    const inView = (el) => { const b = el.getBoundingClientRect(); return b.top > s.top && b.bottom < s.bottom; };
    const m = [...document.querySelectorAll('#chan-stream article.msg')].filter((a) => inView(a) && [...a.querySelectorAll('button')].some((b) => !b.matches('.mention') && inView(b))).at(-1);
    if (!m) return null;
    m.tabIndex = -1;
    m.focus({ preventScroll: true });
    return m.id;
  })()`);
  if (!id) throw new Error('no message in view has a button');
  const top = await js("document.querySelector('#chan-stream').scrollTop");
  let on = null;
  for (let i = 0; i < 10 && !on; i++) {
    await page.key('Tab');
    on = await js("(() => { const a = document.activeElement; return a?.localName === 'button' && !a.matches('.mention') && a.closest('#chan-stream') ? a.className || a.textContent : null; })()");
  }
  if (!on) throw new Error(`his Tab did not put the cursor on a button of ${id}`);
  if ((await js("document.querySelector('#chan-stream').scrollTop")) !== top) throw new Error('his Tab scrolled the stream');
  await sleep(300);
  await reset();
  await page.key('PageDown');
  return { button: on };
}, 20);

// <key>-in-box: his key goes into the thread's message box (the box's
// text, caret or selection changes: read back before the scroll); 300 ms
// later a scroll the page did not make (a script's, as the browser's
// own) brings the mention under his resting pointer: the key scrolled no
// pane, so the scroll is not his, and a click at once does nothing and
// says why. Every scroll key, the arrows, and four held with a modifier.
// Long enough that the box scrolls its own text: on a Mac PageUp,
// PageDown, Home and End there scroll the text and leave the caret.
const BOX = Array.from({ length: 24 }, (_, i) => `line ${i + 1} of the reply`).join('\n');
const CARET = BOX.indexOf('line 12') + 4;
const inBox = {
  pageup: ['PageUp'], pagedown: ['PageDown'], home: ['Home'], end: ['End'], space: [' '],
  up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
  'shift-down': ['ArrowDown', { shift: true }], 'cmd-down': ['ArrowDown', { meta: true }], 'alt-up': ['ArrowUp', { alt: true }], 'shift-space': [' ', { shift: true }],
};
// The cursor goes where the key is pressed by his own press or Tab (prep,
// before his pointer comes to rest): a control a script focuses holds his
// keys (the page's hold).
async function notHis(r, put, { prep, settle = 300 } = {}) {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(400);
  const c0 = await js(centre);
  await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight - s.clientHeight - 120; })()");
  await sleep(400);
  if (await js(near(c0))) throw new Error('the mention did not leave the place');
  if (prep) await prep();
  await rest(c0);
  await reset();
  r.reached = await put();
  if (!r.reached) throw new Error(`the key did not reach its target: ${JSON.stringify(r)}`);
  await sleep(settle);
  await js('(window.__so.scrolls.length = 0, 0)');
  await js(scrollDown);
  if (!(await untilFast(near(c0), 3000))) throw missed('the mention did not come under the pointer');
  if (!(await untilFast('window.__so.scrolls.length > 0', 3000))) throw missed('no scroll event came');
  const s = await js('window.__so.scrolls.at(-1)[0]');
  return clickAt(c0, s + 20, r);
}
const boxState = "(() => { const b = document.getElementById('box'); return [document.activeElement === b, b.value, b.selectionStart, b.selectionEnd, b.scrollTop]; })()";
for (const [name, [k, mods = {}]] of Object.entries(inBox)) {
  cells[`${name}-in-box`] = (r) => notHis(r, async () => {
    await js(`(() => { const b = document.getElementById('box'); b.value = ${JSON.stringify(BOX)}; b.setSelectionRange(${CARET}, ${CARET}); b.scrollTop = (b.scrollHeight - b.clientHeight) / 2; return 0; })()`);
    await sleep(100);
    const was = await js(boxState);
    if (!was[0]) throw new Error('the box does not have the cursor');
    if (!was[4]) throw new Error('the box does not scroll its text');
    await page.key(k, mods);
    // The keydown went to the box and the box kept the cursor; what the
    // key did there (its text, caret or own scroll, which the browser may
    // animate) is noted.
    r.key = await js(lastKey);
    await untilFast(`JSON.stringify(${boxState}) !== ${JSON.stringify(JSON.stringify(was))}`, 300);
    const now = await js(boxState);
    r.box = { was: was.slice(1), now: now.slice(1) };
    return now[0] && r.key?.key === k && r.key.target.startsWith('box');
  }, { prep: () => page.click('#box') });
}
// space-on-star: his Space on the channel header's star, the cursor put
// on it by his Tab from a press on the header: the button takes it (slk
// is asked to star the channel); no pane scrolls, and the same.
cells['space-on-star'] = (r) => notHis(r, async () => {
  const n = h.s.posts.length;
  await page.key(' ');
  await h.until(() => h.s.posts.slice(n).some((p) => p.type === 'star'), 1000);
  r.key = await js(lastKey);
  return h.s.posts.slice(n).some((p) => p.type === 'star');
}, {
  prep: async () => {
    const at = await js("(() => { const b = document.getElementById('chan-head').getBoundingClientRect(); return [Math.round(b.left + 3), Math.round((b.top + b.bottom) / 2)]; })()");
    await ev('mousePressed', at, { buttons: 1 });
    await ev('mouseReleased', at);
    await sleep(200);
    for (let i = 0; i < 4 && !(await js("document.activeElement?.matches('#chan-head .cmd-star') || false")); i++) await page.key('Tab');
    if (!(await js("document.activeElement?.matches('#chan-head .cmd-star') || false"))) throw new Error(`his Tab did not put the cursor on the star: ${await js('document.activeElement?.className')}`);
  },
});
// space-on-button-in-channel, end-in-field-in-channel: what takes his key
// stands in the pane the script then scrolls, so only that it takes the
// key keeps the scroll from being his. The first is his Space on a button
// of a message, put in for the row (it does nothing of its own), reached
// by his Tab from the message; the second his End in a field
// there that he pressed.
const inChannel = (html) => js(`(() => {
  const s = document.querySelector('#chan-stream').getBoundingClientRect();
  const m = [...document.querySelectorAll('#chan-stream article.msg')].find((a) => a.getBoundingClientRect().top > s.top + 60);
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(html)};
  const el = t.content.firstElementChild;
  Object.assign(el.style, { position: 'absolute', zIndex: 9, right: '40px', top: '4px', width: '120px' });
  m.style.position = 'relative';
  el.id = 'in-channel';
  el.addEventListener('click', () => { window.__inChannel = (window.__inChannel || 0) + 1; });
  m.prepend(el);
  return true;
})()`);
const inChannelHas = "document.activeElement?.id === 'in-channel'";
const inChannelAt = "(() => { const b = document.getElementById('in-channel').getBoundingClientRect(); return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2)]; })()";
cells['space-on-button-in-channel'] = (r) => notHis(r, async () => {
  if (!(await js(inChannelHas))) throw new Error('the button does not have the cursor');
  await js('(window.__inChannel = 0)');
  await page.key(' ');
  r.key = await js(lastKey);
  return (await js('__inChannel')) === 1 && r.key?.key === ' ' && !r.key.prevented;
}, {
  prep: async () => {
    await inChannel('<button type="button">Done</button>');
    await js("(() => { const m = document.getElementById('in-channel').parentElement; m.tabIndex = -1; m.focus({ preventScroll: true }); return 0; })()");
    for (let i = 0; i < 4 && !(await js(inChannelHas)); i++) await page.key('Tab');
  },
});
cells['end-in-field-in-channel'] = (r) => notHis(r, async () => {
  if (!(await js(inChannelHas))) throw new Error('the field does not have the cursor');
  await page.key('End');
  r.key = await js(lastKey);
  return (await js("document.getElementById('in-channel').selectionStart")) === 5 && r.key?.key === 'End' && !r.key.prevented;
}, {
  prep: async () => {
    await inChannel('<input value="crane">');
    await page.click('#in-channel');
    await js("(document.getElementById('in-channel').setSelectionRange(0, 0), 0)");
  },
});
// down-in-jump: his ArrowDown in Jump (Ctrl+P), the cursor in its field:
// Jump takes it (its default prevented, read back), and Escape closes
// Jump; then the same.
cells['down-in-jump'] = (r) => notHis(r, async () => {
  await page.key('p', { ctrl: true });
  if (!(await untilFast("!!document.activeElement?.closest('.jump-panel') && document.activeElement.matches('input')", 2000))) throw new Error('Jump did not open with the cursor in its field');
  await sleep(300);
  await page.key('ArrowDown');
  r.key = await js(lastKey);
  await page.key('Escape');
  if (!(await untilFast("!document.querySelector('.jump-panel')?.checkVisibility()", 2000))) throw new Error('Jump did not close');
  return r.key?.key === 'ArrowDown' && r.key.target.startsWith('input') && r.key.prevented;
});
// <key>-on-pane: his ArrowDown or Shift+Space with the cursor on the
// channel's stream: the page takes the key (its default prevented, read
// back), so nothing scrolls by it; then the same, once the page's own
// move of the selection has settled.
for (const [name, [k, mods]] of Object.entries({ down: ['ArrowDown', {}], 'shift-space': [' ', { shift: true }] })) {
  cells[`${name}-on-pane`] = (r) => notHis(r, async () => {
    if (!(await js(focusStream))) throw new Error('the stream does not have the cursor');
    await sleep(300);
    await page.key(k, mods);
    r.key = await js(lastKey);
    // His ArrowDown is slk's j: it selects the newest message and puts
    // the column at its end (select.js), where the script's scroll that
    // follows would move nothing. He is back above the end first.
    await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight - s.clientHeight - 120; })()");
    return r.key?.key === k && r.key.target.startsWith('chan-stream') && r.key.prevented;
  }, { settle: 500 });
}
// His drag: his button held (on text: the scroll bar is 0 px wide here),
// the stream scrolled meanwhile by none of the page's scripts, as the
// browser scrolls it for a drag of its bar; he lets go and clicks 6 px
// over (no second click of the held press).
cells['his-drag'] = (r) => his(r, async (c0) => {
  page.refusedPress('still-scrollown (his-drag): his press that holds while the stream scrolls');
  await ev('mousePressed', [c0[0], c0[1] + 30], { buttons: 1 });
  await sleep(50);
  await js("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight; return 0; })()");
  if (!(await untilFast('window.__so.scrolls.length > 0', 3000))) throw missed('no scroll event came while held');
  const so = await js('window.__so');
  await ev('mouseReleased', [c0[0], c0[1] + 30]);
  if (!(so.downs[0] < so.scrolls[0][0])) throw missed('the scroll came before his press');
  return { scrollAfterDown: Math.round(so.scrolls[0][0] - so.downs[0]) };
});
// The late order: the stream's scroll and the end of his press with no
// frame awaited between, so the scroll's event comes after that end, in
// the first frame after it. Each cell reads the order from its own
// listeners (the end, his pointerup or his move with no button down, and
// the scroll, each with its time and when it came, and the first frame
// after the end) and misses its moment when it was another.
const LATE = (scrollOnUp) => `(() => {
  // seq: the order things reached the page, which the clock (100 µs
  // here) cannot tell apart inside one frame's update.
  const l = window.__soLate = { ends: [], scrolls: [], away: [], frame: null, frameSeq: null, seq: 0 };
  const s = document.querySelector('#chan-stream');
  let onUp = ${scrollOnUp};
  const end = (e) => {
    if (!e.isTrusted || (e.type === 'mousemove' && e.buttons)) return;
    l.ends.push([e.type, e.timeStamp, performance.now(), l.seq++]);
    // Asked before the page's own listener asks for its frame, so it runs
    // first in that frame.
    requestAnimationFrame(() => { if (l.frame == null) { l.frame = performance.now(); l.frameSeq = l.seq++; } });
    // The scroll made after his pointerup, in its own task, by the test's
    // own script.
    if (onUp && e.type === 'pointerup') {
      onUp = false;
      s.scrollTop = s.scrollHeight;
    }
  };
  addEventListener('pointerup', end, true);
  addEventListener('mousemove', end, true);
  // His window's blur and the page hidden, in the same order.
  addEventListener('blur', (e) => { if (e.isTrusted && e.target === window) l.away.push(['blur', e.timeStamp, l.seq++]); }, true);
  document.addEventListener('visibilitychange', (e) => { if (e.isTrusted && document.hidden) l.away.push(['hidden', e.timeStamp, l.seq++]); }, true);
  s.addEventListener('scroll', (e) => l.scrolls.push([e.timeStamp, performance.now(), l.seq++]));
  return 0;
})()`;
const release = (at) => ev('mouseReleased', at);
const moveNoButton = (at) => ev('mouseMoved', [at[0] + 1, at[1]], { button: 'none', buttons: 0 });
const scrollDown = "(() => { const s = document.querySelector('#chan-stream'); s.scrollTop = s.scrollHeight; return 0; })()";
const ownScrollDown = "(() => { slk.ownScroll(document.querySelector('#chan-stream'), (s) => { s.scrollTop = s.scrollHeight; }); return 0; })()";
// A scroll made before the end, with no frame between it and the end.
// A real hand makes that order by chance (his drag's last step and his
// release in one frame); the test makes it every time, and the hold
// below stands in for nothing the reader does: the page's rule reads
// only the two events' times and their order. The scroll is made at the
// start of an animation callback, after that frame's scroll events went
// out, so its event waits for the next frame; the callback then says so
// (a console line the test waits for, no guessed delay) and holds the
// page's thread HOLD ms, so no next frame starts, and the end the test
// sends on that word is run, queued, before that frame. (An evaluate
// that scrolls and holds at once would also do, but a frame already due
// could then come between the evaluate and the queued end.)
const HOLD = +(process.env.SO_HOLD || 300);
const MADE = 'so-late-made';
const heldFrame = (scroll) => `(() => { requestAnimationFrame(() => { const l = window.__soLate; l.made = [performance.now(), l.seq++]; (${scroll}); console.debug(${JSON.stringify(MADE)}); const until = performance.now() + ${HOLD}; while (performance.now() < until); l.held = performance.now() - l.made[0]; }); return 0; })()`;
// late: his press on text 30 px below where the mention comes; then the
// scroll made before the end of his press (made 'before'), and the end;
// or the end, and the scroll made in his pointerup's own task ('after').
const late = (made, scroll, end) => (r) => his(r, async (c0) => {
  page.refusedPress(`still-scrollown (${r.cell}): his press that holds while the stream scrolls`);
  const at = [c0[0], c0[1] + 30];
  if (end.before) await end.before();
  await js(LATE(made === 'after'));
  await ev('mousePressed', at, { buttons: 1 });
  await sleep(50);
  let signal = null;
  if (made === 'before') {
    const n0 = page.consoleLines.length;
    await js(heldFrame(scroll));
    const t0 = Date.now();
    while (!page.consoleLines.slice(n0).includes(`debug ${MADE}`)) {
      if (Date.now() - t0 > 3000) throw missed('no word from the callback that makes the scroll');
      await new Promise((ok) => setImmediate(ok));
    }
    signal = Date.now() - t0;
    // The word already guarantees the scroll was made; the 5 ms keeps
    // the two stamps apart on a clock that steps in 100 µs. The cell does
    // not rely on it: a tie or a reversed pair is a missed moment below.
    await sleep(5);
  }
  await end(at);
  if (!(await untilFast('window.__soLate.scrolls.length > 0 && window.__soLate.frame != null', 3000))) throw missed('no scroll event, or no frame after the end, came');
  const l = await js('window.__soLate');
  const so = await js('window.__so');
  const [type, endAt, endCame, endSeq] = l.ends[0];
  const [scrollAt, scrollCame, scrollSeq] = l.scrolls[0];
  const order = { end: type, scrollMadeAfterEnd: Math.round(scrollAt - endAt), scrollCameAfterEnd: Math.round(scrollCame - endCame), frameAfterScroll: Math.round(l.frame - scrollCame), inFirstFrame: scrollSeq < l.frameSeq };
  if (made === 'before') {
    if (!l.made) throw missed(`the callback that makes the scroll did not run: ${JSON.stringify(order)}`);
    order.held = Math.round(l.held);
    order.signal = signal;
    // When the end reached the page (its time), after the scroll: inside
    // the hold, or a frame may have come between.
    order.endInHold = Math.round(endAt - l.made[0]);
    if (!(endAt - l.made[0] < l.held)) throw missed(`the end reached the page after the hold: ${JSON.stringify(order)}`);
  }
  if (!(so.downs[0] < scrollAt)) throw missed('the scroll was made before his press');
  if (!(endSeq < scrollSeq)) throw missed(`the scroll's event came before the end of his press: ${JSON.stringify(order)}`);
  // A scroll made before the end, or in his pointerup's own task after
  // it, has its event in the first frame after the end, before that
  // frame's animation callbacks: inside the window his release opens.
  if (made === 'before' ? !(scrollAt < endAt) : !(scrollAt > endAt)) throw missed(`the scroll was not made ${made} the end: ${JSON.stringify(order)}`);
  if (!order.inFirstFrame) throw missed(`the scroll's event came after the first frame after the end: ${JSON.stringify(order)}`);
  if (end.away) {
    // His window's blur between the end and the scroll's event.
    order.away = l.away.map(([what, t, seq]) => [what, Math.round(t - endAt), seq < scrollSeq]);
    const blur = l.away.find((a) => a[0] === 'blur');
    if (!(blur && endSeq < blur[2] && blur[2] < scrollSeq)) throw missed(`his window's blur did not come between the end and the scroll's event: ${JSON.stringify(order)}`);
  }
  return { order };
});
// his-drag-late: his drag's last step and his release in one frame: the
// scroll's event comes after his pointerup, its time before it. His.
cells['his-drag-late'] = late('before', scrollDown, release);
// drag-late-gone: the same, but his press ends by a move with no button
// down (its release never reached the page): no scroll is his after it.
cells['drag-late-gone'] = late('before', scrollDown, moveNoButton);
// drag-late-own: the page's own scroll (slk.ownScroll) while his button
// is down, its event after his pointerup: the page's.
cells['drag-late-own'] = late('before', ownScrollDown, release);
// drag-after-up: a scroll made after his pointerup (in its task), its
// event in the first frame after it, inside the window his release
// opens: not his.
cells['drag-after-up'] = late('after', null, release);
// drag-late-then-gone: his drag's last step and his release, as
// his-drag-late, then his window loses the focus (another tab brought to
// the front, as lib's windowAway does: the trusted blur, then the page
// hidden) before the scroll's event, and comes back: the release the page
// saw, then the blur, then the scroll. He has left the window: the
// scroll is not his.
const tabsAway = { me: null, away: null };
const releaseAway = async (at) => {
  // Sent at once, inside the page's hold: the release, then the other tab
  // to the front.
  await Promise.all([release(at), page.cdp('Target.activateTarget', { targetId: tabsAway.away })]);
  if (!(await untilFast('window.__soLate.away.length > 0', 3000))) throw missed('his window\'s blur did not come');
  await page.cdp('Target.activateTarget', { targetId: tabsAway.me });
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};
releaseAway.away = true;
// The page in front with the focus, before his press.
releaseAway.before = async () => {
  const href = await js('location.href');
  const tabs = await page.tabs();
  tabsAway.me = tabs.find((t) => t.url === href)?.id;
  if (!tabsAway.me) throw new Error('the page\'s own tab is not listed');
  if (!tabsAway.away || !tabs.some((t) => t.id === tabsAway.away)) tabsAway.away = (await page.cdp('Target.createTarget', { url: 'about:blank', background: true })).targetId;
  await page.cdp('Target.activateTarget', { targetId: tabsAway.me });
  if (!(await untilFast('document.hasFocus()', 1000))) throw missed('the page has not the focus to lose');
};
cells['drag-late-then-gone'] = late('before', scrollDown, releaseAway);
const acts = new Set(['his-key', 'his-drag', 'his-drag-late']);
// no-record: a control whose own box is empty (a label the test sets to
// display: contents; slk's CSS draws no such control) holds a child the
// pointer hits. The measure takes no control whose box is empty, so it
// has no record. The test puts it in a message under his resting
// pointer, and he clicks 150 ms after the frame that shows it: with no
// record to judge it by, it came there now, and the click does nothing
// and says why.
cells['no-record'] = async (r) => {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(400);
  const xy = await js("(() => { const b = document.querySelector('#chan-stream').getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]; })()");
  if (await js(`!!slk.acting(document.elementFromPoint(${xy[0]}, ${xy[1]})) || !document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('article.msg')`)) throw new Error('the place is a control, or no message, before');
  await rest(xy);
  await reset();
  const shown = await js(`new Promise((done) => {
    window.__soNR = [];
    const m = document.elementFromPoint(${xy[0]}, ${xy[1]}).closest('article.msg');
    const l = document.createElement('label');
    l.className = 'so-norecord';
    l.style.display = 'contents';
    const s = document.createElement('span');
    s.textContent = 'a word in a box of its own';
    s.style.cssText = 'position: fixed; display: block; left: ${xy[0] - 60}px; top: ${xy[1] - 15}px; width: 120px; height: 30px';
    l.append(s);
    l.addEventListener('click', () => window.__soNR.push(performance.now()));
    m.append(l);
    requestAnimationFrame((t) => done(t));
  })`);
  await sleep(100);
  // The moment this cell is for, from readings before the click: the
  // control has no record, its own box is empty, and its child is under
  // the pointer.
  const seen = await js(`(() => { const l = document.querySelector('label.so-norecord'); const b = l.getBoundingClientRect(); return { record: !!records.get(l), empty: !(b.width > 0 && b.height > 0), under: document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('label') === l }; })()`);
  Object.assign(r, seen);
  if (seen.record) throw missed('the control had a record');
  if (!seen.empty) throw missed("the control's own box is not empty");
  if (!seen.under) throw missed('its child is not under the pointer');
  const wait = shown + 150 - (await js('performance.now()'));
  if (wait < 0) throw missed(`the click came ${Math.round(-wait)} ms late`);
  await sleep(wait);
  const t0 = await js('window.__so.toasts.length');
  page.refusedPress('still-scrollown (no-record): a click on a control the measure has no record of');
  await ev('mousePressed', xy, { buttons: 1 });
  await sleep(30);
  await ev('mouseReleased', xy);
  await sleep(400);
  const clicked = (await js('window.__soNR.length')) > 0;
  const refused = (await js('window.__so.toasts')).slice(t0).includes(SAID);
  r.first = refused && !clicked ? 'refused' : clicked && !refused ? 'acted' : refused ? 'both' : 'neither';
  // The first press made its record: a click once clickWaits says 0 acts.
  const { waited, left } = await page.untilClickActs(xy);
  if (left) throw new Error(`clickWaits never said 0 (${left} ms left)`);
  r.waited = Math.round(waited);
  const n1 = await js('window.__soNR.length');
  const t1 = await js('window.__so.toasts.length');
  await ev('mousePressed', xy, { buttons: 1 });
  await sleep(30);
  await ev('mouseReleased', xy);
  await sleep(400);
  const clicked2 = (await js('window.__soNR.length')) > n1;
  const refused2 = (await js('window.__so.toasts')).slice(t1).includes(SAID);
  r.after = refused2 && !clicked2 ? 'refused' : clicked2 && !refused2 ? 'acted' : refused2 ? 'both' : 'neither';
  r.out = `${r.first}, then ${r.after}`;
};
// His j: the mention's message just below the stream's view, the message
// above it selected; his j selects the mention's message and the page
// scrolls it into view (select, through ownScroll), bringing the mention
// under his resting pointer. That scroll is the page's: a click 150 ms
// after it does nothing and says why, and a click once clickWaits says 0
// acts.
cells['his-j'] = async (r) => {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(400);
  const below = `(() => { const s = document.querySelector('#chan-stream'); const m = document.querySelector('${SEL}').closest('article.msg'); s.scrollTop -= s.getBoundingClientRect().bottom - m.getBoundingClientRect().top + 20; return 0; })()`;
  const above = `select(document.querySelector('${SEL}').closest('article.msg').previousElementSibling)`;
  await page.asReader(below);
  await page.asReader(above);
  await sleep(300);
  if (await js(`(() => { const b = document.querySelector('${SEL}').getBoundingClientRect(); return b.top < document.querySelector('#chan-stream').getBoundingClientRect().bottom; })()`)) throw new Error('the mention shows before j');
  // Where j brings the mention: once, and undone at once, so it is never
  // at rest there.
  const top0 = await js("document.querySelector('#chan-stream').scrollTop");
  await page.asReader(`select(document.querySelector('${SEL}').closest('article.msg'))`);
  const c1 = await js(centre);
  await page.asReader(`(document.querySelector('#chan-stream').scrollTop = ${top0}, ${above}, 0)`);
  if (await js(near(c1))) throw new Error('the mention did not go back below the view');
  await rest(c1);
  if (await js(`!!slk.acting(document.elementFromPoint(${c1[0]}, ${c1[1]}))`)) throw new Error('the place the mention comes to is a control before');
  await reset();
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74, text: 'j', unmodifiedText: 'j' });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74 });
  if (!(await untilFast(near(c1), 3000))) throw missed('the mention did not come under the pointer');
  if (!(await untilFast('window.__so.scrolls.length > 0', 3000))) throw missed('no scroll event came');
  const so = await js('window.__so');
  const s = so.scrolls[0][0];
  r.scrollAfterKey = Math.round(s - so.keys[0]);
  await clickAt(c1, s + 150, r);
  r.first = r.out;
  r.firstWaits = Math.round(r.clickWaits);
  const { waited, left } = await page.untilClickActs(c1);
  if (left) throw new Error(`clickWaits never said 0 (${left} ms left)`);
  r.waited = Math.round(waited);
  await clickAt(c1, (await js('performance.now()')) + 50, r);
  r.after = r.out;
  r.out = r.first === 'refused' && r.after === 'acted' ? 'refused, then acted' : `${r.first}, then ${r.after}`;
};

// selectedAt: the message a click at xy selected, if any.
const selectedAt = (xy) => js(`document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('article.msg')?.classList.contains('sel') || false`);

cells['measure-takes-own'] = async (r) => {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(1200);
  const p = await js("(() => { const b = document.querySelector('#chan-stream').getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2)]; })()");
  await rest(p);
  await reset();
  // In the task of his wheel's scroll event, after the page's listener
  // took it in: the page's own scroll (ownScroll; a script's scroll in
  // his wheel's second is his by the rule) brings the third message,
  // never in view since the reload, under his pointer, and the page
  // measures.
  await js(`(addEventListener('scroll', function on(e) {
    if (e.target.id !== 'chan-stream') return;
    removeEventListener('scroll', on, true);
    const s = e.target;
    const target = s.querySelectorAll('article.msg')[2];
    const his = hisScroll;
    const by = target.getBoundingClientRect().top + 10 - ${p[1]};
    slk.ownScroll(s, (x) => { x.scrollTop += by; });
    const c = pressOn(document.elementFromPoint(${p[0]}, ${p[1]}));
    const had = !!c && records.has(c);
    const m0 = measures;
    let event = false;
    s.addEventListener('scroll', function on2() { event = true; s.removeEventListener('scroll', on2); });
    measure(performance.now());
    window.__soP = { his, had, on: c?.closest('article.msg')?.id || '', measuredBeforeEvent: measures === m0 + 1 && !event, at: performance.now() };
  }, true), window.__soP = null, 0)`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: -100, pointerType: 'mouse' });
  if (!(await untilFast('window.__soP !== null', 3000))) throw missed('his wheel made no scroll event');
  r.moment = await js('window.__soP');
  if (!r.moment.his || r.moment.had || !r.moment.measuredBeforeEvent) throw missed(`not the moment: ${JSON.stringify(r.moment)}`);
  await clickAt(p, r.moment.at + 150, r);
  r.selected = await selectedAt(p);
};


// TRACE wraps measure: at each, the page's time, whether his scroll was
// taken in since the last (hisScroll), whether anything else asked for a
// measure since (changedSince; null on a page without it), what a press
// at xy would land on (its message's id, and its link's text if a link)
// and whether that had a record, and the stream's top; the stream's
// scroll events go in the same list.
const TRACE = (xy) => `(() => {
  const s = document.querySelector('#chan-stream');
  window.__soW = [];
  if (window.__soWOn) return 0;
  window.__soWOn = true;
  const own = measure;
  measure = function (t) {
    const c = pressOn(document.elementFromPoint(${xy[0]}, ${xy[1]}));
    window.__soW.push(['measure', Math.round(performance.now()), hisScroll, typeof changedSince === 'undefined' ? null : changedSince, (c?.closest('article.msg')?.id || '') + (c?.tagName === 'A' ? ' a' : ''), !!c && records.has(c), s.scrollTop]);
    return own(t);
  };
  s.addEventListener('scroll', () => window.__soW.push(['scroll', Math.round(performance.now()), s.scrollTop]));
  return 0;
})()`;

// tall: a new page, the mention's message 60 lines tall and at the top of
// the stream; the message below it (c-6, with a link) out of view, and
// drawn again there by slk's edit (no record: the measures since the
// reload never had it in view). Returns where the link lands under a
// pointer once his wheel has scrolled the stream up `by` px and the
// mention's message is short again: from the short layout, the link's
// place against the mention's message's top.
async function tall(by) {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(600);
  const short = await js(`(() => { const m = document.getElementById('c-5.0').getBoundingClientRect(); const a = document.querySelector('#c-6\\\\.0 .body a').getBoundingClientRect(); return [Math.round((a.left + a.right) / 2), Math.round((a.top + a.bottom) / 2 - m.top)]; })()`);
  state.mentionBelow = Array.from({ length: 60 }, (_, i) => `<p>Retro note ${i + 1}: the kiosk queue at the pier.</p>`).join('');
  h.s.push('channel');
  if (!(await untilFast("document.getElementById('c-5.0').getBoundingClientRect().height > 1200", 3000))) throw new Error("the mention's message did not grow");
  await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop += document.getElementById('c-5.0').getBoundingClientRect().top - s.getBoundingClientRect().top; })()");
  await sleep(600);
  changes.grow(true);
  if (!(await untilFast("document.querySelector('#c-6\\\\.0 .body').textContent.includes('One more line')", 3000))) throw new Error('slk did not draw c-6 again');
  await sleep(600);
  const seen = await js(`(() => { const a = document.querySelector('#c-6\\\\.0 .body a'); return { top: Math.round(a.getBoundingClientRect().top), ih: innerHeight, link: records.has(a), msg: records.has(a.closest('article.msg')) }; })()`);
  if (seen.top <= seen.ih || seen.link || seen.msg) throw new Error(`the link is in view or has a record: ${JSON.stringify(seen)}`);
  const top = await js("document.querySelector('#chan-stream').getBoundingClientRect().top");
  return [short[0], Math.round(top + by + short[1])];
}
function untall() {
  state.mentionBelow = '';
  state.grow = '';
}

// wheel-then-shrink-<ms>: his wheel scrolls the stream 300 px up, his
// pointer on the mention's tall message the whole time (the action bar
// stays on it: nothing asks for a measure); <ms> after the wheel's scroll
// event slk's edit makes that message short again, and the link of the
// message below, never in view, comes up under his pointer with no
// scroll. A click at once does nothing and says why.
for (const ms of [0, 300, 1200, 5000]) {
  cells[`wheel-then-shrink-${ms}`] = async (r) => {
    try {
      const by = 300;
      const p = await tall(by);
      await rest(p);
      await js(TRACE(p));
      await reset();
      const top0 = await js("document.querySelector('#chan-stream').scrollTop");
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: -by, pointerType: 'mouse' });
      if (!(await untilFast("window.__soW.some(([w]) => w === 'scroll')", 2000))) throw missed('his wheel did not scroll the stream');
      if (ms) await sleep(ms);
      const top = await js("document.querySelector('#chan-stream').scrollTop");
      if (top !== top0 - by) throw missed(`his wheel left the stream at ${top}, not ${top0 - by}`);
      state.mentionBelow = '';
      h.s.push('channel');
      if (!(await untilFast(`!!document.elementFromPoint(${p[0]}, ${p[1]})?.closest('#c-6\\\\.0 .body a')`, 3000))) throw missed('the link did not come under the pointer');
      await clickAt(p, (await js('performance.now()')) + 20, r);
      r.selected = await selectedAt(p);
      const w = (r.trace = await js('window.__soW'));
      // The moment, read after the click (the first measure that has the
      // link under the pointer may be the press's own): no record of the
      // link there, and the stream where his wheel left it (no scroll
      // since). Whether his scroll was still taken in there, and the
      // measures between, are the page's (one at the next frame where his
      // scroll's mark ends then).
      const wheelAt = w.findIndex(([x]) => x === 'scroll');
      const k = w.findIndex(([x, , , , on]) => x === 'measure' && on === 'c-6.0 a');
      r.measuresBetween = w.slice(wheelAt + 1, k < 0 ? w.length : k).filter(([x]) => x === 'measure').length;
      r.scrollsAfter = w.slice(wheelAt + 1).filter(([x]) => x === 'scroll').length;
      if (k < 0 || w[k][5] || w[k][6] !== top || r.scrollsAfter) throw missed(`not the moment: ${JSON.stringify({ top, w })}`);
      r.hisScrollAtIt = w[k][2];
      r.measuredAfterWheel = w[k][1] - w[wheelAt][1];
    } finally {
      untall();
    }
  };
}

// wheel-change-same-frame: wheel-then-shrink with the change in the task
// of his wheel's scroll event (ordered by hand: the test takes the tall
// message's lines out there, as slk's edit would): his scroll and the
// change are measured together at the next frame. A click at once does
// nothing and says why.
cells['wheel-change-same-frame'] = async (r) => {
  try {
    const by = 300;
    const p = await tall(by);
    await rest(p);
    await js(TRACE(p));
    await reset();
    const top0 = await js("document.querySelector('#chan-stream').scrollTop");
    await js(`(addEventListener('scroll', function on(e) {
      if (e.target.id !== 'chan-stream') return;
      removeEventListener('scroll', on, true);
      for (const l of document.querySelectorAll('#c-5\\\\.0 .body p')) if (l.textContent.startsWith('Retro note')) l.remove();
      window.__soP = { his: hisScroll, at: performance.now() };
    }, true), window.__soP = null, 0)`);
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: -by, pointerType: 'mouse' });
    if (!(await untilFast('window.__soP !== null', 2000))) throw missed('his wheel made no scroll event');
    r.moment = await js('window.__soP');
    if (!(await untilFast(`!!document.elementFromPoint(${p[0]}, ${p[1]})?.closest('#c-6\\\\.0 .body a')`, 3000))) throw missed('the link did not come under the pointer');
    await clickAt(p, (await js('performance.now()')) + 20, r);
    const w = (r.trace = await js('window.__soW'));
    const k = w.findIndex(([x, , , , on]) => x === 'measure' && on === 'c-6.0 a');
    if (!r.moment.his || k < 0 || w[k][5] || w[k][6] !== top0 - by) throw missed(`not the moment: ${JSON.stringify({ top0, moment: r.moment, w })}`);
    r.atMeasure = { hisScroll: w[k][2], changedSince: w[k][3] };
  } finally {
    untall();
  }
};

// wheel-then-picture-<ms>: a change that reaches no measure. The mention's
// message tall, a link at the head of each line, a picture at its top
// whose bytes have not come (no size yet), the message's top 200 px above
// the window. His wheel scrolls the stream 300 px up, his pointer on the
// message all the while; <ms> later the picture's header comes (its size,
// and no event the page listens for: its load waits for the body) and
// pushes the lines down: a link his wheel brought into view, never
// measured, comes under his pointer. A click at once does nothing and
// says why.
let pictures = 0;
let pictureShift = null; // how far the header moves what lies below the picture
async function pictureSetup(above = 200) {
  const name = `so${++pictures}`;
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true });
  await js(REC);
  await page.asReader(toBottom);
  await sleep(600);
  state.mentionAbove = `<img src="img/png-${name}" alt="">`;
  state.mentionBelow = Array.from({ length: 60 }, (_, i) => `<p><a href="https://notes.example/l${i + 1}">note</a> line ${i + 1} of the retro.</p>`).join('');
  h.s.push('channel');
  if (!(await untilFast("document.getElementById('c-5.0').getBoundingClientRect().height > 1200", 3000))) throw new Error("the mention's message did not grow");
  await page.asReader(`(() => { const s = document.querySelector('#chan-stream'); s.scrollTop += document.getElementById('c-5.0').getBoundingClientRect().top + ${above}; })()`);
  await sleep(600);
  return name;
}
const firstLine = "Math.round(document.querySelector('#c-5\\\\.0 .body p > a').getBoundingClientRect().top)";
for (const ms of [300, 1200]) {
  cells[`wheel-then-picture-${ms}`] = async (r) => {
    try {
      const H = 200;
      if (pictureShift === null) {
        // A dry run: how far the header moves the lines.
        const dry = await pictureSetup();
        const y0 = await js(firstLine);
        if (!pictureHeader(dry, 400, H)) throw new Error('the page did not ask for the picture');
        if (!(await untilFast(`${firstLine} !== ${y0}`, 3000))) throw new Error("the picture's header did not move the lines");
        await sleep(300);
        pictureShift = (await js(firstLine)) - y0;
      }
      r.shift = pictureShift;
      const name = await pictureSetup();
      const W = 300;
      // The link that was W + the shift above the pointer, and above the
      // window (never measured): where the pointer rests.
      const p = await js(`(() => {
        const links = [...document.querySelectorAll('#c-5\\\\.0 .body p > a')];
        const a = links.find((l) => { const b = l.getBoundingClientRect(); return b.bottom < 0 && b.top + ${W} + ${pictureShift} > 300; });
        if (!a) return null;
        const b = a.getBoundingClientRect();
        return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2) + ${W} + ${pictureShift}, a.href];
      })()`);
      if (!p) throw new Error('no link above the window lands in the stream');
      const [x, y, href] = p;
      if (await js(`records.has([...document.querySelectorAll('#c-5\\\\.0 .body p > a')].find((l) => l.href === ${JSON.stringify(href)}))`)) throw new Error('the link has a record');
      await rest([x, y]);
      await js(TRACE([x, y]));
      await reset();
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: -W, pointerType: 'mouse' });
      if (!(await untilFast("window.__soW.some(([w]) => w === 'scroll')", 2000))) throw missed('his wheel did not scroll the stream');
      await sleep(ms);
      const top = await js("document.querySelector('#chan-stream').scrollTop");
      if (!pictureHeader(name, 400, H)) throw new Error('the page did not ask for the picture');
      if (!(await untilFast(`document.elementFromPoint(${x}, ${y})?.closest('a')?.href === ${JSON.stringify(href)}`, 3000))) throw missed('the picture did not bring the link under the pointer');
      await clickAt([x, y], (await js('performance.now()')) + 20, r);
      r.loaded = await js("document.getElementById('c-5.0').querySelector('img').complete");
      const w = (r.trace = await js('window.__soW'));
      const wheelAt = w.findIndex(([k]) => k === 'scroll');
      r.measuresAfterWheel = w.slice(wheelAt + 1).filter(([k]) => k === 'measure').length;
      r.scrollsAfter = w.slice(wheelAt + 1).filter(([k]) => k === 'scroll').length;
      if (r.scrollsAfter || (await js("document.querySelector('#chan-stream').scrollTop")) !== top) throw missed(`the stream scrolled after his wheel: ${JSON.stringify(w)}`);
      // What the press's measure found: the link, no record, his scroll
      // still taken in (on a page whose mark ends at the next frame, it
      // has ended, and a measure came between).
      const k = w.findIndex(([x, , , , on]) => x === 'measure' && on === 'c-5.0 a');
      r.atPress = k < 0 ? null : { hisScroll: w[k][2], changedSince: w[k][3], had: w[k][5] };
    } finally {
      state.mentionAbove = '';
      untall();
    }
  };
}

// wheel-picture-same-frame: wheel-then-picture with the picture's size
// coming in the task of his wheel's scroll event (ordered by hand: a
// style sheet the page adopted gives the picture its height, which no
// event and no change of the DOM says), so his scroll and the picture
// are drawn, and measured, in one frame. A click at once does nothing
// and says why. wheel-far-picture-same-frame: the same with a wheel of
// 600 px and a link that, moved back by his wheel (where the page's
// move-back puts it), lies above the window, so nothing but the stream's
// size stops the click.
const SIZED = "#c-5\\.0 .body img { display: block; width: 400px; height: 184px; }";
const SHEET = "(() => { if (!window.__soSheet) { window.__soSheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, window.__soSheet]; } window.__soSheet.replaceSync(''); return 0; })()";
// The link above the window whose place under the pointer, W + S below,
// is 300 px or more down; linkFar: also its place moved back by his
// wheel, S below it, above the window.
const linkNear = (W, S) => `b.bottom < 0 && b.top + ${W} + ${S} > 300`;
const linkFar = (W, S) => `b.bottom + ${S} < 0 && b.top + ${W} + ${S} > 300`;
let sheetShift = null;
for (const [name, W, at] of [['wheel-picture-same-frame', 300, linkNear], ['wheel-far-picture-same-frame', 600, linkFar]]) cells[name] = async (r) => {
  try {
    if (sheetShift === null) {
      await pictureSetup();
      await js(SHEET);
      const y0 = await js(firstLine);
      await js(`(window.__soSheet.replaceSync(${JSON.stringify(SIZED)}), 0)`);
      if (!(await untilFast(`${firstLine} !== ${y0}`, 3000))) throw new Error('the sheet did not move the lines');
      sheetShift = (await js(firstLine)) - y0;
    }
    r.shift = sheetShift;
    // The message's top W - 100 px above the window: links lie where his
    // wheel brings them under the pointer.
    await pictureSetup(W - 100);
    await js(SHEET);
    const p = await js(`(() => {
      const links = [...document.querySelectorAll('#c-5\\\\.0 .body p > a')];
      const a = links.find((l) => { const b = l.getBoundingClientRect(); return ${at(W, sheetShift)}; });
      if (!a) return null;
      const b = a.getBoundingClientRect();
      return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2) + ${W} + ${sheetShift}, a.href, Math.round(b.bottom + ${sheetShift})];
    })()`);
    if (!p) throw new Error('no link above the window lands in the stream');
    const [x, y, href, back] = p;
    r.backBottom = back;
    if (await js(`records.has([...document.querySelectorAll('#c-5\\\\.0 .body p > a')].find((l) => l.href === ${JSON.stringify(href)}))`)) throw new Error('the link has a record');
    await rest([x, y]);
    await js(TRACE([x, y]));
    await reset();
    const top0 = await js("document.querySelector('#chan-stream').scrollTop");
    await js(`(addEventListener('scroll', function on(e) {
      if (e.target.id !== 'chan-stream') return;
      removeEventListener('scroll', on, true);
      window.__soSheet.replaceSync(${JSON.stringify(SIZED)});
      window.__soP = { his: hisScroll, at: performance.now() };
    }, true), window.__soP = null, 0)`);
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: -W, pointerType: 'mouse' });
    if (!(await untilFast('window.__soP !== null', 2000))) throw missed('his wheel made no scroll event');
    r.moment = await js('window.__soP');
    if (!(await untilFast(`document.elementFromPoint(${x}, ${y})?.closest('a')?.href === ${JSON.stringify(href)}`, 3000))) throw missed('the picture did not bring the link under the pointer');
    await clickAt([x, y], (await js('performance.now()')) + 20, r);
    const w = (r.trace = await js('window.__soW'));
    r.scrollsAfter = w.filter(([k]) => k === 'scroll').length - 1;
    if (!r.moment.his || r.scrollsAfter || (await js("document.querySelector('#chan-stream').scrollTop")) !== top0 - W) throw missed(`not the moment: ${JSON.stringify({ top0, moment: r.moment, w })}`);
    // The first measure after his scroll: the frame's, with the picture.
    const k = w.findIndex(([x0]) => x0 === 'measure');
    r.firstMeasure = k < 0 ? null : { hisScroll: w[k][2], changedSince: w[k][3], on: w[k][4], had: w[k][5] };
  } finally {
    await js("(window.__soSheet?.replaceSync(''), 0)").catch(() => {});
    state.mentionAbove = '';
    untall();
  }
};

// wheel-then-move-300: a change that neither asks for a measure nor
// changes a stream's size, 300 ms after his wheel (ordered by hand: a
// style sheet the page adopted moves the lines down by a transform, which
// no event, no change of the DOM and no size says). A link his wheel
// brought into view, never measured, comes under his pointer. Only the
// end of his scroll's mark at the next frame tells the page that his
// scroll is not all since: a click at once does nothing and says why.
// wheel-far-then-move-300: the same with a wheel of 600 px and a link
// that, moved back by his wheel (where the page's move-back puts it), lies
// above the window, so nothing but that end stops the click.
const MOVED = "#c-5\\.0 .body > p { transform: translateY(184px); }";
for (const [name, W, at] of [['wheel-then-move-300', 300, linkNear], ['wheel-far-then-move-300', 600, linkFar]]) cells[name] = async (r) => {
  try {
    const S = 184;
    await pictureSetup(W - 100);
    await js(SHEET);
    const p = await js(`(() => {
      const links = [...document.querySelectorAll('#c-5\\\\.0 .body p > a')];
      const a = links.find((l) => { const b = l.getBoundingClientRect(); return ${at(W, S)}; });
      if (!a) return null;
      const b = a.getBoundingClientRect();
      return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2) + ${W} + ${S}, a.href, Math.round(b.bottom + ${S})];
    })()`);
    if (!p) throw new Error('no link above the window lands in the stream');
    const [x, y, href, back] = p;
    r.backBottom = back;
    if (await js(`records.has([...document.querySelectorAll('#c-5\\\\.0 .body p > a')].find((l) => l.href === ${JSON.stringify(href)}))`)) throw new Error('the link has a record');
    await rest([x, y]);
    await js(TRACE([x, y]));
    await reset();
    const size = "(() => { const s = document.querySelector('#chan-stream'); return [s.clientHeight, s.firstElementChild.offsetHeight]; })()";
    const size0 = await js(size);
    const top0 = await js("document.querySelector('#chan-stream').scrollTop");
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: -W, pointerType: 'mouse' });
    if (!(await untilFast("window.__soW.some(([w]) => w === 'scroll')", 2000))) throw missed('his wheel did not scroll the stream');
    await sleep(300);
    const top = await js("document.querySelector('#chan-stream').scrollTop");
    if (top !== top0 - W) throw missed(`his wheel left the stream at ${top}, not ${top0 - W}`);
    await js(`(window.__soSheet.replaceSync(${JSON.stringify(MOVED)}), 0)`);
    if (!(await untilFast(`document.elementFromPoint(${x}, ${y})?.closest('a')?.href === ${JSON.stringify(href)}`, 3000))) throw missed('the move did not bring the link under the pointer');
    await clickAt([x, y], (await js('performance.now()')) + 20, r);
    const w = (r.trace = await js('window.__soW'));
    const wheelAt = w.findIndex(([k]) => k === 'scroll');
    r.measuresAfterWheel = w.slice(wheelAt + 1).filter(([k]) => k === 'measure').length;
    r.scrollsAfter = w.slice(wheelAt + 1).filter(([k]) => k === 'scroll').length;
    r.sizeSame = JSON.stringify(await js(size)) === JSON.stringify(size0);
    if (r.scrollsAfter || (await js("document.querySelector('#chan-stream').scrollTop")) !== top || !r.sizeSame) throw missed(`not the moment: ${JSON.stringify({ top, size0, w })}`);
    const k = w.findIndex(([x0, , , , on]) => x0 === 'measure' && on === 'c-5.0 a');
    r.atPress = k < 0 ? null : { hisScroll: w[k][2], changedSince: w[k][3], had: w[k][5] };
  } finally {
    await js("(window.__soSheet?.replaceSync(''), 0)").catch(() => {});
    state.mentionAbove = '';
    untall();
  }
};

// The Drafts view on a new page, its stream at its top: no measure has
// seen it scroll.
const VS = '.vstream';
async function drafts() {
  await page.reload();
  await page.seen();
  await h.reset({ width: 1440, thread: true, view: 'drafts' });
  await js(REC);
  if (!(await untilFast("document.querySelectorAll('.vin .vrow').length >= 20", 3000))) throw new Error('the Drafts view did not open');
  await sleep(600);
}
const VTRACE = `(() => {
  const s = document.querySelector('${VS}');
  window.__soW = [];
  if (window.__soWOn) return 0;
  window.__soWOn = true;
  const own = measure;
  measure = function (t) { window.__soW.push(['measure', Math.round(performance.now()), hisScroll, typeof changedSince === 'undefined' ? null : changedSince, s.scrollTop]); return own(t); };
  s.addEventListener('scroll', () => window.__soW.push(['scroll', Math.round(performance.now()), s.scrollTop]));
  return 0;
})()`;
const deleteOf = (key) => `.vin .vrow[data-key="${key}"] > .vacts button[aria-label="Delete draft"]`;
const under = (xy) => `document.elementFromPoint(${xy[0]}, ${xy[1]})`;

// hover-after-wheel: a control the style sheet shows only on hover (a
// Drafts row's buttons, views.css .vrow:hover > .vacts: in the page all
// along, display: none). His pointer rests where the next row's Delete
// shows once his wheel (60 px) brings that row under it; the browser
// hovers the row, and Delete shows under the pointer with no change of
// the DOM. Nothing he could see came there by his scroll: a click at once
// does nothing and says why.
cells['hover-after-wheel'] = async (r) => {
  try {
    await drafts();
    // His wheel is not his first in the view (first-wheel-*).
    await page.asReader(`(() => { const s = document.querySelector('${VS}'); s.scrollTop = 200; return 0; })()`);
    await sleep(600);
    await js(SHEET);
    // Where the row's Delete shows: read with the bar shown by a sheet.
    const g = await js(`(() => {
      const s = document.querySelector('${VS}').getBoundingClientRect();
      const row = [...document.querySelectorAll('.vin .vrow')].find((x) => x.getBoundingClientRect().top > s.top + 250);
      if (!row) return null;
      window.__soSheet.replaceSync('.vin .vrow[data-key="' + row.dataset.key + '"] > .vacts { display: flex; }');
      const b = document.querySelector('.vin .vrow[data-key="' + row.dataset.key + '"] > .vacts button[aria-label="Delete draft"]')?.getBoundingClientRect();
      window.__soSheet.replaceSync('');
      // A point on Delete inside the row's own box (the bar overhangs the
      // row's top, and only the row's box makes the browser hover it).
      const top = Math.max(b.top, row.getBoundingClientRect().top) + 4;
      return b && top < b.bottom - 2 ? [row.dataset.key, Math.round((b.left + b.right) / 2), Math.round(top)] : null;
    })()`);
    if (!g) throw new Error('no row with a Delete button below the top');
    const [key, x, y0] = g;
    const D = 60;
    const p = [x, y0 - D];
    await rest(p);
    if (await js(`${under(p)}?.closest('button') === document.querySelector('${deleteOf(key)}')`)) throw new Error('Delete is under the pointer before');
    r.before = await js(`(() => { const e = ${under(p)}; return e?.closest('button')?.getAttribute('aria-label') || e?.closest('.vrow')?.dataset.key || e?.tagName || null; })()`);
    await js(VTRACE);
    await reset();
    const top0 = await js(`document.querySelector('${VS}').scrollTop`);
    const w0 = await js('performance.now()');
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: D, pointerType: 'mouse' });
    if (!(await untilFast(`${under(p)}?.closest('button') === document.querySelector('${deleteOf(key)}')`, 3000))) throw missed('Delete did not come under the pointer');
    r.shownAfter = Math.round((await js('performance.now()')) - w0);
    const w = await js('window.__soW');
    r.measuresBefore = w.filter(([k]) => k === 'measure').length;
    await clickAt(p, (await js('performance.now()')) + 3, r);
    r.asked = await js(`!!document.querySelector('.vin .vrow[data-key="${key}"]')?.classList.contains('asking')`);
    if (r.out === 'neither' && r.asked) r.out = 'acted';
    r.trace = await js('window.__soW');
    r.scrolled = (await js(`document.querySelector('${VS}').scrollTop`)) - top0;
    if (r.scrolled !== D) throw missed(`his wheel scrolled the view ${r.scrolled} px, not ${D}`);
  } finally {
    await js("(window.__soSheet?.replaceSync(''), 0)").catch(() => {});
  }
};

// hover-same-frame: hover-after-wheel with the row's buttons shown in the
// task of his wheel's scroll event (ordered by hand: a sheet the page
// adopted shows them as :hover would, with no change of the DOM and no
// size), so the frame's measure after his scroll draws Delete while his
// scroll is all the page knows of. Only where Delete stood before his
// scroll tells: moved back by it, Delete is in view, so it did not come
// by scrolling. A click at once does nothing and says why.
cells['hover-same-frame'] = async (r) => {
  try {
    await drafts();
    await page.asReader(`(() => { const s = document.querySelector('${VS}'); s.scrollTop = 200; return 0; })()`);
    await sleep(600);
    await js(SHEET);
    const g = await js(`(() => {
      const s = document.querySelector('${VS}').getBoundingClientRect();
      const row = [...document.querySelectorAll('.vin .vrow')].find((x) => x.getBoundingClientRect().top > s.top + 250);
      if (!row) return null;
      window.__soSheet.replaceSync('.vin .vrow[data-key="' + row.dataset.key + '"] > .vacts { display: flex; }');
      const b = document.querySelector('.vin .vrow[data-key="' + row.dataset.key + '"] > .vacts button[aria-label="Delete draft"]')?.getBoundingClientRect();
      window.__soSheet.replaceSync('');
      // A point on Delete inside the row's own box (the bar overhangs the
      // row's top, and only the row's box makes the browser hover it).
      const top = Math.max(b.top, row.getBoundingClientRect().top) + 4;
      return b && top < b.bottom - 2 ? [row.dataset.key, Math.round((b.left + b.right) / 2), Math.round(top)] : null;
    })()`);
    if (!g) throw new Error('no row with a Delete button below the top');
    const [key, x, y0] = g;
    const D = 60;
    const p = [x, y0 - D];
    await rest(p);
    await js(VTRACE);
    await reset();
    const SHOW = `.vin .vrow[data-key="${key}"] > .vacts { display: flex; }`;
    await js(`(addEventListener('scroll', function on(e) {
      if (!e.target.matches?.('${VS}')) return;
      removeEventListener('scroll', on, true);
      window.__soSheet.replaceSync(${JSON.stringify(SHOW)});
      window.__soP = { his: hisScroll, at: performance.now() };
    }, true), window.__soP = null, 0)`);
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: D, pointerType: 'mouse' });
    if (!(await untilFast('window.__soP !== null', 2000))) throw missed('his wheel made no scroll event');
    r.moment = await js('window.__soP');
    if (!(await untilFast(`${under(p)}?.closest('button') === document.querySelector('${deleteOf(key)}')`, 3000))) throw missed('Delete did not come under the pointer');
    await clickAt(p, (await js('performance.now()')) + 3, r);
    r.asked = await js(`!!document.querySelector('.vin .vrow[data-key="${key}"]')?.classList.contains('asking')`);
    if (r.out === 'neither' && r.asked) r.out = 'acted';
    const w = (r.trace = await js('window.__soW'));
    const k = w.findIndex(([x0]) => x0 === 'measure');
    r.firstMeasure = k < 0 ? null : { hisScroll: w[k][2], changedSince: w[k][3] };
    if (!r.moment.his || !r.firstMeasure?.hisScroll) throw missed(`not the moment: ${JSON.stringify({ moment: r.moment, w })}`);
  } finally {
    await js("(window.__soSheet?.replaceSync(''), 0)").catch(() => {});
  }
};

// pinned-after-wheel: a section of the test's own below the channel
// stream's messages and out of the window, its foot sticky (bottom: 0)
// with a button in it, as the list's foot is (presence.css .me-foot). His
// wheel brings the section's top into view, and the foot shows stuck at
// the stream's bottom under his resting pointer. A sticky box does not
// move with a scroll, so where it stood before says nothing of how it
// came: a click at once does nothing and says why (a cost: slk's own
// sticky boxes, the list's header and foot, are always in view). The
// section is put in at the stream's end, in view, so its button is drawn
// again once the section is out of the window: never in view since.
cells['pinned-after-wheel'] = async (r) => {
  try {
    await page.reload();
    await page.seen();
    await h.reset({ width: 1440, thread: true });
    await js(REC);
    await page.asReader(toBottom);
    await sleep(600);
    const W = 300;
    await js(`(() => {
      const sec = document.createElement('div');
      sec.id = 'so-sec';
      sec.style.cssText = 'height: 600px; display: flex; flex-direction: column; justify-content: space-between';
      // Styled through the element's style object: the page's content
      // policy drops a style attribute written in markup.
      const p = document.createElement('p');
      p.textContent = 'The section of the test.';
      const foot = document.createElement('div');
      foot.style.cssText = 'position: sticky; bottom: 0; z-index: 2; background: #222; padding: 6px';
      foot.innerHTML = '<button type="button" id="so-pin">Pinned</button>';
      sec.append(p, foot);
      document.querySelector('#chan-stream').append(sec);
      return 0;
    })()`);
    await sleep(600);
    r.section = await js("Math.round(document.getElementById('so-sec').getBoundingClientRect().height)");
    if (r.section < 500) throw new Error(`the section is ${r.section} px tall`);
    // The section's top 100 px below the stream's bottom: out of the window.
    await page.asReader(`(() => { const s = document.querySelector('#chan-stream'); s.scrollTop += document.getElementById('so-sec').getBoundingClientRect().top - s.getBoundingClientRect().bottom - 100; return 0; })()`);
    await sleep(600);
    // The button drawn again there.
    await js(`(() => {
      const old = document.getElementById('so-pin');
      const b = old.cloneNode(true);
      window.__soPinned = 0;
      b.addEventListener('click', () => window.__soPinned++);
      old.replaceWith(b);
      return 0;
    })()`);
    await sleep(600);
    const at = await js(`(() => { const s = document.querySelector('#chan-stream').getBoundingClientRect(); const b = document.getElementById('so-pin').getBoundingClientRect(); return { stream: Math.round(s.bottom), pin: [Math.round(b.top), Math.round(b.bottom)], x: Math.round((b.left + b.right) / 2), had: records.has(document.getElementById('so-pin')), vh: innerHeight }; })()`);
    if (at.pin[0] <= at.vh || at.had) throw new Error(`the foot is in view or has a record: ${JSON.stringify(at)}`);
    const xy = [at.x, at.stream - 16];
    await rest(xy);
    await js(TRACE(xy));
    await reset();
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: xy[0], y: xy[1], deltaX: 0, deltaY: W, pointerType: 'mouse' });
    if (!(await untilFast(`${under(xy)}?.closest('button')?.id === 'so-pin'`, 3000))) throw missed(`the foot did not come under the pointer:${JSON.stringify({ xy, at, now: await js(`(() => { const e = ${under(xy)}; const b = document.getElementById('so-pin').getBoundingClientRect(); return [e && e.localName + '#' + e.id + '.' + e.className, Math.round(b.top), Math.round(b.bottom), document.querySelector('#chan-stream').scrollTop]; })()`) })}`);
    await clickAt(xy, (await js('performance.now()')) + 3, r);
    r.clicked = await js('window.__soPinned');
    if (r.out === 'neither' && r.clicked) r.out = 'acted';
    const w = (r.trace = await js('window.__soW'));
    r.scrolls = w.filter(([k]) => k === 'scroll').length;
  } finally {
    await js("(document.getElementById('so-sec')?.remove(), 0)").catch(() => {});
  }
};

// first-wheel-<ms>: his first wheel in a view just opened (the Drafts
// view at its top, never scrolled) brings a row never in view under his
// resting pointer; a click <ms> after the wheel's scroll event acts, and
// one at once acts with clickWaits 0: the row came by his scroll alone.
for (const ms of [450, 0]) {
  cells[`first-wheel-${ms || 'at-once'}`] = async (r) => {
    await drafts();
    const g = await js(`(() => {
      const s = document.querySelector('${VS}').getBoundingClientRect();
      const row = [...document.querySelectorAll('.vin .vrow')].find((x) => x.getBoundingClientRect().top > innerHeight + 10);
      if (!row) return null;
      const b = row.querySelector('.body p').getBoundingClientRect();
      return [row.dataset.key, Math.round(b.left + 20), Math.round((b.top + b.bottom) / 2), Math.round(Math.min(s.bottom, innerHeight))];
    })()`);
    if (!g) throw new Error('no row below the window');
    const [key, x, yb, bottom] = g;
    const p = [x, bottom - 120];
    const D = yb - p[1];
    const row = `document.querySelector('.vin .vrow[data-key="${key}"]')`;
    await rest(p);
    if (await js(`records.has(${row}) || ${row}.getBoundingClientRect().top < innerHeight`)) throw new Error('the row has a record or is in view');
    r.scrollerKnown = await js(`typeof scrollers === 'undefined' ? null : scrollers.has(document.querySelector('${VS}'))`);
    await js(VTRACE);
    await reset();
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: D, pointerType: 'mouse' });
    if (!(await untilFast(`${under(p)}?.closest('.vrow') === ${row}`, 3000))) throw missed('the row did not come under the pointer');
    if (!(await untilFast("window.__soW.some(([k]) => k === 'scroll')", 2000))) throw missed('no scroll event came');
    const s = (await js('window.__soW')).find(([k]) => k === 'scroll')[1];
    await clickAt(p, ms ? s + ms : (await js('performance.now()')) + 3, r);
    const w = (r.trace = await js('window.__soW'));
    r.scrolls = w.filter(([k]) => k === 'scroll').length;
  };
}

// wheel-brings-unseen: the gain. His wheel alone, nothing else changing,
// brings the link of a message never in view under his resting pointer:
// a click at once acts, clickWaits 0.
cells['wheel-brings-unseen'] = async (r) => {
  try {
    const by = 300;
    const p = await tall(by);
    // The stream scrolled (a script's) until the link lies just below the
    // window: never in view, and 400 px of his wheel bring it up.
    await page.asReader("(() => { const s = document.querySelector('#chan-stream'); s.scrollTop += document.querySelector('#c-6\\\\.0 .body a').getBoundingClientRect().top - innerHeight - 30; })()");
    await sleep(600);
    const [a, ih] = await js(`(() => { const a = document.querySelector('#c-6\\\\.0 .body a'); return [!records.has(a) && !records.has(a.closest('article.msg')) ? Math.round((a.getBoundingClientRect().top + a.getBoundingClientRect().bottom) / 2) : null, innerHeight]; })()`);
    if (a == null || a - 8 < ih) throw new Error(`the link is in view (${a}) or has a record`);
    const q = [p[0], a - 400];
    const bottom = await js("document.querySelector('#chan-stream').getBoundingClientRect().bottom");
    if (q[1] > bottom - 20) throw new Error(`the link would come under the pointer at ${q[1]}, below the stream's bottom ${bottom}`);
    await rest(q);
    await js(TRACE(q));
    await reset();
    const m0 = await js('measures');
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: q[0], y: q[1], deltaX: 0, deltaY: 400, pointerType: 'mouse' });
    if (!(await untilFast(`!!document.elementFromPoint(${q[0]}, ${q[1]})?.closest('#c-6\\\\.0 .body a')`, 2000))) throw missed('his wheel did not bring the link under the pointer');
    await sleep(10);
    r.trace = await js('window.__soW');
    r.measuresAfterWheel = (await js('measures')) - m0;
    await clickAt(q, (await js('performance.now()')) + 20, r);
    r.selected = await selectedAt(q);
  } finally {
    untall();
  }
};

// wheel-then-timer: a change a timer of the page's makes. A note shows
// under the message above the mention's (the check says it with the
// page's note), and a timer clears it as a script of the page would
// (notes.delete, redraw). The test runs that timer 395 ms after his
// wheel's scroll event (on a timer of the page's; wheel-timer-same-frame:
// in that event's task, measured with his scroll). The mention's message
// is tall, a link at the head of each line, and his pointer rests on it
// all the while (the action bar stays on it: nothing asks for a
// measure). His wheel (300 px down) leaves one of its links, never in
// view, 2 px under the stream's bottom; the note going brings it up
// under his pointer, with no scroll. A click at once does nothing and
// says why.
const PREV = "[...document.querySelectorAll('#chan-stream article.msg')].find((m) => m.nextElementSibling?.id === 'c-5.0' || m.nextElementSibling?.contains(document.getElementById('c-5.0')))";
const NOTE = `(${PREV}?.querySelector('.main > .note')?.textContent || '')`;
const SAYS = 'A note of the check.';
for (const [name, ms] of [['wheel-then-timer', 395], ['wheel-timer-same-frame', 0]]) {
  cells[name] = async (r) => {
    try {
      const W = 300;
      await page.reload();
      await page.seen();
      await h.reset({ width: 1440, thread: true });
      await js(REC);
      await page.asReader(toBottom);
      await sleep(600);
      if (!(await js(`!!${PREV}`))) throw new Error("no message right above the mention's");
      const off = `(document.getElementById('c-5.0').getBoundingClientRect().top - ${PREV}.getBoundingClientRect().top)`;
      const off0 = await js(off);
      // The note under that message, and what a timer of the page's would
      // clear it with, held for the test to run.
      await page.asReader(`(() => { const el = ${PREV}; slk.focusColumn?.(el.closest('.stream-in')); select(el); document.activeElement?.blur?.(); return 0; })()`);
      await sleep(300);
      await js(`(() => { const id = ${PREV}.id; const n = note(id, 'info', ${JSON.stringify(SAYS)}); window.__soHeld = () => { if (notes.get(id) !== n) return; notes.delete(id); redraw(); }; return 0; })()`);
      if (!(await untilFast(`${NOTE} === ${JSON.stringify(SAYS)}`, 3000))) throw new Error('the note did not show under the message');
      r.note = (await js(off)) - off0;
      if (r.note < 10) throw new Error(`the note moves the mention's message ${r.note} px`);
      // The mention's message tall, a link at each line's head (slk's
      // edit): the links above the window were never in view.
      state.mentionBelow = Array.from({ length: 60 }, (_, i) => `<p><a href="https://notes.example/t${i + 1}">note</a> line ${i + 1} of the retro.</p>`).join('');
      h.s.push('channel');
      if (!(await untilFast("document.getElementById('c-5.0').getBoundingClientRect().height > 1200", 3000))) throw new Error("the mention's message did not grow");
      await sleep(600);
      if ((await js(NOTE)) !== SAYS) throw new Error('the edit took the note');
      // A link 500 px or more into the message and above the window, with
      // no record; then W + 2 px under the stream's bottom (a script's
      // scroll), so the place it comes to lies on the message before his
      // wheel too.
      const href = await js(`(() => {
        const m = document.getElementById('c-5.0').getBoundingClientRect().top;
        const top = document.querySelector('#chan-stream').getBoundingClientRect().top;
        const a = [...document.querySelectorAll('#c-5\\\\.0 .body p > a')].find((l) => l.getBoundingClientRect().top - m > 500 && l.getBoundingClientRect().bottom < top && !records.has(l));
        return a ? a.href : null;
      })()`);
      if (!href) throw new Error('no link of the message lies above the window with no record');
      const A = `[...document.querySelectorAll('#c-5\\\\.0 .body p > a')].find((l) => l.href === ${JSON.stringify(href)})`;
      await page.asReader(`(() => { const s = document.querySelector('#chan-stream'); s.scrollTop += ${A}.getBoundingClientRect().top - s.getBoundingClientRect().bottom - ${W + 2}; return 0; })()`);
      await sleep(600);
      const g = await js(`(() => { const a = ${A}; const b = a.getBoundingClientRect(); const s = document.querySelector('#chan-stream').getBoundingClientRect(); return { x: Math.round((b.left + b.right) / 2), top: b.top, h: b.height, bottom: s.bottom, had: records.has(a) }; })()`);
      if (g.had || Math.round(g.top - g.bottom) !== W + 2) throw new Error(`the link has a record or is not ${W + 2} px under the stream: ${JSON.stringify(g)}`);
      const p = [g.x, Math.round(g.top - W - r.note + g.h / 2)];
      if (p[1] > g.bottom - 4) throw new Error(`the link would come up to ${p[1]}, not inside the stream (bottom ${g.bottom})`);
      if (!(await js(`!!document.elementFromPoint(${p[0]}, ${p[1]})?.closest('#c-5\\\\.0')`))) throw new Error("the place is not on the mention's message before his wheel");
      await rest(p);
      await js(TRACE(p));
      await reset();
      const top0 = await js("document.querySelector('#chan-stream').scrollTop");
      // The page's held timer runs on a timer of the page's, set in the
      // task of his wheel's scroll event (at once when ms is 0).
      await js(`(addEventListener('scroll', function on(e) {
        if (e.target.id !== 'chan-stream') return;
        removeEventListener('scroll', on, true);
        const run = () => { window.__soP.ran = performance.now(); window.__soHeld(); };
        window.__soP = { his: hisScroll, at: performance.now(), ran: null };
        if (${ms}) setTimeout(run, ${ms}); else run();
      }, true), window.__soP = null, 0)`);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: W, pointerType: 'mouse' });
      if (!(await untilFast('window.__soP !== null', 2000))) throw missed('his wheel made no scroll event');
      if (!(await untilFast('window.__soP.ran !== null', 3000))) throw missed("the page's timer did not run");
      r.moment = await js('window.__soP');
      if (!(await untilFast(`document.elementFromPoint(${p[0]}, ${p[1]})?.closest('a')?.href === ${JSON.stringify(href)}`, 3000))) throw missed('the note going did not bring the link under the pointer');
      await clickAt(p, (await js('performance.now()')) + 3, r);
      r.noteGone = !(await js(NOTE));
      const w = (r.trace = await js('window.__soW'));
      r.scrollsAfter = w.filter(([k]) => k === 'scroll').length - 1;
      if (!r.moment.his || r.scrollsAfter || !r.noteGone || (await js("document.querySelector('#chan-stream').scrollTop")) !== top0 + W) throw missed(`not the moment: ${JSON.stringify({ top0, moment: r.moment, w })}`);
      r.ranAfterWheel = Math.round(r.moment.ran - r.moment.at);
      // The measures between his wheel's scroll and the timer's change
      // (on a page whose mark ends at the next frame, one).
      r.measuresBefore = w.filter(([x0, at]) => x0 === 'measure' && at < r.moment.ran).length;
      // The first measure after the change (other links of the message
      // pass under the pointer before it).
      const k = w.findIndex(([x0, at]) => x0 === 'measure' && at >= Math.floor(r.moment.ran));
      r.atMeasure = k < 0 ? null : { hisScroll: w[k][2], changedSince: w[k][3], on: w[k][4], had: w[k][5] };
    } finally {
      untall();
    }
  };
}

const rows = [];
for (const cell of (process.env.SO_CELLS || Object.keys(cells).join(' ')).split(' ')) {
  for (let rep = 1; rep <= REPS; rep++) {
    let r;
    const missedWhy = [];
    for (let tries = 1; tries <= 4; tries++) {
      r = { cell, rep };
      try {
        await cells[cell](r);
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
for (const cell of new Set(rows.map((r) => r.cell))) {
  const of = rows.filter((r) => r.cell === cell);
  if (cell === 'no-record') check("no-record: a control whose own box is empty holds a child that comes under his resting pointer; the measure has no record of it, so it came there now: a click 150 ms after it shows does nothing and says why, and a click once clickWaits says 0 acts", of.every((r) => !r.error && r.out === 'refused, then acted'), of);
  else if (cell === 'his-j') check("his-j: his j selects the message below the view and the page scrolls it in, bringing the mention under his resting pointer; a click 150 ms after that scroll does nothing and says why, and a click once clickWaits says 0 acts", of.every((r) => !r.error && r.out === 'refused, then acted'), of);
  else if (cell === 'drag-after-up') check("drag-after-up: a scroll made after his pointerup, in its task, its event in the first frame after it (inside the window his release opens): not his, so a click 150 ms after it on the mention it brought under his resting pointer does nothing and says why", of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'drag-late-then-gone') check("drag-late-then-gone: his drag's last step before his release, then his window's blur, both before the scroll's event: he has left the window, so the scroll is not his, and a click 150 ms after it on the mention it brought under his resting pointer does nothing and says why", of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'his-drag-late') check("his-drag-late: his drag's last step and his release in one frame, so the scroll's event comes after his pointerup and its time before it: the scroll is his, and a click 150 ms after it on the mention it brought under his resting pointer acts, clickWaits 0", of.every((r) => !r.error && r.out === 'acted' && r.clickWaits === 0), of);
  else if (cell.startsWith('wheel-then-shrink-')) check(`${cell}: his wheel scrolls the stream; ${cell.slice(18)} ms after, slk's edit makes the message under his pointer short, and a link never in view comes up under it with no scroll: a click at once does nothing and says why`, of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'wheel-change-same-frame') check("wheel-change-same-frame: in his wheel's scroll event the tall message under his pointer goes short (by hand, as slk's edit), and a link never in view comes up under it: a click at once does nothing and says why", of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'wheel-far-picture-same-frame') check("wheel-far-picture-same-frame: as wheel-picture-same-frame with a wheel of 600 px, the link moved back by his wheel above the window: a click at once does nothing and says why", of.every((r) => !r.error && r.out === 'refused' && r.backBottom < 0), of);
  else if (cell === 'wheel-far-then-move-300') check("wheel-far-then-move-300: as wheel-then-move-300 with a wheel of 600 px, the link moved back by his wheel above the window: a click at once does nothing and says why", of.every((r) => !r.error && r.out === 'refused' && r.sizeSame && r.backBottom < 0), of);
  else if (cell === 'wheel-then-timer' || cell === 'wheel-timer-same-frame') check(`${cell}: his wheel leaves a link never in view just under the stream's bottom; ${cell === 'wheel-timer-same-frame' ? "in his wheel's scroll event" : '395 ms after'}, a timer of the page's clears a note above, and the link comes up under his resting pointer with no scroll: a click at once does nothing and says why`, of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'wheel-picture-same-frame') check("wheel-picture-same-frame: the picture's size comes in his wheel's scroll event (by hand, no event and no change of the DOM), pushing a link his wheel brought into view, never measured, under his pointer: a click at once does nothing and says why", of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'hover-after-wheel') check("hover-after-wheel: his wheel brings a Drafts row under his resting pointer, the browser hovers it, and the row's Delete (shown by :hover alone, in the page all along) shows under the pointer: a click at once does nothing and says why", of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'hover-same-frame') check("hover-same-frame: in his wheel's scroll event a Drafts row's Delete shows (by hand, as :hover, no DOM change and no size) under his resting pointer; moved back by his scroll it stood in view: a click at once does nothing and says why", of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'pinned-after-wheel') check('pinned-after-wheel: his wheel brings a section into view whose sticky foot, never in view, shows stuck under his resting pointer: a sticky box does not move with a scroll, so a click at once does nothing and says why', of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'first-wheel-450') check('first-wheel-450: his first wheel in a view just opened brings a row never in view under his resting pointer: a click 450 ms after acts', of.every((r) => !r.error && r.out === 'acted'), of);
  else if (cell === 'first-wheel-at-once') check('first-wheel-at-once: his first wheel in a view just opened brings a row never in view under his resting pointer: clickWaits 0 at once, and a click at once acts', of.every((r) => !r.error && r.out === 'acted' && r.clickWaits === 0), of);
  else if (cell === 'wheel-then-move-300') check("wheel-then-move-300: his wheel scrolls the stream; 300 ms after, a move no event, no change of the DOM and no size says (by hand, a transform) brings a link his wheel brought into view, never measured, under his pointer: a click at once does nothing and says why", of.every((r) => !r.error && r.out === 'refused' && r.sizeSame), of);
  else if (cell.startsWith('wheel-then-picture-')) check(`${cell}: his wheel scrolls the stream; ${cell.slice(19)} ms after, a picture's header (no event the page hears) pushes a link his wheel brought into view, never measured, under his pointer: a click at once does nothing and says why`, of.every((r) => !r.error && r.out === 'refused' && r.loaded === false), of);
  else if (cell === 'wheel-brings-unseen') check('wheel-brings-unseen: his wheel alone brings a link never in view under his resting pointer: clickWaits 0 at once, and a click at once is not refused', of.every((r) => !r.error && r.clickWaits === 0 && r.out !== 'refused' && r.out !== 'both'), of);
  else if (['his-end', 'his-pagedown', 'his-space', 'his-space-on-link', 'his-pagedown-on-button'].includes(cell)) check(`${cell}: his scroll key on the channel's stream${{ 'his-space-on-link': ' (Space on a link his Tab put the cursor on)', 'his-pagedown-on-button': ' (PageDown on a button his Tab put the cursor on)' }[cell] || ''} scrolls it and brings the mention under his resting pointer; clickWaits 0 and a click 20 ms after acts`, of.every((r) => !r.error && r.out === 'acted' && r.clickWaits === 0), of);
  else if (/-in-box$|-in-channel$|^space-on-star$|^down-in-jump$|-on-pane$/.test(cell)) check(`${cell}: his key goes where it scrolls no pane (read back); a script's scroll 300 ms later brings the mention under his resting pointer: not his, so a click at once does nothing and says why`, of.every((r) => !r.error && r.out === 'refused'), of);
  else if (cell === 'wheel-scrolls-note-first-moves-later') check(`${cell}: slk's note lands after his wheel's event and before his wheel's scroll is taken in, his scroll brings the mention under his resting pointer, and the note moves it again after (its record dated after his scroll's event, or its box off its record at the press): a click 150 ms after the last scroll event does nothing and says why`, of.every((r) => !r.error && r.out === 'refused' && r.movedAfterHisScroll), of);
  else if (acts.has(cell)) check(`${cell}: his own scroll brings the mention under his resting pointer; a click 150 ms after it acts`, of.every((r) => !r.error && r.out === 'acted'), of);
  else check(`${cell}: slk's own scroll brings the mention under his resting pointer; a click 150 ms after it does nothing and says why`, of.every((r) => !r.error && r.out === 'refused'), of);
}
done();
// page-test: areas=thread
