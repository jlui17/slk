// An app's container blocks (container.go, plans.js): a titled group in
// a frame, and one that folds opens and shuts in place. A click on its
// header turns that container alone, as in Slack; z on the selected
// message opens every fold of the message when any is shut and shuts
// them all otherwise, as the terminal's z does. The fold shows in the
// press's own frame, moves nothing above it, and stays as he left it
// when slk draws the message again. What a container holds works as it
// does outside one: a link, a mention, a button slk presses. The fold's
// mark is the one a plan and a long card carry. An app's Home has no
// fold: a container there is drawn open. The thread and the Home are
// internal/gui's own rendering of invented messages (fixture/containers,
// TestContainersFixture). Run on lib.mjs's stub and headless Chrome.
//
//   node tools/pagetest/containers.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const J = JSON.stringify;
const REPORT = 'm-1796291880.000100'; // three folds that start shut, two buttons under them
const DIGEST = 'm-1796292720.000100'; // does not fold: wide, an icon, a line under its header
const ICON = 'm-1796293500.000100'; // folds, starts shut, with an icon
const BARE = 'm-1796294100.000100'; // two that start shut with no subtitle: a plain title, and a rich text one with a link and a mention
const FULL = 'm-1796294700.000100'; // full width, starts open, a button inside it and a button under it
const ROLLOUT = 'm-1796295300.000100'; // a plan, a container and a long card: the page's three folds
const LONG = 'm-1796296800.000100'; // narrow, a long title, starts shut
const MOVE = 'm-1796297400.000100'; // starts open: a list, a mention and a link, an image, a button
let threadFile = 'thread.html';
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => fs.readFileSync(fixture('containers', threadFile), 'utf8'),
  box: () => '<div data-team="T1" data-thread="C1/1796290860.000100" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>',
  outcomes: () => '<div></div>',
};
const picture = (w, h, fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`;
const s = await stub({
  part: (n) => parts[n]?.(), parts: Object.keys(parts),
  other(name, req, res) {
    if (req.method !== 'GET' || !name.startsWith('img/')) return false;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end(name === 'img/gui-dee86b43f19675f0a3e1' ? picture(64, 64, '#5b8def') : picture(480, 200, '#8a94a6'));
    return true;
  },
});
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
await page.open(s.url);
await sleep(600);

// stateOf is a message's containers as the page shows them now, and
// where the message and each container's header stand in the window.
// markOf is the fold's mark an element carries (plans.css): its width
// and where it points, '' when it carries none.
await js(`(window.markOf = (el, pseudo) => { const c = el && getComputedStyle(el, pseudo); return c && c.content !== 'none' ? c.width + ' ' + (c.transform === 'none' ? 'right' : 'down') : ''; }, 0)`);
await js(`(window.stateOf = (id) => {
  const m = document.getElementById(id);
  const s = m.closest('.stream');
  const y = (el) => Math.round(el.getBoundingClientRect().top * 10) / 10;
  return {
    top: y(m), scroll: s.scrollTop, first: y(s.querySelector('article.msg')),
    cbs: [...m.querySelectorAll('.cb')].map((c) => ({
      folds: c.matches('.folds'), shut: c.matches('.shut'), shown: c.querySelector('.cb-body').getClientRects().length > 0,
      top: y(c), w: Math.round(c.getBoundingClientRect().width),
      mark: markOf(c.querySelector('.cb-title'), '::after'),
    })),
  };
}, 0)`);
const state = (id) => js(`stateOf(${J(id)})`);
const shuts = async (id) => (await state(id)).cbs.map((c) => (c.shut ? 'shut' : 'open')).join(' ');
const hints = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim())");
const sel = (id) => page.asReader(`(() => { const el = document.getElementById(${J(id)}); slk.focusColumn?.(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
// A click on the nth container's title of a message, or (side) on its
// header's empty right end.
const headAt = (id, n, side = false) => js(`(() => {
  const head = document.getElementById(${J(id)}).querySelectorAll('.cb')[${n}].querySelector('.cb-head');
  const t = head.querySelector('.cb-title').getBoundingClientRect();
  const h = head.getBoundingClientRect();
  return ${side} ? [h.right - 14, h.top + h.height / 2] : [t.left + 24, t.top + 10];
})()`);
const clickHead = async (id, n, side = false) => page.mouse(...(await headAt(id, n, side)), true);
// framed runs act, the reader's press, and answers the message's state
// in the first frame after the press's event: what that frame paints.
const framed = async (type, id, act) => {
  await js(`(window.__frame = null, addEventListener(${J(type)}, function f() { removeEventListener(${J(type)}, f, true); requestAnimationFrame(() => { window.__frame = stateOf(${J(id)}); }); }, true), 0)`);
  await act();
  for (let i = 0; i < 40 && !(await js('!!window.__frame')); i++) await sleep(25);
  return js('window.__frame');
};
const same = (a, b) => Math.abs(a - b) < 0.6;
// unmoved says whether nothing above the nth container's body moved
// from state a to state b: the stream's first message, the message, the
// header itself, and the stream's scroll.
const unmoved = (a, b, n) => same(a.first, b.first) && same(a.top, b.top) && same(a.cbs[n].top, b.cbs[n].top) && a.scroll === b.scroll;

// ---------- as it opens ----------
await sel(REPORT);
let st = await state(REPORT);
check('the report\'s three containers start shut, as the app asked: their headers show and what they hold does not', st.cbs.length === 3 && st.cbs.every((c) => c.folds && c.shut && !c.shown), st);
check('a shut container carries the fold\'s mark after its title, a chevron 14 px wide that points right', st.cbs.every((c) => c.mark === '14px right'), st.cbs.map((c) => c.mark));
const heads = await js(`[...document.getElementById(${J(REPORT)}).querySelectorAll('.cb-head')].map((h) => [h.querySelector('.cb-title').textContent, h.querySelector('.cb-sub').textContent, h.querySelector('.cb-sub').getClientRects().length > 0])`);
check('a shut container shows its title and its subtitle', J(heads) === J([['Shipped: 4 kiosk fixes', 'Merged since Monday', true], ['In review: 3 changes', 'Waiting on a second reader', true], ['Blocked: 2 questions', 'Needs an answer from the dock team', true]]), heads);
check('the page draws the containers and not Slack\'s fallback text or a line for a block it cannot draw', await js(`!document.querySelector('#thread .nodraw') && !document.getElementById(${J(REPORT)}).textContent.includes('Kiosk report')`));
st = await state(DIGEST);
const digest = await js(`(() => { const c = document.getElementById(${J(DIGEST)}).querySelector('.cb'); const i = c.querySelector('.cb-icon').getBoundingClientRect(); return { line: getComputedStyle(c.querySelector('.cb-head')).borderBottomWidth, icon: [i.width, i.height], pointer: getComputedStyle(c.querySelector('.cb-head')).cursor }; })()`);
check('a container that does not fold shows what it holds and carries no chevron, and its header is no click target', st.cbs.length === 1 && !st.cbs[0].folds && st.cbs[0].shown && st.cbs[0].mark === '' && digest.pointer !== 'pointer', [st, digest]);
check('its header divider is a line under the header, and its icon stands 32 px square before the title', digest.line === '1px' && J(digest.icon) === J([32, 32]), digest);
st = await state(MOVE);
check('a container that folds and starts open shows what it holds, its mark pointing down', st.cbs[0].folds && !st.cbs[0].shut && st.cbs[0].shown && st.cbs[0].mark === '14px down', st);
check('the key line offers z Expand on a message with a shut container', (await hints()).includes('z Expand'), await hints());
await page.shot('containers-shut-1440.png');

// ---------- the fold's look ----------
// One mark for the page's three folds, which the rollout message has
// side by side: a plan's title, a container's header, a long card's row.
const marks = await js(`(() => {
  const m = document.getElementById(${J(ROLLOUT)});
  const of = (sel, pseudo) => { const el = m.querySelector(sel); const c = el && getComputedStyle(el, pseudo); return { mark: markOf(el, pseudo), mask: c?.maskImage || c?.webkitMaskImage || '', opacity: c?.opacity }; };
  return [of('.plan.folds > h3', '::after'), of('.cb-title', '::after'), of('.fold-row', '::before')];
})()`);
check('a plan\'s title, a container\'s header and a long card\'s fold row carry one mark: the same chevron, 14 px, pointing right while shut, at 70% of the colour of its words', marks.every((k) => k.mark === '14px right' && k.mask.includes('svg') && k.mask === marks[0].mask && k.opacity === '0.7'), marks);
// The lines that carry it, with the mark and with it taken away.
const tall = (off) => js(`(() => {
  const sheet = new CSSStyleSheet();
  if (${off}) sheet.replaceSync('.plan.folds > h3::after, .cb-title::after, .fold-row::before { display: none !important; }');
  document.adoptedStyleSheets = [sheet];
  const m = document.getElementById(${J(ROLLOUT)});
  const h = ['.plan.folds > h3', '.cb-title', '.fold-row'].map((q) => m.querySelector(q).getBoundingClientRect().height);
  document.adoptedStyleSheets = [];
  return h;
})()`);
check('the mark makes no line taller: the plan\'s title, the container\'s title and the fold row are as tall with it as without', J(await tall(false)) === J(await tall(true)), [await tall(false), await tall(true)]);
const icon = await js(`(() => { const c = document.getElementById(${J(ICON)}).querySelector('.cb'); const i = c.querySelector('.cb-icon').getBoundingClientRect(); return { shut: c.matches('.folds.shut'), icon: [i.width, i.height], mark: markOf(c.querySelector('.cb-title'), '::after'), sub: c.querySelector('.cb-sub').getClientRects().length > 0 }; })()`);
check('a container that folds may carry an icon: shut, it shows the icon, the title with the mark after it, and the subtitle', icon.shut && J(icon.icon) === J([32, 32]) && icon.mark === '14px right' && icon.sub, icon);
const titles = await js(`[...document.getElementById(${J(BARE)}).querySelectorAll('.cb-title')].map((t) => Math.round(t.getBoundingClientRect().height))`);
check('a rich text title keeps the mark on its line: it is as tall as a plain one-line title', titles.length === 2 && titles[0] === titles[1], titles);
const gap = (id) => js(`(() => { const m = document.getElementById(${J(id)}); return Math.round((m.querySelector('.cb-sub').getBoundingClientRect().top - m.querySelector('.cb-title').getBoundingClientRect().bottom) * 10) / 10; })()`);
check('the subtitle stands clear of the title, as far under a title that wraps as under a one-line one', (await gap(REPORT)) > 0 && (await gap(LONG)) === (await gap(REPORT)), [await gap(REPORT), await gap(LONG)]);
// The frame inside the message the keyboard is on (the report), and
// outside it (the digest).
const strong = await js(`(() => { const p = document.createElement('i'); p.style.color = 'var(--line-strong)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; })()`);
const edge = (id) => js(`getComputedStyle(document.getElementById(${J(id)}).querySelector('.cb')).borderTopColor`);
check('a container\'s frame is the stronger line inside the message the keyboard is on, where the message\'s tint is near the quiet line, and the quiet line elsewhere', (await edge(REPORT)) === strong && (await edge(DIGEST)) !== strong, [strong, await edge(REPORT), await edge(DIGEST)]);
// The header under the pointer.
const head0 = () => js(`(() => { const h = document.getElementById(${J(REPORT)}).querySelector('.cb-head'); const c = getComputedStyle(h); return { cursor: c.cursor, shade: c.backgroundColor, mark: getComputedStyle(h.querySelector('.cb-title'), '::after').opacity }; })()`);
const rest = await head0();
await page.mouse(...(await headAt(REPORT, 0)));
await sleep(100);
const over = await head0();
check('the header of a container that folds shades under the pointer, with a pointer cursor and its mark at full strength', rest.shade === 'rgba(0, 0, 0, 0)' && rest.mark === '0.7' && over.cursor === 'pointer' && over.shade !== rest.shade && over.mark === '1', [rest, over]);
await page.shot('containers-hover-1440.png');
await page.mouse(3, 3);
await sleep(100);

// ---------- a click on a header ----------
const sent = s.posts.length;
let before = await state(REPORT);
let at = await framed('click', REPORT, () => clickHead(REPORT, 1));
check('a click on a container\'s title opens that container in the press\'s own frame, and leaves the others shut', at && !at.cbs[1].shut && at.cbs[1].shown && at.cbs[0].shut && at.cbs[2].shut, at);
check('in that frame nothing above what opened has moved: the thread\'s first message, the message, the header', at && unmoved(before, at, 1), [before, at]);
await sleep(300);
st = await state(REPORT);
check('and nothing moves after it: the next frames are the press\'s', unmoved(before, st, 1) && !st.cbs[1].shut, [before, st]);
check('the click selects the message, as a click on a fold row does', (await js('slk.selected()?.id')) === REPORT);
check('the open container\'s mark points down', st.cbs[1].mark === '14px down', st.cbs[1].mark);
await page.shot('containers-open-1440.png');
at = await framed('click', REPORT, () => clickHead(REPORT, 1, true));
check('a click on the header\'s empty end shuts it again, in the press\'s own frame, and nothing above moves', at && at.cbs[1].shut && !at.cbs[1].shown && unmoved(before, at, 1), [before, at]);

// ---------- z ----------
at = await framed('keydown', REPORT, () => page.key('z'));
check('z opens every container of the selected message, in the key\'s own frame, and the message stays where it is', at && at.cbs.every((c) => !c.shut && c.shown) && same(before.top, at.top) && same(before.first, at.first), at);
check('the key line then offers z Collapse', (await hints()).includes('z Collapse'), await hints());
at = await framed('keydown', REPORT, () => page.key('z'));
check('z again shuts them all, in the key\'s own frame, and the message stays where it is', at && at.cbs.every((c) => c.shut && !c.shown) && same(before.top, at.top) && same(before.first, at.first), [before, at]);
await clickHead(REPORT, 0);
check('with one open and two shut the key line offers z Expand', (await shuts(REPORT)) === 'open shut shut' && (await hints()).includes('z Expand'), [await shuts(REPORT), await hints()]);
await page.key('z');
check('and z opens the rest', (await shuts(REPORT)) === 'open open open');
await page.key('z');
check('z shuts all three', (await shuts(REPORT)) === 'shut shut shut');
await sel(DIGEST);
check('z is not in the key line on a message whose container does not fold', !(await hints()).some((h) => h.startsWith('z')), await hints());
await page.key('z');
check('z there changes nothing', (await state(DIGEST)).cbs[0].shown && (await shuts(REPORT)) === 'shut shut shut');
check('folding sent slk nothing', s.posts.length === sent, s.posts.slice(sent));

// ---------- slk draws the message again ----------
await sel(MOVE);
await clickHead(MOVE, 0);
check('a click shuts a container that starts open', (await shuts(MOVE)) === 'shut');
await sel(REPORT);
await clickHead(REPORT, 1);
before = await state(REPORT);
threadFile = 'thread-reacted.html';
s.push('thread');
await sleep(500);
st = await state(REPORT);
check('a reaction arriving draws the message again', await js(`!!document.getElementById(${J(REPORT)}).querySelector('.reacts') && !!document.getElementById(${J(MOVE)}).querySelector('.reacts')`));
check('the container he opened is still open and the others still shut', (await shuts(REPORT)) === 'shut open shut', await shuts(REPORT));
check('and it stands where it stood', unmoved(before, st, 1), [before, st]);
check('the container he shut, which the app draws open, is still shut', (await shuts(MOVE)) === 'shut', await shuts(MOVE));

// ---------- what a container holds works as outside one ----------
const tabs = (await page.tabs()).length;
const n0 = s.posts.length;
await page.click(`[id=${J(REPORT)}] .cb:not(.shut) .cb-body a`);
await sleep(600);
const opened = (await page.tabs()).map((t) => t.url);
check('a link in a container opens in a new tab, as a link anywhere, and turns no fold', opened.length === tabs + 1 && opened.some((u) => u.startsWith('https://kiosk.example/changes/21')) && (await shuts(REPORT)) === 'shut open shut' && s.posts.length === n0, [opened, await shuts(REPORT)]);
// A link and a mention in a container's title: the click is theirs.
await sel(BARE);
const tabs2 = (await page.tabs()).length;
await page.click(`[id=${J(BARE)}] .cb-title a`);
await sleep(600);
const opened2 = (await page.tabs()).map((t) => t.url);
check('a click on a link in a container\'s title opens the link in a new tab and turns no fold', opened2.length === tabs2 + 1 && opened2.some((u) => u.startsWith('https://kiosk.example/walks/7')) && (await shuts(BARE)) === 'shut shut', [opened2, await shuts(BARE)]);
await page.click(`[id=${J(BARE)}] .cb-title button.mention`);
await sleep(300);
const who = s.posts.filter((p) => p.type === 'profile').at(-1);
check('a click on a mention in a container\'s title asks slk for that person\'s card and turns no fold', who?.user === 'U2' && who?.message === BARE.slice(2) && (await shuts(BARE)) === 'shut shut', [who, await shuts(BARE)]);
await page.key('Escape');
await sleep(200);
// b, Tab and the arrows go to the buttons the page shows: one inside a
// shut container is not among them.
await sel(FULL);
const on = () => js('document.activeElement?.matches?.("button.press") ? document.activeElement.textContent.trim() : ""');
await page.key('b');
let walk = [await on()];
await page.key('Tab');
walk.push(await on());
await page.key('Tab');
walk.push(await on());
check('with a container open b goes to the button inside it, Tab to the one under it and round again', J(walk) === J(['See the checks', 'Snooze the report', 'See the checks']), walk);
await page.key('Escape');
await clickHead(FULL, 0);
await page.key('b');
walk = [await shuts(FULL), await on()];
await page.key('Tab');
walk.push(await on());
await page.key('ArrowRight');
walk.push(await on());
await page.key('ArrowLeft');
walk.push(await on());
check('with it shut b goes to the button under it, and Tab and the arrows stay there', J(walk) === J(['shut', 'Snooze the report', 'Snooze the report', 'Snooze the report', 'Snooze the report']), walk);
await page.key('Escape');
// A message with a plan, a container and a long card: z turns them
// together, a click on the container's header turns it alone.
await sel(ROLLOUT);
const three = () => js(`(() => { const m = document.getElementById(${J(ROLLOUT)}); return ['.plan', '.cb', '.att'].map((q) => (m.querySelector(q).matches('.folds.shut') ? 'shut' : 'open')).join(' '); })()`);
walk = [await three()];
await page.key('z');
walk.push(await three());
await clickHead(ROLLOUT, 0);
walk.push(await three());
await page.key('z');
walk.push(await three());
await page.key('z');
walk.push(await three());
check('a plan, a container and a long card in one message start shut; z opens the three, a click on the container\'s header shuts it alone, z opens it again, and z shuts the three', J(walk) === J(['shut shut shut', 'open open open', 'open shut open', 'open open open', 'shut shut shut']), walk);
await sel(MOVE);
check('b is not offered for a button inside a shut container', !(await hints()).some((h) => h.startsWith('b ')), await hints());
await page.key('z');
check('z opens the container he shut', (await shuts(MOVE)) === 'open');
check('and b is offered for its button', (await hints()).some((h) => h.startsWith('b ')), await hints());
await page.click(`[id=${J(MOVE)}] .cb-body button.mention`);
await sleep(300);
const asked = s.posts.filter((p) => p.type === 'profile').at(-1);
check('a click on a mention in a container asks slk for that person\'s card, naming the message', asked?.user === 'U1' && asked?.message === MOVE.slice(2) && (await shuts(MOVE)) === 'open', asked);
await page.key('Escape');
await sleep(200);
const drawn = await js(`document.querySelector('[id=${J(MOVE)}] button.press').dataset.drawn`);
await page.click(`[id=${J(MOVE)}] button.press`);
await sleep(300);
const press = s.posts.filter((p) => p.type === 'press').at(-1);
check('a click on a button in a container sends slk a press with the button\'s own block and action ids and its place among the message\'s buttons, and turns no fold', J([press?.message, press?.index, press?.block, press?.action, press?.drawn]) === J([MOVE.slice(2), 0, 'move-acts', 'approve', drawn]) && (await shuts(MOVE)) === 'open', [press, await shuts(MOVE)]);
await sleep(600);

// ---------- the reader's place ----------
await page.size(1440, 520);
await sleep(300);
await page.key('z'); // the kiosk move shut: the long title's container stands near the end
await page.key('G');
await sleep(300);
check('the stream is at its newest message, where it follows what comes in', await js("slk.atEnd(document.getElementById('stream'))"));
before = await state(LONG);
at = await framed('click', LONG, () => clickHead(LONG, 0));
check('at the stream\'s end a click opens a container downward: its header and all above it stay where they are', at && !at.cbs[0].shut && unmoved(before, at, 0), [before, at]);
await sleep(300);
check('and they stay there in the frames after', unmoved(before, await state(LONG), 0), [before, await state(LONG)]);
await clickHead(LONG, 0);
st = await state(LONG);
check('shut again, the stream is where it was, at its end', st.cbs[0].shut && unmoved(before, st, 0) && await js("slk.atEnd(document.getElementById('stream'))"), [before, st]);
// z there, on the message the click selected.
before = await state(LONG);
at = await framed('keydown', LONG, () => page.key('z'));
check('at the stream\'s end z opens the selected message\'s container downward too, in the key\'s own frame: its header and all above it stay where they are', at && !at.cbs[0].shut && at.cbs[0].shown && unmoved(before, at, 0), [before, at]);
await page.shot('containers-z-at-end.png');
at = await framed('keydown', LONG, () => page.key('z'));
check('and z shuts it where it stands, the stream at its end', at && at.cbs[0].shut && unmoved(before, at, 0) && await js("slk.atEnd(document.getElementById('stream'))"), [before, at]);
// A message partly under the stream's bottom edge: its third header in
// view, its buttons below the edge.
await page.asReader(`(() => { const s = document.getElementById('stream'); const h = document.getElementById(${J(REPORT)}).querySelectorAll('.cb-head')[2]; s.scrollTop += h.getBoundingClientRect().bottom - s.getBoundingClientRect().bottom + 8; })()`);
await sleep(300);
before = await state(REPORT);
at = await framed('click', REPORT, () => clickHead(REPORT, 2));
check('a click on a header of a message that reaches under the stream\'s edge opens it where it is: the page does not scroll the message into view under the press', at && !at.cbs[2].shut && unmoved(before, at, 2), [before, at]);
await sleep(300);
check('nor in the frames after', unmoved(before, await state(REPORT), 2), [before, await state(REPORT)]);
// z on a container whose header he scrolled past: shut, its message is
// in view, not above it.
await sel(MOVE);
await page.key('z');
await page.asReader(`(() => { const s = document.getElementById('stream'); s.scrollTop += document.getElementById(${J(MOVE)}).getBoundingClientRect().top - s.getBoundingClientRect().top + 140; })()`);
await sleep(300);
const past = await js(`document.getElementById(${J(MOVE)}).getBoundingClientRect().top < document.getElementById('stream').getBoundingClientRect().top`);
await page.key('z');
await sleep(300);
const shown = await js(`(() => { const m = document.getElementById(${J(MOVE)}).getBoundingClientRect(); const s = document.getElementById('stream').getBoundingClientRect(); return [m.top >= s.top - 0.5, m.bottom <= s.bottom + 0.5]; })()`);
check('z on a container whose header he scrolled past shuts it and leaves its message in view', past && (await shuts(MOVE)) === 'shut' && shown[0] && shown[1], [past, shown]);

// ---------- widths ----------
await page.size(1440, 900);
await sleep(300);
const widths = () => js(`[${J(LONG)}, ${J(REPORT)}, ${J(DIGEST)}].map((id) => { const m = document.getElementById(id); const c = m.querySelector('.cb').getBoundingClientRect(); const b = m.querySelector('.body').getBoundingClientRect(); return [Math.round(c.width), c.right <= b.right + 0.5]; })`);
let w = await widths();
check('where the column has the room a narrow container is 320 px wide, a standard one 480 and a wide one 640, Slack\'s widths', J(w.map((x) => x[0])) === J([320, 480, 640]) && w.every((x) => x[1]), w);
const fullW = await js(`(() => { const m = document.getElementById(${J(FULL)}); return [m.querySelector('.cb').getBoundingClientRect().width, m.querySelector('.body').getBoundingClientRect().width].map(Math.round); })()`);
check('a full-width container is as wide as its message', fullW[0] === fullW[1] && fullW[0] > 640, fullW);
await sel(REPORT);
await page.key('z');
await page.shot('containers-all-open-1440.png');
await page.size(760, 900);
await sleep(300);
w = await widths();
check('at 760 px no container reaches past its message', w.every((x) => x[1]), w);
await sel(REPORT);
await page.shot('containers-760.png');

// ---------- a container in an app's Home ----------
// The Home keeps no folds: a container the block says starts collapsed
// is drawn open there, with no mark, and its header is no click target.
const homeParts = {
  'channel-head': () => '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>',
  channel: () => '<div class="msgs" data-team="" data-thread=""><p class="empty">slk is showing Home.</p></div>',
  'view-apphome': () => fs.readFileSync(fixture('containers', 'apphome.html'), 'utf8'),
  outcomes: () => '<div></div>',
};
const h = await stub({ part: (n) => homeParts[n]?.(), parts: Object.keys(homeParts) });
await page.size(1440, 900);
await page.open(h.url);
await sleep(600);
const homeCb = () => js(`(() => {
  const c = document.querySelector('.vw.home .cb');
  if (!c) return null;
  const head = c.querySelector('.cb-head');
  const r = head.getBoundingClientRect();
  return { folds: c.matches('.folds'), shown: c.querySelector('.cb-body').getClientRects().length > 0, mark: getComputedStyle(c.querySelector('.cb-title'), '::after').content, cursor: getComputedStyle(head).cursor, at: [r.left + 40, r.top + 12] };
})()`);
let hc = await homeCb();
check('a container in an app\'s Home is drawn open, with no fold\'s mark, and its header is no click target', hc && !hc.folds && hc.shown && hc.mark === 'none' && hc.cursor !== 'pointer', hc);
await page.shot('containers-home-1440.png');
if (hc) await page.mouse(...hc.at, true);
hc = await homeCb();
check('a click on its header changes nothing', hc && hc.shown, hc);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=thread
