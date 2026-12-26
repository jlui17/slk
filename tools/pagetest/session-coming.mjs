// A reply in the Claude Code panel as claude writes it (session.js,
// grow; internal/gui/sessionpanel.go, data-coming; sessiongroups.go,
// "Writing"), read beside T3 Code's streaming reply: the text grows in
// place. slk draws the text that is still coming again at each of its
// pieces, and the page makes the text it shows what slk drew: every
// block above the one that grows is the element it was, where it stood;
// the block that grows is the element it was too, and takes the
// characters that came; a selection in the text, a code block he
// scrolled sideways and a block's Copy button are his through every
// draw. A block that starts while the text comes fades in once, opacity
// alone, and nothing else fades: not words that join a block, not a
// block that takes another's place, not the text's whole line, not a
// text the panel first draws with words in it; with reduced motion set
// nothing fades. A code block that is still being written has no Copy.
// A table's head is not drawn until its rule row is whole (slk holds
// it back: internal/gui/sessioncoming.go): the table is there in one
// step, as a block that starts.
// The line of what runs now says "Writing" while a text comes and
// "Thinking" between texts, in one place. The fold and the button to the
// transcript's end are landing B's (session-stream.mjs): here, how the
// text that comes meets them.
//
// The frames are the reply after each of its steps
// (fixture/session/stream-coming-00 to stream-coming-30, the session
// part alone; internal/ui/threadpage_sessioncomingframes_fork_test.go):
// the turn before its first piece, a text of five kinds of block in 22
// pieces, its whole line, a call, a second text in 3 pieces, its whole
// line, and the turn's end; and the reply interrupted in the middle of
// its first text; and single states of a text that comes: a mark half
// written and closed, a line that becomes a list, the Write tool
// running, a code block in an inner list and in a quote. After each draw
// of the first text, and of every frame in a shuffled order, each text
// of the transcript is node for node a full build of the frame. Shot at
// 1440, at 1100 where the panel is narrowest, and at 760. Run on lib.mjs's stub and headless Chrome; every name is
// invented.
//
//   node tools/pagetest/session-coming.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, fixture, shots, turnTimed } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const frame = (n) => `stream-coming-${String(n).padStart(2, '0')}`;
// The reply's steps, read from the frames: WHOLE is the first frame in
// which the first text no longer comes, LAST the turn's end.
const comes = (n) => fx(frame(n), 'session').includes('data-coming="true"');
const has = (n) => fs.existsSync(fixture('session', frame(n), 'session.html'));
let LAST = 0;
while (has(LAST + 1)) LAST++;
const WHOLE = Array.from({ length: LAST }, (_, i) => i + 1).find((n) => n > 1 && !comes(n));
const SECOND = Array.from({ length: LAST }, (_, i) => i + 1).find((n) => n > WHOLE && comes(n));

// A frame is the session part alone: the sidebar and the thread's state
// beside it are those of the fixture in the frame's state.
const state = { name: frame(0) };
const beside = () => ({ 'session-working': 'steps-running', 'session-waits': 'steps-asks' })[fx(state.name, 'session').match(/data-state="([^"]*)"/)[1]] || 'steps';
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(beside(), 'pinned'),
  'thread-state': () => fx(beside(), 'thread-state'),
  session: () => fx(state.name, 'session'),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});

const page = await browser({ width: 1440, height: 900 });
// Every fade the page starts is noted as it starts, in each document
// before the page's own scripts run: the element, its frames, how long
// and how it eases, and the animation, which a row reads at set times.
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const real = Element.prototype.animate;
  window.__fades = [];
  Element.prototype.animate = function animate(frames, how) {
    const a = real.call(this, frames, how);
    if (Array.isArray(frames) && frames.every((f) => Object.keys(f).join() === 'opacity')) window.__fades.push({ el: this, frames, how, a });
    return a;
  };
})()` });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const shown = () => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-head .st')`);
// show has slk draw the frame name, and waits until the page drew it:
// the transcript's text is the frame's.
const show = async (name) => {
  state.name = name;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(shown);
  const drawn = await until(() => js(`(() => {
    const want = new DOMParser().parseFromString(${JSON.stringify(turnTimed(fx(name, 'session')))}, 'text/html').querySelector('[data-slot="talk"]');
    return document.querySelector('#session .sp-scroll')?.textContent === want.textContent;
  })()`));
  await sleep(60);
  return drawn;
};
// same says how the transcript's texts differ from a full build of the
// frame name, node for node (isEqualNode: every element, attribute and
// run of characters): '' when each is the build's.
const same = (name) => js(`(() => {
  const want = [...new DOMParser().parseFromString(${JSON.stringify(fx(name, 'session'))}, 'text/html').querySelectorAll('[data-slot="talk"] .sp-text')];
  const live = [...document.querySelectorAll('#session .sp-scroll .sp-text')];
  if (live.length !== want.length) return live.length + ' texts for ' + want.length;
  const at = live.findIndex((t, i) => !t.isEqualNode(want[i]));
  return at < 0 ? '' : 'text ' + at + ' is ' + live[at].outerHTML.slice(0, 400) + ' for ' + want[at].outerHTML.slice(0, 400);
})()`);

