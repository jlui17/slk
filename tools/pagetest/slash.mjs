// A send or a reply whose text is a slash command is a request that may
// move slk's place (page.js, movesPlace; slk's parseSlashCommand): /open,
// /join, /msg and /dm switch the conversation, in the send's own commit.
// Until slk answers, the keys wait: what he presses does nothing, and
// the line says Sending…. A refused /open moved nothing: the keys act
// where he was, and slk's reason shows under the box. Text that only
// starts with a slash is a plain send. Invented content.
import { check, page, reset, caughtUp, line } from './holdwalk/table.mjs';
import { state, s, js, until } from './layers/setup.mjs';
import { done, sleep } from './lib.mjs';

const CHAN_BOX = '#col-chan textarea';
const held = () => js('slk.holding()');
const waiting = () => js('slk.chosen()?.waiting || ""');
const placeKey = () => js('slk.keyboardAt()');
const shown = () => js("document.querySelector('#channel .msgs')?.dataset.thread || ''");
const boxText = (sel) => js(`document.querySelector('${sel}').value`);
const settled = async () => {
  await caughtUp();
  await sleep(150);
  return { held: await held(), waiting: await waiting(), same: (await js('slk.chosen()?.key || ""')) === (await placeKey()), shown: await shown() };
};
// sending has the reader type text into the box sel and press Enter; slk
// answers the send or reply with answer(b), and the id comes back.
async function sending(text, answer, sel = CHAN_BOX) {
  let id = '';
  state.answer = (b) => (b.type === 'send' || b.type === 'reply') && ((id = b.id), answer(b), true);
  await page.asReader(`document.querySelector('${sel}').focus()`);
  await page.type(text);
  await page.key('Enter');
  await until(() => id !== '', 2000);
  state.answer = null;
  return id;
}
const outcome = (id, st, why = '') => {
  state.outcomes = state.outcomes.filter(([x]) => x !== id);
  state.outcomes.push([id, st, why]);
};
// runs is slk taking /open: the send pending in its own commit, and the
// switch a moment later (switches).
const runs = (ms) => (b) => {
  outcome(b.id, 'pending');
  s.push('outcomes', { by: b.id });
  setTimeout(() => switches(b.id), ms);
};
// switches is slk running /open: the conversation switch lands in the
// send's own commit, which moves slk's place counter.
const switches = (id) => {
  state.conv = 'C2';
  outcome(id, 'done');
  s.push('channel-head', 'channel', 'channel-box', 'outcomes', { by: id, place: s.place + 1 });
};
const back = async () => {
  await page.endHold();
  Object.assign(state, { conv: 'C1', th: '' });
};

// ---------- /open #launches: the keys wait for it ----------
{
  await reset();
  const posted = s.posts.length;
  const id = await sending('/open #launches', runs(900));
  const p = s.posts.slice(posted).find((b) => b.id === id);
  check('/open #launches in the channel\'s box goes to slk as a send of that text', p?.type === 'send' && p.text === '/open #launches', p);
  await until(async () => (await waiting()) === id, 1000);
  // slk took it pending, which empties the box, as slk's own.
  await until(async () => (await boxText(CHAN_BOX)) === '', 1000);
  const placeBefore = await placeKey();
  const textBefore = await boxText(CHAN_BOX);
  for (const k of ['j', 'k', 'x', 'Enter']) await page.key(k);
  await sleep(100);
  const during = { waiting: await waiting(), place: await placeKey(), text: await boxText(CHAN_BOX), line: await line(), posts: s.posts.slice(posted).filter((b) => b.id !== id && !['draft', 'look', 'complete-list'].includes(b.type)).map((b) => b.type) };
  check('keys pressed after /open #launches and before slk answers do nothing: the keys wait for it, and type nothing', during.waiting === id && during.place === placeBefore && during.text === textBefore && !during.posts.length, during);
  check('... and the line says Sending…', during.line.join(' ').includes('Sending…'), during.line);
  await until(async () => (await shown()) === 'C2/', 3000);
  const got = await settled();
  check('/open lands in the send\'s own commit, moving slk\'s place: it is his, nothing held, and the keys act where it left them', !got.held && !got.waiting && got.same && got.shown === 'C2/', got);
  await back();
}

// ---------- A refused /open: in place ----------
{
  await reset();
  const why = 'There is no channel named #nowhere.';
  const id = await sending('/open #nowhere', (b) => {
    outcome(b.id, 'refused', why);
    s.push('outcomes', { by: b.id });
  });
  await until(async () => !(await waiting()), 2000);
  const got = await settled();
  const note = await js("document.querySelector('#col-chan .dock .box ~ .note:not(.fnote)').textContent");
  check('/open #nowhere refused in its own commit, slk\'s place as it was: nothing held, the keys act where he was, and slk\'s reason shows under the box', !got.held && !got.waiting && got.same && (await placeKey()).includes('col-chan>textarea') && got.shown === 'C1/' && note === why, { ...got, note, id });
  await back();
}

// ---------- Text that only starts with a slash ----------
{
  await reset();
  const text = '/usr/bin is where it lives';
  const id = await sending(text, (b) => {
    outcome(b.id, 'pending');
    s.push('outcomes', { by: b.id });
  });
  const p = s.posts.find((b) => b.id === id);
  await caughtUp();
  check(`"${text}" is no slash command to slk (parseSlashCommand): a plain send, nothing waits for it`, p?.text === text && !(await js('slk.movesPlace(' + JSON.stringify(p) + ')')) && !(await waiting()) && !(await held()), { p, waiting: await waiting() });
  await back();
}

