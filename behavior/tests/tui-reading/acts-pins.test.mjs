import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { channelLink, conversationPane, cursorLink, dialog, focus, highlighted, mode, of, opened, permalink, ready, statusBar, workspace } from './acts-terminal.mjs';

const TITLE = 'Pins and bookmarks · #atrium';

// A channel whose messages each hold one link of their own (m/…), so
// that o tells which one the cursor is on, with one thread in it.
const atrium = () => ({
  id: 'C0ATRIUM',
  name: 'atrium',
  messages: [
    { from: 'ben', text: 'The kiosk screens arrive on Thursday, see <https://example.com/m/screens>.' },
    {
      from: 'cleo',
      text: 'Who is on site to sign for the delivery? <https://example.com/m/delivery>',
      replies: [
        { from: 'ben', text: 'I can be there from nine, <https://example.com/m/nine>.' },
        { from: 'ana', text: 'I will bring the mounting kit, <https://example.com/m/kit>.' },
      ],
    },
    { from: 'ben', text: 'The floor plan is at <https://example.com/m/plan>.' },
  ],
});
const launch = () => ({ id: 'C0LAUNCH', name: 'launch', messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.' }] });

const FILE = 'https://kiosk-behavior.slack.com/files/U0BEN/F0PLAN/floorplan.pdf';

// What Slack holds as #atrium's pins, in the order pins.list gives them
// (not the order they were pinned in): the thread's first message, pinned
// first; a reply of it; a file; and the newest message, pinned last.
function pins(w) {
  const channel = w.workspace.channel('atrium');
  const [newest, parent] = w.workspace.history('atrium');
  const reply = w.workspace.thread('atrium', parent.ts)[1];
  const item = (m, created) => ({ type: 'message', created, channel: channel.id, message: { ...m, permalink: permalink(channel, m) } });
  return [item(reply, 1700000200), { type: 'file', created: 1700000300, file: { id: 'F0PLAN', name: 'floorplan.pdf', title: 'Floor plan', permalink: FILE } }, item(parent, 1700000100), item(newest, 1700000400)];
}

// What Slack holds as #atrium's bookmarks, not in their order: two links,
// one with no title, a folder with one link, a link to #launch, and the
// entry with no link that Slack lists in a channel with pins.
const bookmarks = (w) => [
  { id: 'Bk4', type: 'link', rank: 'd', title: 'Launch channel', link: channelLink(w.workspace.channel('launch')) },
  { id: 'Bk1', type: 'link', rank: 'a', title: 'Spec', link: 'https://example.com/spec/v2' },
  { id: 'Bk5', type: 'pinned_message', rank: 'e', title: '', link: '' },
  { id: 'BkF', type: 'folder', rank: 'c', title: 'Runbooks' },
  { id: 'Bk3', type: 'link', rank: 'a', title: 'Deploy runbook', link: 'https://example.com/runbooks/deploy', parent_id: 'BkF' },
  { id: 'Bk2', type: 'link', rank: 'b', title: '', link: 'https://example.org/untitled' },
];

// started is slk on #atrium, with Slack answering its pins and bookmarks.
async function started(t, { terminal = {} } = {}) {
  const w = await world(t, { workspace: workspace(atrium(), launch()) });
  await w.slack.answer('pins.list', (fields) => (fields.channel === 'C0ATRIUM' ? { ok: true, items: pins(w) } : { ok: true, items: [] }));
  await w.slack.answer('bookmarks.list', (fields) => (fields.channel_id === 'C0ATRIUM' ? { ok: true, bookmarks: bookmarks(w) } : { ok: true, bookmarks: [] }));
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path }, ...terminal });
  await ready(tui, 'The floor plan is at');
  return { w, tui, browser };
}

const box = (screen, title = TITLE) => dialog(screen, title);
// The day a pin's row shows: "Today" for a message of today.
const DAY = '(?:Today|Yesterday|\\w{3} \\d+)';
// cursor is the row of the dialog the cursor is on, without its bar: a
// row under the Pins heading (the filter's own line has a bar too).
const cursor = (screen, title = TITLE) => {
  const rows = box(screen, title) || [];
  return highlighted(rows.slice(rows.findIndex((row) => /^\s*Pins(\s+\d.*)?$/.test(row)) + 1)) || '';
};
const text = (screen, title = TITLE) => (box(screen, title) || []).join('\n');
// loaded waits for the dialog with both lists drawn.
const loaded = (tui) => tui.until((s) => /Launch channel/.test(text(s)) && /floorplan\.pdf/.test(text(s)), 'the dialog "Pins and bookmarks · #atrium" with its pins and bookmarks');
const closed = (tui) => tui.until((s) => !box(s) && mode(s) === 'NORMAL', 'the dialog closed');

