// Your status and presence (presence.js): the control in the list's
// footer, slk's status menu over the list, its "Set a status" form with
// the page's emoji picker, and the snooze's minutes. The presence part
// is internal/gui's own rendering of invented states (fixture/presence).
// Run on lib.mjs's stub and headless Chrome.
//
//   node tools/pagetest/presence.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, unreadable } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const state = {
  presence: 'active', outcomes: [], emojiGen: 0,
  thread: false, // slk shows a thread (the thread box with it)
  // How slk answers the next presence or set-status: [state, reason],
  // and the presence it then shows.
  answer: ['done', ''], then: null,
};
const fxThread = (name) => fs.readFileSync(fixture('merged', state.thread ? 'thread' : 'nothread', name), 'utf8');
const parts = {
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => fxThread('head.html'),
  thread: () => fxThread('thread.html'),
  box: () => fxThread('box.html'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  presence: () => fs.readFileSync(fixture('presence', `${state.presence}.html`), 'utf8'),
  emoji: () => (state.emojiGen ? `<i data-gen="${state.emojiGen}"></i>` : ''),
};
const EMOJI = [
  { name: 'bike', react: 'bike', html: '🚲' },
  { name: 'coffee', react: 'coffee', html: '☕' },
  { name: 'shipit', react: 'shipit', html: '<img class="emoji" src="img/gui-shipit" alt=":shipit:">' },
];

const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'presence-open') return;
    if (b.type === 'status-emoji-list') {
      state.emojiGen++;
      state.outcomes.push([b.id, 'done']);
      return s.push('emoji', 'outcomes');
    }
    state.outcomes.push([b.id, 'pending']);
    s.push('outcomes');
    const [st, why] = state.answer;
    setTimeout(() => {
      state.outcomes = state.outcomes.map((o) => (o[0] === b.id ? [b.id, st, why] : o));
      if (state.then) state.presence = state.then;
      s.push('outcomes', 'presence');
    }, 400);
  },
  other(name, req, res) {
    const u = new URL(name, 'http://x/');
    if (req.method === 'GET' && u.pathname === '/emoji') {
      const q = u.searchParams.get('q') || '';
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ used: 0, emoji: EMOJI.filter((e) => e.name.includes(q)) }));
      return true;
    }
    if (req.method === 'GET' && u.pathname.startsWith('/img/')) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="6" fill="#93bbf0"/></svg>');
      return true;
    }
    return false;
  },
});

const page = await browser({ width: 1440, height: 900 });
const { js, shot } = page;
// snap takes a screenshot with the mouse in the window's top right
// corner, away from every menu: Chrome moves the page's mouse when it
// captures, and a menu row under it would take the keyboard's place.
const snap = async (name) => {
  const w = await js('innerWidth');
  await page.mouse(w - 20, 20);
  await shot(name);
};
await page.open(s.url);
await sleep(800);

