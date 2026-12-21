// The generated check of page.js's rule "an act is judged at its ends,
// never in its middle" (docs/fork.md): from each start, one act of his,
// then what slk changes next, at 1440 (hold-walk-middle-1440.mjs).
//
// The starts are his cursor in a box while slk's keyboard column is the
// other column (mixed, ordinary use), both ways, and the same box with
// the column its own (agreed); a start the size cannot show is listed as
// unreachable. The walk ran at 760 and zoomed too: the width changes
// which column shows, not the rule, and hold-gate-width walks the width's
// move. tools/pagetest/static.mjs pins the starts and the size.
//
// The acts: every key a box takes (each Ctrl+letter, Tab, Shift+Tab,
// Esc, Enter, the arrows), typed triggers, drops, and a click on every
// control and patch of ground the start shows, each press quick, held
// 150 ms and held 400 ms. slk refuses every request (holdwalk/table.mjs),
// so nothing moves under him.
//
// Each cell, after the act:
// (a) keysIn (slk.keysIn) is as it was, the ground place his keys are in
//     at the end, or, under a layer, the ground place of the cursor, of
//     the selection the act declared, or the one the layer gives his keys
//     back to when it closes; never a third place;
// (b) from a mixed start, the act sends what it sends and opens what it
//     opens from the agreed start of the same box, or it holds;
// (c) nothing holds and no "The page moved" toast shows: nothing moved;
// (d) then slk changes the place he put his keys in (the thread closed,
//     or Drafts over the channel), he ends each hold, closes what is open
//     and writes: a hold says "slk moved on its own" or that what was
//     under a layer changed while it was open, and nothing else;
// (e) his keys are where he put them: the start box, the column of what
//     he clicked, the keyboard's column after his key let go of the box
//     and opened nothing (Esc, its key line hint, Tab off the page). With
//     no layer and no hold, the box with the cursor (or slk's keyboard
//     column, with the cursor on the body) is that place right after the
//     act; and after slk's change his write goes there, or, when the
//     change took that column away, only where a hold he ended named.
//     That comes from the walk's own model, never from keysIn.
// (g) when his cursor is in a ground box at the end of his act, slk's
//     keyboard column is that box's column; a mixed start's setup by his
//     click ends agreed, and the walk forces the mixed start by a focus
//     that is no act of his.
// (f) his keys are never in a column the page hides (slk's keyboard on
//     the channel at 760, where only the thread shows): a key that lets
//     go of the box puts them in the column that shows.
//
// START=<words>, ACTS=<words> (lists split by |) walk a slice.
// Invented content.
import { check, page, reset, caughtUp } from './table.mjs';
import { state, s, js, sel, until, P, splitBox } from '../layers/setup.mjs';
import { sleep } from '../lib.mjs';

const CHAN_BOX = '#col-chan textarea';
// What his keys write to from each column (from the list, i writes in
// the conversation's box).
const place = { thread: `C1/${P}`, channel: 'C1/', list: 'C1/' };
export const starts = {
  'reply box, column channel': { box: '#box', at: 'c-5.0', col: 'channel', mixed: true, own: 'thread', agreed: 'reply box, column thread', change: 'the thread closed' },
  'message box, column thread': { box: CHAN_BOX, at: `m-${P}`, col: 'thread', mixed: true, own: 'channel', agreed: 'message box, column channel', change: 'Drafts over the channel' },
  'reply box, column thread': { box: '#box', at: `m-${P}`, col: 'thread', own: 'thread', change: 'the thread closed' },
  'message box, column channel': { box: CHAN_BOX, at: 'c-5.0', col: 'channel', own: 'channel', change: 'Drafts over the channel' },
};
export const sizes = { 1440: { w: 1440 } };
const changes = {
  'the thread closed': () => { state.thread = false; s.push('head', 'thread', 'box', { by: '' }); },
  'Drafts over the channel': () => { state.view = 'drafts'; s.push('view-drafts', 'channel-head', 'channel', 'channel-box', { by: '' }); },
};

