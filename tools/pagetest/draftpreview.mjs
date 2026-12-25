// The draft preview (draftpreview.js): Ctrl+R in a message box, or its
// Preview button, shows above the box what its text will look like once
// sent, as slk's Ctrl+R does; the stub plays slk's answer (the
// draft-preview part). Run on lib.mjs's stub and headless Chrome; every
// name is invented.
//
//   node tools/pagetest/draftpreview.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, lookOf } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const THREAD = 'C1/1.0';
let preview = '';
let outcomes = ''; // slk's outcomes, as the part holds them
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => `<div class="msgs" data-team="T1" data-thread="${THREAD}"><article class="msg" id="m-1.0"><time class="time">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>The kiosk build is up.</p></div></div></article></div>`,
  box: () => `<div data-team="T1" data-thread="${THREAD}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>`,
  outcomes: () => `<div>${outcomes}</div>`,
  commands: () => `<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i><i data-col="thread" data-place="T1 ${THREAD}" data-where="in #kiosk-app"></i></div>`,
  'draft-preview': () => preview,
};
// slk's answer: the text drawn as a message body; *bold* bold, as mrkdwn.
const answer = (b) => {
  const [team, channel, thread] = [b.team, b.channel, b.thread];
  const body = b.text.trim() === '' ? '<p class="dp-note">nothing to preview</p>'
    : b.text.startsWith('/') ? '<p class="dp-note">slash command, not a message</p>'
      : `<div class="body"><p>${esc(b.text).replace(/\*([^*]+)\*/g, '<b>$1</b>')}</p></div>`;
  return `<div data-team="${team}" data-channel="${channel}" data-thread="${thread}" data-seq="${b.seq}">${body}</div>`;
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type !== 'draft-preview') return;
    preview = answer(b);
    s.push('draft-preview');
  },
});
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
await page.open(s.url);
await sleep(700);

// What reaches the page of each Ctrl+R: caught at the window as it
// comes in, and read once every handler ran, for whether one kept the
// browser from acting on it.
await js(`(() => {
  window.ctrlRs = [];
  addEventListener('keydown', (e) => { if (e.ctrlKey && e.key.toLowerCase() === 'r') ctrlRs.push(e); }, true);
})()`);
const asks = () => s.posts.filter((p) => p.type === 'draft-preview');
const P = (box = '#compose') => js(`(() => {
  const d = document.querySelector('${box} .dpreview');
  return { shown: !!d && !d.hidden, text: d?.querySelector('.dp-in')?.textContent || '', bold: d?.querySelector('.dp-in b')?.textContent || '',
    pressed: document.querySelector('${box} .dp-tool')?.getAttribute('aria-pressed'),
    above: !!d && d.getBoundingClientRect().bottom <= document.querySelector('${box} .box').getBoundingClientRect().top + 1 };
})()`);

await page.click('#box');
check('the box has a Preview button among its tools', await js("!!document.querySelector('#compose .tools .dp-tool')?.getClientRects().length"));
await page.type('Ship the *kiosk* build today');
await sleep(400);
// The box itself asks how its text will read, to show a send in slk's
// drawing at once (box.js): the preview shows none of it until it is on.
check('the box asks slk how its text will read as he types, and no preview shows until it is on', asks().some((a) => a.text === 'Ship the *kiosk* build today') && !(await P()).shown && (await P()).text === '', { asks: asks(), p: await P() });
await page.key('r', { ctrl: true });
await sleep(300);
let p = await P();
const r = await js("ctrlRs.map((e) => ({ prevented: e.defaultPrevented, inBox: e.target.matches('textarea') }))");
check('Ctrl+R in the box reaches the page, which keeps it from the browser (no reload)', r.length === 1 && r[0].prevented && r[0].inBox, r);
check('Ctrl+R in the box sends slk the text and shows its answer above the box', asks().at(-1).text === 'Ship the *kiosk* build today' && asks().at(-1).thread === '1.0' && p.shown && p.above && p.bold === 'kiosk' && p.pressed === 'true', { asks: asks(), p });
check('Ctrl+R in the box is not Reload connections', !s.posts.some((x) => x.type === 'command'), s.posts.map((x) => x.type));
await page.shot('draftpreview-1440.png');

await page.type(' at noon');
await sleep(400);
p = await P();
check('the preview follows the text', p.text.endsWith('today at noon') && asks().at(-1).text.endsWith('at noon'), { p, last: asks().at(-1) });

