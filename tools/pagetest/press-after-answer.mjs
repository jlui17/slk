// press-after-answer: his key answers a question, and his mouse presses
// where its pointer rests 80 ms after slk's answer came. The question
// closed with slk's answer, so what lay under it is under the pointer.
// Enter, not a click, started the first act, so there is no multi-click:
// what lies under the pointer came there by slk's answer, inside the
// still time, so the press is refused once ("The page moved. Click
// again."), sends nothing beyond the first answer, follows no link, and
// holds nothing. Each of the 7 question layers, Enter on its answer that
// sends (Tab puts the focus on it first). The refusal is counted by its
// own toast: the answer's confirmation is a toast too (toasts.js), and
// is his answer's, not the press's. One case is no refusal: the press
// lands on the plain text of the very message the question was about
// (after delete, remove-preview, join and an app's confirm). That is a
// press on a message's text as anywhere: it selects the message and
// does nothing else (page.js, measure: "The message it was opened for
// stays"). A control of that message that comes under the pointer is
// refused as any other: delete's message has a file, and with the
// pointer over the part of Delete where its download link comes, the
// press is refused and the link not followed. After hide, the Drafts
// question and an app's Home question the press lands on something
// else, and is refused.
//
// PA_REPS (3), PA_QUESTIONS (split by |), PA_DEADLINE.
// Invented content, the stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, until, layers } from './layers/setup.mjs';

deadlineIn(+(process.env.PA_DEADLINE || 1_200_000));
state.refuse = () => false;
const W = 1440, H = 900;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list', 'forward-list', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list'];
const MOVED = 'The page moved. Click again.';
const REPS = +(process.env.PA_REPS || 3);
const QUESTIONS = process.env.PA_QUESTIONS ? process.env.PA_QUESTIONS.split('|') : ['delete', 'remove-preview', 'join', 'confirm', 'hide', 'view-question', 'apphome-confirm'];

// The targets of his pointer's events, and whether a link's click was
// followed (its default, read once the click's dispatch is over).
const initSource = `(() => {
  window.__ev = [];
  const now = () => Math.round(performance.now());
  const name = (t) => !t || !t.tagName ? String(t && t.nodeName) : t.tagName + (t.className && typeof t.className === 'string' ? '.' + t.className.split(' ')[0] : '') + (t.closest?.('article.msg') ? '@' + t.closest('article.msg').id : t.closest?.('[data-id], [data-team], [data-key]') ? '@' + (t.closest('[data-id], [data-team], [data-key]').dataset.id || t.closest('[data-id], [data-team], [data-key]').dataset.key || t.closest('[data-id], [data-team], [data-key]').dataset.team) : '');
  for (const ty of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) addEventListener(ty, (e) => e.isTrusted && window.__ev.push([ty, now(), name(e.target), e.detail]), true);
  // What the press landed on: the message it lies in, and whether it is
  // on a control of the page's (slk.acting).
  addEventListener('pointerdown', (e) => { if (e.isTrusted) window.__down = { msg: e.target.closest?.('article.msg')?.id || '', control: !!slk.acting(e.target) }; }, true);
  addEventListener('click', (e) => { const a = e.isTrusted && e.target.closest?.('a[href]'); if (a) setTimeout(() => window.__ev.push(['link-click', now(), e.defaultPrevented ? 'prevented' : 'followed', e.detail])); }, true);
})()`;
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: initSource });

// A toast with no words shows nothing (toasts.js): it is not counted.
const toastSpy = () => js(`(() => { window.__toasts = []; window.__ev = []; window.__down = null; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (String(x) && window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()`);
const M = (type, xy) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
// The question's answer that sends: its first button that is not Cancel.
const sendingAnswer = () => js(`(() => { const el = slk.top()?.el?.(); if (!el) return null; for (const b of el.querySelectorAll('button')) { if (slk.acting(b) !== b || b.disabled || /^cancel/i.test((b.textContent || '').trim())) continue; const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); const h = document.elementFromPoint(x, y); if (h && (b === h || b.contains(h))) return [x, y, (b.textContent || '').trim().slice(0, 30)]; } return null; })()`);