// snap is the transcript's texts as the reader has them: each text and
// each of its blocks with a number that stays the element's own (so two
// snaps tell an element that stayed from one put in its place), how far
// its top is from the transcript's first line and its height, which
// fades the page has started on it, and whether its Copy shows; the line
// of what runs now (its word, its box, where the word starts); and how
// far the transcript is from its end.
const snap = () => js(`(() => {
  const talk = document.querySelector('#session .sp-scroll');
  const ids = (window.__ids ||= new WeakMap());
  const id = (e) => ids.get(e) ?? (ids.set(e, (window.__n = (window.__n || 0) + 1)), window.__n);
  const first = talk.firstElementChild.getBoundingClientRect().top;
  const r1 = (v) => Math.round(v * 10) / 10;
  const box = (e) => { const b = e.getBoundingClientRect(); return { top: r1(b.top - first), height: r1(b.height) }; };
  const fades = (e) => window.__fades.filter((f) => f.el === e).length;
  const now = talk.querySelector('p.sp-working');
  return {
    texts: [...talk.querySelectorAll('.sp-text')].filter((t) => t.getClientRects().length).map((t) => ({
      id: id(t), coming: t.dataset.coming === 'true', folded: !!t.closest('.sp-turnwork'), ...box(t), fades: fades(t),
      blocks: [...t.children].map((b) => ({ id: id(b), kind: b.tagName.toLowerCase() + (b.className ? '.' + b.className : ''), ...box(b), fades: fades(b), bar: b.tagName === 'P' && b.textContent.trimStart().startsWith('|'), says: b.textContent.slice(0, 24),
        copy: b.querySelector('.md-copy') ? { id: id(b.querySelector('.md-copy')), shows: getComputedStyle(b.querySelector('.md-copy')).visibility === 'visible' } : null })),
    })),
    now: now ? { word: now.querySelector('.sp-verb').textContent, ...box(now), left: r1(now.querySelector('.sp-verb').getBoundingClientRect().left - talk.getBoundingClientRect().left) } : null,
    fromEnd: r1(talk.scrollHeight - talk.clientHeight - talk.scrollTop), scroll: talk.scrollTop, tall: talk.scrollHeight > talk.clientHeight,
    // A fade outside a text, on an element the transcript still has (a block
    // that gave its place to another is no longer there).
    fadesIn: window.__fades.filter((f) => f.el.isConnected && !f.el.closest('.sp-text')).map((f) => f.el.tagName.toLowerCase() + '.' + f.el.className),
  };
})()`);
const inPanel = async () => {
  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
  await until(() => js('slk.session.active()'), 1000);
};
const toEnd = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = t.scrollHeight; return true; })()`);
const sized = async (w, h = 900) => {
  await page.size(w, h);
  await inPanel();
  await toEnd();
  await sleep(150);
};
const shot = async (tag) => {
  await sleep(100);
  await page.shot(`session-coming-${tag}.png`);
};
const reduce = (on) => page.cdp('Emulation.setEmulatedMedia', { features: [...(on ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : []), ...(process.env.PAGE_TEST_THEME ? [{ name: 'prefers-color-scheme', value: process.env.PAGE_TEST_THEME }] : [])] });
const scrolled = (expr, then = 'true') => page.asReader(`(() => { const t = document.querySelector('#session .sp-scroll'); ${expr}; return ${then}; })()`);
// pill is the panel's button to the transcript's end: whether it shows
// and its words.
const pill = () => js(`(() => {
  const at = document.querySelector('#session .sp-dock > .to-end'), b = at?.firstElementChild;
  return b ? { shows: !at.hidden && b.getBoundingClientRect().height > 0, says: b.querySelector('span').textContent } : { shows: false, says: '' };
})()`);
// The text that comes is the transcript's last text outside the fold.
const reply = (sn) => sn.texts.filter((t) => !t.folded).at(-1);

if (look !== 't3') {
  await show(frame(3));
  check('slk: the panel does not show', !(await js("!!document.getElementById('session')?.getClientRects().length")));
  done();
}

await page.asReader(`slk.pinned.view('thread')`);

// ---------- the first text, piece by piece, to its whole line ----------
// A selection in the paragraph that is being written, made after the
// second piece, and held to the whole line.
const SELECT = `(() => {
  const t = document.querySelector('#session .sp-scroll > .sp-text p').firstChild, r = document.createRange();
  r.setStart(t, 4);
  r.setEnd(t, 13);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
  return getSelection().toString();
})()`;
const SELECTED = `(() => { const sel = getSelection(); return { says: sel.toString(), there: !!sel.anchorNode?.isConnected && !!sel.anchorNode.parentElement?.closest('#session .sp-text') }; })()`;
const frames = [];
let picked = '';
for (let n = 0; n <= WHOLE; n++) {
  const drawn = await show(frame(n));
  frames.push({ n, drawn, differs: await same(frame(n)), ...(await snap()), selected: n > 2 ? await js(SELECTED) : null });
  if (n === 2) picked = await page.asReader(SELECT);
  if ([0, 1, 3, WHOLE].includes(n)) {
    await inPanel();
    await shot(`1440-${frame(n)}`);
  }
}
check('every frame of the first text was drawn', frames.every((f) => f.drawn), frames.filter((f) => !f.drawn).map((f) => f.n));
check(`what grew is what a full build gives: after each of the ${frames.length} draws of the first text the transcript's texts are, node for node, those of the frame built whole`, frames.every((f) => f.differs === ''), frames.filter((f) => f.differs).map((f) => [f.n, f.differs]).slice(0, 2));
const texts = frames.slice(1).map((f) => reply(f));
check(`the text that comes is one text in one element from its first piece to its whole line: ${WHOLE - 1} pieces and the whole line, each a draw, and the element the first piece put in is the one the whole line leaves`,
  texts.every((t) => t) && new Set(texts.map((t) => t.id)).size === 1 && texts.slice(0, -1).every((t) => t.coming) && !texts.at(-1).coming && frames.slice(1).every((f) => f.texts.length === 1),
  texts.map((t) => t && [t.id, t.coming]));
