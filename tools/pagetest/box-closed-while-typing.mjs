// Keys he types on after his box closed (page.js, "Keys typed on after
// his box closed"). He types in a text field, and something that is not
// his own act takes the cursor out of it: the Claude Code session stops
// where slk can run none, so its box is disabled; another slk unpins the
// thread, and the panel goes with its box; an app closes its form. The
// letters he was typing would be page keys from there (h leaves the
// panel, e settles the thread, f unpins it and stops its session, y
// allows what a session asks). So a typing key
// (one character, Space, Enter, Backspace) does nothing for up to three
// seconds after the field lost the cursor, while he has not paused a
// second since then or since his key before it, and the key dropped
// says so in a toast that goes by itself, again if the words left the
// key line. A pause of a second, Esc, a click or any key that is no
// typing ends it at once, and that key acts; after three seconds every
// key acts. It starts only from typing in a field: a key pressed
// anywhere else acts at once after slk's change (moved-keys-act.mjs),
// and so does one after a box he closed himself (Esc, his own Enter). A
// field drawn again with the cursor put back in it was never left.
// A session that stops where slk can run one closes no box (docs/fork.md,
// "A session starts on his first message"): the box stays, with his
// cursor and his words, and takes his message, so the keys he types on
// are letters in it, and Enter sends them once he has seen the change. A
// stop never puts the cursor in the box by itself. Run on lib.mjs's stub
// and headless Chrome; every name is invented.
//
//   node tools/pagetest/box-closed-while-typing.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

// unpinned is what slk draws of a thread once it is unpinned: no session
// part, its header without the pinned controls.
const state = { name: 'following', unpinned: false, outcomes: [], form: '' };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => (state.unpinned ? '' : fx(state.name, 'pinned')),
  'thread-state': () => (state.unpinned ? fx(state.name, 'thread-state').replace(' data-pinned', '').replace(/<span class="ts-session".*?<\/span><\/button><\/span>/, '') : fx(state.name, 'thread-state')),
  session: () => (state.unpinned ? '' : fx(state.name, 'session')),
  form: () => state.form,
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${id}" data-state="${st}"></i>`).join('') + '</div>',
};
// slk takes every request and says TAKES later that it is done: far inside
// what the page waits for that word (session.js, sendWaitMs), and long
// enough that a page that gave up too soon has.
const TAKES = 300; // ms
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  answersSends: true, // not after the stand-in's own short time
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'form-close') state.form = '';
    s.push('form');
    setTimeout(() => {
      state.outcomes.push([b.id, 'done']);
      s.push('outcomes');
    }, TAKES);
  },
});