const held = () => js('slk.holding()');
const text = async () => ((await page.banner())?.text || '').replace(/\n/g, ' / ');
const open = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
const keysIn = async () => JSON.parse(await js('JSON.stringify(slk.keysIn())'));
// The ground places keysIn may move to: where his keys are (no layer),
// else the ground under the cursor, under the selection, and the one the
// top layer gives his keys back to (groundBack: his press on a column's
// control that opened it put them in that column).
const groundsNow = async () => JSON.parse(await js(`JSON.stringify((() => {
  const out = [];
  const add = (p) => { const g = groundOf(p); if (g) out.push(g); };
  add(keyboardAt());
  if (slk.top()) { add(keyboardAt(document.activeElement, { under: true })); add(keyboardAt(document.body, { under: true })); add(groundBack()); }
  return out;
})())`));
const col = () => js("slk.list?.active() ? 'list' : slk.col?.id || ''");
const zoomed = () => js("document.getElementById('frame').classList.contains('thread-zoom')");
const ae = () => js("(() => { const a = document.activeElement; return a ? [a.tagName, a.id || a.parentElement?.closest('[id]')?.id || '', a.getClientRects().length ? 'shows' : 'hidden'].join('|') : '' })()");
const columnAt = (x, y) => js(`(() => { const t = document.elementFromPoint(${x}, ${y}); return !t ? '' : t.closest('#col-main') ? 'thread' : t.closest('#col-chan') ? 'channel' : t.closest('#list') ? 'list' : ''; })()`);
const short = (k) => (k ? `${k.part}:${k.target}:${k.focus}`.slice(0, 140) : 'null');
const movedToast = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title || t.textContent).filter((t) => /moved/i.test(t)).join('|')");
const key = (k) => {
  const m = /^((?:Ctrl|Alt|Shift)\+)+/.exec(k);
  if (!m || k.length === 1) return page.key(k);
  const mods = m[0].split('+').filter(Boolean).map((x) => x.toLowerCase());
  const name = k.slice(m[0].length);
  return page.key(name.length === 1 ? name.toLowerCase() : name, Object.fromEntries(mods.map((x) => [x, true])));
};