// From one draw to the next: a block that was not the text's last is the
// element it was, where it stood, as tall as it was; the last block is
// the element it was while it is the same kind of block.
const moved = [], replaced = [];
for (let i = 2; i < frames.length; i++) {
  const [was, is] = [texts[i - 2].blocks, texts[i - 1].blocks];
  was.forEach((b, k) => {
    const now = is[k];
    if (k < was.length - 1 && (!now || now.id !== b.id || now.top !== b.top || now.height !== b.height)) moved.push({ frame: frames[i].n, block: k, was: b, now });
    if (k === was.length - 1 && now && now.kind === b.kind && now.id !== b.id) replaced.push({ frame: frames[i].n, block: k, kind: b.kind });
  });
}
check('as the text grows, every block above the one that grows is the element it was, where it stood and as tall as it was, in every draw', moved.length === 0, moved.slice(0, 4));
check('the block that grows is the element it was too while it stays the kind of block it is (a paragraph, a list, a code block, a table): it takes what came, and no new element is put in its place', replaced.length === 0, replaced.slice(0, 6));
const kinds = [...new Set(texts.flatMap((t) => t.blocks.map((b) => b.kind)))];
check('the text has the five kinds of block the rows above are about: paragraphs, a list, a code block, a table', ['p', 'ul', 'div.md-code', 'div.md-table'].every((k) => kinds.includes(k)), kinds);
const held = frames.filter((f) => f.selected);
check(`a selection made in the paragraph that is being written holds its words through the ${held.length} draws to the text's whole line, in the text`,
  picked === 'fix is in' && held.length >= 20 && held.every((f) => f.selected.says === picked && f.selected.there), { picked, lost: held.filter((f) => f.selected.says !== picked || !f.selected.there).map((f) => [f.n, f.selected.says]).slice(0, 5) });
await page.asReader('(getSelection().removeAllRanges(), true)');

// A block fades in when it starts, once. started is each block's frame
// of birth: a block put in after the text's last (it fades), or one that
// took the place of a block that was there (it does not).
const born = [];
for (let i = 1; i < frames.length; i++) {
  const was = i > 1 ? texts[i - 2].blocks : [], is = texts[i - 1].blocks;
  is.forEach((b, k) => { if (!was.some((w) => w.id === b.id)) born.push({ frame: frames[i].n, block: k, kind: b.kind, id: b.id, after: k >= was.length }); });
}
const fadesOf = (id) => Math.max(...frames.slice(1).map((f) => reply(f).blocks.find((b) => b.id === id)?.fades ?? 0));
const put = born.filter((b) => b.after), took = born.filter((b) => !b.after);
check(`a block that starts while the text comes fades in, once: each of the ${put.length} blocks put in after the text's last (the text's first among them) started one fade, however many pieces it then took`,
  put.length >= 5 && put.every((b) => fadesOf(b.id) === 1), put.map((b) => [b.frame, b.kind, fadesOf(b.id)]));
