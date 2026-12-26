// What the click guard's measure (page.js) costs with a long Claude Code
// transcript open, and what it finds there. The guard measures every
// control in view after each change of the page: a letter typed measures
// several times. Its search for them looked at every element of the
// transcript, in view or not, so with 13,000 of them a measure took about
// as long as everything else a letter costs. It looks into the blocks in
// view alone (page.js, blockSel).
//
// The rows: a measure with the long transcript costs less than BOUND
// times one with a short transcript, in the same page, in turn, the
// median of 60 each, and less than TURN_BOUND times with a running turn of
// 60 times the work; at each step of a sweep down four real transcripts
// with every fold open, in two window sizes, the guard has in its measure
// the controls one search of the whole page finds in view, each once and
// no other (so it holds controlsOutside and blockSel too, however they
// are written); down the same transcripts with their folds shut, as slk
// draws an ended turn, all it leaves out is hidden; a measure asks for no
// box inside a shut turn out of view; and in every session fixture each control a block draws
// lies between the top and the bottom of the block's own box (a fold's
// line reaches a few px past its sides): one outside it (a block that is
// display: contents, a control placed out of it) would be in view with
// its block out of it, and the guard would not measure it. Real page on
// the stub; invented content.
//
//   node tools/pagetest/guard-long-transcript.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, check, sleep } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

const BOUND = 2;
const TURN_BOUND = 3;
const h = await setup('guard-long-transcript');
const { js, page } = h;
await h.reset({ width: 1440, thread: true });
const part = fs.readFileSync(fixture('session', 'stream-reply-coming', 'session.html'), 'utf8').replaceAll('C12/1796835120.000100', 'C1/1796290860.000100');
await js(`(() => {
  const t = document.createElement('template');
  t.innerHTML = ${JSON.stringify(part)};
  slk.parts.get('session').apply(t.content);
  slk.redrawMarks();
})()`);
await page.asReader("(slk.pinned.view('thread'), 0)");
const open = await h.until(() => js(`document.getElementById('frame').classList.contains('session-open')`), 5000);
await h.frame();
// The long transcript: 190 blocks, each the fixture's longest text twenty
// times over with a link and a control of its own.
const grown = await js(`(() => {
  const talk = document.querySelector('#session .sp-scroll');
  const src = [...talk.querySelectorAll('.sp-text')].sort((a, b) => b.innerHTML.length - a.innerHTML.length)[0];
  window.__more = [];
  for (let i = 0; i < 190; i++) {
    const c = src.cloneNode(true);
    for (let k = 0; k < 19; k++) c.append(...src.cloneNode(true).children);
    c.insertAdjacentHTML('afterbegin', '<p>Piece ' + i + ' <a href="https://example.com/' + i + '">link ' + i + '</a> <button type="button">Copy ' + i + '</button></p>');
    __more.push(c);
  }
  return { blocks: __more.length, elements: __more.reduce((n, c) => n + 1 + c.querySelectorAll('*').length, 0) };
})()`);
// In turn, so what else the machine does falls on both: with the blocks
// in the page (__more, first in the element at sel), and with them out.
const costIn = (sel) => js(`(async () => {
  const talk = document.querySelector('#session .sp-scroll'), into = document.querySelector('${sel}');
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const one = () => { document.body.getBoundingClientRect(); const a = slk.clickGuardCost(); measure(performance.now()); const b = slk.clickGuardCost(); return b.ms - a.ms; };
  const long = [], short = [];
  for (let r = 0; r < 6; r++) {
    into.prepend(...__more); talk.scrollTop = talk.scrollHeight; await frames(); one();
    for (let i = 0; i < 10; i++) long.push(one());
    for (const c of __more) c.remove();
    await frames(); one();
    for (let i = 0; i < 10; i++) short.push(one());
  }
  const med = (l) => +[...l].sort((x, y) => x - y)[l.length / 2].toFixed(2);
  return { long: med(long), short: med(short) };
})()`);
const cost = await costIn('#session .sp-scroll');
console.log('INFO a measure, ms (median of 60)', JSON.stringify({ ...grown, ...cost, times: +(cost.long / cost.short).toFixed(2) }));
check('the Claude Code panel shows, with a transcript of 190 blocks and over 10,000 elements', open && grown.blocks === 190 && grown.elements > 10000, { open, grown });
check(`the click guard's measure costs less than ${BOUND} times as much with the long transcript as with a short one`, cost.long < BOUND * cost.short, cost);

