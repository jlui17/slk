// A session that comes back (session.js, sessionpanel.go; docs/fork.md,
// "A session comes back when its thread is opened"), in the t3 look at
// 1440 px: no process runs it and the reader did not end it. One that was
// idle reads Following with its box ready and no card: his message is
// sent with what the options row shows, only once the row held still.
// One slk lost in a turn or with a question open, and did not continue by
// itself, reads Halted with a card that says what was lost: c continues
// it, his message does too. A turn slk continued by itself shows the line
// where slk lost it and slk's message, marked as slk's. Until the claude
// host answers, the panel shows the session as slk last saw it and takes
// nothing. A session he ended reads Stopped with Continue; one Claude
// Code no longer has reads Stopped with the follow alone, under
// its transcript. The parts are fixture/session (internal/ui's
// TestSessionPageFixtures). Every name is invented.
//
//   node tools/pagetest/session-comes-back.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const [CH, TS] = OPEN.split('/');
const TARGET = ['channel', 'id', 'message', 'place', 'team', 'thread', 'type'];
const CONTINUE = 'Continue where you left off. Your last turn was cut short, so a command or other action it started may have finished or may still be running. Before you repeat one that changes state, confirm it did not take effect and is not still running; if you cannot tell, say so instead of repeating it.';

const state = { name: 'asleep', session: null };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(state.name, 'pinned'),
  'thread-state': () => fx(state.name, 'thread-state'),
  session: () => state.session ?? fx(state.name, 'session'),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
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
const show = async (name, session = null) => {
  state.name = name;
  state.session = session;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  const want = (session ?? fx(name, 'session')).match(/data-state="([^"]*)"/)[1];
  const ok = await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && document.querySelector('#session .sp')?.dataset.state === ${JSON.stringify(want)} && document.querySelector('#head .ts-controls')?.dataset.for === ${JSON.stringify(OPEN)}`));
  await sleep(250);
  return ok;
};
const intoPanel = async () => {
  await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
  await sleep(450);
};
const posts = (from) => s.posts.slice(from).filter((p) => /session/.test(p.type));
const targetAnd = (p, ...fields) => JSON.stringify(Object.keys(p).sort()) === JSON.stringify([...TARGET, ...fields].sort()) && p.team === 'T1' && p.channel === CH && p.thread === TS && p.message === '';
const rowStill = () => until(() => js("[...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now()))"));
// drawn is what the page draws of the panel, the thread's head and the
// thread's row in the sidebar now.
const drawn = () => js(`(() => {
  const seen = (el) => { if (!el || !el.getClientRects().length) return ''; const out = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.parentElement.getClientRects().length && getComputedStyle(n.parentElement).visibility !== 'hidden') out.push(n.data);
    return out.join(' ').replace(/\\s+/g, ' ').trim(); };
  const ink = (v) => { const p = document.createElement('i'); p.style.color = 'var(' + v + ')'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const tone = (el) => { const c = getComputedStyle(el).color; return c === ink('--pn-amber') ? 'amber' : c === ink('--blue') ? 'blue' : c === ink('--ink-muted') ? 'grey' : c; };
  const p = document.getElementById('session');
  const word = p.querySelector('.sp-head .st');
  const row = document.querySelector('#pinned .pn-row[data-key=${JSON.stringify(OPEN)}]');
  const box = p.querySelector('#session-box');
  return {
    word: word ? { text: seen(word), triangle: (word.querySelector('svg')?.innerHTML || '').includes('M8 2.4 14.2 13H1.8z'), tone: tone(word) } : null,
    head: seen(p.querySelector('.sp-head')), card: seen(p.querySelector('.sp-cardslot')), foot: seen(p.querySelector('.sp-foot')), talk: seen(p.querySelector('.sp-scroll')),
    cards: [...p.querySelectorAll('.sp-stopped, .sp-halted, .sp-ask')].filter((e) => e.getClientRects().length).map((e) => e.className),
    placeholder: box.title /* slk's words whole: the placeholder is cut where the field is narrow */, disabled: box.disabled, text: box.value, sendOff: p.querySelector('.sp-send')?.disabled ?? null,
    end: !!p.querySelector('[data-action="stop-session"]')?.getClientRects().length,
    opts: [...p.querySelectorAll('.sp-says .sp-next, .sp-opt')].filter((e) => e.getClientRects().length).map((e) => [...e.childNodes].map((n) => n.textContent.trim()).filter(Boolean).join(' ')),
    warn: seen(p.querySelector('.sp-says .sp-warn')),
    hints: [...document.querySelectorAll('#hints > *')].map((h) => seen(h)),
    line: seen(document.querySelector('.ts-linerow')), chip: seen(document.querySelector('#head .ts-chip')),
    row: row ? { chip: seen(row.querySelector('.pn-chip')), triangle: (row.querySelector('.pn-chip svg')?.innerHTML || '').includes('M8 2.4 14.2 13H1.8z'), why: seen(row.querySelector('.why')), time: seen(row.querySelector('.st.time')) } : null,
  };
})()`);
// cardShape is how the panel's card (Halted or Stopped) is built: its
// first row, the colour of that row's shape, where its last button sits
// in it, and what is drawn in it; lostLine is the colour of the line
// where slk lost the session.
const cardShape = () => js(`(() => {
  const ink = (v) => { const p = document.createElement('i'); p.style.color = 'var(' + v + ')'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const tone = (el) => { const c = getComputedStyle(el).color; return c === ink('--pn-amber') ? 'amber' : c === ink('--blue') ? 'blue' : c === ink('--ink-muted') ? 'grey' : c; };
  const p = document.getElementById('session');
  const card = p.querySelector('.sp-halted, .sp-stopped');
  const why = card?.querySelector('.sp-why'), btns = card ? [...card.querySelectorAll('.sp-btn')] : [];
  const lost = [...p.querySelectorAll('.sp-lost')].pop();
  const c = card?.getBoundingClientRect(), b = btns.at(-1)?.getBoundingClientRect();
  return {
    rows: card ? [...card.children].map((e) => e.className) : [],
    shape: why?.querySelector('svg') ? tone(why.querySelector('svg')) : '', triangle: (why?.querySelector('svg')?.innerHTML || '').includes('M8 2.4 14.2 13H1.8z'),
    bold: why?.querySelector('b') ? Number(getComputedStyle(why.querySelector('b')).fontWeight) : 0,
    right: c && b ? Math.round(c.right - b.right) : null, under: c && b ? Math.round(c.bottom - b.bottom) : null,
    lost: lost ? tone(lost) : '', lostShape: lost?.querySelector('svg') ? tone(lost.querySelector('svg')) : '',
    todos: [...p.querySelectorAll('.sp-todos li')].map((li) => li.dataset.status + ' ' + tone(li.querySelector('.sp-todomark')) + ((li.querySelector('svg')?.innerHTML || '').includes('M8 2.5A5.5') ? ' arc' : '')),
  };
})()`);
await js("(() => { window.__toasts = []; const own = slk.toast; slk.toast = (...a) => { window.__toasts.push(a[0]); return own(...a); }; return true; })()");
const toasts = () => js("window.__toasts.splice(0).join(' | ')");
const write = async (text) => {
  await page.key('i');
  await js("(document.getElementById('session-box').value = '', true)");
  await page.type(text, { unseen: true });
  await sleep(450);
};

if (look !== 't3') {
  check('the slk look draws no session panel', !(await js("!!document.querySelector('#session')?.getClientRects().length")));
  done();
}
await page.asReader("slk.pinned.view('thread')");

// ---------- It was idle: it comes back ready ----------
await show('asleep');
await intoPanel();
let d = await drawn();
check('asleep: the session reads Following, with no card in the way, its box ready and End session beside the word',
  d.word?.text === 'Following' && !d.cards.length && !d.disabled && d.sendOff === false && d.placeholder === 'Tell it what to do on this computer' && d.end && d.chip.includes('Following'), d);
{
  // Where it runs is set at start: plain words after its noun, which say
  // so in their title and draw no chevron. Chrome, after that, can still
  // be chosen: it is a chip that opens its menu, and its chevron says so.
  const set = await js(`(() => { const w = document.querySelector('#session .sp-opt[data-option="where"]'), c = document.querySelector('#session .sp-opt[data-option="chrome"]'); const opens = (e) => !!e.querySelector('.sp-opens')?.getClientRects().length;
    return { says: document.querySelector('#session .sp-foot').textContent.includes('set at start'), where: w.title, whereOpens: opens(w), chrome: c.getAttribute('aria-haspopup') || '', chromeOpens: opens(c) }; })()`);
  check('asleep: the options are the session\'s own (no "Next session"), where it runs set at start and Chrome still to choose',
    !d.opts.includes('Next session') && d.opts.includes('Where In the folder') && d.opts.includes('Chrome On') && !set.says && set.where === 'Where is set at start' && !set.whereOpens && set.chrome === 'menu' && set.chromeOpens, { opts: d.opts, set });
}
check('asleep: the key line offers Write and End session, s hides the panel, and there is no Continue to press',
  d.hints.includes('i Write') && d.hints.includes('X End session') && d.hints.includes('s Hide') && !d.hints.some((h) => /^c |^x /.test(h)), d.hints);
check('asleep: its row in the sidebar is a quiet one, with no chip', d.row && !d.row.chip && !d.row.why && d.row.time !== '', d.row);
await page.shot('comes-back-asleep.png');

let from = s.posts.length;
await js("(() => { const b = document.getElementById('session-box'); b.value = 'made by the page'; document.querySelector('#session .sp-send').click(); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()");
await sleep(250);
check('asleep: a click or Enter the page made itself sends nothing', !posts(from).length, posts(from));
await write('Check the kiosk logs');
from = s.posts.length;
await page.key('Enter');
await sleep(250);
let sent = posts(from);
check('asleep: Enter sends his message once (send-to-session, the Target, his text and the row it showed)',
  sent.length === 1 && sent[0].type === 'send-to-session' && targetAnd(sent[0], 'text', 'shown') && sent[0].text === 'Check the kiosk logs' && sent[0].shown === 'opus/high/auto/folder/on', sent);
// The row drawn again with another mode just as he presses Enter: nothing
// goes, the text stays, and Enter once it held still names the new row.
{
  await show('asleep');
  await intoPanel();
  await write('Check the kiosk logs');
  await rowStill();
  await toasts();
  from = s.posts.length;
  const changed = fx('asleep', 'session').replace('data-choice="opus/high/auto/folder/on" data-continues="opus/high/auto/folder/on"', 'data-choice="opus/high/plan/folder/on" data-continues="opus/high/plan/folder/on"')
    .replace('aria-label="Mode: Auto"', 'aria-label="Mode: Plan"').replace('<b>Auto</b>', '<b>Plan</b>');
  const rowChanged = js("new Promise((ok) => { const t0 = performance.now(); const tick = () => { if ((document.querySelector('#session .sp-opt[data-option=\"mode\"] b')?.textContent || '') === 'Plan') return ok(true); if (performance.now() - t0 > 3000) return ok(false); requestAnimationFrame(tick); }; tick(); })");
  state.session = changed;
  s.push('session');
  const redrawn = await rowChanged;
  await page.key('Enter', { unseen: true });
  await sleep(200);
  const early = posts(from);
  const said = await toasts();
  const kept = (await drawn()).text;
  await rowStill();
  await page.key('Enter');
  await sleep(250);
  sent = posts(from);
  check('asleep: the row changed just as he pressed Enter: nothing is sent, the page says the options changed and keeps his text; Enter once it held still names the new row',
    redrawn && !early.length && said.includes('The options just changed') && kept === 'Check the kiosk logs' && sent.length === 1 && sent[0].shown === 'opus/high/plan/folder/on', { redrawn, early, said, kept, sent });
  state.session = null;
}
await show('asleep');
await intoPanel();
from = s.posts.length;
await page.key('X');
await sleep(250);
sent = posts(from);
check('asleep: X ends it (stop-session and the Target)', sent.length === 1 && sent[0].type === 'stop-session' && targetAnd(sent[0]), sent);

// The mode it comes back with shows on the row before he sends.
await show('asleep-bypass');
await intoPanel();
d = await drawn();
check('asleep in Bypass permissions: the mode\'s chip says it and the box\'s foot row its warning before he sends', d.opts.includes('Bypass permissions') && d.warn === 'Claude Code acts without asking.', { opts: d.opts, warn: d.warn });
await page.shot('comes-back-asleep-bypass.png');
await write('Say hi');
from = s.posts.length;
await page.key('Enter');
await sleep(250);
sent = posts(from);
check('asleep in Bypass permissions: his message names the row it showed', sent.length === 1 && sent[0].shown === 'opus/high/bypassPermissions/folder/on', sent);

// ---------- slk lost it in a turn, and did not continue it ----------
await show('halted');
await intoPanel();
d = await drawn();
check('halted: the word is Halted with a triangle, in amber, on the panel, the thread\'s head and its row in the sidebar',
  d.word?.text === 'Halted 9 min' && d.word.triangle && d.word.tone === 'amber' && d.chip.includes('Halted 9 min') && d.row?.chip === 'Halted 9 min' && d.row.triangle
  && d.row.why === 'slk lost its session in the middle of a turn.', { word: d.word, chip: d.chip, row: d.row });
check('halted: the card says what was lost and what continues it',
  JSON.stringify(d.cards) === JSON.stringify(['sp-halted']) && d.card === 'slk lost the session in the middle of a turn. slk did not continue it by itself, because continue_after_restart is off in config.toml. Continue c', { cards: d.cards, card: d.card });
const haltedShape = await cardShape();
check('halted: the card is built as the Stopped card: no title row, the amber triangle before the bold sentence, the reason under it, Continue its last row',
  JSON.stringify(haltedShape.rows) === JSON.stringify(['sp-why', 'sp-cnote', 'sp-acts']) && haltedShape.triangle && haltedShape.shape === 'amber' && haltedShape.bold >= 600, haltedShape);
check('halted: the line where slk lost it is amber, triangle and words: it waits for him', haltedShape.lost === 'amber' && haltedShape.lostShape === 'amber', haltedShape);
check('halted: the transcript ends on the line where slk lost it', d.talk.endsWith('slk lost the session here. What it did after this is not shown.'), d.talk.slice(-200));
check('halted: the box is ready and the key line offers Continue and Write',
  !d.disabled && d.placeholder === 'Write what it should do, or press Continue' && d.hints.includes('c Continue') && d.hints.includes('i Write') && d.end, d);
await page.shot('comes-back-halted.png');
from = s.posts.length;
await js(`(() => { document.querySelector('#session [data-action="continue-session"]').click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true })); return true; })()`);
await sleep(250);
check('halted: a click or c the page made itself continues nothing', !posts(from).length, posts(from));
await page.key('c');
await sleep(250);
sent = posts(from);
check('halted: c continues it (continue-session, the Target and the row it showed)', sent.length === 1 && sent[0].type === 'continue-session' && targetAnd(sent[0], 'shown') && sent[0].shown === 'opus/high/auto/folder/on', sent);
await write('Start over from the tests');
from = s.posts.length;
await page.key('Enter');
await sleep(250);
sent = posts(from);
check('halted: his message continues it with his words (send-to-session with the row it showed)',
  sent.length === 1 && sent[0].type === 'send-to-session' && targetAnd(sent[0], 'text', 'shown') && sent[0].text === 'Start over from the tests', sent);

// With a question open: the card names the question, and y and n answer
// nothing (the question went with the process).
await show('halted-asked');
await intoPanel();
d = await drawn();
check('halted with a question open: the card names the question and says it is gone too',
  d.card === 'slk lost the session while it waited for your answer to: May it run Bash: git push origin fix-cache? The question is gone too. Continue, and it asks again if it still needs to. Continue c'
  && d.talk.endsWith('slk lost the session here.') && d.row?.why === 'slk lost its session while it waited for your answer.', { card: d.card, talk: d.talk.slice(-120), row: d.row });
{
  const c = await cardShape();
  check('halted with a question open: the to-do entry it left in progress draws as one still to do, a grey ring, with no mark of work going on',
    c.todos.length > 0 && c.todos.every((t) => !t.startsWith('in_progress') && !t.endsWith(' arc') && !t.includes(' blue') || t.startsWith('completed')) && c.todos.some((t) => t === 'pending grey'), c.todos);
}
await page.shot('comes-back-halted-asked.png');
from = s.posts.length;
await page.key('y');
await page.key('n');
await sleep(250);
check('halted with a question open: y and n answer nothing', !posts(from).length && !d.hints.some((h) => /^y |^n /.test(h)), { sent: posts(from), hints: d.hints });

// slk did not continue it for a reason: the card says the reason.
await show('halted-why');
await intoPanel();
d = await drawn();
check('halted with a reason: the card says why slk did not continue it', d.card === 'slk lost the session in the middle of a turn. slk did not continue it by itself, because the claude host already runs 8 sessions. Stop one first. Continue c', d.card);
await page.shot('comes-back-halted-why.png');

// The claude host was stopped on request (tools/claude-host.sh stop): slk
// continues nothing by itself, and the card says so.
await show('halted-host-stopped');
await intoPanel();
d = await drawn();
check('halted by a stop of the host that was asked for: the card says he stopped the claude host, and offers Continue', d.card === 'slk lost the session in the middle of a turn. slk did not continue it by itself, because you stopped the claude host. Continue c', d.card);
await page.shot('comes-back-halted-host-stopped.png');

// ---------- slk continued it by itself ----------
await show('continued');
await intoPanel();
d = await drawn();
{
  const by = await js(`(() => { const m = document.querySelector('#session .sp-byslk'), you = document.querySelector('#session .sp-you:not(.sp-byslk)'); const c = getComputedStyle(m), y = getComputedStyle(you);
    return { label: m.querySelector('.sp-by')?.textContent, dashed: c.borderTopStyle === 'dashed', fill: c.backgroundColor, his: y.backgroundColor, after: !!(document.querySelector('#session .sp-lost').compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING) }; })()`);
  check('continued: after the line where slk lost it comes slk\'s message, marked "slk sent this by itself:", outlined where his own are filled',
    d.talk.includes('slk lost the session here. What it did after this is not shown. slk sent this by itself: ' + CONTINUE) && by.label === 'slk sent this by itself:' && by.dashed && by.fill !== by.his && by.after, { by, talk: d.talk.slice(-420) });
  // slk's message is one line; a line that cuts it is a fold.
  const fold = () => js(`(() => { const m = document.querySelector('#session .sp-byslk'), said = m.querySelector('.sp-said'), chev = m.querySelector('.sp-chev'), t = document.querySelector('#session .sp-scroll');
    const b = m.getBoundingClientRect(), v = t.getBoundingClientRect();
    return { open: m.open, cut: m.dataset.cut ?? '', height: Math.round(b.height), lines: Math.round(said.getBoundingClientRect().height / parseFloat(getComputedStyle(said).lineHeight)),
      whole: said.scrollWidth <= said.clientWidth, chevron: chev.getClientRects().length > 0, turned: getComputedStyle(chev).transform !== 'none', cursor: getComputedStyle(m.querySelector('summary')).cursor,
      firstLine: said.textContent.slice(0, 28), inView: b.top >= v.top && b.bottom <= v.bottom + 1, atEnd: t.scrollTop + t.clientHeight >= t.scrollHeight - 4 }; })()`);
  const click = () => js(`document.querySelector('#session .sp-byslk > summary').click()`);
  let f = await fold();
  check('continued: slk\'s message is folded to its first line, which starts "slk sent this by itself: Continue where you left off", with the chevron that says it opens',
    !f.open && f.cut === 'true' && f.lines === 1 && f.height <= 40 && !f.whole && f.chevron && !f.turned && f.cursor === 'pointer' && f.firstLine === 'Continue where you left off.', f);
  await page.shot('comes-back-continued.png');
  await click();
  await until(async () => (await fold()).open);
  f = await fold();
  check('continued: a click opens it to the message whole, the chevron turned, with the transcript still at its end', f.open && f.lines > 2 && f.whole && f.turned && f.atEnd, f);
  await page.shot('comes-back-continued-open.png');
  s.push('session');
  await sleep(200);
  f = await fold();
  check('continued: it stays open when the panel is drawn again', f.open && f.lines > 2 && f.whole, f);
  await click();
  await until(async () => !(await fold()).open);
  f = await fold();
  check('continued: a click folds it to its line again', !f.open && f.lines === 1 && !f.whole && f.height <= 40, f);
  // The key line names o while there is a fold in view for it: "Open",
  // and "Fold" when that fold is open, just before Scroll.
  const hints = async () => (await drawn()).hints;
  const oAt = (h) => [h.find((x) => x.startsWith('o ')) ?? '', h[h.findIndex((x) => x.startsWith('o ')) + 1]];
  let h = await hints();
  check('continued, the message folded: the key line names "o Open", just before "j k Scroll"', JSON.stringify(oAt(h)) === JSON.stringify(['o Open', 'j k Scroll']), h);
  await page.key('o');
  await until(async () => (await fold()).open);
  f = await fold();
  check('continued: o opens it, as the newest fold in view', f.open && f.lines > 2 && f.whole, f);
  h = await hints();
  check('continued, the message open: the key line names "o Fold"', JSON.stringify(oAt(h)) === JSON.stringify(['o Fold', 'j k Scroll']), h);
  await page.key('o');
  await until(async () => !(await fold()).open);
  check('continued: o folds it again', !(await fold()).open, await fold());
  await click();
  await until(async () => (await hints()).includes('o Fold'), 2000);
  h = await hints();
  check('continued: a click that opens it turns the key line\'s "o Open" to "o Fold"', h.includes('o Fold') && !h.includes('o Open'), h);
  await click();
  await until(async () => !(await fold()).open);
  // A message that fits its line holds nothing back: no chevron, and a click or o opens nothing.
  // (Every message slk sends now ends in its note, so none of slk's is
  // this short: the rule is the page's, held here on one cut down to it.)
  const whole = fx('continued', 'session');
  const from = whole.indexOf(CONTINUE);
  await show('continued', whole.slice(0, from) + 'Continue.' + whole.slice(whole.indexOf('<', from)));
  await intoPanel();
  f = await fold();
  check('a message of slk\'s that fits its line: no chevron, and nothing says it opens', !f.open && f.cut === '' && f.whole && !f.chevron && f.cursor === 'default' && f.lines === 1, f);
  await click();
  await page.key('o');
  await sleep(200);
  f = await fold();
  check('a message of slk\'s that fits its line: a click and o open nothing', !f.open && f.cut === '' && f.lines === 1, f);
  // o turned the newest line in view that opens instead: the line of the
  // work before slk lost the session, above the message.
  h = await hints();
  await page.key('o');
  await sleep(200);
  const folded = await hints();
  check('a message of slk\'s that fits its line is not o\'s: o opened the line of the work above it, the newest line in view that opens, and the key line says "o Fold"; o again folds that line and the key line says "o Open"',
    h.includes('o Fold') && h.includes('j k Scroll') && folded.includes('o Open') && !folded.includes('o Fold'), [h, folded]);
  await show('continued');
  await intoPanel();
  d = await drawn();
  const c = await cardShape();
  check('continued: the line where slk lost it only marks the place now, words and triangle in the quiet ink', c.lost === 'grey' && c.lostShape === 'grey', c);
  check('continued: the session works again, with no card', d.word?.text === 'Working' && !d.cards.length && !d.disabled, { word: d.word, cards: d.cards });
}
// The box's words while it works never make the box tall: at each width
// the page is built for the empty box is its least height, two lines,
// over Interrupt at the box's right end, and the words are on one line
// of it. Its
// placeholder is slk's words whole where the field has room for them (a
// block of the field's own font measures them), else as many of them as
// fit with an ellipsis after them, and the field's title holds them
// whole. Text typed and deleted leaves it at that height too.
// (The field is the box's whole width, so slk's own words fit it at every
// width the panel takes: the cut is the page's rule, held at 1100 on
// words made longer than slk's.)
const WAITS = 'It is working. Your message waits for its turn.';
const LONG = `${WAITS} It reads what you write when this turn ends.`;
for (const w of [760, 1100, 1440]) {
  await page.size(w, 900);
  await until(() => js("!!document.querySelector('#session-box')?.getClientRects().length"));
  await sleep(200);
  const boxAt = (says = WAITS) => js(`(() => { const f = document.getElementById('session-box'), cs = getComputedStyle(f), ph = getComputedStyle(f, '::placeholder'), r = f.getBoundingClientRect();
    const m = document.createElement('div'); m.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;padding:0;border:0;width:max-content';
    m.style.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' '); m.style.fontVariantNumeric = ph.fontVariantNumeric; document.body.append(m);
    const wide = (t) => { m.textContent = t; return m.getBoundingClientRect().width; };
    const whole = ${JSON.stringify(says)}, shown = f.placeholder, cut = shown.endsWith('…') ? shown.slice(0, -1) : shown;
    // more is the cut one word longer: the next word's end is the next space, or the words' end.
    const next = whole.indexOf(' ', cut.length + 2);
    const need = wide(whole), has = wide(shown), more = wide(whole.slice(0, next < 0 ? whole.length : next).replace(/[,;:.]$/, '') + '…'); m.remove();
    const stop = [...document.querySelectorAll('#session .sp-boxrow button')].find((b) => b.getAttribute('aria-label') === 'Interrupt' && b.getClientRects().length)?.getBoundingClientRect();
    return { words: shown, title: f.title, lines: (f.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.lineHeight), width: f.clientWidth, need, has, more,
      // Whole where the whole fits; else a start of the words, cut at a word's end, with an ellipsis that fits, and one word more would not.
      fits: need <= f.clientWidth ? shown === whole : shown.endsWith('…') && whole.startsWith(cut) && /[ ,;:.]/.test(whole[cut.length]) && cut.length > 12 && has <= f.clientWidth + 0.5 && more > f.clientWidth - 1,
      oneLine: ph.whiteSpace === 'nowrap', interrupt: !!stop && stop.top >= r.bottom - 0.5 && stop.right <= r.right + 0.5 && stop.right >= r.right - 14 }; })()`);
  const box = await boxAt();
  await intoPanel();
  await page.key('i');
  await page.type('x');
  await page.key('Backspace');
  await sleep(150);
  const after = await boxAt();
  await page.key('Escape');
  check(`continued at ${w}: the box says "${WAITS}" on one line over Interrupt, whole where the field has room for it, and whole in its title; the box is its two lines tall, also after text typed and deleted`,
    box.fits && box.title === WAITS && Math.abs(box.lines - 2) < 0.2 && Math.abs(after.lines - 2) < 0.2 && after.fits && box.oneLine && box.interrupt, { box, after });
  if (w === 1100) {
    await show('continued', fx('continued', 'session').replace(`data-placeholder="${WAITS}"`, `data-placeholder="${LONG}"`));
    await intoPanel();
    const cut = await boxAt(LONG);
    check('continued at 1100, words longer than the field: the box shows as many as fit on its one line, cut at a word\'s end with an ellipsis, whole in its title, and is its two lines tall',
      cut.need > cut.width && cut.fits && cut.words.endsWith('…') && cut.title === LONG && Math.abs(cut.lines - 2) < 0.2 && cut.oneLine, cut);
    // The key line at 1100 px: a hint is whole (its keys and its words) or
    // gone, and the ones that went are the line's last.
    const line = await js("[...document.querySelectorAll('#hints > *')].map((h) => ({ keys: [...h.querySelectorAll('kbd')].map((k) => k.textContent).join(' '), word: [...h.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('') }))");
    const full = [['i', 'Write'], ['x', 'Interrupt'], ['X', 'End session'], ['m p', 'Model, mode'], ['s', 'Hide'], ['o', 'Open'], ['j k', 'Scroll'], ['Esc', 'Back to the thread']];
    check('continued at 1100, the keyboard in the panel: every hint on the key line is whole or gone, never a key with no words, and the line keeps the session\'s own keys',
      line.length >= 5 && line.length < full.length && line.every((h) => h.keys && h.word) && JSON.stringify(line.map((h) => [h.keys, h.word])) === JSON.stringify(full.slice(0, line.length)), line);
    // The model's menu opens over the box: the box shows no words under
    // it, also once the field changed its width under the menu, and the
    // cut words again when the menu closes.
    await page.key('m');
    await until(() => js("!document.querySelector('.sp-menu').hidden"));
    const hint = () => js(`(() => { const f = document.getElementById('session-box'), m = document.querySelector('.sp-menu').getBoundingClientRect(), b = f.getBoundingClientRect();
      return { over: b.left < m.right && m.left < b.right && b.top < m.bottom && m.top < b.bottom, words: f.placeholder }; })()`);
    const open = await hint();
    await page.size(1080, 900);
    await sleep(300);
    const resized = await hint();
    await page.size(1100, 900);
    await page.key('Escape');
    await until(() => js("document.querySelector('.sp-menu').hidden"));
    await sleep(200);
    const closed = await boxAt(LONG);
    check('continued at 1100: under the open model menu the box shows no words, also after the field changed its width; once the menu closes it shows them cut at a word\'s end again',
      open.over && open.words === '' && resized.over && resized.words === '' && closed.fits && closed.words.endsWith('…'), { open, resized, closed: { words: closed.words, fits: closed.fits } });
    await show('continued');
    await intoPanel();
  }
}
await page.size(1440, 900);

// ---------- What a lost session ran in the background ----------
// Lost between turns while slk saw work of it running: slk continued it,
// the line where slk lost it lists the work under it, and slk's message
// carries the note that names the same work to the session.
await show('continued-work');
await intoPanel();
d = await drawn();
{
  const w = await js(`(() => { const p = document.querySelector('#session'), lost = p.querySelector('.sp-lost'), list = lost.nextElementSibling, m = p.querySelector('.sp-byslk');
    const words = lost.querySelector('span').getBoundingClientRect(), box = list.getBoundingClientRect(), view = p.querySelector('.sp-scroll').getBoundingClientRect();
    return { cls: list.className, head: list.querySelector('p').textContent, rows: [...list.querySelectorAll('li')].map((li) => li.textContent.replace(/\\s+/g, ' ').trim()),
      faces: [...list.querySelectorAll('li')].map((li) => { const what = li.lastElementChild; return [what.tagName, getComputedStyle(what).fontFamily === getComputedStyle(list.querySelector('p')).fontFamily]; }),
      rowsOneLine: [...list.querySelectorAll('li')].every((li) => li.getBoundingClientRect().height <= 22), under: box.top >= words.bottom - 2, in: Math.round(box.left - words.left), within: box.right <= view.right + 1,
      before: !!(list.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING), said: m.querySelector('.sp-said').textContent, folded: !m.open && m.dataset.cut === 'true' }; })()`);
  check('continued with background work: under the line where slk lost it the work it ran is listed, a row each with its kind, in line with the line\'s words, and slk\'s message follows',
    w.cls === 'sp-lostwork' && w.head === 'It ran this in the background, which the session that comes back cannot reach:' && JSON.stringify(w.rows) === JSON.stringify(['Command npm run dev -- --port 5173', 'Agent Review the cache code'])
      && w.rowsOneLine && w.under && Math.abs(w.in) <= 1 && w.within && w.before, w);
  check('continued with background work: the command is in the code face and the agent\'s task in the face of the words above it',
    JSON.stringify(w.faces) === JSON.stringify([['CODE', false], ['SPAN', true]]), w.faces);
  // No turn was cut, so slk's message says none was: its words for a loss
  // between turns, then the note.
  check('continued with background work: slk\'s message is folded to its line and holds "Continue where you left off.", with no word of a turn cut short, then slk\'s note with the same work; the session works',
    w.folded && w.said.startsWith('Continue where you left off.\n\nNote from slk, the app that runs this session, not from the user:') && !w.said.includes('cut short') && w.said.includes('slk saw these running in the background:\n- command: npm run dev -- --port 5173\n- agent: Review the cache code\nStart again what you still need.')
      && d.word?.text === 'Working' && !d.cards.length, { said: w.said.slice(0, 420), folded: w.folded, word: d.word });
}
await page.shot('comes-back-continued-work.png');
// With continue_after_restart off it reads Halted, the card with its own
// sentence, and the line still lists the work.
await show('halted-work');
await intoPanel();
d = await drawn();
check('halted with background work: the card says slk lost the session while it ran work in the background, why slk did not continue it, and offers Continue; the line lists the work',
  /^Halted\b/.test(d.word?.text || '') && d.card === 'slk lost the session while it ran work in the background. slk did not continue it by itself, because continue_after_restart is off in config.toml. Continue c'
    && (await js("document.querySelectorAll('#session .sp-lost.sp-lost-waits + .sp-lostwork li').length")) === 2, { word: d.word, card: d.card });
await page.shot('comes-back-halted-work.png');
// slk missed lines and saw no work: it does not continue the session,
// and the line says so.
await show('asleep-work-not-known');
await intoPanel();
d = await drawn();
check('lost between turns with lines missed: the line says slk does not know what it ran in the background and that it waits for his message; no card, and the box is ready',
  d.talk.endsWith('slk lost the session here. slk does not know what it ran in the background: it missed lines of the session. So it waits for your message.') && !d.cards.length && !d.disabled
    && !(await js("!!document.querySelector('#session .sp-lostwork')")), { talk: d.talk.slice(-200), cards: d.cards, disabled: d.disabled });
await page.shot('comes-back-asleep-work-not-known.png');

// ---------- Before the claude host answers ----------
await show('connecting');
await intoPanel();
d = await drawn();
{
  const c = await js(`(() => {
    const ink = (v) => { const p = document.createElement('i'); p.style.color = 'var(' + v + ')'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
    const of = (el) => el ? { text: el.textContent.trim(), grey: getComputedStyle(el).color === ink('--ink-muted'), dotted: !!el.querySelector('svg circle[stroke-dasharray]'), turns: !!el.querySelector('svg.spin') } : null;
    return { panel: of(document.querySelector('#session .sp-head .st')), chip: of(document.querySelector('#head .ts-chip .st')), line: of(document.querySelector('#pinned .pn-sessline .st')),
      says: document.getElementById('session').textContent.split('Connecting to the claude host').length - 1, keys: [...document.querySelectorAll('#session .sp-opt > kbd')].filter((k) => k.getClientRects().length).length };
  })()`);
  const word = (w) => w && w.text === 'Connecting' && w.grey && w.dotted && !w.turns;
  check('connecting: the session reads Connecting, grey with a dotted ring that does not turn, on the panel, the thread\'s chip and the sessions line',
    word(c.panel) && word(c.chip) && word(c.line), c);
  check('connecting: the box alone says slk is connecting, and takes nothing; the panel says it nowhere else',
    d.disabled && d.sendOff === true && d.placeholder === 'Connecting to the claude host…' && c.says === 0 && !d.foot.includes('Connecting'), { placeholder: d.placeholder, says: c.says, foot: d.foot });
  check('connecting: nothing slk does not know is drawn: no line where it lost the session, no line that says it works, no card, no End session, no "Next session"',
    !d.talk.includes('slk lost') && !d.talk.includes('Working') && !d.cards.length && !d.end && !d.opts.includes('Next session'), { talk: d.talk.slice(-160), cards: d.cards, opts: d.opts });
  check('connecting: the key line names only the keys that do something: o for the line of the work slk kept, Scroll, Hide and Back to the thread; the options show no key',
    JSON.stringify(d.hints) === JSON.stringify(['o Open', 'j k Scroll', 's Hide', 'Esc Back to the thread']) && c.keys === 0, { hints: d.hints, keys: c.keys });
}
await page.shot('comes-back-connecting.png');
from = s.posts.length;
for (const k of ['x', 'X', 'c', 'i', 'Enter', 'y', 'n']) await page.key(k);
await sleep(250);
check('connecting: x, X, c, i, Enter, y and n send nothing', !posts(from).length, posts(from));
for (const k of ['m', 'p', 'W', 'b']) {
  await page.key(k);
  await sleep(120);
}
check('connecting: m, p, W and b open no menu', !(await js("!!document.querySelector('.sp-menu:not([hidden])')?.getClientRects().length")) && !posts(from).length, posts(from));
await page.key('s');
await sleep(300);
check('connecting: s hides the panel, and starts nothing', !(await js("!!document.getElementById('session')?.getClientRects().length")) && !posts(from).length, posts(from));
// The rest of the check looks at the panel of the same thread again.
await page.asReader(`(slk.session.unhide(${JSON.stringify(OPEN)}), true)`);

// ---------- Ended: by Claude Code's refusal, and by him ----------
await show('resume-refused');
await intoPanel();
d = await drawn();
// A continue Claude Code refused is a failure, no stop of his: the card's
// line has the amber triangle (.sp-stopfailed), and so has the word in
// the panel's head.
check('resume refused: Stopped, with the amber triangle, Claude Code\'s reason on its card and the follow alone under it, over the box, under the transcript it had; its box takes his message, which starts a new session, in the words it has before one',
  d.word?.text === 'Stopped' && d.word.triangle && d.word.tone === 'amber' && JSON.stringify(d.cards) === JSON.stringify(['sp-stopped sp-stopfailed'])
  && d.card === 'Claude Code no longer has this session, so it cannot continue. Its file is gone, perhaps past its 30 days. Follow this thread'
  && d.talk.includes('Done. You asked:') && !d.disabled && d.placeholder === 'Tell it what to do on this computer' && d.opts.includes('Next session'), d);
{
  const c = await cardShape();
  check('resume refused: the reason is a second line under the bold sentence, whose shape is the amber triangle, and the card has no button', JSON.stringify(c.rows) === JSON.stringify(['sp-why', 'sp-cnote']) && c.shape === 'amber' && c.triangle, c);
}
await page.shot('comes-back-resume-refused.png');
from = s.posts.length;
await page.key('c');
await sleep(250);
check('resume refused: c continues nothing', !posts(from).length && !d.hints.some((h) => /^c /.test(h)), { sent: posts(from), hints: d.hints });

// One that stopped by itself and slk can continue: its card has Continue
// where the Halted card has it.
await show('crashed-continues');
await intoPanel();
{
  const c = await cardShape();
  check('crashed, and slk can continue it: the Halted card\'s Continue sits where this card\'s does (the last row, the same distance from the card\'s right and bottom edges)',
    JSON.stringify(c.rows) === JSON.stringify(['sp-why', 'sp-stderr', 'sp-acts']) && c.right === haltedShape.right && c.under === haltedShape.under && c.right !== null, { stopped: c, halted: haltedShape });
}

await show('ended');
await intoPanel();
d = await drawn();
check('ended by him: Stopped, with the grey square, and no card: the transcript\'s last line reads "Stopped by you."; the options are the session\'s own (no "Next session"); its box takes his message, which continues it, and nothing says slk lost it',
  d.word?.text === 'Stopped' && !d.word.triangle && d.word.tone === 'grey' && !d.cards.length && d.card === '' && d.talk.endsWith('Stopped by you.') && !d.opts.includes('Next session')
  && !d.disabled && d.placeholder === 'Write to continue this session' && !d.talk.includes('slk lost') && d.row && !d.row.chip, d);
await page.shot('comes-back-ended.png');
from = s.posts.length;
await write('pick it up again');
await page.key('Enter');
await sleep(250);
sent = posts(from);
check('ended by him: Enter sends his message with the row it showed, which continues the session', sent.length === 1 && sent[0].type === 'send-to-session' && sent[0].text === 'pick it up again' && sent[0].shown === 'opus/high/auto/folder/on', sent);

done();
// page-test: gate areas=session
