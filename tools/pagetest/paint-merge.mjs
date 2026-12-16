// paint-merge: two commits of slk's before one paint (page.js,
// stampPaint). His request's answer comes in two commits before the page
// paints either: the first changes a part his act did not declare (an
// app's form), the second shows what it declared (the thread his Enter
// asked for). The paint owed keeps what the first commit's guard held:
// his next key before the paint holds, and the banner names the form, as
// it does for one commit that changes both (hold-paint-own). In the other
// order the second commit's guard holds by itself; that cell is the
// control. Each cell reads that a paint was owed before his key and after
// it, with the hold in force, else the test missed its moment. Invented
// content.
import fs from 'node:fs';
import { check, page, reset } from './holdwalk/table.mjs';
import { state, s, js, until, sel, press } from './layers/setup.mjs';
import { done, sleep, fixture, deadlineIn } from './lib.mjs';
import { paintHeld } from './paint-held.mjs';

deadlineIn(300_000);
state.refuse = () => false;
const { hold: holdPaint, release: releasePaint, owed: paintOwed } = paintHeld(js);
const HELD = '(!!window.__paintHeld && document.adoptedStyleSheets.includes(window.__paintHeld.sheet) && window.requestAnimationFrame !== window.__paintHeld.own)';
const formHTML = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const caught = () => until(() => js(`[...slk.parts].every(([n, p]) => !(n in ${JSON.stringify(s.versions)}) || p.seen >= ${JSON.stringify(s.versions)}[n])`), 3000);
const showThread = (ts) => {
  state.thread = true;
  state.parts = {
    ...state.parts,
    head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Owen Pike</span></div>',
    thread: () => `<div class="msgs" data-team="T1" data-thread="C1/${ts}"><article class="msg" id="m-${ts}"><time class="time" title="Today">8:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Thread ${ts}.</p></div></div></article><article class="msg" id="m-${ts}1"><time class="time" title="Today">8:01<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ana Ruiz</span></div><div class="body"><p>A reply.</p></div></div></article></div>`,
    box: () => `<div data-team="T1" data-thread="C1/${ts}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>`,
  };
  return ['head', 'thread', 'box'];
};
const showForm = () => {
  state.form = formHTML;
  return ['form'];
};

// cell sends open-thread from his Enter on a channel message, then has
// slk answer it in two commits by it, in order, before the page paints.
const cell = async (order) => {
  state.parts = {};
  state.form = '';
  s.push('head', 'thread', 'box', 'form');
  await reset();
  let req = null;
  state.answer = (b) => {
    if (req || b.type !== 'open-thread') return false;
    req = b;
    state.outcomes.push([b.id, 'pending']);
    s.push('outcomes');
    return true;
  };
  await sel('c-5.0');
  await press('Enter');
  await until(() => !!req, 2000);
  state.answer = null;
  if (!req) return { error: 'no open-thread was sent' };
  await holdPaint();
  state.outcomes = [...state.outcomes.filter(([i]) => i !== req.id), [req.id, 'done']];
  const commits = { form: showForm, thread: () => showThread(req.message) };
  const [first, second] = order;
  s.push(...commits[first](), 'outcomes', { by: req.id });
  await caught();
  const dueFirst = await paintOwed();
  s.push(...commits[second](), { by: req.id });
  await caught();
  const due = await paintOwed();
  const inForce = await js(HELD);
  await page.key('j', { unseen: true });
  const dueAfter = await paintOwed();
  await releasePaint();
  await sleep(300);
  const missed = !dueFirst || !due || !dueAfter || !inForce;
  const out = { ...(missed ? { error: 'the test missed its moment: no paint was owed at each commit and his key, with the hold in force' } : {}), dueFirst, due, dueAfter, inForce, held: await js('slk.holding()'), banner: (await page.banner())?.text || '' };
  await page.endHold();
  return out;
};

const merged = await cell(['form', 'thread']);
check("his request's answer in two commits before the paint, the first changing an app's form his act did not declare, the second the thread it declared: his next key holds, and the banner names the form", !merged.error && merged.held && merged.banner.includes('Your request also changed the form.'), merged);
const control = await cell(['thread', 'form']);
check('control, the other order (the thread, then the form): his next key holds, and the banner names the form', !control.error && control.held && control.banner.includes('Your request also changed the form.'), control);
done();
