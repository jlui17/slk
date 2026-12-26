// The message's More menu (more.js) and the forward picker (forward.js):
// the menu from the bar and from M, its rows and their keys, each key on
// the selected message without the menu, "Copied" only once slk says it
// copied and then in a toast (toasts.js), as every action's done is, the
// forward picker and its question, and the question before a link
// preview goes. slk's answers are the stub's. Run on lib.mjs's stub
// and headless Chrome; every person and message is invented.
//
//   node tools/pagetest/more.mjs   (tools/page-test.sh runs every check)
import { lookOf, stub, browser, check, done, sleep, esc, confirmed, confirms } from './lib.mjs';

// ---------- the stub slk ----------
const SELF = 'U2';
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'release-desk',
  msgs: [
    { ts: '1.0', uid: 'U1', who: 'Nadia Brook', t: '9:41', ap: 'AM', body: '<p>The build is green again. Details are in #launches, and the fix was:</p><pre><code>retry_limit = 3</code></pre>', reacts: [['eyes', '👀', 3], ['tada', '🎉', 1]] },
    { ts: '2.0', uid: SELF, who: 'Rafa Linde', t: '9:58', ap: 'AM', body: '<p>Notes from the run: example.com/run and example.org/log</p>', reacts: [] },
    { ts: '3.0', uid: 'U3', who: 'Owen Pike', t: '10:12', ap: 'AM', body: '<p>Same issue as last week in #launches.</p>', reacts: [] },
  ],
  outcomes: [], // [id, state, reason, what a copy copied]
  more: null, // slk's last answer to message-more
  forwardGen: 0, // 0: slk has fed no forward list
};
// What slk's message-more answers for each message, as the Go side
// builds it.
const MORE = {
  '1.0': {
    pieces: [{ code: true, label: 'Code block 1', text: 'retry_limit = 3', detail: '1 line' }, { code: false, label: 'URL', text: 'https://acme.slack.com/archives/C2/p100' }],
    digest: 'aa11', own: false,
    links: [{ url: 'https://acme.slack.com/archives/C2/p100', where: '#launches' }],
    reacted: [{ emoji: 'eyes', count: 3, names: ['Owen Pike', 'Ines Kato'] }, { emoji: 'tada', count: 1, names: ['Rafa Linde'] }],
    previews: [],
  },
  '2.0': {
    pieces: [{ code: false, label: 'URL', text: 'https://example.com/run' }],
    digest: 'bb22', own: true, links: [], reacted: [],
    previews: [{ id: 1, url: 'https://example.com/run', label: 'Run 418 summary' }, { id: 2, url: 'https://example.org/log', label: 'https://example.org/log' }],
  },
  '3.0': {
    pieces: [], digest: '', own: false, reacted: [], previews: [],
    links: [{ url: 'https://acme.slack.com/archives/C2/p200', where: '#launches' }],
  },
};
const HASH = '<span class="g" aria-hidden="true">#</span>';
const DM = '<span class="g" role="img" aria-label="active"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.5" class="fill"/></svg></span>';
// The conversations F offers: [id, glyph, name, the name its question uses].
const DESTS = [['C2', HASH, 'launches', '#launches'], ['C4', HASH, 'field-ops', '#field-ops'], ['D2', DM, 'Lauren Okafor', 'Lauren Okafor']];
const underline = (name, q) => {
  const i = name.toLowerCase().indexOf(q.toLowerCase());
  if (!q || i < 0) return esc(name);
  return esc(name.slice(0, i)) + '<u>' + esc(name.slice(i, i + q.length)) + '</u>' + esc(name.slice(i + q.length));
};

const versions = {};
const gets = {};
const posts = []; // { type: content type, body }
const forwardGets = [];
// How slk settles the next write: 'ok' (done), 'fail' (failed with a
// reason). While hold is set a write stays pending, as while Slack has
// not answered, until release(): a row that reads what the page says
// meanwhile holds the answer back until it has read it.
let mode = 'ok';
let hold = false;
const held = [];
const release = () => {
  hold = false;
  for (const settleIt of held.splice(0)) settleIt();
};
let taken = 0; // the posts slk has taken

