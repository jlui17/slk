// press-key-held: a held Space is one key (page.js, aimed): its repeats
// keep the aim of its first keydown, so a control changed before or
// between the repeats is judged at the keyup against the control the key
// went down on. A check box, a radio button and a reaction pill end in
// one toast, "The page moved. Press again.", and nothing is checked or
// sent. A Block Kit button ends in the hold ("Keys held · slk moved on
// its own."), nothing sent: the gate names a focused button by its
// identity, so the first repeat after the change is not let in; a check
// box and a radio button are fields to it. An unchanged control held
// with repeats acts once, the channel header's star too. A change after
// the last repeat is judged at the keyup alone: the star slk's starred
// commit turns and a Block Kit button slk draws again changed end in the
// hold; a Block Kit button a script changes in place, in one toast.
//
// The controls sit in c-990; the reader's keys are put on one as his own
// (page.asReader). The change: the button, the check box and the radio
// button changed in place by a script (the element kept, its action and
// words changed: slk's commits never do this, a script of the page can);
// the pill's count 2 to 3 by slk's commit, which draws c-990 again and
// gives the cursor to the new pill (slk.keep). Orders, in ms from the
// keydown: the change at 150 and repeats at 250, 285 and 320; or repeats
// at 150 and 185, the change at 230, repeats at 300 and 335; or repeats
// at 150 and 185, the change at 300. Keyup at 400. A cell whose change
// missed its moment is tried again (KH_TRIES).
//
// KH_CONTROLS, KH_ORDERS, KH_TRIES, KH_DEADLINE. Invented content, the
// stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, until, parts } from './layers/setup.mjs';

deadlineIn(+(process.env.KH_DEADLINE || 900_000));
state.refuse = () => false;
const env = (k, d) => (process.env[k] ? process.env[k].split(',') : d);
const W = 1440, H = 900;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'older', 'message-more', 'emoji-list'];
const MOVED = 'The page moved. Press again.';
const HELD = 'Keys held · slk moved on its own.';
const TRIES = +(process.env.KH_TRIES || 3);
const SPACE = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 };

const CTL = {
  button: () => `<div class="bk"><div class="acts-bk"><button type="button" class="btn press kh" data-index="0" data-block="b9" data-action="approve" data-drawn="aa11bb22cc33dd44">Approve</button></div></div>`,
  pill: (n) => `<div class="reacts"><button type="button" class="react kh" data-emoji="tada" title=":tada:" aria-pressed="false"><span class="emoji">🎉</span>${n}</button></div>`,
  checkbox: () => '<p><label><input type="checkbox" class="kh" data-action="also"> Also send</label></p>',
  radio: () => '<p><label><input type="radio" class="kh" name="kh-r" value="a" data-action="keep"> Keep</label> <label><input type="radio" name="kh-r" value="b" data-action="later"> Later</label></p>',
};
const msg = (id, inner, text) => `<article class="msg" id="c-${id}.0"><time class="time" title="Today">12:20<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>${text}.</p>${inner}</div></div></article>`;
const filler = (id) => msg(id, '', `Notes from the long review on Tuesday are in, stand ${id}`);
const channel = (inner) => filler('988') + filler('989') + msg('990', inner, 'The plan is in') + filler('991');
const SEL = '#col-chan [id="c-990.0"] .kh';
const STAR = '#chan-head .cmd-star';

// What each control does when it acts, how it changes, and how a change
// before or between the repeats ends.
const controls = {
  'a Block Kit button': { html: CTL.button(), acted: (r) => r.sent.join() === 'press', change: 'inplace', ends: 'held' },
  'a reaction pill': { html: CTL.pill(2), acted: (r) => r.sent.join() === 'react', change: channel(CTL.pill(3)), ends: 'toast' },
  'a check box': { html: CTL.checkbox(), acted: (r) => r.checked && !r.sent.length, change: 'inplace', ends: 'toast' },
  'a radio button': { html: CTL.radio(), acted: (r) => r.checked && !r.sent.length, change: 'inplace', ends: 'toast' },
  // The one control slk's data changes in place: slk's starred commit
  // turns the star (aria-pressed, its words).
  "the channel header's star": { sel: STAR, html: '', acted: (r) => r.sent.join() === 'star', change: 'starred' },
  'a Block Kit button slk draws again changed': { html: CTL.button(), acted: (r) => r.sent.join() === 'press', change: channel(CTL.button().replace('data-action="approve"', 'data-action="approve-2"').replace('>Approve<', '>Reject<')) },
};
// controls: the controls an order is run on and how its change ends
// there (the first four, as each control says, by default).
const FIRST = ['a Block Kit button', 'a reaction pill', 'a check box', 'a radio button'];
const orders = {
  'changed before the repeats': { change: 150, repeats: [250, 285, 320] },
  'changed between the repeats': { change: 230, repeats: [150, 185, 300, 335] },
  'unchanged, with repeats': { change: null, repeats: [150, 185, 220], controls: Object.fromEntries([...FIRST, "the channel header's star"].map((cn) => [cn, 'acted'])) },
  // His last repeat's act is judged before the change: no repeat comes
  // after it, and the keyup judges it.
  'changed after the last repeat': { change: 300, repeats: [150, 185], controls: { "the channel header's star": 'held', 'a Block Kit button slk draws again changed': 'held', 'a Block Kit button': 'toast' } },
};
const endOf = (cn, on) => (orders[on].controls ? orders[on].controls[cn] : FIRST.includes(cn) && controls[cn].ends);
const CONTROLS = env('KH_CONTROLS', Object.keys(controls));
const ORDERS = env('KH_ORDERS', Object.keys(orders));