// What the guard has, against one search of the whole page. draw puts a
// session fixture in the panel, with every fold open or every fold shut
// (the panel keeps a fold as it was when slk draws again). Folds are judged at
// rest, with reduced motion set: one that is closing cuts its work at a
// foot that rises (session.js, foldTurn), so what stands past the box is
// not drawn and no press lands on it.
await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, ...(process.env.PAGE_TEST_THEME ? [{ name: 'prefers-color-scheme', value: process.env.PAGE_TEST_THEME }] : [])] });
await js(`(() => {
  window.__said = (el) => el.tagName.toLowerCase() + ' ' + el.textContent.trim().slice(0, 40);
})()`);
const draw = async (name, open = true) => {
  const html = fs.readFileSync(fixture('session', name, 'session.html'), 'utf8').replace(/data-thread="[^"]*"/, 'data-thread="C1/1796290860.000100"').replace(/data-team="[^"]*"/, 'data-team="T1"');
  await js(`(() => {
    const t = document.createElement('template');
    t.innerHTML = ${JSON.stringify(html)};
    slk.parts.get('session').apply(t.content);
    slk.redrawMarks();
    for (const d of document.querySelectorAll('#session .sp-scroll details')) d.open = ${open};
  })()`);
  await h.frame();
  await h.frame();
};
// The long turn: one that runs, with its work 60 times over.
await draw('stream-20', false);
await js("(document.querySelector('#session .sp-turnfold[data-live]').open = true, 0)");
const turn = await js(`(() => {
  const work = document.querySelector('#session .sp-turnfold[data-live] .sp-turnwork');
  __more = [];
  for (let i = 0; i < 60; i++) __more.push(...[...work.children].map((c) => c.cloneNode(true)));
  return { pieces: __more.length, elements: __more.reduce((n, c) => n + 1 + c.querySelectorAll('*').length, 0) };
})()`);
const turnCost = await costIn('#session .sp-turnfold[data-live] .sp-turnwork');
console.log('INFO a measure with a long running turn, ms (median of 60)', JSON.stringify({ ...turn, ...turnCost, times: +(turnCost.long / turnCost.short).toFixed(2) }));
check(`with a running turn of over 5,000 elements in view the measure costs less than ${TURN_BOUND} times as much as with a short one`, turn.elements > 5000 && turnCost.long < TURN_BOUND * turnCost.short, { turn, turnCost });

// Many ended turns, shut and out of view, counted and not timed: with
// each piece of their work a block, a measure asked for the box
// of each, which the page does not show.
const shut = await js(`(async () => {
  for (const c of __more) c.remove();
  const talk = document.querySelector('#session .sp-scroll'), src = talk.querySelector('.sp-turnfold');
  __more = [];
  for (let i = 0; i < 90; i++) {
    const d = src.cloneNode(true), work = d.querySelector('.sp-turnwork');
    delete d.dataset.live;
    d.dataset.fold = 'more' + i;
    d.open = false;
    while (work.children.length < 12) work.append(...[...work.children].map((c) => c.cloneNode(true)).slice(0, 12 - work.children.length));
    __more.push(d);
  }
  talk.prepend(...__more);
  talk.scrollTop = talk.scrollHeight;
  for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
  const above = __more.filter((d) => !d.open && d.getBoundingClientRect().bottom < 0);
  const own = Element.prototype.getBoundingClientRect;
  let asked = 0;
  Element.prototype.getBoundingClientRect = function () {
    const d = this.closest('.sp-turnwork')?.parentElement;
    if (d && above.includes(d)) asked++;
    return own.call(this);
  };
  const before = slk.clickGuardCost();
  measure(performance.now());
  const ms = slk.clickGuardCost().ms - before.ms;
  Element.prototype.getBoundingClientRect = own;
  const pieces = above.reduce((n, d) => n + d.querySelector('.sp-turnwork').children.length, 0);
  for (const d of __more) d.remove();
  return { above: above.length, pieces, asked, ms: +ms.toFixed(1) };
})()`);
console.log('INFO a measure with shut turns out of view', JSON.stringify(shut));
check('with over 30 shut turns out of view, 12 pieces of work each, a measure asks for the box of none of their work', shut.above > 30 && shut.pieces >= 12 * shut.above && shut.asked === 0, shut);