function msgHTML(m, cont) {
  const cls = ['msg', cont && 'cont', m.uid === SELF && 'own'].filter(Boolean).join(' ');
  const reacts = m.reacts.length ? `<div class="reacts">${m.reacts.map(([n, g, c]) => `<button type="button" class="react" data-emoji="${esc(n)}" title=":${esc(n)}:" aria-pressed="false"><span class="emoji">${g}</span>${c}</button>`).join('')}</div>` : '';
  return `<article class="${cls}" id="m-${esc(m.ts)}"><time class="time" title="Today at ${m.t} ${m.ap}">${m.t}${cont ? '' : `<span class="ampm">${m.ap}</span>`}</time><div class="main">${cont ? '' : `<div class="who"><span class="name">${esc(m.who)}</span></div>`}<div class="body">${m.body}</div>${reacts}</div></article>`;
}
function moreHTML() {
  const a = state.more;
  if (!a) return '';
  const m = MORE[a.ts];
  return `<div data-id="${esc(a.id)}" data-message="${esc(a.ts)}" data-pieces="${esc(m.digest)}" data-tab="true" data-pane="true" data-own="${m.own}">`
    + '<ul class="pieces">' + m.pieces.map((p) => `<li data-kind="${p.code ? 'code' : 'link'}" data-text="${esc(p.text)}" data-detail="${esc(p.detail || '')}">${esc(p.label)}</li>`).join('')
    + '</ul><ul class="links">' + m.links.map((l) => `<li data-url="${esc(l.url)}">${esc(l.where)}</li>`).join('')
    + '</ul><ul class="reacted">' + m.reacted.map((r) => `<li data-emoji="${esc(r.emoji)}" data-count="${r.count}">${r.names.map((n) => `<i>${esc(n)}</i>`).join('')}</li>`).join('')
    + '</ul><ul class="previews">' + m.previews.map((p) => `<li data-preview="${p.id}" data-url="${esc(p.url)}">${esc(p.label)}</li>`).join('')
    + '</ul></div>';
}
const parts = {
  head: () => `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from ${esc(state.msgs[0].who)}</span><span class="count">${state.msgs.length - 1} replies</span></div>`,
  thread: () => `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map((m) => msgHTML(m, false)).join('') + '</div>',
  box: () => `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="" data-blocked="" data-also="Also send to #${esc(state.chan)}"></div>`,
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why, copied]) => `<i data-id="${esc(id)}" data-state="${st}"${copied ? ` data-copied="${esc(copied)}"` : ''}>${esc(why || '')}</i>`).join('') + '</div>',
  more: moreHTML,
  forward: () => (state.forwardGen ? `<i data-team="T1" data-gen="${state.forwardGen}"></i>` : ''),
};
function push(...names) {
  slk.push(...names);
}
const served = ['head', 'thread', 'box', 'outcomes'];

const REASON = {
  copy: 'slk could not write to the clipboard (no clipboard tool found).',
  forward: 'Slack did not forward it (restricted_action).',
  'remove-preview': 'Slack did not remove the preview (cant_update_message).',
  'open-link-in': 'herdr did not open the tab.',
};
function settle(id, type) {
  const o = state.outcomes.find((x) => x[0] === id);
  if (mode === 'fail') {
    o[1] = 'failed';
    o[2] = REASON[type];
  } else {
    o[1] = 'done';
    if (type === 'copy') o[3] = 'what slk copied'; // copy.mjs checks the text itself
  }
  push('outcomes');
}
function slkTakes(b) {
  taken++;
  if (b.type === 'message-more') {
    state.more = { id: b.id, ts: b.message };
    state.outcomes.push([b.id, 'done']);
    push('more', 'outcomes');
    return;
  }
  if (b.type === 'forward-list') {
    state.forwardGen++;
    state.outcomes.push([b.id, 'done']);
    push('forward', 'outcomes');
    return;
  }
  if (!['copy', 'open-link-in', 'forward', 'remove-preview'].includes(b.type)) return;
  state.outcomes.push([b.id, 'pending']);
  push('outcomes');
  if (hold) {
    held.push(() => settle(b.id, b.type));
    return;
  }
  setTimeout(() => settle(b.id, b.type), 150);
}

const slk = await stub({
  part: (n) => parts[n]?.(),
  versions, parts: served, gets,
  other: (name, req, res) => {
    const u = new URL(name, 'http://x/');
    if (req.method !== 'GET' || u.pathname !== '/forward') return false;
    const q = u.searchParams.get('q') || '';
    forwardGets.push(q);
    if (!state.forwardGen) {
      res.statusCode = 404;
      res.end('404 page not found');
      return true;
    }
    const rows = DESTS.filter(([, , n]) => n.toLowerCase().includes(q.toLowerCase()))
      .map(([id, g, n, shownAs]) => ({ id, group: 'rest', unread: false, html: `${g}<span class="nm">${underline(n, q)}</span>`, name: shownAs }));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ rows }));
    return true;
  },
  action: (b, res, req) => {
    posts.push({ type: req.headers['content-type'], body: b });
    res.statusCode = 202;
    res.end();
    setTimeout(() => slkTakes(b), 20);
  },
});

// ---------- the page ----------
const tab = await browser({ width: 760, height: 900 });
const { cdp, js, shot, size } = tab;
const key = tab.key;
const click = (sel) => tab.click(sel);
const wait = (ms = 300) => sleep(ms);
const q = (ts) => `#m-${ts.replace('.', '\\\\.')}`;
const pick = async (ts) => {
  // A toast may show over the message's text for its few seconds: his
  // press on the text comes once it is gone.
  for (let i = 0; i < 150 && (await confirmed(tab)).length; i++) await sleep(40);
  await click(`${q(ts).replace(/\\\\/g, '\\')} .body p`);
  await wait();
};
// until waits for what a row reads, 6 s at most. slk's answer comes when
// it comes (the stub takes a write 20 ms after it, settles it 150 ms
// later, and the page then fetches the part), and a fixed wait after the
// key missed it on a busy machine. A row that says something did not
// happen still waits a fixed time: nothing can be waited for there.
const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
// answered: slk took every post, settled each write it does not hold,
// and the page has seen every part slk changed.
const answered = () => until(async () => taken === posts.length && (hold || !state.outcomes.some((o) => o[1] === 'pending'))
  && (await js(`(() => { const told = ${JSON.stringify(versions)}; return [...slk.parts].every(([n, p]) => !(n in told) || p.seen >= told[n]); })()`)));
// asks does act, which has the page post type to slk, and waits for that
// post and for slk's answer to reach the page.
const asks = async (type, act) => {
  const n = sent(type).length;
  await act();
  return (await until(() => sent(type).length > n)) && (await answered());
};
// altO presses Alt+O, as a Mac keyboard sends it.
const altO = async () => {
  await tab.seen();
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ø', code: 'KeyO', windowsVirtualKeyCode: 79, text: 'ø', modifiers: 1 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ø', code: 'KeyO', windowsVirtualKeyCode: 79, modifiers: 1 });
};
const menu = () => js(`(() => { const p = document.getElementById('more-menu');
  return { open: !p.hidden, none: p.querySelector('.none')?.textContent || '', back: p.querySelector('.more-back')?.textContent || '',
    rows: [...p.querySelectorAll('.more-row')].map((b) => [b.querySelector('.lab').textContent, b.querySelector('kbd')?.textContent || '', b.classList.contains('apart') ? 'apart' : '', b.querySelector('.sub')?.textContent || '']),
    at: p.querySelector('.more-row.at .lab')?.textContent || '',
    apart: p.querySelector('.more-apart')?.textContent || '',
    order: [...p.children].map((e) => e.className.split(' ')[0]),
    reacted: [...p.querySelectorAll('.more-reacted')].map((r) => r.querySelector('.emoji').textContent + ' ' + r.querySelector('.who-reacted').textContent) }; })()`);
