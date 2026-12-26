// What the reader's everyday gestures make the page restyle, on a
// conversation of 1,000 messages beside an open thread, the pinned
// sidebar drawn: the elements of Chrome's style recalcs
// (UpdateLayoutTree's elementCount, in a devtools.timeline trace) from
// the gesture to two frames after it, for j and k, the pointer onto the
// next message, a letter in the reply box and in the channel's box, a
// reaction arriving, a thread opening beside the conversation, a pinned
// row's state changing, and, in the Claude Code panel (which shows only
// in the thread view), a letter in its box and a line arriving. Each is tried 3 times, and the
// row takes the median.
// A :has() whose subject is the frame (resize.css's
// .frame:has(> #pinned > *) was one) puts the frame in every :has()
// invalidation, and with it every element any :has() rule styles below
// its subject: j restyled about 1,390 of the page's 10,100 elements, a
// reaction 1,640, a letter 510; with the frame's has-pinned class in its
// place each is 108 to 215. The bound, 300, is under a third of the
// smallest of those before. A :has() before the last step of a rule that
// names no class or tag there restyles all below that step at each
// change it could hold for: session.css had one that hid the panel box's
// field (.sp-boxrow:has(.sp-field:disabled) > :not(.sp-boxfoot)), and a
// letter in that box restyled every element of it. That row's bound is
// PANEL_BOUND. A custom property that inherits restyles every element
// below the one it is written on when its value changes: the glide that
// follows a new line (session.js, follow) wrote on the transcript how
// far over its lower edge the lines it holds stand, and the first line
// of a reply, and each one that rests on another px, restyled the whole
// transcript (42,000 elements of a long session's, 94 ms of a frame's
// 16). The row for it is the first line that comes at the end of a
// transcript of LONG blocks, once: only a hold that says something new
// writes. A clip that comes to the transcript, or goes from it, does
// the like to Chrome's painting: before the next frame Chrome goes
// through every box under the clipped element to work out its paint
// again (4 to 7 ms of a frame beside a long session's), and the cut at
// the transcript's top edge (session.js, trimTop) was a clip that came
// with a line to take off and went with none, several times a line. A
// new value of a clip that is there costs none of that, so the
// transcript's stylesheet keeps one there that takes nothing off. The
// row for it counts the boxes Chrome says it went through before its
// frames (its trace's PaintInvalidator::InvalidatePaint()), for lines
// that leave the transcript with a cut and with none.
// Real parts on the stub; invented content.
//
//   node tools/pagetest/gesture-restyle.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, check, sleep, state } from './questions/stub.mjs';
import { fixture, done } from './lib.mjs';

const BOUND = 300;
const PANEL_BOUND = 100;
const LONG = 200;
const THREAD = 'C1/1796290860.000100';
const h = await setup('gesture-restyle');
const { js, page, s } = h;
await h.reset({ width: 1440, thread: true });
state.fillers = 1000;
s.push('channel');
await h.until(() => js(`!!document.getElementById('c-3.999')`), 10000);
await h.frame();
const shown = await js(`({ view: document.getElementById('frame').dataset.view, sidebar: !!document.querySelector('#pinned .pn'), messages: document.querySelectorAll('#channel article.msg').length, thread: !!document.querySelector('#thread .msgs')?.dataset.thread })`);

