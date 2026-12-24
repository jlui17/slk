// A press outside a layer with nothing changed: held down for 0, 40, 150
// or 700 ms before its release, or with his key y or j going down and up
// while the button is down. Every time: no hold, and the layer's
// outsidePress row (a menu closes and nothing else happens; a question
// closes and the press acts where it lands: the message is selected, the
// link opens its tab, the reaction is sent, the list's row opens its
// conversation, the box takes the cursor). A key during the press is
// dropped with "Finish the click first." and does nothing else (y is
// More's Copy text and the question's Remove). His next key holds
// nothing. Every press comes after the page painted slk's answer to his
// key (no request in flight, the answer painted: caughtUp and page.seen,
// the walks' wait). The family that waits then waits out the still time
// of what the pointer is on; the family that does not wait presses with
// no further delay (a quick press, and one with his y during it). Each
// cell runs twice.
//
// What scrolls a stream as a layer opens: a question (the delete
// question in the thread, Remove preview in the channel) is put in under
// its message. A stream that stands at its bottom stays there, so it
// scrolls by the question's height (thread 271 to 361, channel 72 to
// 142). Then the question is scrolled into view (ask.js, show, which is
// slk.placeLayer): a stream where the question does not fit in view
// under its message scrolls by placeLayer (the thread 1 px above its
// bottom, 270 to 361), and one where it fits keeps its place (the thread
// with the message's bottom 150 px above the stream's: thread 200, the
// question 82 px tall). Remove preview has no stand of the second kind:
// its message (c-6.0, the stub's only message of his with a link
// preview) is the channel's last, and the channel holds 72 px more than
// it shows, so even at its top the question ends 19 px below the view
// (the channel scrolls 0 to 19): it keeps the one stand, at its bottom.
// More's menu is drawn over the stream and scrolls nothing. The opener's
// select (layers/setup.mjs, sel) centres the message with
// scrollIntoView: that scroll is the test's own, not slk's, and every
// cell waits out the still time after it. So each cell selects the
// layer's message, puts the layer's stream where its stand says, waits
// out the still time, and only then presses the layer's key, and its
// group is fixed: where the stream
// scrolled under the target, still rule A dates that scroll at the frame
// that showed it, and a press at once on what it moved is refused with
// "The page moved. Click again.", sends nothing and leaves the layer
// open, and the same press once the wait is over does the row's outcome;
// elsewhere nothing changed (where the delete question fit, its own
// stream stood still under it) and the press, at once too, does the
// row's outcome. A cell
// fails, saying the test missed its moment, when what it measures is not
// the state it is built for: the target's stream (read before the key
// and at the press) did not do what its group says, a paint was still
// owed at a press at once, or the still time was over at a press at once
// on what moved.
//
// The paint guard has cells of its own, before the paint by
// construction: for each layer slk's answer opens (More by M, Remove
// preview by x; D's question opens in the page with no request, so it
// has none) and each pointer (mouse, pen), the stub answers his key with
// the page's frames held, so the layer is open and its paint owed; his
// press outside it holds with the true cause and sends nothing; once the
// frames run and the hold ends, the layer has the cursor, and the same
// press after the wait does the row's outcome. hold-answer-layer.mjs
// holds x's question to a mouse press the same way, but not More, not a
// pen, and not the press after the hold.
//
// Before, the cell opened the layer with the opener's select and key at
// once, so a press at once came inside or outside the still time of the
// select's own scroll and the question's by chance, and before or after
// the answer's paint by chance: More and Remove preview at once failed in
// some rounds and not in others, and the paint guard held a varying count.
//
// Headless Chrome makes no frame for seconds after a tab the page opened
// is closed (a link's): each cell waits for a frame before it starts.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { page, js, state, s, sel, press, until, P, M } from './layers/setup.mjs';
import { paintHeld } from './paint/held.mjs';