behavior('tui-reading/pins-dialog-opens', 'p, B, :pins and :bookmarks open the dialog "Pins and bookmarks · #channel" with a Pins and a Bookmarks section, the cursor in the section asked for and the mode PINS or BOOKMARKS; while both lists load it reads "Loading pins and bookmarks…"; with no conversation on screen nothing opens and the status bar says why for three seconds', async (t) => {
  const { w, tui } = await started(t);
  // Slack holds both lists back until the test lets them go.
  let letGo;
  const held = new Promise((resolve) => (letGo = resolve));
  await w.slack.adjust('pins.list', async (standard) => (await held, standard));
  await w.slack.adjust('bookmarks.list', async (standard) => (await held, standard));
  await w.slack.answer('pins.list', async (fields) => (await held, { ok: true, items: fields.channel === 'C0ATRIUM' ? pins(w) : [] }));
  await w.slack.answer('bookmarks.list', async (fields) => (await held, { ok: true, bookmarks: fields.channel_id === 'C0ATRIUM' ? bookmarks(w) : [] }));

  await tui.keys('p');
  let screen = await tui.until((s) => text(s).includes('Loading pins and bookmarks…'), '"Loading pins and bookmarks…" in the dialog titled "Pins and bookmarks · #atrium"');
  assert.equal(mode(screen), 'PINS');
  letGo();
  screen = await loaded(tui);
  assert.match(text(screen), /^\s*Pins\s+4\s*$/m, 'a Pins section, with its count');
  assert.match(text(screen), /^\s*Bookmarks\s+4\s*$/m, 'a Bookmarks section, with its count');
  assert.match(cursor(screen), /The floor plan is at/, 'p puts the cursor in the pins');
  assert.equal(mode(screen), 'PINS', 'and the mode reads PINS');
  await tui.keys('Escape');
  await closed(tui);

  await tui.keys('B');
  screen = await tui.until((s) => /Spec/.test(cursor(s)), 'the dialog after B, the cursor on the first bookmark');
  assert.equal(mode(screen), 'BOOKMARKS', 'the mode reads BOOKMARKS');
  await tui.keys('Escape');
  await closed(tui);

  await tui.keys(':');
  await tui.type('pins');
  await tui.keys('Enter');
  screen = await tui.until((s) => /The floor plan is at/.test(cursor(s)), 'the dialog after :pins, the cursor on the first pin');
  assert.equal(mode(screen), 'PINS');
  await tui.keys('Escape');
  await closed(tui);

  await tui.keys(':');
  await tui.type('bookmarks');
  await tui.keys('Enter');
  screen = await tui.until((s) => /Spec/.test(cursor(s)), 'the dialog after :bookmarks, the cursor on the first bookmark');
  assert.equal(mode(screen), 'BOOKMARKS');
  await tui.keys('Escape');
  await closed(tui);

  // The Activity view shows no conversation.
  await tui.keys('C-a');
  await tui.until((s) => !s.includes('The floor plan is at'), 'the Activity view, in the conversation\'s place');
  await tui.keys('p');
  const said = Date.now();
  screen = await tui.until((s) => statusBar(s).includes('Open a channel to see its pins and bookmarks'), '"Open a channel to see its pins and bookmarks" in the status bar');
  assert.equal(box(screen, 'Pins and bookmarks'), undefined, 'no dialog opens');
  await tui.until((s) => !statusBar(s).includes('Open a channel to see its pins and bookmarks'), 'the notice gone again', 8000);
  const shown = Date.now() - said;
  assert.ok(shown >= 2500 && shown < 6000, `the notice stays about three seconds, got ${shown} ms`);
});