const noteOf = (ts) => js(`document.querySelector('${q(ts)} .note')?.textContent || ''`);
const noteSays = (ts, want) => until(async () => (await noteOf(ts)) === want);
// done says the page's toast says want and nothing is said under ts.
const doneSaid = async (ts, want) => (await confirms(tab, want)) && !(await noteOf(ts));
const said = (ts, want) => until(() => doneSaid(ts, want));
const doneShown = async (ts) => ({ toasts: await confirmed(tab), note: await noteOf(ts) });
const bar = (ts) => js(`[...document.querySelectorAll('${q(ts)} > .acts button')].map((b) => b.dataset.action)`);
const fwd = () => js(`(() => { const s = document.querySelector('.forward-shade'); const a = s.querySelector('.forward-ask');
  return { open: !s.hidden, what: s.querySelector('.forward-what').textContent, of: s.querySelector('.target-of').textContent, focused: document.activeElement === s.querySelector('input'),
    rows: [...s.querySelectorAll('.jump-row')].map((b) => b.textContent), at: s.querySelector('.jump-row.at')?.textContent || '',
    asking: !!a, ask: a?.querySelector('.txt').textContent || '', yesFocused: !!a && document.activeElement === a.querySelector('.yes') }; })()`);
const asking = () => js(`(() => { const a = document.querySelector('.notice.ask-preview'); return a ? { under: a.closest('.msg')?.id, text: a.querySelector('.txt').textContent } : null; })()`);
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
// menuAt waits for the menu to list something under back, the heading of
// one of its lists ('': the menu itself).
const menuAt = (back) => until(async () => { const m = await menu(); return m.open && m.back === back && m.rows.length + m.reacted.length > 0; });
// forwardLists waits for the forward picker to list n conversations.
const forwardLists = (n) => until(async () => (await fwd()).rows.length === n);
const sent = (type) => posts.filter((p) => p.body.type === type);
const last = (type) => sent(type).at(-1)?.body;
const target = (b, ts) => b && b.team === 'T1' && b.channel === 'C1' && b.thread === '1.0' && b.message === ts;