deadlineIn(3_600_000);
state.refuse = () => false;
const kinds = { more: 'closes it', 'remove-preview': 'closes it and acts', delete: 'closes it and acts' };
// Each layer's message, key and stream (layers/setup.mjs's openers), and
// where its stream stands before the key.
const keyed = { more: [`m-${P}`, 'M', 'stream'], 'remove-preview': ['c-6.0', 'x', 'chan-stream'], delete: [`m-${M}`, 'D', 'stream'] };
const ROOM = 'with room under its message';
const stands = { more: ['as selected'], 'remove-preview': ['at its bottom'], delete: ['at its bottom', ROOM] };
// Where the stream stands when the layer's opening scrolls it.
const scrollsAt = { more: [], 'remove-preview': ['at its bottom'], delete: ['at its bottom'] };
// placeStream puts stream sid where stand st says: at its bottom, or with the
// message's bottom 150 px above the stream's bottom.
const placeStream = (st, sid, msg) => st === 'as selected' ? null : page.asReader(`(() => { const s = document.getElementById('${sid}'); if (${JSON.stringify(st)} === 'at its bottom') s.scrollTop = s.scrollHeight - s.clientHeight; else s.scrollTop += document.getElementById('${msg}').getBoundingClientRect().bottom - (s.getBoundingClientRect().bottom - 150); return 0; })()`);
// Each target: where the press lands, and what it does when it acts.
const targets = {
  'a channel message': { q: '#col-chan .stream-in article.msg .body p', acts: 'selects', col: '#col-chan' },
  'a thread message': { q: '#col-main .stream-in article.msg .body p', acts: 'selects', col: '#col-main' },
  'a link in a message': { q: '#col-chan .stream-in article.msg .body a[href]', acts: 'opens its tab' },
  'a reaction': { q: '#col-chan .stream-in article.msg .reacts .react', acts: 'reacts' },
  'a channel row in the list': { q: '#list .lrow:not([aria-current="true"]) .nm', acts: 'opens it' },
  "the channel's box": { q: '#col-chan textarea', acts: 'takes the cursor', field: '#col-chan textarea' },
  'the reply box': { q: '#box', acts: 'takes the cursor', field: '#box' },
};
const keyOf = { y: ['KeyY', 89], j: ['KeyJ', 74] };
const ways = [
  ...[0, 40, 150, 700].map((rest) => ({ name: `${rest} ms`, rest, waits: true })),
  ...['y', 'j'].map((key) => ({ name: `his ${key} during it`, rest: 160, key, waits: true })),
  { name: 'at once, quick', rest: 0, waits: false },
  { name: 'at once, his y during it', rest: 160, key: 'y', waits: false },
];
const notShown = "Keys held · The page had not shown slk's answer to your request yet.";
const aFrame = () => js("new Promise((r) => { requestAnimationFrame(() => r(true)); setTimeout(() => r(false), 10000); })");
const quiet = new Set(['look', 'draft', 'draft-preview', 'seen', 'read', 'typing', 'older']);
const mouseAt = (type, xy, buttons, pointerType = 'mouse') => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1, pointerType });
const keyAt = (type, key) => page.cdp('Input.dispatchKeyEvent', { type, key, code: keyOf[key][0], windowsVirtualKeyCode: keyOf[key][1], ...(type === 'keyDown' ? { text: key, unmodifiedText: key } : {}) });
const closeOtherTabs = async () => {
  const href = await js('location.href');
  for (const t of await page.tabs()) {
    if (t.url === href) continue;
    const port = new URL(t.webSocketDebuggerUrl || 'ws://127.0.0.1:0/').port;
    if (port && port !== '0') await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
  }
  await page.cdp('Page.bringToFront', {}).catch(() => {});
};
const MOVED = 'The page moved. Click again.';
// scrolls is each stream's scroll position, by id.
const scrolls = () => js("Object.fromEntries([...document.querySelectorAll('.stream')].map((s) => [s.id, s.scrollTop]))");
const groups = { 'nothing changed': 0, 'the question fit, its stream still': 0, 'its stream scrolled, pressed at once': 0, 'its stream scrolled, pressed after the wait': 0, 'pressed before the paint': 0 };
// held: the cells whose press the page held (only the paint guard's).
let held = 0;
// pointOn is a point of the first of q's elements the pointer reaches
// outside the top layer, with its message and stream.
const POINT_ON = "(q) => { for (const e of document.querySelectorAll(q)) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + Math.min(r.height / 2, 8)); const h = document.elementFromPoint(x, y); if (h && (e.contains(h) || h.contains(e)) && !slk.top()?.el?.()?.contains(h)) return { xy: [x, y], msg: e.closest('article.msg')?.id || '', stream: e.closest('.stream')?.id || '' }; } return null; }";
const pointOn = (q) => js(`(${POINT_ON})(${JSON.stringify(q)})`);
// atPress reads, in one call so that a press at once follows it at
// once: the point on q, whether layer ln is open, each stream's scroll
// position, whether a paint is owed, and the still time left at the point.
const atPress = async (q, ln) => JSON.parse(await js(`(() => { const at = (${POINT_ON})(${JSON.stringify(q)}); return JSON.stringify({ at, open: slk.layers.some((l) => l.name === ${JSON.stringify(ln)} && l.open()), scrolls: Object.fromEntries([...document.querySelectorAll('.stream')].map((s) => [s.id, s.scrollTop])), owed: !!slk.seenPaint(), left: at ? slk.clickWaits(at.xy[0], at.xy[1]) || 0 : 0 }); })()`));
const isOpen = (ln) => js(`slk.layers.some((l) => l.name === ${JSON.stringify(ln)} && l.open())`);
const cursorIn = (ln) => js(`slk.layers.some((l) => l.name === ${JSON.stringify(ln)} && l.open()) && !!slk.top()?.el?.()?.contains(document.activeElement)`);
const hookToasts = () => js('(window.__toasts = [], window.__toastOwn || (window.__toastOwn = slk.toast, slk.toast = (...a) => (window.__toasts.push(String(a[0])), window.__toastOwn(...a))), 0)');
// fresh starts a cell on a reloaded page with every outcome settled.
async function fresh(cell) {
  await page.size(1440, 900);
  await closeOtherTabs();
  state.outcomes = state.outcomes.map(([id, st, why]) => [id, st === 'pending' ? 'done' : st, why]);
  s.push('outcomes');
  await aFrame();
  // A test browser that draws no frame after the reload fails this cell
  // and not the cells after it.
  try {
    await page.reload();
    await page.seen();
  } catch (e) {
    bad.push([cell, `${e.message} (the test browser)`]);
  }
  if (!(await aFrame())) bad.push([cell, 'no frame in 10 s after the reload (the test browser)']);
  await reset({ thread: true, w: 1440 });
  await page.endHold();
}
// The page's paint held (its frames and the stamp's marker): nothing it
// draws is painted, or stamped as shown, until releasePaint.
const { hold: holdPaint, release: releasePaint, owed: paintOwed } = paintHeld(js);
const selected = (col) =>js(`document.querySelector('${col} article.msg.sel')?.id || ''`);
const focused = (q) => js(`document.activeElement === document.querySelector(${JSON.stringify(q)})`);