// The table's head is held back until its rule row is whole.
const bars = frames.slice(1).flatMap((f) => reply(f).blocks.filter((b) => b.bar).map((b) => [f.n, b.says]));
const table = born.find((b) => b.kind === 'div.md-table');
const tableBorn = table && reply(frames[table.frame]).blocks[table.block], tableBefore = table && reply(frames[table.frame - 1]);
check('a table\'s head is never on the page as a line of bars: in no draw of the text does a paragraph start with a bar', bars.length === 0, bars);
check('the table is there in one step, as a block that starts: put in after the text\'s last block with its head, in no block\'s place, and it fades in once; the draw before it shows the text as it stood, under "Writing"',
  !!table && table.after && took.length === 0 && tableBorn.says.startsWith('Read') && fadesOf(table.id) === 1 && tableBefore.blocks.length === table.block && frames[table.frame - 1].now.word === 'Writing'
    && JSON.stringify(tableBefore.blocks.map((b) => [b.id, b.top, b.height])) === JSON.stringify(reply(frames[table.frame - 2]).blocks.map((b) => [b.id, b.top, b.height])),
  { table, took, says: tableBorn?.says, before: tableBefore?.blocks.map((b) => [b.kind, b.says]) });
check('nothing else in the panel fades as the text comes, and the text\'s whole line starts no fade: the blocks are those the last piece left, where they stood',
  frames.every((f) => f.fadesIn.length === 0 && f.texts.every((t) => t.fades === 0)) && JSON.stringify(texts.at(-1).blocks.map((b) => [b.id, b.top, b.height, b.fades])) === JSON.stringify(texts.at(-2).blocks.map((b) => [b.id, b.top, b.height, b.fades])),
  { outside: frames.filter((f) => f.fadesIn.length).map((f) => [f.n, f.fadesIn]), whole: texts.at(-1).blocks.map((b) => [b.id, b.top, b.height, b.fades]), before: texts.at(-2).blocks.map((b) => [b.id, b.top, b.height, b.fades]) });

// A code block that is still being written has no Copy.
const copies = frames.slice(1).flatMap((f) => reply(f).blocks.map((b, k, all) => ({ frame: f.n, copy: b.copy, last: k === all.length - 1, coming: reply(f).coming }))).filter((c) => c.copy);
const written = copies.filter((c) => c.coming && c.last), past = copies.filter((c) => !c.coming || !c.last);
check(`a code block that is still being written shows no Copy (${written.length} draws), and shows it once the text has gone on past the block or is whole (${past.length} draws); the button is one element from the draw it shows in to the whole line`,
  written.length >= 3 && past.length >= 3 && written.every((c) => !c.copy.shows) && past.every((c) => c.copy.shows) && new Set(past.map((c) => c.copy.id)).size === 1,
  { written: written.map((c) => [c.frame, c.copy.shows]), past: past.map((c) => [c.frame, c.copy.shows, c.copy.id]) });

// The line of what runs now.
const words = frames.map((f) => f.now?.word);
const [lastPiece, wholeLine] = [frames.at(-2).now, frames.at(-1).now];
check('the line of what runs now says "Thinking" before the first piece, "Writing" at every piece, and "Thinking" again at the text\'s whole line',
  words[0] === 'Thinking' && words.slice(1, -1).every((w) => w === 'Writing') && words.at(-1) === 'Thinking', words);
check('the word changes in place: "Thinking" at the whole line stands where "Writing" stood at the last piece, the line as tall (20 px) and its word starting where it started, and the line has one height in every draw',
  wholeLine.top === lastPiece.top && wholeLine.height === lastPiece.height && wholeLine.left === lastPiece.left && frames.every((f) => f.now.height === 20 && f.now.left === lastPiece.left),
  { lastPiece, wholeLine, heights: [...new Set(frames.map((f) => f.now.height))] });
fs.writeFileSync(path.join(shots, 'session-coming-lines.json'), JSON.stringify(frames.map((f) => ({ frame: f.n, now: f.now, blocks: (reply(f)?.blocks ?? []).map((b) => [b.id, b.kind, b.top, b.height, b.fades]) }))));

