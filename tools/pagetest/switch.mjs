// The switch to slk's terminal (switch.js): Alt+W, or the Terminal
// button at the key line's right, posts one show-pane that names the
// terminal, from anywhere on the page: with nothing focused, in a box
// with text typed, in Option+W's Mac form. It keeps the cursor and the
// text where they were. The button shows only while slk says there is a
// terminal pane; a refusal or a failure shows under the header. The stub
// plays slk with invented content (fixture/merged/thread), never herdr.
//
//   node tools/pagetest/switch.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'thread', name), 'utf8');
const state = { terminal: true, outcomes: [], answer: ['done', ''] };
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => fx('head.html'),
  thread: () => fx('thread.html'),
  box: () => fx('box.html'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  'pane-switch': () => (state.terminal ? '<i data-terminal="herdr"></i>' : '<i></i>'),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type !== 'show-pane') return;
    state.outcomes.push([b.id, ...state.answer]);
    setTimeout(() => s.push('outcomes'), 30);
  },
});
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
await page.open(s.url);
await sleep(800);

const shows = () => s.posts.filter((p) => p.type === 'show-pane');
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
// altW presses Alt+W: as Chrome on Linux sends it, or as a Mac's Option
// key does, typing "∑".
const altW = async ({ mac = false, more = 0 } = {}) => {
  const key = mac ? '∑' : 'w';
  const modifiers = 1 | more; // 1 Alt, 2 Ctrl, 4 Meta, 8 Shift
  await page.cdp('Input.dispatchKeyEvent', { type: mac ? 'keyDown' : 'rawKeyDown', key, code: 'KeyW', windowsVirtualKeyCode: 87, text: mac ? key : '', unmodifiedText: mac ? 'w' : '', modifiers });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: 'KeyW', windowsVirtualKeyCode: 87, modifiers });
  await sleep(60);
};
const button = '#keyline-right .switch';
const buttonText = () => js(`(() => { const b = document.querySelector(${JSON.stringify(button)}); return b && !b.hidden && b.getClientRects().length ? b.textContent.trim().replace(/\\s+/g, ' ') : ''; })()`);
const noteText = () => js("[...document.querySelectorAll('.switch-note')].map((n) => n.getClientRects().length ? n.textContent : '').join('')");

// The button: shown with its key while slk has a terminal pane, before
// All keys, and not touching it.
check('the Terminal button shows its key while slk has a terminal pane', (await buttonText()) === 'Alt+W Terminal', await buttonText());
const gap = await js(`(() => { const a = document.querySelector(${JSON.stringify(button)}).getBoundingClientRect(); const b = document.querySelector(${JSON.stringify(button)}).nextElementSibling.getBoundingClientRect(); return Math.round(b.left - a.right); })()`);
check('the Terminal button sits before All keys, 16px apart', gap === 16, gap);
await page.shot('switch-button-1440.png');
await page.size(760, 900);
const fits = await js(`(() => { const b = document.querySelector(${JSON.stringify(button)}).getBoundingClientRect(); const line = document.getElementById('keyline').getBoundingClientRect(); return b.right <= line.right && b.left >= line.left && b.height > 0; })()`);
check('at 760 the Terminal button fits in the key line', fits);
await page.shot('switch-button-760.png');
await page.size(1440, 900);

// Alt+W with nothing focused: one show-pane, naming the terminal.
await js('document.activeElement?.blur?.()');
await page.seen(); // the reader has seen the page since it opened: its raw keys below act
await altW();
check('Alt+W posts one show-pane that names the terminal', shows().length === 1 && shows()[0].pane === 'terminal' && !('toggle' in shows()[0]), shows());

// Option+W on a Mac types "∑": it is still the switch.
await altW({ mac: true });
check("Option+W in its Mac form (\"∑\") posts the same", shows().length === 2, shows());

// Ctrl, Shift or Cmd with it is not the switch; nor is a plain w.
for (const [name, more] of [['Ctrl+Alt+W', 2], ['Shift+Alt+W', 8], ['Cmd+Alt+W', 4]]) {
  await altW({ more });
  check(`${name} is not the switch`, shows().length === 2, shows());
}
await page.key('w');
await sleep(60);
check('a plain w is not the switch', shows().length === 2, shows());

// In the thread's box, with text typed: Alt+W posts, the text and the
// cursor stay, and no "∑" is typed. He puts the cursor in the box himself
// (page.asReader): a script's focus is none of his, and the page holds
// his typing, saying slk moved.
await page.asReader("document.getElementById('box').focus()");
await page.type('half a reply');
await js("document.getElementById('box').setSelectionRange(4, 4)");
await altW({ mac: true });
const inBox = await js("[document.activeElement.id, document.getElementById('box').value, document.getElementById('box').selectionStart]");
check('in the box, Option+W posts and leaves the text, the cursor and its place', shows().length === 3 && inBox[0] === 'box' && inBox[1] === 'half a reply' && inBox[2] === 4, { posts: shows().length, inBox });

// The button in the box's company: a click posts and the box keeps the
// cursor and the text.
await page.click(button);
await sleep(60);
const afterClick = await js("[document.activeElement.id, document.getElementById('box').value]");
check('a click on Terminal posts and the box keeps the cursor and the text', shows().length === 4 && afterClick[0] === 'box' && afterClick[1] === 'half a reply', { posts: shows().length, afterClick });
// The reader empties the box and leaves it (page.asReader): the keys go
// where he leaves them.
await page.asReader("(document.getElementById('box').value = '', document.getElementById('box').dispatchEvent(new Event('input', { bubbles: true })), document.activeElement.blur())");

// A refusal or a failure says why under the header, in plain words.
for (const [st, why] of [['refused', "slk's tab in herdr is not on screen, so the terminal was not shown."], ['failed', 'herdr did not show the terminal.']]) {
  state.answer = [st, why];
  await altW();
  const said = await until(async () => (await noteText()) === why);
  check(`a ${st} switch says why under the header`, said, await noteText());
}
await page.shot('switch-refused-1440.png');
await page.size(760, 900);
await sleep(100);
await page.shot('switch-refused-760.png');
await page.size(1440, 900);
state.answer = ['done', ''];

// Without a terminal pane the button goes; Alt+W still asks, and slk
// says there is none.
state.terminal = false;
s.push('pane-switch');
check('without a terminal pane the button is hidden', await until(async () => (await buttonText()) === ''));

// All keys names the switch under Move.
await page.key('?');
await sleep(100);
const row = await js("[...document.querySelectorAll('.allkeys section')].find((g) => g.querySelector('h3').textContent === 'Move')?.textContent.includes('Alt+W')");
check('All keys lists Alt+W under Move', row === true);
await page.key('Escape');

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