// restyled is what act makes the page restyle, to two frames after it;
// with walked, also how many boxes Chrome went through to work out
// their paint.
async function restyled(act, walked = false) {
  const events = [];
  let complete;
  const completed = new Promise((res) => (complete = res));
  const stop = page.listen((m) => {
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
    if (m.method === 'Tracing.tracingComplete') complete();
  });
  await page.cdp('Tracing.start', { categories: walked ? 'devtools.timeline,disabled-by-default-blink.invalidation' : 'devtools.timeline', transferMode: 'ReportEvents' });
  await js(`console.timeStamp('gesture-start')`);
  await act();
  await h.frame();
  await h.frame();
  await js(`console.timeStamp('gesture-end')`);
  await page.cdp('Tracing.end');
  await completed;
  stop();
  const at = (name) => events.find((e) => e.name === 'TimeStamp' && e.args?.data?.message === name)?.ts;
  const [a, b] = [at('gesture-start'), at('gesture-end')];
  if (!a || !b) return null;
  const recalcs = events.filter((e) => e.name === 'UpdateLayoutTree' && e.ts >= a && e.ts < b);
  const out = { elements: recalcs.reduce((k, e) => k + (e.args?.elementCount || 0), 0), ms: +(recalcs.reduce((k, e) => k + (e.tdur || e.dur || 0), 0) / 1000).toFixed(2) };
  if (walked) out.walked = events.filter((e) => e.name === 'PaintInvalidator::InvalidatePaint()' && e.ts >= a && e.ts < b).length;
  return out;
}

const rows = [];
async function gesture(name, prep, act, bound = BOUND) {
  const tries = [];
  for (let i = 0; i < 3; i++) {
    await prep?.(i);
    await sleep(1200);
    tries.push(await restyled(() => act(i)));
  }
  const counts = tries.map((t) => t?.elements ?? null);
  const median = counts.includes(null) ? null : [...counts].sort((x, y) => x - y)[1];
  rows.push({ name, bound, median, tries });
}

