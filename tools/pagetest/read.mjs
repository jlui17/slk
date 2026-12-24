// Reading on the page (look.js) and mark unread (unread.js), on the three
// columns of fixture/merged. Run on lib.mjs's stub and headless Chrome;
// every person and message is invented.
//
//   node tools/pagetest/read.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const FIX = fixture('merged');
const ids = Object.fromEntries(fs.readFileSync(path.join(FIX, 'ids.txt'), 'utf8').trim().split('\n').map((l) => l.split(' ')));

// ---------- the stub slk ----------
const state = { scene: 'thread', outcomes: [] };
const part = (name) => {
  if (name === 'outcomes') return '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>';
  const f = path.join(FIX, state.scene, `${name}.html`);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
};
const versions = {};
function push(...names) {
  slk.push(...names);
}
const ALL = ['head', 'thread', 'box', 'outcomes', 'links', 'list', 'channel-head', 'channel', 'channel-box', 'gone'];
const served = [...ALL];
const slk = await stub({ part, versions, parts: served });
const posts = slk.posts;
const looks = () => slk.looks;
const lastLook = () => looks().at(-1);
const seen = () => lastLook()?.seen.join(' ') ?? null;

// ---------- headless Chrome ----------
const tab = await browser({ width: 1440, height: 440 });
const { cdp, js, shot, size } = tab;
const settle = () => sleep(250);
const key = async (k, o) => { await tab.key(k, o); await settle(); };
const click = async (sel) => { await tab.click(sel, { scroll: true }); await settle(); };
const q = (s) => JSON.stringify(s);
const cid = (ts) => `#c-${ts.replace('.', '\\.')}`;
const mid = (ts) => `#m-${ts.replace('.', '\\.')}`;
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const bar = (sel) => js(`[...document.querySelectorAll(${q(sel + ' > .acts button')})].map((b) => b.dataset.action)`);

