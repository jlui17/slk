// People: a person's card (a mention, an author's name, K) and New
// message (the list header's pencil, Ctrl+N), their keys and clicks,
// what they send slk and what they show of its answers. What slk puts on
// the card, and who its picker offers in which order, the Go tests hold
// to slk's own; here the stub answers as internal/gui draws. Run on
// lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/people.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, clipboardOf, confirmed, confirms } from './lib.mjs';

const ACTIVE = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.5" class="fill"/></svg>';
const AWAY = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.25"/></svg>';
const people = {
  U1: { name: 'Nadia Brook', handle: 'nadia', presence: 'active', title: 'Kiosk lead', email: 'nadia@tidewater.example', time: '9:41 AM (Pacific Time)', status: '🚲 Riding to the depot', huddle: true },
  U3: { name: 'Owen Pike', handle: 'owen', presence: 'away', title: '', email: '', time: '12:41 PM (Eastern Time)', status: '', huddle: false },
};
for (const [i, n] of ['Priya Shah', 'Lauren Okafor', 'Ines Okafor', 'Sam Reyes', 'Tom Ruiz', 'Ada Moss', 'Kai Lund', 'Bea Cole', 'Rafe Long'].entries()) {
  people[`U${10 + i}`] = { name: n, handle: n.split(' ')[0].toLowerCase(), presence: '', title: '', email: '', time: '', status: '', huddle: false };
}

const state = {
  outcomes: [], // [id, state, reason, what a copy copied]
  card: '', // the profile part
  cardWaits: false, // slk has not drawn the card it was asked for yet
  gen: 0, // the people part's version, 0 before slk fed it
  open: 'done', // how slk answers open-direct-message: done, busy, refused
};
const msg = (ts, uid, body) => `<article class="msg" id="m-${ts}"><time class="time" title="Today">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(people[uid].name)}</span></div><div class="body">${body}</div></div></article>`;
const mention = (uid, label) => `<button type="button" class="mention" data-user="${uid}">@${esc(label)}</button>`;
const parts = {
  list: () => fs.readFileSync(fixture('list', 'list-c1.html'), 'utf8'),
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Nadia Brook</span></div>',
  thread: () => '<div class="msgs" data-team="T1" data-thread="C1/1.0"><div class="day" id="d-1.0">Today</div>'
    + msg('1.0', 'U1', `<p>The new kiosk screens are in. ${mention('U3', 'Owen Pike')} can you check the copy?</p>`)
    + msg('2.0', 'U3', `<p>On it. ${mention('U99', 'someone-gone')} wrote the first draft.</p>`)
    + '</div>',
  box: () => '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-blocked="" data-also="Also send to #kiosk-app"></div>',
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why, copied]) => `<i data-id="${esc(id)}" data-state="${st}"${copied ? ` data-copied="${esc(copied)}"` : ''}>${esc(why || '')}</i>`).join('') + '</div>',
  profile: () => state.card,
  people: () => (state.gen ? `<i data-team="T1" data-gen="${state.gen}"></i>` : ''),
};

// card is the profile part as gui.renderCard draws it.
function card(id, uid, { loading = false, name, url = `https://tidewater.slack.com/team/${uid}` } = {}) {
  const p = people[uid];
  const nm = name ?? p.name;
  let h = `<div class="pcard" data-id="${esc(id)}" data-team="T1" data-user="${uid}" data-name="${esc(nm)}" data-email="${!!p.email && !loading}" data-huddle="${p.huddle}" data-url="${esc(url)}">`;
  h += `<div class="pc-head"><h2 class="pc-name">${esc(nm)}</h2>`;
  if (p.presence) h += `<span class="pc-pres">${p.presence === 'active' ? ACTIVE : AWAY}<span>${p.presence === 'active' ? 'Active' : 'Away'}</span></span>`;
  h += `</div><p class="pc-sub">@${esc(p.handle)}</p>`;
  if (p.title) h += `<p class="pc-title">${esc(p.title)}</p>`;
  if (p.huddle || p.status) h += `<div class="pc-status">${p.huddle ? '<p class="pc-row">🎧 In a huddle</p>' : ''}${p.status ? `<p class="pc-row">${esc(p.status)}</p>` : ''}</div>`;
  if (loading) h += '<p class="pc-wait">Loading profile…</p>';
  else h += `<dl class="pc-details">${p.time ? `<dt>Local time</dt><dd>${esc(p.time)}</dd>` : ''}${p.email ? `<dt>Email</dt><dd>${esc(p.email)}</dd>` : ''}</dl>`;
  return h + '</div>';
}

