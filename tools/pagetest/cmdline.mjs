// slk's ":" command line (cmdline.js): ":" opens a field in the key
// line, Tab completes a command's name as slk's prompt does, Enter runs
// the line: a command the page has an action for runs that action, any
// other goes to slk, and what slk says shows in the key line. The stub
// plays slk's table and answers. Run on lib.mjs's stub and headless
// Chrome; every name is invented.
//
//   node tools/pagetest/cmdline.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, movers, fixture, confirmed, confirms } from './lib.mjs';

// slk's table, as threadpage_cmdline_fork.go renders it (sorted).
const table = { activity: 'route', agent: 'route', bookmarks: 'route', compact: 'refuse', delmarks: 'run', drafts: 'route', help: 'route', huddle: 'route', marks: 'route', on: 'refuse', only: 'refuse', pins: 'route', q: 'refuse', reload: 'route', retitle: 'route', sp: 'refuse', suppress: 'route', suppressed: 'route', version: 'run', vsp: 'refuse', ws: 'route' };
const outcomes = [];
const THREAD = 'C1/1.0';
const THREAD_COL = `<i data-col="thread" data-place="T1 ${THREAD}" data-where="in #kiosk-app"></i>`;
const CHANNEL_COL = '<i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i>';
let cmdCols = [THREAD_COL]; // the columns slk's commands part names
// slk here runs in no herdr pane (the thread's entry has no data-herdr),
// so it refuses :agent and :retitle with these.
const herdrless = { agent: 'Agent threads need slk in a herdr pane.', retitle: 'Tab labels need slk in a herdr pane.' };
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => `<div class="msgs" data-team="T1" data-thread="${THREAD}"><article class="msg" id="m-1.0"><time class="time">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>The kiosk build is up.</p></div></div></article></div>`,
  box: () => `<div data-team="T1" data-thread="${THREAD}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>`,
  commands: () => `<div data-workspace="Tidewater Bikes">${cmdCols.join('')}</div>`,
  outcomes: () => '<div>' + outcomes.map(([id, st, why]) => `<i data-id="${id}" data-state="${st}">${why}</i>`).join('') + '</div>',
  channel: () => '<div class="msgs" data-team="T1" data-thread="C1/"></div>',
  pins: () => '<div class="pins" data-team="T1" data-channel="C1">'
    + '<section class="plist" data-list="pins" data-state="ready"><div class="prows"><div class="prow" role="button" data-i="0" data-key="1.0" data-fold="kiosk"><div class="who">A pin</div></div></div></section>'
    + '<section class="plist" data-list="bookmarks" data-state="ready"><div class="prows"><div class="prow" role="button" data-i="0" data-key="https://wiki.example/k" data-href="https://wiki.example/k" data-fold="wiki"><div class="who">A bookmark</div></div></div></section></div>',
  'command-line': () => '<div>' + Object.entries(table).map(([n, k]) => `<i data-name="${n}" data-kind="${k}"></i>`).join('') + '</div>',
  // The channel list (the fixture slk drew) and a second workspace, for
  // :ws at the end: no row before it has a list.
  list: () => (twoWorkspaces ? fs.readFileSync(fixture('merged', 'nothread', 'list.html'), 'utf8') : ''),
  workspaces: () => (twoWorkspaces ? '<div class="wss">' + [['T1', 'Tidewater Bikes', 'TB'], ['T2', 'Harbor Co-op', 'HC']].map(([id, name, ini], i) => `<button type="button" class="wsrow" tabindex="-1" data-team="${id}" data-key="${i + 1}"${i ? '' : ' aria-current="true"'}><span class="ini" aria-hidden="true">${ini}</span><span class="nm">${name}</span><kbd>${i + 1}</kbd></button>`).join('') + '</div>' : ''),
};
let twoWorkspaces = false;
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'command-line') {
      const name = b.line.trim().split(/\s+/)[0];
      if (name === 'delmarks') outcomes.push([b.id, 'done', '']);
      else if (table[name] === 'run') outcomes.push([b.id, 'done', 'slk 1.4.0 (abc1234).']);
      else if (!table[name]) outcomes.push([b.id, 'refused', `Unknown command: ${name}.`]);
      else outcomes.push([b.id, 'refused', "slk's windows split and close in the terminal; the page shows its own columns."]);
    } else if (b.type === 'command' && herdrless[b.name]) {
      outcomes.push([b.id, 'refused', herdrless[b.name]]); // slk in no herdr pane: cmdAgent's and cmdRetitle's words
    } else if (b.type === 'pins-list') {
      outcomes.push([b.id, 'done', '']);
      return s.push('pins', 'outcomes');
    } else outcomes.push([b.id, movers.includes(b.type) ? 'done' : 'pending', '']); // slk settles a move in the update that handles it
    s.push('outcomes');
  },
});
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
await page.open(s.url);
await sleep(600);

