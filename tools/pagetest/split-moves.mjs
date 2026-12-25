// Moves slk splits over commits of one request (page.js, slk.watchTyping;
// columns.js, threadOpened). A link to a parent with replies, in a
// conversation slk has not loaded: the switch lands and settles the
// request, and the thread opens in a later commit of the same request.
// A link button on an app's Home: Slack's answer to the click and the
// link's switch come in commits of the press, in either order, and the
// thread opens after the switch. With no act of the reader's between,
// every one is his, and the keyboard goes where slk's focus goes: it
// stays in the conversation for a link in a message (slk keeps its focus
// for a link the page opened, threadPage.linkNav), and goes to the
// thread for a link button (slk's focus goes to the thread it opens).
// When he acted between, a later commit is no longer his last act's:
// the page follows it and says nothing, and his next key acts where the
// keyboard then is. Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, until, sel, showView } from './layers/setup.mjs';
import { done, sleep } from './lib.mjs';

const held = () => js('slk.holding()');
// said is what the page says of slk moving; selIn is the message
// selected in a column.
const said = () => js("document.body.innerText.match(/Keys held|on its own/g) || []");
const selIn = (col) => js(`document.querySelector('#${col} .msg.sel')?.id || ''`);
const waiting = () => js('slk.chosen()?.waiting || ""');
const settled = async () => {
  await caughtUp();
  await sleep(150);
  return {
    held: await held(),
    waiting: await waiting(),
    same: (await js('slk.chosen()?.key || ""')) === (await js('slk.keyboardAt()')),
    col: await js("slk.col?.id || ''"),
    thread: await js("document.querySelector('#thread .msgs')?.dataset.thread || ''"),
  };
};
const outcome = (id, st) => {
  state.outcomes = state.outcomes.filter(([x]) => x !== id);
  state.outcomes.push([id, st]);
};
// asked has the reader's act post a request of type, which slk takes
// pending in its own commit; the id comes back once the keys wait for it.
async function asked(type, act) {
  let id = '';
  state.answer = (b) => b.type === type && ((id = b.id), outcome(b.id, 'pending'), s.push('outcomes', { by: b.id }), true);
  await act();
  await until(() => id !== '', 2000);
  await until(async () => (await waiting()) === id, 2000);
  await caughtUp();
  state.answer = null;
  return id;
}
// The commits of request id, each moving slk's place but settles.
const settles = (id) => {
  outcome(id, 'done');
  s.push('outcomes', { by: id });
};
const switches = (id, { settle = false } = {}) => {
  Object.assign(state, { conv: 'C2', view: '' });
  if (settle) outcome(id, 'done');
  s.push('view-apphome', 'channel-head', 'channel', 'channel-box', ...(settle ? ['outcomes'] : []), { by: id, place: s.place + 1 });
};
const opensThread = (id) => {
  Object.assign(state, { thread: true, th: 'other' });
  s.push('head', 'thread', 'box', { by: id, place: s.place + 1 });
};
const OTHER = 'C1/1796299000.000100';
const back = async () => {
  await page.endHold();
  Object.assign(state, { conv: 'C1', th: '' });
};

// ---------- A link in a message, to a parent in a conversation not loaded ----------
const URL_ = 'https://tidewater.slack.com/archives/C2/p1796299000000100';
const opensLink = async (w) => {
  await reset({ thread: false, w });
  await sel('c-5.0');
  return asked('open-link', () => page.asReader(`slk.act({ name: 'open-link', label: 'Open' }, slk.message(document.getElementById('c-5.0')), { url: ${JSON.stringify(URL_)} })`));
};
{
  const id = await opensLink(1440);
  switches(id, { settle: true });
  const first = await settled();
  opensThread(id);
  const got = await settled();
  check('a link to a parent in a conversation slk had not loaded: the switch settles it, and the thread opens in a later commit of the same request; nothing in between of his: nothing held, and the keys stay in the conversation, as slk keeps its focus', !first.held && !first.waiting && !got.held && got.same && got.col === 'channel' && got.thread === OTHER, { first, got });
  await back();
}
{
  const id = await opensLink(1440);
  switches(id, { settle: true });
  await settled();
  await page.key('j');
  await sleep(100);
  opensThread(id);
  const got = { ...(await settled()), said: await said() };
  await page.key('l');
  await sleep(150);
  got.after = await js("slk.col?.id || ''");
  check('... he went on (j) after the switch: the thread opening is no longer his last act\'s; it opens beside the conversation, the page says nothing, and his keys stay in the conversation: his next key, l, takes them from it to the thread', !got.said.length && !got.waiting && got.thread === OTHER && got.col === 'channel' && got.after === 'thread', got);
  await back();
}
{
  const id = await opensLink(760);
  switches(id, { settle: true });
  await settled();
  opensThread(id);
  const got = await settled();
  check('... at 760, where the thread covers the conversation: nothing held, and the keys go to the thread, the column that shows', !got.held && got.same && got.col === 'thread' && got.thread === OTHER, got);
  await back();
}

// ---------- A link button on an app's Home ----------
const pressesLink = async () => {
  await reset({ thread: false, w: 1440 });
  await showView('apphome');
  await page.asReader("slk.focusColumn(document.getElementById('channel'))");
  return asked('apphome-press', () => page.asReader(`document.querySelector('.vin .hrow[data-key="acts/take"]').click()`));
};
{
  const id = await pressesLink();
  settles(id);
  await settled();
  switches(id);
  await settled();
  opensThread(id);
  const got = await settled();
  check('a link button on an app\'s Home: Slack takes the click, then the switch, then the thread, all of his press: nothing held, and the keys go to the thread, as slk\'s focus does', !got.held && !got.waiting && got.same && got.col === 'thread' && got.thread === OTHER, got);
  await back();
}
{
  const id = await pressesLink();
  switches(id);
  const first = await settled();
  opensThread(id);
  await settled();
  settles(id);
  const got = await settled();
  check('... the switch and the thread before Slack takes the click: the keys wait for the click, then nothing held, and the keys are in the thread', first.waiting === id && !got.held && !got.waiting && got.same && got.col === 'thread' && got.thread === OTHER, { first, got });
  await back();
}
{
  const id = await pressesLink();
  settles(id);
  await settled();
  await page.key('j');
  await sleep(100);
  switches(id);
  const got = { ...(await settled()), said: await said(), shown: await js("document.querySelector('#channel .msgs')?.dataset.thread || ''"), before: await selIn('channel') };
  await page.key('j');
  await sleep(150);
  got.after = await selIn('channel');
  got.at = await js('slk.keyboardAt()');
  check('... he went on (j) after Slack took the click: the switch is no longer his last act\'s; the conversation it switched to shows, the page says nothing, and his next j selects a message of it', !got.said.length && !got.waiting && got.col === 'channel' && got.shown === 'C2/' && !!got.after && got.after !== got.before, got);
  await back();
}

await reset();
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