await size(760, 900);
await tab.open(slk.url);
await tab.seen();

// ---------- the bar ----------
await pick('1.0');
const b1 = await bar('1.0');
check('the selected message\'s bar holds Copy link and More', b1.includes('copy') && b1.includes('more'), b1);
check('nothing asks slk before the menu opens', posts.length === 0, posts);

// ---------- the menu: from the bar ----------
await asks('message-more', () => click(`#m-1\\.0 > .acts button[data-action="more"]`));
await menuAt('');
let m = await menu();
check('More on the bar asks slk what the menu offers, naming the message', sent('message-more').length === 1 && target(last('message-more'), '1.0'), posts);
check('the menu lists every row of the message with its key (a thread\'s first message has no Mark unread, as in slk); "Fold messages like this…" and "Folded in this thread…" have none (foldrules.mjs, foldlist.mjs)', JSON.stringify(m.rows.map((r) => r[0] + ' ' + r[1])) === JSON.stringify([
  'Copy text y', 'Copy link Y', 'Copy a code block or URL… c', 'Open #launches in a new herdr tab O', 'Open #launches in a herdr pane to the right Alt+O',
  'Who reacted L', 'Message shortcuts… .', 'Fold messages like this… ', 'Folded in this thread… ', 'Forward… F']), m.rows);