const sweeps = [];
for (const [w, tall] of [[1440, 900], [1100, 520]]) {
  await page.size(w, tall);
  for (const [name, open] of ['work-counts', 'long', 'markdown', 'stream-reply-coming'].flatMap((n) => [[n, true], [n, false]])) {
    await draw(name, open);
    sweeps.push({ size: `${w}x${tall}`, name, open, ...(await js(`(() => {
      const talk = document.querySelector('#session .sp-scroll');
      const inView = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.bottom >= 0 && b.top <= innerHeight && b.right >= 0 && b.left <= innerWidth; };
      const out = { steps: 0, withControls: 0, wrong: 0, hidden: 0, missed: [], more: [], twice: 0 };
      for (let at = 0; ; at += 43) {
        talk.scrollTop = at;
        measure(performance.now());
        const all = [...document.querySelectorAll(controlSel + ', article.msg')].filter(inView), have = new Set(measured), found = new Set(all);
        const gone = all.filter((el) => !have.has(el)), missed = ${open} ? gone : gone.filter((el) => el.checkVisibility()), more = measured.filter((el) => !found.has(el)), twice = measured.length - have.size;
        out.steps++;
        out.hidden += gone.length - missed.length;
        if (all.some((el) => talk.contains(el))) out.withControls++;
        if (missed.length || more.length || twice) out.wrong++;
        out.missed.push(...missed.map(__said));
        out.more.push(...more.map(__said));
        out.twice += twice;
        if (at >= talk.scrollHeight - talk.clientHeight) return { ...out, missed: [...new Set(out.missed)].slice(0, 5), more: [...new Set(out.more)].slice(0, 5) };
      }
    })()`)) });
  }
}
console.log('INFO the sweeps', JSON.stringify(sweeps.map((s) => [s.size, s.name, s.open ? 'open' : 'shut', s.steps, s.withControls, s.hidden])));
const [opened, closed] = [sweeps.filter((s) => s.open), sweeps.filter((s) => !s.open)];
const steps = opened.reduce((n, s) => n + s.withControls, 0);
check('at every 43 px of four transcripts with their folds open, in two window sizes, the guard measures every control in view, each once, and no other', steps >= 60 && opened.every((s) => s.steps > 1 && !s.wrong), { steps, wrong: opened.filter((s) => s.wrong || s.steps < 2) });
const shutSteps = closed.reduce((n, s) => n + s.withControls, 0), hidden = closed.reduce((n, s) => n + s.hidden, 0);
check('down the same transcripts with their folds shut, every control in view the guard leaves out is hidden, and it measures no other and none twice', shutSteps >= 40 && hidden > 0 && !closed.some((s) => s.wrong), { shutSteps, hidden, wrong: closed.filter((s) => s.wrong) });

const outside = [];
let drawn = 0, shown = 0;
const names = fs.readdirSync(fixture('session')).filter((n) => fs.existsSync(fixture('session', n, 'session.html')));
for (const name of names) {
  await draw(name);
  const got = await js(`(() => {
    const at = [];
    let drawn = 0;
    const blocks = [...document.querySelectorAll(blockSel)].filter((b) => b.closest('#session'));
    for (const b of blocks) {
      const o = b.getBoundingClientRect();
      for (const c of b.querySelectorAll(controlSel)) {
        const r = c.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        drawn++;
        if (r.top < o.top - 1 || r.bottom > o.bottom + 1 || r.right <= o.left || r.left >= o.right) at.push(__said(c) + ' of .' + b.className);
      }
    }
    return { drawn, shown: blocks.some((b) => b.getClientRects().length), at };
  })()`);
  drawn += got.drawn;
  if (got.shown) shown++;
  outside.push(...got.at.map((x) => `${name}: ${x}`));
}
console.log('INFO session fixtures drawn, those with a transcript, and controls in its blocks', JSON.stringify([names.length, shown, drawn]));
check('in every session fixture, folds open, each control a block of the transcript draws lies between the top and the bottom of the block\'s box and not beside it, so a block out of view has none in view', drawn > 100 && !outside.length, { drawn, shown, outside: outside.slice(0, 8) });
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press
