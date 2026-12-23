// press-removed-held: slk's commit comes while an act of his is in
// flight: a Space between its keydown and keyup, a mouse press while its
// button is down. When it takes out what his keys were on (his selected
// message, or for Space the control his cursor was on), his keys are no
// longer where he chose, and slk's place counter does not move: the hold
// that change owes is raised at the act's end, whatever that end is, and
// his next key (j) is held under it (page.js, refuse and owesHold). The
// ends: refused (the control he pressed taken out, drawn again or put
// back: the hold is the act's one result, no toast); no click (Space on
// the star, which every commit takes out and puts back: the keyup is
// refused there). Mouse presses get no no-click cell: a press that keeps
// its element gets its click on the common ancestor (released outside the
// window, on the list, on the key line), and two fingers say "Finish the
// click first." by design. No hold is owed where his act acted: it put
// his keys where he pressed, off what slk took out (the presence button,
// whose dialog gives the cursor back to it; the channel column). Nor
// where his keys were elsewhere: his press on the taken-out message with
// another selected (one toast, j acts); the control drawn again with the
// cursor kept on it (one toast, j acts); Space or a mouse press on the
// star or ⋯ while a message lands in the channel (one toast: the control
// put back gets no click). A mouse press on c-990's link takes the cursor
// at its own mousedown; what that does to his keys owes nothing, and the
// hold is owed only where slk's change moved them: while a message lands
// or c-990 is drawn again, with the link's words as they were or changed,
// his keys stay on c-990, so one toast and no hold, and j acts from c-990;
// with c-990 taken out, or slk showing another channel on its own, the
// hold. Its twin with his keys in the command line before the press:
// slk's change moved the link his press put the cursor on, and his keys
// are not where he chose (the command line), so the hold. The app form's text
// field and radio, which take the cursor at mousedown too: the form
// drawn again holds at once (every form update moves slk's place
// counter); a message landing under the form changes nothing he pressed,
// and his click acts. At the keyup: a Space
// whose keyup refuses nothing, as its keydown acted (Ship on c-990's
// confirm question) or his window went away and back before it, has the
// hold up by its keyup (page.js, raiseOwedHold); with nothing taken out,
// no hold, and j acts. Ship is a press of c-990's button: c-990 taken out
// after it is the app's answer to his own press and owes no hold (page.js,
// pressAnswered; button-answer.mjs), so the keydown that acted and is
// owed the hold is the one that dismisses the question (Not yet), which
// presses nothing.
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
const GONE = 'Keys held · The message your keys were on is gone.';
const MOVED = 'Keys held · slk moved on its own.';
const FORM = 'Keys held · The app changed this form.';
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
  { name: 'refused: Space on the button, its message selected', act: 'Space', sel: '990', on: "c-990's button", change: 'out', end: 'refused', hold: MOVED },
  { name: 'refused: Space on the button, another message selected', act: 'Space', sel: '989', on: "c-990's button", change: 'out', end: 'refused', hold: MOVED },
  { name: 'refused: a mouse press on the button, its message selected', act: 'mouse', sel: '990', on: "c-990's button", change: 'out', end: 'refused', hold: GONE },
  { name: 'refused: a held press on the button, its message selected', act: 'held', sel: '990', on: "c-990's button", change: 'out', end: 'refused', hold: GONE },
  { name: "refused: a mouse press on c-989's button, the selected message taken out (slk draws c-989 again)", act: 'mouse', sel: '990', on: "c-989's button", change: 'out', end: 'refused', hold: GONE },
  { name: 'refused: a mouse press on the star, the selected message taken out (the star put back)', act: 'mouse', sel: '990', on: "the channel header's star", change: 'out', end: 'refused', hold: GONE },
  { name: 'no click: Space on the star, the selected message taken out (the star put back, the cursor off it)', act: 'Space', sel: '990', on: "the channel header's star", change: 'out', end: 'no click', hold: MOVED },
  { name: 'acted: a mouse press on the presence button, the selected message taken out, then Esc closes its dialog', act: 'mouse', sel: '990', on: 'the presence button', change: 'out', end: 'acted', sends: 'presence-open', then: 'Esc' },
  { name: 'refused: a mouse press on the star, his selected thread reply taken out (the star put back)', act: 'mouse', sel: 't-995', on: "the channel header's star", change: 'thread-out', end: 'refused', hold: GONE },
  { name: "acted: a mouse press on c-989's button, his selected thread reply taken out", act: 'mouse', sel: 't-995', on: "c-989's button", change: 'thread-out', end: 'acted', sends: 'press' },
  { name: 'twin: a mouse press on the button, another message selected', act: 'mouse', sel: '989', on: "c-990's button", change: 'out', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: 'twin: a held press on the button, another message selected', act: 'held', sel: '989', on: "c-990's button", change: 'out', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: 'drawn again: Space on the button, its message drawn again', act: 'Space', sel: '990', on: "c-990's button", change: 'again', toast: KEY_TOAST, next: 'c-991.0' },
  { name: 'lands: Space on the star, a message lands in the channel', act: 'Space', sel: '990', on: "the channel header's star", change: 'lands', toast: KEY_TOAST },
  { name: 'lands: Space on the ⋯, a message lands in the channel', act: 'Space', sel: '990', on: "the channel header's ⋯", change: 'lands', toast: KEY_TOAST },
  { name: 'lands: a mouse press on the star, a message lands in the channel', act: 'mouse', sel: '990', on: "the channel header's star", change: 'lands', toast: CLICK_TOAST },
  { name: 'lands: a mouse press on the ⋯, a message lands in the channel', act: 'mouse', sel: '990', on: "the channel header's ⋯", change: 'lands', toast: CLICK_TOAST },
  { name: "lands: a mouse press on c-990's link, a message lands in the channel", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'lands', toast: CLICK_TOAST },
  { name: "drawn again: a mouse press on c-990's link, its message drawn again", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'again', toast: CLICK_TOAST },
  { name: "refused: a mouse press on c-990's link, slk shows another channel on its own", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'switch', end: 'refused', hold: MOVED },
  { name: "refused: a mouse press on c-990's link, its message selected and taken out", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'out', end: 'refused', hold: GONE },
  { name: "drawn again: a mouse press on c-990's link, its message drawn again with the link's words changed", act: 'mouse', link: true, sel: '990', on: "c-990's link", change: 'again, link', toast: CLICK_TOAST, next: 'c-991.0' },
  { name: "twin, his keys in the command line: a mouse press on c-990's link, its message drawn again with the link's words changed", act: 'mouse', link: true, cmd: true, sel: '990', on: "c-990's link", change: 'again, link', end: 'refused', hold: MOVED },
  { name: "refused: a mouse press on the app form's text field, the form drawn again", act: 'mouse', form: true, sel: '990', on: "the app form's text field", change: 'form again', end: 'refused', hold: FORM },
  { name: "refused: a mouse press on the app form's radio, the form drawn again", act: 'mouse', form: true, sel: '990', on: "the app form's radio", change: 'form again', end: 'refused', hold: FORM },
  { name: "clicked: a mouse press on the app form's text field, a message lands in the channel", act: 'mouse', form: true, sel: '990', on: "the app form's text field", change: 'lands', end: 'clicked', at: 'input#ff-0' },
  { name: "clicked: a mouse press on the app form's radio, a message lands in the channel", act: 'mouse', form: true, sel: '990', on: "the app form's radio", change: 'lands', end: 'clicked', at: 'input[low]', checked: true },
  { name: "at the keyup: Space dismisses the button's confirm question at its keydown, the message selected and taken out", act: 'Space', ask: true, sel: '990', on: "the confirm question's Not yet", change: 'out', end: 'at the keyup', sends: '', hold: MOVED },
  { name: "at the keyup: Space answers the button's confirm question at its keydown, the message selected and taken out (the app's answer to his press)", act: 'Space', ask: true, sel: '990', on: "the confirm question's Ship", change: 'out', end: 'at the keyup', sends: 'press' },
  { name: "at the keyup: Space answers the button's confirm question at its keydown, the app then draws the message with a line in place of its buttons (the app's answer to his press, in the channel's column)", act: 'Space', ask: true, sel: '990', on: "the confirm question's Ship", change: 'answered', end: 'at the keyup', sends: 'press', ends: 'c-990.0' },
  { name: "at the keyup: Space answers the button's confirm question at its keydown, nothing taken out", act: 'Space', ask: true, sel: '990', on: "the confirm question's Ship", change: 'none', end: 'at the keyup', sends: 'press' },
  { name: 'at the keyup: Space on the button, its message selected and taken out, his window away and back before the keyup', act: 'Space', away: true, sel: '990', on: "c-990's button", change: 'out', end: 'at the keyup', sends: '', hold: MOVED },
  { name: 'at the keyup: Space on the button, his window away and back before the keyup, nothing taken out', act: 'Space', away: true, sel: '990', on: "c-990's button", change: 'none', end: 'at the keyup', sends: '' },
];
const times = { Space: { change: 60, release: 150 }, mouse: { change: 20, release: 80 }, held: { change: 300, release: 600 } };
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
const banner = async () => ((await js('slk.holding()')) ? String(await js("document.getElementById('held')?.dataset?.text || ''")).split('\n')[0] : '');
const sentSince = (n) => s.posts.slice(n).map((x) => x.type).filter((t) => !QUIET.includes(t));
// What his keys see: the hold and its words, the selection, what was
// sent and said since n.
const state0 = async (n) => ({ held: await js('slk.holding()'), banner: await banner(), sel: await sel(), sent: sentSince(n), toasts: await js('window.__toasts'), layers: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)'), cursor: await js("(() => { const el = document.activeElement; return !el || el === document.body ? 'the body' : el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.type === 'radio' ? '[' + el.value + ']' : '') + (el.closest('article.msg') ? ' in ' + el.closest('article.msg').id : ''); })()") });

async function fresh() {
  await js('(window.__releaseCommits?.(), window.__commitsBody = null, 0)').catch(() => {});
  if ((await js('innerWidth + "x" + innerHeight')) !== `${W}x${H}`) await page.size(W, H);
  state.extra = { channel: channel(''), thread: thread('') };
  state.conv = 'C1';
  state.form = '';
  await reload();
  state.drop = new Set();
  await reset({ thread: true, w: W });
  s.push('channel', 'thread');
  await caughtUp();
  await page.endHold();
  if (!(await until(() => js(`!!document.querySelector(${JSON.stringify(controls["c-990's button"])})`), 3000))) throw new Error('c-990 has no button');
}

// slk's commit with the change, held in the page until its moment.
async function holdCommit(change) {
  await js('(window.__holdCommits = true, window.__held = [], 0)');
  const v0 = s.version;
  // 'switch': slk shows #launches on its own, as its jump does.
  if (change === 'switch') {
    Object.assign(state, { conv: 'C2', thread: false, view: '' });
    s.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box', { by: '' });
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
      const b = await center(q);
      if (!b) throw new Error(`${c.on} is not on screen`);
      if (c.act !== 'Space') await mouse('mouseMoved', b);
      r.before = await sel();
      r.focused = await js(`document.activeElement === document.querySelector(${JSON.stringify(q)})`);
      if (await js('slk.holding()')) throw new Error('held before the act');
      if (c.change !== 'none') await holdCommit(c.change);
      await toastSpy();
      await js('(window.__rh = [], 0)');
      const n0 = s.posts.length;
      const t0 = await pageNow();
      await (c.act === 'Space' ? key('keyDown', { ...SPACE, text: ' ' }) : mouse('mousePressed', b));
      await at(t0, tm.change);
      await js('(window.__releaseCommits(), 0)');
      await at(t0, tm.release);
      if (c.away) await windowAway(page, js);
      await (c.act === 'Space' ? key('keyUp', SPACE) : mouse('mouseReleased', b));
      await sleep(500);
      const ev = await js('window.__rh');
      r.order = ev.join(' ');
      r.end = await state0(n0);
      r.cursorBack = await js(`document.activeElement === document.querySelector(${JSON.stringify(q)})`);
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
    await page.endHold().catch(() => {});
    if (r.error || r.came) break;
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
const heldUnder = (x, words) => x.held && x.banner === words && !x.sent.length && !x.toasts.length;
// The hold at the act's end: nothing sent, no toast, j held, nothing
// selected by it.
for (const end of ['refused', 'no click']) {
  const these = ran.filter(([c]) => c.end === end);
  const bad = these.filter(([c, r]) => !heldUnder(r.end, c.hold) || !heldUnder(r.next, c.hold) || r.next.sel !== r.end.sel);
  check(`${end}: slk's data during his act left his keys off where he chose (what they were on taken out, or drawn again without them): nothing sent, the hold "…" at its end, no toast, and j held under it (${these.length})`, these.length && !bad.length, bad.map(line));
}
// Acted: his act put his keys where he pressed, off what slk took out, so
// no hold is owed. Into the presence dialog: the cursor goes back to the
// presence button when Esc closes it, and nothing in the channel moves or
// is typed; on c-989's button: his keys in the channel column, where j
// selects.
const acted = ran.filter(([c]) => c.end === 'acted');
const actedBad = acted.filter(([c, r]) => r.end.sent.join() !== c.sends || r.end.held || r.end.toasts.length || r.next.held || r.next.toasts.length
  || (c.then === 'Esc' ? !r.esc || r.esc.held || r.esc.toasts.length || r.esc.sent.length || r.esc.layers.length || !r.esc.cursorBack || r.esc.sel !== r.end.sel || r.next.sent.length || r.next.sel !== r.end.sel : !r.next.sel.startsWith('c-')));
check(`acted: his act's effect sent once and no hold, his keys where he pressed (the presence button when its dialog closes, nothing moved in the channel; the channel column, where j selects) (${acted.length})`, acted.length === 2 && !actedBad.length, actedBad.map(line));
// No hold owed: one toast, no hold, nothing sent; j acts where named.
const toasted = ran.filter(([c]) => c.toast);
const toastBad = toasted.filter(([c, r]) => r.end.held || JSON.stringify(r.end.toasts) !== JSON.stringify([c.toast]) || r.end.sent.length || r.next.held || (c.next && r.next.sel !== c.next) || r.next.toasts.length);
check(`no hold owed: one toast, no hold, nothing sent, and j acts (${toasted.length})`, toasted.length && !toastBad.length, toastBad.map(line));
// Clicked: slk's data under his press changed nothing he pressed (a
// message lands in the channel under the app's form), so his click acts:
// his keys on the field or the radio, the radio checked, no toast, no
// hold, nothing sent.
const clicked = ran.filter(([c]) => c.end === 'clicked');
const clickedBad = clicked.filter(([c, r]) => r.end.held || r.end.toasts.length || r.end.sent.length || r.end.cursor !== c.at || (c.checked && r.checked !== true) || r.next.held || r.next.toasts.length);
check(`clicked: slk's data under his press changed nothing he pressed: his click acts, his keys on what he pressed, no toast, no hold, nothing sent (${clicked.length})`, clicked.length === 2 && !clickedBad.length, clickedBad.map(line));
// At the keyup: his Space's keyup refuses nothing (its keydown dismissed
// or answered the question, or his window went away and back), yet the hold slk's
// data owes is up by the keyup, not at his next key: what the keydown
// sent, once, no toast, and j held under it. With nothing taken out, or
// with the message whose button his keydown pressed taken out (the app's
// answer to that press), no hold and j acts.
const keyup = ran.filter(([c]) => c.end === 'at the keyup');
const keyupBad = keyup.filter(([c, r]) => r.end.sent.join() !== c.sends || r.end.toasts.length || r.next.sent.length || r.next.toasts.length
  || (c.hold ? !r.end.held || r.end.banner !== c.hold || !heldUnder(r.next, c.hold) : r.end.held || r.next.held || r.next.sel !== 'c-991.0' || (c.ends && r.end.sel !== c.ends)));
check(`at the keyup: a Space whose keyup refuses nothing (its keydown dismissed or answered the question, or his window went away and back) has the hold slk's data owes up by its keyup, what the keydown sent once and no toast; with nothing taken out, or the message he pressed in taken out or drawn without its buttons as the app's answer (his keys on it, where it still shows), no hold and j acts (${keyup.length})`, keyup.length === 6 && !keyupBad.length, keyupBad.map(line));
check(`every cell met its moment within ${TRIES} tries`, rows.every(([, r]) => r.error || r.came), rows.filter(([, r]) => !r.error && !r.came).map(line));
check(`no cell errors (${rows.filter(([, r]) => r.error).length} of ${rows.length})`, !rows.some(([, r]) => r.error), rows.filter(([, r]) => r.error).map(([c, r]) => [c.name, r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