// cell answers l's question with Enter and presses the mouse 80 ms after
// slk's answer, where the pointer rests: the middle of the answer, or
// rest, a point of the answer's own box. With scout it presses nothing
// and looks instead for a point of that box where, once the question is
// gone, a control of the message the question was about lies (r.found).
let asked = null;
async function cell(l, rep, { rest = null, scout = false } = {}) {
  const r = { rep, layer: l.name, rest: !!rest };
  try {
    state.answer = null;
    asked = null;
    state.extra = {};
    await page.size(W, H);
    await page.reload();
    await page.seen();
    state.drop = new Set();
    await reset({ thread: true, w: W });
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
    await l.open();
    await caughtUp();
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
    await sleep(150);
    const a = await sendingAnswer();
    if (!a) throw new Error('no answer that sends on top');
    const xy = rest || a.slice(0, 2);
    r.label = a[2];
    // The answer's box, and that the pointer's rest is on the answer.
    const box = await js(`(() => { const b = document.elementFromPoint(${a[0]}, ${a[1]})?.closest('button'); const on = document.elementFromPoint(${xy[0]}, ${xy[1]})?.closest('button'); const q = b?.getBoundingClientRect(); return b && on === b ? [q.left, q.top, q.right, q.bottom] : null; })()`);
    if (!box) throw new Error(`the pointer's rest ${JSON.stringify(xy)} is not on the answer`);
    // The message the question was opened for, as the page names it for
    // a layer (page.js, messageOf).
    r.about = await js("(() => { const e = slk.top()?.el?.(); return e?.closest('article.msg')?.id || e?.closest('[data-of]')?.dataset.of || ''; })()");
    await M('mouseMoved', xy);
    await sleep(500);
    await toastSpy();
    const n0 = s.posts.length;
    const tabs0 = (await page.tabs()).length;
    state.answer = (b) => {
      if (asked || QUIET.includes(b.type)) return false;
      asked = b;
      return true;
    };
    // The focused answer shows its ↵.
    const focused = () => js("(document.activeElement?.textContent || '').trim().slice(0, 30)");
    const bare = (t) => t.replace(/\s*↵$/, '');
    for (let i = 0; i < 4 && bare(await focused()) !== bare(r.label); i++) await page.key('Tab');
    r.focused = await focused();
    await page.key('Enter');
    await until(() => !!asked, 600).catch(() => false);
    r.first = asked?.type || '';
    await until(async () => !(await js(`slk.top()?.name === ${JSON.stringify(l.name)}`)), 300).catch(() => false);
    if (asked) {
      state.outcomes.push([asked.id, 'done']);
      s.push('outcomes');
      await until(() => js('!slk.chosen?.()?.waiting'), 1500).catch(() => false);
    }
    if (scout) {
      r.found = await js(`(() => { const q = ${JSON.stringify(box)}; for (let j = 1; j < 4; j++) for (let i = 1; i < 16; i++) { const x = Math.round(q[0] + (q[2] - q[0]) * i / 16), y = Math.round(q[1] + (q[3] - q[1]) * j / 4); const u = document.elementFromPoint(x, y); if (u && slk.acting(u) && u.closest('article.msg')?.id === ${JSON.stringify(r.about)}) return [x, y]; } return null; })()`);
      state.answer = null;
      return r;
    }
    await sleep(80);
    page.refusedPress('the press comes 80 ms after the answer, at its moment');
    await M('mousePressed', xy);
    await sleep(40);
    await M('mouseReleased', xy);
    await sleep(700);
    r.toasts = await js('window.__toasts');
    r.held = await js('slk.holding()');
    r.down = await js('window.__down');
    r.sel = (await js('slk.selected()?.el?.id')) || '';
    r.layers = await js('slk.layers.filter((x) => x.open()).map((x) => x.name)');
    const posts = s.posts.slice(n0).filter((p) => !QUIET.includes(p.type));
    r.beyond = posts.filter((p) => p.id !== asked?.id).map((p) => `${p.type} ${p.message || p.channel || p.ts || ''}`.trim());
    r.tabs = (await page.tabs()).length - tabs0;
    const ev = await js('window.__ev');
    const t0 = ev.find((e) => e[0] === 'pointerdown')?.[1] ?? 0;
    r.events = ev.map((e) => `${e[0]}${e[3] ? '#' + e[3] : ''} ${e[2]}@${e[1] - t0}`).join(' | ');
  } catch (e) {
    r.error = String(e).slice(0, 200);
  }
  state.answer = null;
  await page.endHold().catch(() => {});
  console.log('INFO', JSON.stringify(r));
  return r;
}