const C = () => js(`(() => {
  const f = document.querySelector('#keyline .cmdline input');
  return { open: !!f, focused: document.activeElement === f, value: f?.value ?? null,
    cands: [...document.querySelectorAll('#keyline .cmdline .cands span')].map((x) => (x.className === 'at' ? '[' + x.textContent + ']' : x.textContent)),
    toast: document.querySelector('#keyline .toast:not([hidden])')?.title || '', kind: document.querySelector('#keyline .toast')?.dataset.kind || '' };
})()`);
const hints = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
const lines = () => s.posts.filter((p) => p.type === 'command-line').map((p) => p.line);
const typeIn = async (t) => {
  await page.type(t);
  await sleep(50);
};

check('the key line names : Commands', (await hints()).includes(': Commands'), await hints());
await page.key(':');
await sleep(100);
let c = await C();
check(': opens the command line in the key line with the cursor in it', c.open && c.focused && c.value === '', c);
check('its key line says Tab Complete, Enter Run and Esc Cancel', JSON.stringify(await hints()) === JSON.stringify(['Tab Complete', '↵ Run', 'Esc Cancel']), await hints());
await page.key('Tab');
c = await C();
const offered = Object.keys(table).filter((n) => table[n] !== 'refuse');
check('Tab on an empty line puts slk\'s first command, and lists in slk\'s order every name the page does not always refuse', c.value === 'activity' && JSON.stringify(c.cands) === JSON.stringify(['[activity]', ...offered.slice(1)]) && offered.length === 15, c);
await page.key('Tab', { shift: true });
check('Shift+Tab goes back round to the last', (await C()).value === 'ws');
await js("document.querySelector('#keyline .cmdline input').select()");
await typeIn('s');
await page.key('Tab');
c = await C();
check('Tab completes the names that start with what is typed, sorted, without sp, which the page always refuses', c.value === 'suppress' && JSON.stringify(c.cands) === '["[suppress]","suppressed"]', c);
await page.key('Tab');
check('Tab again takes the next, and the list marks it', JSON.stringify((await C()).cands) === '["suppress","[suppressed]"]', await C());
await page.key('Tab');
check('... and wraps round', (await C()).value === 'suppress');
await typeIn('x');
c = await C();
check('typing ends the cycle and its list', c.value === 'suppressx' && !c.cands.length, c);
await page.key('Tab');
check('Tab with no match changes nothing', (await C()).value === 'suppressx');
await js("document.querySelector('#keyline .cmdline input').select()");
await typeIn('sp');
await page.key('Tab');
c = await C();
check('Tab on a name the page always refuses offers nothing: typed by hand it still goes to slk for its reason', c.value === 'sp' && !c.cands.length, c);
await page.key('Backspace');
await page.key('Backspace');
await page.key('Backspace');
check('Backspace on an empty line closes it, as slk\'s prompt does', !(await C()).open, await C());

