// The list of actions (palette.js; docs/fork.md, "Actions: one list of
// what can run"): Ctrl+K opens it, and not while a field has the cursor
// or a layer is open; it lists what slk.runnable() gives, the keyboard's
// part first, then every other part that shows, then Everywhere, and
// nothing of a part that does not show; typing narrows and ranks; Enter
// runs the row, and a row of another part moves the keyboard there
// first; Esc closes with the keyboard where it was; on a page that
// changed under it Enter runs a row only where it is still offered for
// the same thing, and says so when it is not. Every listed row runs: each
// is run in turn on a fresh page and must leave something to see (a
// request to slk, a layer, the cursor, the view, the keyboard's place).
// A row's label names an action (a verb first, five words at most); what
// two parts would do to the same thread is one row; the text typed finds
// rows as T3 Code's list of commands does (word starts, words typed
// together, one slip; nothing inside a word); the list's last row in
// view shows half; closed, "Ctrl+K Actions" and "? All keys" end the key
// line in every part and the part's hints give way; open, the line names
// the list's keys only. Enter pressed twice acts once: an Enter within
// the still time of the one that ran a row does nothing in what the row
// opened; a click runs a row as Enter does and leaves the keyboard where
// the row put it.
// In the t3 look, on session.mjs's parts: the pinned sidebar, a thread
// and its Claude Code panel. Run on lib.mjs's stub and headless Chrome;
// every name is invented.
//
//   node tools/pagetest/palette.mjs   (tools/page-test.sh runs every check)
//   PALETTE_NO_RUN='Sidebar: Group' makes that row's run do nothing: the
//   check must then fail (the proof that it sees a row that does not run);
//   with PALETTE_ONLY_THAT_ROW=1 only that row is run.
//   PALETTE_ONLY_ROW='Thread: Settle' runs that row alone at the end and
//   prints what it left on the page.
//   With PAGE_TEST_SHOTS it shoots each state at 1440 and at 760 wide;
//   PALETTE_SHOTS_ONLY=1 ends it there.
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

const state = { name: 'asks', outcomes: [], moved: false };
const REQUEST = fx('asks', 'session').match(/data-request="([^"]*)"/)[1]; // what the session asks leave for
// A message's buttons (press.js), put into the thread's last message.
const BUTTONS = '<div class="buttons"><button type="button" class="btn press" data-index="0" data-block="b1" data-action="hold" data-drawn="1">Hold</button></div>';
// The slk look has no light palette of its own (its built-in Light keeps
// the dark one), so its light pictures are taken in the fixture's light
// theme file, Paper Light, chosen as the reader's stored theme.
const LIGHT_FILE = process.env.PAGE_TEST_LOOK === 'slk' && process.env.PAGE_TEST_THEME === 'light';
const OTHER = OPEN.replace(/\d$/, (d) => String((Number(d) + 1) % 10)); // another thread, for the hold
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  // conversation: the conversation's messages are served too, so its
  // column shows beside the thread.
  channel: () => (state.conversation ? read('merged', 'thread', 'channel.html') : undefined),
  head: () => quiet('head'),
  // own: every message is the reader's (Delete message… is offered).
  // buttons: the last message has a button.
  thread: () => {
    let t = quiet('thread');
    if (state.own) t = t.replaceAll('class="msg"', 'class="msg own"');
    if (state.buttons) t = t.replace(/<\/div><\/article><\/div>\s*$/, `${BUTTONS}</div></article></div>`);
    return state.moved ? t.replaceAll(OPEN, OTHER) : t;
  },
  box: () => quiet('box'),
  // sideMoved: slk drew the sidebar anew with another thread as the open
  // one, on the open thread's row.
  pinned: () => (state.sideMoved ? fx(state.name, 'pinned').replaceAll(OPEN, OTHER) : fx(state.name, 'pinned')),
  'thread-state': () => fx(state.name, 'thread-state'),
  // request: the session asks leave for something else now.
  session: () => fx(state.name, 'session').replaceAll(REQUEST, state.request || REQUEST),
  presence: () => read('presence', 'active.html'), // the reader's status: Ctrl+S opens its menu only once slk drew it
  emoji: () => (state.emoji ? '<i data-gen="1"></i>' : ''), // slk's emoji list, fed once the picker asked for it
  // slk's text for the edit the page asked to begin.
  edit: () => (state.edit ? `<div data-id="${state.edit.id}" data-message="${state.edit.message}">old text</div>` : '<div></div>'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st]) => `<i data-id="${id}" data-state="${st}"></i>`).join('') + '</div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    state.outcomes.push([b.id, 'done']);
    if (b.type === 'begin-edit') state.edit = b;
    if (b.type === 'emoji-list') state.emoji = true;
    s.push('outcomes', ...(b.type === 'begin-edit' ? ['edit'] : []), ...(b.type === 'emoji-list' ? ['emoji'] : []));
    // slk's answer to an allow: the session works on, and slk draws it.
    if (b.type === 'answer-session' && b.allow) {
      state.name = 'working';
      s.push('pinned', 'thread-state', 'session');
    }
  },
  other: (name, req, res) => {
    // slk's emoji list, as the picker asks for it: two emoji, the first
    // the reader's most used.
    if (req.method === 'GET' && name.startsWith('emoji')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ used: 1, emoji: ['+1', 'eyes'].map((n) => ({ name: n, react: n, html: n })) }));
      return true;
    }
    if (!LIGHT_FILE || req.method !== 'GET' || name !== 'themes') return false;
    // slk's answer for a themes folder that holds no broken file: no
    // "Theme file skipped" notice in the pictures.
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ...JSON.parse(read('themes', 'answer.json')), skipped: [] }));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
if (LIGHT_FILE) s.settings['page.theme'] = 'paper-light';
const { js } = page;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const NO_RUN = process.env.PALETTE_NO_RUN || '';
// stand opens the page anew in the pinned frame's view, on the session
// state name, a message selected in the thread, and the keyboard in
// place ('thread', 'pinned' or 'session'), and waits out the still time.
// conversation: the conversation's column shows too. anew: the tab
// forgets its last page, as one opened anew: a page loaded again holds
// the keys where it is not as the last one was ("The page loaded
// again"), with a column more or less, or after a row that acted where
// the row before it only opened.
const stand = async (place = 'thread', { name = 'asks', view = 'thread', own = false, buttons = false, conversation = false, anew = false } = {}) => {
  if (anew || !!state.conversation !== conversation) await js('sessionStorage.clear()');
  Object.assign(state, { name, moved: false, own, buttons, sideMoved: false, request: '', edit: null, conversation });
  if (conversation) s.push('channel');
  await page.open(s.url);
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-head')`));
  await page.asReader(`slk.pinned.view(${JSON.stringify(view)})`);
  await sleep(150);
  await page.asReader("(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), slk.focusColumn(thread), true)");
  await page.key('k');
  if (place === 'pinned') await page.asReader("slk.columns.go('pinned')");
  if (place === 'session') await page.asReader("slk.columns.go('session')");
  // The proof that a row which runs nothing is seen: its run is made to
  // do nothing.
  if (NO_RUN) await js(`(() => { const real = slk.runnable; slk.runnable = () => real().map((p) => ({ ...p, rows: p.rows.map((r) => (p.name + ': ' + r.label === ${JSON.stringify(NO_RUN)} ? { ...r, run: () => {} } : r)) })); })()`);
  await sleep(500);
};
await stand();
const { look } = await lookOf(page);
const press = (k) => page.key(k);
const openList = async () => {
  await page.key('k', { ctrl: true });
  return until(() => js("slk.top()?.name === 'palette' && document.activeElement?.matches('.palette-shade input')"), 1500);
};
// list is what the list of actions draws now, null when it is closed.
// Every label it ever showed is kept (labelsSeen), for the rule on labels.
const labelsSeen = new Set();
const list = async () => {
  const l = await drawnList();
  for (const r of l?.rows || []) labelsSeen.add(r.label);
  return l;
};
const drawnList = () => js(`(() => {
  const sh = document.querySelector('.palette-shade');
  if (!sh || sh.hidden) return null;
  let lab = ''; // the whole name of the part the rows are under (a row's k: its part's name and its label)
  const out = { top: slk.top()?.name || '', cursor: document.activeElement === sh.querySelector('input'), groups: [], rows: [], none: sh.querySelector('.none')?.textContent || '', bottom: Math.round(sh.querySelector('.jump-panel').getBoundingClientRect().bottom), line: Math.round(document.getElementById('keyline').getBoundingClientRect().top) };
  for (const el of sh.querySelector('.jump-rows').children) {
    if (el.classList.contains('lab')) out.groups.push([el.textContent, 0]), (lab = el.title);
    if (!el.classList.contains('jump-row')) continue;
    if (out.groups.length) out.groups.at(-1)[1]++;
    const label = el.querySelector('.nm').textContent;
    out.rows.push({ k: (el.querySelector('.sec')?.title ?? lab) + ': ' + label, label, part: el.querySelector('.sec')?.textContent || '', keys: [...el.querySelectorAll('kbd')].map((x) => x.textContent), at: el.classList.contains('at') });
  }
  return out;
})()`);
// shape is how the open list is drawn: whether it holds more than it
// shows and how much of its last row in view shows (in hundredths), the
// no-match line's place, and the ring of the keyboard's row.
const shape = () => js(`(() => {
  const rows = document.querySelector('.palette-shade .jump-rows');
  const box = rows.getBoundingClientRect();
  const last = [...rows.querySelectorAll('.jump-row')].map((r) => r.getBoundingClientRect()).filter((r) => r.top < box.bottom - 1).at(-1);
  const none = rows.querySelector('.none');
  const at = rows.querySelector('.jump-row.at');
  const st = none && getComputedStyle(none);
  return {
    more: rows.scrollHeight > rows.clientHeight + 1,
    lastShows: last ? Math.round(100 * (Math.min(last.bottom, box.bottom) - last.top) / last.height) : null,
    none: none ? { align: st.textAlign, above: parseFloat(st.paddingTop), below: parseFloat(st.paddingBottom) } : null,
    ring: at ? getComputedStyle(at).boxShadow : '',
  };
})()`);
const half = (sh) => sh.more && sh.lastShows >= 40 && sh.lastShows <= 60;
// keyLine is the key line now: the name it starts with (of what has the
// keys: haskeys.js), the hints that show, those of them cut at the
// line's edge, and the buttons that show at its right end.
const keyLine = () => js(`(() => {
  const h = document.getElementById('hints');
  const right = h.getBoundingClientRect().right;
  const words = (e) => e.textContent.replace(/\\s+/g, ' ').trim();
  const shown = [...h.children].filter((c) => c.getClientRects().length);
  return {
    part: document.getElementById('keys-part')?.textContent ?? null,
    hints: shown.map(words),
    cut: shown.filter((c) => c.getBoundingClientRect().right > right + 1).map(words),
    end: [...document.querySelectorAll('#keyline-right > button')].filter((b) => b.getClientRects().length).map(words),
  };
})()`);
const END = ['Ctrl+K Actions', '? All keys'];
// partWords is, for each part that shows, the name the key line starts
// with while the keyboard is there, beside the name the list of actions
// heads that part's rows with (null: it lists no row of that part).
const partWords = () => page.asReader(`(() => {
  const was = slk.columns.at();
  const out = slk.columns.places().map((p) => {
    slk.columns.go(p);
    slk.keyline();
    return [document.getElementById('keys-part')?.textContent ?? null, slk.runnable().find((x) => x.place === p)?.name.split(' · ')[0] ?? null];
  });
  slk.columns.go(was);
  slk.keyline();
  return out;
})()`);
const sameNames = (w) => w.length > 1 && w.some(([, head]) => head) && w.every(([line, head]) => line && (head === null || head === line));
// typed opens the list anew (closing it first when it is open: Esc on
// the page would move the keyboard) and types text into it.
const typed = async (text) => {
  if (await drawnList()) await press('Escape');
  await openList();
  await page.type(text);
  await sleep(150);
  return list();
};
// The rule on labels: a row names an action. It starts with a verb, has
// five words at most, no colon and no semicolon, a straight apostrophe,
// and ends with "…" only when it needs one more answer from the reader
// before it acts: it opens a menu, a picker or a question.
const VERBS = ['Allow', 'Choose', 'Close', 'Collapse', 'Continue', 'Copy', 'Delete', 'Deny', 'Download', 'Edit', 'End', 'Expand', 'Filter', 'Fold', 'Follow', 'Forward', 'Go', 'Group', 'Hide', 'Interrupt', 'Join', 'Jump', 'Leave', 'List', 'Load', 'Mark', 'Name', 'Narrow', 'Open', 'Order', 'Pin', 'React', 'Reload', 'Remove', 'Rename', 'Reply', 'Reset', 'Respond', 'Save', 'Search', 'Set', 'Settle', 'Show', 'Snooze', 'Star', 'Start', 'Switch', 'Trust', 'Try', 'Un-settle', 'Undo', 'Unfold', 'Unmark', 'Unpin', 'Unstar', 'View', 'Wake', 'Widen', 'Write'];
// MENUS is the rows that open a menu or a picker to choose from, or a
// question, the only ones that end with "…" (the rows run at the end
// are held to it by what they open: PICKS); "More" is the one word a label may start
// with in place of a verb, as Slack's own "More actions" does.
const MENUS = ['More for this message…', 'More for this thread…', 'Open group menu…', 'Show sessions…', "Open slk's commands…", 'Switch workspace…', 'Show hidden people…', 'Show marks…',
  'React…', 'Snooze…', 'Group…', 'Forward…', 'Open message shortcuts…', 'Jump to a conversation…', 'Open a pasted Slack link…', 'Start a new message…', 'Start a new thread…', 'Set status and presence…',
  'Delete message…', 'Load images…', 'Delete draft…', 'Remove a link preview…', 'Set a mark…', 'Jump to a mark…',
  'Choose the model and effort…', 'Choose the permission mode…', 'Choose where it runs…', 'Choose the Chrome setting…', 'Choose a theme…', 'Fold messages like this…', 'List rules that fold here…'];
