// press-removed-held: slk's commit comes while an act of his is in
// flight: a Space between its keydown and keyup, a mouse press while its
// button is down. The page says nothing of slk's move and holds no key:
// the act acts or is refused by its aim (page.js, aimed and refuse), a
// refused one says its toast once and sends nothing, and his next key
// (j) acts where his keys then are.
// Refused, with the toast: the control he pressed taken out, drawn again
// or put back (his selected message or another one selected; a press on
// c-990's link while a message lands, c-990 is drawn again,
// taken out, or slk shows another channel on its own; with his keys in
// the command line before the press); the app form's text field and
// radio with the form drawn again, the cursor in the form.
// Acted, with no toast: a press that put his keys where he pressed, off
// what slk took out (the presence button, whose dialog gives the cursor
// back to it; the channel column), and a press or a Space on a header's
// button, which slk's commit leaves in the page (header.js, columns.js,
// zoom.js): the star with his selected message or thread reply taken
// out, the star and ⋯ while a message lands, the thread's ⋯ and full
// screen while a reply lands and slk words the thread's header anew (its
// count), drawn in place round the buttons (page.js, slk.drawHead).
// A key in the press, then slk shows another conversation or thread
// whose header reads the same: the button is the same element, for
// another place (data-for), so the release sends nothing.
// Clicked: a message landing under the app's form changes nothing he
// pressed. No mouse press ends with no click: a press that keeps its
// element gets its click on the common ancestor (released outside the
// window, on the list, on the key line), and two fingers say "Finish the
// click first." by design.
// At the keyup: a Space whose keyup refuses nothing, as its keydown
// acted (Ship or Not yet on c-990's confirm question) or his window went
// away and back before it: what the keydown sent, once, no toast, and j
// acts.
//
// The selection is made by his own click on a message's text; the cursor
// is put on the control as his own (page.asReader). slk's commit is held
// in the page until its moment. A cell whose change missed its moment is
// tried again (RH_TRIES).
//
// RH_CELLS (names, separated by ;), RH_TRIES, RH_DEADLINE. Invented
// content, the stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp, reload } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep, windowAway } from './lib.mjs';
import { page, js, s, state, until, openFormAsked } from './layers/setup.mjs';

deadlineIn(+(process.env.RH_DEADLINE || 1_500_000));
state.refuse = () => false;
const W = 1440, H = 900;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list'];
const TRIES = +(process.env.RH_TRIES || 3);
const KEY_TOAST = 'The page moved. Press again.';
const CLICK_TOAST = 'The page moved. Click again.';

// asking: c-990's button asks Slack's confirm question before it presses
// (the cells whose Space answers it).
let asking = false;
const button = (id) => (asking && id === '990'
  ? '<div class="att"><div class="buttons"><button type="button" class="btn press main" data-index="1" data-block="b1" data-action="ship" data-drawn="30b838b8bff8dc35" data-confirm-title="Ship release 4.2?" data-confirm-text="It goes out to every customer now." data-confirm-ok="Ship" data-confirm-dismiss="Not yet">Ship it</button></div></div>'
  : `<div class="bk"><div class="acts-bk"><button type="button" class="btn press" data-index="0" data-block="b9" data-action="approve-${id}" data-drawn="aa11bb22cc33dd44">Approve</button></div></div>`);