await page.key(':');
await typeIn('ver');
await page.key('Tab');
await page.key('Enter');
await sleep(300);
c = await C();
check('Enter sends a command slk runs to slk, and closes the line', JSON.stringify(lines()) === '["version"]' && !c.open, { lines: lines(), c });
check('what slk says once it ran shows as a confirmation: a toast, or in the slk look the key line', await confirms(page, 'slk 1.4.0 (abc1234).'), { said: await confirmed(page), c });
await page.shot('cmdline-toast-1440.png');

await page.key(':');
await typeIn('sp');
await page.key('Enter');
await sleep(300);
c = await C();
check('a command slk refuses says why, marked as a refusal', c.toast.startsWith("slk's windows") && c.kind === 'refused', c);
await page.key(':');
await typeIn('frob now');
await page.key('Enter');
await sleep(300);
c = await C();
check('an unknown command goes to slk too, which says so in its prompt\'s words', lines().at(-1) === 'frob now' && c.toast === 'Unknown command: frob.', { lines: lines(), c });

const before = s.posts.length;
await page.key(':');
await typeIn('help');
await page.key('Enter');
await sleep(150);
check(':help opens All keys, as ? does, and sends slk nothing', (await js("!!slk.layers.find((l) => l.name === 'all-keys')?.open()")) && s.posts.length === before);
// Every group a script gives its keys is a heading of All keys, so a
// grouped key shows there (page.js), the pinned threads' among them.
const unlisted = await js("(() => { const heads = [...document.querySelectorAll('.allkeys h3')].map((h) => h.textContent); return [...new Set([...slk.keys, ...slk.actions, ...slk.modes].map((k) => k.group).filter(Boolean))].filter((g) => !heads.includes(g)); })()");
check('All keys has a heading for every group the page\'s keys name', !unlisted.length, unlisted);
await page.key('Escape');
await sleep(100);
await page.key(':');
await typeIn('huddle');
await page.key('Enter');
await sleep(200);
const huddle = s.posts.slice(before).filter((p) => p.type === 'command');
check(':huddle runs the header menu\'s Copy the huddle link for the column', huddle.length === 1 && huddle[0].name === 'huddle' && huddle[0].thread === '1.0', s.posts.slice(before));
await page.key(':');
await typeIn('suppress');
await page.key('Enter');
await sleep(200);
c = await C();
check(':suppress with no message selected says what the menu says', c.toast === 'Select a message to hide its author.' && c.kind === 'refused', c);
await page.key(':');
await typeIn('drafts');
await page.key('Enter');
await sleep(200);
check(':drafts opens slk\'s Drafts view', s.posts.some((p) => p.type === 'open-view' && p.view === 'drafts'), s.posts.slice(-2));

await page.key(':');
await typeIn('version');
await page.click('#thread .msg');
await sleep(150);
check('the line closes when the cursor leaves it, and runs nothing', !(await C()).open && lines().length === 3, lines());
await page.key('h');
await page.key(':');
await sleep(50);
check(': in the channel list opens it too', (await C()).open);
await page.key('Escape');
check('Esc closes it', !(await C()).open);

