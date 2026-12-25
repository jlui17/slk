// press-key-commit: a key on a focused control is a press (page.js,
// refuse): from its keydown to its keyup it ends in exactly one result.
// The control moved, changed, lost its address or left the page: one
// toast, "The page moved. Press again."; else it acts, also when slk's
// place moved during it and left the control where it was (the page
// says nothing of that move). Space clicks at its keyup, so slk's commit given
// between its keydown and its keyup is inside the press; Enter clicks at
// its keydown, so the same commit comes after the press acted. When the
// page draws again the message that holds the keyboard focus, the focus
// goes to the control of the same identity in the new element (slk.keep,
// drawnAgain). A held Space is one key (page.js, aimed): its repeats,
// which come after slk's commit, keep the aim of its first keydown, so
// it ends as the same Space with no repeats does.
//
// The reader's keys are put on c-990's control as his own (page.asReader,
// with the channel list left); the commit is held, given after the
// keydown and applied before the keyup (before the repeats of a held
// Space, three 35 ms apart). Controls on c-990: its Block Kit
// button, its reaction. Changes: none; another person's message in the
// thread or at the end of the channel (neither his place nor his
// control); his control's address (the cursor off it); the message's
// words edited, the reaction count (his control or the message drawn
// again, the cursor kept: target only);
// the thread closed (his place only); the channel moved, or the thread
// closed with his control's address changed (both).
//
// KC_CONTROLS, KC_KEYS, KC_CHANGES, KC_DEADLINE. Invented content, the
// stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp, reload } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, until } from './layers/setup.mjs';

deadlineIn(+(process.env.KC_DEADLINE || 1_500_000));
state.refuse = () => false;
const env = (k, d) => (process.env[k] ? process.env[k].split(',') : d);
const W = 1440, H = 900;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list'];
const MOVED = 'The page moved. Press again.';

const btn = (action, label) => `<button type="button" class="btn press" data-index="0" data-block="b9" data-action="${action}" data-drawn="aa11bb22cc33dd44">${label}</button>`;
const pill = (emoji, ch, n) => `<button type="button" class="react" data-emoji="${emoji}" title=":${emoji}:" aria-pressed="false"><span class="emoji">${ch}</span>${n}</button>`;
const card = ({ id = '990', lead = 'The plan is in', buttons = btn('approve', 'Approve'), reacts = pill('tada', '🎉', 2) } = {}) => `<article class="msg" id="c-${id}.0"><time class="time" title="Today">12:20<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>${lead} <a href="https://first.example/plan" target="_blank" rel="noopener noreferrer">the plan doc</a>.</p><div class="bk"><div class="acts-bk">${buttons}</div></div><div class="reacts">${reacts}</div></div></div></article>`;
const ABOVE = card({ id: '989', lead: 'Notes from the long review on Tuesday are in', buttons: btn('approve-above', 'Approve') });
const BELOW = card({ id: '991', lead: 'Notes from the long review on Tuesday are in', buttons: btn('approve-below', 'Approve') });
const around = (mid) => ABOVE + mid + BELOW;
const ORIGINAL = around(card());
const LATER = card({ id: '992', lead: 'One more thing on the plan from Ana', buttons: btn('approve-later', 'Approve') });
const THREAD_NEW = '<article class="msg" id="t-993.0"><time class="time" title="Today">12:21<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Ana Ruiz</span></div><div class="body"><p>Agreed, ship it Friday.</p></div></div></article>';
state.extra = { channel: ORIGINAL };

const initSource = `(() => {
  window.__held = []; window.__holdCommits = false;
  const OwnES = window.EventSource;
  window.EventSource = class extends OwnES {
    addEventListener(type, fn, opts) {
      if (type !== 'commit') return super.addEventListener(type, fn, opts);
      return super.addEventListener(type, (e) => (window.__holdCommits ? window.__held.push([fn, this, e.data]) : fn.call(this, e)), opts);
    }
  };
  window.__releaseCommits = () => {
    window.__holdCommits = false;
    for (const [fn, es, data] of window.__held.splice(0)) fn.call(es, new MessageEvent('commit', { data }));
  };
  const ownFetch = window.fetch;
  window.fetch = function (url, ...rest) {
    if (window.__commitsBody && String(url).startsWith('commits?since=')) {
      const b = window.__commitsBody;
      window.__commitsBody = null;
      return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(b)) });
    }
    return ownFetch.call(this, url, ...rest);
  };
})()`;
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: initSource });
await reload();