const opensMenu = (label) => MENUS.includes(label) || /^Hide .+'s messages…$/.test(label);
const notAction = (label) => {
  const words = label.replace(/…$/, '').split(' ');
  if (!VERBS.includes(words[0]) && !label.startsWith('More for this ')) return 'starts with no verb';
  if (words.length > 5) return 'more than five words';
  if (/[:;’]/.test(label)) return 'a colon, a semicolon or a curly apostrophe';
  return label.endsWith('…') && !opensMenu(label) ? 'ends with … and opens no menu' : '';
};
const labelRule = () => {
  const broken = [...labelsSeen].map((l) => [l, notAction(l)]).filter(([, why]) => why);
  check(`every row's label names an action: a verb first, five words at most, no colon or semicolon, one apostrophe form, "…" only on a row that needs one more answer before it acts (${labelsSeen.size} labels seen)`, labelsSeen.size > 20 && !broken.length, broken);
};
const isClosed = () => js("slk.top()?.name !== 'palette' && document.querySelector('.palette-shade').hidden");
const at = () => js("(() => { const p = slk.columns.at(); return typeof p === 'string' ? p : p.id; })()");
const sideRow = () => js("slk.rows.lists.find((l) => l.name === 'pinned').key()");
const names = (l) => l.groups.map((g) => g[0]);
const counts = (l) => `${l.rows.length} rows: ${l.groups.map(([n, c]) => `${n} ${c}`).join(', ')}`;
const registry = () => js("slk.runnable().map((p) => [p.name, p.rows.map((r) => r.label)])");
const SHOT = !!process.env.PAGE_TEST_SHOTS;
// What slk drew anew is looked at first, as a reader does: the keys of
// the sidebar and the panel refuse one pressed as their control appears
// (slk.keyStill, asked on the page's clock: the shade is over the
// control, so no press at its point says when).
const looked = (sel) => until(() => js(`slk.keyStill(document.querySelector(${JSON.stringify(sel)}), performance.now())`));
const shot = async (name) => SHOT && page.shot(`palette-${name}-${look}${process.env.PAGE_TEST_THEME ? '-' + process.env.PAGE_TEST_THEME : ''}.png`);

if (look !== 't3') {
  // The slk look has no pinned frame: the channel list, the conversation
  // and the thread.
  check('the slk look: Ctrl+K opens the list of actions, with the cursor in its field', await openList(), await list());
  const l = await list();
  check('the slk look: it lists the keyboard\'s part first and Everywhere last, and no sidebar or Claude Code panel, which the look does not show', names(l).at(-1) === 'Everywhere' && !names(l).includes('Sidebar') && !names(l).includes('Claude Code') && l.rows[0]?.at, names(l));
  console.log(`INFO the slk look, the keyboard in the thread: ${counts(l)}`);
  check('the slk look: no row narrows or widens a sidebar or a panel the look does not show', !l.rows.some((r) => /^(Narrow|Widen) /.test(r.label)), l.rows.filter((r) => /^(Narrow|Widen) /.test(r.label)).map((r) => r.k));
  check('the slk look: the row for Ctrl+E names the look Enter switches to (Switch to the T3 look), and the one for Ctrl+B what it does now to the part it acts on there (Hide the channel list)', ['Everywhere: Switch to the T3 look', 'Everywhere: Hide the channel list'].every((k) => l.rows.some((r) => r.k === k)) && !l.rows.some((r) => /Switch look|Show or hide/.test(r.label)), l.rows.filter((r) => r.k.startsWith('Everywhere')).map((r) => r.label));
  let sh = await shape();
  check('the slk look: the list holds more rows than it shows, and the last one in view shows about half: its end says that it goes on', half(sh), sh);
  let ln = await keyLine();
  check('the slk look: while it is open the key line starts with "Actions", the name of what has the keys', ln.part === 'Actions', ln);
  check('the slk look: while it is open the key line names its keys only (Move, Run, Close): no "Ctrl+K Actions", no "? All keys"', JSON.stringify(ln.hints) === JSON.stringify(['↑↓ Move', '↵ Run', 'Esc Close']) && !ln.end.length, ln);
  await shot('open-thread-1440');
  await page.type('copy');
  await sleep(150);
  await list();
  await shot('typed-1440');
  await page.type('zzz');
  await sleep(150);
  sh = await shape();
  ln = await keyLine();
  check('the slk look: the no-match line is centred, with 40 px above and below, and the key line offers Close alone: no Move and no Run with no row', sh.none?.align === 'center' && sh.none.above >= 40 && sh.none.below >= 40 && JSON.stringify(ln.hints) === JSON.stringify(['Esc Close']), { sh, ln });
  await shot('no-match-1440');
  await press('Escape');
  check('the slk look: Esc closes it', await isClosed());
  // Opened with the keyboard in the channel list, the key line is still
  // the list of actions': the channel list's hints are not on it.
  await page.asReader("slk.columns.go('list')");
  const listLine = await keyLine();
  await openList();
  ln = await keyLine();
  check('the slk look, opened with the keyboard in the channel list: the key line names the list of actions\' keys only (Move, Run, Close), none of the channel list\'s',
    listLine.part === 'Channels' && ln.part === 'Actions' && JSON.stringify(ln.hints) === JSON.stringify(['↑↓ Move', '↵ Run', 'Esc Close']) && !ln.end.length, { listLine, ln });
  await shot('open-channels-1440');
  await press('Escape');
  await page.asReader('(slk.list.leave(), slk.focusColumn(thread), true)');
  const words = await partWords();
  check('the slk look: each part\'s rows are headed with the name the key line starts with while the keyboard is in that part', sameNames(words), words);
  ln = await keyLine();
  check('the slk look, closed: "Ctrl+K Actions" and "? All keys" end the key line, and no hint is cut', JSON.stringify(ln.end) === JSON.stringify(END) && !ln.cut.length, ln);
  await page.size(760, 900);
  await sleep(300);
  ln = await keyLine();
  check('the slk look at 760, closed: the two still end the line, and the hints that show are whole', JSON.stringify(ln.end) === JSON.stringify(END) && !ln.cut.length && ln.hints.length > 0, ln);
  await shot('closed-thread-760');
  await openList();
  await list();
  const over = await js(`(() => {
    const p = document.querySelector('.palette-shade .jump-panel').getBoundingClientRect();
    const j = document.querySelector('.jump-to')?.getBoundingClientRect();
    if (!j?.width) return null;
    return { panel: [p.left, p.top, p.right, p.bottom].map(Math.round), box: [j.left, j.top, j.right, j.bottom].map(Math.round), cuts: p.left < j.right && p.right > j.left && p.top < j.bottom && p.bottom > j.top };
  })()`);
  check('the slk look at 760: the panel cuts through no control of the list: the "Jump to…" box is whole beside it', over && !over.cuts, over);
  sh = await shape();
  check('the slk look at 760: the last row in view shows about half', half(sh), sh);
  await shot('open-thread-760');
  await page.type('copy');
  await sleep(150);
  await list();
  await shot('typed-760');
  await press('Escape');
  labelRule();
  await done();
}

// ---------- it opens, and lists what the registry gives ----------
let before = await registry();
check('Ctrl+K opens the list of actions over the page, with the cursor in its field', await openList(), await list());
let l = await list();
const own = 'Open Actions';
const wanted = before.map(([n, rows]) => [n, rows.filter((r) => r !== own)]);
check('it draws every row slk.runnable() gave as it opened, under its part\'s name, and no other; its own key is no row',
  JSON.stringify(wanted.map(([n, rows]) => [n, rows.length])) === JSON.stringify(l.groups) && JSON.stringify(wanted.flatMap(([n, rows]) => rows.map((r) => `${n}: ${r}`))) === JSON.stringify(l.rows.map((r) => r.k)) && before.some(([, rows]) => rows.includes(own)),
  { wanted: wanted.map(([n, rows]) => [n, rows.length]), drawn: l.groups });
check('the keyboard in the thread: Thread first, then the parts that show left to right (Sidebar, Claude Code), then Everywhere; the first row is the keyboard\'s',
  JSON.stringify(names(l)) === JSON.stringify(['Thread', 'Sidebar', 'Claude Code', 'Everywhere']) && l.rows[0].at && l.rows.filter((r) => r.at).length === 1, names(l));
check('the channel list, which the thread view does not show, has no rows, though slk drew it', !names(l).includes('Channels') && await js("!!document.querySelector('#list .lrow') && !document.getElementById('list').getClientRects().length"), names(l));
check('a row names its key at its end; one with no key (More for this thread…) names none', l.rows.find((r) => r.k === 'Thread: Settle')?.keys.join() === 'e' && l.rows.find((r) => r.k === 'Sidebar: More for this thread…')?.keys.length === 0, l.rows.filter((r) => /Settle|More for/.test(r.k)));
check('the panel ends over the key line', l.bottom <= l.line, { bottom: l.bottom, line: l.line });
const of = (l, part) => l.rows.filter((r) => r.k.startsWith(`${part}: `)).map((r) => r.label);
const ONCE = ['Settle', 'Snooze…', 'Unpin'];
check('with the keyboard in the thread, what the sidebar would do to the open thread is listed once, under Thread (Settle, Snooze…, Unpin, the session); the Sidebar keeps what only it does, and its heading names no thread',
  [...ONCE, 'Hide Claude Code session'].every((x) => of(l, 'Thread').includes(x)) && JSON.stringify(of(l, 'Sidebar')) === JSON.stringify(['Open', 'Group…', 'More for this thread…']),
  { thread: of(l, 'Thread'), sidebar: of(l, 'Sidebar') });
// s hides the panel from the thread and from the panel: one row, in
// the first of the two parts, and no row named "Hide" alone.
const hides = (l) => l.rows.filter((r) => /^Hide( Claude Code session)?$/.test(r.label)).map((r) => r.k);
check('s, which hides the Claude Code panel from the thread and from the panel, is one row, Hide Claude Code session, under Thread, the first of the two parts', JSON.stringify(hides(l)) === JSON.stringify(['Thread: Hide Claude Code session']), hides(l));
check('the rows are named as actions: Set a mark…, Jump to a mark…, More for this message…, Hide Claude Code session (its panel shows), Narrow the sidebar, Widen the sidebar, Set status and presence…',
  ['Thread: Set a mark…', 'Thread: Jump to a mark…', 'Thread: More for this message…', 'Thread: Hide Claude Code session', 'Everywhere: Narrow the sidebar', 'Everywhere: Widen the sidebar', 'Everywhere: Set status and presence…'].every((k) => l.rows.some((r) => r.k === k)),
  l.rows.map((r) => r.k));