// The huddle link slk copies for Nadia's card.
const HUDDLE = 'https://app.slack.com/huddle/T1/C77';
const posts = [];
const later = (fn, ms = 60) => setTimeout(fn, ms);
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    posts.push(b);
    res.statusCode = 202;
    res.end();
    const settle = (st, why, copied) => {
      // One outcome per request, as slk keeps them: a later state replaces it.
      state.outcomes = state.outcomes.filter(([id]) => id !== b.id);
      state.outcomes.push([b.id, st, why, copied]);
      s.push('outcomes');
    };
    if (b.type === 'profile') {
      if (b.user === 'U99') return settle('refused', 'That message does not mention that person, so slk shows no profile.');
      const uid = b.user || (b.message === '2.0' ? 'U3' : 'U1');
      if (state.cardWaits) return;
      state.card = card(b.id, uid, { loading: true });
      settle('done');
      s.push('profile');
      later(() => {
        if (state.card.includes(`data-id="${b.id}"`)) {
          state.card = card(b.id, uid);
          s.push('profile');
        }
      }, 120);
      return;
    }
    if (b.type === 'copy-profile') {
      settle('pending');
      // slk gives the page the huddle link it copied; the email the page
      // takes from the card.
      return later(() => settle('done', '', b.what === 'huddle' ? HUDDLE : ''));
    }
    if (b.type === 'people-list') {
      state.gen++;
      settle('done');
      return later(() => s.push('people'), 20);
    }
    if (b.type === 'open-direct-message') {
      if (state.open === 'refused') return settle('refused', 'slk is still opening another conversation. Try again in a moment.');
      settle('pending');
      return later(() => settle('done', state.open === 'busy' ? `Opened the conversation with ${b.names.join(', ')}. slk did not switch to it because you are busy in the terminal.` : ''), 150);
    }
    settle('pending');
  },
  other(name, req, res) {
    if (!name.startsWith('people?')) return false;
    if (!state.gen) {
      res.statusCode = 404;
      res.end();
      return true;
    }
    const q = new URL(name, 'http://x/').searchParams.get('q').toLowerCase();
    const rows = Object.entries(people).filter(([, p]) => p.name.toLowerCase().includes(q)).map(([id, p]) => ({
      id, name: p.name,
      html: `<span class="g" aria-hidden="true"></span><span class="nm">${esc(p.name)}</span><span class="sec">@${esc(p.handle)}</span>`,
    }));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ team: 'T1', rows }));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const clipboard = clipboardOf(page);
await page.open(s.url);
await sleep(600);

const sent = (type) => posts.filter((p) => p.type === type);
const last = (type) => sent(type).at(-1);
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const C = () => js(`(() => {
  const s = document.querySelector('.card-shade');
  const shown = (d) => { const b = s.querySelector('[data-do="' + d + '"]'); return !b.hidden; };
  return {
    open: !s.hidden,
    name: s.querySelector('.pc-name')?.textContent || '',
    pres: s.querySelector('.pc-pres')?.textContent || '',
    shape: !!s.querySelector('.pc-pres svg'),
    rows: [...s.querySelectorAll('.pc-body p, .pc-body dt, .pc-body dd')].map((e) => e.textContent),
    buttons: ['message', 'slack', 'email', 'huddle'].filter(shown),
    drawn: ['message', 'slack', 'email', 'huddle'].filter((d) => s.querySelector('[data-do="' + d + '"]').getClientRects().length > 0),
    href: s.querySelector('[data-do="slack"]').getAttribute('href'),
    rel: s.querySelector('[data-do="slack"]').rel,
    note: s.querySelector('.pc-note').textContent,
    focus: document.activeElement?.dataset?.do || (s.contains(document.activeElement) ? 'panel' : ''),
  };
})()`);
const P = () => js(`(() => {
  const s = document.querySelector('.pick-shade');
  return {
    open: !s.hidden,
    rows: [...s.querySelectorAll('.pk-row')].map((b) => b.dataset.id),
    at: s.querySelector('.pk-row.at')?.dataset.id,
    picked: [...s.querySelectorAll('.pk-row[aria-selected="true"]')].map((b) => b.dataset.id),
    ticks: [...s.querySelectorAll('.pk-row')].filter((b) => getComputedStyle(b.querySelector('.pk-tick')).display !== 'none').map((b) => b.dataset.id),
    chips: [...s.querySelectorAll('.pk-chip')].map((b) => b.textContent),
    openText: s.querySelector('.pk-foot').hidden ? '' : s.querySelector('.pk-open').textContent.trim(),
    onOpen: document.activeElement === s.querySelector('.pk-open'),
    inField: document.activeElement === s.querySelector('input'),
    note: s.querySelector('.pk-note').textContent,
  };
})()`);
const blur = () => js('document.activeElement?.blur?.()');