const controls = {
  'its Block Kit button': { q: '#col-chan [id="c-990.0"] button.press', sends: 'press', swapped: around(card({ buttons: btn('reject', 'Approve') })) },
  'its reaction': { q: '#col-chan [id="c-990.0"] .reacts .react', sends: 'react', swapped: around(card({ reacts: pill('fire', '🔥', 2) })) },
};
const keys = {
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  'Space held': { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ', repeats: 3 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
};
const chan = (html) => () => { state.extra = { ...state.extra, channel: html }; s.push('channel', { by: '' }); };
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const changes = {
  'no change': { kind: 'none' },
  "another person's message in the thread": { kind: 'neither', run: () => { state.extra = { ...state.extra, thread: THREAD_NEW }; s.push('thread', { by: '' }); } },
  "another person's message at the end of the channel": { kind: 'neither', run: chan(ORIGINAL + LATER) },
  "slk changes the focused control's address": { kind: 'cursor', run: (c) => chan(c.swapped)() },
  "another person's edit of the message's words": { kind: 'target', run: chan(around(card({ lead: 'The plan is up' }))) },
  "the reaction count on the message goes from 2 to 3": { kind: 'target', run: chan(around(card({ reacts: pill('tada', '🎉', 3) }))) },
  'slk closes the thread': { kind: 'place', run: () => { state.thread = false; s.push('head', 'thread', 'box', { by: '' }); } },
  'slk moves the channel': { kind: 'both', run: () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' }); } },
  "slk closes the thread and changes the focused control's address": { kind: 'both', run: (c) => { state.thread = false; state.extra = { ...state.extra, channel: c.swapped }; s.push('head', 'thread', 'box', 'channel', { by: '' }); } },
};
const CONTROLS = env('KC_CONTROLS', Object.keys(controls));
const KEYS = env('KC_KEYS', Object.keys(keys));
const CHANGES = env('KC_CHANGES', Object.keys(changes));

const toastSpy = () => js(`(() => { window.__toasts = []; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()`);
const focusNow = () => js("(() => { const a = document.activeElement; return a && a !== document.body ? [a.closest('article.msg')?.id || '', slk.identity(a), a.isConnected] : ['', 'body', true]; })()");

async function fresh() {
  await js('(window.__releaseCommits?.(), window.__commitsBody = null, 0)').catch(() => {});
  if ((await js('innerWidth + "x" + innerHeight')) !== `${W}x${H}`) await page.size(W, H);
  state.extra = { channel: ORIGINAL };
  await reload();
  state.drop = new Set();
  await reset({ thread: true, w: W });
  s.push('channel');
  await caughtUp();
  await page.endHold();
}

async function cell(cn, kn, chn) {
  const c = controls[cn], k = keys[kn], ch = changes[chn];
  const r = { control: cn, key: kn, change: chn, kind: ch.kind };
  try {
    await fresh();
    await js('slk.seenPaint?.() || 0');
    if (!(await js(`!!document.querySelector(${JSON.stringify(c.q)})`))) throw new Error('the control is not on the page');
    await page.asReader(`(slk.list.leave(), document.querySelector(${JSON.stringify(c.q)}).focus())`);
    r.focusBefore = await focusNow();
    await toastSpy();
    const n0 = s.posts.length;
    let v = null;
    if (ch.run) {
      await js('(window.__holdCommits = true, window.__held = [], 0)');
      const v0 = s.version;
      ch.run(c);
      v = s.version;
      if (!(await until(() => js('window.__held.length > 0'), 3000))) throw new Error("slk's commit did not reach the page");
      const body = await (await fetch(new URL(`commits?since=${v0}`, await js('location.href')))).text();
      await js(`(window.__commitsBody = ${JSON.stringify(body)}, 0)`);
    }
    const { repeats = 0, ...down } = k;
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...down, unmodifiedText: k.text });
    if (ch.run) {
      await js('(window.__releaseCommits(), 0)');
      r.applied = !!(await until(() => js(`[...slk.parts.values()].some((p) => (p.seen || 0) >= ${v})`), 2000));
    } else r.applied = true;
    for (let i = 0; i < repeats; i++) {
      await sleep(35);
      await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...down, unmodifiedText: k.text, autoRepeat: true });
    }
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.windowsVirtualKeyCode });
    await sleep(500);
    r.toasts = await js('window.__toasts');
    r.held = await js('slk.holding()');
    r.cause = r.held ? await js("document.getElementById('held')?.dataset?.cause || ''") : '';
    r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !QUIET.includes(t));
    r.focusAfter = await focusNow();
    r.drawnAgain = await js(`(() => { const m = document.querySelector('#col-chan [id="c-990.0"]'); return !!m && !m.contains(document.activeElement) && ${JSON.stringify(r.focusBefore[0])} === 'c-990.0'; })()`);
  } catch (e) {
    r.error = String(e).slice(0, 200);
  }
  await page.endHold();
  console.log('INFO', JSON.stringify(r));
  return r;
}

const rows = [];
for (const cn of CONTROLS) for (const kn of KEYS) for (const chn of CHANGES) rows.push(await cell(cn, kn, chn));