const page = await browser({ width: 1600, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (await fn()) return true;
  return false;
};
if (look !== 't3') {
  check('the slk look draws no Claude Code panel: no box of it to close', true);
  done();
}
await page.asReader("slk.pinned.view('thread')");
await sleep(150);

await page.timedPresses();

const WORDS = 'The box closed while you were typing. Those keys did nothing.';
// following shows the thread followed, the panel open with its box, his
// keyboard in the thread.
const following = async () => {
  state.name = 'following';
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session [data-action="stop-session"]') && !document.getElementById('session-box').disabled`));
  await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  // Past the last toast and the page's still times.
  await sleep(1200);
  await js('slk.untoast()');
};
const inBox = async () => {
  await page.key('l');
  await page.key('i');
  await until(() => js("document.activeElement === document.getElementById('session-box')"), 1500);
};
// now is where his keys are and what the page says.
const now = () => js(`(() => {
  const f = document.getElementById('session-box');
  return {
    inBox: document.activeElement === f && !f.disabled, boxOff: f.disabled, box: f.value, inPanel: slk.session.active(),
    selected: slk.selected?.()?.id || '', says: [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|'),
    card: !!document.querySelector('#session .sp-ask')?.getClientRects().length,
  };
})()`);
const posted = (from) => s.posts.slice(from).map((p) => p.type);
const boxClosed = () => js("(() => { const f = document.getElementById('session-box'); return f.disabled || document.activeElement !== f; })()");
// closes is the session stopping where slk can run none (nothing
// continues it and nothing starts one): its box takes nothing. stops is
// it stopping where slk can run one, as name draws it: the box stays and
// takes his message.
const closes = () => {
  state.name = 'stopped-box-closed';
  s.push('pinned', 'thread-state', 'session');
};
const stops = (name = 'stopped') => {
  state.name = name;
  s.push('pinned', 'thread-state', 'session');
};
const stoppedNow = () => js("document.querySelector('#session .sp-head .st')?.textContent.trim() === 'Stopped'");
// typesThrough is him typing on, a key every 40 ms or so with no pause,
// from before slk's change to after it: letters into the box until it
// has closed, then a key every 400 ms, slow and still no pause, and word
// key by key as soon as hold says so (page.js, typedPauseMs: a second). then runs once the box has closed
// (slk's next change), with him still typing.
const typesThrough = async (change, word, { then = null, hold = async () => true } = {}) => {
  await page.key('a', { unseen: true });
  change();
  let after = 0;
  let thenRan = false;
  for (let i = 0; i < 150 && after < word.length; i++) {
    const closed = await boxClosed();
    if (closed && then && !thenRan) {
      thenRan = true;
      then();
    }
    const ready = closed && (await hold());
    await page.key(ready ? word[after] : 'a', { unseen: true });
    if (ready) after++;
    await sleep(closed ? 400 : 40);
  }
  return after === word.length;
};

// ---------- The session stops, where slk can run none, while he types in its box ----------
{
  await following();
  await inBox();
  for (const ch of 'Please ') await page.key(ch, { unseen: true });
  const before = await now();
  const from = s.posts.length;
  const typed = await typesThrough(closes, 'check');
  await sleep(150);
  const after = await now();
  const sent = posted(from);
  console.log('INFO the session stops while he types, c h e c k: ' + JSON.stringify({ before, after, sent }));
  check('the session stops where slk can run none, so its box closes while he types in it, and he types on, c h e c k: no key of them does anything (nothing is sent, his keyboard stays in the panel, the selection stays), and the page says once "The box closed while you were typing. Those keys did nothing."',
    typed && before.inBox && after.boxOff && !sent.length && after.inPanel && after.selected === before.selected && after.says === WORDS, { before, after, sent });
  // A pause of a second ends it: the next key acts.
  await sleep(1100);
  await page.key('h', { unseen: true });
  await sleep(150);
  const paused = await now();
  check('... after a pause of a second his next key acts: h takes the keyboard from the panel to the thread', !paused.inPanel, paused);
}

// ---------- What ends it at once ----------
{
  await following();
  await inBox();
  const from = s.posts.length;
  const typed = await typesThrough(closes, 'ch');
  const inPanel = (await now()).inPanel;
  await page.key('Escape', { unseen: true });
  await sleep(60);
  const esc = await now();
  // Up from the thread's last message, else down.
  const atEnd = await js("(() => { const m = [...document.querySelectorAll('#thread > .msgs .msg')]; return m.length > 0 && m[m.length - 1].id === (slk.selected?.()?.id || ''); })()");
  await page.key(atEnd ? 'k' : 'j', { unseen: true });
  await sleep(150);
  const moved = await now();
  check('... Esc ends it at once and acts (the keyboard goes from the panel back to the thread), and the letter after it acts with no pause: it moves the selection',
    typed && inPanel && !esc.inPanel && !!moved.selected && moved.selected !== esc.selected && !posted(from).length, { inPanel, esc, moved, sent: posted(from) });
}
{
  await following();
  await inBox();
  const from = s.posts.length;
  const typed = await typesThrough(closes, 'ch');
  const first = await js("document.querySelector('#thread > .msgs .msg')?.id || ''");
  await page.click(`#${first.replace(/\./g, '\\.')} .body`);
  await sleep(60);
  const clicked = await now();
  await page.key('j', { unseen: true });
  await sleep(150);
  const moved = await now();
  check('... a click ends it at once and acts (it selects the message), and the letter after it acts with no pause: j moves the selection',
    typed && clicked.selected === first && !!moved.selected && moved.selected !== first && !posted(from).length, { first, clicked, moved, sent: posted(from) });
}

// ---------- The keys that cost the most ----------
{
  await following();
  await inBox();
  const from = s.posts.length;
  const typed = await typesThrough(closes, 'hf');
  await sleep(200);
  const after = await now();
  const sent = posted(from);
  console.log('INFO h f typed through: ' + JSON.stringify({ after, sent }));
  check('... h f typed on: the keyboard stays in the panel and the thread stays pinned (no unpin-thread, which would end its session too)', typed && after.inPanel && !sent.length, { after, sent });
}
{
  // The box closes, then the session asks (one started again that wants a
  // permission): the card is on screen, past its own still time, while
  // he is still typing.
  await following();
  await inBox();
  const from = s.posts.length;
  let cardAt = 0;
  const typed = await typesThrough(closes, 'y', {
    then: () => {
      state.name = 'asks';
      s.push('pinned', 'thread-state', 'session');
    },
    hold: async () => {
      if (!cardAt && (await js("!!document.querySelector('#session .sp-ask')?.getClientRects().length"))) cardAt = Date.now();
      return !!cardAt && Date.now() - cardAt > 600;
    },
  });
  await sleep(200);
  const after = await now();
  const sent = posted(from);
  console.log('INFO y typed through with a card showing: ' + JSON.stringify({ typed, after, sent }));
  check('... y typed on while a permission card shows: nothing is answered', typed && !sent.includes('answer-session'), { after, sent });
}

// ---------- He had paused before the box closed ----------
{
  // A thinking pause in the middle of a sentence, and the session stops
  // in it: the key he presses right after is typed on all the same.
  await following();
  await inBox();
  for (const ch of 'Please ') await page.key(ch, { unseen: true });
  await sleep(1200);
  const from = s.posts.length;
  closes();
  await until(boxClosed, 900);
  await page.key('h', { unseen: true });
  await sleep(150);
  const after = await now();
  check('he pauses over a second in the box, the session stops and its box closes in the pause, and he presses h at once: it does nothing (his keyboard stays in the panel), and the page says why',
    after.boxOff && after.inPanel && after.says === WORDS && !posted(from).length, { after, sent: posted(from) });
}
{
  // The mouse moving is no leaving of the box: the letter after it is
  // typed on.
  await following();
  await inBox();
  for (const ch of 'ok') await page.key(ch, { unseen: true });
  const t0 = Date.now();
  closes();
  await until(boxClosed, 900);
  await sleep(400); // slow, and no pause
  await page.mouse(640, 320);
  await page.mouse(652, 331);
  await page.key('h', { unseen: true });
  const took = Date.now() - t0;
  await sleep(150);
  const after = await now();
  check('the box closes under his typing and the mouse moves before his next letter: h does nothing all the same, and the page says why', after.boxOff && after.inPanel && after.says === WORDS, { took, after });
}

// ---------- It ends by itself ----------
{
  // He goes on pressing j, one every 340 ms or so, never pausing a
  // second: three seconds after the box closed the keys act again. A key
  // is seen acting by a listener after the page's gate, which stops a
  // dropped one before it. The words are taken off the key line on the
  // way (as a drag's start does): the next key dropped says them again.
  // One j comes 50 ms before the three seconds end, by its own time: they
  // count from no earlier than his last key into the box.
  await following();
  await inBox();
  await js(`(window.__lost = 0, window.__seen = 0, window.__from = 0, new MutationObserver(() => { if (document.getElementById('session-box').disabled && !window.__lost) window.__lost = performance.now(); }).observe(document.getElementById('session-box'), { attributes: true, attributeFilter: ['disabled'] }), addEventListener('keydown', (e) => { if (e.key === 'j') window.__seen++; else if (!window.__lost) window.__from = e.timeStamp; }, true), 0)`);
  const typed = await typesThrough(closes, 'j');
  const keys = [];
  for (let i = 0; i < 20; i++) {
    if (i === 3) await js('slk.untoast()');
    const was = await js('({ at: Math.round(performance.now() - window.__lost), last: window.__from + 2950, seen: window.__seen })');
    const last = was.at > 2600 && !keys.some((k) => k.last);
    await page.key('j', { unseen: true, at: last ? was.last : null });
    const got = await js(`({ seen: window.__seen, says: [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|') })`);
    keys.push({ at: was.at, last, acted: got.seen > was.seen, says: got.says === WORDS });
    await sleep(300);
  }
  const early = keys.filter((k) => k.at < 2800 || k.last);
  const late = keys.filter((k) => k.at > 3100);
  console.log('INFO twenty j after the box closed: ' + JSON.stringify(keys.map((k) => `${k.at}${k.acted ? ' acts' : k.says ? ' dropped, said' : ' dropped, unsaid'}`)));
  check('he presses j twenty times, one every 340 ms or so, after the box closed under his typing: none acts in the first three seconds, and every one after them acts',
    typed && early.length >= 5 && early.every((k) => !k.acted) && late.length >= 5 && late.every((k) => k.acted), { early: early.length, late: late.length, acted: keys.filter((k) => k.acted).map((k) => k.at) });
  check('... no key is dropped while the page does not say why: the words taken off the key line are said again by the next key dropped', keys.some((k) => !k.acted) && keys.filter((k) => !k.acted).every((k) => k.says), keys.filter((k) => !k.acted && !k.says).map((k) => k.at));
}

// ---------- A field drawn again under his cursor is the same field ----------
{
  // An app's form drawn again (a new gen) has new elements, and the page
  // puts the cursor back in the field he was in: he never left it.
  await following();
  state.form = read('apps', 'form.html');
  s.push('form');
  const open = () => js("!document.querySelector('.form-shade').hidden");
  if (!(await until(open, 300))) await page.key('o', { ctrl: true });
  await until(open);
  await sleep(600);
  await page.click('.form-shade textarea');
  for (const ch of 'ab') await page.key(ch, { unseen: true });
  const field = () => js("(() => { const f = document.querySelector('.form-shade textarea'); return { text: f.value, cursor: document.activeElement === f, gen: document.querySelector('.form-shade [data-gen]')?.dataset.gen || '', says: [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|') }; })()");
  const before = await field();
  state.form = state.form.replace(/data-gen="(\d+)"/, (m, n) => `data-gen="${Number(n) + 1}"`);
  s.push('form');
  const drawn = await until(async () => (await field()).gen !== before.gen, 1500);
  for (const ch of 'cd') await page.key(ch, { unseen: true });
  await sleep(150);
  const after = await field();
  console.log('INFO the form drawn again under his typing: ' + JSON.stringify({ before, after }));
  check('slk draws his form again while he types in its field, the cursor kept in it: the letters he types next go into the field, and nothing is said',
    before.cursor && before.text.includes('ab') && drawn && after.cursor && after.text.length === before.text.length + 2 && /c/.test(after.text.replace(before.text, '') || after.text) && after.says !== WORDS, { before, after });
  await page.key('Escape');
  await until(async () => !(await open()), 1500);
}

// ---------- A box he closed himself starts nothing ----------
{
  await following();
  await inBox();
  for (const ch of 'ok') await page.key(ch, { unseen: true });
  await page.key('Escape', { unseen: true });
  await sleep(40);
  const left = await now();
  await page.key('h', { unseen: true });
  await sleep(150);
  const after = await now();
  check('he leaves the box with Esc and presses h at once: it acts (the keyboard goes from the panel to the thread), and nothing is said', !left.inBox && left.inPanel && !after.inPanel && !after.says, { left, after });
}
{
  await following();
  await inBox();
  for (const ch of 'ok') await page.key(ch, { unseen: true });
  const from = s.posts.length;
  await page.key('Enter', { unseen: true });
  const t0 = Date.now();
  closes();
  await until(boxClosed, 900);
  await page.key('h', { unseen: true });
  const took = Date.now() - t0;
  await sleep(150);
  const after = await now();
  check('he sends his words with Enter, the session stops and its box closes, and he presses h within a second of his Enter: it acts, and nothing is said (his Enter ended what he typed there)',
    took < 1000 && posted(from).includes('send-to-session') && after.boxOff && !after.inPanel && !after.says, { took, after, sent: posted(from) });
}
{
  // With Enter set to start a new line (Settings' "When writing a
  // message, Enter"; enterkey.js) his Enter in the box is typing, as
  // Shift+Enter is: it sent nothing and ended nothing.
  const setEnter = async (v) => {
    if (v === 'send') delete s.settings['page.compose_enter'];
    else s.settings['page.compose_enter'] = v;
    await js('slk.settings.refresh()');
    await until(() => js(`document.documentElement.dataset.composeEnter === '${v}'`));
  };
  await setEnter('newline');
  await following();
  await inBox();
  for (const ch of 'ok') await page.key(ch, { unseen: true });
  const from = s.posts.length;
  await page.key('Enter', { unseen: true });
  const t0 = Date.now();
  const line = (await now()).box;
  closes();
  await until(boxClosed, 900);
  await page.key('h', { unseen: true });
  const took = Date.now() - t0;
  await sleep(150);
  const after = await now();
  check('with Enter set to start a new line, he types, presses Enter, which starts a line in the box and sends nothing, the session stops and its box closes, and he presses h within a second of his Enter: h does nothing (his keyboard stays in the panel), and the page says "The box closed while you were typing. Those keys did nothing."',
    took < 1000 && line === 'ok\n' && !posted(from).length && after.boxOff && after.inPanel && after.says === WORDS, { took, line, after, sent: posted(from) });
  await setEnter('send');
}

// ---------- It never starts from a key outside a field ----------
{
  await following();
  await page.key('l');
  await sleep(100);
  const there = await now();
  await page.key('j', { unseen: true });
  const t0 = Date.now();
  closes();
  await until(() => js("document.getElementById('session-box').disabled"), 900);
  await page.key('h', { unseen: true });
  const took = Date.now() - t0;
  await sleep(150);
  const after = await now();
  check('his keyboard in the panel, not in its box: the session stops and its box closes right after his key j, and h within a second acts, nothing said', took < 1000 && there.inPanel && !there.inBox && !after.inPanel && !after.says, { took, there, after });
}

// ---------- A session that stops where slk can run one closes no box ----------
// The box stays, with his cursor and his words: what he types on is
// letters in it, whatever the letter, and nothing is dropped or said.
// slk cannot continue 'stopped' (his message starts a session) and can
// continue 'ended' (his message resumes it).
const sendStill = () => until(() => js("(() => { const b = document.querySelector('#session .sp-send'); return !!b && [b, ...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now())); })()"), 4000);
const emptyBox = () => page.asReader("(() => { const f = document.getElementById('session-box'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
{
  // His keyboard in the panel, not in its box: the stop leaves it there.
  await following();
  await emptyBox();
  await page.key('l');
  await sleep(100);
  const there = await now();
  await page.key('j', { unseen: true });
  stops();
  const stopped = await until(stoppedNow, 1500);
  await sleep(100);
  const still = await now();
  await page.key('h', { unseen: true });
  await sleep(150);
  const after = await now();
  check('his keyboard in the panel, not in its box: the session stops right after his key j, and the stop puts no cursor in the box; h then acts (the keyboard goes from the panel to the thread), nothing is typed and nothing is said',
    stopped && there.inPanel && !there.inBox && still.inPanel && !still.inBox && !after.inPanel && !after.inBox && after.box === '' && !after.says, { there, still, after });
}
{
  // His keyboard in the thread: the stop moves it nowhere.
  await following();
  await emptyBox();
  const there = await now();
  stops();
  const stopped = await until(stoppedNow, 1500);
  await sleep(100);
  const after = await now();
  check('his keyboard in the thread: the session stops, and his keyboard stays in the thread, no cursor in the box', stopped && !there.inPanel && !after.inPanel && !after.inBox, { there, after });
}
{
  // Enter, then the stop: the cursor stayed in the box after his send,
  // so the stop finds it there and leaves it there.
  await following();
  await emptyBox();
  await inBox();
  for (const ch of 'ok') await page.key(ch, { unseen: true });
  const from = s.posts.length;
  await page.key('Enter', { unseen: true });
  await sleep(60);
  const sentIt = await now();
  stops();
  const stopped = await until(stoppedNow, 1500);
  await page.key('h', { unseen: true });
  await sleep(150);
  const after = await now();
  check('he sends his words with Enter, the cursor staying in the box as after every send, then the session stops and he presses h: the cursor is in the box still, where h is a letter, and nothing is said',
    stopped && posted(from).includes('send-to-session') && sentIt.inBox && sentIt.box === '' && after.inBox && after.box === 'h' && after.inPanel && !after.says, { sentIt, after, sent: posted(from) });
}
for (const [name, sends, what] of [['ended', 'send-to-session', 'slk can continue it, so they resume it'], ['stopped', 'start-session', 'slk cannot continue it, so they start a session']]) {
  await following();
  await emptyBox();
  await inBox();
  for (const ch of 'Please ') await page.key(ch, { unseen: true });
  const before = await now();
  const from = s.posts.length;
  let through = 0; // the letters typed as slk's change came
  stops(name);
  for (let i = 0; i < 150 && !(await stoppedNow()); i++) {
    await page.key('a', { unseen: true });
    through++;
    await sleep(40);
  }
  for (const ch of 'check hfy') {
    await page.key(ch, { unseen: true });
    await sleep(40);
  }
  await sleep(150);
  const after = await now();
  const typedOn = posted(from);
  console.log(`INFO the session stops (${name}) while he types, c h e c k, h f y: ` + JSON.stringify({ before, after, through, typedOn }));
  check(`the session stops while he types in its box (${name}): the box stays, and every key he types on is a letter in it, in order (c h e c k, then h f y: none leaves the panel, unpins the thread or answers anything); nothing is sent and nothing is said`,
    before.inBox && after.inBox && !after.boxOff && after.inPanel && after.box === before.box + 'a'.repeat(through) + 'check hfy' && !typedOn.length && !after.says, { before, after, through, typedOn });
  // Once the panel has held still, Enter sends what the box holds.
  await sendStill();
  await page.key('Enter', { unseen: true });
  await until(async () => s.posts.slice(from).some((p) => p.type === sends), 1500);
  const post = s.posts.slice(from).filter((p) => /session/.test(p.type));
  await sleep(TAKES + 100);
  const end = await now();
  check(`... Enter then sends his words whole: ${what} (one ${sends} with them as its text), and the box is empty`,
    post.length === 1 && post[0].type === sends && post[0].text === after.box && end.box === '', { post, end });
  await page.key('Escape', { unseen: true });
}

// ---------- Another box that closes: an app's form ----------
{
  await following();
  state.form = read('apps', 'form.html');
  s.push('form');
  const open = () => js("!document.querySelector('.form-shade').hidden");
  if (!(await until(open, 300))) await page.key('o', { ctrl: true });
  await until(open);
  await sleep(600);
  await page.click('.form-shade textarea');
  for (const ch of 'ab') await page.key(ch, { unseen: true });
  const from = s.posts.length;
  const selected = (await now()).selected;
  // slk closes the form under his typing (the app did): he types on.
  await page.key('a', { unseen: true });
  state.form = '';
  s.push('form');
  let after = 0;
  for (let i = 0; i < 150 && after < 2; i++) {
    const closed = !(await open());
    await page.key(closed ? 'hf'[after] : 'a', { unseen: true });
    if (closed) after++;
    await sleep(closed ? 400 : 40);
  }
  await sleep(150);
  const end = await now();
  check('an app closes its form while he types in its field, and he types on, h f: no key of them does anything (nothing is sent, the thread stays pinned, the selection stays), and the page says why',
    after === 2 && !posted(from).length && end.selected === selected && end.says === WORDS, { end, sent: posted(from) });
}

// ---------- The thread is unpinned under his typing ----------
{
  // Another slk unpins the thread: its session part goes, and the panel
  // with its box.
  await following();
  await emptyBox();
  await inBox();
  const from = s.posts.length;
  const typed = await typesThrough(() => {
    state.unpinned = true;
    s.push('pinned', 'thread-state', 'session', { by: '' });
  }, 'hf');
  await sleep(200);
  const after = await js(`({ panel: document.getElementById('session').getClientRects().length > 0, says: [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|') })`);
  check('the thread is unpinned by another slk while he types in the session\'s box, and he types on, h f: the panel went with its box, no key of them does anything (nothing is sent), and the page says why',
    typed && !after.panel && !posted(from).length && after.says === WORDS, { after, sent: posted(from) });
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate skips areas=session
