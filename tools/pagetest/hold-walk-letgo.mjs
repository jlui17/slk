// A key of his in slk's terminal that hides the box his cursor is in
// (W3: it comes more than a second after his last act in the page):
// Drafts or Threads over the channel with the cursor in the message box,
// the thread closed with the cursor in the reply box. The hidden box lets
// go of the cursor, which lands nothing on the body, and the terminal key
// approves what it changed: nothing holds, and text with no key, a typed
// key and Enter write nothing from the box he cannot see. A page that
// keeps the cursor in the hidden box holds at once with the false cause
// "slk moved on its own". Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, sel, until, P } from './layers/setup.mjs';
import { done, sleep } from './lib.mjs';

state.refuse = () => false;
const held = () => js('slk.holding()');
const text = async () => ((await page.banner())?.text || '').replace(/\n/g, ' / ');
const post = (p) => `${p.type} ${p.channel || ''}/${p.thread || ''} ${JSON.stringify(p.text ?? '')}`;
const terminal = (...parts) => s.push(...parts, { by: 'terminal', keyAt: performance.now() });
const toChannel = () => page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)");
const starts = {
  'message box': async () => { await toChannel(); await page.endHold(); await page.click('#col-chan textarea'); },
  'reply box': async () => { await sel(`m-${P}`); await page.key('i'); await until(() => js("document.activeElement?.id === 'box'"), 800); },
};
const boxOf = { 'message box': '#col-chan textarea', 'reply box': '#box' };
const changes = {
  'Drafts over the channel': ['message box', () => { state.view = 'drafts'; terminal('view-drafts', 'channel-head', 'channel', 'channel-box'); }],
  'Threads over the channel': ['message box', () => { state.view = 'threads'; terminal('view-threads', 'channel-head', 'channel', 'channel-box'); }],
  'the thread closed': ['reply box', () => { state.thread = false; terminal('head', 'thread', 'box'); }],
};
for (const [cn, [sn, change]] of Object.entries(changes)) {
  await reset({ thread: true, w: 1440 });
  await page.endHold();
  await starts[sn]();
  const inBox = await js(`document.activeElement === document.querySelector(${JSON.stringify(boxOf[sn])})`);
  await sleep(1300); // the terminal key comes more than a second after his last act
  const n0 = s.posts.length;
  await change();
  await caughtUp();
  await page.seen(); // he looks back at the page: keys in the 400 ms after a terminal move's paint wait (quietMs)
  const steps = [['the terminal key', await held() ? await text() : '']];
  for (const [what, fn] of [['text with no key', () => page.type('on it')], ['a typed x', () => page.key('x')], ['Enter', () => page.key('Enter')]]) {
    await fn();
    await caughtUp();
    steps.push([what, await held() ? await text() : '']);
  }
  const wrote = s.posts.slice(n0).filter((p) => ['send', 'reply', 'draft'].includes(p.type)).map(post);
  check(`a terminal key of his that hides the ${sn} his cursor is in (${cn}) holds nothing, and nothing is written from the box he cannot see`,
    inBox && steps.every(([, h]) => !h) && !wrote.length, { inBox, holds: steps.filter(([, h]) => h), wrote });
  await page.endHold();
  if (state.view) {
    state.view = '';
    s.push('channel-head', 'channel', 'channel-box');
    await caughtUp();
  }
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