const ran = rows.filter((r) => !r.error && r.applied);
const line = (r) => [r.control, r.key, r.change, `sent ${JSON.stringify(r.sent)}`, `held ${r.held}${r.held ? ' (' + r.cause + ')' : ''}`, JSON.stringify(r.toasts), `focus ${r.focusBefore?.join(' ')} -> ${r.focusAfter?.join(' ')}`];
const sends = (r) => JSON.stringify(r.sent) === JSON.stringify([controls[r.control].sends]);
const refusals = (r) => r.toasts.filter((t) => t.startsWith('The page moved.')).length;
check(`(listed for reading) every key press (${rows.length}, ${ran.length} ran with the commit applied before the keyup)`, true, rows.map((r) => (r.error ? [r.control, r.key, r.change, 'ERROR ' + r.error] : line(r))));
check('every commit was applied between the keydown and the keyup', rows.every((r) => r.error || r.applied), rows.filter((r) => !r.error && !r.applied).map(line));
const focused = rows.filter((r) => !r.error && r.focusBefore?.[0] !== 'c-990.0');
check("every cell starts with the reader's keys on c-990's control", !focused.length, focused.map(line));
// Acts: with no change, or a change that moved neither his place nor his
// control, Space and Enter send the control's request once and say nothing.
const acts = ran.filter((r) => ['none', 'neither'].includes(r.kind));
const actsBad = acts.filter((r) => !sends(r) || r.toasts.length || r.held);
check(`a change that moved neither his place nor his control: the key acts, once, and nothing is said or held (${acts.length})`, acts.length && !actsBad.length, actsBad.map(line));
// Space, held or not: its press spans the commit.
const space = ran.filter((r) => r.key.startsWith('Space'));
const target = space.filter((r) => r.kind === 'target');
const targetBad = target.filter((r) => r.sent.length || refusals(r) !== 1 || !r.toasts.includes(MOVED) || r.held);
check(`Space, slk changed his control or drew its message again during the press: one toast "${MOVED}", nothing sent, no hold (${target.length})`, target.length && !targetBad.length, targetBad.map(line));
// His control's address changed: no control of its identity is drawn
// again, and the cursor leaves it: refused once, as when slk changed the
// control, and nothing else is said.
const cursor = space.filter((r) => r.kind === 'cursor');
const cursorBad = cursor.filter((r) => r.sent.length || refusals(r) !== 1 || !r.toasts.includes(MOVED) || r.held);
check(`Space, slk changed his control's address during the press, the cursor off it: one toast "${MOVED}", nothing sent (${cursor.length})`, cursor.length && !cursorBad.length, cursorBad.map(line));
// slk moved his place during the press (it closed the thread, or moved
// the channel): the page says nothing of that. Where his control is still
// there with the cursor on it, Space presses it, once (slk judges the
// request's place as it does any request's); where the move took or
// changed his control, the press is refused once.
const place = space.filter((r) => ['place', 'both'].includes(r.kind));
const kept = (r) => r.focusAfter?.[0] === r.focusBefore?.[0] && JSON.stringify(r.focusAfter?.[1]) === JSON.stringify(r.focusBefore?.[1]);
const placeBad = place.filter((r) => r.held || (kept(r) ? !sends(r) || r.toasts.length : r.sent.length || refusals(r) !== 1 || !r.toasts.includes(MOVED)));
check(`Space, slk moved his place during the press (alone or with his control): where his control stayed under the cursor it is pressed once and nothing is said; where the move took or changed it, one toast "${MOVED}" and nothing sent (${place.length}, ${place.filter(kept).length} with the control kept)`, place.length && place.some(kept) && place.some((r) => !kept(r)) && !placeBad.length, placeBad.map(line));
// Enter acted at its keydown, before the commit: what came after is no
// refusal of it.
const enter = ran.filter((r) => r.key === 'Enter' && r.kind !== 'none' && r.kind !== 'neither');
const enterBad = enter.filter((r) => !sends(r) || refusals(r));
check(`Enter acted at its keydown, before the commit: its request sent once, no "The page moved." (${enter.length})`, enter.length && !enterBad.length, enterBad.map(line));
check('(listed for reading) Enter with a commit after it', true, enter.map(line));
// The focus on a message drawn again: on the control of the same identity
// in the new element.
const redrawn = ran.filter((r) => r.kind === 'target' && r.change !== "slk changes the focused control's address" && !(r.control === 'its reaction' && r.change.startsWith('the reaction count')));
const redrawnBad = redrawn.filter((r) => r.focusAfter?.[0] !== 'c-990.0' || r.focusAfter?.[1] !== r.focusBefore?.[1] || !r.focusAfter?.[2]);
check(`the message holding the focus drawn again: the focus is on the control of the same identity in it (${redrawn.length})`, redrawn.length && !redrawnBad.length, redrawnBad.map(line));
check('(listed for reading) the focus after a change to the focused control itself (its address, its count)', true, ran.filter((r) => ['target', 'cursor'].includes(r.kind) && !redrawn.includes(r)).map(line));
check(`no cell errors (${rows.filter((r) => r.error).length} of ${rows.length})`, !rows.some((r) => r.error), rows.filter((r) => r.error).map((r) => [r.control, r.key, r.change, r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
