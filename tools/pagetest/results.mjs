// Fields that show what slk found for their text (slk.results, page.js):
// for every one, slk answers slowly, the reader types and presses Enter
// (and clicks a row) before the answer: nothing is sent and the field
// says it is searching; once the answer is in, Enter sends what was found
// for the text now in the field. The fields are the page's own registry
// (slk.results.fields): one added later fails here until it has a case.
// Run on lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/results.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const state = { outcomes: [], gens: {}, slow: false };
const gen = (name) => (state.gens[name] ? `<i data-team="T1" data-box="channel" data-gen="${state.gens[name]}" data-wait="300"></i>` : '');
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => fx('head.html'),
  thread: () => fx('thread.html'),
  box: () => fx('box.html'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  presence: () => fs.readFileSync(fixture('presence', 'active.html'), 'utf8'),
  emoji: () => gen('emoji'),
  people: () => gen('people'),
  jump: () => gen('jump'),
  forward: () => gen('forward'),
  complete: () => gen('complete'),
};
// What slk feeds a field's list on its open, and the part that says so.
const feeds = { 'emoji-list': 'emoji', 'status-emoji-list': 'emoji', 'people-list': 'people', 'jump-list': 'jump', 'forward-list': 'forward', 'complete-list': 'complete' };
// draft-preview is the box's ask of how its text will read (a read:
// box.js asks as he types, one text at a time, so the ask for the text a
// case left in the box may go out during the next).
const housekeeping = new Set([...Object.keys(feeds), 'look', 'draft', 'draft-preview', 'presence-open']);

// Every answer names the text it is for, so a check can tell which
// answer an action came from: q "ab" finds "ab-row".
const tag = (q) => `${q || 'none'}-row`;
const answers = {
  emoji: (q) => ({ used: 0, emoji: [{ name: tag(q), react: tag(q), html: `<b class="from">${esc(q)}</b>` }, ...(state.oneEmoji ? [] : [{ name: `${tag(q)}-2`, react: `${tag(q)}-2`, html: '<b>2</b>' }])] }),
  people: (q) => ({ team: 'T1', rows: [{ id: tag(q), name: tag(q), html: `<span class="nm">${esc(tag(q))}</span>` }] }),
  forward: (q) => ({ rows: [{ id: tag(q), group: 'rest', unread: false, name: tag(q), html: `<span class="nm">${esc(tag(q))}</span>` }] }),
  jump: (q) => ({ team: 'T1', rows: [{ id: tag(q), group: 'rest', unread: false, html: `<span class="nm">${esc(tag(q))}</span>` }] }),
  'list-filter': (q) => ({ team: 'T1', ids: [{ a: 'C2', ab: 'C3' }[q] || 'C4'] }),
  complete: (q) => [{ name: tag(q), insert: `@${tag(q)} `, glyph: '@' }],
};
const searchAnswer = (q) => ({ count: 1, total: 1, html: `<div class="hits"><div class="hit" id="s-0" data-channel="C2" data-ts="${q.length}.0" data-thread="" data-name="launches"><p>${esc(tag(q))}</p></div></div>` });

// held is the answers slk has not given yet while it is slow.
let held = [];
const asked = [];
const answer = (res, body) => {
  const send = () => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body));
  };
  if (state.slow) held.push(send);
  else send();
};
const release = () => {
  for (const send of held.splice(0)) send();
};