// linking: c-990's words end in a link (the cells pressing it).
let linking = false;
// edited: '' (as first drawn), 'words' (its words edited), 'link' (its
// words edited and its link's words too).
const words = (id, edited) => (id === '990' ? `${edited ? 'The plan is up' : 'The plan is in'}${linking ? `, <a href="https://plan.invalid/">${edited === 'link' ? 'the new plan' : 'the plan'}</a>` : ''}` : `Notes from the long review on Tuesday are in, stand ${id}`);
const msg = (id, edited, bare = false) => `<article class="msg" id="c-${id}.0"><time class="time" title="Today">12:20<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>${words(id, edited)}.</p>${bare ? '<div class="bk"><p>Lee Park shipped release 4.2.</p></div>' : button(id)}</div></div></article>`;
// change: 'out' (slk takes c-990 out), 'again' (slk draws c-990 again,
// its words edited), 'again, link' (and its link's words), 'lands'
// (another person's message lands at the end), 'answered' (the app draws
// c-990 again with a line in place of its buttons).
const channel = (change) => ['988', '989', '990', '991', ...(change === 'lands' ? ['992'] : [])].filter((id) => change !== 'out' || id !== '990').map((id) => msg(id, change === 'again' ? 'words' : change === 'again, link' ? 'link' : '', change === 'answered' && id === '990')).join('');
// The thread's replies: 'thread-out' takes t-995 out.
const reply = (id) => `<article class="msg" id="t-${id}.0"><time class="time" title="Today">12:21<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Ana Ruiz</span></div><div class="body"><p>Reply ${id} on the plan.</p></div></div></article>`;
const thread = (change) => ['995', '996'].filter((id) => change !== 'thread-out' || id !== '995').map(reply).join('');
const controls = {
  "c-990's button": '#col-chan [id="c-990.0"] button.press',
  "c-989's button": '#col-chan [id="c-989.0"] button.press',
  "the channel header's star": '#chan-head .cmd-star',
  "the channel header's ⋯": '#chan-head .cmd-more',
  "the thread header's ⋯": '#head .cmd-more',
  "the thread header's close": '#head .x',
  "the thread header's full screen": '#head .zoom',
  "the thread header's back link": '#head .where',
  'the presence button': '.me-pick',
  "the confirm question's Ship": '#col-chan [id="c-990.0"] .notice.confirm [data-answer="ok"]',
  "the confirm question's Not yet": '#col-chan [id="c-990.0"] .notice.confirm [data-answer="dismiss"]',
  "c-990's link": '#col-chan [id="c-990.0"] .body a[href]',
  "the app form's text field": '.form-shade #ff-0',
  "the app form's radio": '.form-shade input[type="radio"][value="low"]',
};
// sel: a channel message's number, or a thread reply's id (t-995).
const selId = (id) => `${id.startsWith('t-') ? id : `c-${id}`}.0`;
const text = (id) => `${id.startsWith('t-') ? '#col-main' : '#col-chan'} [id="${selId(id)}"] .body > p`;

