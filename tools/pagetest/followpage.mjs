// Following a pinned thread with Claude Code, in the t3 look (stage 2;
// docs/fork.md, "Follow with Claude Code, the page"), drawn from the
// parts slk renders (fixture/follow/<state>, written by internal/ui's
// TestFollowPageFixtures; the thread itself is threadstate's "quiet"):
// the header's control (Follow, the button that says [claude_code] is
// not set, or the session's chip), its word with its shape and colour in
// each of stage 2's four states, the row, sentence and line above the
// box of a session that waits for him, the one status a thread and its
// session show (pinned.UnitKind: either side's needing him first, in
// that side's words; Working while either side works; Done after a turn
// that ended unseen; the Slack thread's own otherwise; a parked thread
// as he parked it until either side asks), with the open thread's row
// in the slot it had when he opened it and the first message at one y
// in every state, the sessions line and its list, and the s key. The chip, the line's button and s on a running session
// show or hide the Claude Code panel (session.js, the page's own move:
// session.mjs checks the panel), and send slk nothing. Only his own key
// or click sends start-session, and the page sends the Target and
// nothing else. The pin's notice (its toast) is cut nowhere at every
// width, and the unpin's says that a running session still
// runs. Every state is shot at 1440, 1100 and 760. The slk
// look draws none of it. Run on lib.mjs's stub and headless Chrome;
// every name is invented.
//
//   node tools/pagetest/followpage.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('follow', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const [CH, TS] = OPEN.split('/');
const STATES = ['start', 'unset', 'following', 'working', 'asks', 'working-asks', 'waits-working', 'both-working', 'slack-working', 'both-ask', 'turn-seen', 'stopped', 'many'];
// ASKS is the states whose session asks him something.
const ASKS = new Set(['asks', 'working-asks', 'both-ask']);
const WIDTHS = [1440, 1100, 760];
// Every request also names the place counter it was sent at (place, the
// wire's), which is no part of its Target.
const TARGET = ['channel', 'id', 'message', 'place', 'team', 'thread', 'type'];