// ---------- the fade, read at set times ----------
// The text's second block starts at the frame it was born in: the frame
// before, then that frame, with the fade stopped and set to each time.
const second = put.find((b) => b.block === 1);
await show(frame(second.frame - 1));
await show(frame(second.frame));
const FADE = `window.__fades.at(-1)`;
const at = (t) => js(`(() => {
  const f = ${FADE}, b = f.el.getBoundingClientRect();
  f.a.pause();
  f.a.currentTime = ${t};
  return { t: ${t}, opacity: Math.round(Number(getComputedStyle(f.el).opacity) * 1000) / 1000, box: [b.left, b.top, b.width, b.height].map((v) => Math.round(v * 10) / 10).join(' ') };
})()`);
const fadeRead = { started: await js(`!!${FADE}`), at: [] };
if (fadeRead.started) {
  Object.assign(fadeRead, { block: await js(`${FADE}.el.textContent`), frames: await js(`${FADE}.frames`), how: await js(`${FADE}.how`) });
  for (const t of [0, 150, 300, 450, 599]) {
    fadeRead.at.push(await at(t));
    if (t === 0 || t === 150) await shot(`1440-fade-${t}ms`);
  }
  await js(`(${FADE}.a.finish(), true)`);
  fadeRead.after = await js(`(() => { const f = ${FADE}; return { opacity: Number(getComputedStyle(f.el).opacity), running: f.el.getAnimations().length }; })()`);
}
fs.writeFileSync(path.join(shots, 'session-coming-fade.json'), JSON.stringify(fadeRead));
check('the fade is opacity alone, from nothing to whole over 600 ms, easing out: 0 at its start, ahead of a straight line at 150, 300 and 450 ms, rising to the end, whole after it; and the block has one box at every time, so nothing moves',
  fadeRead.started && JSON.stringify(fadeRead.frames) === '[{"opacity":0},{"opacity":1}]' && fadeRead.how.duration === 600 && fadeRead.how.easing === 'ease-out' && fadeRead.at[0].opacity === 0 && fadeRead.at.slice(1, 4).every((r) => r.opacity > r.t / 600)
    && fadeRead.at.every((r, i, all) => i === 0 || r.opacity > all[i - 1].opacity) && fadeRead.after.opacity === 1 && fadeRead.after.running === 0 && new Set(fadeRead.at.map((r) => r.box)).size === 1, fadeRead);

// With reduced motion set nothing fades.
await reduce(true);
await show(frame(second.frame - 1));
const fadesBefore = await js('window.__fades.length');
await show(frame(second.frame));
const still = { started: (await js('window.__fades.length')) - fadesBefore, blocks: reply(await snap()).blocks.length };
await page.shot('session-coming-1440-reduced-motion.png'); // the block that started, at once: whole
await reduce(false);
check('with reduced motion set a block that starts is there in one step: no fade starts', still.started === 0 && still.blocks === 2, still);

// A text the panel first draws with words in it fades nothing: a reload
// in the middle of the text, then the next block starts and fades.
state.name = frame(second.frame + 3);
await page.reload();
await until(shown);
await until(() => js(`!!document.querySelector('#session .sp-scroll .sp-text[data-coming]')`));
await sleep(200);
await page.asReader(`slk.pinned.view('thread')`);
const loaded = { fades: await js('window.__fades.length'), blocks: reply(await snap()).blocks.length };
await inPanel();
await shot('1440-reloaded'); // the text as a reload in its middle shows it: whole, nothing fading
const nextBlock = put.find((b) => b.frame > second.frame + 3);
for (let n = second.frame + 4; n <= (nextBlock?.frame ?? second.frame + 4); n++) await show(frame(n));
const afterLoad = await js(`window.__fades.map((f) => f.el.tagName.toLowerCase() + (f.el.className ? '.' + f.el.className : ''))`);
check(`a text the panel first draws with words in it fades nothing: after a reload in the middle of the text its ${loaded.blocks} blocks are there with no fade, and the next block that starts fades as before`,
  loaded.fades === 0 && loaded.blocks >= 2 && afterLoad.length === 1 && afterLoad[0] === nextBlock?.kind, { loaded, afterLoad, want: nextBlock?.kind });

// ---------- text, then a call, then text ----------
await show(frame(WHOLE));
const meets = [];
// A code block of the first text scrolled sideways while the call runs:
// read at the draw at which the second text starts (notes).
const PRE1 = `document.querySelector('#session .sp-scroll .sp-text .md-code pre')`;
const notes = {};
for (let n = WHOLE; n <= LAST; n++) {
  if (n === SECOND) await page.asReader(`(${PRE1}.scrollLeft = 60, true)`);
  const drawn = await show(frame(n));
  if (n === SECOND) notes.sidewaysWhenTheSecondTextStarts = { wide: await js(`${PRE1}.scrollWidth - ${PRE1}.clientWidth`), before: 60, after: await js(`${PRE1}.scrollLeft`) };
  if (n === LAST) await until(async () => !(await js(`[...document.querySelectorAll('#session details.sp-turnfold')].at(-1)?.open === true`)), 1500); // the turn ended: its work folds, over a moment
  meets.push({ n, drawn, ...(await snap()) });
  if ([WHOLE + 1, SECOND, SECOND + 1, LAST].includes(n)) {
    await inPanel();
    await shot(`1440-${frame(n)}`);
  }
}
const fadesAt = async () => js('window.__fades.length');
const [beforeCall, withCall, secondStarts] = [meets[0], meets.find((m) => m.n === WHOLE + 1), meets.find((m) => m.n === SECOND)];
const firstText = (m) => m.texts[0], firstBlocks = (m) => firstText(m).blocks.map((b) => [b.top, b.height, b.kind]);
check('a call after the text: the text stays the reply while the call runs, the element it was, and the line of what runs now names the call under it',
  firstText(withCall).id === firstText(beforeCall).id && !firstText(withCall).folded && withCall.now.word === 'Running' && JSON.stringify(firstBlocks(withCall)) === JSON.stringify(firstBlocks(beforeCall)),
  { before: firstText(beforeCall), with: firstText(withCall), now: withCall.now });