const rows = [];
for (let rep = 0; rep < REPS; rep++) for (const ln of QUESTIONS) rows.push(await cell(layers.find((x) => x.name === ln), rep));
// A control of the message the question was about, under the answer once
// the question is gone: delete's message has a file, whose download link
// comes under a part of Delete. The scout finds where; the cells rest the
// pointer there.
const CONTROL = 'delete';
let scouted = null;
if (QUESTIONS.includes(CONTROL)) {
  scouted = await cell(layers.find((x) => x.name === CONTROL), 0, { scout: true });
  if (scouted.found) for (let rep = 0; rep < REPS; rep++) rows.push(await cell(layers.find((x) => x.name === CONTROL), rep, { rest: scouted.found }));
}
const ran = rows.filter((r) => !r.error);
const line = (r) => [r.layer + (r.rest ? ', the pointer over where a control of its message comes' : ''), r.label, `rep ${r.rep}`, `focused ${r.focused}`, `first ${r.first}`, `beyond the first answer ${JSON.stringify(r.beyond)}`, `tabs ${r.tabs}`, `held ${r.held}`, JSON.stringify(r.toasts), `about ${r.about || '-'}`, `landed in ${r.down?.msg || '-'}${r.down?.control ? ', on a control' : ''}`, `selected ${r.sel || '-'}`, `open ${JSON.stringify(r.layers)}`, r.events];
const followed = (r) => /link-click#\d+ followed/.test(r.events);
// quiet: the press sent nothing beyond his answer, opened no tab and no
// layer, followed no link and held nothing.
const quiet = (r) => !r.held && !r.beyond.length && !r.tabs && !followed(r) && !r.layers.length;
const refused = (r) => r.toasts.filter((t) => t === MOVED).length === 1;
// onItsText: the press landed in the message the question was about, on
// no control of it. selectsIt: the page took it as a press on that
// message's text, with no refusal.
const onItsText = (r) => !!r.about && r.down?.msg === r.about && !r.down.control;
const selectsIt = (r) => !r.toasts.includes(MOVED) && r.sel === r.about;
const unsent = ran.filter((r) => !r.first);
check(`Enter on each question's answer that sends sends it (${ran.length} of ${rows.length} ran)`, ran.length === rows.length && !unsent.length, unsent.map(line));
const answered = ran.filter((r) => r.first);
const bad = answered.filter((r) => !quiet(r) || !(onItsText(r) ? selectsIt(r) : refused(r)));
check(`a press 80 ms after slk answered his Enter, on what came under the pointer, sends nothing beyond the first answer, opens nothing, follows no link and holds nothing: it is refused once with the one toast (${answered.filter((r) => !onItsText(r)).length} cells), but on the plain text of the very message the question was about, where it selects that message and does nothing else (${answered.filter(onItsText).length} cells)`, !bad.length, bad.map(line));
// A control of that message is no text of it: one the question covered
// is refused as any other control that came under the pointer.
const onItsControl = answered.filter((r) => !!r.about && r.down?.msg === r.about && r.down.control);
if (QUESTIONS.includes(CONTROL)) {
  check(`a press that lands on a control of the message the question was about is refused once with the one toast, and follows no link (after delete, the download link of the message's file: ${onItsControl.length} cells)`,
    !scouted.error && !!scouted.found && onItsControl.length >= REPS && onItsControl.every((r) => quiet(r) && refused(r)), { scouted, cells: onItsControl.map(line) });
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