// act: Space or a mouse press (mouse: released 80 ms after it, held: 600
// ms); sel: the message he selected; on: the control; end: how the act
// ends; then 'Esc' closes the layer his act opened before j.
const cells = [
  { name: 'refused: Space on the button, its message selected', act: 'Space', sel: '990', on: "c-990's button", change: 'out', toast: KEY_TOAST, next: 'c-991.0' },
  { name: 'refused: Space on the button, another message selected', act: 'Space', sel: '989', on: "c-990's button", change: 'out', toast: KEY_TOAST, next: 'c-991.0' },
  { name: 'refused: a mouse press on the button, its message selected', act: 'mouse', sel: '990', on: "c-990's button", change: 'out', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: 'refused: a held press on the button, its message selected', act: 'held', sel: '990', on: "c-990's button", change: 'out', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: "refused: a mouse press on c-989's button, the selected message taken out (slk draws c-989 again)", act: 'mouse', sel: '990', on: "c-989's button", change: 'out', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: 'acted: a mouse press on the star, the selected message taken out (the star stays)', act: 'mouse', sel: '990', on: "the channel header's star", change: 'out', end: 'acted', sends: 'star' },
  { name: 'acted: Space on the star, the selected message taken out (the star stays, the cursor on it)', act: 'Space', sel: '990', on: "the channel header's star", change: 'out', end: 'acted', sends: 'star' },
  { name: 'acted: a mouse press on the presence button, the selected message taken out, then Esc closes its dialog', act: 'mouse', sel: '990', on: 'the presence button', change: 'out', end: 'acted', sends: 'presence-open', then: 'Esc' },
  { name: 'acted: a mouse press on the star, his selected thread reply taken out (the star stays)', act: 'mouse', sel: 't-995', on: "the channel header's star", change: 'thread-out', end: 'acted', sends: 'star' },
  { name: "acted: a mouse press on c-989's button, his selected thread reply taken out", act: 'mouse', sel: 't-995', on: "c-989's button", change: 'thread-out', end: 'acted', sends: 'press' },
  { name: 'twin: a mouse press on the button, another message selected', act: 'mouse', sel: '989', on: "c-990's button", change: 'out', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: 'twin: a held press on the button, another message selected', act: 'held', sel: '989', on: "c-990's button", change: 'out', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: 'drawn again: Space on the button, its message drawn again', act: 'Space', sel: '990', on: "c-990's button", change: 'again', toast: KEY_TOAST, next: 'c-991.0' },
  { name: 'lands: Space on the star, a message lands in the channel', act: 'Space', sel: '990', on: "the channel header's star", change: 'lands', end: 'acted', sends: 'star', next: 'c-991.0' },
  { name: 'lands: Space on the ⋯, a message lands in the channel, then Esc closes its menu', act: 'Space', sel: '990', on: "the channel header's ⋯", change: 'lands', end: 'acted', sends: '', opens: 'commands', then: 'Esc', next: 'c-991.0' },
  { name: 'lands: a mouse press on the star, a message lands in the channel', act: 'mouse', sel: '990', on: "the channel header's star", change: 'lands', end: 'acted', sends: 'star', next: 'c-991.0' },
  { name: 'lands: a mouse press on the ⋯, a message lands in the channel, then Esc closes its menu', act: 'mouse', sel: '990', on: "the channel header's ⋯", change: 'lands', end: 'acted', sends: '', opens: 'commands', then: 'Esc', next: 'c-991.0' },
  { name: "lands: a mouse press on the thread's ⋯, a reply lands in the thread and its header counts it, then Esc closes its menu", act: 'mouse', sel: 't-995', on: "the thread header's ⋯", change: 'reply lands', end: 'acted', sends: '', opens: 'commands', then: 'Esc', next: 't-996.0' },
  { name: "lands: Space on the thread's ⋯, a reply lands in the thread and its header counts it, then Esc closes its menu", act: 'Space', sel: 't-995', on: "the thread header's ⋯", change: 'reply lands', end: 'acted', sends: '', opens: 'commands', then: 'Esc', next: 't-996.0' },
  { name: "lands: a mouse press on the thread's full screen, a reply lands in the thread and its header counts it", act: 'mouse', sel: 't-995', on: "the thread header's full screen", change: 'reply lands', end: 'acted', sends: '', zooms: true, next: 't-996.0' },
  { name: "lands: Space on the thread's full screen, a reply lands in the thread and its header counts it", act: 'Space', sel: 't-995', on: "the thread header's full screen", change: 'reply lands', end: 'acted', sends: '', zooms: true, next: 't-996.0' },
  { name: 'a key in the press: his button down on the star, j, slk shows another conversation whose header reads the same, his release', act: 'mouse+key', sel: '990', on: "the channel header's star", change: 'switch, same header', never: 'star' },
  { name: "a key in the press: his button down on the thread's close button, j, slk shows another thread whose header reads the same, his release", act: 'mouse+key', sel: '990', on: "the thread header's close", change: 'thread switch, same header', never: 'close-thread' },
  { name: "a key in the press: at 1100 wide, his button down on the thread's back link (under 1280 it closes the thread), j, slk shows another thread whose header reads the same, his release", act: 'mouse+key', w: 1100, sel: 't-995', on: "the thread header's back link", change: 'thread switch, same header', never: 'close-thread' },
  { name: "lands: a mouse press on c-990's link, a message lands in the channel", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'lands', toast: CLICK_TOAST },
  { name: "drawn again: a mouse press on c-990's link, its message drawn again", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'again', toast: CLICK_TOAST },
  { name: "refused: a mouse press on c-990's link, slk shows another channel on its own", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'switch', toast: CLICK_TOAST, next: 'c-1.0' },
  { name: "refused: a mouse press on c-990's link, its message selected and taken out", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'out', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: "drawn again: a mouse press on c-990's link, its message drawn again with the link's words changed", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'again, link', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: "twin, his keys in the command line: a mouse press on c-990's link, its message drawn again with the link's words changed", act: 'mouse', link: true, cmd: true, sel: '990', on: "c-990's link", change: 'again, link', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: "refused: a mouse press on the app form's text field, the form drawn again", act: 'mouse', form: true, sel: '990', on: "the app form's text field", change: 'form again', toast: CLICK_TOAST },
  { name: "refused: a mouse press on the app form's radio, the form drawn again", act: 'mouse', form: true, sel: '990', on: "the app form's radio", change: 'form again', toast: CLICK_TOAST },
  { name: "clicked: a mouse press on the app form's text field, a message lands in the channel", act: 'mouse', form: true, sel: '990', on: "the app form's text field", change: 'lands', end: 'clicked', at: 'input#ff-0' },
  { name: "clicked: a mouse press on the app form's radio, a message lands in the channel", act: 'mouse', form: true, sel: '990', on: "the app form's radio", change: 'lands', end: 'clicked', at: 'input[low]', checked: true },
  { name: "at the keyup: Space dismisses the button's confirm question at its keydown, the message selected and taken out", act: 'Space', ask: true, sel: '990', on: "the confirm question's Not yet", change: 'out', end: 'at the keyup', sends: '' },
  { name: "at the keyup: Space answers the button's confirm question at its keydown, the message selected and taken out (the app's answer to his press)", act: 'Space', ask: true, sel: '990', on: "the confirm question's Ship", change: 'out', end: 'at the keyup', sends: 'press' },
  { name: "at the keyup: Space answers the button's confirm question at its keydown, the app then draws the message with a line in place of its buttons (the app's answer to his press, in the channel's column)", act: 'Space', ask: true, sel: '990', on: "the confirm question's Ship", change: 'answered', end: 'at the keyup', sends: 'press', ends: 'c-990.0' },
  { name: "at the keyup: Space answers the button's confirm question at its keydown, nothing taken out", act: 'Space', ask: true, sel: '990', on: "the confirm question's Ship", change: 'none', end: 'at the keyup', sends: 'press' },
  { name: 'at the keyup: Space on the button, its message selected and taken out, his window away and back before the keyup', act: 'Space', away: true, sel: '990', on: "c-990's button", change: 'out', end: 'at the keyup', sends: '' },
  { name: 'at the keyup: Space on the button, his window away and back before the keyup, nothing taken out', act: 'Space', away: true, sel: '990', on: "c-990's button", change: 'none', end: 'at the keyup', sends: '' },
];
const times = { Space: { change: 60, release: 150 }, mouse: { change: 20, release: 80 }, held: { change: 300, release: 600 }, 'mouse+key': {} };
const PICK = process.env.RH_CELLS ? process.env.RH_CELLS.split(';') : null;