// ---------- the card ----------

// A click on a mention asks slk for that person's card, naming the
// message; the card waits for slk's, then shows its rows and buttons.
await page.click('#m-1\\.0 button.mention[data-user="U3"]');
await until(async () => (await C()).name === 'Owen Pike');
let c = await C();
check('a click on @Owen Pike asks slk for his card, naming the message', JSON.stringify([last('profile')?.team, last('profile')?.channel, last('profile')?.thread, last('profile')?.message, last('profile')?.user]) === JSON.stringify(['T1', 'C1', '1.0', '1.0', 'U3']), last('profile'));
await until(async () => (await C()).rows.includes('Local time'));
c = await C();
check("... and the card shows slk's rows: name, Away with its ring, handle, local time", c.open && c.pres === 'Away' && c.shape && c.rows.includes('@owen') && c.rows.includes('12:41 PM (Eastern Time)'), c);
check('... with Message and Open in Slack, and no copy buttons for an email and a huddle he has not', JSON.stringify(c.buttons) === JSON.stringify(['message', 'slack']), c.buttons);
check('... Open in Slack is his profile in Slack, in a new tab with no opener', c.href === 'https://tidewater.slack.com/team/U3' && c.rel === 'noopener noreferrer', c);
check("... and the key line is the card's", JSON.stringify(await keyline()) === JSON.stringify(['m Message', 'o Open in Slack', 'Esc Close']), await keyline());
const before = posts.length;
await page.key('e');
await page.key('c');
await page.key('j');
await page.key('r');
await sleep(100);
check('e and c without the buttons, and the page\'s j and r, send nothing under the card', posts.length === before && (await C()).open, posts.slice(before));
await page.key('Escape');
check('Esc closes the card', !(await C()).open);

// The author's name, and K on the selected message: the author's card.
await page.click('#m-1\\.0 .who .name');
await until(async () => (await C()).rows.includes('Local time'));
c = await C();
check("a click on Nadia Brook's name asks for the message's author", last('profile')?.user === '' && last('profile')?.message === '1.0', last('profile'));
check('... her card: Active with its filled dot, title, huddle, status, email', c.pres === 'Active' && c.shape && ['Kiosk lead', '🎧 In a huddle', '🚲 Riding to the depot', 'nadia@tidewater.example'].every((r) => c.rows.includes(r)), c.rows);
check('... and all four buttons', JSON.stringify(c.buttons) === JSON.stringify(['message', 'slack', 'email', 'huddle']), c.buttons);

// e copies through slk; a toast says so once slk did.
check('(the clipboard is marked before e)', (await clipboard.mark('before e')) === 'ok', '');
await page.key('e');
await until(() => confirms(page, 'Copied the email'));
check('e asks slk to copy her email, and a toast says "Copied the email" once slk did', JSON.stringify([last('copy-profile')?.team, last('copy-profile')?.user, last('copy-profile')?.what]) === JSON.stringify(['T1', 'U1', 'email']) && (await confirms(page, 'Copied the email')) && !(await C()).note, [last('copy-profile'), await confirmed(page), (await C()).note]);
check('... and the email the card shows is on the clipboard', (await clipboard.read()) === 'nadia@tidewater.example', await clipboard.read());
await page.key('c');
await until(() => confirms(page, 'Copied huddle link'));
check('c copies the huddle link the same way', last('copy-profile')?.what === 'huddle' && (await confirms(page, 'Copied huddle link')) && !(await C()).note, [last('copy-profile'), await confirmed(page)]);
check('... and the link slk gave is on the clipboard', (await clipboard.read()) === HUDDLE, await clipboard.read());