check('when the second text starts, the first text is work, in the fold above the call\'s line, and keeps its place: every block of it where it stood and as tall, and none of them fades again',
  firstText(secondStarts).folded && JSON.stringify(firstBlocks(secondStarts)) === JSON.stringify(firstBlocks(beforeCall)) && firstText(secondStarts).blocks.every((b) => b.fades === 0) && firstText(secondStarts).fades === 0,
  { before: firstBlocks(beforeCall), after: firstBlocks(secondStarts), fades: firstText(secondStarts).blocks.map((b) => b.fades) });
const secondTexts = meets.filter((m) => m.n >= SECOND).map((m) => reply(m));
check('the second text comes as the first did: its first block fades in once, the text is one element to its whole line and through the turn\'s end, under "Writing" while it comes',
  secondTexts.every((t) => t) && secondTexts[0].coming && secondTexts[0].blocks[0].fades === 1 && new Set(secondTexts.map((t) => t.id)).size === 1 && secondTexts.every((t) => t.blocks[0].fades === 1)
    && meets.filter((m) => m.n >= SECOND && comes(m.n)).every((m) => m.now.word === 'Writing') && !secondTexts.at(-1).coming && meets.at(-1).now === null,
  { texts: secondTexts.map((t) => t && [t.id, t.coming, t.blocks[0].fades]), now: meets.map((m) => m.now?.word ?? null) });

// ---------- interrupted in the middle of a text ----------
await show(frame(0));
await show(frame(9));
const cutBefore = await snap(), cutFades = await fadesAt();
await show('stream-coming-interrupted');
await sleep(400); // the line of a stretch with nothing under it stays, with how the turn ended
const cutAfter = await snap();
await inPanel();
await shot('1440-interrupted');
check('a turn he interrupts in the middle of a text ends the text as what was written: the same words in the same blocks, no fade, nothing that says it runs, and the code block it stopped in has its Copy',
  JSON.stringify(reply(cutAfter).blocks.map((b) => [b.kind, b.height])) === JSON.stringify(reply(cutBefore).blocks.map((b) => [b.kind, b.height])) && !reply(cutAfter).coming && (await fadesAt()) === cutFades
    && cutAfter.now === null && reply(cutAfter).blocks.at(-1).copy?.shows === true && reply(cutBefore).blocks.at(-1).copy?.shows === false,
  { before: reply(cutBefore).blocks.map((b) => [b.kind, b.height, b.copy]), after: reply(cutAfter).blocks.map((b) => [b.kind, b.height, b.copy]), now: cutAfter.now });

// ---------- a block that takes another's place ----------
// "1" is a paragraph until the next piece makes it a list: the list is
// a new element in the paragraph's place and does not fade (nothing he
// has seen goes dark).
await show(frame(0));
await show('stream-coming-kind-1');
await sleep(700); // the fades of the blocks that started are over
const kindBefore = reply(await snap()), kindFades = await fadesAt();
await inPanel();
await shot('1440-kind-before');
await show('stream-coming-kind-2');
const kindAfter = reply(await snap());
await shot('1440-kind-after');
check('a block that takes the place of one that was there does not fade: "1" is a paragraph until the piece that makes it a list, the list is a new element in the paragraph\'s place, the block above it is the element it was where it stood, and no fade starts',
  kindBefore.blocks.map((b) => b.kind).join() === 'p,p' && kindAfter.blocks.map((b) => b.kind).join() === 'p,ol' && kindAfter.blocks[0].id === kindBefore.blocks[0].id && kindAfter.blocks[0].top === kindBefore.blocks[0].top
    && kindAfter.blocks[1].id !== kindBefore.blocks[1].id && (await fadesAt()) === kindFades && kindAfter.id === kindBefore.id,
  { before: kindBefore.blocks.map((b) => [b.id, b.kind, b.top]), after: kindAfter.blocks.map((b) => [b.id, b.kind, b.top]), fades: (await fadesAt()) - kindFades });

notes.kind = { paragraph: [kindBefore.blocks[1].top, kindBefore.blocks[1].height], list: [kindAfter.blocks[1].top, kindAfter.blocks[1].height] };