// ---------- A reply with /open ----------
{
  await reset();
  const posted = s.posts.length;
  const id = await sending('/open #launches', runs(600), '#box');
  const p = s.posts.slice(posted).find((b) => b.id === id);
  await until(async () => (await waiting()) === id, 1000);
  const w = await waiting();
  await page.key('j');
  await sleep(50);
  const ln = await line();
  await until(async () => (await shown()) === 'C2/', 3000);
  const got = await settled();
  check('/open #launches in the thread\'s box: a reply slk runs as a command, the keys wait for it (Sending…), and it lands as his', p?.type === 'reply' && w === id && ln.join(' ').includes('Sending…') && !got.held && !got.waiting && got.same, { p, w, ln, ...got });
  await back();
}

// ---------- How slk settles /open: the stub's own rule ----------
// slk settles a mover in the commit of its move, by it (landsLater, internal/ui): the
// stub does so by default. He types "hello" and Enter 150 ms after his
// /open: the switch came with the settle, his keys followed it (his own
// request), and "hello" goes to C2, where the page shows him.
const sentSince = (n) => s.posts.slice(n).filter((p) => !['draft', 'look', 'complete-list', 'draft-preview'].includes(p.type)).map((p) => `${p.type} ${p.channel}/ ${p.text}`);
{
  await reset();
  state.answer = (b) => b.type === 'send' && b.text.startsWith('/open') && ((state.conv = 'C2'), s.push('channel-head', 'channel', 'channel-box', { by: b.id }), true);
  await page.asReader(`document.querySelector('${CHAN_BOX}').focus()`);
  await page.type('/open #launches');
  const n0 = s.posts.length;
  await page.key('Enter');
  await sleep(150);
  await page.type('hello');
  await page.key('Enter');
  await sleep(600);
  state.answer = null;
  const sent = sentSince(n0);
  const got = await settled();
  check('slk\'s rule, the stub\'s default: /open settles in the commit of its switch; "hello" 150 ms after goes to C2, where the page shows him', sent.join('|') === 'send C1/ /open #launches|send C2/ hello' && !got.held && got.shown === 'C2/', { sent, ...got });
  await back();
}
// slk's split order, named (splitSettle): Slack's answer settles /open
// first, the switch lands 400 ms later. "hello" 150 ms after the /open
// goes to C1's box, where his keys still were and the page showed him;
// the switch after it is no longer his last act's: the page follows it
// and says nothing, and the box, which his own /open pointed at C2,
// sends his next text there with no refusal.
{
  await reset();
  s.splitSettle = true;
  let id = '';
  // slk takes the plain sends too (the stub refuses what a check does
  // not answer, and a refused send's words go back into its box).
  state.answer = (b) => b.type === 'send' && (b.text.startsWith('/open')
    ? ((id = b.id), setTimeout(() => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', { by: id }); }, 400), true)
    : (outcome(b.id, 'done'), s.push('outcomes', { by: b.id }), true));
  await page.asReader(`document.querySelector('${CHAN_BOX}').focus()`);
  await page.type('/open #launches');
  const n0 = s.posts.length;
  await page.key('Enter');
  await sleep(150);
  await page.type('hello');
  await page.key('Enter');
  await until(async () => (await shown()) === 'C2/', 3000);
  const sent = sentSince(n0);
  const got = await settled();
  const words = await js("document.body.innerText.match(/Keys held|on its own|Not sent: [^.]*\\./g) || []");
  // The stub's box part never empties, where slk's does once it took a
  // send: the check empties the box before his next text.
  await js(`(() => { const b = document.querySelector('${CHAN_BOX}'); b.value = ''; b.dispatchEvent(new Event('input')); })()`);
  const n1 = s.posts.length;
  await page.type('there');
  await page.key('Enter');
  await sleep(300);
  await caughtUp();
  const next = sentSince(n1);
  state.answer = null;
  check('slk\'s split order (named): /open settled before its switch; "hello" 150 ms after goes to C1, where the page showed him; the switch he asked for then shows C2, the page says nothing of slk moving, and his next text goes to C2, unrefused: the switch is his own', sent.join('|') === 'send C1/ /open #launches|send C1/ hello' && got.shown === 'C2/' && !words.length && next.join('|') === 'send C2/ there', { sent, ...got, words, next });
  await back();
  s.splitSettle = false;
}
// The split order unnamed: the stub settled /open in its first handledMs
// (it moved nothing then), and its switch 400 ms later is no commit slk
// makes under its rule. The stub refuses to push it (it throws), so no
// check gets the split order without naming it.
{
  await reset();
  let threw = '';
  state.answer = (b) => b.type === 'send' && b.text.startsWith('/open') && (setTimeout(() => {
    state.conv = 'C2';
    try {
      s.push('channel-head', 'channel', 'channel-box', { by: b.id });
    } catch (e) {
      threw = e.message;
    }
  }, 400), true);
  await page.asReader(`document.querySelector('${CHAN_BOX}').focus()`);
  await page.type('/open #launches');
  await page.key('Enter');
  await until(() => threw !== '', 2000);
  state.answer = null;
  check('slk\'s split order unnamed: the stub will not push the switch of a request it settled already', /moves slk's place after the stub settled it/.test(threw), threw);
  await back();
}

await reset();
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