const bad = [];
let cells = 0;
for (let round = 0; round < 2; round++) {
  for (const [ln, row] of Object.entries(kinds)) for (const stand of stands[ln]) {
    for (const [tn, tg] of Object.entries(targets)) {
      for (const way of ways) {
        const cell = `${ln} (stream ${stand}) | ${tn} | ${way.name} | round ${round + 1}`;
        await fresh(cell);
        const [msg, key, sid] = keyed[ln];
        await sel(msg);
        await placeStream(stand, sid, msg);
        // The select's scroll and placeStream's are the test's own: their
        // still time is over at the target before the key.
        const pre = await pointOn(tg.q);
        if (!pre) {
          bad.push([cell, 'the test missed its moment: no point of the target before the key']);
          continue;
        }
        await page.untilClickActs(pre.xy);
        await page.seen();
        const before = await scrolls();
        await press(key);
        await caughtUp();
        if (!(await until(() => isOpen(ln), 3000))) {
          bad.push([cell, 'the layer did not open']);
          continue;
        }
        // What a paint does not change is read before it, so that a press
        // at once comes right after the paint.
        await hookToasts();
        const chanSel = await selected('#col-chan');
        const threadSel = await selected('#col-main');
        const n0 = s.posts.length;
        const tabs0 = (await page.tabs()).length;
        // slk answered his key (caughtUp); now the page paints it.
        await page.seen();
        let m = await atPress(tg.q, ln);
        const at = m.at;
        if (!at) {
          bad.push([cell, 'no point of the target the pointer reaches outside the layer']);
          continue;
        }
        // He looks before he presses: the pointer comes onto the target, the
        // control under it holds still, and the page painted what that drew.
        await mouseAt('mouseMoved', at.xy, 0);
        if (way.waits) {
          await page.untilClickActs(at.xy);
          await page.seen();
          m = await atPress(tg.q, ln);
        }
        if (!m.open) {
          bad.push([cell, 'the layer closed before the press']);
          continue;
        }
        const scrolled = !!at.stream && m.scrolls[at.stream] !== before[at.stream];
        const expected = scrollsAt[ln].includes(stand) && at.stream === sid;
        const group = !expected ? (stand === ROOM && at.stream === sid ? 'the question fit, its stream still' : 'nothing changed') : way.waits ? 'its stream scrolled, pressed after the wait' : 'its stream scrolled, pressed at once';
        if (scrolled !== expected) {
          bad.push([cell, `the test missed its moment: its stream ${scrolled ? 'scrolled' : 'did not scroll'} (${JSON.stringify([before[at.stream], m.scrolls[at.stream]])}); the cell is built for "${group}"`]);
          continue;
        }
        // At once: the answer painted, and on what moved the still time not
        // over yet.
        if (!way.waits) {
          const { owed, left } = m;
          if (owed || (group === 'its stream scrolled, pressed at once' && !left)) {
            bad.push([cell, `the test missed its moment: ${owed ? 'a paint was still owed at the press' : 'the still time was over at the press (0 ms left)'}`]);
            continue;
          }
          // The lib's press waits out the still time unless told the press
          // is meant inside it.
          if (left) page.refusedPress('a press at once on what the layer\'s opening moved');
        }
        await mouseAt('mousePressed', at.xy, 1);
        if (way.key) {
          await sleep(way.rest / 2);
          await keyAt('keyDown', way.key);
          await keyAt('keyUp', way.key);
          await sleep(way.rest / 2);
        } else if (way.rest) await sleep(way.rest);
        await mouseAt('mouseReleased', at.xy, 0);
        await sleep(400);
        await caughtUp();
        const r = JSON.parse(await js("JSON.stringify({ open: slk.layers.filter((l) => l.open()).map((l) => l.name), held: slk.holding(), banner: slk.holding() ? document.getElementById('held')?.dataset.text.slice(0, 140) : '', toasts: window.__toasts })"));
        let sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !quiet.has(t));
        let tabs = (await page.tabs()).length - tabs0;
        let chanNow = await selected('#col-chan');
        let threadNow = await selected('#col-main');
        let inField = tg.field ? await focused(tg.field) : false;
        cells++;
        const why = [];
        if (r.held) {
          // After the paint nothing holds.
          held++;
          groups[group]++;
          why.push(`held: ${r.banner}`);
          console.log('CELL', cell, `[${group}]`, why.join('; '));
          bad.push([cell, ...why]);
          await page.endHold();
          continue;
        }
        const toasts = r.toasts.filter((t) => !(way.key && t === 'Finish the click first.'));
        if (way.key && !r.toasts.includes('Finish the click first.')) why.push('his key during the press was not answered "Finish the click first."');
        let after = { tabs, sent, chanNow, threadNow, inField };
        if (group === 'its stream scrolled, pressed at once') {
          // Refused: the toast, nothing sent or opened, the layer open; then
          // the same press once the wait is over.
          if (JSON.stringify(toasts) !== JSON.stringify([MOVED])) why.push(`toasts ${JSON.stringify(toasts)}, not the one "${MOVED}"`);
          if (!r.open.includes(ln)) why.push('the refused press closed the layer');
          if (tabs || sent.length || chanNow !== chanSel || threadNow !== threadSel || inField) why.push(`the refused press acted: tabs ${tabs}, sent ${JSON.stringify(sent)}, selected ${chanNow}/${threadNow}, field ${inField}`);
          const n1 = s.posts.length;
          const tabs1 = (await page.tabs()).length;
          await js('(window.__toasts = [], 0)');
          await page.untilClickActs(at.xy);
          await mouseAt('mousePressed', at.xy, 1);
          await mouseAt('mouseReleased', at.xy, 0);
          await sleep(400);
          await caughtUp();
          const r2 = JSON.parse(await js("JSON.stringify({ open: slk.layers.filter((l) => l.open()).map((l) => l.name), held: slk.holding(), toasts: window.__toasts })"));
          if (r2.held) why.push('the press after the wait held');
          if (r2.toasts.length) why.push(`the press after the wait toasts ${JSON.stringify(r2.toasts)}`);
          if (r2.open.includes(ln)) why.push('the layer stayed open after the press after the wait');
          after = { tabs: (await page.tabs()).length - tabs1, sent: s.posts.slice(n1).map((p) => p.type).filter((t) => !quiet.has(t)), chanNow: await selected('#col-chan'), threadNow: await selected('#col-main'), inField: tg.field ? await focused(tg.field) : false };
        } else {
          if (r.open.includes(ln)) why.push('the layer stayed open');
          if (toasts.length) why.push(`toasts ${JSON.stringify(toasts)}`);
        }
        ({ tabs, sent, chanNow, threadNow, inField } = after);
        if (row === 'closes it') {
          if (tabs || sent.length || chanNow !== chanSel || threadNow !== threadSel || inField) why.push(`it acted: tabs ${tabs}, sent ${JSON.stringify(sent)}, selected ${chanNow}/${threadNow}, field ${inField}`);
        } else {
          const want = { selects: [], 'opens its tab': [], reacts: ['react'], 'opens it': ['open-conversation'], 'takes the cursor': [] }[tg.acts];
          if (JSON.stringify(sent) !== JSON.stringify(want)) why.push(`sent ${JSON.stringify(sent)}, not ${JSON.stringify(want)}`);
          if (tg.acts === 'selects' && (await selected(tg.col)) !== at.msg) why.push(`selected ${JSON.stringify(await selected(tg.col))}, not ${at.msg}`);
          if (tg.acts === 'opens its tab' ? tabs !== 1 : tabs) why.push(`${tabs} tabs opened`);
          if (tg.acts === 'takes the cursor' && !inField) why.push('the box has no cursor');
        }
        await page.blankKey();
        await page.ended();
        if (await js('slk.holding()')) why.push(`his next key held: ${await js("document.getElementById('held')?.dataset.text.slice(0, 140)")}`);
        groups[group]++;
        console.log('CELL', cell, `[${group}]`, why.length ? why.join('; ') : 'ok');
        if (why.length) bad.push([cell, ...why]);
      }
    }
  }
}
// The paint guard's cells: the layer slk's answer to his key opens is
// open and its paint owed (the page's frames held) when he presses on a
// message outside it, with the mouse or a pen: in the stream the layer's
// opening does not scroll (More's menu is over the thread, Remove
// preview's question scrolls the channel), so nothing moves under the
// press.
const answered = { more: 'a channel message', 'remove-preview': 'a thread message' };
const pointers = ['mouse', 'pen'];
for (let round = 0; round < 2; round++) {
  for (const [ln, tn] of Object.entries(answered)) for (const pointer of pointers) {
    const cell = `${ln} | his ${pointer} press on ${tn} before the paint | round ${round + 1}`;
    const tg = targets[tn];
    await fresh(cell);
    const [msg, key] = keyed[ln];
    await sel(msg);
    await sleep(500);
    await page.seen();
    let req = null;
    state.answer = (b) => b.type === 'message-more' && !!(req = b);
    await page.key(key);
    await until(() => !!req, 3000);
    state.answer = null;
    if (!req) {
      bad.push([cell, `his ${key} sent no message-more`]);
      continue;
    }
    await holdPaint();
    state.more = { id: req.id, ts: req.message };
    state.outcomes.push([req.id, 'done']);
    s.push('more', 'outcomes', { by: req.id });
    if (!(await until(() => isOpen(ln), 3000))) {
      bad.push([cell, 'the layer did not open']);
      await releasePaint();
      continue;
    }
    await caughtUp();
    await hookToasts();
    const at = await pointOn(tg.q);
    if (!at) {
      bad.push([cell, `no point of ${tn} the pointer reaches outside the layer`]);
      await releasePaint();
      continue;
    }
    const chanSel = await selected('#col-chan');
    const threadSel = await selected('#col-main');
    const n0 = s.posts.length;
    const tabs0 = (await page.tabs()).length;
    await mouseAt('mouseMoved', at.xy, 0, pointer);
    if (!(await paintOwed())) {
      bad.push([cell, 'the test missed its moment: no paint was owed at the press']);
      await releasePaint();
      continue;
    }
    const stood = (await scrolls())[at.stream];
    page.refusedPress("a press before the page painted slk's answer holds at its start");
    await mouseAt('mousePressed', at.xy, 1, pointer);
    await mouseAt('mouseReleased', at.xy, 0, pointer);
    if (!(await paintOwed())) {
      bad.push([cell, 'the test missed its moment: no paint was owed after the press']);
      await releasePaint();
      await page.endHold();
      continue;
    }
    await sleep(150);
    const r = JSON.parse(await js("JSON.stringify({ open: slk.layers.filter((l) => l.open()).map((l) => l.name), held: slk.holding(), banner: slk.holding() ? document.getElementById('held')?.dataset.text.slice(0, 140) : '' })"));
    await releasePaint();
    await sleep(200);
    cells++;
    groups['pressed before the paint']++;
    const why = [];
    const sentSince = (n) => s.posts.slice(n).map((p) => p.type).filter((t) => !quiet.has(t));
    if (!r.held) why.push('not held');
    else {
      held++;
      if (!r.banner.startsWith(notShown)) why.push(`held: ${r.banner}`);
    }
    if (!r.open.includes(ln)) why.push(`the press closed the ${ln}`);
    if (sentSince(n0).length) why.push(`sent ${JSON.stringify(sentSince(n0))}`);
    if (r.held) {
      await page.endHold();
      if (!(await cursorIn(ln))) why.push(`after the hold the ${ln} is closed or the cursor is outside it`);
    }
    // The same press after the wait does the row's outcome.
    const n1 = s.posts.length;
    await js('(window.__toasts = [], 0)');
    await page.seen();
    if ((await scrolls())[at.stream] !== stood) why.push(`the test missed its moment: the ${at.stream} moved under the press (${stood} to ${(await scrolls())[at.stream]})`);
    await page.untilClickActs(at.xy);
    await mouseAt('mouseMoved', at.xy, 0, pointer);
    await mouseAt('mousePressed', at.xy, 1, pointer);
    await mouseAt('mouseReleased', at.xy, 0, pointer);
    await sleep(400);
    await caughtUp();
    const r2 = JSON.parse(await js("JSON.stringify({ open: slk.layers.filter((l) => l.open()).map((l) => l.name), held: slk.holding(), banner: slk.holding() ? document.getElementById('held')?.dataset.text.slice(0, 140) : '', toasts: window.__toasts })"));
    const tabs = (await page.tabs()).length - tabs0;
    const sent = sentSince(n1);
    if (r2.held) why.push(`the press after the hold held: ${r2.banner}`);
    if (r2.toasts.length) why.push(`the press after the hold toasts ${JSON.stringify(r2.toasts)}`);
    if (r2.open.includes(ln)) why.push(`the ${ln} stayed open after the press after the hold`);
    if (kinds[ln] === 'closes it') {
      const chanNow = await selected('#col-chan');
      const threadNow = await selected('#col-main');
      if (tabs || sent.length || chanNow !== chanSel || threadNow !== threadSel) why.push(`the press after the hold acted: tabs ${tabs}, sent ${JSON.stringify(sent)}, selected ${chanNow}/${threadNow}`);
    } else {
      if (sent.length || tabs) why.push(`the press after the hold sent ${JSON.stringify(sent)}, tabs ${tabs}`);
      if ((await selected(tg.col)) !== at.msg) why.push(`the press after the hold selected ${JSON.stringify(await selected(tg.col))}, not ${at.msg}`);
    }
    await page.blankKey();
    await page.ended();
    if (await js('slk.holding()')) why.push(`his next key held: ${await js("document.getElementById('held')?.dataset.text.slice(0, 140)")}`);
    console.log('CELL', cell, '[pressed before the paint]', why.length ? why.join('; ') : 'ok');
    if (why.length) bad.push([cell, ...why]);
  }
}
const want = 2 * Object.values(stands).flat().length * Object.keys(targets).length * ways.length;
const wantBefore = 2 * Object.keys(answered).length * pointers.length;
console.log('INFO groups', JSON.stringify(groups), 'held', held);
check(`(listed for reading) the cells by group: ${Object.entries(groups).map(([g, n]) => `${g} ${n}`).join(', ')}; held: ${held}`, true);
check(`a press outside a layer after the page painted slk's answer, released after 0 to 700 ms or with his y or j during it, after the still time or at once: never holds, does what its outsidePress row says every time (a key during it dropped with "Finish the click first."), and his next key holds nothing; where the layer's opening scrolled the target's stream, a press at once is refused with the toast, sends nothing and leaves the layer open, and the same press after the wait does the row's outcome; before the page painted the layer slk's answer opened (More, Remove preview), his mouse or pen press holds with the true cause, sends nothing, the layer keeps the cursor, and the same press after the hold does the row's outcome (${cells} of ${want + wantBefore} cells; held ${held}, want ${wantBefore})`, !bad.length && cells === want + wantBefore && held === wantBefore, bad.slice(0, 16));
done();