const center = (id) => js(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return [r.left + 200, r.top + r.height / 2]; })()`);
await gesture('j', async (i) => { if (i === 0) await h.sel('c-3.500'); }, () => page.key('j'));
await gesture('k', null, () => page.key('k'));
await gesture('the pointer onto the next message', async () => {
  await h.sel('c-3.400');
  const [x, y] = await center('c-3.400');
  await page.mouse(x, y, false);
  await sleep(1300);
}, async () => {
  const [x, y] = await center('c-3.401');
  await page.mouse(x, y, false);
});
await gesture('a letter in the reply box', async (i) => { if (i === 0) await page.click('#box'); }, () => page.key('a'));
await gesture("a letter in the channel's box", async (i) => { if (i === 0) await page.click('#col-chan textarea'); }, () => page.key('a'));
await js(`for (const t of document.querySelectorAll('#col-chan textarea, #box')) t.value = ''`);
await h.blur();
await gesture('a reaction arriving', null, async (i) => {
  state.eyes = i % 2 ? '' : 'false';
  s.push('channel');
  await h.until(() => js(`!!document.querySelector('#c-5\\\\.0 .react') === ${i % 2 === 0}`), 5000);
});
await gesture('a thread opening beside the conversation', async () => {
  state.thread = false;
  s.push('head', 'thread', 'box');
  await h.until(() => js(`!document.querySelector('#thread .msgs')?.dataset.thread`), 5000);
}, async () => {
  state.thread = true;
  s.push('head', 'thread', 'box');
  await h.until(() => js(`!!document.querySelector('#thread .msgs')?.dataset.thread`), 5000);
});
const day = fs.readFileSync(fixture('pinned', 'day.html'), 'utf8');
await gesture("a pinned row's state changing", null, async (i) => {
  const want = `Halted ${19 + i} h`;
  state.pinned = day.replace('Halted 18 h', want);
  s.push('pinned');
  await h.until(() => js(`document.getElementById('pinned').textContent.includes(${JSON.stringify(want)})`), 5000);
});
// The panel's frames are the fake claude's turn (session-stream.mjs's),
// moved to this stub's thread.
const turn = (n) => fs.readFileSync(fixture('session', `stream-${String(n).padStart(2, '0')}`, 'session.html'), 'utf8').replaceAll('C12/1796835120.000100', THREAD);
state.session = turn(4);
s.push('session');
await h.caughtUp();
await page.asReader("(slk.pinned.view('thread'), 0)");
const panel = await h.until(() => js(`document.getElementById('frame').classList.contains('session-open')`), 5000);
await gesture("a letter in the Claude Code panel's box", async (i) => { if (i === 0) await page.click('#session-box'); }, () => page.key('a'), PANEL_BOUND);
await js(`document.getElementById('session-box').value = ''`);
await h.blur();
await gesture('a line arriving in the Claude Code panel', null, async (i) => {
  const lines = () => js(`document.getElementById('session').textContent.length`);
  const was = await lines();
  state.session = turn(5 + i);
  s.push('session');
  await h.until(async () => (await lines()) !== was, 5000);
});
// A transcript of LONG blocks before the turn's own, at its end (a draw
// that makes it a view's height taller puts it there in one step), and
// then the first line the transcript follows by a glide: no transcript
// above was taller than the panel, so no hold has said anything yet.
const talkAt = turn(4).indexOf('data-slot="talk">') + 'data-slot="talk">'.length;
const block = (i) => `<div class="sp-text">${`<p>Piece ${i} of an earlier reply, with <code>rows_${i}</code> in it and words enough for a row.</p>`.repeat(5)}</div>`;
const long = turn(4).slice(0, talkAt) + Array.from({ length: LONG }, (_, i) => block(i)).join('') + turn(4).slice(talkAt);
const TALK = "document.querySelector('#session .sp-scroll')";
await js(`(() => {
  const talk = ${TALK};
  window.__holds = +talk.classList.contains('sp-holds');
  new MutationObserver(() => { window.__holds += talk.classList.contains('sp-holds'); }).observe(talk, { attributes: true, attributeFilter: ['class'] });
})()`);
state.session = long;
s.push('session');
await h.caughtUp();
const tall = await h.until(() => js(`(() => { const t = ${TALK}; return t.scrollHeight > 20 * t.clientHeight && t.scrollHeight - t.clientHeight - t.scrollTop <= 4; })()`), 5000);
await sleep(1200);
const longOf = await js(`({ elements: ${TALK}.querySelectorAll('*').length, heldBefore: window.__holds })`);
const firstLine = await restyled(async () => {
  state.session = long.replace('<p class="sp-working">', '<div class="sp-text"><p>A new line of it, with words enough to fill some of a row.</p></div><p class="sp-working">');
  s.push('session');
  await h.until(() => js(`window.__holds > 0`), 5000);
});
longOf.held = await js(`window.__holds`);
// The lines after it, each of another height, so the transcript rests
// with another cut at its top edge after some of them (a line taken off
// whole, or none): what the cut is where each leaves it, whether the
// transcript has a clip there, and how many boxes Chrome went through
// for each.
const cutNow = () => js(`(() => { const clip = getComputedStyle(${TALK}).clipPath, cut = /^inset\\(([\\d.]+)px/.exec(clip); return { cut: cut ? Number(cut[1]) : 0, clip: clip !== 'none' }; })()`);
const shapes = ['<p>A second line of it.</p>', '<h3>A heading</h3><p>And a line under the heading.</p>', '<p>A line that goes on for words enough to fill more than one row of the panel at this width, so that it is two rows tall, or three in a narrow one.</p>', '<pre><code>step(rows)</code></pre><p>And a line under the code.</p>'];
let grown = long.replace('<p class="sp-working">', '<div class="sp-text"><p>A new line of it, with words enough to fill some of a row.</p></div><p class="sp-working">');
const nextLines = [await cutNow()];
for (const shape of shapes) {
  await sleep(1200);
  const heldWas = await js(`window.__holds`);
  grown = grown.replace('<p class="sp-working">', `<div class="sp-text">${shape}</div><p class="sp-working">`);
  const line = await restyled(async () => {
    state.session = grown;
    s.push('session');
    await h.until(() => js(`window.__holds > ${heldWas}`), 5000);
    await h.until(() => js(`!${TALK}.classList.contains('sp-holds')`), 5000);
  }, true);
  nextLines.push({ ...line, ...(await cutNow()) });
}
console.log('INFO what each gesture restyled (median elements; each try elements and ms of the thread)', JSON.stringify({ shown, panel, rows, tall, longOf, firstLine, nextLines }));
check('the conversation holds 1,000 messages beside the thread in the Slack view, with the sidebar drawn, and the Claude Code panel shows in the thread view', shown.view === 'slack' && shown.sidebar && shown.messages > 1000 && shown.thread && panel, { shown, panel });
for (const r of rows) check(`${r.name} restyles fewer than ${r.bound} elements of the page (median of 3)`, r.median !== null && r.median > 0 && r.median < r.bound, r);
check(`the first line arriving at the end of a transcript of ${LONG} blocks in the Claude Code panel, which the transcript follows by a glide that holds its last lines in place, restyles fewer than ${BOUND} elements of the page (the transcript has ${longOf.elements})`, tall && longOf.elements > 7 * BOUND && longOf.heldBefore === 0 && longOf.held > 0 && !!firstLine && firstLine.elements > 0 && firstLine.elements < BOUND, { tall, longOf, firstLine });
check(`each of the ${shapes.length} lines after it, some leaving the transcript with a line taken off at its top edge and some with none, has Chrome go through fewer boxes to work out their paint than the transcript has elements (${longOf.elements}), by its own count: the transcript has a clip at every rest, so a cut is a new value of it and no clip that comes or goes`,
  nextLines.length === shapes.length + 1 && nextLines.some((l) => l.cut === 0) && nextLines.some((l) => l.cut > 0) && nextLines.every((l) => l.clip) && nextLines.slice(1).every((l) => l.walked > 0 && l.walked < longOf.elements), { nextLines, elements: longOf.elements });
// anyAfterHas is the selectors of the list text that style any element
// below or beside one a :has() picks: their last step names no class,
// id, attribute or tag. over is the selectors text is nested in.
const anyAfterHas = (text, over = '') => {
  const found = [];
  let deep = 0;
  let from = 0;
  let last = 0;
  for (let i = 0; i <= text.length; i++) {
    if (!deep && (i === text.length || text[i] === ',')) {
      const named = text.slice(last, i).replace(/:(not|has)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '');
      if (`${over} ${text.slice(from, last)}`.includes(':has(') && !/[.#[&]|^[a-z]|\([a-z]/i.test(named)) found.push(text.slice(from, i).trim());
      from = i + 1;
      last = text[i + 1] === ' ' ? i + 2 : i + 1;
      i = last - 1;
    } else if (text[i] === '(' || text[i] === '[') deep++;
    else if (text[i] === ')' || text[i] === ']') deep--;
    else if (!deep && ' >+~'.includes(text[i])) last = i + 1;
  }
  return found;
};
const styleRules = await js(`(() => {
  const out = [];
  const walk = (rules, over) => { for (const r of rules) { const text = r.selectorText || ''; if (text) out.push([text, over]); if (r.cssRules) walk(r.cssRules, over + ' ' + text); } };
  for (const sheet of document.styleSheets) walk(sheet.cssRules, '');
  return out;
})()`);
const anyHits = styleRules.flatMap(([text, over]) => anyAfterHas(text, over));
check('no rule styles any element below or beside one a :has() picks: such a rule names a class or a tag in its last step', styleRules.length > 1000 && !anyHits.length, { rules: styleRules.length, anyHits });
check('the row above finds such a rule each way it is written, and no other',
  anyAfterHas('.a:has(> .b) + .c:has(.d:disabled) > :not(.e), .a:has(.b) > *, .a:has(.b) ::after').length === 3 && anyAfterHas('& > *', '.a:has(.b)').length === 1
  && !anyAfterHas('.a:has(.b), .a:has(.b)::after, .a:not(:has(> :is(.b, .c)))::after, .a:has(.b) > .c, .a:has(.b) > li:first-child, .a:has(.b) > :is(.c, .d), .a > *').length);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press