check('a row that opens a menu or a picker ends in "…": React…, Snooze…, Group…, Forward…, Open message shortcuts…, Jump to a conversation…, Open a pasted Slack link…, Start a new message…, Start a new thread…, Set status and presence…',
  ['Thread: React…', 'Thread: Snooze…', 'Sidebar: Group…', 'Thread: Forward…', 'Thread: Open message shortcuts…', 'Everywhere: Jump to a conversation…', 'Everywhere: Open a pasted Slack link…', 'Everywhere: Start a new message…', 'Everywhere: Start a new thread…', 'Everywhere: Set status and presence…'].every((k) => l.rows.some((r) => r.k === k)),
  l.rows.map((r) => r.k));
check('a key that goes between two states is named for what Enter does now: Hide the sidebar (it shows), Open Activity, Switch to the slk look; no row says "Show or hide", "Open or leave" or "Switch look"',
  ['Everywhere: Hide the sidebar', 'Everywhere: Open Activity', 'Everywhere: Switch to the slk look'].every((k) => l.rows.some((r) => r.k === k)) && !l.rows.some((r) => /^(Show or hide|Open or leave|Expand or collapse|Switch look$)/.test(r.label)),
  l.rows.filter((r) => r.k.startsWith('Everywhere')).map((r) => r.label));
let sh = await shape();
check('the list holds more rows than it shows, and the last one in view shows about half: its end says that it goes on', half(sh), sh);
check('the keyboard\'s row has a 1 px ring inside its fill, as T3 Code\'s has', /inset/.test(sh.ring) && /\b1px\b/.test(sh.ring), sh.ring);
let ln = await keyLine();
check('while it is open the key line starts with "Actions", the name of what has the keys', ln.part === 'Actions', ln);
check('while it is open the key line names its keys only (Move, Run, Close): no "Ctrl+K Actions", no "? All keys"', JSON.stringify(ln.hints) === JSON.stringify(['↑↓ Move', '↵ Run', 'Esc Close']) && !ln.end.length, ln);
console.log(`INFO thread view, the keyboard in the thread: ${counts(l)}`);
await shot('open-thread-1440');
if (SHOT) {
  await js(`(() => {
    const rows = document.querySelector('.palette-shade .jump-rows');
    rows.scrollTop = [...rows.querySelectorAll('.lab')].find((x) => x.textContent === 'Everywhere').offsetTop - rows.offsetTop;
  })()`);
  await sleep(150);
  await shot('scrolled-everywhere-1440');
}