// The focus stays on a button across a part update; Enter presses it.
await page.key('Tab');
await page.key('Tab');
const was = (await C()).focus;
people.U1.status = '🍜 At lunch';
state.card = card(state.card.match(/data-id="([^"]*)"/)[1], 'U1');
s.push('profile');
await until(async () => (await C()).rows.includes('🍜 At lunch'));
c = await C();
check('the card keeps the cursor on Open in Slack across an update', was === 'slack' && c.focus === 'slack', { was, c: c.focus });
await page.key('Tab');
await page.key('Tab');
const n0 = sent('copy-profile').length;
await page.key('Enter');
await until(() => sent('copy-profile').length > n0);
check('Tab to Copy huddle link and Enter presses it', last('copy-profile')?.what === 'huddle' && sent('copy-profile').length === n0 + 1, last('copy-profile'));

// m opens the direct message with her, naming her by slk's name; the
// card closes once slk has switched to it.
await page.key('m');
await until(async () => !(await C()).open);
check("m asks slk to open the DM with her by slk's name, and the card closes once slk did", JSON.stringify([last('open-direct-message')?.users, last('open-direct-message')?.names, last('open-direct-message')?.team]) === JSON.stringify([['U1'], ['Nadia Brook'], 'T1']) && !(await C()).open, last('open-direct-message'));

// K on the selected message.
await page.asReader(`(() => { const el = document.getElementById('m-2.0'); select(el); document.activeElement?.blur?.(); slk.keyline(); })()`);
check('K is on the key line as Profile', (await keyline()).includes('K Profile'), await keyline());
await page.key('K');
await until(async () => (await C()).name === 'Owen Pike');
check("K asks for the selected message's author", last('profile')?.user === '' && last('profile')?.message === '2.0', last('profile'));
await page.key('K');
check('K again closes the card', !(await C()).open);

// Enter on a mention the cursor is on, which he put it on (a script's
// focus is none of his: the page holds his next key, saying slk moved).
await page.asReader(`document.querySelector('#m-1\\\\.0 button.mention').focus()`);
await page.key('Enter');
await until(async () => (await C()).open);
check('Enter on a focused mention opens its card', last('profile')?.user === 'U3' && (await C()).open, last('profile'));
await page.key('q');
check('q closes it', !(await C()).open);

// A card slk drops (the workspace changed) closes.
await page.click('#m-1\\.0 button.mention[data-user="U3"]');
await until(async () => (await C()).name === 'Owen Pike');
state.card = '';
s.push('profile');
await until(async () => !(await C()).open);
check('the card closes when slk drops it', !(await C()).open);
await page.endHold(); // slk closing the card he was in holds the keys until he goes on

// A button that cannot act is not drawn: none before slk's card came,
// and no Open in Slack for a person slk has no link for. o and a click
// where it would be leave the card open.
state.cardWaits = true;
await page.click('#m-1\\.0 .who .name');
await until(async () => (await C()).open);
await sleep(150);
c = await C();
await page.shot('people-card-waiting-1440.png');
check("before slk's card came the card draws no button, and its key line names only Close", c.open && c.drawn.length === 0 && JSON.stringify(await keyline()) === JSON.stringify(['Esc Close']), { drawn: c.drawn, keys: await keyline() });
await page.key('o');
check('... and o leaves it open', (await C()).open);
state.cardWaits = false;
state.card = card(last('profile').id, 'U1', { url: '' });
s.push('profile');
await until(async () => (await C()).rows.includes('Local time'));
c = await C();
await sleep(150);
await page.shot('people-card-no-link-1440.png');
check('the card of a person slk has no link for draws Message and the copy buttons, and no Open in Slack', JSON.stringify(c.drawn) === JSON.stringify(['message', 'email', 'huddle']) && !(await keyline()).includes('o Open in Slack'), { drawn: c.drawn, keys: await keyline() });
await page.key('Escape');

// A hostile name is text. The card's name comes before its rows
// (Loading profile…): the hostile one replaces the card once its rows
// came, or the stub's rows, 120 ms after the request, would replace it.
await page.click('#m-1\\.0 button.mention[data-user="U3"]');
await until(async () => (await C()).rows.includes('Local time'));
state.card = card(state.card.match(/data-id="([^"]*)"/)[1], 'U3', { name: '<img src=x onerror="window.hit=1">Owen' });
s.push('profile');
await until(async () => (await C()).name.startsWith('<img'));
check('a name with markup shows as text', (await js(`!document.querySelector('.card-shade img') && !window.hit`)) && (await C()).name === '<img src=x onerror="window.hit=1">Owen');
await page.key('Escape');
await page.size(760, 900);
await page.click('#m-1\\.0 .who .name');
await until(async () => (await C()).rows.includes('Local time'));
await sleep(150);
await page.shot('people-card-760.png');
await page.key('Escape');
await page.size(1440, 900);
await page.click('#m-1\\.0 .who .name');
await until(async () => (await C()).rows.includes('Local time'));
await sleep(150);
await page.shot('people-card-1440.png');
await page.key('Escape');

