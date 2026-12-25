// He stops the Claude Code session that follows the open thread, each
// way the page offers (session.js, threadstate.js): End session by a
// click or by X, the panel hidden by s, by its chip or by its own button,
// and the thread unpinned. slk's answer comes as slk sends it: a stop is
// taken at once (pending) and the panel's new state comes in a later
// commit of slk's own, by no request. After each, his next key does what
// that key does where the keyboard is, and the page says nothing about
// slk having moved. A stop closes no box where slk can run a session
// (docs/fork.md, "A session starts on his first message"): End session
// clicked with his cursor in the panel's box leaves the cursor there, and
// his next keys are letters in it. Run on lib.mjs's stub and headless
// Chrome; every name is invented.
//
//   node tools/pagetest/session-stop-keys.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

// unpinned is what slk draws of a thread once it is unpinned: no session
// part, its header without the pinned controls.
const state = { name: 'following', unpinned: false, outcomes: [] };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => (state.unpinned ? '' : fx(state.name, 'pinned')),
  'thread-state': () => (state.unpinned ? fx(state.name, 'thread-state').replace(' data-pinned', '').replace(/<span class="ts-session".*?<\/span><\/button><\/span>/, '') : fx(state.name, 'thread-state')),
  session: () => (state.unpinned ? '' : fx(state.name, 'session')),
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${id}" data-state="${st}"></i>`).join('') + '</div>',
};
// slk's answers: a stop is pending until the claude host says it stopped
// (pageStopSession), an unpin is done in its own commit, and what either
// changes of the panel comes later, by no request.
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'stop-session') {
      state.outcomes.push([b.id, 'pending']);
      s.push('outcomes');
      setTimeout(() => {
        state.name = 'stopped';
        state.outcomes = state.outcomes.map(([id, st]) => (id === b.id ? [id, 'done'] : [id, st]));
        s.push('pinned', 'thread-state', 'session', 'outcomes', { by: '' });
      }, 300);
      return;
    }
    state.outcomes.push([b.id, 'done']);
    if (b.type === 'unpin-thread') {
      s.push('outcomes');
      setTimeout(() => {
        state.unpinned = true;
        s.push('pinned', 'thread-state', 'session', { by: '' });
      }, 300);
      return;
    }
    s.push('outcomes');
  },
});