// ---------- typing narrows and ranks ----------
await page.type('se');
await sleep(150);
l = await list();
const labels = l.rows.map((r) => r.label);
const starts = (r, text) => `${r.label} ${r.part}`.toLowerCase().split(/[^a-z0-9']+/).some((w) => w.startsWith(text));
check('typed "se": one flat list, each row naming its part, of the rows where a word begins with it, the larger share of the word first (Set a mark…, Set status and presence…, then Settle, Search messages); nothing that only holds it inside a word (Close thread)',
  !l.groups.length && l.rows.every((r) => r.part && starts(r, 'se')) && l.rows[0].k === 'Thread: Set a mark…' && l.rows[0].at && l.rows[1].k === 'Everywhere: Set status and presence…'
  && labels.indexOf('Settle') === 2 && labels.indexOf('Search messages') === 3 && labels.filter((x) => x === 'Settle').length === 1 && !labels.includes('Close thread') && !labels.includes('React…'),
  l.rows.map((r) => r.k));
await shot('typed-1440');
l = await typed('set');
check('typed "set": the whole word comes before the start of a word (Set a mark…, Set status and presence…, then Settle, Open Settings)', JSON.stringify(l.rows.map((r) => r.label)) === JSON.stringify(['Set a mark…', 'Set status and presence…', 'Settle', 'Open Settings']), l.rows.map((r) => r.k));
l = await typed('copylink');
check('typed "copylink": words typed together find their row (Copy link)', JSON.stringify(l.rows.map((r) => r.k)) === JSON.stringify(['Thread: Copy link']), l.rows.map((r) => r.k));
l = await typed('setle');
check('typed "setle": with no row at a word start, one slip of the hand still finds Settle', JSON.stringify(l.rows.map((r) => r.k)) === JSON.stringify(['Thread: Settle']), l.rows.map((r) => r.k));
l = await typed('sezzz');
sh = await shape();
ln = await keyLine();
check('typed text no action answers: no row, and a line says so, centred, with 40 px above and below', l.rows.length === 0 && l.none === 'No matching actions.' && sh.none?.align === 'center' && sh.none.above >= 40 && sh.none.below >= 40, { l, sh });
check('... and the key line offers Close alone: with no row the arrows have nothing to move over and Enter nothing to run', JSON.stringify(ln.hints) === JSON.stringify(['Esc Close']) && !ln.end.length, ln);
await shot('no-match-1440');
let from = s.posts.length;
await press('Enter');
await sleep(150);
check('Enter with no row runs nothing, and the list stays', (await list())?.top === 'palette' && s.posts.length === from, s.posts.slice(from));

// ---------- Esc closes, the keyboard where it was ----------
await press('Escape');
check('Esc closes it: the keyboard is in the thread as before, and nothing holds', await isClosed() && await at() === 'thread' && !(await js('slk.holding()')), { at: await at() });

// ---------- Enter runs the row ----------
from = s.posts.length;
await openList();
await page.type('settle');
await sleep(150);
await press('Enter');
await until(() => s.posts.length > from);
check('Enter on "Settle" under Thread closes the list and settles the open thread: slk gets settle-thread for it, the keyboard stays in the thread', await isClosed() && s.posts.slice(from).map((p) => `${p.type} ${p.channel}/${p.thread}`).join() === `settle-thread ${OPEN}` && await at() === 'thread', s.posts.slice(from));

// ---------- "theme" finds the way to choose one ----------
await stand();
await openList();
await page.type('theme');
await sleep(150);
l = await list();
check('typed "theme": the one row is Choose a theme… of Everywhere', l.rows.map((r) => r.k).join() === 'Everywhere: Choose a theme…', l.rows);
await press('Enter');
await until(() => js("slk.top()?.name === 'settings'"), 1500);
const themeAt = await js("document.querySelector('.st-panel .at')?.dataset.stop || ''");
check('Enter on it opens Settings with the keyboard on the chosen theme\'s tile', await js("slk.top()?.name === 'settings'") && themeAt.startsWith('theme:'), themeAt);
await press('Escape');
await until(() => js("!slk.top()"), 1500);

// ---------- a row of another part moves the keyboard there, then runs ----------
await stand();
from = s.posts.length;
await openList();
await page.type('allow');
await sleep(150);
l = await list();
await shot('other-part-chosen-1440');
check('typed "allow": the one row is Allow of the Claude Code panel, the keyboard still in the thread', l.rows.map((r) => r.k).join() === 'Claude Code: Allow' && l.rows[0].keys.join() === 'y', l.rows);
await press('Enter');
await until(() => s.posts.length > from);
check('Enter on it moves the keyboard into the panel, as l does, and allows what the session asks: slk gets answer-session with allow true', await isClosed() && await js('slk.session.active()') && s.posts.slice(from).length === 1 && s.posts[from]?.type === 'answer-session' && s.posts[from]?.allow === true, s.posts.slice(from));
const answered = () => js(`(() => ({
  working: slk.session.working(),
  asks: !!document.querySelector('#session .sp-ask'),
  head: document.querySelector('#head .ts-chip')?.textContent.trim() || '',
  row: document.querySelector('#pinned .pn-row[data-key=${JSON.stringify(OPEN)}] .st')?.textContent.trim() || '',
}))()`);
const waits = (a) => a.asks || /Waits for you/.test(a.head + a.row);
await until(async () => !waits(await answered()), 8000);
let a = await answered();
check('slk answers the allow (the stub, as slk does: the session works on), and the page shows it: the question is gone from the panel, and neither the thread\'s header nor its row in the sidebar says "Waits for you"',
  a.working && !waits(a), a);
await sleep(200);
await shot('other-part-ran-1440');
await stand();
from = s.posts.length;
l = await typed('group');
check('typed "group": the one row is Group… of the Sidebar, the keyboard still in the thread', l.rows.map((r) => r.k).join() === 'Sidebar: Group…' && await at() === 'thread', l.rows);
await press('Enter');
await until(() => js("slk.top()?.name === 'pinned-groups'"), 1500);
check('Enter on it moves the keyboard onto the open thread\'s row in the sidebar, as Esc does, and opens that thread\'s group menu, as T does there', await js("slk.top()?.name === 'pinned-groups'") && await sideRow() === OPEN && s.posts.length === from, { top: await js('slk.top()?.name'), row: await sideRow(), posts: s.posts.slice(from) });
await press('Escape');

// ---------- the keyboard in the sidebar, and in the panel ----------
await stand('pinned');
let rowWas = await sideRow();
await openList();
l = await list();
check('the keyboard in the sidebar: Sidebar first, then Thread, Claude Code, Everywhere', JSON.stringify(names(l)) === JSON.stringify(['Sidebar', 'Thread', 'Claude Code', 'Everywhere']) && l.rows[0].k.startsWith('Sidebar: '), names(l));
check('with the keyboard in the sidebar on the open thread\'s row, Settle, Snooze… and Unpin are the Sidebar\'s, and the Thread lists none of them',
  ONCE.every((x) => of(l, 'Sidebar').includes(x)) && !ONCE.some((x) => of(l, 'Thread').includes(x)),
  { sidebar: of(l, 'Sidebar'), thread: of(l, 'Thread') });
check('... and while the panel shows, Hide Claude Code session is one row under Thread, the first of the two parts that hide it; the sidebar\'s s, which there opens the open thread as Enter does, is no row beside Open',
  JSON.stringify(hides(l)) === JSON.stringify(['Thread: Hide Claude Code session']) && of(l, 'Sidebar')[0] === 'Open' && !of(l, 'Sidebar').includes('Open with session'), { hides: hides(l), sidebar: of(l, 'Sidebar') });
console.log(`INFO thread view, the keyboard in the sidebar: ${counts(l)}`);
await shot('open-sidebar-1440');
await press('Escape');
check('Esc closes it onto the sidebar\'s row the keyboard was on, and nothing holds', await isClosed() && await js('slk.pinnedList.active()') && !!rowWas && await sideRow() === rowWas && !(await js('slk.holding()')), { rowWas, row: await sideRow() });
// The sidebar's keyboard on another thread than the open one: its rows
// act on that thread, so both parts keep theirs, and the Sidebar's name
// says which thread.
let other = '';
for (let n = 0; n < 6 && !other; n++) {
  await press('j');
  other = await js(`(() => { const k = slk.rows.lists.find((l) => l.name === 'pinned').key(); const el = [...document.querySelectorAll('#pinned .pn-row')].find((r) => r.dataset.key === k); return el && k !== ${JSON.stringify(OPEN)} ? el.querySelector('.ttl').textContent : ''; })()`);
}
const otherKey = await sideRow();
await openList();
l = await list();
const tag = `Sidebar · ${other}`;
check('with the sidebar\'s keyboard on another thread, the Sidebar\'s heading names it ("Sidebar · " and the thread\'s title), and both parts keep their Settle, Snooze and Unpin',
  !!other && names(l)[0] === tag && ONCE.every((x) => of(l, tag).includes(x)) && ONCE.every((x) => of(l, 'Thread').includes(x)), { other, names: names(l), sidebar: of(l, tag), thread: of(l, 'Thread') });
console.log(`INFO thread view, the keyboard in the sidebar on another thread: ${counts(l)}`);
await shot('open-sidebar-other-1440');
l = await typed('settle');
// A tag too long for its place ends at a word's end: the words it keeps
// are the tag's first words, whole, then "…". Widths are measured on a
// copy of the tag with no limit, to the fraction of a pixel: the room is
// 45% of the row's inside.
const cutTag = await js(`(() => {
  const s = document.querySelector('.palette-shade .jump-row .sec');
  const r = s.closest('.jump-row');
  const rs = getComputedStyle(r);
  const copy = s.cloneNode(true);
  copy.style.cssText = 'position: absolute; visibility: hidden; max-width: none; flex: none;';
  r.append(copy);
  const wide = (t) => { copy.textContent = t; return copy.getBoundingClientRect().width; };
  const whole = ${JSON.stringify(tag)};
  const words = whole.split(' ');
  const kept = s.textContent.replace(/…$/, '').split(' ').length;
  const out = {
    text: s.textContent, whole: s.title, box: s.getBoundingClientRect().width,
    room: 0.45 * (r.getBoundingClientRect().width - parseFloat(rs.paddingLeft) - parseFloat(rs.paddingRight)),
    wholeWide: wide(whole), textWide: wide(s.textContent),
    nextWide: kept < words.length ? wide(words.slice(0, kept + 1).join(' ') + (kept + 1 < words.length ? '…' : '')) : null,
  };
  copy.remove();
  return out;
})()`);
const px = (n) => (n === null ? null : Math.round(n * 10) / 10);
const fits = cutTag.wholeWide <= cutTag.room;
check('typed "settle" there: the Sidebar\'s Settle, tagged with the thread, then the Thread\'s; the tag has 45% of the row at most',
  l.rows.map((r) => r.k).join('|') === `${tag}: Settle|Thread: Settle` && cutTag.whole === tag && cutTag.box <= cutTag.room + 0.5, { rows: l.rows.map((r) => r.k), cutTag });
check('a tag too long for that ends at a word\'s end with "…" ("Sidebar · Kiosk copy for the new rental…"): the words it keeps are whole, they fit, and one more word would not',
  fits ? cutTag.text === tag : cutTag.text.endsWith('…') && `${tag} `.startsWith(`${cutTag.text.replace(/…$/, '')} `) && cutTag.textWide <= cutTag.room + 0.5 && cutTag.nextWide > cutTag.room, cutTag);
console.log(`INFO the tag of the Sidebar's row reads: ${cutTag.text} (whole it is ${px(cutTag.wholeWide)} px wide, as it reads ${px(cutTag.textWide)} px, with one more word ${px(cutTag.nextWide)} px; its room is ${px(cutTag.room)} px)`);
await shot('typed-sidebar-other-1440');
from = s.posts.length;
await press('Enter');
await until(() => s.posts.length > from);
check('Enter on the Sidebar\'s Settle settles the thread the heading named, not the open one', s.posts.slice(from).map((p) => `${p.type} ${p.channel}/${p.thread}`).join() === `settle-thread ${otherKey}` && otherKey !== OPEN, s.posts.slice(from));
await stand('session');
await openList();
l = await list();
check('the keyboard in the Claude Code panel: Claude Code first, then Sidebar, Thread, Everywhere; its rows are the session\'s now (Allow, Deny while it asks)', JSON.stringify(names(l)) === JSON.stringify(['Claude Code', 'Sidebar', 'Thread', 'Everywhere']) && l.rows[0].k === 'Claude Code: Allow' && l.rows[1].k === 'Claude Code: Deny', names(l));
check('... and s is one row there too, in the thread\'s words, under Claude Code, which comes first: no "Hide" alone, and none under Thread', JSON.stringify(hides(l)) === JSON.stringify(['Claude Code: Hide Claude Code session']) && l.rows.find((r) => r.k === 'Claude Code: Hide Claude Code session')?.keys.join() === 's', hides(l));
// The panel's options: the key line names their keys together with
// nothing to run, and each menu the panel offers now is a row.
const chooses = (l) => l.rows.filter((r) => r.label.startsWith('Choose ') && r.label !== 'Choose a theme…').map((r) => `${r.k} ${r.keys.join()}`);
check('each option\'s menu the panel offers now is a row with its key: Choose the model and effort… (m), Choose the permission mode… (p); Where and Chrome, set while the session runs, have none',
  JSON.stringify(chooses(l)) === JSON.stringify(['Claude Code: Choose the model and effort… m', 'Claude Code: Choose the permission mode… p']), chooses(l));
console.log(`INFO thread view, the keyboard in the Claude Code panel: ${counts(l)}`);
await shot('open-session-1440');
await press('Escape');
// Before a session starts the panel shows once the reader asked for it
// (s), with the keys in it: they go back to the thread.
await stand('thread', { name: 'prestart' });
l = await typed('claude code');
check('before a session starts, with its panel hidden, s is the row Show Claude Code under Thread: it names no session and no follow, since showing the panel starts neither',
  JSON.stringify(l.rows.filter((r) => /Claude Code/.test(r.label)).map((r) => `${r.k} ${r.keys.join()}`)) === JSON.stringify(['Thread: Show Claude Code s']), l.rows.map((r) => r.k));
await press('Escape');
// s puts the cursor in the panel's box, where Ctrl+K does nothing (as in
// every field): Esc takes it out, to the panel's keys.
await press('s');
await until(() => js('slk.session.active()'), 1500);
await press('Escape');
await page.asReader('(slk.session.leave(), slk.focusColumn(thread), true)');
await looked('#session .sp-opt[data-option="where"]');
l = await typed('choose');
check('before a session starts all four are rows, found from the thread: the model and effort, the permission mode, where it runs, the Chrome setting',
  JSON.stringify(chooses(l)) === JSON.stringify(['Claude Code: Choose the model and effort… m', 'Claude Code: Choose the permission mode… p', 'Claude Code: Choose where it runs… W', 'Claude Code: Choose the Chrome setting… b']), chooses(l));
for (let n = l.rows.findIndex((r) => r.label === 'Choose where it runs…'); n > 0; n--) await press('ArrowDown');
await press('Enter');
const whereMenu = await until(() => js("slk.top()?.name === 'session-option'"), 1500);
check('Enter on Choose where it runs… moves the keyboard into the panel and opens that menu, as W does there', whereMenu && await js('slk.session.active()') && await js("document.querySelector('.sp-menu .sp-oi.at, .sp-menu .sp-oi[aria-checked=\"true\"]')?.dataset.option") === 'where',
  { top: await js("slk.top()?.name || ''"), at: await at(), option: await js("document.querySelector('.sp-menu .sp-oi[aria-checked=\"true\"]')?.dataset.option || ''") });
await press('Escape');
// The panel shows now, with the keyboard in it. s hides "Claude Code":
// there is no session to name. The follow has no letter (Tab reaches
// its button), and is a row all the same.
l = await typed('hide');
const hidesBefore = l.rows.filter((r) => /^Hide( Claude Code.*)?$/.test(r.label)).map((r) => r.k);
await press('Escape');
// A start waits for its button and for every chip of the options' row
// (session.js, rowStill). The where menu, closed above, was one chip's
// own and lay over two more: their still time began when it closed.
await looked('#session [data-start="follow"]');
for (const chip of await js("[...document.querySelectorAll('#session .sp-opt')].map((o) => o.dataset.option)")) await looked(`#session .sp-opt[data-option="${chip}"]`);
l = await typed('follow');
check('before a session starts s is one row there, Hide Claude Code, and "Follow this thread" is a row with no key',
  JSON.stringify(hidesBefore) === JSON.stringify(['Claude Code: Hide Claude Code']) && JSON.stringify(l.rows.map((r) => [r.k, ...r.keys])) === JSON.stringify([['Claude Code: Follow this thread']]), { hidesBefore, follow: l.rows });
// The follow names the options' row, so the page takes it only once the
// row has held still, as it does the button (session.js, start).
const followRowStill = await until(() => js("[...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now()))"), 4000);
from = s.posts.length;
await press('Enter');
await until(() => s.posts.length > from);
check('Enter on Follow this thread starts the follow as a click on its button does: slk gets one start-session for the open thread with no text of his, and the panel\'s head says Starting',
  await isClosed() && s.posts.slice(from).length === 1 && s.posts[from]?.type === 'start-session' && `${s.posts[from]?.channel}/${s.posts[from]?.thread}` === OPEN && !('text' in s.posts[from])
  && /Starting/.test(await js("document.querySelector('#session .sp-head')?.textContent || ''")),
  { posts: s.posts.slice(from), followRowStill, toasts: await js("[...document.querySelectorAll('.toast')].map((t) => t.textContent)") });
await stand('session');
await openList();
await press('Escape');
check('Esc closes it with the keyboard in the panel, and nothing holds', await isClosed() && await js('slk.session.active()') && !(await js('slk.holding()')));
// While slk has not heard whether the session still runs (connecting),
// the panel takes scrolling and hiding alone: an option's key opens
// nothing, so it is no row, and hiding is the thread's one row.
await stand('session', { name: 'connecting' });
l = await typed('choose');
const connectingChooses = chooses(l);
await press('Escape');
l = await typed('hide');
check('while slk is connecting to the session no option\'s menu is a row (its key opens nothing then), and s is one row, in the thread\'s words, under Claude Code',
  !connectingChooses.length && JSON.stringify(hides(l)) === JSON.stringify(['Claude Code: Hide Claude Code session']), { chooses: connectingChooses, hides: hides(l) });
await press('Escape');
await stand('session');

// ---------- a key between two states is named for what it does now ----------
l = await typed('hide claude');
check('typed "hide claude" in the panel: the first row is its Hide Claude Code session', l.rows[0]?.k === 'Claude Code: Hide Claude Code session', l.rows.map((r) => r.k));
await press('Enter');
check('Enter on it hides the panel, as s does there', await until(() => js('!slk.session.shows()'), 1500) && await isClosed());
await openList();
l = await list();
check('with the panel hidden the row is Show Claude Code session, under Thread, and no part is named Claude Code',
  !names(l).includes('Claude Code') && of(l, 'Thread').includes('Show Claude Code session') && !hides(l).length, { names: names(l), thread: of(l, 'Thread') });
await shot('open-thread-panel-hidden-1440');
await press('Escape');
// Its width keys do nothing while it is hidden, so the list has no row
// for them there.
const panelWide = () => js("[document.getElementById('session').style.getPropertyValue('--session-w'), document.cookie.split('; ').find((c) => c.startsWith('slk.page.session-width')) || ''].join('|')");
const panelWas = await panelWide();
for (const k of ['Ctrl+<', 'Ctrl+>']) await page.asReader(`(slk.keys.find((x) => x.keys.includes(${JSON.stringify(k)})).fn(), true)`);
await sleep(200);
const panelRows = (l) => l.rows.filter((r) => / the Claude Code panel$/.test(r.label)).map((r) => r.label);
check('... and none for the panel\'s width (Widen, Narrow the Claude Code panel): with the panel hidden Ctrl+< and Ctrl+> change nothing', !panelRows(l).length && !(await js('slk.session.shows()')) && (await panelWide()) === panelWas, { rows: panelRows(l), was: panelWas, now: await panelWide() });
l = await typed('widen');
check('typed "widen" with the panel hidden finds the sidebar\'s row alone: Widen the sidebar', JSON.stringify(l.rows.map((r) => r.k)) === JSON.stringify(['Everywhere: Widen the sidebar']), l.rows.map((r) => r.k));
await shot('typed-panel-hidden-1440');
l = await typed('show claude');
await press('Enter');
check('Enter on Show Claude Code session shows the panel again', l.rows[0]?.k === 'Thread: Show Claude Code session' && await until(() => js('slk.session.shows()'), 1500), l.rows.map((r) => r.k));
await stand();
l = await typed('claude code panel');
check('... and with it the rows for its width: Widen the Claude Code panel, Narrow the Claude Code panel', JSON.stringify(panelRows(l)) === JSON.stringify(['Widen the Claude Code panel', 'Narrow the Claude Code panel']), l.rows.map((r) => r.k));
await press('Escape');
await page.key('b', { ctrl: true });
const sidebarHid = await until(() => js('slk.sidebarClosed()'), 1500);
// What its width keys do while it is hidden: Ctrl+, nothing, Ctrl+.
// shows it.
await page.key(',', { ctrl: true });
await sleep(250);
const narrowDid = !(await js('slk.sidebarClosed()'));
await page.key('.', { ctrl: true });
const widenShowed = await until(() => js('!slk.sidebarClosed()'), 1500);
const widenTo = await js("Math.round(document.getElementById('pinned').getBoundingClientRect().width)");
check('with the sidebar hidden Ctrl+, does nothing and Ctrl+. shows it, at its default width (256 px)', sidebarHid && !narrowDid && widenShowed && widenTo === 256, { sidebarHid, narrowDid, widenShowed, widenTo });
await page.key('b', { ctrl: true });
await until(() => js('slk.sidebarClosed()'), 1500);
l = await typed('sidebar');
check('with the sidebar hidden (Ctrl+B) the row is Show the sidebar, and no part is named Sidebar', sidebarHid && l.rows.some((r) => r.k === 'Everywhere: Show the sidebar') && !l.rows.some((r) => r.label === 'Hide the sidebar' || r.part.startsWith('Sidebar')), l.rows.map((r) => r.k));
check('... and it is the one row about the sidebar, with Ctrl+B: no Narrow the sidebar, which would do nothing, and no Widen the sidebar, which would show it as that row does', JSON.stringify(l.rows.map((r) => `${r.k} ${r.keys.join()}`)) === JSON.stringify(['Everywhere: Show the sidebar Ctrl+B']), l.rows.map((r) => `${r.k} ${r.keys.join()}`));
await shot('typed-sidebar-hidden-1440');
for (let n = l.rows.findIndex((r) => r.label === 'Show the sidebar'); n > 0; n--) await press('ArrowDown');
await press('Enter');
check('Enter on it shows the sidebar again, as Ctrl+B does', await until(() => js('!slk.sidebarClosed()'), 1500) && await isClosed());
// The page keeps a hidden sidebar: a run that failed above leaves it
// shown for what follows.
await page.asReader('(slk.sidebarClosed() && slk.toggleSidebar(), true)');
const inActivity = await js("(() => { const real = slk.viewKey; slk.viewKey = () => 'activity T1  '; try { return slk.runnable().at(-1).rows.map((r) => r.label); } finally { slk.viewKey = real; } })()");
check('while slk shows Activity the row for Ctrl+A is Leave Activity', inActivity.includes('Leave Activity') && !inActivity.includes('Open Activity'), inActivity);
// The words go by the selected message: one with a part that is shut,
// then the same one with it open.
const fold = await js(`(() => {
  const a = slk.actions.find((x) => x.name === 'fold');
  const el = document.createElement('article');
  el.innerHTML = '<div class="att folds shut"></div>';
  const real = slk.target.message;
  slk.target.message = () => ({ el });
  try {
    const shut = [a.label, a.hint, a.inActions?.() ?? null];
    el.firstChild.classList.remove('shut');
    return [...shut, a.hint, a.inActions?.() ?? null];
  } finally { slk.target.message = real; }
})()`);
check('the row for z is its key line hint and "folded parts": Expand folded parts for a message with a part that is shut, Collapse folded parts once it is open',
  JSON.stringify(fold) === JSON.stringify(['Expand or collapse folded parts', 'Expand', 'Expand folded parts', 'Collapse', 'Collapse folded parts']), fold);
await stand('thread', { name: 'following' });
await openList();
l = await list();
check('a session that asks nothing and runs nothing in the background: no Allow, no Deny and no row for background work', names(l).includes('Claude Code') && !l.rows.some((r) => /: (Allow|Deny|(Show|Fold) background work)$/.test(r.k)), l.rows.filter((r) => r.k.startsWith('Claude Code')));
await press('Escape');

// ---------- what the session runs in the background ----------
const workOpen = () => js("!!document.querySelector('#session details.sp-workfold')?.open");
await stand('thread', { name: 'work-some' });
await openList();
await page.type('background');
await sleep(150);
l = await list();
check('a session that runs several things in the background: typed "background", the first row is Show background work of the Claude Code panel, with its key r', l.rows[0]?.k === 'Claude Code: Show background work' && l.rows[0].keys.join() === 'r' && l.rows[0].at && !(await workOpen()), l.rows);
await press('Enter');
check('Enter on it moves the keyboard into the panel, as l does, and opens the list of what runs there, as r does', await until(workOpen, 1500) && await isClosed() && await js('slk.session.active()'), { open: await workOpen(), at: await at() });
await sleep(300);
l = await typed('background');
check('with that list open and in view, the row says what r does now: Fold background work', l.rows[0]?.k === 'Claude Code: Fold background work', l.rows);
await press('Escape');
await stand('session', { name: 'work-onelongended' });
await until(() => js("!!document.querySelector('#session details.sp-workend[data-cut]')"), 1500);
await openList();
await page.type('background end');
await sleep(150);
l = await list();
check('a background end whose name is cut: the row for o names it (Open the background end)', l.rows.map((r) => r.k).join() === 'Claude Code: Open the background end' && l.rows[0].keys.join() === 'o', l.rows);
await press('Enter');
check('Enter on it opens the end to its name, as o does', await until(() => js("!!document.querySelector('#session details.sp-workend[data-cut]')?.open"), 1500) && await isClosed());

// ---------- the Slack view: other parts show ----------
await stand('thread', { view: 'slack' });
await openList();
l = await list();
check('the Slack view: the channel list, which shows there, has its rows, and the Claude Code panel, which does not, has none', names(l).includes('Channels') && names(l).includes('Sidebar') && !names(l).includes('Claude Code') && names(l).at(-1) === 'Everywhere', names(l));
console.log(`INFO Slack view, the keyboard in ${names(l)[0]}: ${counts(l)}`);
await shot('open-slack-1440');
if (SHOT) {
  await js(`(() => {
    const rows = document.querySelector('.palette-shade .jump-rows');
    rows.scrollTop = [...rows.querySelectorAll('.lab')].find((x) => x.textContent === 'Channels').offsetTop - rows.offsetTop;
  })()`);
  await sleep(150);
  await shot('scrolled-channels-1440');
}
await press('Escape');
const words = await partWords();
check('each part\'s rows are headed with the name the key line starts with while the keyboard is in that part (Sidebar, Channels, Thread)', sameNames(words) && words.length >= 3, words);

// ---------- Ctrl+B is named for the part it acts on ----------
// In the thread view Ctrl+B shows or hides the sidebar of threads; in
// the Slack view, the channel list. Each has its own name, in the list
// and in All keys, so the sidebar hidden there is not the same words.
const ctrlB = (l) => l.rows.filter((r) => r.keys.join() === 'Ctrl+B').map((r) => r.k);
const listHidden = () => js("frameEl.classList.contains('list-hidden')");
const twice = (l) => of(l, 'Everywhere').filter((x, i, all) => all.indexOf(x) !== i);
check('the Slack view: Ctrl+B acts on the channel list there, and its row names it: Hide the channel list', JSON.stringify(ctrlB(l)) === JSON.stringify(['Everywhere: Hide the channel list']), ctrlB(l));
l = await typed('sidebar');
check('typed "sidebar" there finds the sidebar\'s rows only (Narrow the sidebar, Widen the sidebar, and the rows of the part named Sidebar), none of Ctrl+B\'s', l.rows.length > 2 && !ctrlB(l).length && l.rows.every((r) => r.k.startsWith('Sidebar: ') || / the sidebar$/.test(r.label)), l.rows.map((r) => `${r.k} ${r.keys.join()}`));
l = await typed('list');
check('typed "list" finds Ctrl+B\'s row', JSON.stringify(ctrlB(l)) === JSON.stringify(['Everywhere: Hide the channel list']), l.rows.map((r) => `${r.k} ${r.keys.join()}`));
await press('Escape');
await press('?');
await until(() => js("slk.top()?.name === 'all-keys'"));
const sheetB = await js("[...document.querySelectorAll('.allkeys .row')].map((r) => r.textContent.replace(/\\s+/g, ' ').trim()).filter((t) => t.startsWith('Ctrl+B '))");
check('All keys there names the key for that part: Ctrl+B Show or hide the channel list', JSON.stringify(sheetB) === JSON.stringify(['Ctrl+B Show or hide the channel list']), sheetB);
await press('Escape');
// The sidebar hidden there, as the reader hides it without Ctrl+B:
// narrowed past its least width.
for (let i = 0; i < 10 && !(await js('slk.sidebarClosed()')); i++) {
  await page.key(',', { ctrl: true });
  await sleep(150);
}
await openList();
l = await list();
check('with the sidebar hidden there, Ctrl+.\'s Show the sidebar stands beside Ctrl+B\'s Hide the channel list, and no two rows of Everywhere have the same words',
  await js('slk.sidebarClosed()') && ['Everywhere: Show the sidebar Ctrl+.', 'Everywhere: Hide the channel list Ctrl+B'].every((x) => l.rows.some((r) => `${r.k} ${r.keys.join()}` === x)) && !twice(l).length,
  { closed: await js('slk.sidebarClosed()'), rows: l.rows.filter((r) => /sidebar|channel list/.test(r.label)).map((r) => `${r.k} ${r.keys.join()}`), twice: twice(l) });
await press('Escape');
await page.key('b', { ctrl: true });
const listHid = await until(listHidden, 1500);
// The two rows that show a hidden part, of what typed "show the" finds.
const shows = (l) => l.rows.filter((r) => /^Show the (sidebar|channel list)$/.test(r.label)).map((r) => `${r.k} ${r.keys.join()}`);
const onRow = async (label) => {
  for (let n = l.rows.findIndex((r) => r.label === label); n > 0; n--) await press('ArrowDown');
};
l = await typed('show the');
check('with the channel list hidden too (Ctrl+B) there are two rows to show them, each under its own name: Show the channel list (Ctrl+B) and Show the sidebar (Ctrl+.)',
  listHid && JSON.stringify(shows(l)) === JSON.stringify(['Everywhere: Show the channel list Ctrl+B', 'Everywhere: Show the sidebar Ctrl+.']), { listHid, rows: l.rows.map((r) => `${r.k} ${r.keys.join()}`) });
await shot('typed-both-hidden-1440');
await onRow('Show the sidebar');
await press('Enter');
check('Enter on Show the sidebar shows the sidebar and leaves the channel list hidden', await until(() => js('!slk.sidebarClosed()'), 1500) && await listHidden() && await isClosed(), { closed: await js('slk.sidebarClosed()'), listHidden: await listHidden() });
l = await typed('show the');
await onRow('Show the channel list');
await press('Enter');
check('... and Enter on Show the channel list, the one such row left, shows the channel list', JSON.stringify(shows(l)) === JSON.stringify(['Everywhere: Show the channel list Ctrl+B']) && await until(async () => !(await listHidden()), 1500), shows(l));
// The page keeps a hidden sidebar: a run that failed above leaves it
// shown for what follows.
if (await js('slk.sidebarClosed()')) await page.key('.', { ctrl: true });

// ---------- not in a field, not over a layer ----------
await stand();
await press('i');
const inBox = () => js("document.activeElement?.id === 'box'");
const boxHad = await inBox();
await page.key('k', { ctrl: true });
await sleep(200);
check('with the cursor in the reply box, Ctrl+K opens nothing and the box keeps the cursor', boxHad && await isClosed() && await inBox());
const endInBox = (await keyLine()).end;
check('... and the key line does not offer "Ctrl+K Actions" while the box has the cursor: "? All keys" ends it alone', JSON.stringify(endInBox) === JSON.stringify(['? All keys']), endInBox);
await shot('closed-in-box-1440');
await press('Escape');
const endOut = (await keyLine()).end;
check('with the cursor out of the box again, "Ctrl+K Actions" stands at the key line\'s right before "? All keys"', !(await inBox()) && JSON.stringify(endOut) === JSON.stringify(END), endOut);
// On an edit's Save no page key acts (page.js): Ctrl+K neither, so the
// line does not offer it there.
await stand('thread', { own: true });
await press('E');
await until(() => js("!!document.querySelector('.editor textarea')"), 1500);
await press('Tab');
const onSave = await js("document.activeElement?.matches('.editor .save')");
await page.key('k', { ctrl: true });
await sleep(200);
const endOnSave = (await keyLine()).end;
check('on an edit\'s Save, Ctrl+K opens nothing and the key line does not offer "Ctrl+K Actions": "? All keys" ends it alone', onSave && await isClosed() && JSON.stringify(endOnSave) === JSON.stringify(['? All keys']), { onSave, endOnSave });
await press('Escape');
const endAfterEdit = (await keyLine()).end;
check('... and with the edit cancelled the line offers it again', !(await js("!!document.querySelector('.editor')")) && JSON.stringify(endAfterEdit) === JSON.stringify(END), endAfterEdit);
// slk was updated under the page (stream.js): the notice's one button,
// Reload page, is a row while the notice has something to say.
await stand();
l = await typed('reload the page');
const reloadBefore = l.rows.map((r) => r.k).includes('Everywhere: Reload the page');
await press('Escape');
s.build = 'another-build';
s.push('outcomes');
const noticed = await until(() => js("document.getElementById('page-updated')?.hidden === false"), 3000);
l = await typed('reload the page');
check('once slk names another build than the page\'s, Reload the page is a row of Everywhere, and no row before that', noticed && !reloadBefore && l.rows[0]?.k === 'Everywhere: Reload the page', { noticed, reloadBefore, rows: l.rows.map((r) => r.k) });
await js('(window.loadedBefore = true)');
await press('Enter');
check('Enter on it loads the page anew, as the notice\'s button does', await until(() => js("typeof slk !== 'undefined' && window.loadedBefore === undefined && document.readyState === 'complete'"), 4000));
await stand();
await press('?');
await until(() => js("slk.top()?.name === 'all-keys'"));
await page.key('k', { ctrl: true });
await sleep(200);
check('with a layer open (All keys), Ctrl+K opens nothing: every key is the layer\'s (the one part of the rule not built: docs/fork.md)', await js("slk.top()?.name === 'all-keys'") && await js("document.querySelector('.palette-shade').hidden"));
const endOverLayer = (await keyLine()).end;
check('... and the key line does not offer "Ctrl+K Actions" over a layer, where the key does nothing: "? All keys" ends it alone, until the layer closes (the rows of the closed line, below)', JSON.stringify(endOverLayer) === JSON.stringify(['? All keys']), endOverLayer);
const listed = await js("[...document.querySelectorAll('.allkeys .row')].filter((r) => r.textContent.includes('Actions')).map((r) => r.textContent.trim())");
check('All keys lists Ctrl+K, in the list\'s own words for it (Open Actions)', listed.length === 1 && listed[0].replace(/\s+/g, ' ') === 'Ctrl+K Open Actions', listed);
const sameWords = await js("[...document.querySelectorAll('.allkeys .row')].map((r) => r.textContent.replace(/\\s+/g, ' ').trim())");
check('All keys names a key in the words the list of actions has for it: m Set a mark…, Ctrl+, Narrow the sidebar, Ctrl+S Set status and presence…, r React…, M More for this message…',
  ['m Set a mark…', 'Ctrl+, Narrow the sidebar', 'Ctrl+. Widen the sidebar', 'Ctrl+S Set status and presence…', 'r React…', 'M More for this message…'].every((x) => sameWords.includes(x)), sameWords);
check('... and a key that goes between two states in words for the key, not for now: Ctrl+B Show or hide the sidebar, Ctrl+A Open or leave Activity, z Expand or collapse folded parts, Ctrl+E Switch look',
  ['Ctrl+B Show or hide the sidebar', 'Ctrl+A Open or leave Activity', 'z Expand or collapse folded parts', 'Ctrl+E Switch look'].every((x) => sameWords.includes(x)), sameWords);
// A key with two things to do has one line, "A or B", and the list's
// name for it now is not put before that line.
const lines = await js("[...document.querySelectorAll('.allkeys .row .what')].map((w) => w.textContent)");
const joined = lines.filter((w) => {
  const words = w.toLowerCase().split(/[\s,]+/).map((x) => x.replace(/…$/, ''));
  return words.slice(1).includes(words[0]) || /, or /.test(w);
});
check(`no line of All keys repeats its first word or has ", " before "or" (${lines.length} lines)`, lines.length > 100 && !joined.length, joined);
check('a key with two things to do has one line, "A or B", with "…" on what asks first: e Settle or un-settle, w Snooze… or wake, f Pin or unpin, s Show or hide the Claude Code session, ↵ Open a thread or fold a shelf or group, T Group a thread… or open a group\'s menu…, d Delete draft…; in the picker j k Move or scroll the preview, ↵ Pin and open, f Pin or unpin and stay; in the panel s only hides it (Hide the panel)',
  ['e Settle or un-settle', 'w Snooze… or wake', 'f Pin or unpin', 's Show or hide the Claude Code session', '↵ Open a thread or fold a shelf or group', "T Group a thread… or open a group's menu…", 'd Delete draft…', 'j k Move or scroll the preview', '↵ Pin and open', 'f Pin or unpin and stay', 's Hide the panel'].every((x) => sameWords.includes(x)),
  sameWords.filter((x) => /^(e|w|f|s|↵|T|d|j k) /.test(x)));
await shot('all-keys-1440');
if (SHOT) {
  for (const [name, words] of [['mark', 'm Set a mark…'], ['pinned', 'e Settle or un-settle'], ['widths', 'Ctrl+, Narrow the sidebar'], ['more', 'M More for this message…']]) {
    await js(`[...document.querySelectorAll('.allkeys .row')].find((r) => r.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(words)}).scrollIntoView({ block: 'center' })`);
    await sleep(150);
    await shot(`all-keys-${name}-1440`);
  }
}
await press('Escape');
// Closed, "Ctrl+K Actions" and "? All keys" end the key line in every
// part, at both widths, and the part's own hints give way to them from
// the last one backward, each whole: what shows is the start of what a
// line with room for all of them shows.
const closedLine = async (place, width) => {
  await page.size(3000, 900);
  await stand(place);
  const all = (await keyLine()).hints;
  await page.size(width, 900);
  await stand(place);
  const ln = await keyLine();
  return { ...ln, all, gaveWay: all.length - ln.hints.length, start: JSON.stringify(ln.hints) === JSON.stringify(all.slice(0, ln.hints.length)) };
};
const fixedEnd = (c) => JSON.stringify(c.end) === JSON.stringify(END) && !c.cut.length && c.hints.length > 0 && c.start;
let c = await closedLine('thread', 1440);
check('1440, a message selected in the thread: the two end the line, and the thread\'s hints give way to them from the last backward, each whole', fixedEnd(c) && c.gaveWay > 0, c);
await shot('closed-thread-1440');
c = await closedLine('thread', 520);
check('520, a message selected in the thread: the line has no room for its first hint beside "Ctrl+K Actions", so the hint is whole and "? All keys" ends the line alone', JSON.stringify(c.end) === JSON.stringify(['? All keys']) && !c.cut.length && c.hints.length > 0 && c.start, c);
c = await closedLine('pinned', 1440);
check('1440, the keyboard in the sidebar: the two end the line, and no hint is cut', fixedEnd(c), c);
await shot('closed-sidebar-1440');
await page.click('#keyline-right button:nth-last-of-type(2)');
check('a click on "Ctrl+K Actions" with no field and no layer opens it', await until(() => js("slk.top()?.name === 'palette'"), 1500), await list());
await press('Escape');
for (const place of ['thread', 'pinned', 'session']) {
  c = await closedLine(place, 760);
  const name = place === 'pinned' ? 'sidebar' : place === 'session' ? 'Claude Code panel' : place;
  check(`760, the keyboard in the ${name}: the two end the line, and its hints give way to them from the last backward, each whole`, fixedEnd(c) && c.gaveWay > 0, c);
  await shot(`closed-${place === 'pinned' ? 'sidebar' : place}-760`);
}
await page.size(1440, 900);

// ---------- a question's Enter waits until the question has been looked at ----------
// A row that asks first opens its question with the cursor on the answer
// that acts (Delete). Enter pressed twice, the second as the question
// opens (unseen: the harness does not wait as a reader looks), answers
// nothing: the question stays and a note says to press again. After the
// list's Enter the note is the list's, which holds every Enter that
// follows a row's (below: Enter pressed twice acts once), or the
// question's own when the second Enter came later than that.
const asks = () => js('!!slk.ask.current()');
const notes = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title)");
const deleted = () => s.posts.slice(from).filter((p) => p.type === 'delete').length;
const LOOK = 'The question just opened. Look, then press again.';
for (const [how, open, says] of [
  ['Ctrl+K, "delete message", Enter', async () => {
    l = await typed('delete message');
    await press('Enter');
    return l.rows[0]?.k === 'Thread: Delete message…';
  }, ['“Delete message…” just ran. Look, then press Enter again.', LOOK]],
  ['D on the reader\'s own message', async () => {
    await press('D');
    return true;
  }, [LOOK]],
]) {
  await stand('thread', { own: true });
  from = s.posts.length;
  const listed = await open();
  await page.key('Enter', { unseen: true });
  await sleep(250);
  const fast = { listed, asks: await asks(), deleted: deleted(), notes: await notes() };
  check(`${how}, then Enter again at once: the question opens and the second Enter deletes nothing; the question stays, and a note says to look and press again`,
    fast.listed && fast.asks && !fast.deleted && fast.notes.some((n) => says.includes(n)), fast);
  const on = fast.asks ? await js('document.activeElement.textContent.trim()') : '';
  await press('Enter'); // as a reader: once the page would take it (lib.mjs, key)
  await until(() => deleted() > 0, 1500);
  check('... and Enter once the question has been still for the still time deletes the message, once', /^Delete/.test(on) && deleted() === 1 && !(await asks()), { on, deleted: deleted(), asks: await asks() });
}

// ---------- a row runs only on what it was drawn for ----------
// The sidebar's rows, with the keyboard outside it, are for the row the
// keyboard would land on. slk draws the sidebar anew under the open
// list, with another thread on that row: the row drawn for the first
// thread runs nothing on the second, and the keyboard stays.
const offered = /is no longer offered there\. Open Actions again\.$/;
await stand();
from = s.posts.length;
const groupSame = () => js("slk.runnable().find((p) => p.place === 'pinned')?.rows.find((r) => r.label === 'Group…')?.same || ''");
const sameWas = await groupSame();
l = await typed('group');
state.sideMoved = true;
s.push('pinned');
await until(() => js(`!!document.querySelector('#pinned .pn-row[data-key=${JSON.stringify(OTHER)}]')`));
await looked(`#pinned .pn-row[data-key=${JSON.stringify(OTHER)}]`);
await press('Enter');
await sleep(300);
const sameNow = await groupSame();
let ran = { rows: l.rows.map((r) => r.k), sameWas, sameNow, closed: await isClosed(), top: await js("slk.top()?.name || ''"), at: await at(), notes: await notes(), held: await page.banner(), posts: s.posts.slice(from) };
check('the Sidebar\'s Group… drawn for one thread, and the sidebar\'s row now another thread\'s: Enter opens no group menu, the keyboard stays in the thread, and a note says the row is no longer offered there',
  ran.rows.join() === 'Sidebar: Group…' && sameWas === `group ${OPEN}` && sameNow === `group ${OTHER}` && ran.closed && !ran.top && ran.at === 'thread' && ran.notes.some((n) => offered.test(n)) && !ran.posts.length, ran);
if (ran.held) await page.endHold();
if (ran.top) await press('Escape');
// Allow answers the question it was drawn beside: the session asks for
// something else under the open list, and Enter answers nothing.
await stand();
from = s.posts.length;
l = await typed('allow');
state.request = 'perm_another';
s.push('session');
await until(() => js("document.querySelector('#session [data-request]')?.dataset.request === 'perm_another'"));
await looked('#session .sp-ask [data-allow="true"]');
await press('Enter');
await sleep(300);
ran = { rows: l.rows.map((r) => r.k), closed: await isClosed(), at: await at(), notes: await notes(), held: await page.banner(), posts: s.posts.slice(from) };
check('Allow drawn for one request, and the session asks for another under the open list: Enter answers nothing (no answer-session), the keyboard stays in the thread, and the note says so',
  ran.rows.join() === 'Claude Code: Allow' && ran.closed && ran.at === 'thread' && ran.notes.some((n) => offered.test(n)) && !ran.posts.length, ran);
if (ran.held) await page.endHold();

// ---------- Enter pressed twice acts once ----------
// What a row opens takes Enter too: a message box sends the draft that
// waited in it, a menu chooses its first row, the emoji picker reacts,
// the picker of New thread pins. An Enter within the still time (400 ms)
// of the one that ran the row does nothing there, and a note says to
// press again; one after it is taken. Each Enter has a time of its own
// on the page's clock (lib.mjs, key's at): the second is 120 ms, 390 ms
// and 450 ms after the first whatever the machine's load.
await stand();
await page.timedPresses();
const DRAFT = 'a draft that waits';
const again = (label) => `“${label}” just ran. Look, then press Enter again.`;
// hear keeps every note the page shows from now on (the line shows a
// note said twice once).
const hear = () => js("(() => { window.__said = []; const own = slk.toast; slk.toast = function (t, k) { window.__said.push(String(t)); return own.call(this, t, k); }; })()");
// drafted leaves DRAFT in a message box: the thread's, which i gives
// the cursor to, or the one clicked.
const drafted = async (box) => {
  if (box) await page.click(box);
  else await press('i');
  await page.type(DRAFT);
  await press('Escape');
};
const boxHas = (sel) => `document.activeElement === document.querySelector(${JSON.stringify(sel)}) && document.activeElement.value === ${JSON.stringify(DRAFT)}`;
// Each: the text typed, the row it finds first, what the row opens (an
// expression of the page's that holds while it is open and ready for
// Enter), the requests Enter sends there, and what that does.
const TWICE = [
  { text: 'reply', row: 'Thread: Reply', before: () => drafted(), open: boxHas('#box'), sends: ['reply'], does: 'sends the draft that waited in the reply box', shot: 'enter-twice-1440' },
  { text: 'react', row: 'Thread: React…', open: "slk.top()?.name === 'react' && slk.rows.lists.find((l) => l.name === 'emoji').key() === '+1'", sends: ['react'], does: 'reacts with the first emoji' },
  { text: 'set status', row: 'Everywhere: Set status and presence…', open: "slk.top()?.name === 'presence' && !!slk.rows.lists.find((l) => l.name === 'presence').key()", sends: ['presence'], does: "chooses the status menu's first row" },
  { text: 'snooze', row: 'Thread: Snooze…', open: "slk.top()?.name === 'pinned-snooze'", sends: ['snooze-thread'], does: 'snoozes the thread for the first time offered' },
  // In the Slack view with a conversation beside the thread: its Write,
  // and the picker of New thread, whose Enter pins the thread under
  // the cursor.
  { text: 'write', row: '#kiosk-app: Write', at: { view: 'slack', conversation: true }, before: () => drafted('#col-chan textarea'), open: boxHas('#col-chan textarea'), sends: ['send'], does: "sends the draft that waited in the conversation's box" },
  { text: 'start a new thread', row: 'Everywhere: Start a new thread…', at: { view: 'slack', conversation: true }, open: "frameEl.dataset.view === 'pick' && slk.col === channel && !!channel.querySelector('.msg.sel')", sends: ['pin-thread'], does: 'pins the thread under the cursor' },
];
for (const c of TWICE) {
  await stand('thread', { ...c.at, anew: true });
  await c.before?.();
  await hear();
  l = await typed(c.text);
  from = s.posts.length;
  const sent = () => s.posts.slice(from).filter((p) => c.sends.includes(p.type)).length;
  const label = c.row.slice(c.row.indexOf(': ') + 2);
  const t0 = (await js('performance.now()')) + 50;
  await page.key('Enter', { at: t0 });
  const out = { row: l?.rows[0]?.k, opened: await until(() => js(c.open), 2500), early: [] };
  for (const gap of [120, 390]) {
    await page.key('Enter', { at: t0 + gap, unseen: true });
    await sleep(200);
    out.early.push({ gap, sent: sent(), notes: (await js('window.__said')).filter((n) => n === again(label)).length, open: await js(c.open) });
  }
  check(`${c.row}, then Enter again 120 ms and 390 ms after the Enter that ran it: neither ${c.does} (nothing is sent), what the row opened stays as it was, and each time a note says “${label}” just ran, look, then press Enter again`,
    out.row === c.row && out.opened && out.early.every((e, i) => !e.sent && e.open && e.notes === i + 1), out);
  if (c.shot && out.early.at(-1).notes) await shot(c.shot);
  await page.key('Enter', { at: t0 + 450, unseen: true });
  const taken = await until(() => sent() === 1, 2500);
  await sleep(150);
  check(`... and Enter 450 ms after it is taken: it ${c.does}, once`, taken && sent() === 1, { sent: s.posts.slice(from).map((p) => p.type), notes: await js('window.__said') });
  if (await js('!!slk.top()')) await press('Escape');
}
// With Enter set to start a new line (Settings' "When writing a message,
// Enter"; enterkey.js) ⌘ Enter sends from a message box, and the note
// about one pressed too early names that key.
{
  const setEnter = async (v) => {
    if (v === 'send') delete s.settings['page.compose_enter'];
    else s.settings['page.compose_enter'] = v;
    await js('slk.settings.refresh()');
    await until(() => js(`document.documentElement.dataset.composeEnter === '${v}'`));
  };
  await setEnter('newline');
  await stand('thread', { anew: true });
  await drafted();
  await hear();
  l = await typed('reply');
  from = s.posts.length;
  const sent = () => s.posts.slice(from).filter((p) => p.type === 'reply').length;
  const t0 = (await js('performance.now()')) + 50;
  await page.key('Enter', { at: t0 });
  const out = { row: l?.rows[0]?.k, opened: await until(() => js(boxHas('#box')), 2500) };
  await page.key('Enter', { at: t0 + 120, meta: true, unseen: true });
  await sleep(200);
  Object.assign(out, { sent: sent(), said: (await js('window.__said')).filter((n) => / just ran\. /.test(n)), open: await js(boxHas('#box')) });
  await page.key('Enter', { at: t0 + 450, meta: true, unseen: true });
  const taken = await until(() => sent() === 1, 2500);
  await sleep(150);
  check('with Enter set to start a new line: Thread: Reply, then ⌘ Enter 120 ms after the Enter that ran it sends nothing, the draft stays in the reply box, and the note says “Reply” just ran, look, then press ⌘+Enter again, the key that sends there; ⌘ Enter 450 ms after it sends the draft, once',
    out.row === 'Thread: Reply' && out.opened && !out.sent && out.open && JSON.stringify(out.said) === JSON.stringify(['“Reply” just ran. Look, then press ⌘+Enter again.']) && taken && sent() === 1, { out, taken, sent: sent() });
  await setEnter('send');
}

// ---------- a row run by a click leaves the keyboard where Enter does ----------
// The sidebar and the Claude Code panel give the keyboard up at a click
// elsewhere on the page: a click on a row of the list is none.
await stand('thread', { anew: true });
l = await typed('group');
await page.click('.palette-shade .jump-row');
await until(() => js("slk.top()?.name === 'pinned-groups'"), 1500);
let clicked = { row: l?.rows[0]?.k, top: await js("slk.top()?.name || ''"), at: await at(), side: await js('slk.pinnedList.active()') };
if (clicked.top) await press('Escape');
clicked.after = await at();
check('the Sidebar\'s Group…, run by a click on its row: the group menu opens and the keyboard is in the sidebar, as when Enter runs it, and stays there when Esc closes the menu',
  clicked.row === 'Sidebar: Group…' && clicked.top === 'pinned-groups' && clicked.at === 'pinned' && clicked.side && clicked.after === 'pinned', clicked);
await stand('thread', { anew: true });
from = s.posts.length;
l = await typed('allow');
await page.click('.palette-shade .jump-row');
await until(() => s.posts.slice(from).some((p) => p.type === 'answer-session'), 1500);
clicked = { row: l?.rows[0]?.k, posts: s.posts.slice(from).map((p) => [p.type, p.allow]), at: await at(), panel: await js('slk.session.active()') };
check('the Claude Code panel\'s Allow, run by a click on its row: the request is allowed and the keyboard is in the panel, as when Enter runs it',
  clicked.row === 'Claude Code: Allow' && JSON.stringify(clicked.posts) === JSON.stringify([['answer-session', true]]) && clicked.at === 'session' && clicked.panel, clicked);

// ---------- the channel list's Open before its keyboard was ever on a row ----------
// The channel list's rows are for the row its keyboard would land on,
// the open conversation's: Open runs on it the first time too.
await stand('thread', { view: 'slack', anew: true });
from = s.posts.length;
l = await typed('channels open');
const landsOn = await js("document.querySelector('#list .lrow[aria-current]')?.dataset.id || ''");
await press('Enter');
await until(() => s.posts.slice(from).some((p) => p.type === 'open-conversation'), 1500);
const firstOpen = { row: l?.rows[0]?.k, landsOn, held: await page.banner(), posts: s.posts.slice(from).map((p) => [p.type, p.channel]), at: await at(), notes: await notes() };
check('Channels: Open, run before the channel list\'s keyboard was ever on a row: it opens the conversation the keyboard lands on (the open one), the keyboard is in the channel list, and no note says the row is no longer offered',
  firstOpen.row === 'Channels: Open' && !!landsOn && JSON.stringify(firstOpen.posts) === JSON.stringify([['open-conversation', landsOn]]) && firstOpen.at === 'list' && !firstOpen.notes.some((n) => offered.test(n)), firstOpen);

// ---------- Ctrl+K with Caps Lock on ----------
// The letter comes as "K" then, with no Shift: sent as the keyboard
// sends it, it opens the list and closes it, as Ctrl+K does.
const capsK = async () => {
  const k = { key: 'K', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2 };
  await page.seen();
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...k });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
  await page.ended();
};
await stand('thread', { anew: true });
await capsK();
const capsOpened = await until(() => js("slk.top()?.name === 'palette'"), 1500);
await capsK();
const capsClosed = await until(isClosed, 1500);
check('Ctrl+K with Caps Lock on (the key comes as "K") opens the list of actions, and pressed again closes it', capsOpened && capsClosed, { capsOpened, capsClosed });
if (!capsClosed) await press('Escape');