// The page's clock, moved by a test as time passing would move it, so
// lookIdle and lookBeat pass without waiting a minute: performance.now(),
// an event's timeStamp and an element timing entry's times, each plus the
// same skew. The page compares them with one another (the still rule, a
// paint's time against an input's), so a skew on one alone makes every
// input look older than the last paint. __real is the clock unmoved, and
// __resizedAt the last resize on it. While __noPresentation is set, an
// entry has no presentationTime, as in a browser without it.
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__skew = 0; {
  const real = performance.now.bind(performance);
  performance.now = () => real() + window.__skew;
  window.__real = real;
  addEventListener('resize', () => { window.__resizedAt = real(); });
  const moved = (proto, name, gone = () => false) => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, { ...d, get() { const t = gone() ? 0 : d.get.call(this); return t ? t + window.__skew : t; } });
  };
  moved(Event.prototype, 'timeStamp');
  moved(PerformanceElementTiming.prototype, 'renderTime');
  moved(PerformanceElementTiming.prototype, 'presentationTime', () => window.__noPresentation);
}` });
await size(1440, 440);
await tab.open(slk.url);
await tab.seen();
// Each of the page's markers (whenShown): its number and its times, as the
// page reads them; and the marker live when the banner was last drawn.
await js(`(() => { window.__marked = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.identifier.startsWith('shown-')) window.__marked.push({ n: +e.identifier.slice(6), presentation: e.presentationTime, render: e.renderTime }); }).observe({ type: 'element', buffered: true }); new MutationObserver(() => { window.__bannerMark = +[...document.documentElement.querySelectorAll(':scope > .shown-mark')].at(-1)?.getAttribute('elementtiming').slice(6); }).observe(document.getElementById('held'), { childList: true }); })()`);

const C = 'C1/', T = `C1/${ids.parent}`;
const both = (s) => s === `${C} ${T}`;
const streamsScroll = await js(`[chanStream, stream].map((s) => s.scrollHeight > s.clientHeight + 20)`);
check('both columns are taller than their streams, so they can leave the newest message', streamsScroll.every(Boolean), streamsScroll);

// ---------- looking ----------
check('with no input since it loaded, the page reports nobody looking', looks().every((l) => l.seen.length === 0), looks());
await tab.mouse(700, 300);
await settle();
check('the mouse coming in: someone looks at both columns, each at its newest message', both(seen()), lastLook());
check('... named for the workspace, as this page, and as JSON with no message', lastLook()?.team === 'T1' && lastLook().page && lastLook().message === '' && lastLook().thread === '', lastLook());
const page = lastLook().page;
let n = looks().length;
await tab.mouse(720, 310);
await key('j');
check('more input while looking sends nothing more', looks().length === n, looks().slice(n));

await js(`(() => { stream.scrollTop = 0; })()`);
await settle();
check('the thread scrolled up from its newest reply: only the channel is seen', seen() === C, lastLook());
await js(`(() => { stream.scrollTop = stream.scrollHeight; })()`);
await settle();
check('back at its newest reply: both again', both(seen()), lastLook());

// The newest message's bar drawn under it (select.js puts it there when it
// would cover text above and beside it) makes room to scroll past the
// newest message: the reader is no less at it.
const newestC = await js(`(() => { const m = [...chanStream.querySelectorAll('article.msg')].at(-1); const r = m.getBoundingClientRect(); return [m.id, Math.round(r.left + 40), Math.round(r.top + r.height / 2)]; })()`);
await tab.mouse(newestC[1], newestC[2]);
await settle();
const under = await js(`(() => { const m = document.getElementById(${q(newestC[0])}); m.dataset.bar = 'under'; chanStream.dispatchEvent(new Event('scroll')); return [!!m.querySelector(':scope > .acts'), chanStream.scrollHeight - chanStream.scrollTop - chanStream.clientHeight]; })()`);
await settle();
check("a bar under the newest message, past the scroll's end, leaves both seen", under[0] && under[1] > 4 && both(seen()), { under, look: lastLook() });
await tab.mouse(700, 300);
await settle();

await js(`window.dispatchEvent(new FocusEvent('blur'))`);
await settle();
check('a blur of the window ends the look at once', seen() === '', lastLook());
await js(`window.dispatchEvent(new FocusEvent('focus'))`);
await settle();
check('its focus coming back starts it again', both(seen()), lastLook());

// After a blur the mouse passing over the page on its way to another
// app, or a wheel, is not the reader back; a click or a key is.
await js(`window.dispatchEvent(new FocusEvent('blur'))`);
await settle();
await tab.mouse(650, 320);
await settle();
check('after a blur, the mouse passing over the page is not looking', seen() === '', lastLook());
await js(`chanStream.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 1 }))`);
await settle();
check('... nor is a wheel', seen() === '', lastLook());
await js(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
await settle();
check('... a click is', both(seen()), lastLook());
await js(`window.dispatchEvent(new FocusEvent('blur'))`);
await settle();
await key('j');
check('... and so is a key', both(seen()), lastLook());
await js(`window.dispatchEvent(new FocusEvent('focus'))`);
await settle();

await js(`(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); })()`);
await settle();
check('the page hidden ends the look', seen() === '', lastLook());
await js(`(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); })()`);
await settle();
check('shown again, it looks again', both(seen()), lastLook());

n = looks().length;
await js('window.__skew += 16000');
await sleep(5600);
check('every 15 seconds while looking the page says so again (the heartbeat)', looks().length === n + 1 && both(seen()), looks().slice(n));
n = looks().length;
await js('window.__skew += 61000');
await sleep(5600);
check('a minute with no input ends the look', looks().length === n + 1 && seen() === '', looks().slice(n));
n = looks().length;
await js('window.__skew += 61000');
await sleep(5600);
check('... and nobody looking sends nothing more', looks().length === n, looks().slice(n));
await key('j');
check('a key brings it back', both(seen()), lastLook());
check('every report names the same page', looks().every((l) => l.page === page), [...new Set(looks().map((l) => l.page))]);

// A width that hides a column says so at once, not at the next beat
// five seconds on: the frame's classes follow the width after the
// resize event.
await size(800, await js('innerHeight'));
check('narrowed so the thread takes the channel\'s place: at once, only the thread is seen', seen() === T, lastLook());
await size(1440, await js('innerHeight'));
check('... widened again: at once, both', both(seen()), lastLook());

// A shade over the columns (Jump, All keys) hides them: nobody reads
// them through it, whatever is typed in it.
for (const [what, open] of [['Jump', () => key('p', { ctrl: true })], ['All keys', () => key('?')]]) {
  await open();
  check(`${what} open over the columns: nothing is seen`, seen() === '', lastLook());
  await key('d');
  await tab.mouse(600, 200);
  await settle();
  check(`... nor after a key and the mouse in ${what}`, seen() === '', lastLook());
  await key('Escape');
  check(`... ${what} closed: both again`, both(seen()), lastLook());
}

// Typing in a box is the reader at the page, in either box.
for (const box of ['#box', '#col-chan textarea']) {
  await js('window.__skew += 61000');
  await sleep(5600);
  check(`(${box}) a minute with no input ends the look`, seen() === '', lastLook());
  // The reader's click into the box (tab.asReader): the keys go there.
  await tab.asReader(`document.querySelector(${q(box)}).focus()`);
  await key('a');
  check(`... typing a letter in ${box} counts as looking`, both(seen()), lastLook());
  await key('Backspace');
  await tab.asReader(`document.querySelector(${q(box)}).blur()`);
}

// Under 900 px the t3 look shows one column, the keyboard's (docs/fork.md,
// P1.5): the reader's keyboard is in the thread, as he reads it.
await tab.asReader("(slk.focusColumn(document.getElementById('thread')), 0)");
await size(760, 340);
await settle();
// Short enough that the thread overflows by more than a width change
// takes away, in either look's type. The narrower column wraps the replies onto more lines; a column that
// was at its newest message stays there (page.js).
check('760: the thread takes the channel\'s place and stays at its newest reply: only the thread is seen', seen() === T, lastLook());
check('... its stream is at its bottom', await js(`stream.scrollTop + stream.clientHeight >= stream.scrollHeight - 4`), await js(`[stream.scrollTop, stream.clientHeight, stream.scrollHeight]`));
await js(`(() => { stream.scrollTop = (stream.scrollHeight - stream.clientHeight) / 2; })()`);
await settle();
check('scrolled up, the thread is off its newest reply: nothing is seen', seen() === '', lastLook());
await size(900, 340);
await settle();
// At 900 the t3 look shows the channel beside the thread again, at its
// newest message as it was when the thread took its place, so it is
// seen; the slk look keeps the thread in its place.
check('... and a width change leaves it where the reader put it, off its newest reply: the thread is not seen', !lastLook().seen.includes(T) && await js(`stream.scrollTop + stream.clientHeight < stream.scrollHeight - 4`), { look: lastLook(), stream: await js(`[stream.scrollTop, stream.clientHeight, stream.scrollHeight]`) });
await size(760, 340);
await js(`(() => { stream.scrollTop = stream.scrollHeight; })()`);
await settle();
check('... back at its newest reply, only the thread is seen', seen() === T, lastLook());
await key('q');
state.scene = 'nothread';
push(...ALL);
await sleep(500);
// The close pushed here names no request of his (the stub answers his
// q with nothing), so the page takes it as slk's own, which holds his
// keys now that they were in the thread: he ends the hold.
await tab.endHold();
await settle();
check('the thread closed: the channel is seen', seen() === C, lastLook());
state.scene = 'thread';
push(...ALL);
await sleep(500);
await settle();
for (let i = 0; i < 75 && !(await js('slk.holding()')); i++) await sleep(20);
// The banner's paint time is its own frame's, not the time its entry came:
// the skew moves the entry's times with the page's clock (17: shownSlack).
// Its own frame is that of the marker live when the banner was drawn, or,
// where that marker had no entry, of a newer one (the page's stand-in);
// any earlier frame, such as the paint before the hold, is too early.
// Without a presentationTime the page takes the entry's renderTime.
const bannerPainted = async (time) => {
  for (let i = 0; i < 75 && !(await js('slk.heldPainted()')); i++) await sleep(20);
  const b = await js(`({ painted: slk.heldPainted(), mark: window.__bannerMark, marked: window.__marked.map((m) => ({ n: m.n, at: m.${time} + 17 })), skew: __skew })`);
  const own = b.marked.find((m) => m.n === b.mark);
  const ok = b.painted > 0 && (own ? own.at === b.painted : b.marked.some((m) => m.n > b.mark && m.at === b.painted));
  return { ok, painted: b.painted, mark: b.mark, own: own?.at ?? null, nearest: b.marked.filter((m) => Math.abs(m.at - b.painted) < 1000), skew: b.skew };
};
let banner = await bannerPainted('presentation');
check('with the clock skewed, the banner\'s paint time is its own marker\'s presentationTime plus the slack, not an earlier frame\'s', banner.ok, banner);
await tab.endHold(); // slk opening the thread again on its own holds the keys
await key('q');
state.scene = 'nothread';
push(...ALL);
await sleep(500);
await js('window.__noPresentation = true');
state.scene = 'thread';
push(...ALL);
await sleep(500);
await settle();
for (let i = 0; i < 75 && !(await js('slk.holding()')); i++) await sleep(20);
banner = await bannerPainted('render');
await js('window.__noPresentation = false');
check('... and with no presentationTime (a browser without it), its own marker\'s renderTime plus the slack', banner.ok, banner);
await tab.endHold();
await size(1440, 440);
await settle();

// ---------- mark unread ----------
await click(`${cid(ids.card)} .body p`);
let b = await bar(cid(ids.card));
check('Mark unread has no button on the bar (its place is the More menu the page lacks)', !b.includes('mark-unread') && b.length > 0, { bar: b, banner: await tab.banner() });
await shot('1440-mark-unread-keyline.png');
const kl = await keyline();
check('the key line names U Mark unread', kl.includes('U Mark unread'), kl);
await key('U');
let last = posts.at(-1);
check('U marks the conversation unread from the selected message, with no thread', last?.type === 'mark-unread' && last.channel === 'C1' && last.thread === '' && last.message === ids.card && last.team === 'T1', last);
state.outcomes.push([last.id, 'failed', 'Slack did not mark it unread (channel_not_found).']);
push('outcomes');
await sleep(300);
const note = await js(`document.querySelector(${q(cid(ids.card) + ' .main > .note')})?.textContent || ''`);
check('Slack refusing it shows why under the message', note === 'Slack did not mark it unread (channel_not_found).', note);

await click(`${mid(ids.replycard)} .body`);
await tab.asReader(`[...document.querySelectorAll('#hints > button')].find((h) => h.textContent.includes('Mark unread')).click()`);
await settle();
last = posts.at(-1);
check('on a reply, a click on its hint marks the thread unread from the reply', last?.type === 'mark-unread' && last.thread === ids.parent && last.message === ids.replycard, last);
await click(`${mid(ids.parent)} .body p`);
check('the thread\'s first message has no Mark unread in the thread, as in slk', !(await keyline()).includes('U Mark unread'), await keyline());
n = posts.length;
await key('U');
check('... and U there sends nothing', posts.length === n, posts.slice(n));

await key('?');
const all = await js(`[...document.querySelectorAll('.allkeys section')].map((s) => s.querySelector('h3').textContent + ': ' + [...s.querySelectorAll('.row')].map((r) => r.textContent.trim().replace(/\\s+/g, ' ')).join(' | '))`);
check('All keys lists U Mark unread with the selected message\'s keys', all.some((g) => g.startsWith('On the selected message') && g.includes('U Mark unread')), all);
await shot('1440-allkeys.png');
await key('Escape');

// P1.5: under 900 px the t3 look's Slack view shows the keyboard's
// column alone, at 760 wide enough for every key: its line fills at 600.
const fullW = await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack'") ? 600 : 760;
// size(fullW, 900), asking clickWaits in the frame that shows the new
// size, before size's own 250 ms. The question judges only within the
// still time of the resize: a try that asks 400 ms or more after it
// misses its moment, and the resize is taken again, up to 5 tries.
const resizeTries = [];
for (let i = 0; i < 5 && !(resizeTries.at(-1)?.since < 400); i++) {
  if (i) {
    await size(1440, 440);
    await settle();
  }
  await cdp('Emulation.setDeviceMetricsOverride', { width: fullW, height: 900, deviceScaleFactor: 2, mobile: false });
  await cdp('Page.captureScreenshot', { format: 'png' });
  resizeTries.push(await js(`(() => { const r = document.querySelector(${q(mid(ids.reply) + ' .body p')}).getBoundingClientRect(); return { waits: Math.round(slk.clickWaits(r.left + r.width / 2, r.top + r.height / 2)), since: Math.round(__real() - __resizedAt), skew: __skew }; })()`));
}
const justResized = resizeTries.at(-1);
console.log(`INFO just resized: ${JSON.stringify(resizeTries)}`);
if (justResized.since >= 400) check('with the clock skewed, a click on the message the resize just moved waits as the reader does: the test missed its moment', false, resizeTries);
else check('with the clock skewed, a click on the message the resize just moved waits as the reader does', justResized.waits > 0, resizeTries);
await sleep(250);
await click(`${mid(ids.reply)} .body p`);
await shot(`${fullW}-mark-unread-keyline.png`);
const kl760 = await keyline();
// Either look's type fills the line at 760 (the t3 look's since round 4
// added M More) and Mark unread, the last, gives way; where the line's
// fixed end ("Ctrl+K Actions", "? All keys") leaves no room for it,
// Delete gives way after it.
check(`${fullW}, on your own reply: the full key line gives Mark unread up before Edit (All keys and the list of actions keep it)`, !kl760.includes('U Mark unread') && kl760.includes('E Edit'), kl760);

// ---------- the page going away ----------
n = looks().length;
await tab.open('about:blank');
// The page that went says so as it goes: its report is on its way.
for (let i = 0; i < 100 && looks().length <= n; i++) await sleep(20);
check('a page that goes away says nobody is looking', looks().length > n && seen() === '', looks().slice(n));

const errors = tab.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();