const initSource = `(() => {
  window.__held = []; window.__holdCommits = false; window.__rh = [];
  for (const ty of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'click']) addEventListener(ty, (e) => e.isTrusted && window.__rh.push(ty), true);
  addEventListener('blur', (e) => e.isTrusted && e.target === window && window.__rh.push('blur'), true);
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
    window.__rh.push('change');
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

const pageNow = () => js('performance.now()');
const at = async (t0, ms) => { const d = t0 + ms - (await pageNow()); if (d > 0) await sleep(d); };
const center = (q) => js(`(() => { const r = document.querySelector(${JSON.stringify(q)})?.getBoundingClientRect(); return r && r.width ? [Math.round(r.left + Math.min(r.width / 2, 30)), Math.round(r.top + r.height / 2)] : null; })()`);
const mouse = (type, [x, y]) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
const key = (type, k) => page.cdp('Input.dispatchKeyEvent', { type, ...k, ...(type === 'keyDown' && k.text ? { unmodifiedText: k.text } : {}) });
const tap = async (k) => { await key('keyDown', k); await sleep(60); await key('keyUp', k); await sleep(400); };
const SPACE = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 };
const J = { key: 'j', code: 'KeyJ', windowsVirtualKeyCode: 74, nativeVirtualKeyCode: 74, text: 'j' };
const ESC = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
const toastSpy = () => js('(() => { window.__toasts = []; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()');
const sel = () => js("document.querySelector('#col-chan article.msg.sel')?.id || document.querySelector('#col-main article.msg.sel')?.id || ''");
// What the page says of slk moving or of keys held, if anything ('' on
// this page: held below is whether it says any of it).
const banner = () => js("(document.body.innerText.match(/Keys held[^\\n]*|slk moved[^\\n]*|[^\\n]*on its own[^\\n]*|Go on/g) || []).join(' / ')");
const sentSince = (n) => s.posts.slice(n).map((x) => x.type).filter((t) => !QUIET.includes(t));
// What his keys see: whether the page says slk moved or holds his keys
// (held, with the words), the selection, what was sent and said since n.
const state0 = async (n) => ({ held: !!(await banner()), banner: await banner(), sel: await sel(), sent: sentSince(n), toasts: await js('window.__toasts'), layers: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)'), cursor: await js("(() => { const el = document.activeElement; return !el || el === document.body ? 'the body' : el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.type === 'radio' ? '[' + el.value + ']' : '') + (el.closest('article.msg') ? ' in ' + el.closest('article.msg').id : ''); })()") });

// full says the thread fills the page: the zoom (zoom.js), or in the t3
// look the thread view (unpinned.js).
const full = () => js("(() => { const f = document.getElementById('frame'); return f.classList.contains('thread-zoom') || f.dataset.view === 'thread'; })()");

async function fresh() {
  await js('(window.__releaseCommits?.(), window.__commitsBody = null, 0)').catch(() => {});
  if ((await js('innerWidth + "x" + innerHeight')) !== `${W}x${H}`) await page.size(W, H);
  state.extra = { channel: channel(''), thread: thread('') };
  state.conv = 'C1';
  state.th = '';
  state.sameHead = false;
  state.headCount = 2;
  state.form = '';
  await reload();
  state.drop = new Set();
  await reset({ thread: true, w: W });
  s.push('channel', 'thread');
  await caughtUp();
  if (!(await until(() => js(`!!document.querySelector(${JSON.stringify(controls["c-990's button"])})`), 3000))) throw new Error('c-990 has no button');
}

// slk's commit with the change, held in the page until its moment.
async function holdCommit(change) {
  await js('(window.__holdCommits = true, window.__held = [], 0)');
  const v0 = s.version;
  // 'switch': slk shows #launches on its own, as its jump does; 'switch,
  // same header': a conversation whose header reads as #kiosk-app's (the
  // same name and topic), the thread left open.
  if (change === 'switch') {
    Object.assign(state, { conv: 'C2', thread: false, view: '' });
    s.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box', { by: '' });
  } else if (change === 'switch, same header') {
    Object.assign(state, { conv: 'C2', sameHead: true });
    s.push('channel-head', 'channel', 'channel-box', { by: '' });
  } else if (change === 'thread switch, same header') {
    // slk shows another thread of #kiosk-app, its header the same words.
    state.th = 'other';
    s.push('head', 'thread', 'box', { by: '' });
  } else if (change === 'reply lands') {
    // A reply lands in the open thread, and its header counts it.
    state.extra = { channel: channel(''), thread: thread('') + reply('997') };
    state.headCount = 3;
    s.push('head', 'thread', { by: '' });
  } else if (change === 'form again') {
    // 'form again': the app updates its form, only its gen new.
    state.form = state.form.replace('data-gen="7"', 'data-gen="8"');
    s.push('form', { by: '' });
  } else {
    state.extra = { channel: channel(change), thread: thread(change) };
    s.push(change === 'thread-out' ? 'thread' : 'channel', { by: '' });
  }
  if (!(await until(() => js('window.__held.length > 0'), 3000))) throw new Error("slk's commit did not reach the page");
  const body = await (await fetch(new URL(`commits?since=${v0}`, await js('location.href')))).text();
  await js(`(window.__commitsBody = ${JSON.stringify(body)}, 0)`);
}

// hidFirst: the cells in which Chrome hid the page before it blurred the
// window.
const hidFirst = new Set();
async function run(c) {
  const r = { name: c.name };
  const q = controls[c.on];
  const tm = times[c.act];
  for (let tryN = 1; tryN <= TRIES; tryN++) {
    r.try = tryN;
    try {
      asking = !!c.ask;
      linking = !!c.link;
      await fresh();
      // His click on a message's text selects it (the lib waits out the
      // still time before each press).
      const p = await center(text(c.sel));
      await mouse('mouseMoved', p);
      await mouse('mousePressed', p);
      await sleep(40);
      await mouse('mouseReleased', p);
      await sleep(600);
      // His click on the button asks its question, the cursor on Ship
      // (on Not yet, for the cell that dismisses it).
      if (c.ask) {
        await page.click(controls["c-990's button"]);
        await sleep(600);
        if (c.on !== "the confirm question's Ship") await page.asReader(`document.querySelector(${JSON.stringify(q)}).focus()`);
      } else if (c.form) {
        // The app's form opened over the channel, his message selected,
        // and his cursor in its box, so his press on the field or the
        // radio takes it there at its mousedown.
        await openFormAsked();
        await page.asReader("document.querySelector('.form-shade #ff-1').focus()");
      } else if (c.act === 'Space') {
        await page.asReader(`document.querySelector(${JSON.stringify(q)}).focus()`);
        await sleep(400);
      } else if (c.cmd) {
        // His keys in the command line he opened.
        await page.key(':');
        await sleep(400);
      }
      // w: the window's width for the cell, set once his message is
      // selected (fresh puts the next cell's back).
      if (c.w) {
        await page.size(c.w, H);
        await sleep(600);
      }
      const b = await center(q);
      if (!b) throw new Error(`${c.on} is not on screen`);
      if (c.act !== 'Space') await mouse('mouseMoved', b);
      r.before = await sel();
      const fullBefore = await full();
      r.focused = await js(`document.activeElement === document.querySelector(${JSON.stringify(q)})`);
      if (c.change !== 'none') await holdCommit(c.change);
      await toastSpy();
      await js('(window.__rh = [], 0)');
      const n0 = s.posts.length;
      const t0 = await pageNow();
      if (c.act === 'mouse+key') {
        // His button down on the control, a key of his while it is down
        // (j), then slk's commit, applied at the end of a task that runs
        // 300 ms, and his release inside that task: it is handled right
        // after the apply, before any timer the apply set.
        await mouse('mousePressed', b);
        await sleep(40);
        await key('keyDown', J);
        await sleep(30);
        await key('keyUp', J);
        await sleep(100);
        const busy = js('(window.__releaseCommits(), (() => { const t = performance.now(); while (performance.now() - t < 300); })(), 0)');
        await sleep(100);
        const up = mouse('mouseReleased', b);
        await busy;
        await up;
      } else {
        await (c.act === 'Space' ? key('keyDown', { ...SPACE, text: ' ' }) : mouse('mousePressed', b));
        await at(t0, tm.change);
        await js('(window.__releaseCommits(), 0)');
        await at(t0, tm.release);
        if (c.away) await windowAway(page, js);
        await (c.act === 'Space' ? key('keyUp', SPACE) : mouse('mouseReleased', b));
      }
      await sleep(500);
      const ev = await js('window.__rh');
      r.order = ev.join(' ');
      r.end = await state0(n0);
      r.cursorBack = await js(`document.activeElement === document.querySelector(${JSON.stringify(q)})`);
      // The thread at full screen: the zoom, or in the t3 look's Slack
      // view the thread view (unpinned.js), which it was not in before.
      r.zoomed = !fullBefore && (await full());
      r.posted = s.posts.slice(n0).filter((x) => !QUIET.includes(x.type)).map((x) => `${x.type} ${x.channel || ''}/${x.thread || ''}`);
      r.checked = await js(`document.querySelector(${JSON.stringify(q)})?.checked ?? null`);
      // Esc closes the layer his act opened.
      if (c.then === 'Esc') {
        await js('(window.__toasts = [], 0)');
        const n2 = s.posts.length;
        await tap(ESC);
        r.esc = await state0(n2);
        r.esc.cursorBack = await js(`document.activeElement === document.querySelector(${JSON.stringify(q)})`);
      }
      // His next key.
      await js('(window.__toasts = [], 0)');
      const n1 = s.posts.length;
      await tap(J);
      r.next = await state0(n1);
      // The moment: the change after the act began and before its end
      // event, and the selection his click made.
      const down = c.act === 'Space' ? 'keydown' : 'pointerdown', up = c.act === 'Space' ? 'keyup' : 'pointerup';
      const i = (k) => ev.indexOf(k);
      r.came = r.before === selId(c.sel) && (c.act !== 'Space' || r.focused) && i(down) >= 0 && i(down) < i('change') && i('change') < i(up) && (!c.away || (i('change') < i('blur') && i('blur') < i(up)));
      delete r.error;
    } catch (e) {
      r.error = String(e).slice(0, 200);
    }
    // Chrome sometimes hides the page before it blurs the window (lib.mjs,
    // windowAway): his window did not go away as the cell means, so the
    // cell is tried again. A window that is not blurred at all is an error.
    const hid = /before the hide: \[\["hidden",true\],\["blur",true/.test(r.error);
    if (r.came || (r.error && !hid)) break;
    if (hid) hidFirst.add(c.name);
    console.log('INFO the cell missed its moment', JSON.stringify(r));
  }
  console.log('INFO', JSON.stringify(r));
  return r;
}

const rows = [];
for (const c of cells) if (!PICK || PICK.includes(c.name)) rows.push([c, await run(c)]);

const said = (x) => `held ${x.held}${x.held ? ` "${x.banner}"` : ''}, selected ${x.sel || '-'}, cursor on ${x.cursor}, sent ${JSON.stringify(x.sent)}, toasts ${JSON.stringify(x.toasts)}, layers ${JSON.stringify(x.layers)}`;
const line = ([c, r]) => [c.name, r.order, `selected ${r.before} before`, `at its end: ${said(r.end)}, cursor back on it ${r.cursorBack}${r.checked === null ? '' : `, checked ${r.checked}`}`, ...(r.esc ? [`after Esc: ${said(r.esc)}`] : []), `then j: ${said(r.next)}`, `try ${r.try}`];
check(`(listed for reading) every act (${rows.length})`, true, rows.map(([c, r]) => (r.error ? [c.name, 'ERROR ' + r.error] : line([c, r]))));
const ran = rows.filter(([, r]) => !r.error && r.came);
// Acted: his act put his keys where he pressed, off what slk took out.
// Into the presence dialog: the cursor goes back to the
// presence button when Esc closes it, and nothing in the channel moves or
// is typed; on c-989's button: his keys in the channel column, where j
// selects. And on a header's button, which stays in the page through
// slk's commit: the star is sent once, the ⋯ opens its menu (opens) and
// Esc closes it with the cursor back on the ⋯, the thread fills the page
// (zooms), no toast, and j selects (next: the message it selects, where
// the cell names one).
const acted = ran.filter(([c]) => c.end === 'acted');
const actedBad = acted.filter(([c, r]) => r.end.sent.join() !== c.sends || (c.opens !== undefined && r.end.layers.join() !== c.opens) || r.zoomed !== !!c.zooms || r.end.held || r.end.toasts.length || r.next.held || r.next.toasts.length
  || (c.then === 'Esc' && (!r.esc || r.esc.held || r.esc.toasts.length || r.esc.sent.length || r.esc.layers.length || !r.esc.cursorBack || r.esc.sel !== r.end.sel))
  || (c.next ? r.next.sent.length || r.next.sel !== c.next : c.then === 'Esc' ? r.next.sent.length || r.next.sel !== r.end.sel : !r.next.sel.startsWith('c-')));
check(`acted: his act's effect once (what it sends, the layer it opens, the thread at full screen) and no toast, his keys where he pressed (the presence button when its dialog closes, nothing moved in the channel; the channel column, where j selects; a header's star, ⋯ and full screen, which slk's commit leaves in the page, the header worded anew round them or not) (${acted.length})`, acted.length === 13 && !actedBad.length, actedBad.map(line));
// A key in the press: the key ends the press's landing (page.js,
// keyEndsPress), so the release is judged by what it lands on alone. slk
// showing another conversation, or another thread, whose header reads
// the same leaves the header's HTML as it was and its buttons in place,
// and each names the place it acts on (data-for), so the button under
// his release is another control than the one he pressed: nothing is
// sent for the place slk moved to, nor for the one he pressed in. The
// thread's back link too, which closes the thread under 1280 px
// (columns.js).
const keyed = ran.filter(([c]) => c.act === 'mouse+key');
const keyedBad = keyed.filter(([c, r]) => r.posted.some((x) => x.startsWith(c.never + ' ')) || r.next.sent.includes(c.never));
check(`a key in the press, then slk shows another place whose header reads the same: his release on the header's button, or on the back link that closes the thread in a narrow window, sends nothing for either place (no star, no close-thread) (${keyed.length})`, keyed.length === 3 && !keyedBad.length, keyedBad.map((x) => [...line(x), `posted ${JSON.stringify(x[1].posted)}`]));
// Refused: one toast, nothing sent; j acts where named.
const toasted = ran.filter(([c]) => c.toast);
const toastBad = toasted.filter(([c, r]) => r.end.held || JSON.stringify(r.end.toasts) !== JSON.stringify([c.toast]) || r.end.sent.length || r.next.held || (c.next && r.next.sel !== c.next) || r.next.toasts.length);
check(`refused: what he pressed was taken out, drawn again, put back or changed during his act: one toast, nothing sent and nothing else said, and j acts (${toasted.length})`, toasted.length === 16 && !toastBad.length, toastBad.map(line));
// Clicked: slk's data under his press changed nothing he pressed (a
// message lands in the channel under the app's form), so his click acts:
// his keys on the field or the radio, the radio checked, no toast,
// nothing sent.
const clicked = ran.filter(([c]) => c.end === 'clicked');
const clickedBad = clicked.filter(([c, r]) => r.end.held || r.end.toasts.length || r.end.sent.length || r.end.cursor !== c.at || (c.checked && r.checked !== true) || r.next.toasts.length);
check(`clicked: slk's data under his press changed nothing he pressed: his click acts, his keys on what he pressed, no toast, nothing sent (${clicked.length})`, clicked.length === 2 && !clickedBad.length, clickedBad.map(line));
// At the keyup: his Space's keyup refuses nothing (its keydown dismissed
// or answered the question, or his window went away and back): what the
// keydown sent, once, no toast, and j acts, whatever slk took out.
const keyup = ran.filter(([c]) => c.end === 'at the keyup');
const keyupBad = keyup.filter(([c, r]) => r.end.sent.join() !== c.sends || r.end.toasts.length || r.next.sent.length || r.next.toasts.length || r.next.sel !== 'c-991.0' || (c.ends && r.end.sel !== c.ends));
check(`at the keyup: a Space whose keyup refuses nothing (its keydown dismissed or answered the question, or his window went away and back) sends what the keydown sent once, with no toast, and j acts, with the message taken out or not (${keyup.length})`, keyup.length === 6 && !keyupBad.length, keyupBad.map(line));
check(`every cell met its moment within ${TRIES} tries (${hidFirst.size} tried again because Chrome hid the page before it blurred the window)`, rows.every(([, r]) => r.error || r.came), rows.filter(([, r]) => !r.error && !r.came).map(line));
check(`no cell errors (${rows.filter(([, r]) => r.error).length} of ${rows.length})`, !rows.some(([, r]) => r.error), rows.filter(([, r]) => r.error).map(([c, r]) => [c.name, r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate skips areas=hold-press