// ---------- a mark half written, and the piece that closes it ----------
// Measured, at pieces of a real reply's sizes: where the words before the
// mark and the marked word stand with the mark open and closed (notes).
const placeOf = (word) => js(`(() => {
  const t = [...document.querySelectorAll('#session .sp-scroll .sp-text')].at(-1), w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
  const r1 = (v) => Math.round(v * 10) / 10;
  for (let n; (n = w.nextNode());) {
    const i = n.data.indexOf(${JSON.stringify(word)});
    if (i < 0) continue;
    const r = document.createRange();
    r.setStart(n, i);
    r.setEnd(n, i + ${word.length});
    const b = r.getBoundingClientRect();
    return { left: r1(b.left), top: r1(b.top), width: r1(b.width), height: r1(b.height) };
  }
  return null;
})()`);
notes.marks = {};
for (const [mark, before, marked] of [['bold', 'build', 'pass'], ['code', 'through', 'cache']]) {
  await show(frame(0));
  await show(`stream-coming-${mark}-1`);
  const open = { p: reply(await snap()).blocks[0], before: await placeOf(before), marked: await placeOf(marked) };
  await js('(window.__fades.forEach((f) => f.a.finish()), true)');
  await inPanel();
  await shot(`1440-${mark}-open`);
  await show(`stream-coming-${mark}-2`);
  const closed = { p: reply(await snap()).blocks[0], before: await placeOf(before), marked: await placeOf(marked) };
  await shot(`1440-${mark}-closed`);
  notes.marks[mark] = { open, closed, markedMovedBy: { left: Math.round((closed.marked.left - open.marked.left) * 10) / 10, top: Math.round((closed.marked.top - open.marked.top) * 10) / 10 } };
  check(`a half-written ${mark === 'bold' ? '**' : 'backtick'} stands as itself, and the piece that closes it marks the words in place: the paragraph is the element it was, as tall as it was, and the words before the mark do not move (0 px)`,
    closed.p.id === open.p.id && closed.p.height === open.p.height && closed.p.top === open.p.top && JSON.stringify(closed.before) === JSON.stringify(open.before), notes.marks[mark]);
}

// ---------- Claude Code's Write tool runs ----------
await show(frame(0));
await show('stream-coming-write-tool');
notes.writeTool = await js(`document.querySelector('#session .sp-scroll p.sp-working')?.textContent ?? ''`);
await inPanel();
await shot('1440-write-tool');
check('while the Write tool runs the line of what runs now names its file after the word: "Writing" alone is a text that comes', /^Writing \S/.test(notes.writeTool), notes.writeTool);
fs.writeFileSync(path.join(shots, 'session-coming-notes.json'), JSON.stringify(notes));

// ---------- Copy on a code block in a list and in a quote ----------
// Which of the coming text's Copy buttons show, in the state name.
const copies2 = async (name) => {
  await show(frame(0));
  await show(name);
  return js(`[...document.querySelectorAll('#session .sp-scroll .sp-text[data-coming] .md-copy')].map((b) => getComputedStyle(b).visibility === 'visible')`);
};
const inner = { written: await copies2('stream-coming-copy-inner-1'), past: await copies2('stream-coming-copy-inner-2') };
check('a code block in an inner list has no Copy while it is written, and has it once the list has gone on to its next item: the block is no longer the text\'s last',
  JSON.stringify(inner) === '{"written":[false],"past":[true]}', inner);
const quoted = await copies2('stream-coming-copy-quote');
check('a code block being written in a quote has no Copy', JSON.stringify(quoted) === '[false]', quoted);

// ---------- any state to any other ----------
// Every state of the check, twice, in a shuffled order (the same order in
// every run): after each draw the texts are those of a full build.
const STATES = [...Array.from({ length: LAST + 1 }, (_, n) => frame(n)), ...['interrupted', 'kind-1', 'kind-2', 'bold-1', 'bold-2', 'code-1', 'code-2', 'write-tool', 'copy-inner-1', 'copy-inner-2', 'copy-quote'].map((n) => `stream-coming-${n}`)];
let seed = 7;
const below = (n) => (seed = (seed * 48271) % 2147483647) % n;
const shuffled = () => {
  const all = [...STATES];
  for (let i = all.length - 1; i > 0; i--) { const j = below(i + 1); [all[i], all[j]] = [all[j], all[i]]; }
  return all;
};
const walk = [];
for (const name of [...shuffled(), ...shuffled()]) {
  await show(name);
  walk.push({ name, differs: await same(name) });
}
check(`from any state to any other: through ${walk.length} draws of the ${STATES.length} states in a shuffled order, the transcript's texts after each are, node for node, those of the state built whole`,
  walk.length >= 60 && walk.every((w) => w.differs === ''), walk.map((w, i) => [i, w.name, w.differs]).filter((w) => w[2]).slice(0, 2));