const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'presence-open') return;
    if (feeds[b.type]) state.gens[feeds[b.type]] = (state.gens[feeds[b.type]] || 0) + 1;
    state.outcomes.push([b.id, housekeeping.has(b.type) ? 'done' : 'refused', 'The check refused it.']);
    s.push('outcomes', ...(feeds[b.type] ? [feeds[b.type]] : []));
  },
  other(name, req, res) {
    const u = new URL(name, 'http://x/');
    const kind = u.pathname.slice(1);
    if (kind === 'search' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const q = JSON.parse(body).query;
        asked.push(['search', q]);
        answer(res, searchAnswer(q));
      });
      return true;
    }
    if (!answers[kind]) return false;
    const q = u.searchParams.get('q') || '';
    asked.push([kind, q]);
    answer(res, answers[kind](q));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(40);
  }
  return false;
};
await until(() => js("!!document.querySelector('#channel article.msg') && !!document.querySelector('#list .lrow')"));
const MSG = await js("[...document.querySelectorAll('#channel article.msg')].at(-1).id");
// The Status emoji case leaves the keys in the list, where its menu is; the
// reader goes back to the messages with l, as in slk, before he picks one.
const selectMsg = async () => {
  if (await js('!!slk.list?.active()')) await page.key('l');
  await page.asReader(`(() => { const el = document.getElementById('${MSG}'); slk.focusColumn?.(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
};
const acting = (from) => s.posts.slice(from).filter((p) => !housekeeping.has(p.type));

// Each case: open the field, type, and say what acting did. field is the
// element slk.results was given; row a result row to click; acted(posts)
// is what the case sent or did once Enter acts, for the text "ab".
const cases = {
  'Search emoji': {
    open: async () => {
      await selectMsg();
      await page.key('r');
    },
    input: '#emoji-picker input', row: '#emoji-picker .grid button',
    acted: (p) => p.some((x) => x.type === 'react' && x.emoji === 'ab-row'),
  },
  'Find a person': {
    open: () => page.key('n', { ctrl: true }),
    input: '.pick-shade input', row: '.pick-shade .jump-row',
    acted: (p) => p.some((x) => x.type === 'open-direct-message' && x.users?.[0] === 'ab-row'),
  },
  'Forward to a channel or a person': {
    open: async () => {
      await selectMsg();
      await page.asReader('slk.forward.open(slk.target.message?.() || slk.selected())');
    },
    input: '.forward-shade input', row: '.forward-shade .jump-row',
    // Enter asks first (forward-ask); its Forward sends.
    acted: async () => (await js("slk.ask.current()?.kind === 'forward-ask' && document.querySelector('.forward-ask .to')?.textContent")) === 'ab-row',
    asked: () => js("slk.ask.current()?.kind === 'forward-ask'"),
  },
  'Jump to a channel or a person': {
    open: () => page.key('p', { ctrl: true }),
    input: '.jump-shade input', row: '.jump-shade .jump-row',
    acted: (p) => p.some((x) => x.type === 'jump' && x.channel === 'ab-row'),
  },
  'Filter channels': {
    open: async () => {
      await page.asReader('document.activeElement?.blur?.()');
      // P1.5: in the t3 look's Slack view the Escs before leave the
      // keyboard in the pinned sidebar, and l there goes to Slack's list.
      await page.key(await js('!!slk.pinnedList?.active?.()') ? 'l' : 'h');
      await page.key('/');
    },
    input: '#list .lfilter input',
    acted: (p) => p.some((x) => x.type === 'open-conversation' && x.channel === 'C3'),
    asked: () => js("!document.querySelector('#list .lfilter')"),
  },
  complete: {
    open: async () => {
      await page.click('#col-chan textarea');
      await page.type('@');
    },
    input: '#col-chan textarea', row: '.complete .row', busy: '.complete', typeOnly: true,
    acted: async () => (await js("document.querySelector('#col-chan textarea').value")) === '@ab-row ',
    asked: async () => (await js("document.querySelector('#col-chan textarea').value")) !== '@ab',
  },
  count: {
    // Search sends on Enter: "ab" is sent, and while its answer is on
    // its way Enter does not open the result found for "a".
    open: () => page.key('f', { ctrl: true }),
    input: '.search-head input', busy: '.search-head .count', search: true,
    acted: (p) => p.some((x) => x.type === 'open-search-result' && x.message === '2.0'),
  },
  'Status emoji': {
    open: async () => {
      await page.click('#list .me-pick');
      await until(() => js("!!document.querySelector('.me-menu .me-row[data-kind=\"set-status\"]')"));
      await page.click('.me-menu .me-row[data-kind="set-status"]');
      await page.key('Tab');
    },
    input: '#emoji-picker input', row: '#emoji-picker .grid button', registered: 'Search emoji',
    acted: async () => (await js("document.querySelector('.me-menu .me-emoji .from')?.textContent")) === 'ab',
    asked: async () => !!(await js("document.querySelector('.me-menu .me-emoji .from')")),
  },
};

// Every field registered on slk.results has its case.
const fields = await js("(slk.results?.fields || []).map((el) => el.getAttribute('aria-label') || el.className)");
const covered = new Set(Object.entries(cases).map(([n, c]) => c.registered || n));
check('every field that shows slk\'s results has a case here', fields.length >= 7 && fields.every((f) => covered.has(f)), { fields, covered: [...covered] });

const closeAll = async () => {
  for (let i = 0; i < 4; i++) {
    await page.key('Escape');
    await sleep(60);
  }
  await page.endHold();
  await page.asReader('document.activeElement?.blur?.()');
  await sleep(100);
};

for (const [name, c] of Object.entries(cases)) {
  state.slow = false;
  await c.open();
  const opened = await until(() => js(`document.activeElement?.matches(${JSON.stringify(c.input)})`));
  const busySel = c.busy || c.input;
  const busy = () => js(`document.querySelector(${JSON.stringify(busySel)})?.getAttribute('aria-busy') === 'true'`);
  // "a", answered at once.
  await page.type('a');
  if (c.search) await page.key('Enter');
  const first = await until(async () => !(await busy()) && asked.some(([, q]) => q === 'a'));
  await sleep(150);
  // "ab", answered only when the check says.
  state.slow = true;
  const from = s.posts.length;
  const heldBefore = held.length;
  await page.type('b');
  if (c.search) await page.key('Enter');
  await until(() => held.length > heldBefore);
  await page.key('Enter');
  if (c.row && !c.typeOnly) await js(`document.querySelector(${JSON.stringify(c.row)})?.click()`);
  if (c.row && c.typeOnly) await js(`document.querySelector(${JSON.stringify(c.row)})?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`);
  await sleep(300);
  const sent = acting(from);
  const says = await js(`(() => {
    const el = document.querySelector(${JSON.stringify(busySel)});
    if (el?.getAttribute('aria-busy') !== 'true') return '';
    if (el.matches('.count')) return el.textContent;
    const host = el.matches('.complete') ? el.querySelector('.lab') : el.closest('label');
    return getComputedStyle(host, '::after').content;
  })()`);
  const stillOpen = await js(`!!document.querySelector(${JSON.stringify(c.input)})?.getClientRects().length`);
  const askedEarly = c.asked ? await c.asked() : false;
  check(`${name}: Enter${c.row ? ' and a click on a row' : ''} before slk answers for what is typed send nothing, and the field says it is searching`,
    opened && first && !sent.length && !askedEarly && stillOpen && /Searching/.test(says), { opened, first, sent, askedEarly, stillOpen, says });
  // The answer for "ab" comes in; Enter acts on it.
  state.slow = false;
  release();
  await until(async () => !(await busy()));
  await sleep(100);
  await page.key('Enter');
  if (c.asked && name.startsWith('Forward')) await sleep(100);
  const ok = await until(async () => c.acted(acting(from)));
  check(`${name}: once slk answers, Enter acts on what it found for the text in the field`, ok, { posts: acting(from), asked: asked.slice(-4) });
  await closeAll();
}

// ---------- The emoji picker's row (page.js, slk.results) ----------
// Enter takes the first emoji found for the text now; once the reader
// moves to another himself, that one is where his keys are, and an
// answer that takes it away leaves them on no emoji.
const reacts = (from) => acting(from).filter((x) => x.type === 'react').map((x) => x.emoji);
const saysMoved = () => js("/Keys held|on its own/.test(document.body.innerText)");
await selectMsg();
await page.key('r');
await until(() => js("document.activeElement?.matches('#emoji-picker input')"));
let from = s.posts.length;
await page.type('x');
await until(() => js("document.querySelector('#emoji-picker .grid button')?.dataset.name === 'x-row'"));
await page.key('Enter');
await sleep(200);
check('emoji: typing, then Enter once slk answered, reacts with the first emoji found, and the page says nothing of slk moving', JSON.stringify(reacts(from)) === '["x-row"]' && !(await saysMoved()), { reacts: reacts(from) });
await closeAll();
// An older text's answer that comes last does not change what Enter takes.
await selectMsg();
await page.key('r');
await until(() => js("document.activeElement?.matches('#emoji-picker input')"));
// The picker asks slk again when slk feeds its list on the open
// (emoji-list): that answer is in before slk goes slow, so the two held
// below are the ones for "y" and "yz".
await until(async () => {
  const n = asked.length;
  await sleep(300);
  return n === asked.length && !(await js("!!document.querySelector('#emoji-picker input[aria-busy]')"));
});
state.slow = true;
await page.type('y');
await until(() => held.length === 1);
await page.type('z');
await until(() => held.length === 2);
state.slow = false;
const [older, newer] = held.splice(0);
newer();
await until(() => js("document.querySelector('#emoji-picker .grid button')?.dataset.name === 'yz-row' && !document.querySelector('#emoji-picker input[aria-busy]')"));
older();
await sleep(200);
from = s.posts.length;
await page.key('Enter');
await sleep(200);
check('emoji: the answer for an older text, come last, does not change what Enter takes', JSON.stringify(reacts(from)) === '["yz-row"]', { reacts: reacts(from) });
await closeAll();
// The reader moves to the second emoji; slk taking its list again drops
// it: the keyboard is on no emoji (slk.rows), the page says nothing of
// slk moving, and Enter reacts with nothing. His next move lands on an
// emoji, and Enter then reacts with that one.
await selectMsg();
await page.key('r');
await until(() => js("document.activeElement?.matches('#emoji-picker input')"));
await page.type('w');
await until(() => js("document.querySelector('#emoji-picker .grid button')?.dataset.name === 'w-row'"));
await page.key('ArrowRight');
state.oneEmoji = true;
state.gens.emoji++;
s.push('emoji');
await until(() => js("document.querySelectorAll('#emoji-picker .grid button').length === 1"));
await sleep(100);
from = s.posts.length;
await page.key('Enter');
await sleep(200);
const none = await js("({ at: slk.rows.lists.find((x) => x.name === 'emoji')?.el()?.dataset.name || '', open: !document.getElementById('emoji-picker').hidden, said: document.body.innerText.match(/Keys held|on its own/g) || [] })");
none.reacts = reacts(from);
await page.key('ArrowRight');
none.moved = await js("slk.rows.lists.find((x) => x.name === 'emoji')?.el()?.dataset.name || ''");
await page.key('Enter');
await sleep(200);
none.then = reacts(from);
check('emoji: the emoji the reader moved to, taken away by slk\'s next list, leaves the keyboard on no emoji: the page says nothing of slk moving, Enter reacts with nothing and the picker stays open; his next move lands on an emoji, and Enter reacts with that one', !none.at && none.open && !none.said.length && !none.reacts.length && none.moved === 'w-row' && JSON.stringify(none.then) === '["w-row"]', none);
state.oneEmoji = false;
await page.endHold();
await closeAll();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
