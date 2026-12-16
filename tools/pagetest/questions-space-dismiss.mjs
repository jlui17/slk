// questions-space-dismiss: Space on a question's dismissing answer, its
// keyup 64 ms after its keydown. The answer acts at the keydown (ask.js
// takes the question out there, sending nothing), so the keyup has no
// click left and refuses nothing (page.js, spaceActed): exactly one
// result, the question closed, with no toast, no hold and nothing sent.
// Each of the 7 question layers, the focus put on the dismissing answer
// by Tab (the one whose key cap reads Esc, or the focused one when no cap
// does: join's Cancel has the focus as it opens).
//
// SD_REPS (3), SD_QUESTIONS (split by |).
// Invented content, the stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, layers } from './layers/setup.mjs';

deadlineIn(900_000);
state.refuse = () => false;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list', 'forward-list', 'jump-list', 'complete-list', 'people-list', 'profile', 'shortcut-list'];
const REPS = +(process.env.SD_REPS || 3);
const QUESTIONS = process.env.SD_QUESTIONS ? process.env.SD_QUESTIONS.split('|') : ['delete', 'remove-preview', 'join', 'confirm', 'hide', 'view-question', 'apphome-confirm'];

const toastSpy = () => js(`(() => { window.__toasts = []; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()`);
// The dismissing answer's label: the button whose key cap reads Esc, or,
// with none, the focused one (its cap reads ↵ in place of Esc: ask.js,
// marks).
const dismissLabel = () => js(`(() => { const el = slk.top()?.el?.(); if (!el) return null; for (const b of el.querySelectorAll('button')) { const t = (b.textContent || '').trim(); if (/\\s*Esc$/.test(t)) return t.replace(/\\s*Esc$/, ''); } const f = document.activeElement; return f && el.contains(f) && f.matches('button') ? (f.textContent || '').trim().replace(/\\s*↵$/, '') : null; })()`);
const bare = (t) => t.replace(/\s*(↵|Esc)$/, '');
const focused = () => js("(document.activeElement?.textContent || '').trim().slice(0, 40)");
const space = (type) => page.cdp('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, ...(type === 'keyDown' ? { text: ' ', unmodifiedText: ' ' } : {}) });

async function cell(name, rep) {
  const r = { rep, layer: name };
  try {
    await reset({ thread: true });
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
    await layers.find((x) => x.name === name).open();
    await caughtUp();
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
    await sleep(150);
    r.label = await dismissLabel();
    if (!r.label) throw new Error('no dismissing answer with Esc on top');
    // His own keys put the focus there: a focus the page put on it as
    // slk's answer opened the question (join's Cancel) is no act of his,
    // and his first key would hold for it. Tab away and back.
    if (bare(await focused()) === r.label) {
      await page.key('Tab');
      await page.key('Tab', { shift: true });
    }
    for (let i = 0; i < 5 && bare(await focused()) !== r.label; i++) await page.key('Tab');
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
    r.focused = await focused();
    if (bare(r.focused) !== r.label) throw new Error(`the focus is on "${r.focused}", not "${r.label}"`);
    await toastSpy();
    const n0 = s.posts.length;
    await space('keyDown');
    await sleep(64);
    await space('keyUp');
    await sleep(400);
    await caughtUp();
    r.open = await js(`slk.top()?.name === ${JSON.stringify(name)}`);
    r.toasts = await js('window.__toasts');
    r.held = await js('slk.holding()');
    r.sent = s.posts.slice(n0).filter((p) => !QUIET.includes(p.type)).map((p) => p.type);
  } catch (e) {
    r.error = String(e).slice(0, 200);
  }
  await page.endHold().catch(() => {});
  console.log('INFO', JSON.stringify(r));
  return r;
}

const rows = [];
for (let rep = 0; rep < REPS; rep++) for (const q of QUESTIONS) rows.push(await cell(q, rep));
const ran = rows.filter((r) => !r.error);
check(`every cell ran (${ran.length} of ${rows.length})`, ran.length === rows.length, rows.filter((r) => r.error).map((r) => [r.layer, r.rep, r.error]));
const bad = ran.filter((r) => r.open || r.toasts.length || r.held || r.sent.length);
check('Space on a question\'s dismissing answer, its keyup 64 ms later: the question closes, and nothing is toasted, held or sent', ran.length > 0 && !bad.length, bad.map((r) => [r.layer, r.label, `rep ${r.rep}`, `open ${r.open}`, `toasts ${JSON.stringify(r.toasts)}`, `held ${r.held}`, `sent ${JSON.stringify(r.sent)}`]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