// ---------- opened from a part with a mode of its own ----------
// The channel list and the New thread picker name their own keys on the
// key line. With the list of actions open over them the line is the
// list's: none of their hints, which a click would run under it.
const ACTIONS_LINE = ['↑↓ Move', '↵ Run', 'Esc Close'];
await stand();
await press('n');
const picking = await until(() => js("frameEl.dataset.view === 'pick'"), 1500);
let partLine = await keyLine();
const pickOpened = await openList();
ln = await keyLine();
check('opened over the New thread picker: the key line names the list of actions\' keys only, none of the picker\'s',
  picking && pickOpened && partLine.part !== 'Actions' && ln.part === 'Actions' && JSON.stringify(ln.hints) === JSON.stringify(ACTIONS_LINE) && !ln.end.length, { picking, pickOpened, partLine, ln });
await press('Escape');
await press('Escape');
await stand('thread', { view: 'slack' });
await page.asReader("slk.columns.go('list')");
await press('j');
const listRow = await js("(() => { const r = document.querySelector('#list .lrow.kb'); return r && !r.hasAttribute('aria-current') ? r.querySelector('.nm').textContent : ''; })()");
partLine = await keyLine();
await openList();
l = await list();
ln = await keyLine();
check('opened with the keyboard in the channel list: the key line names the list of actions\' keys only (Move, Run, Close), none of the channel list\'s',
  partLine.part === 'Channels' && ln.part === 'Actions' && JSON.stringify(ln.hints) === JSON.stringify(ACTIONS_LINE) && !ln.end.length, { partLine, ln });
