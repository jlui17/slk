// His press into a part slk showed or changed while his keys were
// elsewhere acts at the first try, as his key into that part does: the
// page says nothing of slk moving, and on a button the press sends or
// opens, on a link it opens it. Each part (the thread's column, the
// channel's column, slk's views over it, the Inbox and the pins over it,
// the list, a form), each target in it (a row's text, a button, a link,
// empty space), by mouse, and his key into the part beside each. The
// press waits the still time of slk's change first, as a reader who
// looks before he clicks (lib.mjs, untilClickActs). Before, the page
// held a press into a part he had not looked at since slk changed it,
// under a notice. press-into.mjs walks every part. A pen's press took
// the mouse's path and is no input the reader uses, so the walk presses
// with the mouse alone. Invented content, the stub of layers/setup.mjs.
import fs from 'node:fs';
import { reset, caughtUp } from '../holdwalk/table.mjs';
import { check, done, sleep, fixture } from '../lib.mjs';
import { page, js, s, state, sel, P, R, parts, press as pressKey, showView, openFormAsked, until } from '../layers/setup.mjs';

state.refuse = () => false;
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const focusChannel = "(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)";
const focusThread = "(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('thread')), 0)";
// approve: he looks at the column slk showed, with his own key.
const approve = async (key) => {
  await caughtUp();
  await page.asReader(key);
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
  { name: 'the pins', pre: async () => { await page.asReader(focusChannel); await pressKey('p'); await until(() => js("!!document.querySelector('.pins-in')?.isConnected")); }, keys: () => sel(`m-${R}`), change: () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', { by: '' }); }, root: CHAN, key: focusChannel },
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
const pointAt = (root, sel) => js(`(() => {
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
})()`);
const reads = ['look', 'draft', 'seen', 'read', 'typing', 'older'];
const NOW = "(() => ({ said: document.body.innerText.match(/Keys held|on its own/g) || [], keys: keyboardAt().focus.part, open: slk.layers.filter((l) => l.open()).map((l) => l.name) }))()";
// links: each click on a link the page left the browser to open (it did
// not prevent it), seen after every listener of the page; the check then
// stops it, so no tab opens and the page keeps the browser's focus
// (hold-gate-press-key.mjs).
const watchLinks = () => js(`(window.__linkClicks || (window.__linkClicks = [], addEventListener('click', (e) => { const a = e.target.closest?.('a[href]'); if (!a) return; window.__linkClicks.push(!e.defaultPrevented); e.preventDefault(); })), 0)`);
const links = async () => (await js('(window.__linkClicks || []).splice(0)')).filter(Boolean).length;
// outcome runs his act and says what came of it; refused is a press the
// page refused with its toast (the press rule).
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
async function setUp(p) {
  parts.inbox = inboxOf;
  const listed = !!state.list;
  Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '', extra: undefined, list: undefined });
  if (listed) s.push('list');
  await showView('');
  await reset({ thread: true, w: 1440 });
  await watchLinks();
  await p.pre?.();
  await p.keys();
  await caughtUp();
  await p.change();
  await caughtUp();
  await sleep(250);
}
const keyAct = (p) => () => outcome(() => (p.key === 'Tab' ? page.key('Tab') : page.asReader(p.key)));
const pressAct = (p, tsel) => () => outcome(async () => {
  const xy = await pointAt(tsel ? p.root : p.ground || p.root, tsel);
  if (!xy) throw new Error('the target is gone');
  await page.mouse(xy[0], xy[1], true);
});
// ok: neither his key nor his press into the part has the page say
// anything of slk moving, the press is not refused, and on a button it
// sends or opens, on a link it opens it.
const acts = { 'a button': (l) => l.sent.length > 0 || l.opened, 'a link': (l) => l.link > 0 };
const ok = (r) => {
  if (r.error || r.key.error) return false;
  if (r.none) return true;
  return !r.key.said.length && !r.press.refused && !r.press.said.length && (acts[r.target]?.(r.press) ?? true);
};
// walk walks the parts named.
export async function walk(names) {
  const run = PARTS.filter((p) => names.includes(p.name));
  if (run.length !== names.length) throw new Error(`no such part: ${names.filter((n) => !PARTS.some((p) => p.name === n))}`);
  const rows = [];
  for (const p of run) {
    let key;
    try {
      await setUp(p);
      key = await keyAct(p)();
    } catch (e) {
      key = { error: String(e).slice(0, 200) };
    }
    console.log('INFO', JSON.stringify({ part: p.name, key }));
    for (const [tn, tsel] of Object.entries(TARGETS)) {
      const r = { part: p.name, target: tn, key };
      try {
        await setUp(p);
        if (!(await pointAt(tsel ? p.root : p.ground || p.root, tsel))) r.none = true;
        else r.press = await pressAct(p, tsel)();
      } catch (e) {
        r.error = String(e).slice(0, 200);
      }
      console.log('INFO', JSON.stringify({ ...r, key: undefined }));
      rows.push(r);
      await page.key('Escape');
    }
  }
  for (const p of run) {
    const rs = rows.filter((r) => r.part === p.name);
    const none = rs.filter((r) => r.none).map((r) => r.target);
    check(`${p.name}: his press into it after slk changed it acts at the first try, as his key into it does: the page says nothing of slk moving, the press is not refused, a button sends or opens and a link opens (${rs.length - none.length} presses${none.length ? `; the part has no ${none.join(', ')}` : ''})`,
      rs.some((r) => !r.none) && rs.every(ok), rs.filter((r) => !ok(r)).slice(0, 4));
  }
  done();
}