// slk refusing a card: no card, and the reason under the message.
await page.click('#m-2\\.0 button.mention[data-user="U99"]');
await until(() => js(`!!document.querySelector('#m-2\\\\.0 > .main > .note')`));
check("slk's refusal shows under the message, and no card stays open", !(await C()).open && (await js(`document.querySelector('#m-2\\\\.0 > .main > .note').textContent`)) === 'That message does not mention that person, so slk shows no profile.');

// ---------- New message ----------

// The pencil sits at the right of the list's header, beside the
// workspace's name, and is back after the list is swapped.
// P1.5: in the t3 look's Slack view the sidebar shows the name, and the
// list's header row is "Slack" (picker.js): the pencil sits at its right.
const pen = () => js(`(() => { const b = document.querySelector('#list .ls > .ws > .new-msg'); const ws = b?.parentElement; if (!b) return null; const head = document.querySelector('#list .sl-head'); const r = b.getBoundingClientRect(), w = (head?.getClientRects().length ? head : ws).getBoundingClientRect(); return { n: document.querySelectorAll('#list .new-msg').length, label: b.getAttribute('aria-label'), name: ws.textContent, right: Math.round(w.right - r.right), inside: r.top >= w.top && r.bottom <= w.bottom }; })()`);
let p = await pen();
check('the list header has one New message pencil, at its right, and the name is unchanged', p?.n === 1 && p.label === 'New message' && p.name === 'Tidewater Bikes' && p.right < 16 && p.inside, p);
s.push('list');
await sleep(250);
p = await pen();
check('... and it is back after the list is swapped', p?.n === 1 && p.name === 'Tidewater Bikes', p);

