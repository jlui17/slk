// typing-line: the line that says what is happening now ("Claude is
// thinking...", live.js) and the messages are never drawn over each
// other. The line stands on the reply box's top edge, 19 px tall, in the
// room the thread leaves there at its end. With the thread scrolled up
// the messages reach down to the box, and the line covers them with the
// page's ground (live.css): its 19 px look as they do over the empty
// room at the thread's end, pixel for pixel, so no text shows through
// its words. Nothing moves as the line comes and goes, scrolled up or
// at the end, and at the end the last message is whole above it, as
// before. At 1440 and 760. Run on lib.mjs's stub and headless Chrome;
// every person and message is invented.
//
//   node tools/pagetest/typing-line.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc } from './lib.mjs';

const WORDS = 'The van leaves the depot at seven, takes the six bikes for the market first and the two for the school after, and is back before the shop opens, so the stand can go up while the tyres are checked.';
const WHO = ['Nadia Brook', 'Rafa Linde', 'Owen Pike'];
const msg = (i) => `<article class="msg" id="m-${i + 1}.0"><time class="time" title="Today at 9:${10 + i} AM">9:${10 + i}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${WHO[i % 3]}</span></div><div class="body"><p>Note ${i + 1}. ${WORDS}</p></div></div></article>`;
const N = 24;
let live = '';
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #market"><span class="where">#market</span><span class="chan">Thread from Nadia Brook</span><span class="count">23 replies</span></div>',
  thread: () => `<div class="msgs" data-team="T1" data-thread="C1/1.0"><div class="day" id="d-1.0">Today</div>${Array.from({ length: N }, (_, i) => msg(i)).join('')}</div>`,
  box: () => '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-blocked="" data-also="Also send to #market"></div>',
  outcomes: () => '<div></div>',
  live: () => `<div class="live"><p data-place="T1 C1/1.0">${esc(live)}</p></div>`,
};
const slk = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts) });

const tab = await browser({ width: 1440, height: 900 });
const { js, key } = tab;
// still waits until the stream's scroll and size are the same over six
// frames, at most 1.5 s.
const still = () => js(`new Promise((ok) => {
  const s = document.getElementById('stream');
  const at = () => s.scrollTop + ' ' + s.scrollHeight + ' ' + s.clientHeight;
  const end = performance.now() + 1500;
  let last = at();
  let same = 0;
  const step = () => {
    const now = at();
    same = now === last ? same + 1 : 0;
    last = now;
    if (same >= 6 || performance.now() > end) ok(0);
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})`);
const settle = async () => {
  await sleep(150);
  await still();
};
const wheel = async (dy) => {
  const [x, y] = await js(`(() => { const r = document.getElementById('stream').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 3)]; })()`);
  await tab.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', pointerType: 'mouse' });
  await tab.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy, pointerType: 'mouse' });
  await settle();
};
// says shows the line with text (none: no line), as one commit of slk's.
const says = async (text) => {
  live = text;
  slk.push('live');
  await tab.seen();
  await settle();
};
// at reads the thread's column: whether the line shows and where it
// stands against the reply box's top edge; the selected message and its
// top against the stream's; how far the stream is from its end; and the
// last message's top, and how far its bottom is above the line's place,
// the 19 px above the box.
const at = () => js(`(() => {
  const round = (v) => Math.round(v * 10) / 10;
  const s = document.getElementById('stream');
  const sr = s.getBoundingClientRect();
  const dock = s.parentElement.querySelector(':scope > .dock');
  const d = dock.getBoundingClientRect();
  const line = dock.querySelector(':scope > .live-line');
  const shown = !line.hidden && line.getClientRects().length > 0;
  const lr = shown ? line.getBoundingClientRect() : null;
  const sel = s.querySelector('article.msg.sel');
  const last = [...s.querySelectorAll('article.msg')].at(-1).getBoundingClientRect();
  return {
    shown, words: shown ? line.textContent : '', lineTop: lr ? round(lr.top - d.top) : null, lineBottom: lr ? round(lr.bottom - d.top) : null,
    sel: sel?.id || '', selTop: sel ? round(sel.getBoundingClientRect().top - sr.top) : null,
    gap: round(s.scrollHeight - s.scrollTop - s.clientHeight), lastTop: round(last.top - sr.top), lastAbove: round(d.top - 19 - last.bottom),
  };
})()`);
// drawn is what the page draws in the line's place, between the reply
// box's sides: a picture of those 19 px, to compare with another.
const drawn = async () => {
  const clip = await js(`(() => {
    const dock = document.getElementById('stream').parentElement.querySelector(':scope > .dock');
    const b = dock.querySelector('.box').getBoundingClientRect();
    return { x: Math.ceil(b.left), y: Math.round(dock.getBoundingClientRect().top) - 19, width: Math.floor(b.width) - 1, height: 19, scale: 1 };
  })()`);
  return (await tab.cdp('Page.captureScreenshot', { format: 'png', clip })).data;
};
const same = (a, b) => a !== null && b !== null && Math.abs(a - b) < 0.5;
const stands = (a) => a.shown && a.words === 'Claude is thinking...' && same(a.lineTop, -19) && same(a.lineBottom, 0);