// With state.none no thread is open: he is in a Slack conversation, and
// the thread's parts are threadstate's "none".
const state = { name: 'start', outcomes: [], answer: {}, pinned: null, none: false };
const open = (n) => (state.none ? read('threadstate', 'none', `${n}.html`) : quiet(n));
const parts = {
  ...Object.fromEntries(['list', 'channel', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => open('head'),
  thread: () => open('thread'),
  box: () => open('box'),
  pinned: () => state.pinned ?? fx(state.name, 'pinned'),
  'thread-state': () => (state.none ? open('thread-state') : fx(state.name, 'thread-state')),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    const [st, why] = state.answer[b.type] || ['done', ''];
    state.outcomes.push([b.id, st, why]);
    s.push('outcomes');
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const show = async (name, pinned = null) => {
  state.name = name;
  state.pinned = pinned;
  state.none = false;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state');
  const ok = await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && document.querySelector('#head .ts-controls')?.dataset.for === ${JSON.stringify(OPEN)}
    && (document.querySelector('#pinned .pn')?.outerHTML.length > 0)`));
  // A thread slk put under his keys holds them (page.js): his Esc goes on.
  await page.endHold();
  await sleep(200);
  return ok;
};
// showNone has slk send state name's sidebar with no thread open, in the
// Slack view.
const showNone = async (name) => {
  state.name = name;
  state.pinned = null;
  state.none = true;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state');
  const want = fx(name, 'pinned');
  const ok = await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') !== ${JSON.stringify(OPEN)} && !document.querySelector('#pinned .pn-row[aria-current="true"]')
    && document.querySelectorAll('#pinned .pn-row').length === ${(want.match(/class="pn-row pn-stop"/g) || []).length}`));
  await page.endHold();
  await page.asReader("slk.pinned.view('slack')");
  await sleep(250);
  return ok;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
const sessionPosts = (from) => posted(from).filter((p) => p.type === 'start-session' || p.type === 'open-pinned-thread');
const view = async (v) => {
  await page.asReader(`slk.pinned.view(${JSON.stringify(v)})`);
  await sleep(150);
};
const inThread = async () => {
  await page.asReader('(slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await sleep(100);
};
const keyboardAt = () => js(`(() => { const a = document.activeElement; return { col: slk.col.id, sel: slk.selected()?.id || '', cursor: a === document.body ? 'body' : a.tagName + '#' + a.id, list: slk.list.active(), pinned: slk.pinnedList.active() ? slk.rows.lists.find((l) => l.name === 'pinned').key() : '', top: slk.top()?.name || '' }; })()`);
const size = async (w) => {
  await page.size(w, 900);
  await sleep(200);
};

// SEEN is an expression for the page: the text of el a reader sees, its
// text nodes that are drawn, one space apart.
const SEEN = `const seen = (el) => { if (!el || !el.getClientRects().length) return ''; const out = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.parentElement.getClientRects().length && getComputedStyle(n.parentElement).visibility !== 'hidden') out.push(n.data);
  return out.join(' ').replace(/\\s+/g, ' ').trim(); };
  const ink = (v) => { const p = document.createElement('i'); p.style.color = 'var(' + v + ')'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const tone = (el) => { const c = getComputedStyle(el).color; return c === ink('--pn-amber') ? 'amber' : c === ink('--blue') ? 'blue' : c === ink('--ink-muted') ? 'grey' : c; };
  // LINES is the lines the sentence takes: its words' own (a Range gives
  // a box a line, the element one box), and one more when it sits under
  // its label.
  const LINES = (p) => { const tx = p?.querySelector('.tx'); if (!tx) return 0; const r = document.createRange(); r.selectNodeContents(tx);
    const tops = new Set([...r.getClientRects()].map((b) => Math.round(b.top))); const w = p.querySelector('.w');
    if (w && tx.getBoundingClientRect().top >= w.getBoundingClientRect().bottom - 1) tops.add('under its label');
    return tops.size; };
  const BY = (row) => { const b = row.querySelector('.why .by'); return b ? b.textContent + (Number(getComputedStyle(b).fontWeight) >= 600 ? ' bold' : ' plain') : ''; };
  const box = (el) => { if (!el?.getClientRects().length) return null; const r = el.getBoundingClientRect(); return [Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10]; };`;
// drawn is what the page draws of the follow now.
const drawn = () => js(`(() => { ${SEEN}
  const ctl = document.querySelector('#head .ts-session > *');
  const word = ctl?.querySelector('.st');
  const row = document.querySelector('#pinned .pn-row[aria-current="true"]');
  const line = document.querySelector('.ts-linerow .ts-sline');
  const sl = document.querySelector('#pinned .pn-sessline');
  return {
    control: seen(ctl), kind: ctl ? (ctl.classList.contains('ts-chip') ? 'chip' : ctl.classList.contains('ts-unset') ? 'unset' : 'start') : '',
    action: ctl?.dataset.action || '', key: ctl?.querySelector(':scope > kbd')?.textContent || '',
    mark: !!ctl?.querySelector(':scope > svg.i')?.getClientRects().length,
    word: word ? { text: seen(word), shape: word.querySelector('svg')?.innerHTML || '', tone: tone(word) } : null,
    edge: ctl ? getComputedStyle(ctl).borderTopColor === ink('--pn-amber-edge') || getComputedStyle(ctl).borderTopColor === (() => { const p = document.createElement('i'); p.style.borderTop = '1px solid var(--pn-amber-edge)'; document.body.append(p); const c = getComputedStyle(p).borderTopColor; p.remove(); return c; })() : false,
    controlBox: box(ctl),
    row: row ? { kind: row.dataset.kind, rank: row.dataset.rank, shelf: row.closest('.pn-shelf')?.dataset.shelf || '', slot: [...document.querySelectorAll('#pinned .pn-row')].filter((r) => r.getClientRects().length).indexOf(row), word: seen(row.querySelector('.st')), wordShape: row.querySelector('.st svg')?.innerHTML || '', wordTone: row.querySelector('.st') ? tone(row.querySelector('.st')) : '', why: seen(row.querySelector('.why')), by: BY(row) } : null,
    sentence: seen(document.querySelector('.ts-row .ts-sentence')),
    sentenceLines: LINES(document.querySelector('.ts-row .ts-sentence')),
    first: box(document.querySelector('#thread .msg'))?.[1] ?? null,
    line: seen(line), lineBox: box(line),
    sessions: seen(sl), sessionsWord: sl?.querySelector('.st') ? { shape: sl.querySelector('.st svg')?.innerHTML || '', tone: tone(sl.querySelector('.st')) } : sl ? { shape: '' } : null, sessionsBox: box(sl),
    hints: [...document.querySelectorAll('#hints > *')].map((h) => seen(h)),
  };
})()`);
// cut is what of the header, the line above the box or the sidebar's
// foot the window or another thing cuts or covers.
const cut = () => js(`(() => {
  const out = [];
  const inside = (r, b) => r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5;
  const head = document.getElementById('head').getBoundingClientRect();
  const col = document.getElementById('col-main').getBoundingClientRect();
  const covered = (el) => { const r = el.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(el === at || el.contains(at)); };
  for (const el of document.querySelectorAll('#head .ts-session > *, #head .ts-controls [data-action], #head .cmd-more')) {
    if (!el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (!inside(r, head) || !inside(r, col) || covered(el)) out.push({ el: el.dataset.action || el.className, r: [r.left, r.right, r.top, r.bottom] });
  }
  const t = document.querySelector('#head .ts-title');
  if (t?.getClientRects().length) {
    const r = t.getBoundingClientRect();
    const c = document.querySelector('#head .ts-controls').getBoundingClientRect();
    if (r.width < 60 || r.right > c.left + 0.5) out.push({ el: 'title', r: [r.left, r.right], controls: c.left });
  }
  const line = document.querySelector('.ts-linerow .ts-sline');
  if (line?.getClientRects().length) {
    const dock = document.querySelector('#compose .dock-in').getBoundingClientRect();
    for (const el of [line, ...line.querySelectorAll('.t, button')]) if (!inside(el.getBoundingClientRect(), dock) || covered(el)) out.push({ el: 'line ' + el.className });
    const t = line.querySelector('.t');
    if (t.scrollWidth > t.clientWidth + 1) out.push({ el: 'line text', scroll: t.scrollWidth, width: t.clientWidth });
  }
  const sl = document.querySelector('#pinned .pn-sessline');
  if (sl?.getClientRects().length) {
    const side = document.getElementById('pinned').getBoundingClientRect();
    for (const el of [sl, ...sl.children]) if (!inside(el.getBoundingClientRect(), side) || covered(el)) out.push({ el: 'sessions ' + (el.className.baseVal ?? el.className) });
    const st = sl.querySelector('.st');
    if (st && st.scrollWidth > st.clientWidth + 1) out.push({ el: 'sessions word', scroll: st.scrollWidth, width: st.clientWidth });
  }
  return out;
})()`);

const SHAPES = {
  'Waits for you': '<path d="M6 4v8M10 4v8"></path>',
  Working: '<path d="M8 2.5A5.5 5.5 0 1 0 13.5 8"></path>',
  Following: '<circle cx="8" cy="8" r="4.6"></circle>',
  Stopped: '<rect x="4" y="4" width="8" height="8" rx="1.5"></rect>',
};
const TONES = { 'Waits for you': 'amber', Working: 'blue', Following: 'grey', Stopped: 'grey' };
const WORD = { following: 'Following', working: 'Working', asks: 'Waits for you', 'working-asks': 'Waits for you', 'waits-working': 'Working', 'both-working': 'Working', 'slack-working': 'Following', 'both-ask': 'Waits for you', 'turn-seen': 'Following', stopped: 'Stopped', many: 'Following' };
const SESSIONS = {
  following: '1 session Following', working: '1 session Working', asks: '1 session Waits for you', 'working-asks': '1 session Waits for you', 'waits-working': '1 session Working',
  'both-working': '1 session Working', 'slack-working': '1 session Following', 'both-ask': '1 session Waits for you', 'turn-seen': '1 session Following', stopped: '1 stopped session', many: '2 sessions Working',
};

if (look !== 't3') {
  // ---------- the slk look: none of it ----------
  await show('asks');
  await inThread();
  const d = await drawn();
  const from = s.posts.length;
  await page.key('s');
  await sleep(250);
  check('slk: no Claude Code control, no line above the box, no sessions line', !d.control && !d.line && !d.sessions, d);
  check('slk: s sends nothing', !sessionPosts(from).length, posted(from));
  check('no script errors', !page.scriptErrors().length, page.scriptErrors());
  done();
}

// ---------- every state, at every width ----------
const measured = {};
for (const st of STATES) {
  await show(st);
  await view('thread');
  await inThread();
  for (const w of WIDTHS) {
    await size(w);
    const d = await drawn();
    measured[`${st} ${w}`] = d;
    const narrow = w < 900;
    let ok;
    let want;
    if (st === 'start') {
      want = 'Claude Code s'; // whole at every width: under 900 px the header drops the channel first
      ok = d.kind === 'start' && d.control === want && d.action === 'panel' && d.mark && !d.sessions;
    } else if (st === 'unset') {
      want = narrow ? 'Set [claude_code] to follow' : 'Set [claude_code] in config.toml to follow threads';
      ok = d.kind === 'unset' && d.control === want && !d.action && !d.key && !d.sessions;
    } else {
      const wd = WORD[st];
      want = `${narrow ? '' : 'Claude Code '}${wd} s`;
      ok = d.kind === 'chip' && d.control === want && d.mark && d.action === 'panel'
        && d.word.text === wd && d.word.shape === SHAPES[wd] && d.word.tone === TONES[wd] && d.edge === ASKS.has(st);
    }
    check(`${st} ${w}: the header's control reads "${want}"${d.word ? `, its word with its shape in ${TONES[d.word.text]}` : ''}`, ok, d);
    // The open thread's row keeps the slot it had when he opened it,
    // the quiet thread's, whatever its status is since (pinned.Held).
    const held = d.row && !d.row.shelf && d.row.slot === measured[`start ${w}`].row.slot;
    if (ASKS.has(st)) {
      // The session's ask is the unit's status, whatever Slack's side
      // does: in working-asks Slack's agent works in the thread, in
      // both-ask it asks him too.
      const row = d.row?.kind === 'session-waits' && d.row.rank === 'needs' && held && d.row.word === 'Waits for you' && d.row.wordShape === SHAPES['Waits for you'] && d.row.wordTone === 'amber' && d.row.why === 'Session: May it run Bash: make build?' && d.row.by === 'Session: bold';
      const sentence = d.sentence === 'Waits for you. Your Claude Code session asked you a question at 9:58 AM.';
      const line = d.line === 'Your Claude Code session asks: May it run Bash: make build? Answer s';
      check(`${st} ${w}: the row says "Waits for you" and "Session: May it run Bash: make build?" as a row that needs him, in its slot, and the sentence and the line above the box say it`, row && sentence && line, d);
    } else if (st === 'waits-working') {
      // Slack's agent asks him and the session works: the unit waits
      // for him, in Slack's words, each naming Slack's agent; the chip
      // says the session works.
      const row = d.row?.kind === 'agent-waits' && d.row.rank === 'needs' && held && d.row.word === 'Waits for you' && d.row.wordShape === SHAPES['Waits for you'] && d.row.wordTone === 'amber'
        && d.row.why === 'Claude: Should the printer retry twice, or fail at once and say so on the screen?' && d.row.by === 'Claude: bold';
      check(`waits-working ${w}: no line above the box; the open row says "Waits for you" and "Claude:" before Slack's agent's question as a row that needs him, in its slot, and the sentence says "Claude in Slack asked you a question at 9:52 AM."`,
        !d.line && row && d.sentence === 'Waits for you. Claude in Slack asked you a question at 9:52 AM.', d);
    } else if (st === 'working' || st === 'both-working' || st === 'slack-working') {
      // Either side works a turn: the unit works. The sentence names
      // the side that works the same way each time, and both while both
      // work, since the earlier start.
      const row = d.row?.kind === 'working' && held && d.row.word === 'Working' && d.row.wordShape === SHAPES.Working && d.row.wordTone === 'blue' && !d.row.why;
      const sentence = { working: 'Working. Your Claude Code session has been working since 9:58 AM.', 'slack-working': 'Working. Claude in Slack has been working since 9:59 AM.',
        'both-working': 'Working. Claude in Slack and your Claude Code session have been working since 9:58 AM.' }[st];
      check(`${st} ${w}: no line above the box; the open row says "Working" with its arc in blue, in its slot, and the sentence says "${sentence}"`, !d.line && row && d.sentence === sentence, d);
    } else if (st === 'turn-seen') {
      // A turn ended and he saw it: the unit's newest activity is the
      // turn's end, on the row and in the sentence, where the thread's
      // newest message is a day old.
      check(`turn-seen ${w}: no line above the box; the open row, in its slot, counts its age from the turn's end ("4m"), and the sentence says "Your Claude Code session finished a turn at 9:58 AM."`,
        !d.line && d.row?.kind === 'time' && d.row.rank === 'quiet' && held && d.row.word === '4m' && d.sentence === 'Your Claude Code session finished a turn at 9:58 AM.', d);
    } else {
      check(`${st} ${w}: no line above the box, and the open row and sentence are the quiet thread's`, !d.line && d.row?.kind === 'time' && d.row.rank === 'quiet' && !d.row.shelf && d.sentence === 'Nothing new since yesterday at 8:02 AM.', d);
    }
    if (SESSIONS[st]) {
      const top = SESSIONS[st].replace(/^\d+ (stopped )?sessions?/, '').trim();
      const word = top ? d.sessionsWord.shape === SHAPES[top] && d.sessionsWord.tone === TONES[top] : !d.sessionsWord.shape;
      check(`${st} ${w}: the sessions line reads "${SESSIONS[st]}"${top ? ', the word with its shape' : ', no word repeating "stopped"'}`, d.sessions === SESSIONS[st] && word, d);
    }
    await page.shot(`followpage-${st}-${w}.png`);
    const c = await cut();
    check(`${st} ${w}: nothing of the header, the line above the box or the sessions line is cut or covered`, !c.length, c);
  }
  await size(1440);
}

// ---------- the messages keep their place ----------
// A status changes the line under the title, not where the messages
// sit: at each width the first message is at one y in every state
// whose sentence fits one line, so nothing under the header moves when
// a session's turn starts or ends.
for (const w of WIDTHS) {
  const at = Object.fromEntries(STATES.map((st) => [st, measured[`${st} ${w}`]]).filter(([, d]) => d.sentenceLines === 1).map(([st, d]) => [st, d.first]));
  check(`${w}: the first message sits at one y in each of the ${Object.keys(at).length} states whose sentence fits one line`, Object.keys(at).length >= 8 && new Set(Object.values(at)).size === 1, at);
}

// ---------- one status for the thread and its session ----------
// Every case, shot whole at 1440: the row, where it sits and the
// header. The cases with the thread open first, five of them at 760
// too. Case 6 is shot again once he answered his session (the state is
// case 3's: Slack's question now shows, and the session works on).
const shelf = (name) => js(`(() => { const sec = document.querySelector('#pinned .pn-shelf[data-shelf="${name}"]'); const vis = (r) => r.getClientRects().length > 0;
  return { head: sec?.querySelector('.pn-shead')?.textContent.replace(/\\s+/g, ' ').trim() || '', rows: [...(sec?.querySelectorAll('.pn-row') || [])].filter(vis).map((r) => r.querySelector('.ttl').textContent) }; })()`);
const toggleShelf = async (name) => {
  await page.click(`#pinned .pn-shelf[data-shelf="${name}"] .pn-shead`);
  await sleep(250);
};
// rowOf is the row titled title as the sidebar draws it now, or null
// when it does not show.
const rowOf = (title) => js(`(() => { ${SEEN}
  const row = [...document.querySelectorAll('#pinned .pn-row')].filter((r) => r.getClientRects().length).find((r) => r.querySelector('.ttl').textContent === ${JSON.stringify(title)});
  return row ? { kind: row.dataset.kind, rank: row.dataset.rank, shelf: row.closest('.pn-shelf')?.dataset.shelf || '', word: seen(row.querySelector('.st')), wordShape: row.querySelector('.st svg')?.innerHTML || '', why: seen(row.querySelector('.why')), by: BY(row) } : null;
})()`);
const QUIET = 'Bike rack quote from Harbor Loop';
for (const [n, st, what] of [[1, 'working', 'quiet-thread-working-session'], [2, 'working-asks', 'working-thread-session-asks'], [3, 'waits-working', 'thread-waits-working-session'], [4, 'following', 'quiet-thread-idle-session'],
  [5, 'both-working', 'both-sides-working'], [6, 'both-ask', 'both-sides-need-him'], [6, 'waits-working', 'both-sides-need-him-then-session-answered'], [7, 'slack-working', 'slack-agent-working-idle-session']]) {
  await show(st);
  await view('thread');
  await inThread();
  await page.shot(`unit-status-${String(n).padStart(2, '0')}-${what}-1440.png`);
  // The narrow window too, for the cases whose sentence is long or
  // whose row has a third line (not the answered one, which is case 3).
  if (![1, 2, 3, 5, 6].includes(n) || what.endsWith('answered')) continue;
  await size(760);
  await page.shot(`unit-status-${String(n).padStart(2, '0')}-${what}-760.png`);
  await size(1440);
}

// He is in a Slack conversation with no thread open. The quiet thread's
// session works a turn: its row leaves the list for the Working shelf,
// folded, whose count goes from 2 to 3. Its arc turns in step with the
// other working threads'.
const CHECKMARK = '<path d="m3.5 8.5 3 3 6-7"></path>';
await show('start');
await view('slack');
const listBefore = await rowOf(QUIET);
const shelfBefore = await shelf('working');
await showNone('other-working');
const gone = await rowOf(QUIET);
let working = await shelf('working');
check('a thread that is not open, its session working a turn: its row leaves the list for the folded Working shelf, whose count goes up by one',
  listBefore?.kind === 'time' && !listBefore.shelf && gone === null && shelfBefore.head === 'Working2' && working.head === 'Working3' && !working.rows.length, { listBefore, shelfBefore, gone, working });
await page.shot('unit-status-08-other-thread-working-shelf-folded-1440.png');
await toggleShelf('working');
working = await shelf('working');
const inShelf = await rowOf(QUIET);
check('the open Working shelf lists it among the threads whose Slack agent works, by each unit\'s newest activity (its turn began after one thread\'s newest message and before the other\'s), saying "Working" with its arc',
  JSON.stringify(working.rows) === JSON.stringify(['Move rental bookings to the new calendar', QUIET, 'Draft the March newsletter']) && inShelf?.kind === 'working' && inShelf.shelf === 'working' && inShelf.word === 'Working' && inShelf.wordShape === SHAPES.Working, { working, inShelf });
// Every arc that shows turns at one angle: the three rows' and the
// sessions line's. The pointer goes back to the shelf's head first: the
// shelf opened under it, and the row under the pointer shows its buttons
// in place of its status. That row's arc is drawn again when the pointer
// leaves, and joins the others at its first frame (spin.js).
const head = await js(`(() => { const r = document.querySelector('#pinned .pn-shelf[data-shelf="working"] .pn-shead').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await page.mouse(head[0], head[1]);
const turning = () => js(`[...document.querySelectorAll('#pinned .spin')].filter((e) => e.getClientRects().length).map((e) => getComputedStyle(e).transform)`);
await until(async () => { const a = await turning(); return a.length >= 4 && new Set(a).size === 1; }, 2000);
const angles = await turning();
check('the arcs of the three working rows and the sessions line turn in step', angles.length >= 4 && new Set(angles).size === 1 && angles[0] !== 'none', angles);
await page.shot('unit-status-08-other-thread-working-shelf-open-1440.png');
await toggleShelf('working');

// The turn ended and he has not opened the thread: Done with its check,
// in the list with the rows that have news. Opened, it is quiet again,
// and its age and its sentence count from the turn's end.
await showNone('turn-done');
const doneRow = await rowOf(QUIET);
check('a turn that ended while the thread was not open: its row is back in the list and says "Done" with its check, as a row with news',
  doneRow?.kind === 'done' && doneRow.rank === 'news' && !doneRow.shelf && doneRow.word === 'Done' && doneRow.wordShape === CHECKMARK, doneRow);
await page.shot('unit-status-09-turn-ended-unseen-1440.png');
await show('turn-seen');
await view('thread');
await inThread();
await page.shot('unit-status-09-turn-ended-then-opened-1440.png');

// Four parked threads, a snoozed and a settled one for each side. Only
// one shelf is open at a time, so each case is read and shot with
// Snoozed open, then with Settled open.
const PARKED = { 'Supplier call notes': 'snoozed', 'Old card terminal return': 'snoozed', 'Helmet sizes chart': 'settled', 'Winter hours sign': 'settled' };
for (const [n, st, what, back] of [[10, 'parked-working', 'parked-threads-a-side-works', false], [11, 'parked-asked', 'parked-threads-a-side-asked', true], [12, 'parked-again', 'parked-again-while-asked', false]]) {
  await showNone(st);
  const rows = {};
  for (const sh of ['snoozed', 'settled']) {
    await toggleShelf(sh);
    for (const [t, its] of Object.entries(PARKED)) if (its === sh) rows[t] = await rowOf(t);
    await page.shot(`unit-status-${n}-${what}-${sh}-open-1440.png`);
  }
  await toggleShelf('settled');
  if (back) {
    // An ask from either side brought each back among the rows that
    // need him, its third line naming who asks: "Session:" or Slack's
    // agent, "Claude:".
    check('parked-asked: once either side asked, the four threads are out of their shelves among the rows that need him, each naming in bold who asks, "Session:" or "Claude:"',
      Object.values(rows).every((r) => r?.rank === 'needs' && !r.shelf && r.word === 'Waits for you' && /^(Session|Claude): bold$/.test(r.by))
      && rows['Supplier call notes'].why === 'Session: May it run Bash: make build?' && rows['Helmet sizes chart'].why === 'Session: May it run Bash: make build?'
      && rows['Old card terminal return'].why === 'Claude: Which of the two return labels do I print?' && rows['Winter hours sign'].why === 'Claude: Which of the two return labels do I print?', rows);
  } else {
    check(`${st}: each of the four parked threads stays on its shelf with its parked word, ${st === 'parked-working' ? 'while its side works' : 'parked again while its side waits for him'}`,
      Object.entries(PARKED).every(([t, sh]) => rows[t]?.shelf === sh && rows[t].rank === 'shelf' && rows[t].kind === sh && !rows[t].why), rows);
  }
}
await show('start');
await view('thread');
await inThread();

// ---------- the key line names s ----------
for (const [st, hint] of [['start', 's Show Claude Code'], ['following', 's Show Claude Code session'], ['stopped', 's Show Claude Code session']]) {
  await show(st);
  await inThread();
  const d = await drawn();
  check(`${st}: the key line names "${hint}"`, d.hints.includes(hint), d.hints);
}
await show('unset');
await inThread();
check('unset: the key line names no s', !(await drawn()).hints.some((h) => h.startsWith('s ')), (await drawn()).hints);

// ---------- s and a click send the move, the Target only ----------
// startStill waits until the thread's Claude Code control would take a
// press: s starts a session only on a control that has held still
// (threadstate.js), so the reader looks, then presses.
const startStill = async () => page.untilClickActs(await js(`(() => { const r = document.querySelector('#head .ts-session > *').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
// targetOnly says p carries the Target of the thread ts and nothing else.
const targetOnly = (p, ts = TS) => JSON.stringify(Object.keys(p).sort()) === JSON.stringify(TARGET) && p.team === 'T1' && p.channel === CH && p.thread === ts && p.message === '';
for (const [st, how, type] of [
  // Follow, and a stopped session's chip, show the panel, which starts a
  // session only from its own Start (session-options.mjs walks it): with
  // no session part here they send slk nothing.
  ['start', 's', ''], ['start', 'click', ''],
  ['following', 's', ''], ['working', 'click', ''], ['asks', 's', ''], ['asks', 'click', ''],
  ['asks', 'line', ''], ['stopped', 's', ''], ['stopped', 'click', ''],
]) {
  await show(st);
  await inThread();
  await page.asReader("(select(document.querySelector('#thread .msg:last-of-type')), true)");
  const was = await keyboardAt();
  const from = s.posts.length;
  if (how === 's') await startStill();
  if (how === 's') await page.key('s');
  else await page.click(how === 'line' ? '.ts-linerow .ts-act' : '#head .ts-session > *');
  await sleep(250);
  const sent = posted(from);
  const how2 = how === 's' ? 's' : how === 'line' ? 'a click on the line\'s Answer' : 'a click on the control';
  if (type) {
    check(`${st}: ${how2} sends ${type} for the drawn thread with the Target only, and moves no keyboard`,
      sent.length === 1 && sent[0].type === type && targetOnly(sent[0]) && JSON.stringify(await keyboardAt()) === JSON.stringify(was), { sent, was, now: await keyboardAt() });
  } else {
    // The panel is the page's own: with no session part (this check's
    // stub sends none) it has nothing to show, and slk hears nothing.
    check(`${st}: ${how2} sends slk nothing (it shows or hides the panel), and moves no keyboard while there is no panel to show`,
      !sent.length && JSON.stringify(await keyboardAt()) === JSON.stringify(was), { sent, was, now: await keyboardAt() });
  }
}

// [claude_code] not set: the button does nothing.
await show('unset');
await inThread();
let from = s.posts.length;
await page.key('s');
await page.click('#head .ts-session > *');
await sleep(250);
check('unset: s and a click send nothing', !sessionPosts(from).length, posted(from));

// A refusal says slk's reason: session-options.mjs, from the panel's
// Start, which is where a session starts now.

// ---------- only his own act starts a session ----------
// Not a load, a reload, a redraw, a hover, a click the page did not get
// from him, nor s outside the thread view.
from = s.posts.length;
await show('start');
await view('thread');
await page.open(s.url);
await view('thread');
await show('start');
for (let i = 0; i < 3; i++) {
  s.push('thread-state', 'pinned');
  await sleep(150);
}
const at = await js("(() => { const r = document.querySelector('#head .ts-follow').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
await page.mouse(at[0], at[1]);
await page.mouse(at[0] + 2, at[1] + 1);
await sleep(200);
await js("(document.querySelector('#head .ts-follow').click(), document.querySelector('#head .ts-follow').dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true })), true)");
await sleep(250);
check('no start-session on a load, a reload, a redraw, a hover, or a click or key the page made itself', !posted(from, 'start-session').length, posted(from));
await show('stopped');
await view('slack');
await inThread();
from = s.posts.length;
await page.key('s');
await sleep(250);
const slackHidden = await js("!document.querySelector('#head .ts-session')?.getClientRects().length");
check('the Slack view draws no Claude Code control, and s there sends nothing', slackHidden && !sessionPosts(from).length, { slackHidden, sent: posted(from) });
await view('thread');

// ---------- the sessions line and its list ----------
const menu = () => js(`(() => { ${SEEN}
  const m = document.querySelector('.pn-menu[data-menu="sessions"]');
  const line = document.querySelector('#pinned .pn-sessline');
  if (!m || m.hidden) return { open: false };
  const r = m.getBoundingClientRect(), l = line?.getBoundingClientRect();
  return { open: true, top: slk.top()?.name || '', label: seen(m.querySelector('.lab')),
    rows: [...m.querySelectorAll('.pn-sr')].map((r) => ({ title: seen(r.querySelector('.tt')), word: seen(r.querySelector('.st')), shape: r.querySelector('.st svg')?.innerHTML, tone: tone(r.querySelector('.st')), sub: seen(r.querySelector('.sub')), at: r.classList.contains('at') })),
    inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, above: !!l && r.bottom <= l.top + 0.5, box: box(m), expanded: line?.getAttribute('aria-expanded') };
})()`);
const MANY = [
  { title: 'Refund flow for weekend rentals', word: 'Working', sub: '/src/refunds · started 2 h ago' },
  { title: 'Bike rack quote from Harbor Loop', word: 'Following', sub: '/src/tidewater · started 25 min ago' },
  { title: 'Staff discount policy draft', word: 'Stopped', sub: '/src/tidewater' },
];
await show('many');
await view('thread');
await page.asReader("slk.pinnedList.enter('nav:sessions')");
await sleep(150);
let hints = (await drawn()).hints;
check('the keyboard on the sessions line: the key line names "↵ Show sessions…"', hints.includes('↵ Show sessions…'), hints);
await page.key('Enter');
await sleep(250);
for (const w of WIDTHS) {
  await size(w);
  const m = await menu();
  const rows = m.open && m.rows.length === 3 && m.rows.every((r, i) => r.title === MANY[i].title && r.word === MANY[i].word && r.sub === MANY[i].sub && r.shape === SHAPES[r.word] && r.tone === TONES[r.word]);
  check(`${w}: Enter on the sessions line opens the list above it, inside the window: "Claude Code sessions on this Mac", one row per session with its title, its word and shape, its folder and when it started (none for a pane found again)`,
    rows && m.label === 'Claude Code sessions on this Mac' && m.top === 'pinned-sessions' && m.inView && m.above && m.rows[0].at && m.expanded === 'true', m);
  measured[`sessions list ${w}`] = m;
  await page.shot(`followpage-sessions-list-${w}.png`);
}
await size(1440);
hints = (await drawn()).hints;
check('the list\'s key line: Move, "↵ Open its thread", Close', hints.includes('↵ Open its thread') && hints.some((h) => h.includes('Close')), hints);
from = s.posts.length;
await page.key('j');
await page.key('Enter');
await sleep(250);
let sent = sessionPosts(from);
let m = await menu();
check('j then Enter opens the second row\'s thread (open-pinned-thread) and closes the list',
  sent.length === 1 && sent[0].type === 'open-pinned-thread' && sent[0].channel === CH && sent[0].thread === TS && !m.open, { sent, m, kb: await keyboardAt() });
await page.key('Enter');
await sleep(200);
await page.key('Escape');
await sleep(200);
check('Esc closes the list and sends nothing', !(await menu()).open && !sessionPosts(from + 1).length, posted(from));
from = s.posts.length;
await page.click('#pinned .pn-sessline');
await sleep(250);
const clickedOpen = (await menu()).open;
await page.click('.pn-menu[data-menu="sessions"] .lab + .pn-sr');
await sleep(250);
sent = sessionPosts(from);
check('a click on the sessions line opens the list, and a click on a row opens that row\'s thread',
  clickedOpen && sent.length === 1 && sent[0].type === 'open-pinned-thread' && sent[0].thread === '1765200003.000100', { clickedOpen, sent });

// s on a row in the sidebar opens that row's thread with its panel; a
// row with none sends nothing.
from = s.posts.length;
await page.asReader("slk.pinnedList.enter('C12/1765200003.000100')");
await sleep(150);
hints = (await drawn()).hints;
await page.key('s');
await sleep(250);
await page.asReader("slk.pinnedList.enter('C12/1765200002.000100')");
await sleep(150);
const noneHints = (await drawn()).hints;
await page.key('s');
await sleep(250);
sent = sessionPosts(from);
check('in the sidebar, s on a row with a session opens its thread ("s Open with session" in the key line), and on a row with none sends nothing',
  hints.includes('s Open with session') && !noneHints.some((h) => h.startsWith('s ')) && sent.length === 1 && sent[0].type === 'open-pinned-thread' && sent[0].thread === '1765200003.000100', { hints, noneHints, sent });
await page.asReader('(slk.pinnedList.leave(), true)');

// The list follows slk: a sessions line gone closes it.
await page.asReader("slk.pinnedList.enter('nav:sessions')");
await page.key('Enter');
await sleep(200);
await show('start');
await sleep(200);
m = await menu();
check('the list closes when slk draws no sessions line', !m.open && !(await js("!!document.querySelector('#pinned .pn-sessline')")), m);
await page.asReader('(slk.pinnedList.leave(), true)');

// ---------- the pin's notice: its toast's words wrap ----------
// Each of its lines (what happened, the thread's title) takes two lines
// at most and is cut only past them; Undo stays on its right; the toast
// stays inside the window (pinned.js shows the notice as a toast).
let noticeID = 100;
const noticeOf = (what, title) => fx('start', 'pinned').replace('<div class="pn-snooze"', `<div class="pn-notice" role="status" data-id="${++noticeID}" data-ring="${OPEN}" data-channel="${CH}" data-thread="${TS}" hidden><span class="t"><b>${esc(what)}</b><span class="tt">${esc(title)}</span></span><button type="button" class="pn-undo" tabindex="-1">Undo</button></div><div class="pn-snooze"`);
const noticeAt = () => js(`(() => { ${SEEN}
  const n = document.getElementById('pn-toast');
  if (!n || n.hidden || !n.getClientRects().length) return null;
  const lines = (el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
  const cut = (el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
  const b = n.querySelector('.t b'), tt = n.querySelector('.t .tt'), u = n.querySelector('.pn-undo');
  const side = { left: 8, right: innerWidth - 8 };
  const nr = n.getBoundingClientRect(), ur = u.getBoundingClientRect(), tr = n.querySelector('.t').getBoundingClientRect();
  return { what: seen(b), title: seen(tt), whatLines: lines(b), titleLines: lines(tt), whatCut: cut(b), titleCut: cut(tt),
    undoRight: ur.left >= tr.right - 0.5, inside: nr.left >= side.left - 0.5 && nr.right <= side.right + 0.5 && ur.right <= nr.right + 0.5, box: box(n), text: box(n.querySelector('.t')) };
})()`);
// The pin's notice as the join's shots showed it cut at 760, in slk's
// words (pinned.Notice): it is cut nowhere. A title too long for two
// lines is cut at the end of its second.
for (const [name, what, title] of [
  ['pin', 'Pinned at the top of your list', 'Kiosk receipt layout'],
  ['long', 'Pinned at the top of your list', 'Kiosk receipt layout for the Dockside rental counter, the weekend kiosks and the new card reader at the north gate'],
]) {
  for (const w of WIDTHS) {
    await size(w);
    await show('start', noticeOf(what, title));
    await until(() => js(`document.querySelector('#pinned .pn-notice')?.dataset.id === '${noticeID}'`));
    await sleep(100);
    const n = await noticeAt();
    measured[`notice ${name} ${w}`] = n;
    const ok = !!n && n.what === what && n.title === title && n.whatLines <= 2 && n.titleLines <= 2 && n.undoRight && n.inside && !n.whatCut
      && (name === 'pin' ? !n.titleCut : n.titleLines === 2 && n.titleCut);
    const says = name === 'pin' ? 'is cut nowhere' : 'cuts the title only at the end of its second line';
    check(`${w}: the notice "${what}" over "${title.slice(0, 24)}${title.length > 24 ? '…' : ''}" takes two lines at most each, ${says}, with Undo on its right`, ok, n);
    if (name === 'pin') await page.shot(`followpage-notice-${w}.png`);
  }
}
// Unpinning a thread whose session runs stops the session, and the
// unpin's notice says so in slk's words (pinned.Notice, in
// fixture/follow/unpinned-*); with none running it says only that the
// thread is unpinned. slk's own words are shown whole at every width.
const STOPPED = 'Unpinned. Its Claude Code session stopped.';
for (const [name, what] of [['unpinned-following', STOPPED], ['unpinned-stopped', 'Unpinned']]) {
  for (const w of WIDTHS) {
    await size(w);
    await show(name, fx(name, 'pinned').replace('data-id="9"', `data-id="${++noticeID}"`));
    await until(() => js(`document.querySelector('#pinned .pn-notice')?.dataset.id === '${noticeID}'`));
    await sleep(100);
    const n = await noticeAt();
    const d = await drawn();
    measured[`notice ${name} ${w}`] = n;
    const ok = !!n && n.what === what && !n.whatCut && n.title === 'Bike rack quote from Harbor Loop' && !n.titleCut
      && n.titleLines <= 2 && n.undoRight && n.inside && !d.control;
    check(`${name} ${w}: the unpin's notice reads "${what}", is cut nowhere, with Undo on its right, and the header has no Claude Code control`, ok, { ...n, control: d.control });
    if (name === 'unpinned-following') await page.shot(`followpage-unpinned-${w}.png`);
  }
}
await size(1440);

for (const [k, v] of Object.entries(measured)) console.log(`MEASURE ${k} ${JSON.stringify(v)}`);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