behavior('tui-reading/pins-dialog-reads-both-lists-each-time', 'every time the dialog opens slk asks Slack for pins.list with the conversation as channel and bookmarks.list with it as channel_id, and while it is open a burst of pin events costs one more pins.list', async (t) => {
  const { w, tui } = await started(t);
  const asked = (method) => of(w.slack.requests, method).length;
  // slk reads a conversation's bookmarks once it has stayed on screen;
  // that read is counted before the dialog's own.
  await tui.until((s) => /🔖\s*4 bookmarks/.test(s), 'the bookmarks of the conversation\'s own read, counted under its name');
  const before = asked('bookmarks.list');
  assert.equal(asked('pins.list'), 0, 'no pins.list before the dialog opens');

  for (const round of [1, 2]) {
    await tui.keys('p');
    await loaded(tui);
    await stays(() => asked('pins.list') === round && asked('bookmarks.list') === before + round, `pins.list and bookmarks.list each asked once for opening number ${round}`, 1000);
    if (round === 1) {
      await tui.keys('Escape');
      await closed(tui);
    }
  }
  assert.equal(of(w.slack.requests, 'pins.list').at(-1).fields.channel, 'C0ATRIUM', 'pins.list names the conversation as channel');
  assert.equal(of(w.slack.requests, 'bookmarks.list').at(-1).fields.channel_id, 'C0ATRIUM', 'bookmarks.list names it as channel_id');

  // The dialog is open, and Slack answers the next read of the pins
  // late. One pin event reads them once more, at once; three more
  // events come while that read is on its way.
  const count = (s) => s.split('\n').find((row) => /📌/.test(row))?.match(/📌\s*(\d+) pins?/)?.[1];
  let letGo;
  const held = new Promise((resolve) => (letGo = resolve));
  await w.slack.answer('pins.list', async () => (await held, { ok: true, items: pins(w) }));
  await w.slack.send({ type: 'pin_added', channel_id: 'C0ATRIUM', user: 'U0BEN', event_ts: '1800000000.000100' });
  await tui.until((s) => count(s) === '5', 'the pin count at 5 after one pin event');
  for (const n of [1, 2, 3]) await w.slack.send({ type: 'pin_added', channel_id: 'C0ATRIUM', user: 'U0BEN', event_ts: `180000000${n}.000100` });
  await tui.until((s) => count(s) === '8', 'the pin count at 8 after three more');
  letGo();
  await w.slack.until(() => asked('pins.list') === 4, 'one more pins.list once the read on its way landed');
  await stays(() => asked('pins.list') === 4, 'two more reads of the pins for the four events: one at once, and one for the burst', 1500);
  assert.equal(asked('bookmarks.list'), before + 2, 'the events read no bookmarks');
});