// An answer to an older ask never replaces the newest.
const seq = asks().at(-1).seq;
preview = answer({ team: 'T1', channel: 'C1', thread: '1.0', seq: seq - 1, text: 'old text' });
s.push('draft-preview');
await sleep(300);
check('an answer to an older ask is not shown', (await P()).text.endsWith('at noon'), await P());

await js("(() => { const a = document.getElementById('box'); a.value = '/remind me'; a.dispatchEvent(new Event('input', { bubbles: true })); })()");
await sleep(400);
check('a slash command shows slk\'s note instead', (await P()).text === 'slash command, not a message', await P());

// A send empties the box with no input event: the preview follows.
await js("(() => { const a = document.getElementById('box'); a.value = 'On *my* way'; a.dispatchEvent(new Event('input', { bubbles: true })); })()");
await sleep(400);
await page.key('Enter');
await sleep(300);
const reply = s.posts.find((x) => x.type === 'reply');
outcomes = `<i data-id="${reply?.id}" data-state="pending"></i>`;
s.push('outcomes');
await sleep(400);
p = await P();
check('a send with the preview open empties the box, and the preview follows: slk\'s note for an empty box, not the reply just sent', reply?.text === 'On *my* way' && (await js("document.getElementById('box').value")) === '' && p.shown && p.text === 'nothing to preview' && asks().at(-1).text === '', { reply, p, last: asks().at(-1) });

await page.key('r', { ctrl: true });
await sleep(150);
p = await P();
check('Ctrl+R again hides it', !p.shown && p.pressed === 'false', p);
await page.type('x');
await sleep(300);
p = await P();
check('hidden, it shows nothing of what is typed next', !p.shown && p.text === '', p);

await page.click('#compose .dp-tool');
await sleep(300);
p = await P();
check('the Preview button shows it too, and leaves the cursor in the box', p.shown && (await js("document.activeElement === document.getElementById('box')")), p);
// Past the browser's multi-click time: a second press sooner is a double
// click's, judged against the first (page.js, aimed), and the first
// turned the button's aria-pressed, so the page refuses it.
await sleep(550);
await page.click('#compose .dp-tool');
await sleep(100);
check('... and hides it', !(await P()).shown);

await page.click('#col-chan textarea');
await page.type('In the channel');
await page.key('r', { ctrl: true });
await sleep(300);
p = await P('#col-chan');
check('the channel\'s box has its own preview, for its conversation', p.shown && p.text === 'In the channel' && asks().at(-1).channel === 'C1' && asks().at(-1).thread === '' && !(await P()).shown, { p, last: asks().at(-1) });

await page.key('Escape');
await page.key('r', { ctrl: true });
await sleep(200);
check('outside a box Ctrl+R is still Reload connections', s.posts.some((x) => x.type === 'command' && x.name === 'reload'), s.posts.map((x) => x.type));

// His keys were in the channel. In the slk look 760 hides it: the width
// moves them to the thread, the page says nothing of it, and his next
// act (a click into the thread's box) puts the cursor there. In the t3
// look 760 keeps the column his keys are in (picker.js, the rooms):
// nothing moved, and l takes him to the thread.
await page.size(760, 900);
await sleep(300);
const held = () => js("({ holding: slk.holding(), words: /Keys held|on its own|The page's size changed/.test(document.body.innerText), inBox: document.activeElement?.id === 'box', channel: document.getElementById('col-chan').getClientRects().length > 0, thread: document.getElementById('col-main').getClientRects().length > 0 })");
if ((await lookOf(page)).look === 't3') {
  const h = await held();
  check('at 760 px the channel his keys were in still shows, and nothing holds', !h.holding && h.channel && !h.thread, h);
  await page.key('l');
} else {
  await page.click('#box');
  const h = await held();
  check('at 760 px the thread shows in the channel\'s place, the page says nothing of it, and his click into the reply box puts the cursor there', !h.holding && !h.words && h.thread && h.inBox, h);
}
await page.click('#box');
await page.key('r', { ctrl: true });
await sleep(300);
p = await P();
await page.shot('draftpreview-760.png');
check('at 760 px it shows above the box, inside the column', p.shown && p.above && (await js("(() => { const d = document.querySelector('#compose .dpreview').getBoundingClientRect(), c = document.getElementById('col-main').getBoundingClientRect(); return d.left >= c.left && d.right <= c.right; })()")), p);
await page.key('Escape');
await js('document.activeElement?.blur?.()');
await page.key('?');
await sleep(150);
check('All keys lists Ctrl+R for the draft preview', await js("[...document.querySelectorAll('.panel *')].some((e) => /draft preview/.test(e.textContent) && e.childElementCount < 4)"));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