const initSource = `(() => {
  window.__held = []; window.__holdCommits = false; window.__kh = { ev: [] };
  for (const ty of ['keydown', 'keyup', 'click']) addEventListener(ty, (e) => e.isTrusted && window.__kh.ev.push([ty, performance.now(), e.repeat]), true);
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
  // The control changed in its place: the element kept, its action and
  // its words another.
  window.__inPlace = () => {
    const c = document.querySelector(${JSON.stringify(SEL)});
    c.dataset.action += '-2';
    if (c.tagName === 'BUTTON') c.textContent = 'Reject';
    else c.parentElement.lastChild.textContent = ' Drop';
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

const key = (type, extra = {}) => page.cdp('Input.dispatchKeyEvent', { type, ...SPACE, ...(type === 'keyDown' ? { text: ' ', unmodifiedText: ' ' } : {}), ...extra });
const pageNow = () => js('performance.now()');
const at = async (t0, ms) => { const d = t0 + ms - (await pageNow()); if (d > 0) await sleep(d); };
const toastSpy = () => js('(() => { window.__toasts = []; if (!window.__toastSpy) { window.__toastSpy = 1; const t = slk.toast; slk.toast = (x, k) => (window.__toasts.push(String(x)), t.call(slk, x, k)); } return 0; })()');

// starred: slk has the channel starred (its commands part says so).
let starred = false;
state.parts = { commands: () => (starred ? parts.commands().replace('></i>', ' data-starred="1"></i>') : parts.commands()) };

async function fresh(c) {
  await js('(window.__releaseCommits?.(), window.__commitsBody = null, 0)').catch(() => {});
  await page.size(W, H);
  state.extra = { channel: channel(c.html) };
  starred = false;
  await page.cdp('Page.reload', {});
  await sleep(1500);
  state.drop = new Set();
  await reset({ thread: true, w: W });
  s.push('channel');
  await caughtUp();
  await page.endHold();
  if (!(await until(() => js(`!!document.querySelector(${JSON.stringify(c.sel || SEL)})`), 3000))) throw new Error('no control to press');
}

// slk's commit with c's change (the channel's messages, or 'starred':
// the channel starred), held in the page until the moment comes.
async function holdCommit(change) {
  await js('(window.__holdCommits = true, window.__held = [], 0)');
  const v0 = s.version;
  if (change === 'starred') {
    starred = true;
    s.push('commands', { by: '' });
  } else {
    state.extra = { channel: change };
    s.push('channel', { by: '' });
  }
  if (!(await until(() => js('window.__held.length > 0'), 3000))) throw new Error("slk's commit did not reach the page");
  const body = await (await fetch(new URL(`commits?since=${v0}`, await js('location.href')))).text();
  await js(`(window.__commitsBody = ${JSON.stringify(body)}, 0)`);
}

async function cell(cn, on) {
  const c = controls[cn], o = orders[on];
  const q = JSON.stringify(c.sel || SEL);
  const r = { control: cn, order: on };
  for (let tryN = 1; tryN <= TRIES; tryN++) {
    r.try = tryN;
    delete r.changeAt;
    try {
      await fresh(c);
      await page.asReader(`(slk.list.leave(), document.querySelector(${q}).focus())`);
      await sleep(400);
      r.focused = await js(`document.activeElement === document.querySelector(${q})`);
      r.idBefore = await js(`slk.identity(window.__khEl = document.querySelector(${q}))`);
      if (o.change !== null && c.change !== 'inplace') await holdCommit(c.change);
      await toastSpy();
      await js('(window.__kh.ev = [], 0)');
      const n0 = s.posts.length;
      const t0 = await pageNow();
      await key('keyDown');
      const steps = [...o.repeats.map((ms) => [ms, 'repeat']), ...(o.change === null ? [] : [[o.change, 'change']])].sort((a, b) => a[0] - b[0]);
      for (const [ms, what] of steps) {
        await at(t0, ms);
        if (what === 'repeat') await key('keyDown', { autoRepeat: true });
        else {
          r.changeAt = Math.round((await pageNow()) - t0);
          await js(c.change === 'inplace' ? '(window.__inPlace(), 0)' : '(window.__releaseCommits(), 0)');
        }
      }
      await at(t0, 400);
      await key('keyUp');
      await sleep(300);
      const ev = await js('window.__kh.ev.map(([t, at, rep]) => [t, rep])');
      r.repeats = ev.filter(([t, rep]) => t === 'keydown' && rep).length;
      r.keyupAt = Math.round((await js("window.__kh.ev.find(([t]) => t === 'keyup')?.[1] ?? 0")) - t0);
      // Changed: the control the key went down on is another element now
      // (slk drew c-990 again) or has another identity (in place).
      r.changed = await js(`(() => { const c = document.querySelector(${q}); return !c || c !== window.__khEl || slk.identity(c) !== ${JSON.stringify(r.idBefore)}; })()`);
      r.toasts = await js('window.__toasts');
      r.held = await js('slk.holding()');
      r.banner = r.held ? await js("document.getElementById('held')?.dataset?.text || ''") : '';
      r.checked = await js('[...document.querySelectorAll(\'#col-chan [id="c-990.0"] input\')].some((i) => i.checked)');
      r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !QUIET.includes(t));
      // The moment: every repeat came, the change before the keyup, and,
      // for one between the repeats, after the first two.
      r.came = r.focused && r.repeats === o.repeats.length && r.keyupAt >= 400 && (o.change === null || (r.changeAt !== undefined && r.changeAt < r.keyupAt && r.changed && (o.change < 200 || r.changeAt > 185)));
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
for (const cn of CONTROLS) for (const on of ORDERS) if (endOf(cn, on)) rows.push(await cell(cn, on));

const ran = rows.filter((r) => !r.error && r.came);
const line = (r) => [r.control, r.order, `sent ${JSON.stringify(r.sent)}`, `checked ${r.checked}`, `held ${r.held}${r.held ? ` "${String(r.banner).split('\n')[0]}"` : ''}`, `toasts ${JSON.stringify(r.toasts)}`, `change at ${r.changeAt ?? '-'} ms, keyup at ${r.keyupAt} ms, ${r.repeats} repeats, try ${r.try}`];
check(`(listed for reading) every held Space (${rows.length})`, true, rows.map((r) => (r.error ? [r.control, r.order, 'ERROR ' + r.error] : line(r))));
const unchanged = ran.filter((r) => orders[r.order].change === null);
const unchangedBad = unchanged.filter((r) => !controls[r.control].acted(r) || r.toasts.length || r.held);
check(`an unchanged control held with repeats acts once, and nothing is said or held (${unchanged.length})`, unchanged.length && !unchangedBad.length, unchangedBad.map(line));
const changed = ran.filter((r) => orders[r.order].change !== null);
const toasted = changed.filter((r) => endOf(r.control, r.order) === 'toast');
const toastBad = toasted.filter((r) => r.sent.length || r.checked || r.held || JSON.stringify(r.toasts) !== JSON.stringify([MOVED]));
check(`a check box, a radio button or a pill changed before or between the repeats, or a Block Kit button a script changes after the last repeat: one toast "${MOVED}", nothing checked or sent, no hold (${toasted.length})`, toasted.length && !toastBad.length, toastBad.map(line));
const held = changed.filter((r) => endOf(r.control, r.order) === 'held');
const heldBad = held.filter((r) => r.sent.length || !r.held || !String(r.banner).startsWith(HELD) || r.toasts.length);
check(`a Block Kit button changed before or between the repeats, or the star slk's starred commit turns or a Block Kit button slk draws again changed after the last repeat: the hold "${HELD}", nothing sent, no toast (${held.length})`, held.length && !heldBad.length, heldBad.map(line));
check(`every cell met its moment within ${TRIES} tries`, rows.every((r) => r.error || r.came), rows.filter((r) => !r.error && !r.came).map(line));
check(`no cell errors (${rows.filter((r) => r.error).length} of ${rows.length})`, !rows.some((r) => r.error), rows.filter((r) => r.error).map((r) => [r.control, r.order, r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