behavior('tui-reading/pins-dialog-rows', 'the dialog lists pins most recently pinned first, each as author, day and the message on one line, a pinned file as "[File] <name>" and a pinned reply marked "in thread"; bookmarks in Slack\'s order as title (or link) and the link\'s host and path, a folder\'s links under its title, an entry with no link left out and a link slk opens wearing [slk]; an empty section says so', async (t) => {
  const { tui } = await started(t);
  await tui.keys('p');
  const rows = box(await loaded(tui));
  const shown = `The dialog:\n${rows.join('\n')}`;
  const pinsAt = rows.findIndex((row) => /^\s*Pins\s+4$/.test(row));
  const bookmarksAt = rows.findIndex((row) => /^\s*Bookmarks\s+4$/.test(row));
  assert.ok(pinsAt > 0 && bookmarksAt > pinsAt, shown);
  const pinRows = rows.slice(pinsAt + 1, bookmarksAt).filter((row) => row.trim());
  assert.equal(pinRows.length, 4, shown);
  assert.match(pinRows[0], new RegExp(`^\\s*▌ben\\s+${DAY}\\s+The floor plan is at https://example\\.com/m/plan\\.\\s*$`), `the last pinned is first: author, day, text. ${shown}`);
  assert.match(pinRows[1], /^\s*\[File\] floorplan\.pdf\s*$/, `a pinned file. ${shown}`);
  assert.match(pinRows[2], new RegExp(`^\\s*ben\\s+${DAY}\\s+I can be there from nine, https://example\\.com/m/nine\\.\\s+in thread$`), `a pinned reply is marked "in thread". ${shown}`);
  assert.match(pinRows[3], new RegExp(`^\\s*cleo\\s+${DAY}\\s+Who is on site to sign for the delivery\\? https://example\\.com/m`), `the first pinned is last. ${shown}`);
  assert.ok(pinRows.every((row) => !/in thread/.test(row) || row === pinRows[2]), `only the reply is marked. ${shown}`);

  const bookmarkRows = rows.slice(bookmarksAt + 1, -2).filter((row) => row.trim());
  assert.deepEqual(
    bookmarkRows.map((row) => row.trim().replace(/\s{2,}/g, ' | ')),
    ['Spec | example.com/spec/v2', 'https://example.org/untitled | example.org/untitled', 'Runbooks', 'Deploy runbook | example.com/runbooks/deploy', 'Launch channel | kiosk-behavior.slack.com/archives/C0LAUNCH | [slk]'],
    `the bookmarks in Slack's order, a folder's link under its title, the entry with no link left out. ${shown}`,
  );
  assert.match(rows.filter((row) => row.trim()).at(-1), /esc close {2}\[slk\] opens in slk$/, 'the footer explains the badge');
  await tui.keys('Escape');
  await closed(tui);

  // A conversation with neither.
  await tui.keys('B');
  await loaded(tui);
  await tui.keys('G');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('Launch checklist is ready for review.') && statusBar(s).includes('#launch'), '#launch, opened from its bookmark');
  await tui.keys('p');
  const empty = text(await tui.until((s) => /Nothing is pinned in #launch\./.test(text(s, 'Pins and bookmarks · #launch')), '"Nothing is pinned in #launch."'), 'Pins and bookmarks · #launch');
  assert.match(empty, /No bookmarks in #launch\./);
  assert.match(empty, /Pins and bookmarks added in the Slack app show up here\./);
  assert.doesNotMatch(empty, /opens in slk/, 'no legend when no badge shows');
});

behavior('tui-reading/pins-dialog-keys', 'in the dialog j and k run through both sections as one list, Tab and Shift+Tab jump to the other section, g g and G go to the section\'s first and last row, p and B move to their section or close the dialog when the cursor is already in it, and q and Esc close', async (t) => {
  const { tui } = await started(t);
  const on = (tui, re, what) => tui.until((s) => re.test(cursor(s)), `the cursor on ${what}`);
  await tui.keys('p');
  await loaded(tui);
  await on(tui, /The floor plan is at/, 'the first pin');

  // j from the last pin goes on to the first bookmark, and k comes back.
  for (let i = 0; i < 3; i++) await tui.keys('j');
  let screen = await on(tui, /Who is on site/, 'the last pin after three j');
  assert.equal(mode(screen), 'PINS');
  await tui.keys('j');
  screen = await on(tui, /^Spec/, 'the first bookmark after one more j');
  assert.equal(mode(screen), 'BOOKMARKS', 'the mode follows the cursor\'s section');
  await tui.keys('k');
  await on(tui, /Who is on site/, 'the last pin again after k');
  await tui.keys('Down');
  await on(tui, /^Spec/, 'the first bookmark after the down arrow');

  // Tab and Shift+Tab jump to the other section.
  await tui.keys('Tab');
  screen = await tui.until((s) => mode(s) === 'PINS', 'the pins after Tab');
  await tui.keys('BTab');
  screen = await tui.until((s) => mode(s) === 'BOOKMARKS', 'the bookmarks after Shift+Tab');

  // G and g g are the section's last and first row.
  await tui.keys('G');
  await on(tui, /Launch channel/, 'the last bookmark after G');
  await tui.keys('g');
  await tui.keys('g');
  screen = await on(tui, /^Spec/, 'the first bookmark after g g');
  assert.equal(mode(screen), 'BOOKMARKS', 'g g stays in the section');

  // p moves to the pins; p again, the cursor already there, closes.
  await tui.keys('p');
  await tui.until((s) => mode(s) === 'PINS' && box(s), 'the pins after p, the dialog still open');
  await tui.keys('B');
  await tui.until((s) => mode(s) === 'BOOKMARKS' && box(s), 'the bookmarks after B, the dialog still open');
  await tui.keys('B');
  await closed(tui);
  await tui.keys('p');
  await loaded(tui);
  await tui.keys('p');
  await closed(tui);

  // q closes too.
  await tui.keys('B');
  await loaded(tui);
  await tui.keys('q');
  await closed(tui);
});

behavior('tui-reading/pins-dialog-filter', '/ in the dialog shows in both sections only the rows whose text holds the filter, whatever the case, counts "N matches" in the title and "K of N" in each section, says "No matches" in a section with none and moves the cursor to the other; Enter opens the row under the cursor, Tab keeps the filter, Esc drops it and a second Esc closes', async (t) => {
  const { tui, browser } = await started(t);
  await tui.keys('p');
  await loaded(tui);

  await tui.keys('/');
  await tui.type('RUNBOOK');
  let screen = await tui.until((s) => /1 match$/.test(box(s)[0]), 'the title\'s "1 match" for the filter "RUNBOOK"');
  assert.match(text(screen), /^\s*Pins\s+0 of 4$/m, 'the pins count "0 of 4"');
  assert.match(text(screen), /^\s*Bookmarks\s+1 of 4$/m, 'the bookmarks count "1 of 4"');
  assert.match(text(screen), /No matches/, 'the section with no matching row says "No matches"');
  assert.match(cursor(screen), /Deploy runbook/, 'the cursor moved to the section that shows a row');
  assert.doesNotMatch(text(screen), /Spec|Launch channel|floorplan/, 'rows that do not hold the filter are not shown');
  assert.match(text(screen), /↑\/↓ move {2}enter open {2}esc clear/, 'the footer while typing');

  // Tab hands the keys back with the filter kept; Esc drops it; Esc closes.
  await tui.keys('Tab');
  await tui.keys('j');
  screen = await tui.until((s) => /1 match$/.test(box(s)[0]) && !text(s).includes('RUNBOOKj') && !/enter open {2}esc clear/.test(text(s)), 'the filter kept after Tab, and j not typed into it');
  await tui.keys('Escape');
  screen = await tui.until((s) => /^\s*Pins\s+4$/m.test(text(s)), 'every row again after Esc, the dialog still open');
  await tui.keys('Escape');
  await closed(tui);

  // A filter that matches in both sections; the arrows and Ctrl+N move,
  // and Enter opens the row under the cursor.
  await tui.keys('p');
  await loaded(tui);
  await tui.keys('/');
  await tui.type('plan');
  screen = await tui.until((s) => /2 matches$/.test(box(s)[0]), 'the title\'s "2 matches" for the filter "plan"');
  assert.match(text(screen), /^\s*Pins\s+2 of 4$/m, 'the pins count "2 of 4"');
  assert.match(cursor(screen), /The floor plan is at/);
  await tui.keys('C-n');
  await tui.until((s) => /floorplan\.pdf/.test(cursor(s)), 'the cursor on the second match after Ctrl+N');
  await tui.keys('C-p');
  await tui.until((s) => /The floor plan is at/.test(cursor(s)), 'the cursor on the first match after Ctrl+P');
  await tui.keys('Down');
  await tui.until((s) => /floorplan\.pdf/.test(cursor(s)), 'the cursor on the second match after the down arrow');
  await tui.keys('Enter');
  assert.equal(await opened(browser, 0), FILE, 'Enter opens the row under the cursor');
});

behavior('tui-reading/pins-dialog-says-why-a-list-failed', 'when Slack refuses a list the section reads "! Couldn\'t load pins for #channel" and "Loading failed: <reason>. Press r to retry." while the other list stays on show, a rate limit reads "Slack is limiting requests right now. Wait N seconds, then press r to retry.", and r reads again only the list that failed', async (t) => {
  const { w, tui } = await started(t);
  const asked = (method) => of(w.slack.requests, method).length;
  await w.slack.answer('pins.list', () => ({ ok: false, error: 'not_allowed_here' }));

  await tui.keys('p');
  let screen = await tui.until((s) => text(s).includes('! Couldn\'t load pins for #atrium'), '"! Couldn\'t load pins for #atrium" in the dialog');
  assert.match(text(screen).replace(/\s*\n\s*/g, ' '), /Loading failed: .*not_allowed_here.*\. Press r to retry\./, 'the reason, and how to retry');
  assert.match(text(screen), /Launch channel/, 'the bookmarks stay on show');
  assert.match(text(screen), /r retry {2}esc close/, `the footer names r. The dialog:\n${text(screen)}`);
  const [pinsAsked, bookmarksAsked] = [asked('pins.list'), asked('bookmarks.list')];

  // Slack limits the retry, and names a wait.
  await w.slack.answer('pins.list', () => w.slack.http(429, { 'Retry-After': '7' }, { ok: false, error: 'ratelimited' }));
  await tui.keys('r');
  screen = await tui.until((s) => text(s).replace(/\s*\n\s*/g, ' ').includes('Slack is limiting requests right now. Wait 7 seconds, then press r to retry.'), '"Slack is limiting requests right now. Wait 7 seconds, then press r to retry."');
  assert.equal(asked('bookmarks.list'), bookmarksAsked, 'r does not read the list that had loaded');

  // Slack answers: r brings the pins, and the footer drops r.
  await w.slack.answer('pins.list', () => ({ ok: true, items: pins(w) }));
  await tui.keys('r');
  screen = await loaded(tui);
  assert.doesNotMatch(text(screen), /r retry/, 'the footer names r only while a list failed');
  assert.equal(asked('bookmarks.list'), bookmarksAsked, 'the bookmarks were read once for this dialog');
  assert.ok(asked('pins.list') > pinsAsked);
});

behavior('tui-reading/pin-opens-at-its-message', 'Enter or o on a pin closes the dialog and goes to the pinned message: a top-level message is selected in the conversation and its thread is not opened though it has replies, a pinned reply opens in its thread, and a pinned file opens its Slack page in the browser', async (t) => {
  const { tui, browser } = await started(t);
  const on = (re, what) => tui.until((s) => re.test(cursor(s)), `the cursor on ${what}`);

  // The thread's first message, the last row of the pins.
  await tui.keys('p');
  await loaded(tui);
  await tui.keys('G');
  await on(/Who is on site/, 'the pinned first message of the thread');
  await tui.keys('Enter');
  await closed(tui);
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/delivery', 'the cursor is on the pinned message, in the conversation');
  assert.doesNotMatch(await tui.screen(), /› Thread/, 'its thread is not opened');

  // The pinned reply, opened with o.
  await tui.keys('p');
  await loaded(tui);
  await tui.keys('j');
  await tui.keys('j');
  await on(/I can be there from nine/, 'the pinned reply');
  await tui.keys('o');
  await tui.until((s) => !box(s) && s.includes('› Thread') && s.includes('I will bring the mounting kit'), 'the dialog closed and the reply\'s thread open');
  assert.equal(await cursorLink(tui, browser), 'https://example.com/m/nine', 'the cursor is on the pinned reply, in its thread');

  // The pinned file.
  const before = (await browser.calls()).length;
  await tui.keys('p');
  await loaded(tui);
  await tui.keys('j');
  await on(/floorplan\.pdf/, 'the pinned file');
  await tui.keys('Enter');
  assert.equal(await opened(browser, before), FILE, 'the browser is given the file\'s Slack page');
  await closed(tui);
});

behavior('tui-reading/bookmark-opens-its-link', 'Enter or o on a bookmark closes the dialog and opens its link as any link opens: in the browser, or in slk for a conversation of this workspace', async (t) => {
  const { tui, browser } = await started(t);
  await tui.keys('B');
  await tui.until((s) => /^Spec/.test(cursor(s)), 'the cursor on the first bookmark');
  await tui.keys('Enter');
  assert.equal(await opened(browser, 0), 'https://example.com/spec/v2', 'the browser is given the bookmark\'s link');
  await closed(tui);

  await tui.keys('B');
  await loaded(tui);
  await tui.keys('G');
  await tui.until((s) => /Launch channel/.test(cursor(s)), 'the cursor on the bookmark of #launch');
  await tui.keys('o');
  await tui.until((s) => !box(s) && s.includes('Launch checklist is ready for review.') && statusBar(s).includes('#launch'), 'the dialog closed and #launch open in slk');
  assert.equal((await browser.calls()).length, 1, 'the browser was not called for it');
});

behavior('tui-reading/count-line-under-the-channel-name', 'a line under the conversation\'s name reads "📌 N pins" and "🔖 N bookmarks" (singular for one) with "p pins" and "B bookmarks" at the right, a window just split shows the line as the window it was split from does, a pin removed moves the count in both, no line shows for a conversation with neither, and when the bookmarks could not be read it says so and keeps the pin count', async (t) => {
  const w = await world(t, { workspace: workspace(atrium(), launch()) });
  await w.slack.adjust('conversations.history', (standard, fields) => ({ ...standard, pin_count: fields.channel === 'C0ATRIUM' ? 2 : 0 }));
  await w.slack.answer('pins.list', (fields) => ({ ok: true, items: fields.channel === 'C0ATRIUM' ? pins(w).slice(0, 2) : [] }));
  // Slack refuses the bookmarks at first.
  await w.slack.answer('bookmarks.list', () => ({ ok: false, error: 'not_allowed_here' }));
  const tui = await w.terminal();
  await ready(tui, 'The floor plan is at');
  const line = (s) => s.split('\n').find((row) => /📌|🔖|Couldn't load bookmarks/.test(row)) || '';

  let screen = await tui.until((s) => /📌\s*2 pins\s+! Couldn't load bookmarks {3}B to see why and retry/.test(line(s)), '"📌 2 pins" and "! Couldn\'t load bookmarks   B to see why and retry" under the conversation\'s name');
  const rows = screen.split('\n');
  assert.match(rows[rows.indexOf(line(screen)) - 1], /# atrium/, 'the line is right under the conversation\'s name');

  // Slack answers the bookmarks: the dialog reads them, and the line counts them.
  await w.slack.answer('bookmarks.list', (fields) => ({ ok: true, bookmarks: fields.channel_id === 'C0ATRIUM' ? bookmarks(w) : [] }));
  await tui.keys('B');
  await tui.until((s) => /Launch channel/.test(text(s)), 'the dialog, with the bookmarks');
  await tui.keys('Escape');
  await closed(tui);
  screen = await tui.until((s) => /📌\s*2 pins\s+🔖\s*4 bookmarks/.test(line(s)), '"📌 2 pins" and "🔖 4 bookmarks" under the conversation\'s name');
  assert.match(line(screen), /p pins {2}B bookmarks\s*┃?\s*$/, 'the keys at the right');

  // The conversation in two windows, one pin less: singular, in both.
  const lines = (s) => s.split('\n').filter((row) => /📌/.test(row));
  // The windows of the conversation are drawn one under the other: each
  // has a top border in the conversation's first column.
  const conversationAt = screen.split('\n')[0].lastIndexOf('┏');
  const tops = (s) => s.split('\n').filter((row) => /[╭┏]/.test(row[conversationAt])).length;
  await tui.keys('C-w', 's');
  await tui.until((s) => tops(s) === 2, 'the conversation split into two windows');
  await tui.until((s) => lines(s).length === 2 && lines(s).every((row) => /📌\s*2 pins\s+🔖\s*4 bookmarks/.test(row)), '"📌 2 pins" and "🔖 4 bookmarks" in the window just split, as in the one it was split from');
  await w.slack.send({ type: 'pin_removed', channel_id: 'C0ATRIUM', user: 'U0BEN', event_ts: '1800000000.000100' });
  await tui.until((s) => lines(s).length === 2 && lines(s).every((row) => /📌\s*1 pin\s+🔖\s*4 bookmarks/.test(row)), '"📌 1 pin" and "🔖 4 bookmarks" in both windows once a pin is removed');
  await tui.keys('C-w', 'o');
  await tui.until((s) => lines(s).length === 1, 'one window of the conversation again');

  // #launch has neither: no line.
  await tui.keys('B');
  await tui.until((s) => /Launch channel/.test(text(s)), 'the dialog again');
  await tui.keys('G');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('Launch checklist is ready for review.') && statusBar(s).includes('#launch'), '#launch');
  await stays(async () => line(await tui.screen()) === '', 'no count line in a conversation with no pin and no bookmark', 1500);
});

behavior('tui-reading/pin-count-costs-no-pins-list', 'the pin count under the conversation\'s name comes from the pin_count Slack answers conversations.history with, a pin added or removed afterwards moves it by one, and slk never asks pins.list for it', async (t) => {
  const w = await world(t, { workspace: workspace(atrium(), launch()) });
  await w.slack.adjust('conversations.history', (standard, fields) => ({ ...standard, pin_count: fields.channel === 'C0ATRIUM' ? 2 : 0 }));
  // Were pins.list asked, it would be answered, with as many pins.
  await w.slack.answer('pins.list', () => ({ ok: true, items: pins(w).slice(0, 2) }));
  const tui = await w.terminal();
  await ready(tui, 'The floor plan is at');
  const line = (s) => s.split('\n').find((row) => /📌/.test(row)) || '';

  await tui.until((s) => /📌\s*2 pins/.test(line(s)), '"📌 2 pins", the count conversations.history answered');
  await w.slack.send({ type: 'pin_added', channel_id: 'C0ATRIUM', user: 'U0BEN', event_ts: '1800000000.000100' });
  await tui.until((s) => /📌\s*3 pins/.test(line(s)), '"📌 3 pins" after a pin is added');
  await w.slack.send({ type: 'pin_removed', channel_id: 'C0ATRIUM', user: 'U0BEN', event_ts: '1800000001.000100' });
  await w.slack.send({ type: 'pin_removed', channel_id: 'C0ATRIUM', user: 'U0BEN', event_ts: '1800000002.000100' });
  await tui.until((s) => /📌\s*1 pin\b(?!s)/.test(line(s)), '"📌 1 pin" after two are removed');
  await stays(() => of(w.slack.requests, 'pins.list').length === 0, 'no pins.list', 1000);
});

behavior('tui-reading/unknown-mention-keeps-its-id', 'outside herdr, a pinned message that mentions a user slk does not know is listed with the mention as "@" and the user\'s id, and slk keeps running', async (t) => {
  const w = await world(t, { workspace: workspace({ id: 'C0ATRIUM', name: 'atrium', messages: [{ from: 'ben', text: '<@UNOBODY> has the rollback steps' }, { from: 'cleo', text: 'Thanks, noted.' }] }) });
  const channel = w.workspace.channel('atrium');
  const [, mentioning] = w.workspace.history('atrium');
  await w.slack.answer('pins.list', () => ({ ok: true, items: [{ type: 'message', created: 1700000100, channel: channel.id, message: { ...mentioning, permalink: permalink(channel, mentioning) } }] }));
  const tui = await w.terminal();
  await ready(tui, 'Thanks, noted.');

  await tui.keys('p');
  const screen = await tui.until((s) => /@UNOBODY has the rollback steps/.test(text(s)), '"@UNOBODY has the rollback steps" in the pins');
  assert.match(cursor(screen), new RegExp(`^ben\\s+${DAY}\\s+@UNOBODY has the rollback steps\\s*$`), 'the row reads the author, the day and the message, the mention by its id');
  // slk still takes keys.
  await tui.keys('Escape');
  await closed(tui);
  assert.equal(await tui.exited(), false, 'slk keeps running');
});

behavior('tui-reading/lists-are-read-only-where-he-stops', 'a conversation that stays on screen is asked for its bookmarks when it has none, and again on its next visit when they failed, but not when slk has them; left out: the conversation passed in less than 300 ms, which turns on how fast keys follow each other, the read of bookmarks older than five minutes, which needs slk\'s clock moved, and a restored split window\'s', async (t) => {
  const yard = { id: 'C0YARD', name: 'yard', messages: [{ from: 'ben', text: 'The yard gate is open.' }] };
  const w = await world(t, { workspace: workspace(atrium(), yard) });
  // Slack has no bookmarks anywhere, and refuses #yard's.
  await w.slack.answer('bookmarks.list', (fields) => (fields.channel_id === 'C0YARD' ? { ok: false, error: 'not_allowed_here' } : { ok: true, bookmarks: [] }));
  const asked = (id) => of(w.slack.requests, 'bookmarks.list').filter((r) => r.fields.channel_id === id).length;
  const tui = await w.terminal();
  await ready(tui, 'The floor plan is at');
  // visit opens the conversation a step away in the channel list, whose
  // cursor is on the one shown.
  const visit = async (key, name) => {
    await tui.keys('BTab');
    await tui.until((s) => focus(s) === 'sidebar', 'the focus on the channel list');
    await tui.keys(key);
    await tui.keys('Enter');
    await tui.until((s) => new RegExp(` # ${name}\\b`).test(conversationPane(s)?.rows[0] || '') && focus(s) === 'conversation', `#${name} open`);
  };

  // The conversation slk opened on stays on screen, and has no bookmarks read yet.
  await w.slack.until(() => asked('C0ATRIUM') === 1, 'bookmarks.list for the conversation slk opened on, which stayed on screen');

  // #yard stays too: Slack refuses its bookmarks.
  await visit('j', 'yard');
  await w.slack.until(() => asked('C0YARD') === 1, 'bookmarks.list for #yard, which Slack refuses');

  // Back on #atrium, whose bookmarks slk has: they are not read again.
  await visit('k', 'atrium');
  await stays(() => asked('C0ATRIUM') === 1, 'no second bookmarks.list for #atrium, whose bookmarks slk has, on a later visit', 1500);

  // #yard again, whose bookmarks failed: they are read once more.
  await visit('j', 'yard');
  await w.slack.until(() => asked('C0YARD') === 2, 'a second bookmarks.list for #yard, whose first one failed');
  assert.equal(asked('C0ATRIUM'), 1, '#atrium was asked for once in all');
});
behavior.todo('tui-reading/pins-dialog-stays-solid', 'with the transparent background on, the pins and bookmarks dialog draws as it does with the option off: a solid box with no see-through cells', 'needs the terminal\'s colours: the screen is read as text, and a see-through cell and a solid one are the same text');