const until = async (fn, ms = 3000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
const isOpen = () => js("!document.querySelector('.me-menu').hidden");
const posted = (type) => s.posts.filter((p) => p.type === type);
const rowsAt = () => js("[...document.querySelectorAll('.me-menu .me-row')].findIndex((r) => r.classList.contains('at'))");
const atLabel = () => js("document.querySelector('.me-menu .me-row.at')?.dataset.label");
const noteOf = () => js("(() => { const n = document.querySelector('.me-menu .me-note'); return [n.dataset.kind || '', n.textContent]; })()");
const face = () => js("document.querySelector('#list .me-pick')?.innerText.replace(/\\s+/g, ' ').trim()");
// P1.5: under 900 px the t3 look's Slack view shows one column, the
// keyboard's (spec 8), and by the time a menu opens the keyboard can be
// back in the conversation: h brings Slack's list, with the control at
// its foot, in.
const toList = async () => {
  for (let i = 0; i < 3 && await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack' && frameEl.dataset.room !== 'list'"); i++) {
    await page.key('h');
    await sleep(100);
  }
};
const openMenu = async () => {
  if (!(await isOpen())) {
    await toList();
    await page.click('#list .me-pick');
  }
  await until(isOpen);
};
const closeMenu = async () => {
  if (await isOpen()) {
    await js('document.activeElement?.blur?.()');
    await page.key('Escape');
  }
  await until(async () => !(await isOpen()));
};

// ---------- the control ----------

await toList();

for (const w of [1440, 760]) {
  await page.size(w, 900);
  const geo = await js(`(() => {
    const l = document.getElementById('list').getBoundingClientRect();
    const f = document.querySelector('#list .me-foot')?.getBoundingClientRect();
    return f && [Math.round(f.bottom - l.bottom), Math.round(f.left - l.left), Math.round(l.right - f.right)];
  })()`);
  check(`at ${w}, the control sits at the list's foot, its full width`, !!geo && Math.abs(geo[0]) <= 1 && geo[1] === 0 && geo[2] <= 1, geo);
  check(`at ${w}, it says Active and No status beside the filled shape`, (await face()) === 'Active No status'
    && (await js("!!document.querySelector('#list .me-pick .me-pres .g svg circle.fill')")), await face());
  await snap(`${w}-status-rest.png`);
}
await page.size(1440, 900);

// ---------- the menu ----------

await page.click('#list .me-pick');
await until(isOpen);
const groups = await js("[...document.querySelectorAll('.me-menu .me-group')].map((g) => g.getAttribute('aria-label'))");
check('a click opens slk\'s menu, its rows in groups, the keyboard on Active, Active marked current',
  groups.join() === 'Presence,Status,Recent,Do not disturb' && (await atLabel()) === 'Active'
  && (await js("document.querySelector('.me-menu .me-row[aria-current]')?.dataset.label")) === 'Active'
  && (await js("document.querySelector('#list .me-pick').getAttribute('aria-expanded')")) === 'true', groups);
check('opening asks slk to fetch the recent statuses', posted('presence-open').length === 1 && posted('presence-open')[0].team === 'T1', posted('presence-open'));
const box = await js(`(() => {
  const m = document.querySelector('.me-menu').getBoundingClientRect();
  const p = document.querySelector('#list .me-pick').getBoundingClientRect();
  return [Math.round(m.top), Math.round(m.bottom), Math.round(p.top), Math.round(m.right), innerWidth];
})()`);
check('the menu opens above the control, inside the window', box[0] >= 0 && box[1] <= box[2] && box[3] <= box[4], box);
await snap('1440-status-menu.png');
const line = await js("[...document.getElementById('hints').children].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
check('the key line names the menu\'s keys', line.join('|') === '↑↓ Move|↵ Choose|Esc Close', line);

// ↓ j k move; Enter on Away asks for Away by slk's label, and the menu
// waits for Slack before it closes.
await page.key('ArrowDown');
await page.key('j');
await page.key('k');
const moved = await atLabel();
state.answer = ['done', ''];
state.then = 'away';
const before = s.posts.length;
await page.key('Enter');
await until(() => s.posts.length > before);
const sent = s.posts.at(-1);
await sleep(100);
const waitingNow = [await isOpen(), await noteOf(), await js("document.querySelector('.me-menu .me-row[data-kind=\"away\"]').getAttribute('aria-busy')"), await js("[...document.querySelectorAll('.me-menu *')].filter((e) => !e.children.length && /Waiting for Slack/.test(e.textContent)).length")];
check('↓ j k move, and Enter on Away sends slk\'s row by kind and label', moved === 'Away' && sent.type === 'presence' && sent.kind === 'away' && sent.label === 'Away' && sent.team === 'T1', { moved, sent });
const waitingQuiet = await js(unreadable('.me-menu'));
await snap('1440-status-waiting.png');
check('while Slack has not answered, the menu, "Waiting for Slack…" too, reads at 4.5:1', !waitingQuiet.length, waitingQuiet);
check('while Slack has not answered, the menu stays and its row says so, once', waitingNow[0] && !waitingNow[1][1] && waitingNow[2] === 'true' && waitingNow[3] === 1, waitingNow);
await until(async () => !(await isOpen()));
await sleep(100);
check('once slk says it took, the menu closes and the control says Away', !(await isOpen()) && (await face()) === 'Away No status', await face());

// Ctrl+S opens and closes it, as in slk; any other key closes it and
// does nothing else. (The cursor is on the control he pressed, as in a
// browser.)
await page.key('s', { ctrl: true });
const byKey = await isOpen();
await page.key('s', { ctrl: true });
const shutByKey = !(await isOpen());
await page.key('s', { ctrl: true });
const n0 = s.posts.length;
await page.key('2');
check('Ctrl+S opens and closes the menu; another key closes it and sends nothing', byKey && shutByKey && !(await isOpen())
  && s.posts.slice(n0).filter((p) => p.type !== 'look').length === 0, { byKey, shutByKey, after: s.posts.slice(n0) });

// In a message box Ctrl+S opens it too, as in slk's Insert mode: the
// box keeps what is typed, the menu has the keys, and the cursor goes
// back to the box when Esc or Ctrl+S closes it.
state.thread = true;
s.push('head', 'thread', 'box');
await until(() => js("!!document.getElementById('box').getClientRects().length"));
await page.endHold(); // slk opened the thread on its own: the reader goes on
for (const [name, sel] of [['the thread box', '#box'], ['the channel box', '#col-chan textarea']]) {
  const inBox = () => js(`document.activeElement === document.querySelector('${sel}')`);
  // The reader's click into the box, and his text (page.asReader).
  await page.asReader(`(() => { const a = document.querySelector('${sel}'); a.focus(); a.value = 'half a reply'; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  // The thread is one he has not approved: his keys' arrival holds.
  await page.endHold();
  const steps = [];
  for (const shut of ['Escape', 'Ctrl+S']) {
    await page.key('s', { ctrl: true });
    const opened = (await isOpen()) && !(await inBox());
    await page.key('j');
    const kept = await js(`document.querySelector('${sel}').value`);
    if (shut === 'Escape') await page.key('Escape');
    else await page.key('s', { ctrl: true });
    steps.push({ shut, opened, kept, closed: !(await isOpen()), back: await inBox() });
  }
  check(`in ${name}, Ctrl+S opens the menu, j moves in it, and Esc or Ctrl+S closes it with the cursor back in the box and the text kept`,
    steps.every((x) => x.opened && x.kept === 'half a reply' && x.closed && x.back), steps);
  await page.asReader(`(() => { const a = document.querySelector('${sel}'); a.value = ''; a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await page.key('Escape'); // his Esc in the box: his keys go to the keyboard's column
}
state.thread = false;
s.push('head', 'thread', 'box');
await until(() => js("!document.getElementById('box').getClientRects().length"));
await page.endHold(); // slk closed the thread the keys were in

// A failure says Slack's reason in the menu, which stays open.
await openMenu();
state.answer = ['failed', 'Slack did not change your status (not_authed).'];
state.then = null;
await page.click('.me-menu .me-row[data-kind="wfh"]');
await until(async () => (await noteOf())[0] === 'failed');
const failed = await noteOf();
check('a failure says Slack\'s reason in the menu, which stays open, the row no longer waiting', failed[1] === 'Slack did not change your status (not_authed).' && (await isOpen())
  && !(await js("document.querySelector('.me-menu .me-row[aria-busy]')")), failed);
await snap('1440-status-failed.png');

// The part moving while the menu is open: the keyboard stays on its row
// (three down from Working from home, which the click put it on).
await page.key('ArrowDown');
await page.key('ArrowDown');
await page.key('ArrowDown');
const onRow = await atLabel();
state.presence = 'dnd-status';
s.push('presence');
await until(() => js("!!document.querySelector('.me-menu .me-row[data-kind=\"end-dnd\"]')"));
check('when slk changes while the menu is open, it redraws with the keyboard on the same row', onRow === ':coffee: On a break' && (await atLabel()) === onRow
  && (await js("document.querySelector('.me-menu .me-head').textContent")).includes('Do not disturb'), { onRow, now: await atLabel() });
await closeMenu();

// ---------- Set a status ----------

await openMenu();
await page.click('.me-menu .me-row[data-kind="set-status"]');
const formOpen = await js("document.activeElement?.matches('.me-menu .me-text')");
for (const c of 'Lunch at the pier') await page.key(c);
await page.key('Tab');
const pickerUp = await until(() => js("!document.getElementById('emoji-picker').hidden"));
await until(() => js("!!document.querySelector('#emoji-picker .grid button')"));
// pickerAt is the picker's box, the box of the control it opened from,
// and the window; inside, that the picker is whole in the window, 8 px
// from its edges (slk.placeLayer, target.js).
const pickerAt = (control) => js(`(() => { const r = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; return { picker: r(document.getElementById('emoji-picker')), control: r(document.querySelector(${JSON.stringify(control)})), window: [innerWidth, innerHeight] }; })()`);
const inside = ({ picker: p, window: w }) => p[0] >= 8 && p[1] >= 8 && p[2] <= w[0] - 8 && p[3] <= w[1] - 8;
const formPicker = await pickerAt('.me-menu .me-emoji');
check('the emoji picker opened from the status form lies whole inside the window, and over its button or under it, not on it', inside(formPicker) && (formPicker.picker[3] <= formPicker.control[1] || formPicker.picker[1] >= formPicker.control[3]), formPicker);
for (const c of 'bi') await page.key(c);
await until(() => js("document.querySelectorAll('#emoji-picker .grid button').length === 1"));
await page.size(760, 900);
await snap('760-status-picker.png');
await page.key('Enter');
await until(() => js("document.getElementById('emoji-picker').hidden"));
const picked = await js("[document.querySelector('.me-menu .me-emoji').textContent, document.activeElement?.matches('.me-menu .me-text'), document.querySelector('.me-menu .me-text').value]");
check('Set a status… is slk\'s dialog in the menu: the text field has the cursor, Tab opens the emoji picker, Enter picks and the cursor comes back',
  formOpen && pickerUp && posted('status-emoji-list').length === 1 && picked[0] === '🚲' && picked[1] && picked[2] === 'Lunch at the pier', { formOpen, pickerUp, picked });
for (let i = 0; i < 3; i++) await page.key('ArrowUp');
const checked = await js("document.querySelector('.me-menu .me-choice[aria-checked=\"true\"]')?.textContent");
await snap('760-status-form.png');
state.answer = ['refused', 'A status needs text or an emoji.'];
const n1 = s.posts.length;
await page.key('Enter', { repeat: 4 });
await until(() => s.posts.length > n1);
await sleep(200);
const form = s.posts.at(-1);
check('↑ ↓ choose when it clears, as in slk, and Enter, held too, saves the text, the emoji and that choice once', checked === '30 minutes' && posted('set-status').length === 1
  && form.type === 'set-status' && form.text === 'Lunch at the pier' && form.emoji === 'bike' && form.clear === 1 && form.team === 'T1', { checked, form });
await until(async () => (await noteOf())[0] === 'refused');
check('a refusal says slk\'s reason in the form, which keeps what was typed', (await noteOf())[1] === 'A status needs text or an emoji.'
  && (await js("document.querySelector('.me-menu .me-text').value")) === 'Lunch at the pier', await noteOf());
await snap('760-status-refused.png');
// Save on a click, then Esc in the field closes the menu.
state.answer = ['done', ''];
await page.click('.me-menu .me-save');
await until(async () => !(await isOpen()));
check('Save sends the form too, and the menu closes when slk says it took', posted('set-status').length === 2 && !(await isOpen()), posted('set-status').length);

// ---------- the snooze's minutes ----------

await openMenu();
await page.click('.me-menu .me-row[data-kind="snooze-custom"]');
for (const c of '4a5') await page.key(c);
const mins = await js("document.querySelector('.me-menu .me-mins').value");
const n2 = s.posts.length;
await page.key('Enter', { repeat: 4 });
await until(() => s.posts.length > n2);
await sleep(200);
const snooze = s.posts.at(-1);
check('Snooze for a number of minutes… takes digits only and Enter, held too, snoozes for them once under slk\'s label', mins === '45' && s.posts.slice(n2).filter((p) => p.kind === 'snooze-custom').length === 1
  && snooze.type === 'presence' && snooze.kind === 'snooze-custom' && snooze.label === 'Snooze custom...' && snooze.minutes === 45, { mins, snooze });
await until(async () => !(await isOpen()));

// Esc in a field closes; a press outside closes.
await openMenu();
await page.click('.me-menu .me-row[data-kind="set-status"]');
await page.key('Escape');
const escClosed = !(await isOpen());
await openMenu();
await page.mouse(900, 400, true);
check('Esc in the form closes the menu, as in slk; a press outside closes it', escClosed && !(await isOpen()), escClosed);

// ---------- long words, narrow windows ----------

for (const w of [760, 600]) {
  await page.size(w, 900);
  const fit = await js(`(() => {
    const l = document.getElementById('list').getBoundingClientRect();
    const t = document.querySelector('#list .me-pick .me-st .t');
    const r = t.getBoundingClientRect();
    return [Math.round(r.right), Math.round(l.right), t.scrollWidth > t.clientWidth];
  })()`);
  // P1.5: at 760 the t3 look's Slack view gives the list the window's
  // one column, and the status fits whole.
  const whole = w === 760 && await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack'");
  check(`at ${w}, a long status ${whole ? 'fits' : 'is cut with an ellipsis'} inside the list`, fit[0] <= fit[1] && fit[2] !== whole, fit);
  await openMenu();
  const m = await js(`(() => { const r = document.querySelector('.me-menu').getBoundingClientRect(); const rows = [...document.querySelectorAll('.me-menu .me-row .nm')]; return [Math.round(r.left), Math.round(r.right), innerWidth, rows.every((n) => n.getBoundingClientRect().right <= r.right)]; })()`);
  check(`at ${w}, the menu fits the window and every row inside it`, m[0] >= 0 && m[1] <= m[2] && m[3], m);
  await snap(`${w}-status-menu-dnd.png`);
  await closeMenu();
}
await page.size(1440, 900);
await snap('1440-status-rest-dnd.png');

// A double click on a row asks slk once: the second click lands while the
// first waits for slk (a row that waits takes no press).
Object.assign(state, { answer: ['done', ''], then: null });
await openMenu();
const asked = () => s.posts.filter((p) => p.type === 'presence' || p.type === 'set-status');
const nAway = asked().length;
const away = await js(`(() => { const e = [...document.querySelectorAll('.me-menu .me-row')].find((x) => x.dataset.kind === 'away'); const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
await page.mouse(away[0], away[1], true);
await sleep(60);
// The second click comes while the first waits for slk: the cell judges it.
page.refusedPress('the second click of a double click, while the first waits for slk');
await page.mouse(away[0], away[1], true);
await sleep(600);
const twice = asked().slice(nAway);
check('a double click on Away asks slk once', twice.length === 1, twice.map((p) => `${p.type} ${p.kind || ''} ${p.label || ''}`));
await closeMenu();

// ---------- The emoji picker at the window's edges ----------

// A layer opened from a control is whole inside the window wherever the
// control stands (slk.placeLayer, target.js). The one control of the page
// that opens the picker stands at the foot of the list, so the check
// stands a control of its own at the window's foot, at its right edge and
// in its corner, and opens the picker from each as the status form does.
const pickerBy = async (where) => {
  // Under a hold no act of his would open it (page.asReader).
  if (await js('slk.holding()')) await page.endHold();
  const opened = await page.asReader(`(() => {
    const b = document.createElement('button');
    b.id = 'edge-control';
    b.style.cssText = 'position: fixed; width: 28px; height: 28px; ${where}';
    document.body.append(b);
    slk.pickEmoji({ anchor: b, ask: (id) => slk.post({ type: 'status-emoji-list', id, team: 'T1' }), pick() {}, closed() {} });
    return true;
  })()`);
  if (!opened || !(await until(() => js("!document.getElementById('emoji-picker').hidden && !!document.querySelector('#emoji-picker .grid button')")))) throw new Error(`the picker did not open from the check's control at ${where}: ${JSON.stringify({ opened, holding: await js('slk.holding()'), layers: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)') })}`);
  await js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
  const at = await pickerAt('#edge-control');
  await page.key('Escape');
  await until(() => js("document.getElementById('emoji-picker').hidden"));
  await js("(document.getElementById('edge-control').remove(), 0)");
  return at;
};
await page.size(1440, 900);
const low = await pickerBy('left: 40px; bottom: 12px');
check('the emoji picker opened from a control at the foot of the window, with no room under it, lies over it and whole inside the window', inside(low) && low.picker[3] <= low.control[1], low);
const far = await pickerBy('right: 4px; top: 80px');
check('opened from a control at the window\'s right edge it lies under it and whole inside the window, its right edge 8 px in', inside(far) && far.picker[1] >= far.control[3], far);
const corner = await pickerBy('right: 4px; bottom: 12px');
check('and from one in the window\'s bottom right corner, over it and whole inside the window', inside(corner) && corner.picker[3] <= corner.control[1], corner);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