const page = await browser({ width: 1600, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// following shows the thread followed again, the panel open, his keyboard
// in the thread, nothing held.
const following = async () => {
  state.name = 'following';
  state.unpinned = false;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && document.querySelector('#head .ts-controls')?.dataset.for === ${JSON.stringify(OPEN)}`));
  await sleep(300);
  await page.endHold();
  await page.asReader(`(slk.session.unhide(${JSON.stringify(OPEN)}), slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)`);
  s.push('session');
  const shows = await until(() => js("document.getElementById('session').getClientRects().length > 0 && !!document.querySelector('#session [data-action=\"stop-session\"]')"));
  if (!shows) throw new Error('the panel of the followed thread does not show');
  await page.endHold();
  await page.asReader('(slk.session.leave(), slk.focusColumn(thread), true)');
  await sleep(700);
};
// said is what the page says now about slk moving or his keys: the hold's
// banner, and every toast.
const said = () => js(`(() => {
  const held = document.getElementById('held');
  return {
    held: typeof slk.holding === 'function' ? !!slk.holding() : false,
    banner: held && !held.hidden ? held.textContent.replace(/\\s+/g, ' ').trim() : '',
    toasts: [...document.querySelectorAll('.toast')].filter((t) => t.getClientRects().length).map((t) => t.textContent.trim()),
    keysInPanel: slk.session.active(),
    cursor: document.activeElement === document.body ? 'body' : document.activeElement.id || document.activeElement.className || document.activeElement.tagName,
    box: document.getElementById('session-box')?.value ?? '',
    selected: slk.selected?.()?.id || '', at: slk.keyboardAt().slice(-120), talkTop: document.querySelector('#session .sp-scroll')?.scrollTop ?? -1,
    hints: [...document.querySelectorAll('#hints > *')].map((h) => h.textContent.replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 6),
  };
})()`);

if (look !== 't3') {
  check('the slk look draws no Claude Code panel: nothing to stop', true);
  done();
}

await page.timedPresses();
await page.asReader("slk.pinned.view('thread')");
await sleep(150);

// Each way he can stop the following, from where his keyboard can be.
const inPanel = async () => {
  await page.key('l');
  await sleep(150);
};
const inBox = async () => {
  await page.key('l');
  await page.key('i');
  await sleep(150);
};
const ways = [
  // typesOn: the box stays with his cursor in it, so his next keys type.
  { name: 'a click on End session, his cursor in the panel\'s box', sends: 'stop-session', before: inBox, typesOn: true, press: () => page.click('#session [data-action="stop-session"]') },
  { name: 'a click on the header\'s Claude Code chip, his cursor in the panel\'s box', sends: '', before: inBox, press: () => page.click('#head .ts-chip') },
  { name: 'a click on the panel\'s own hide button, his cursor in the panel\'s box', sends: '', before: inBox, press: () => page.click('#session .sp-head [data-action="panel"]') },
  { name: 'the thread unpinned by a click, his cursor in the panel\'s box', sends: 'unpin-thread', before: inBox, press: () => page.click('#head .ts-controls [data-action="unpin-thread"]') },
  { name: 'a click on End session, his keyboard in the thread', sends: 'stop-session', press: () => page.click('#session [data-action="stop-session"]') },
  { name: 'a click on End session, his keyboard in the panel', sends: 'stop-session', before: inPanel, press: () => page.click('#session [data-action="stop-session"]') },
  { name: 'X, his keyboard in the panel', sends: 'stop-session', before: inPanel, press: () => page.key('X') },
  { name: 's on the thread, which hides the panel', sends: '', press: () => page.key('s') },
  { name: 's in the panel, which hides it', sends: '', before: inPanel, press: () => page.key('s') },
  { name: 'a click on the header\'s Claude Code chip, which hides the panel', sends: '', press: () => page.click('#head .ts-chip') },
  { name: 'a click on the panel\'s own hide button, his keyboard in the panel', sends: '', before: inPanel, press: () => page.click('#session .sp-head [data-action="panel"]') },
  { name: 'the thread unpinned by a click, his keyboard in the panel', sends: 'unpin-thread', before: inPanel, press: () => page.click('#head .ts-controls [data-action="unpin-thread"]') },
  { name: 'the thread unpinned by a click, his keyboard in the thread', sends: 'unpin-thread', press: () => page.click('#head .ts-controls [data-action="unpin-thread"]') },
];
for (const w of ways) {
  await following();
  await w.before?.();
  const from = s.posts.length;
  const before = await said();
  await w.press();
  await sleep(120);
  const rightAfter = await js(`JSON.stringify({ chose: (slk.chosen()?.key || '').slice(-95), keysAt: slk.keyboardAt().slice(-95), cursor: document.activeElement === document.body ? 'body' : document.activeElement.id })`);
  // slk's later commit is in, and on screen, well before his next key.
  await sleep(1500);
  const after = await said();
  // His case as he sees it (the first way): after his click, and after
  // his next key below.
  if (w === ways[0]) await page.shot('end-session-after-his-click.png');
  const sent = s.posts.slice(from).map((p) => p.type);
  // His next two keys: with his cursor in the panel's box still, h and k
  // are letters in it; with his keyboard in the panel, h takes it to the
  // thread and k moves the selection there; in the thread, the first
  // moves the selection (up from the last message, else down) and the
  // second moves it back.
  const atEnd = await js("(() => { const m = [...document.querySelectorAll('#thread > .msgs .msg')]; return m.length > 0 && m[m.length - 1].id === (slk.selected?.()?.id || ''); })()");
  if (after.keysInPanel) await page.key('h');
  else await page.key(atEnd ? 'k' : 'j');
  await sleep(200);
  const afterKey = await said();
  if (w === ways[0]) await page.shot('end-session-after-his-next-key.png');
  await page.key(after.keysInPanel || !atEnd ? 'k' : 'j');
  await sleep(200);
  const end = await said();
  const typed = after.cursor === 'session-box' && end.cursor === 'session-box' && end.box === `${after.box}hk`;
  const acted = w.typesOn ? typed : !typed && (after.keysInPanel ? !afterKey.keysInPanel : afterKey.selected !== after.selected) && !!end.selected && (end.selected !== afterKey.selected || !afterKey.selected);
  const brief = (x) => `${x.held ? 'HELD ' : ''}${x.banner ? `"${x.banner}" ` : ''}${x.toasts.length ? `toasts ${JSON.stringify(x.toasts)} ` : ''}cursor ${x.cursor}, ${x.keysInPanel ? 'keys in the panel' : 'keys in the thread'}`;
  console.log(`INFO ${w.name}: 120 ms after the press ${rightAfter}`);
  console.log(`INFO ${w.name}: before: ${brief(before)} | after slk's answer: ${brief(after)} | after his next key: ${brief(afterKey)} | after the one after: ${brief(end)}`);
  check(`${w.name}: ${w.sends ? `it sends ${w.sends}, ` : 'it sends nothing, '}slk's answer comes, and the page says nothing of slk moving and holds no key: his next two keys ${w.typesOn ? 'are letters in the box, where his cursor still is' : 'act'}`,
    JSON.stringify(sent) === JSON.stringify(w.sends ? [w.sends] : []) && !after.held && !after.banner && !afterKey.held && !afterKey.banner && !end.held && !end.banner
    && ![...after.toasts, ...afterKey.toasts, ...end.toasts].some((t) => /slk moved|The page moved|Keys held/.test(t)) && acted,
    { sent, before, after, afterKey, end });
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