await page.click('#list .new-msg');
await until(async () => (await P()).rows.length > 0);
let k = await P();
check('the pencil opens the picker: slk is asked for its people, and they show', last('people-list')?.team === 'T1' && k.open && k.inField && k.rows.length === 11 && k.at === 'U1', k);
check("... and the key line is the picker's", JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Move', 'Tab Pick', '↵ Open', 'Esc Close']), await keyline());
await page.type('ow');
await until(async () => (await P()).rows.join() === 'U3');
check('typing searches slk\'s list', (await P()).rows.join() === 'U3');
const nOpen = sent('open-direct-message').length;
await page.key('Enter');
await until(async () => !(await P()).open);
check('Enter with nobody picked opens the DM with the row, and the picker closes once slk switched', JSON.stringify(last('open-direct-message')?.users) === '["U3"]' && JSON.stringify(last('open-direct-message')?.names) === '["Owen Pike"]' && sent('open-direct-message').length === nOpen + 1, last('open-direct-message'));

// Ctrl+N; Tab picks, a click picks, Enter goes to Open, which names
// them; Enter there opens the group.
await blur();
await page.mouse(5, 5);
await page.key('n', { ctrl: true });
await until(async () => (await P()).rows.length === 11);
await page.key('Tab');
await page.key('ArrowDown');
await page.key('Tab');
await page.click('.pk-row[data-id="U10"]');
k = await P();
check('Ctrl+N opens it; Tab and a click pick, each row ticked and a chip', JSON.stringify(k.picked) === '["U1","U3","U10"]' && JSON.stringify(k.ticks) === '["U1","U3","U10"]' && JSON.stringify(k.chips) === '["Nadia Brook","Owen Pike","Priya Shah"]' && k.inField, k);
check('... and the Open button names them', k.openText === 'Open a group message with Nadia Brook, Owen Pike and Priya Shah ↵', k.openText);
await page.click('.pk-row[data-id="U10"]');
await page.key('Backspace');
k = await P();
check('a second click picks off, and Backspace in the empty field drops the last pick', JSON.stringify(k.picked) === '["U1"]' && JSON.stringify(k.chips) === '["Nadia Brook"]' && k.openText.startsWith('Open a direct message with Nadia Brook'), k);
await page.key('ArrowDown');
const second = (await P()).at;
await page.key('Tab');
const nGroup = sent('open-direct-message').length;
await page.key('Enter');
k = await P();
check('Enter with two picked goes to Open and sends nothing', k.onOpen && k.open && sent('open-direct-message').length === nGroup, k);
check("... and the key line is Open's", JSON.stringify(await keyline()) === JSON.stringify(['↵ Open', 'Esc Back']), await keyline());
await page.key('Escape');
check('Esc on Open goes back to the field', (await P()).inField);
await page.key('Enter');
await page.key('Enter');
await until(async () => (await P()).note === 'Opening…');
check('Enter on Open asks slk for the group, by slk\'s names', JSON.stringify(last('open-direct-message')?.users) === JSON.stringify(['U1', second]) && JSON.stringify(last('open-direct-message')?.names) === JSON.stringify(['Nadia Brook', people[second].name]) && sent('open-direct-message').length === nGroup + 1, last('open-direct-message'));
await until(async () => !(await P()).open);
check('... and closes once slk opened it', !(await P()).open);

// At most eight.
await blur();
await page.mouse(5, 5);
await page.key('n', { ctrl: true });
await until(async () => (await P()).rows.length === 11);
for (let i = 0; i < 9; i++) {
  await page.key('Tab');
  await page.key('ArrowDown');
}
k = await P();
check('a ninth pick is refused, and the picker says why', k.picked.length === 8 && k.note === 'A group message holds 8 people besides you at most.', k);
await page.size(760, 900);
await sleep(150);
// Eight names wrap the open button's words to a second line: the lines
// keep a reading gap, and the button grows to hold them.
const openFit = await js(`(() => { const b = document.querySelector('.pk-open'); const c = getComputedStyle(b); return { lines: Math.round(b.clientHeight / parseFloat(c.lineHeight)), line: parseFloat(c.lineHeight), size: parseFloat(c.fontSize), scroll: b.scrollHeight, client: b.clientHeight }; })()`);
check('the open button\'s wrapped lines keep a reading gap', openFit.line >= 1.35 * openFit.size && openFit.scroll <= openFit.client, openFit);
await page.shot('people-picker-760.png');
await page.size(1440, 900);
await sleep(150);
await page.shot('people-picker-1440.png');

// slk refusing, and slk opening without switching.
await page.key('Escape');
await blur();
await page.mouse(5, 5);
await page.key('n', { ctrl: true });
await until(async () => (await P()).rows.length === 11);
state.open = 'refused';
await page.key('Enter');
await until(async () => (await P()).note.includes('Try again'));
check("slk's refusal stays in the open picker", (await P()).open && (await P()).note === 'slk is still opening another conversation. Try again in a moment.', await P());
await page.endHold(); // slk refusing his own switch holds the keys until he goes on
state.open = 'busy';
await page.key('Enter');
await until(async () => !(await P()).open);
const said = await confirmed(page);
check('opened while the terminal is busy: the picker closes and slk\'s words show in a toast', said.includes('Opened the conversation with Nadia Brook. slk did not switch to it because you are busy in the terminal.'), said);
state.open = 'done';

// The picker's field keeps the page's keys.
await blur();
await page.mouse(5, 5);
await page.key('n', { ctrl: true });
await until(async () => (await P()).rows.length === 11);
const nAll = posts.length;
for (const c of 'jkKDrq') await page.key(c);
k = await P();
check('page keys typed in the field are text, and send nothing', k.open && (await js(`document.querySelector('.pick-shade input').value`)) === 'jkKDrq' && posts.length === nAll, posts.slice(nAll));
await page.key('Escape');
check('Esc closes the picker', !(await P()).open);

// A long name beside a long handle: the handle is cut first, and the
// name shows whole while it takes no more than three quarters of the row.
people.U20 = { name: 'Wilhelmina Castellanos-Okonkwo', handle: 'wilhelmina.castellanos.okonkwo.field.operations.emea.north', presence: '', title: '', email: '', time: '', status: '', huddle: false };
for (let i = 0; i < 3; i++) await page.key('Escape');
await page.click('#list .new-msg');
await until(async () => (await P()).open);
await page.type('Wilhelmina');
await until(async () => (await P()).rows.join() === 'U20');
const longRow = await js(`(() => { const r = document.querySelector('.pick-shade .pk-row[data-id="U20"]'); const nm = r.querySelector('.nm'), sec = r.querySelector('.sec');
  return { nameCut: nm.scrollWidth > nm.clientWidth + 1, handleCut: sec.scrollWidth > sec.clientWidth + 1, nameW: nm.clientWidth, rowW: r.clientWidth }; })()`);
check('New message: a long name shows whole beside a long handle, which is cut', !longRow.nameCut && longRow.handleCut, longRow);
await page.key('Escape');

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