const cover = await js(`(() => { const p = document.getElementById('more-menu').getBoundingClientRect().top; const el = document.getElementById('m-1.0'); return { menu: Math.round(p), bar: Math.round(el.querySelector(':scope > .acts').getBoundingClientRect().bottom), name: Math.round(el.querySelector('.who').getBoundingClientRect().bottom) }; })()`);
check('the menu opens under the bar and the author\'s name, covering neither', cover.menu >= cover.bar && cover.menu >= cover.name, cover);
check('the herdr rows say what opens: a second slk', m.rows[3][3] === 'Starts a second slk there', m.rows[3]);
const caps = await js(`[...document.querySelectorAll('#more-menu kbd')].map((k) => [k.textContent, getComputedStyle(k).fontFamily.startsWith('Menlo') ? 'menlo' : 'label'])`);
// The slk look sets caps in Menlo, but O in the label face, where it
// reads as no zero; the t3 look sets every cap in the system face, as
// T3 does, where O and 0 differ already.
if ((await lookOf(tab)).look === 'slk') check('a cap with the letter O is in the label face, so it reads as no zero; the rest in Menlo', caps.every(([k, f]) => (k.includes('O') ? f === 'label' : f === 'menlo')) && caps.some(([k]) => k === 'O'), caps);
else check('every cap is in the system face', caps.length > 0 && caps.every(([, f]) => f === 'label'), caps);
check('Forward sits apart, under "Cannot be undone", last', m.apart === 'Cannot be undone' && m.rows.at(-1)[2] === 'apart' && m.rows.slice(0, -1).every((r) => !r[2]) && m.order.indexOf('more-apart') === m.order.length - 2, m);
check('the keyboard starts on Copy text, never on a row that cannot be undone', m.at === 'Copy text', m.at);
check('the key line: Move, Choose, Close', JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Move', '↵ Choose', 'Esc Close']), await keyline());
const geo = await js(`(() => { const p = document.getElementById('more-menu').getBoundingClientRect(); const m = document.getElementById('m-1.0').getBoundingClientRect(); return { top: Math.round(p.top - m.top), right: Math.round(m.right - p.right) }; })()`);
check('it opens at the message\'s right edge', geo.right === 0, geo);
await shot('760-more-menu.png');
await key('Escape');
await wait();
check('Esc closes it and sends nothing more', !(await menu()).open && posts.length === 1, posts);

// ---------- the menu: M ----------
await asks('message-more', () => key('M'));
await menuAt('');
check('M opens it on the selected message', (await menu()).open && sent('message-more').length === 2, await menu());
await key('j');
await key('ArrowDown');
check('j and ↓ move down a row', (await menu()).at === 'Copy a code block or URL…', await menu());
await key('k');
check('k moves up', (await menu()).at === 'Copy link', await menu());
await key('M');
await wait();
check('M again closes it', !(await menu()).open, await menu());

// ---------- copy ----------
// y: the text, said only once slk has written it.
hold = true;
await asks('copy', () => key('y'));
let p = last('copy');
check('y has slk copy the message\'s text, naming the message', p?.what === 'text' && target(p, '1.0'), p);
check('... while slk has not written it, the page does not say Copied', !(await noteOf('1.0')).includes('Copied') && !(await confirmed(tab)).some((t) => t.includes('Copied')), await doneShown('1.0'));
release();
check('... once slk says it wrote it: "Copied the text", in a toast', (await said('1.0', 'Copied the text')), await doneShown('1.0'));
mode = 'fail';
await key('y');
check('a copy slk could not make shows its reason, never Copied', (await noteSays('1.0', REASON.copy)), await noteOf('1.0'));
mode = 'ok';
// Y and C: the link, from the menu's key and without it. slk holds its
// answer to Y until the row has read what the page says meanwhile.
await asks('message-more', () => key('M'));
await menuAt('');
hold = true;
await asks('copy', () => key('Y'));
check('Y in the menu closes it and says it asks Slack for the link', !(await menu()).open && (await noteOf('1.0')) === 'Getting the link from Slack…', await noteOf('1.0'));
release();
p = last('copy');
check('... has slk copy the link to the message, and says so once done', p?.what === 'link' && target(p, '1.0') && (await said('1.0', 'Copied the link to this message')), { p, ...(await doneShown('1.0')) });
const links = sent('copy').filter((x) => x.body.what === 'link').length;
await asks('copy', () => key('C'));
check('C copies the link without the menu, as in slk', sent('copy').filter((x) => x.body.what === 'link').length === links + 1, sent('copy'));
await asks('copy', () => click(`#m-1\\.0 > .acts button[data-action="copy"]`));
check('Copy link on the bar does the same', sent('copy').filter((x) => x.body.what === 'link').length === links + 2, sent('copy'));
// c: several pieces are listed; one is copied at once.
await key('c');
await menuAt('Copy from this message');
m = await menu();
check('c on a message with a code block and a URL lists both, numbered', m.open && m.back === 'Copy from this message' && JSON.stringify(m.rows.map((r) => r[0] + ' ' + r[1])) === JSON.stringify(['Code block 1 · 1 line 1', 'URL 2']), m);
await asks('copy', () => key('1'));
p = last('copy');
check('... 1 copies the code block, naming the list it chose from', p?.what === 'piece' && p.piece === 0 && p.pieces === 'aa11' && target(p, '1.0') && (await said('1.0', 'Copied the code block')), { p, ...(await doneShown('1.0')) });
await pick('2.0');
await asks('copy', () => key('c'));
p = last('copy');
check('c on a message with one URL copies it at once', p?.what === 'piece' && p.piece === 0 && p.pieces === 'bb22' && target(p, '2.0') && !(await menu()).open && (await said('2.0', 'Copied the URL')), { p, ...(await doneShown('2.0')) });

// ---------- open in herdr ----------
await pick('3.0');
await asks('open-link-in', () => key('O'));
p = last('open-link-in');
check('O opens the message\'s one Slack link in a new herdr tab', p?.in === 'tab' && p.url === 'https://acme.slack.com/archives/C2/p200' && target(p, '3.0'), p);
check('... and says where, in a toast', (await said('3.0', 'Opened #launches in a new herdr tab')), await doneShown('3.0'));
await asks('open-link-in', altO);
p = last('open-link-in');
check('Alt+O opens it in a herdr pane to the right', p?.in === 'pane' && target(p, '3.0') && (await said('3.0', 'Opened #launches in a new herdr pane to the right')), { p, ...(await doneShown('3.0')) });
await pick('2.0');
const opens = sent('open-link-in').length;
await key('O');
await wait(400);
check('O on a message with no Slack link opens nothing and says why', sent('open-link-in').length === opens && (await noteOf('2.0')) === 'No link in this message opens in slk.', await noteOf('2.0'));

// ---------- who reacted ----------
await pick('1.0');
await key('L');
await menuAt('Who reacted');
m = await menu();
check('L lists who reacted with each emoji, the emoji as the message draws it', m.open && m.back === 'Who reacted' && JSON.stringify(m.reacted) === JSON.stringify(['👀 Owen Pike, Ines Kato, and 1 more', '🎉 Rafa Linde']), m);
check('... and its key line offers nothing to choose: the arrows scroll', JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Scroll', 'Esc Back']), await keyline());
await shot('760-more-reacted.png');
// A list taller than the menu: ↓ and j scroll it, ↑ and k back.
{
  const short = MORE['1.0'].reacted;
  MORE['1.0'].reacted = Array.from({ length: 30 }, (_, i) => ({ emoji: ['eyes', 'tada', 'white_check_mark'][i % 3], count: 3, names: ['Owen Pike', 'Ines Kato', 'Rafa Linde'] }));
  await key('Escape');
  await key('Escape');
  await wait();
  await key('L');
  await until(async () => (await menu()).reacted.length === 30);
  const top = () => js("document.getElementById('more-menu').scrollTop");
  const tall = await js("(() => { const m = document.getElementById('more-menu'); return m.scrollHeight > m.clientHeight; })()");
  const steps = [];
  for (const k of ['ArrowDown', 'ArrowDown', 'j', 'k']) {
    await key(k);
    await wait(30);
    steps.push(await top());
  }
  check('... and a long one scrolls by ↓ and j, back by k', tall && (await menu()).open && steps[0] > 0 && steps[1] > steps[0] && steps[2] > steps[1] && steps[3] < steps[2], { tall, steps });
  // An emoji the message does not draw shows by its name, which is long:
  // the names start after it, never under it.
  const overlap = await js(`[...document.querySelectorAll('#more-menu .more-reacted')].map((r) => { const g = document.createRange(); g.selectNodeContents(r.querySelector('.emoji')); const e = Math.max(...[...g.getClientRects()].map((x) => x.right)); return [r.querySelector('.emoji').textContent, Math.round(e - r.querySelector('.who-reacted').getBoundingClientRect().left), Math.round(e - r.getBoundingClientRect().right)]; }).filter(([, o, out]) => o > 0 || out > 0)`);
  check('... and an emoji shown by its name, :white_check_mark:, sits beside the names, not over them', !overlap.length, overlap);
  await shot('760-more-reacted-long.png');
  // A reactor slk had no name for is listed by her id; slk sends its
  // answer again, under the same id, once Slack says who she is.
  const was = await top();
  MORE['1.0'].reacted[29] = { emoji: 'white_check_mark', count: 3, names: ['Owen Pike', 'Ines Kato', 'Rafa Linde-Okoye'] };
  push('more');
  const last = async () => (await menu()).reacted[29];
  await until(async () => (await last()).endsWith('Rafa Linde-Okoye'), 2000);
  check('... and a name slk sends later, in the same answer, is drawn in the open list, scrolled where it was', (await menu()).open && (await last()).endsWith('Ines Kato, Rafa Linde-Okoye') && (await top()) === was, { last: await last(), was, now: await top() });
  MORE['1.0'].reacted = short;
}
await key('Escape');
await wait();
check('Esc in a list goes back to the menu', (await menu()).open && (await menu()).at === 'Copy text', await menu());
await key('Escape');
await wait();

// ---------- forward ----------
const writes = posts.length;
await key('F');
await forwardLists(3);
let f = await fwd();
check('F opens the forward picker, its field focused, naming the message it forwards', f.open && f.focused && f.what === 'Forward this message' && f.of.startsWith('Nadia Brook: “The build is green again.'), f);
check('... asks slk for its finder\'s list and shows what it offers', last('forward-list') && target(last('forward-list'), '1.0') && JSON.stringify(f.rows) === '["#launches","#field-ops","Lauren Okafor"]', f);
await tab.type('launch');
await until(() => forwardGets.at(-1) === 'launch');
await forwardLists(1);
f = await fwd();
check('typing searches slk\'s list, never Slack', forwardGets.at(-1) === 'launch' && JSON.stringify(f.rows) === '["#launches"]', { forwardGets, f });
await key('Enter');
await wait();
f = await fwd();
check('Enter asks first, naming the destination, with Forward focused', f.asking && f.ask === 'Forward to #launches? It posts there at once and cannot be undone.' && f.yesFocused, f);
check('... and nothing is forwarded yet', !sent('forward').length, sent('forward'));
await shot('760-forward-ask.png');
await key('Escape');
await wait();
f = await fwd();
check('Esc goes back to the list, nothing forwarded', f.open && !f.asking && f.focused && !sent('forward').length, f);
await key('Enter');
await wait();
// slk holds its answer until the row has read what the page says while
// Slack has not answered.
hold = true;
await asks('forward', () => key('Enter'));
check('Enter on the question forwards, and the picker closes', !(await fwd()).open && (await noteOf('1.0')) === 'Forwarding to #launches…', await noteOf('1.0'));
release();
p = last('forward');
check('... slk forwards the message to the one chosen', p?.to === 'C2' && target(p, '1.0') && sent('forward').length === 1, p);
check('... and says so in a toast once Slack took it', (await said('1.0', 'Forwarded to #launches')), await doneShown('1.0'));
mode = 'fail';
await key('F');
await forwardLists(3);
await key('ArrowDown');
await key('Enter');
await wait();
check('the question names the row the keyboard is on', (await fwd()).ask.startsWith('Forward to #field-ops?'), await fwd());
await asks('forward', () => key('Enter'));
check('a forward Slack refused shows its reason', (await noteSays('1.0', REASON.forward)) && last('forward').to === 'C4', await noteOf('1.0'));
mode = 'ok';

// The message leaves the page while the picker asks: the picker ends,
// as every layer whose message is no longer the target (target.js), and
// forwards nothing; once the message is back, F forwards it again.
await key('F');
await forwardLists(3);
await key('Enter');
await wait();
const asked = (await fwd()).asking;
const kept = state.msgs;
state.msgs = state.msgs.filter((m) => m.ts !== '1.0');
push('thread');
await until(async () => !(await fwd()).open);
const forwards = sent('forward').length;
await key('Enter');
await key('Enter');
await wait(300);
f = await fwd();
check('when its message leaves, the picker ends and Enter forwards nothing', asked && !f.open && !f.asking && sent('forward').length === forwards, { asked, f, sent: sent('forward').length - forwards });
// slk took his place away: the page says nothing of it, and his keys
// are the thread's.
check('... and the page says nothing of slk moving: the key line is the thread\'s', !(await js("/Keys held|on its own/.test(document.body.innerText)")) && (await keyline()).includes('jk Move'), await keyline());
state.msgs = kept;
push('thread');
await until(() => js(`!!document.querySelector('${q('1.0')}')`));
await pick('1.0'); // the selection went with the message
await key('F');
await forwardLists(3);
await key('Enter');
await wait();
check('... and once it is back, F and Enter ask again', (await fwd()).asking, await fwd());
await key('Escape');
await key('Escape');
await wait();
check('every write went as JSON', posts.slice(writes).every((x) => x.type === 'application/json'), posts.slice(writes).map((x) => x.type));

// ---------- remove a link preview ----------
await key('x');
await wait(400);
check('x on someone else\'s message removes nothing and says why', (await noteOf('1.0')) === 'You can only remove previews from your own messages.' && !sent('remove-preview').length, await noteOf('1.0'));
await pick('2.0');
await key('M');
await menuAt('');
m = await menu();
check('a reply\'s menu offers Mark unread, through its own action', m.rows.some((r) => r[0] === 'Mark unread' && r[1] === 'U'), m.rows);
check('on your own message with previews the menu offers removing one, apart and last', JSON.stringify(m.rows.slice(-2).map((r) => r[0] + ' ' + r[1] + ' ' + r[2])) === JSON.stringify(['Forward… F apart', 'Remove a link preview… x apart']), m.rows);
await key('x');
await menuAt('Remove which preview?');
m = await menu();
check('x lists the previews, numbered', m.back === 'Remove which preview?' && JSON.stringify(m.rows.map((r) => r[0] + ' ' + r[1] + ' ' + r[3])) === JSON.stringify(['Run 418 summary 1 https://example.com/run', 'https://example.org/log 2 ']), m.rows);
await key('1');
await wait(300);
let a = await asking();
check('choosing one asks under the message, naming it', !(await menu()).open && a?.under === 'm-2.0' && a.text === 'Remove the preview of “Run 418 summary”? It goes for everyone and cannot be brought back.', a);
check('... with Remove focused and its key line', (await js(`document.activeElement?.classList.contains('yes')`)) && JSON.stringify(await keyline()) === JSON.stringify(['↵ Remove', 'Esc Keep']), await keyline());
await shot('760-preview-ask.png');
await key('Escape');
await wait();
check('Esc keeps it: the question goes and nothing is sent', !(await asking()) && !sent('remove-preview').length, await asking());
await key('x');
await menuAt('Remove which preview?');
await key('2');
await wait(300);
// slk holds its answer until the row has read what the page says while
// Slack answers.
hold = true;
await asks('remove-preview', () => key('Enter'));
check('Enter removes it and says so while Slack answers', (await noteOf('2.0')) === 'Removing the preview…', await noteOf('2.0'));
release();
p = last('remove-preview');
check('... slk removes the one chosen, by its id and URL', p?.preview === 2 && p.url === 'https://example.org/log' && target(p, '2.0') && sent('remove-preview').length === 1, p);
check('... and says when it is done, in a toast', (await said('2.0', 'Preview removed. It goes once Slack sends the message again.')), await doneShown('2.0'));

// ---------- All keys ----------
await key('?');
await wait(300);
const sheet = await js(`[...document.querySelectorAll('.allkeys')].map((e) => e.textContent).join(' ')`);
check('All keys lists the message\'s keys', ['More for this message…', 'Copy text', 'Copy link', 'Copy code block or URL', 'Open link in herdr tab', 'Open link in herdr pane', 'Show who reacted', 'Forward', 'Remove a link preview'].every((l) => sheet.includes(l)), sheet);
await key('Escape');
await wait();

// ---------- a message's files, in the menu ----------
// The files' actions (files.js, viewer.js) have no button on the bar:
// the menu lists them, with their keys, as it lists Mark unread.
state.msgs[2].body += '<figure><div class="shot"><img src="img/F1-360" width="360" height="240" alt="pier-map.png" data-full="F1-orig" data-file="file-F1"></div></figure>'
  + '<div class="file"><span class="fname"><a class="dl" href="file/file-F2" download="pier-notes.csv">pier-notes.csv</a></span></div>';
push('thread');
await until(() => js(`!!document.querySelector('${q('3.0')} figure img')`));
await pick('3.0');
await key('M');
await until(async () => (await menu()).rows.some((r) => r[0] === 'View image'));
m = await menu();
check('on a message with files the menu lists View image and Download with their keys', ['View image v', 'Download d'].every((r) => m.rows.some((x) => x[0] + ' ' + x[1] === r)), m.rows);
await key('v');
await wait(300);
check('... and v there opens the viewer, closing the menu', !(await menu()).open && (await js(`!document.querySelector('.viewer').hidden`)), await menu());
await key('Escape');
await wait();

// ---------- 1440 ----------
await size(1440, 900);
await pick('1.0');
await key('M');
await menuAt('');
await shot('1440-more-menu.png');
await key('L');
await menuAt('Who reacted');
await shot('1440-more-reacted.png');
await key('Escape');
await key('Escape');
await key('F');
await forwardLists(3);
await key('Enter');
await wait();
await shot('1440-forward-ask.png');
await key('Escape');
await key('Escape');
await wait();
await pick('2.0');
await key('x');
await menuAt('Remove which preview?');
await key('1');
await wait(300);
await shot('1440-preview-ask.png');
await key('Escape');

check('no script errors', tab.scriptErrors().length === 0, tab.scriptErrors());
done();
// page-test: areas=composer