const letters = 'abcdefghijklmnopqrstuvwxyz'.split('');
const keyActs = [
  ...letters.map((l) => `Ctrl+${l.toUpperCase()}`),
  'Ctrl+Shift+K', 'Ctrl+Shift+F', 'Alt+ArrowUp', 'Alt+ArrowDown', 'Ctrl+ArrowUp', 'Ctrl+ArrowDown',
  'Escape', 'Tab', 'Shift+Tab', 'Enter', 'Shift+Enter', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown',
].map((k) => [`key ${k}`, () => key(k), { key: true }]);
const typedActs = [
  ['type "note" then Enter', async () => { await page.type('note'); await page.key('Enter'); }],
  ['type "/"', () => page.type('/')],
  ['type "@"', () => page.type('@')],
  ['type ":sm"', () => page.type(':sm')],
  ['type "#"', () => page.type('#')],
];
const centre = (selector) => js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
export const drop = async (x, y) => {
  const data = { items: [{ mimeType: 'text/plain', data: 'dropped words' }], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await page.cdp('Input.dispatchDragEvent', { type, x, y, data });
  await page.ended();
};
const dropActs = ['#box', CHAN_BOX, `[id="m-${P}"] .body`, '[id="c-5.0"] .body'].map((sel) => [`drop text on ${sel}`, async () => {
  const r = await centre(sel);
  if (!r) return 'not shown';
  await drop(r[0], r[1]);
}]);
// press is a click at x, y, its button held ms (0: as quick as the
// library's).
export const press = async (x, y, ms) => {
  if (!ms) return page.mouse(x, y, true);
  await page.mouse(x, y, false);
  await page.untilClickActs([x, y]);
  await js('slk.seenPaint?.() || null');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(ms);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await page.ended();
};
// listClicks: every visible control, by what it is and where, and a patch
// of empty ground in each column, as points to click.
const listClicks = () => js(`(() => {
  const seen = new Set();
  const out = [];
  const colOf = (e) => e.closest('#col-main') ? 'thread' : e.closest('#col-chan') ? 'channel' : e.closest('#list') ? 'list' : e.closest('#keyline') ? 'keyline' : 'other';
  const els = document.querySelectorAll('button, a[href], [role="button"], input, select, label, summary, .lrow, .who .name, time, .msg .body p, img, kbd, .chan, .where');
  for (const e of els) {
    if (e.matches('#box, #col-chan textarea') || e.closest('#held') || e.matches('a[target="_blank"]')) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const x = Math.round(r.left + Math.min(r.width / 2, 40)), y = Math.round(r.top + r.height / 2);
    const top = document.elementFromPoint(x, y);
    if (!top || !(top === e || e.contains(top))) continue;
    const name = [colOf(e), e.tagName.toLowerCase(), (e.className && typeof e.className === 'string' ? e.className.split(' ')[0] : ''), (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 24)].join(' ');
    if (seen.has(name)) continue;
    seen.add(name);
    out.push([name, x, y]);
  }
  for (const id of ['thread', 'channel', 'list']) {
    const c = document.getElementById(id);
    if (!c || !c.getClientRects().length) continue;
    const r = c.getBoundingClientRect();
    const x = Math.round(r.left + r.width * 0.9), y = Math.round(r.top + r.height * 0.97);
    const t = document.elementFromPoint(x, y);
    if (t && !t.closest('button, a, input, textarea, select, label, summary, article.msg')) out.push(['ground ' + id, x, y]);
  }
  return out;
})()`);

// enter puts the page at start st at size z, and says whether it got
// there: his cursor in the box, slk's keyboard column the start's. His
// click into the box puts slk's keyboard in the box's column (page.js,
// followCursor), so a mixed start (forced) comes by what is no act of
// his: the page puts the cursor in the box, and he ends the hold his next
// key meets (W4), which approves it. Unforced, a mixed start's setup is
// his click, and it ends agreed (oracle (g)).
async function enter(st, z, { forced = !!st.mixed } = {}) {
  await reset({ thread: true, w: z.w });
  await page.endHold();
  if (!!z.zoom !== (await zoomed())) {
    await sel(`m-${P}`);
    await page.key('t');
    await until(async () => (await zoomed()) === !!z.zoom, 1000);
  }
  await js("(document.querySelectorAll('#keyline .toast').forEach((t) => { t.hidden = true; }), 0)");
  const at = await js(`!!document.getElementById(${JSON.stringify(st.at)})?.getClientRects().length`);
  if (at) await sel(st.at);
  // Zoomed, the channel's messages do not show: slk's keyboard goes to
  // the channel column as his key there would.
  else if ((await col()) !== st.col) await page.asReader(`(slk.focusColumn(document.getElementById(${JSON.stringify(st.col)})), 0)`);
  const box = await centre(st.box);
  if (!box) return false;
  if (forced) {
    // A focus while his last act is open is that act's: a move of the
    // pointer ends it (a hover, which puts the cursor nowhere), and the
    // focus comes once the hover is judged.
    await page.mouse(3, 3, false);
    await page.mouse(4, 4, false);
    await sleep(60);
    await js(`(document.querySelector(${JSON.stringify(st.box)}).focus(), 0)`);
    await page.blankKey();
  } else {
    await page.mouse(box[0], box[1], true);
    await until(() => js(`document.activeElement === document.querySelector(${JSON.stringify(st.box)})`), 800);
  }
  await caughtUp();
  await page.endHold();
  return (await js(`document.activeElement === document.querySelector(${JSON.stringify(st.box)})`)) && (await col()) === st.col;
}

const housekeeping = new Set(['look', 'draft', 'jump-list', 'complete-list', 'forward-list', 'people-list', 'emoji-list', 'shortcut-list', 'message-more', 'marks-list', 'presence-open', 'pins-list', 'inbox-fetch', 'hidden-list']);
const post = (p) => `${p.type} ${p.channel || ''}/${p.thread || ''} ${JSON.stringify(p.text ?? p.emoji ?? '')}`;
const holdOk = (t) => /slk moved on its own|changed while it was open/.test(t);

// walk walks the starts at one size and checks the oracle; it answers
// the cells.
export async function walk(sizeName) {
  const z = sizes[sizeName];
  const onlyStarts = (process.env.START || '').split('|').filter(Boolean);
  const onlyActs = (process.env.ACTS || '').split('|').filter(Boolean);
  const out = [];
  const reference = new Map(); // agreed start + act -> what it did
  const setups = []; // (g) each mixed start's setup by his click
  const unreachable = [];
  // The agreed starts first: the mixed starts are read against them.
  const order = Object.entries(starts).sort(([, a], [, b]) => Number(!!a.mixed) - Number(!!b.mixed));
  for (const [sn, st] of order) {
    if (onlyStarts.length && !onlyStarts.some((x) => sn.includes(x))) continue;
    if (st.mixed && !(onlyActs.length && !onlyActs.includes('setup'))) {
      // (g) the mixed start's own setup, his click into the box, ends
      // agreed.
      await enter(st, z, { forced: false });
      const split = await splitBox();
      if (split) setups.push({ start: sn, split });
    }
    if (!(await enter(st, z))) {
      unreachable.push(sn);
      continue;
    }
    const clicks = (await listClicks()).flatMap(([name, x, y]) => [0, 150, 400].map((ms) => [`click ${name}${ms ? ` held ${ms} ms` : ''}`, async () => {
      const c = await columnAt(x, y);
      await press(x, y, ms);
      // The key line's Esc hint is his Esc. The list's empty ground puts
      // his cursor nowhere (page.js): it stays in his box.
      return { clicked: name === 'ground list' ? '' : c, esc: /^keyline .*\bEsc\b/.test(name) };
    }]));
    for (const [an, act, opt = {}] of [...keyActs, ...typedActs, ...dropActs, ...clicks]) {
      if (onlyActs.length && !onlyActs.some((x) => an.includes(x))) continue;
      const r = { size: sizeName, start: sn, act: an };
      const log = [];
      const ended = [];
      try {
        if (!(await enter(st, z))) throw new Error('the start did not come back');
        const k0 = await keysIn();
        const col0 = await col();
        const col0Shows = await js('!!slk.list?.active() || !!slk.col?.closest("#col-chan, #col-main")?.getClientRects().length');
        const n0 = s.posts.length;
        const got = await act();
        if (got === 'not shown') continue;
        await sleep(200);
        await caughtUp();
        const k1 = await keysIn();
        r.k0 = short(k0);
        r.k1 = short(k1);
        r.layers = await open();
        r.ae = await ae();
        r.held = await held();
        if (r.held) r.heldText = await text();
        r.toast = await movedToast();
        r.posts = s.posts.slice(n0).filter((p) => !housekeeping.has(p.type)).map((p) => p.type);
        const grounds = await groundsNow();
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        r.third = !same(k0, k1) && !grounds.some((g) => same(g, k1));
        if (r.third) r.grounds = grounds.map(short);
        // (b) the agreed start's effect.
        const did = JSON.stringify({ posts: r.posts, layers: r.layers });
        if (!st.mixed) reference.set(`${sn}|${an}`, did);
        else {
          const ref = reference.get(`${st.agreed}|${an}`);
          r.differs = ref !== undefined && ref !== did && !r.held;
          if (r.differs) r.reference = ref;
        }
        // Where he put his keys: the start box, the column of what he
        // clicked in a column, the keyboard's column after his key let go
        // of the box and opened nothing (Esc, its key line hint, Tab off
        // the page).
        const onBody = !r.layers.length && (await js('document.activeElement === document.body'));
        const shownCol = col0Shows ? col0 : col0 === 'channel' ? 'thread' : 'channel';
        const putIn = got?.clicked && place[got.clicked] ? got.clicked : (opt.key || got?.esc) && onBody ? shownCol : st.own;
        // (g) a ground box with the cursor at the act's end is slk's
        // keyboard column.
        r.split = await splitBox();
        // (f)
        r.hidden = await js('document.activeElement === document.body && !slk.top() && !slk.list?.active() && !!slk.col && !slk.col.closest("#col-chan, #col-main")?.getClientRects().length');
        r.putIn = putIn;
        // (e) right after the act: the box with the cursor, or slk's
        // keyboard column with the cursor on the body.
        const keysAt = await js(`(() => { const a = document.activeElement; if (a === document.querySelector('#box')) return 'thread'; if (a === document.querySelector(${JSON.stringify(CHAN_BOX)})) return 'channel'; if (a === document.body) return slk.list?.active() ? 'list' : slk.col?.id || ''; return null; })()`);
        if (!r.layers.length && !r.held && keysAt && keysAt !== putIn) r.astray = [`his keys in the ${keysAt}`];
        // (d), (e): slk changes the place, he ends the holds and writes.
        if (r.layers.length || !same(k0, k1) || putIn !== st.own) {
          for (let i = 0; i < 3 && (await held()); i++) { const t = await text(); log.push(`(act) HOLD ${t}`); ended.push(t); await page.endHold(); }
          changes[st.change]();
          await caughtUp();
          await sleep(200);
          for (let i = 0; i < 3 && (await held()); i++) { const t = await text(); log.push(`(change) HOLD ${t}`); ended.push(t); await page.endHold(); }
          for (let i = 0; i < 2 && (await open()).length && !(await held()); i++) {
            await page.key('Escape');
            await caughtUp();
            if (await held()) { const t = await text(); log.push(`(Esc) HOLD ${t}`); ended.push(t); await page.endHold(); }
          }
          const nw = s.posts.length;
          if (!(await js("document.activeElement?.tagName === 'TEXTAREA'"))) {
            await page.key('i');
            if (await held()) { const t = await text(); log.push(`(i) HOLD ${t}`); ended.push(t); await page.endHold(); }
          }
          await page.type('on it');
          await page.key('Enter');
          await sleep(200);
          await caughtUp();
          if (await held()) { const t = await text(); log.push(`(Enter) HOLD ${t}`); ended.push(t); }
          r.wrote = s.posts.slice(nw).filter((p) => ['send', 'reply'].includes(p.type)).map(post);
          // A banner names the channel on a line of its own, the thread
          // as "#kiosk-app › Ines Okafor".
          const namedIn = (w) => ended.some((t) => (w.includes(`C1/${P}`) ? /Ines Okafor/.test(t) : w.includes(' C1/ ') ? /(^| \/ )#kiosk-app( \/ |$)/.test(t) : false));
          const gone = { 'the thread closed': 'thread', 'Drafts over the channel': 'channel' }[st.change] === putIn;
          r.astray = [...(r.astray || []), ...r.wrote.filter((w) => !w.includes(` ${place[putIn] || '-'} `) && (!gone || !namedIn(w)))];
          r.falseCause = ended.filter((t) => !holdOk(t));
        }
      } catch (e) {
        r.error = String(e).slice(0, 200);
      }
      r.log = log;
      out.push(r);
      console.log('INFO', JSON.stringify(r));
      await page.endHold();
      for (let i = 0; i < 3 && (await open()).length; i++) { await page.endHold(); await page.key('Escape'); }
      try { await page.cdp('Page.bringToFront'); } catch { /* one tab */ }
    }
  }
  const cells = out.filter((r) => !r.error);
  const by = (f) => out.filter(f).map((r) => [r.start, r.act, r.k0, r.k1, r.layers, r.heldText || '', r.toast || '', r.astray || '', r.falseCause || '', r.reference || '', r.grounds || '']);
  console.log('SUMMARY', JSON.stringify({ size: sizeName, cells: out.length, unreachable, holds: out.filter((r) => r.held).length, errors: out.filter((r) => r.error).length }));
  const tag = `at ${sizeName}`;
  check(`${tag}: (a) keysIn after his act is as it was, where his keys are at its end, or under a layer the ground of the cursor, of the selection or the one the layer gives his keys back to; never a third place`, !out.some((r) => r.third), by((r) => r.third));
  check(`${tag}: (b) from a mixed start his act sends and opens what it does from the agreed start, or holds`, !out.some((r) => r.differs), by((r) => r.differs));
  check(`${tag}: (c) with nothing moved, his act holds nothing and no "The page moved" toast shows`, !out.some((r) => r.held || r.toast), by((r) => r.held || r.toast));
  check(`${tag}: (d) once slk changed the place, a hold he ends says slk moved on its own, or that what was under a layer changed while it was open`, !out.some((r) => r.falseCause?.length), by((r) => r.falseCause?.length));
  check(`${tag}: (e) his keys are where he put them after his act, and his write after slk's change goes there, or where a hold he ended named when the change took that column away`, !out.some((r) => r.astray?.length), by((r) => r.astray?.length));
  check(`${tag}: (g) when his cursor is in a ground box, slk's keyboard column is that box's column, at the end of every act and after each mixed start's setup (a message of one column selected, then his click into the other column's box)`,
    !out.some((r) => r.split) && !setups.length, [...by((r) => r.split), ...setups]);
  check(`${tag}: (f) his keys are never in a column the page hides`, !out.some((r) => r.hidden), by((r) => r.hidden));
  check(`${tag}: no cell errors, and the cells walked`, !out.some((r) => r.error) && cells.length > 0, out.filter((r) => r.error).map((r) => [r.start, r.act, r.error]));
  return { out, unreachable };
}