await tab.open(slk.url);
await tab.seen();

for (const w of [1440, 760]) {
  await tab.size(w, 900);
  await says('');
  // The keyboard in the thread, at its end: the room under the last
  // message, empty and with the line in it.
  await tab.click('#m-20\\.0 .body p');
  await key('G');
  await settle();
  const end = await at();
  const room = await drawn();
  await says('Claude is thinking...');
  let a = await at();
  const alone = await drawn();
  console.log(`${w}: at the end: without the line ${JSON.stringify(end)}, with it ${JSON.stringify(a)}`);
  check(`${w}: at the thread's end the line comes into the room under the last message, on the box's top edge, 19 px tall: the message stays where it is, 9 px above the line`, end.gap < 1 && stands(a) && a.gap < 1 && same(a.lastTop, end.lastTop) && same(a.lastAbove, 9) && alone !== room, { before: end, after: a, drawn: alone !== room });
  await tab.shot(`typing-line-${w}-at-end.png`);
  await says('');

  // 400 px up, and he selects a message he reads: the first one wholly
  // in view.
  await wheel(-400);
  const reads = await js(`(() => { const s = document.getElementById('stream'); const r = s.getBoundingClientRect(); return [...s.querySelectorAll('article.msg')].find((m) => m.getBoundingClientRect().top >= r.top + 20)?.id || ''; })()`);
  await tab.click(`#${reads.replace('.', '\\.')} .body p`);
  await settle();
  const up = await at();
  const under = await drawn();
  check(`${w}: scrolled up with no typing line, a message he reads selected: the messages reach down to the reply box, drawn in the 19 px above it`, !up.shown && up.gap > 300 && up.sel === reads && under !== room, { ...up, drawn: under !== room });

  await says('Claude is thinking...');
  a = await at();
  const over = await drawn();
  console.log(`${w}: scrolled up, the typing line: ${JSON.stringify(a)}`);
  check(`${w}: scrolled up, the typing line shows on the box's top edge: its 19 px are drawn as they are over the empty room at the thread's end, no message showing through`, stands(a) && over === alone, { ...a, same: over === alone });
  check(`${w}: ... and nothing moved as it came: the message he selected is where it was, the thread as far from its end`, a.sel === reads && same(a.selTop, up.selTop) && same(a.gap, up.gap), { before: up, after: a });
  await tab.shot(`typing-line-${w}-scrolled-up.png`);

  await says('');
  a = await at();
  check(`${w}: the line gone: nothing moved, and the messages are drawn down to the box again`, !a.shown && a.sel === reads && same(a.selTop, up.selTop) && same(a.gap, up.gap) && (await drawn()) === under, { before: up, after: a });
}

const errors = tab.scriptErrors();
check('no script errors', errors.length === 0, errors);
await done();
// page-test: areas=thread