check('the channel list\'s rows act on the conversation its keyboard is on, and its heading names it ("Channels · " and the conversation), as the Sidebar\'s names its thread',
  !!listRow && names(l)[0] === `Channels · ${listRow}` && l.rows[0].k === `Channels · ${listRow}: Open`, { listRow, names: names(l), first: l.rows[0]?.k });
await shot('open-channels-1440');
// Ctrl+B's row does all the key does there: the list hides and the
// keyboard leaves it.
await page.type('hide the channel list');
await sleep(150);
l = await list();
await press('Enter');
await until(listHidden, 1500);
const leftList = { rows: l.rows.map((r) => r.k), hidden: await listHidden(), keys: await js("frameEl.classList.contains('list-keys')"), at: await at() };
check('Hide the channel list, run from inside the channel list, hides it and moves the keyboard out of it, as Ctrl+B does there',
  leftList.rows[0] === 'Everywhere: Hide the channel list' && leftList.hidden && !leftList.keys && leftList.at !== 'list', leftList);
if (await listHidden()) await page.key('b', { ctrl: true });

// ---------- a row shows a key only where the key runs it ----------
// The sidebar and the Claude Code panel take the plain keys ahead of
// the page: a row of Everywhere shows its key there only when the part
// leaves that key to the page (n in the sidebar; in the panel n is Deny).
const everyKey = (l, label) => l.rows.find((r) => r.k === `Everywhere: ${label}`)?.keys.join() ?? null;
const keysIn = async (place) => {
  await stand(place);
  await openList();
  const l = await list();
  await press('Escape');
  return { unread: everyKey(l, 'Go to next unread conversation'), newThread: everyKey(l, 'Start a new thread…'), widen: everyKey(l, 'Widen the sidebar'), deny: l.rows.find((r) => r.label === 'Deny')?.keys.join() ?? null };
};
const keysShown = { thread: await keysIn('thread'), pinned: await keysIn('pinned'), session: await keysIn('session') };
check('Go to next unread conversation shows a in the thread and no key in the sidebar or the panel, where a does not run it; Start a new thread… shows n in the thread and the sidebar and none in the panel, where n is Deny; a key with Ctrl shows everywhere',
  JSON.stringify(keysShown) === JSON.stringify({
    thread: { unread: 'a', newThread: 'n', widen: 'Ctrl+.', deny: 'n' },
    pinned: { unread: '', newThread: 'n', widen: 'Ctrl+.', deny: 'n' },
    session: { unread: '', newThread: '', widen: 'Ctrl+.', deny: 'n' },
  }), keysShown);