// Every name Tab matched shows whole, on top, inside the window: none is
// cut by the key line's edge or the window's.
const candsShown = () => js("(() => { const c = document.querySelector('#keyline .cands'); const all = [...c.children]; return { n: all.length, whole: all.every((s) => { const r = s.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && s.contains(document.elementFromPoint(r.left + 1, r.top + r.height / 2)) && s.contains(document.elementFromPoint(r.right - 1, r.top + r.height / 2)); }), at: c.querySelector('.at')?.textContent, field: document.querySelector('#keyline .cmdline input').value }; })()");
await page.key(':');
for (let i = 0; i < 14; i++) await page.key('Tab');
await page.shot('cmdline-1440.png');
const at1440 = await candsShown();
check('at 1440 px every name Tab matched shows whole in the window, the one taken marked', at1440.n > 10 && at1440.whole && at1440.at === at1440.field, at1440);
// A press on a listed name puts it in the field, which keeps the cursor,
// as a click on a row of any other list picks it.
await page.click('#keyline .cands span:nth-child(3)');
await sleep(100);
c = await C();
const hand = await js("getComputedStyle(document.querySelector('#keyline .cands span')).cursor");
check('a click on a listed name puts it in the field, marked in the list, and the field keeps the cursor', c.open && c.focused && c.value === 'bookmarks' && c.cands[2] === '[bookmarks]' && c.cands.length === 15 && hand === 'pointer', { c, hand });
// The shot shows the name taken and the fill under the mouse, on "huddle".
const over = await js("(() => { const r = document.querySelector('#keyline .cands span:nth-child(7)').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
await page.mouse(over[0], over[1]);
await sleep(100);
await page.shot('cmdline-picked-1440.png');
// The name taken is the strong mark: a fill and an outline in its own
// ink. The one under the pointer has a fill of its own and no outline.
const marks = await js("(() => { const of = (el) => { const c = getComputedStyle(el); return { ink: c.color, fill: c.backgroundColor, outline: c.boxShadow }; }; return { taken: of(document.querySelector('#keyline .cands span.at')), over: of(document.querySelector('#keyline .cands span:nth-child(7)')), rest: of(document.querySelector('#keyline .cands span:nth-child(1)')) }; })()");
check('the name taken is filled and outlined in its own ink, and the name under the pointer has a fill of its own and no outline', marks.taken.outline.startsWith(marks.taken.ink) && marks.over.outline === 'none' && ![marks.rest.fill, marks.taken.fill].includes(marks.over.fill) && marks.taken.fill !== marks.rest.fill, marks);
await page.key('Tab');
check('... and Tab goes on from it', (await C()).value === 'delmarks', await C());
await page.size(760, 900);
await sleep(200);
await page.key('Tab');
await page.shot('cmdline-760.png');
const at760 = await candsShown();
check('at 760 px every name Tab matched shows whole in the window, the one taken marked', at760.n > 10 && at760.whole && at760.at === at760.field, at760);
// The box itself, its border too, keeps 16 px to the window's right edge:
// the names wrap onto another row before it reaches it.
const boxIn = () => js("(() => { const r = document.querySelector('#keyline .cands').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, window: innerWidth, in: r.left >= 8 && r.right <= innerWidth - 16 && r.top >= 0 }; })()");
check('at 760 px the list\'s box, border and all, keeps 16 px to the window\'s right edge', (await boxIn()).in, await boxIn());
check('at 760 px the field stays in the key line', await js("(() => { const f = document.querySelector('#keyline .cmdline input').getBoundingClientRect(), k = document.getElementById('keyline').getBoundingClientRect(); return f.left >= k.left && f.right <= k.right && f.top >= k.top; })()"));
await page.size(760, 600);
await sleep(200);
await page.shot('cmdline-760x600.png');
check('... and at 760 by 600 it keeps the 16 px too', (await boxIn()).in, await boxIn());
// The commands of round 4's marks and pins run the page's own: :marks
// opens the marks list as ' does, :pins and :bookmarks the view p and B
// open, each on its own list; :delmarks goes to slk, which deletes.
await page.size(1440, 900);
if ((await C()).open) await page.key('Escape');
const run = async (line) => {
  await page.asReader('slk.focusColumn(document.getElementById("channel"))');
  await page.key(':');
  await typeIn(line);
  await page.key('Enter');
  await sleep(150);
};
const sentBefore = lines().length;
await run('marks');
check(':marks opens the marks list and sends slk only its ask for the marks', (await js("!!slk.layers.find((l) => l.name === 'marks-list')?.open()"))
  && lines().length === sentBefore && s.posts.at(-1).type === 'marks-list', s.posts.slice(-2));
await page.key('Escape');
const keyboardList = () => js("document.querySelector('.pins-in .prow.at')?.closest('.plist')?.dataset.list || ''");
await run('pins');
check(':pins opens the pins view on the pins, and sends slk only its ask for the lists', (await js("!!document.querySelector('.pins-in')?.isConnected")) && (await keyboardList()) === 'pins'
  && lines().length === sentBefore && s.posts.at(-1).type === 'pins-list', { list: await keyboardList(), last: s.posts.at(-1) });
await page.asReader('slk.cover(null)'); // in the view : is the view's, as in slk's pins dialog
await run('bookmarks');
check(':bookmarks puts the view on the bookmarks', (await js("!!document.querySelector('.pins-in')?.isConnected")) && (await keyboardList()) === 'bookmarks' && lines().length === sentBefore, await keyboardList());
await page.asReader('slk.cover(null)');
await sleep(4200); // an earlier check's toast has gone
await run('delmarks ab');
c = await C();
check(':delmarks goes to slk, which deletes and says nothing, as in the terminal', lines().at(-1) === 'delmarks ab' && c.toast === '', { l: lines().at(-1), c });

// :agent and :retitle act on the open thread from any column, as slk's
// do (cmdAgent and cmdRetitle read the thread panel whatever pane has
// focus); with no thread open they say what slk says.
cmdCols = [CHANNEL_COL, THREAD_COL];
s.push('commands');
await sleep(150);
let from = s.posts.length;
await run('agent');
await run('retitle');
const sent = s.posts.slice(from).filter((p) => p.type === 'command').map((p) => `${p.name} ${p.channel}/${p.thread}`);
check(':agent and :retitle from the conversation\'s column run on the open thread', JSON.stringify(sent) === `["agent ${THREAD}","retitle ${THREAD}"]`, { col: await js('slk.headerMenu.col()'), sent, toast: (await C()).toast });
// With slk in no herdr pane their menu items are not offered (header.mjs),
// and typed they still reach slk, whose reason shows under the thread.
const note = await js("document.querySelector('#col-main .cmd-note')?.textContent || ''");
check(':retitle typed with slk in no herdr pane says slk\'s reason under the thread', note === herdrless.retitle, note);
cmdCols = [CHANNEL_COL];
s.push('commands');
await sleep(150);
from = s.posts.length;
await run('agent');
c = await C();
check(':agent with no thread open sends nothing and says what slk says', !s.posts.slice(from).some((p) => p.type === 'command') && c.toast === 'Open a thread first.' && c.kind === 'refused', c);

// :ws opens the workspace menu from any column, as slk's does. The menu
// hangs under the list's header, and under 900 px the list shows only
// while the keyboard is in it (picker.css): typed in the conversation at
// 760 px, the command goes to the list and opens the menu there.
twoWorkspaces = true;
s.push('list', 'workspaces');
await sleep(300);
const wsMenu = () => js(`(() => {
  const m = document.querySelector('.ws-menu'), r = m.getBoundingClientRect();
  return { open: !m.hidden, rows: m.querySelectorAll('.wsrow').length, inWindow: r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
    list: !!document.querySelector('#list .ws-pick')?.getClientRects().length, room: document.querySelector('.frame').dataset.room || '', toast: document.querySelector('#keyline .toast:not([hidden])')?.title || '' };
})()`);
for (const w of [1440, 760]) {
  await page.size(w, 900);
  await sleep(200);
  await run('ws');
  const m = await wsMenu();
  check(`:ws typed in the conversation at ${w} px opens the workspace menu, whole in the window, under the list's header`, m.open && m.rows === 2 && m.inWindow && m.list && !m.toast.startsWith('The workspace menu'), m);
  await page.key('Escape');
}
await page.size(1440, 900);
await sleep(200);
// With the list hidden by his Ctrl+B the command leaves it hidden and
// says why no menu opened.
await page.key('b', { ctrl: true });
await sleep(4200); // an earlier check's toast has gone
await run('ws');
c = await C();
check(':ws with the list hidden by Ctrl+B opens nothing and says the list is hidden', !(await wsMenu()).open && c.toast === 'The workspace menu opens from the channel list, which is hidden now.' && c.kind === 'refused', c);
await page.key('b', { ctrl: true });

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=composer