// ---------- a code block he scrolled sideways, at 1100 where the panel is narrowest ----------
await sized(1100);
const codeDone = put.find((b) => b.kind === 'div.md-code').frame + 4; // the block's long line is whole
for (let n = 0; n <= codeDone; n++) await show(frame(n));
const PRE = `document.querySelector('#session .sp-scroll > .sp-text .md-code pre')`;
const wide = await js(`${PRE}.scrollWidth - ${PRE}.clientWidth`);
await page.asReader(`(${PRE}.scrollLeft = 60, true)`);
const sideways = [];
for (let n = codeDone + 1; n <= WHOLE; n++) {
  await show(frame(n));
  sideways.push(await js(`${PRE}.scrollLeft`));
  if (n === codeDone + 1) await shot('1100-code-scrolled');
}
check(`a code block he scrolled sideways while the text comes stays where he put it: 60 px along through the ${sideways.length} draws to the whole line (its long line is ${wide} px wider than the block at 1100)`,
  wide > 60 && sideways.length >= 5 && sideways.every((x) => x === 60), { wide, sideways });

// ---------- the transcript's end, in a panel shorter than the reply ----------
await sized(1440, 520);
await show(frame(0));
await toEnd();
const follows = [];
for (let n = 1; n <= WHOLE; n++) {
  await show(frame(n));
  // A draw that makes the transcript taller brings it to its end by a
  // short glide (session-glide.mjs reads the way there).
  const onTheWay = (await pill()).shows;
  await until(() => js(`(() => { const t = document.querySelector('#session .sp-scroll'); return t.scrollHeight - t.clientHeight - t.scrollTop <= 4; })()`), 1000);
  const sn = await snap();
  follows.push({ n, tall: sn.tall, fromEnd: sn.fromEnd, pill: onTheWay || (await pill()).shows });
}
check('with him at the transcript\'s end it comes to its end after each draw as the text grows past the panel\'s height, and the button to the end shows neither on the way there nor there',
  follows.at(-1).tall && follows.filter((f) => f.tall).length >= 5 && follows.every((f) => f.fromEnd <= 4 && !f.pill), follows.filter((f) => f.fromEnd > 4 || f.pill).slice(0, 5));
// Scrolled up as the text comes: he stays where he reads, and the
// button counts the text that grows as one line.
const upAt = follows.find((f) => f.tall).n + 1;
for (let n = 0; n <= upAt; n++) await show(frame(n));
await scrolled('t.scrollTop = 0');
await sleep(150);
const up = [];
for (let n = upAt + 1; n <= SECOND + 1; n++) {
  await show(frame(n));
  up.push({ n, scroll: (await snap()).scroll, ...(await pill()) });
  if (n === upAt + 3) await shot('1440-short-scrolled-up');
}
const whileFirst = up.filter((u) => u.n <= WHOLE + 2), whileSecond = up.filter((u) => u.n >= SECOND);
check(`scrolled up while the text comes he stays where he reads, and the button says "1 new line" through every piece of the text, its whole line and the call that runs (${whileFirst.length} draws); when the second text starts the first text and the call are lines of the work and the text that comes is one more`,
  up.every((u) => u.scroll === 0 && u.shows) && whileFirst.every((u) => u.says === '1 new line') && whileSecond.length >= 1 && new Set(whileSecond.map((u) => u.says)).size === 1 && whileSecond[0].says !== '1 new line',
  up.map((u) => [u.n, u.scroll, u.says]));
await inPanel();
await page.key('G', { shift: true });
await sleep(200);
const gone = { ...(await pill()), fromEnd: (await snap()).fromEnd };
check('G in the panel puts the transcript at its end and the button goes', !gone.shows && gone.fromEnd <= 4, gone);

// ---------- the packet's pictures at the three widths ----------
for (const w of [1440, 1100, 760]) {
  await sized(w);
  // code-past is the draw at which Copy shows: the piece that ends the
  // code block and starts the line after it. table-held is the draw
  // before the table: its head has come and is not drawn.
  const codeAt = put.find((b) => b.kind === 'div.md-code').frame, copyAt = Math.min(...past.map((c) => c.frame)), tableAt = born.find((b) => b.kind === 'div.md-table').frame;
  for (const [n, tag] of [[1, 'first-piece'], [3, 'mid-paragraph'], [codeAt + 1, 'code-being-written'], [copyAt, 'code-past'], [tableAt - 1, 'table-held'], [tableAt, 'table-arrives'], [WHOLE, 'whole-line'], [WHOLE + 1, 'call-runs'], [SECOND, 'second-text'], [LAST, 'turn-ended']]) {
    await show(frame(n - 1));
    await show(frame(n));
    if (n === LAST) await until(async () => !(await js(`[...document.querySelectorAll('#session details.sp-turnfold')].at(-1)?.open === true`)), 1500);
    await js('(window.__fades.forEach((f) => f.a.finish()), true)'); // a picture shows the block whole
    await inPanel();
    await toEnd();
    await shot(`${w}-${tag}`);
  }
}

done();
// page-test: areas=session