// ---------- what a focused button alone offers is left out ----------
// b puts the cursor on a message's button, and the key line offers
// Press for it. The list of actions takes the cursor, so Press could
// not run from it: it lists the page's rows, and no Press.
await stand('thread', { buttons: true });
await press('b');
const onButton = await js("!!document.activeElement?.matches('button.press')");
await openList();
l = await list();
check('with the cursor on a message\'s button (b), the list of actions has no Press row: it lists the thread\'s rows as it does with no button focused',
  onButton && !l.rows.some((r) => r.label === 'Press') && of(l, 'Thread').includes('Settle') && of(l, 'Thread').includes('Respond'), { onButton, press: l.rows.filter((r) => r.label === 'Press').map((r) => r.k), thread: of(l, 'Thread') });
await press('Escape');

// ---------- a form that waits ----------
// An app's form that came after the reader went on waits for Ctrl+O
// (forms.js). While one waits, the key is a row.
const formRow = await js("(() => { const a = slk.actions.find((x) => x.name === 'form-waiting'); const real = a.applies; a.applies = () => true; try { return slk.runnable().filter((p) => p.rows.some((r) => r.label === 'Open the form')).map((p) => `${p.name}: Open the form ${p.rows.find((r) => r.label === 'Open the form').keys.join()}`); } finally { a.applies = real; } })()");
const noFormRow = await js("slk.runnable().some((p) => p.rows.some((r) => r.label === 'Open the form'))");
check('while a form waits, Open the form is a row of Everywhere with its key Ctrl+O; with none waiting there is no such row', JSON.stringify(formRow) === JSON.stringify(['Everywhere: Open the form Ctrl+O']) && !noFormRow, { formRow, noFormRow });

