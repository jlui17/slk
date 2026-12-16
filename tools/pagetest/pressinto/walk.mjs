// His press into a part slk showed or changed while his keys were
// elsewhere ends as his key into that part does (page.js,
// holdUnapprovedPress): the same holds, one by one, each naming the same
// part and the same place for his keys, nothing sent, nothing under the
// pointer acting and no layer opened while held; once he has ended them
// his next press there acts. Each part (the thread's column, the
// channel's column, slk's views over it, the Inbox and the pins over it,
// the list, a form), each target in it (a row's text, a button, a link,
// empty space), by mouse and by pen, with the hold slk's change raised
// still up or ended by him first, and his key into the part beside each.
// Before,
// his press into a view slk showed held at every try and left his keys
// where they were (press-into-view.mjs). press-into-columns.mjs,
// press-into-views.mjs and press-into-other-parts.mjs each walk some of
// the parts, so each stays inside the time a check file has. Invented
// content, the stub of layers/setup.mjs.
import fs from 'node:fs';
import { reset, caughtUp } from '../holdwalk/table.mjs';
import { check, done, sleep, fixture } from '../lib.mjs';
import { page, js, s, state, sel, P, R, parts, press as pressKey, showView, openFormAsked, until } from '../layers/setup.mjs';

state.refuse = () => false;
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const focusChannel = "(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)";
const focusThread = "(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('thread')), 0)";
const endHolds = async () => {
  for (let i = 0; i < 4 && (await js('slk.holding()')); i++) await page.endHold();
};
// approve: he ends the hold slk's change raised, looks at the column
// with his own key and ends the hold that shows him there.
const approve = async (key) => {
  await caughtUp();
  await endHolds();
  await page.asReader(key);
  await endHolds();
};
// The channel's preview (a link) and card (a Block Kit button), as
// replies in the thread slk shows.
const html = await js("[...document.querySelectorAll('[id=\"c-6.0\"], [id=\"c-7.0\"]')].map((m) => m.outerHTML).join('')");
const replies = html.replace('id="c-6.0"', 'id="m-1796299600.000100"').replace('id="c-7.0"', 'id="m-1796299700.000100"');
const inboxHTML = fs.readFileSync(fixture('inbox', 'inbox.html'), 'utf8');
const inboxOf = parts.inbox;
const listOf = parts.list;
const formHTML = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const CHAN = '#col-chan';
// Each part: what slk shows first and he approves (pre), where his keys
// are next (keys), slk's change to the part (change), the root its
// targets are found in (ground: its empty space, where that is wider),
// and his key into the part (key).
const PARTS = [
  { name: "the thread's column", pre: async () => { state.th = 'other'; s.push('head', 'thread', 'box'); await approve(focusThread); }, keys: () => sel('c-5.0'), change: () => { state.th = ''; state.extra = { thread: replies }; s.push('head', 'thread', 'box', { by: '' }); }, root: '#thread', ground: '#col-main', key: focusThread },
  { name: "the channel's column", pre: async () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', ...VIEWS); await approve(focusChannel); }, keys: () => sel(`m-${R}`), change: () => { state.conv = 'C1'; s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' }); }, root: CHAN, key: focusChannel },
  ...['drafts', 'apphome', 'activity', 'threads'].map((v) => ({ name: `slk's ${v} view`, keys: () => sel(`m-${R}`), change: () => { state.view = v; s.push(...VIEWS, { by: '' }); }, root: CHAN, key: focusChannel })),
  { name: 'the Inbox', pre: () => showView('inbox'), keys: () => sel(`m-${R}`), change: () => { parts.inbox = () => inboxHTML.replace('Ship it with 2.14, or hold it?', 'Ship it with 2.15, or hold it?'); s.push('inbox', { by: '' }); }, root: CHAN, key: focusChannel },
  { name: 'the pins', pre: async () => { await page.asReader(focusChannel); await pressKey('p'); await until(() => js("!!document.querySelector('.pins-in')?.isConnected")); await endHolds(); }, keys: () => sel(`m-${R}`), change: () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', { by: '' }); }, root: CHAN, key: focusChannel },
  { name: 'the list', keys: () => sel(`m-${R}`), change: () => { state.list = listOf().replace('kiosk-app', 'kiosk-apps'); s.push('list', { by: '' }); }, root: '#list', key: '(slk.list.enter(), 0)' },
  { name: 'a form', keys: async () => { await sel(`m-${P}`); await openFormAsked(); }, change: () => { state.form = formHTML.replace(/(<label class="ff-label"[^>]*>)/, '$1New '); s.push('form', { by: '' }); }, root: '.form-panel', key: 'Tab' },
];
// Each target: the point of the first one in the part's root that the
// pointer reaches, or null where the part has none.
const TARGETS = {
  "a row's text": 'article.msg .body p, .vrow .body p, .hrow, .lrow, .pins-in li, .ff-label',
  'a button': 'article.msg .main button.press, .vrow button, .hrow button, .form-panel button',
  'a link': 'article.msg .body a[href], .vrow a[href], .pins-in a[href], .form-panel a[href]',
  'empty space': '',
};
// A standing hold makes the page inert (page.js, startHold), so the
// pointer reaches nothing in it: the point is found as if it were not,
// and his press there lands on the frame, as it would.
const pointAt = (root, sel) => js(`(() => {
  const inert = [...document.querySelectorAll('[inert]')];
  for (const el of inert) el.inert = false;
  try {
    return find();
  } finally {
    for (const el of inert) el.inert = true;
  }
  function find() {
  const root = document.querySelector(${JSON.stringify(root)});
  if (!root?.getClientRects().length) return null;
  const reach = (el, x, y) => { const at = document.elementFromPoint(x, y); return !!at && (el ? el.contains(at) || at.contains(el) : root.contains(at) && !at.closest('article, .vrow, .hrow, .lrow, li, button, a, input, textarea, select, label, [tabindex]')); };
  if (!${JSON.stringify(sel)}) {
    const r = root.getBoundingClientRect();
    for (let y = r.bottom - 4; y > r.top; y -= 6) for (let x = r.left + 8; x < r.right - 8; x += 24) if (reach(null, x, y)) return [x, y];
    return null;
  }
  for (const el of root.querySelectorAll(${JSON.stringify(sel)})) {
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 30), y = r.top + r.height / 2;
    if (r.width && r.height && reach(el, x, y)) return [x, y];
  }
  return null;
  }
})()`);
const reads = ['look', 'draft', 'seen', 'read', 'typing', 'older'];
const NOW = "(() => { const b = document.getElementById('held'); return { held: slk.holding(), part: b?.dataset.part || '', head: b?.dataset.head || '', text: slk.holding() ? (b.innerText || '').replace(/\\s+/g, ' ').slice(0, 200) : '', keys: keyboardAt().focus.part, open: slk.layers.filter((l) => l.open()).map((l) => l.name) }; })()";
// links: each click on a link the page left the browser to open (it did
// not prevent it), seen after every listener of the page; the check then
// stops it, so no tab opens and the page keeps the browser's focus
// (hold-gate-press-key.mjs).
const watchLinks = () => js(`(window.__linkClicks || (window.__linkClicks = [], addEventListener('click', (e) => { const a = e.target.closest?.('a[href]'); if (!a) return; window.__linkClicks.push(!e.defaultPrevented); e.preventDefault(); })), 0)`);
const links = async () => (await js('(window.__linkClicks || []).splice(0)')).filter(Boolean).length;
const mouseAt = (type, xy, buttons, pointerType) => page.cdp('Input.dispatchMouseEvent', { type, x: xy[0], y: xy[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1, pointerType });
async function pressAt(xy, pointer) {
  if (pointer === 'mouse') return page.mouse(xy[0], xy[1], true);
  await mouseAt('mouseMoved', xy, 0, 'pen');
  await mouseAt('mousePressed', xy, 1, 'pen');
  await mouseAt('mouseReleased', xy, 0, 'pen');
  await page.ended();
}
// outcome runs his act and says what came of it.
async function outcome(act) {
  const n = s.posts.length;
  const url = await js('location.href');
  const before = (await js(NOW)).open;
  await links();
  let refused = false;
  try {
    await act();
  } catch (e) {
    if (!/press refused at the start/.test(e.message)) throw e;
    refused = true;
  }
  await sleep(300);
  await caughtUp();
  const now = await js(NOW);
  return { refused, sent: s.posts.slice(n).map((p) => p.type).filter((t) => !reads.includes(t)), moved: (await js('location.href')) !== url, opened: JSON.stringify(now.open) !== JSON.stringify(before), link: await links(), ...now };
}
// holds does his act until it is let through, ending each hold it
// raises: the holds in order, and the act let through (null after 4).
async function holds(act) {
  const hs = [];
  for (let i = 0; i < 4; i++) {
    const r = await act();
    if (!r.held) return { hs, last: r };
    hs.push(r);
    await endHolds();
  }
  return { hs, last: null };
}
async function setUp(p, shown) {
  parts.inbox = inboxOf;
  const listed = !!state.list;
  Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '', extra: undefined, list: undefined });
  if (listed) s.push('list');
  await showView('');
  await reset({ thread: true, w: 1440 });
  await watchLinks();
  await endHolds();
  await p.pre?.();
  await p.keys();
  await caughtUp();
  await endHolds();
  await p.change();
  await caughtUp();
  await sleep(250);
  // shown: he ends the hold slk's change raised, his keys where they
  // were; else it stands.
  if (shown) {
    await page.asReader('0');
    await endHolds();
  }
}
const keyAct = (p) => () => outcome(() => (p.key === 'Tab' ? page.key('Tab') : page.asReader(p.key)));
const pressAct = (p, tsel, pointer) => () => outcome(async () => {
  const xy = await pointAt(tsel ? p.root : p.ground || p.root, tsel);
  if (!xy) throw new Error('the target is gone');
  await pressAt(xy, pointer);
});
const sig = (h) => `${h.part}|${h.head}|${h.keys}`;
// ok: his presses raise the holds his key raises, in order, each naming
// the same part, head and place for his keys; none sends, moves, opens a
// layer or a link; after them his press is let through, and after a
// hold, on a button it sends or opens, on a link it opens it. Where
// nothing held, what a press does is the page's own (a mention in the
// Inbox, say), which other checks own.
const acts = { 'a button': (l) => l.sent.length > 0 || l.opened, 'a link': (l) => l.link > 0 };
const ok = (r) => {
  if (r.error || r.key.error) return false;
  if (r.none) return true;
  const { hs, last } = r.press;
  return !!last && !!r.key.last && JSON.stringify(hs.map(sig)) === JSON.stringify(r.key.hs.map(sig)) && hs.every((h) => !h.sent.length && !h.moved && !h.opened && !h.link) && (!hs.length || (acts[r.target]?.(last) ?? true));
};
// walk walks the parts named.
export async function walk(names) {
  const run = PARTS.filter((p) => names.includes(p.name));
  if (run.length !== names.length) throw new Error(`no such part: ${names.filter((n) => !PARTS.some((p) => p.name === n))}`);
  const rows = [];
  for (const p of run) {
    for (const shown of [true, false]) {
      let key;
      try {
        await setUp(p, shown);
        key = await holds(keyAct(p));
      } catch (e) {
        key = { error: String(e).slice(0, 200) };
      }
      console.log('INFO', JSON.stringify({ part: p.name, shown, key: key.error || [key.hs.map((h) => `${sig(h)} ${h.text}`), key.last && 'let through'] }));
      for (const [tn, tsel] of Object.entries(TARGETS)) {
        for (const pointer of ['mouse', 'pen']) {
          const r = { part: p.name, shown: shown ? 'he ended the hold first' : 'the hold still up', target: tn, pointer, key };
          try {
            await setUp(p, shown);
            if (!(await pointAt(tsel ? p.root : p.ground || p.root, tsel))) r.none = true;
            else r.press = await holds(pressAct(p, tsel, pointer));
          } catch (e) {
            r.error = String(e).slice(0, 200);
          }
          console.log('INFO', JSON.stringify({ ...r, key: undefined, press: r.press && [r.press.hs.map((h) => ({ sig: sig(h), sent: h.sent, moved: h.moved, opened: h.opened, link: h.link, text: h.text })), r.press.last && { sent: r.press.last.sent, opened: r.press.last.opened, moved: r.press.last.moved, link: r.press.last.link }] }));
          rows.push(r);
          await endHolds();
          await page.key('Escape');
        }
      }
    }
  }
  for (const p of run) {
    const rs = rows.filter((r) => r.part === p.name);
    const none = [...new Set(rs.filter((r) => r.none).map((r) => `${r.target} (${r.shown})`))];
    check(`${p.name}: his press into it after slk changed it, with the hold that raised still up or ended first, raises the holds his key into it raises, naming the same part and place, with nothing sent or opened, and his next press is let through (${rs.length - rs.filter((r) => r.none).length} presses${none.length ? `; the part has no ${none.join(', ')}` : ''})`,
      rs.some((r) => !r.none) && rs.every(ok), rs.filter((r) => !ok(r)).slice(0, 4).map((r) => ({ ...r, key: r.key.error || r.key.hs?.map(sig) })));
  }
  done();
}
