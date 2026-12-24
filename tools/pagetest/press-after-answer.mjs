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
// is his answer's, not the press's. Known to fail, for still rule B:
// after delete, remove-preview, join and confirm the press lands on a
// message and acts as a press on it: nothing is sent and no toast says
// why. After hide, the Drafts question and an app's Home question the
// press is refused: those acted on what came under the pointer until
// still rule A dated every move at the frame that shows it, his own
// key's act too.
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
  addEventListener('click', (e) => { const a = e.isTrusted && e.target.closest?.('a[href]'); if (a) setTimeout(() => window.__ev.push(['link-click', now(), e.defaultPrevented ? 'prevented' : 'followed', e.detail])); }, true);
})()`;
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: initSource });

// A toast with no words shows nothing (toasts.js): it is not counted.
const toastSpy = () => js(`(() => { window.__toasts = []; window.__ev = []; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (String(x) && window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()`);
const M = (type, xy) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
// The question's answer that sends: its first button that is not Cancel.
const sendingAnswer = () => js(`(() => { const el = slk.top()?.el?.(); if (!el) return null; for (const b of el.querySelectorAll('button')) { if (slk.acting(b) !== b || b.disabled || /^cancel/i.test((b.textContent || '').trim())) continue; const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2); const h = document.elementFromPoint(x, y); if (h && (b === h || b.contains(h))) return [x, y, (b.textContent || '').trim().slice(0, 30)]; } return null; })()`);

let asked = null;
async function cell(l, rep) {
  const r = { rep, layer: l.name };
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
    const xy = a.slice(0, 2);
    r.label = a[2];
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
    await sleep(80);
    page.refusedPress('the press comes 80 ms after the answer, at its moment');
    await M('mousePressed', xy);
    await sleep(40);
    await M('mouseReleased', xy);
    await sleep(700);
    r.toasts = await js('window.__toasts');
    r.held = await js('slk.holding()');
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
const ran = rows.filter((r) => !r.error);
const line = (r) => [r.layer, r.label, `rep ${r.rep}`, `focused ${r.focused}`, `first ${r.first}`, `beyond the first answer ${JSON.stringify(r.beyond)}`, `tabs ${r.tabs}`, `held ${r.held}`, JSON.stringify(r.toasts), r.events];
const followed = (r) => /link-click#\d+ followed/.test(r.events);
const oneToast = (r) => !r.held && r.toasts.filter((t) => t === MOVED).length === 1;
const unsent = ran.filter((r) => !r.first);
check(`Enter on each question's answer that sends sends it (${ran.length} of ${rows.length} ran)`, ran.length === rows.length && !unsent.length, unsent.map(line));
const bad = ran.filter((r) => r.first && (r.beyond.length || r.tabs || followed(r) || !oneToast(r)));
check('a press 80 ms after slk answered his Enter, on what came under the pointer: sends nothing beyond the first answer, opens nothing, follows no link, holds nothing, and is refused once with the one toast', !bad.length, bad.map(line));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