// ---------- the page moved under it ----------
// The row he chose was Settle of the thread shown then. The list runs a
// row only where it is still offered for the same thing (palette.js,
// run), so his Enter settles neither thread and a note says the row is
// no longer offered. Nothing is held, and his next key acts.
await stand();
await openList();
await page.type('settle');
await sleep(150);
from = s.posts.length;
state.moved = true;
s.push('thread');
await until(() => js(`document.querySelector('#thread > .msgs')?.dataset.thread === ${JSON.stringify(OTHER)}`));
await sleep(100);
await press('Enter');
await sleep(300);
const movedUnder = { closed: await isClosed(), notes: await notes(), posts: s.posts.slice(from).map((p) => [p.type, p.thread || '']) };
await press('j');
await sleep(150);
movedUnder.selected = await js("slk.selected?.()?.id || ''");
console.log('INFO slk showing another thread under the open list, Enter: ' + JSON.stringify(movedUnder));
check('slk showing another thread under the open list: his Enter settles neither thread, the list closes and a note says the row is no longer offered there; nothing is held, and his next key j selects a message of the thread shown',
  movedUnder.closed && !movedUnder.posts.length && movedUnder.notes.some((n) => offered.test(n)) && !!movedUnder.selected, movedUnder);
// slk shows the first thread again, so the page opened anew is where it
// was left.
state.moved = false;
s.push('thread');
await until(() => js(`document.querySelector('#thread > .msgs')?.dataset.thread === ${JSON.stringify(OPEN)}`));
await sleep(100);
await press('Escape');

// ---------- the same states in a narrow window ----------
await page.size(760, 900);
for (const place of ['thread', 'pinned', 'session']) {
  await stand(place);
  await openList();
  await list();
  sh = await shape();
  check(`760, the keyboard in the ${place === 'pinned' ? 'sidebar' : place === 'session' ? 'Claude Code panel' : place}: the last row in view shows about half`, half(sh), sh);
  await shot(`open-${place === 'pinned' ? 'sidebar' : place}-760`);
  if (place !== 'thread') continue;
  await page.type('se');
  await sleep(150);
  await shot('typed-760');
  await page.type('zzz');
  await sleep(150);
  await shot('no-match-760');
}
await stand();
await openList();
await page.type('allow');
await sleep(150);
await shot('other-part-chosen-760');
await press('Enter');
await until(async () => !waits(await answered()), 8000);
await sleep(200);
await shot('other-part-ran-760');
await page.size(1440, 900);
labelRule();
if (process.env.PALETTE_SHOTS_ONLY) await done();

// ---------- every listed row runs ----------
// Each row of the list, in the thread view with the keyboard in the
// thread, is run on a page opened anew: typed by its label, chosen with
// ↓, run with Enter. It must leave something to see that the same page
// with the keyboard moved to the row's part, and nothing run, does not
// have: a request to slk, a layer, the cursor, the view, a note. The
// page keeps the reader's choices in cookies (the widths, a hidden
// sidebar) and slk keeps the look and the theme as settings (the stub's,
// lib.mjs), so each row starts from none: what one row changed would
// else read as something every later row left.
const settingsAtStart = { ...s.settings };
const fresh = async () => {
  await page.cdp('Network.clearBrowserCookies');
  for (const key of Object.keys(s.settings)) delete s.settings[key];
  Object.assign(s.settings, settingsAtStart);
};
// BEFORE is what a row needs done first to have something to do.
const BEFORE = { 'Everywhere: Reset the widths': () => page.key(',', { ctrl: true }) };
const SIG = `(() => {
  const a = document.activeElement;
  const p = slk.columns.at();
  const vis = (el) => !!el.getClientRects().length;
  const root = document.documentElement;
  return JSON.stringify({
    layers: slk.layers.filter((x) => x.open()).map((x) => x.name),
    cursor: a === document.body ? '' : a.tagName + '#' + a.id + '.' + a.className,
    at: typeof p === 'string' ? p : p.id,
    frame: frameEl.className + ' ' + JSON.stringify({ ...frameEl.dataset }) + ' ' + frameEl.style.cssText,
    root: root.className + ' ' + JSON.stringify({ ...root.dataset }) + ' ' + root.style.cssText,
    said: [...document.querySelectorAll('.toast, .note')].filter(vis).map((n) => n.textContent.trim()).filter(Boolean),
    folds: document.querySelectorAll('#session details[open]').length,
    shown: [...document.querySelectorAll('.pn-chunk, #list, #session, #pinned, #col-chan, #col-main, .cover')].map((e) => (vis(e) ? 1 : 0)).join(''),
    widths: ['pinned', 'session'].map((id) => document.getElementById(id).style.cssText),
  });
})()`;
await fresh();
await stand();
await openList();
const every = (await list()).rows;
await press('Escape');
const base = {};
for (const [part, place] of [['Thread', ''], ['Sidebar', 'pinned'], ['Claude Code', 'session']]) {
  await stand();
  if (place) await page.asReader(`slk.columns.go(${JSON.stringify(place)})`);
  await sleep(100);
  base[part] = await js(SIG);
}
base.Everywhere = base.Thread; // a row that is the same everywhere moves no keyboard
const dead = [];
const lost = [];
// PICKS is the layers that are a menu or a picker: a list to choose
// from before anything is done; a question (slk.ask) asks for one more
// answer too, and so does the rule dialog, which folds nothing until
// its Save. left is what each row left on top.
const PICKS = ['more', 'react', 'forward', 'shortcuts', 'jump', 'new-message', 'presence', 'workspaces', 'commands', 'marks-list', 'pinned-snooze', 'pinned-row', 'pinned-sessions', 'pinned-groups', 'pinned-group', 'marks-wait', 'session-option', 'fold-rule', 'fold-list'];
// WAITS is the rows whose menu or question opens on slk's answer, which
// this check's stub does not give: what the message's previews are
// (more.mjs).
const WAITS = ['Thread: Remove a link preview…'];
// TILES is the rows whose list to choose from is the part of a panel
// that the row opens with the keyboard on it: Settings' themes. The
// panel is no menu, and "Open Settings", which opens it too, asks for
// no choice.
const TILES = { 'Everywhere: Choose a theme…': 'settings' };
const picks = () => js("(() => { const top = slk.top()?.name || ''; return slk.ask.current() ? 'a question' : frameEl.dataset.view === 'pick' ? 'the picker' : top; })()");
const left = [];
for (const row of every) {
  if (process.env.PALETTE_ONLY_THAT_ROW && row.k !== NO_RUN) continue;
  if (process.env.PALETTE_ONLY_ROW && row.k !== process.env.PALETTE_ONLY_ROW) continue;
  await fresh();
  await stand();
  const part = row.k.split(': ')[0];
  let was = base[part];
  if (BEFORE[row.k]) {
    await BEFORE[row.k]();
    await sleep(150);
    was = await js(SIG);
  }
  const sent = s.posts.length;
  const opened = await openList();
  await page.type(row.label);
  await sleep(120);
  const i = (await list())?.rows.findIndex((r) => r.k === row.k) ?? -1;
  if (i < 0) {
    lost.push(`${row.k}${opened ? '' : ' (the list did not open)'}`);
    continue;
  }
  for (let n = 0; n < i; n++) await press('ArrowDown');
  await press('Enter');
  const seen = await until(async () => s.posts.length > sent || await js(SIG) !== was, 2000);
  if (!seen) dead.push(row.k);
  const pick = async () => { const on = await picks(); return on === 'the picker' || on === 'a question' || PICKS.includes(on) || TILES[row.k] === on ? on : ''; };
  if (row.label.endsWith('…')) await until(pick, 1500);
  else await sleep(250);
  left.push([row.k, await pick()]);
  if (process.env.PALETTE_ONLY_ROW) console.log(`INFO ${row.k} left: ${await js(SIG)}; requests: ${JSON.stringify(s.posts.slice(sent).map((p) => p.type))}`);
}
check(`every listed row is found again by typing its label (${every.length} rows)`, !lost.length, lost);
check(`every listed row runs: each of the ${every.length} leaves something to see (a request to slk, a layer, the cursor, the view, a note)`, !dead.length, dead);
console.log(`INFO rows that asked for one more answer (a menu, a picker, a question): ${left.filter(([, on]) => on).map(([k, on]) => `${k} -> ${on}`).join('; ')}`);
check('every row that opened a menu, a picker, a question or the wait for a mark\'s letter ends in "…"', left.every(([k, on]) => !on || k.endsWith('…')), left.filter(([k, on]) => on && !k.endsWith('…')));
check('every row that ends in "…" opened a menu, a picker, a question or the wait for a mark\'s letter (Remove a link preview… opens on slk\'s answer, which the stub does not give)', left.every(([k, on]) => on || !k.endsWith('…') || WAITS.includes(k)) && left.some(([, on]) => on), left.filter(([k, on]) => !on && k.endsWith('…') && !WAITS.includes(k)));
await done();
