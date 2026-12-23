// An app's Home tab under the keyboard: where the focus is, what a
// redraw does to it, how the Home scrolls, and the keys it holds back.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { actions, barred, button, chooseRow, clickOn, header, hint, homeView, inList, listMarks, option, pane, presses, publish, relayHome, section, select, selected, statusBar, viewUpdated, RELAY, ROW } from './relay.mjs';

// The hint line names the focused control's keys, in lower case: a
// button "Track" is focused when the line ends "enter track  m messages".
const onControl = (name) => (screen) => new RegExp(`enter ${name}  m messages$`).test(hint(screen));
const focusOn = (tui, name, what) => tui.until(onControl(name), what || `the focus on the button "${name}" (the hint line names its keys)`);

// The Home's body: the pane's rows between the blank row under the tab
// row and the blank row above the hint line, without the borders, the
// scroll bar and the focus bar.
const body = (screen) => {
  const rows = pane(screen).split('\n').map((row) => row.replace(/[┃│█▌▐]/g, ' ').trim());
  return rows.slice(rows.findIndex((row) => /^Home( {3}Messages)?$/.test(row)) + 2, rows.findLastIndex((row) => row.endsWith('m messages')) - 1);
};
// A text of many rows, each its own: "Row 01", "Row 02", …
const tall = (n) => Array.from({ length: n }, (_, i) => `Row ${String(i + 1).padStart(2, '0')}`).join('\n');

behavior('tui-apps/home-redraw-keeps-focus', 'when an app redraws its Home the focus stays on the same control: found by its block and action ids, else by its action id, else at the same place among the controls; an open list of options closes and sends nothing; another app\'s redraw changes nothing', async (t) => {
  // Two rows of a list end the Home, each with the same button: one action id, told apart by their blocks.
  const list = [section('Lobby screen', 'r1', button('Open', 'open')), section('Dock trolley', 'r2', button('Open', 'open'))];
  const { w, tui, held } = await relayHome(t, [section('Screens arrive Thursday', 's1', button('Track', 'track')), actions('a1', button('Earlier', 'earlier'), button('Later', 'later')), ...list]);
  await focusOn(tui, 'track');
  await tui.keys('j');
  await focusOn(tui, 'earlier');
  const redrawn = (text) => tui.until((s) => pane(s).includes(text) && /enter \w+  m messages$/.test(hint(s)), `the redrawn Home ("${text}")`);

  // The same ids, behind a control that was not there.
  await publish(w, held, homeView(w, [section('A row that is new', 's0', button('Fresh', 'fresh')), section('Screens arrive Friday', 's1', button('Track', 'track')), actions('a1', button('Earlier', 'earlier'), button('Later', 'later')), ...list]));
  assert.match(hint(await redrawn('Screens arrive Friday')), /enter earlier  m messages$/, 'the focus stays on the control with the same block and action ids, though a control came before it');

  // The same action id on two controls: the block id tells which one.
  await tui.keys('j', 'j', 'j');
  await tui.until((s) => barred(s).some((row) => row.startsWith('Dock trolley')), 'the focus on the second row of the list, "Dock trolley"');
  await publish(w, held, homeView(w, [section('A row that is newer', 's9', button('Newest', 'newest')), section('A row that is new', 's0', button('Fresh', 'fresh')), section('Screens arrive Friday', 's1', button('Track', 'track')), actions('a1', button('Earlier', 'earlier'), button('Later', 'later')), ...list]));
  assert.deepEqual(barred(await redrawn('A row that is newer')).map((row) => row.replace(/\s+\[ Open \]$/, '')), ['Dock trolley'], 'the focus stays on the second of two rows whose buttons share an action id: found by its block id, though a control came before it');
  await tui.keys('k', 'k', 'k');
  await focusOn(tui, 'earlier');

  // New block ids, the same action ids, in another order.
  await publish(w, held, homeView(w, [actions('z1', button('Later', 'later'), button('Earlier', 'earlier')), section('Screens arrive Saturday', 'z2', button('Track', 'track'))]));
  assert.match(hint(await redrawn('Screens arrive Saturday')), /enter earlier  m messages$/, 'the focus stays on the control with the same action id when its block has a new id');

  // No id is left: the focus was on the second control, and stays second.
  const order = section('Order', 'y3', select('sort', [option('Newest first', 'new'), option('Oldest first', 'old')], option('Newest first', 'new')));
  await publish(w, held, homeView(w, [section('Screens arrive Sunday', 'y1', button('Alpha', 'alpha')), section('Trolleys arrive Sunday', 'y2', button('Beta', 'beta')), order]));
  assert.match(hint(await redrawn('Screens arrive Sunday')), /enter beta  m messages$/, 'with none of its ids left, the focus stays at the same place among the controls');

  await w.slack.send(viewUpdated(homeView(w, [section('Notes for you', 'q1', button('Other', 'other'))], { id: 'V0NOTESHOME', app: 'A0NOTES' })));
  await stays(async () => { const s = await tui.screen(); return pane(s).includes('Screens arrive Sunday') && !pane(s).includes('Notes for you'); }, 'the Home as it was after another app\'s redraw', 1500);

  await tui.keys('j');
  await tui.keys('Enter');
  await tui.until((s) => hint(s).startsWith('enter choose  esc close') && pane(s).includes('( ) Oldest first'), 'the select\'s options, open');
  await publish(w, held, homeView(w, [section('Screens arrive Monday', 'y1', button('Alpha', 'alpha')), section('Trolleys arrive Sunday', 'y2', button('Beta', 'beta')), order]));
  const closed = await tui.until((s) => pane(s).includes('Screens arrive Monday') && !pane(s).includes('( ) Oldest first'), 'the options closed by the redraw');
  assert.doesNotMatch(hint(closed), /esc close/, 'the hint line names the control\'s keys again');
  await stays(() => presses(w).length === 0, 'no press sent by a redraw', 1000);
});

behavior('tui-apps/home-j-k-move', 'j, k, Down and Up move the Home\'s focus between its controls: a section with a button is one control with a bar at the left of all its rows, each button of a row of buttons is one, and the hint line names the focused control\'s keys; past the last control the Home scrolls one row', async (t) => {
  const { tui } = await relayHome(t, [header('Deliveries'), section('Screens arrive Thursday\nBring the trolley', 's1', button('Track', 'track')), actions('a1', button('Earlier', 'earlier'), button('Later', 'later')), section(tall(60), 'rows')], { rows: 30 });
  const start = await focusOn(tui, 'track', 'the focus on the first control, the section with "Track"');
  assert.match(barred(start).join(' | '), /^Screens arrive Thursday\s+\[ Track \] \| Bring the trolley$/, 'a bar at the left of both rows of the focused section');

  await tui.keys('j');
  const second = await focusOn(tui, 'earlier', 'the focus on "Earlier" after j');
  assert.ok(!barred(second).some((row) => row.includes('Screens arrive Thursday')), 'no bar on the section once the focus left it');
  await tui.keys('Down');
  await focusOn(tui, 'later', 'the focus on "Later" after Down');
  await tui.keys('k');
  await focusOn(tui, 'earlier', 'the focus on "Earlier" after k');
  await tui.keys('Up');
  const back = await focusOn(tui, 'track', 'the focus on the section with "Track" after Up');
  assert.equal(barred(back).length, 2, 'the bar is back on both rows of the section');

  await tui.keys('j', 'j');
  const last = await focusOn(tui, 'later');
  await tui.keys('j');
  const scrolled = await tui.until((s) => body(s)[0] === body(last)[1], 'the Home one row further down after j on the last control');
  assert.deepEqual(body(scrolled).slice(0, -1), body(last).slice(1), 'every row moved up by one');
  assert.ok(onControl('later')(scrolled), 'the focus stays on the last control');
});

behavior('tui-apps/home-paging-keys', 'PgDn pages an app\'s Home down by the pane\'s height less one row of context, PgUp, Ctrl+D and Ctrl+U scroll it, G goes to the last control and g to the first; the direct message under the Home does not move and Slack is asked for none of its history', async (t) => {
  const said = Array.from({ length: 60 }, (_, i) => `Relay said thing ${i + 1}.`);
  const { w, tui } = await relayHome(t, [section('Top of the Home', 'p0', button('First', 'first')), section(tall(90), 'rows'), section('End of the Home', 'p9', button('Last', 'last'))], { rows: 30, said });
  const top = await focusOn(tui, 'first');
  const history = () => w.slack.sent('conversations.history').filter((r) => r.fields.channel === RELAY.dm).length;
  // The direct message under the Home, as the Messages tab shows it.
  const saidThere = (screen) => (pane(screen).match(/Relay said thing \d+\./g) || []).join(' ');
  await tui.keys('m');
  await tui.until((s) => pane(s).includes('m home') && saidThere(s), 'the direct message, on the Messages tab');
  await tui.keys('m');
  await focusOn(tui, 'first');
  await tui.keys('m');
  const under = saidThere(await tui.until((s) => pane(s).includes('m home') && saidThere(s), 'the direct message, on the Messages tab a second time'));
  await tui.keys('m');
  await focusOn(tui, 'first');
  const asked = history();
  const depth = (screen) => Number(/Row (\d\d)/.exec(body(screen).join(' '))?.[1] || 0);

  await tui.keys('PageDown');
  const paged = await tui.until((s) => body(s)[0] !== body(top)[0], 'the Home scrolled by PgDn');
  assert.equal(body(paged)[0], body(top).at(-1), 'a page down keeps one row of context: the last row is now the first');
  await tui.keys('PageUp');
  await tui.until((s) => body(s)[0] === body(top)[0], 'the Home\'s top again after PgUp');

  await tui.keys('C-d');
  const half = await tui.until((s) => depth(s) > 1, 'the Home scrolled down by Ctrl+D');
  assert.ok(depth(half) < depth(paged), 'by less than a page');
  await tui.keys('C-u');
  await tui.until((s) => body(s)[0] === body(top)[0], 'the Home\'s top again after Ctrl+U');

  await tui.keys('G');
  const end = await focusOn(tui, 'last', 'the focus on the last control after G');
  assert.match(pane(end), /End of the Home/, 'and the Home\'s end on screen');
  await tui.keys('g');
  const first = await focusOn(tui, 'first', 'the focus on the first control after g');
  assert.equal(body(first)[0], body(top)[0], 'and the Home\'s top on screen');

  await stays(() => history() === asked, 'no conversations.history for the direct message under the Home', 1000);
  await tui.keys('m');
  await tui.until((s) => pane(s).includes('m home') && saidThere(s) === under, 'the direct message where it was before the Home was scrolled, on the Messages tab');
});

behavior('tui-apps/home-esc', 'Esc on an app\'s Home stops a waiting press, else moves the keyboard to the channel list; while the Home is loading Esc moves to the channel list and every other key of the Home does nothing', async (t) => {
  const { w, tui, held } = await relayHome(t, [section('Screens arrive Thursday', 's1', button('Track', 'track', { value: 'screens' })), actions('a1', button('Earlier', 'earlier'), button('Later', 'later'))], { choose: false });
  const loading = (screen) => pane(screen).includes('Loading relay\'s Home…');
  const waiting = (screen) => pane(screen).includes('Waiting for relay…');
  // The loading line's spinner turns: the screen without it.
  const still = (screen) => screen.replace(/\S(?= Loading relay's Home…)/, '');
  let letGo;
  const back = new Promise((resolve) => (letGo = resolve));
  held.info = async () => void (await back);
  try {
    await chooseRow(tui, ROW);
    const before = still(await tui.until((s) => loading(s) && !inList(s), 'the line "Loading relay\'s Home…" with the keyboard in the pane, while Slack keeps its answer back'));

    // m first: left to normal mode it asks for a mark ("m…" in the status bar) and the next key names it.
    await tui.keys('m');
    await stays(async () => !statusBar(await tui.screen()).includes('m…'), 'no mark asked for by m while the Home loads', 1000);
    for (const key of ['j', 'k', 'g', 'G', 'Enter', 'o', 'O', 'PageDown', 'PageUp', 'C-d', 'C-u']) await tui.keys(key);
    await stays(async () => still(await tui.screen()) === before, 'the screen as it was, but for the spinner, after every key of the Home but Esc while it loads', 1500);
    assert.equal(presses(w).length, 0, 'and Slack was sent no press');

    await tui.keys('Escape');
    await tui.until((s) => inList(s) && loading(s), 'the keyboard in the channel list after Esc, the Home still loading');
  } finally {
    letGo();
  }
  await tui.until((s) => pane(s).includes('Screens arrive Thursday') && inList(s), 'the Home once Slack answers, the keyboard still in the channel list');
  await tui.keys('l');
  await tui.until((s) => !inList(s) && onControl('track')(s), 'the keyboard on the Home again, on its first button');

  // A press that waits: Esc stops the wait and stays on the Home.
  await tui.keys('o');
  await tui.until((s) => waiting(s) && hint(s).startsWith('esc stop waiting'), 'the button reading "Waiting for relay…" and the hint line beginning "esc stop waiting"');
  await tui.keys('Escape');
  await tui.until((s) => !waiting(s) && onControl('track')(s), 'the waiting label gone after Esc');
  await stays(async () => { const s = await tui.screen(); return !inList(s) && !waiting(s) && !/did not answer|failed/.test(statusBar(s)); }, 'the keyboard still on the Home, with no toast, for the ten seconds the wait would have run and one more', 11000);

  // With no press waiting, Esc leaves for the channel list.
  await tui.keys('Escape');
  await tui.until(inList, 'the keyboard in the channel list after an Esc with no press waiting');
  assert.equal(presses(w).length, 1, 'Slack was sent the one press');
});

behavior('tui-apps/home-control-needs-slack', 'on a control of an app\'s Home that slk cannot act on (a date picker) the hint line names no key, o and O do nothing, Enter shows the toast "This control needs Slack", and Slack gets nothing', async (t) => {
  const { w, tui, browser } = await relayHome(t, [section('Pick a delivery day', 's1', { type: 'datepicker', action_id: 'day', initial_date: '2026-12-24' })]);
  const home = await tui.until((s) => pane(s).includes('Pick a delivery day') && barred(s).length > 0, 'the Home with the focus on its date picker');
  assert.equal(hint(home), 'm messages', 'the hint line names no key for the control');

  await tui.keys('o', 'O');
  await stays(async () => !/needs Slack|failed/.test(statusBar(await tui.screen())) && (await browser.calls()).length === 0, 'nothing on screen and nothing opened after o and O', 1500);
  await tui.keys('Enter');
  await tui.until((s) => statusBar(s).includes('This control needs Slack'), 'the toast "This control needs Slack" after Enter');
  await stays(() => presses(w).length === 0, 'no press sent to Slack for a control slk cannot act on', 1000);
});

behavior('tui-apps/home-mouse', 'a click on a link in the Home\'s text opens it, a click on a control\'s row moves the focus there and presses nothing, a click under the body does nothing', async (t) => {
  // A Home taller than its pane, whose last control fills every row under the others.
  const { w, tui, browser } = await relayHome(t, [section('Read the <https://example.com/guide|delivery guide> first', 's0'), section('Screens arrive Thursday', 's1', button('Track', 'track')), actions('a1', button('Earlier', 'earlier'), button('Later', 'later')), section(tall(90), 'rows', button('Rows', 'rows'))], { rows: 30 });
  await focusOn(tui, 'track');

  await clickOn(tui, '[ Earlier ]');
  await focusOn(tui, 'earlier', 'the focus on "Earlier" after a click on its row');
  await clickOn(tui, 'Screens arrive Thursday');
  const before = await focusOn(tui, 'track', 'the focus on the section with "Track" after a click on its row');

  // Under the body: the hint line, and the blank row above it. The click
  // on the link after them is taken last, so both were taken by then.
  await clickOn(tui, 'm messages');
  await clickOn(tui, 'm messages', { dy: -1 });
  await clickOn(tui, 'delivery guide', { dx: 3 });
  await until(async () => (await browser.calls()).length === 1, 'the browser opened by a click on the link in the Home\'s text');
  assert.deepEqual(await browser.calls(), [['https://example.com/guide']], 'on the link\'s address');
  await stays(async () => (await tui.screen()) === before && presses(w).length === 0, 'the Home as it was after clicks under its body and on a link, and no press sent by any click', 1500);
});

behavior('tui-apps/home-message-keys-held', 'while an app\'s Home covers its direct message, the keys that act on a selected message, its links, its search or the message box do nothing, from the messages pane and from the channel list: the screen is the same after each key as before it, no request goes out, and the Home takes the next key', async (t) => {
  // The direct message under the Home ends with a message of the reader's
  // own that holds a link: one D would delete, E would edit and the link
  // keys would open.
  const { w, tui, browser } = await relayHome(t, [header('Deliveries'), actions('a1', button('Earlier', 'earlier'), button('Later', 'later'))], { said: ['Relay is set up for this workspace.', { from: 'ana', text: 'The plan: <https://example.com/floor-plan>' }] });
  await focusOn(tui, 'earlier');
  await tui.keys('m');
  await tui.until((s) => selected(s, 'The plan:'), 'the Messages tab with the reader\'s own message, the newest, selected');
  await tui.keys('m');
  // The Home with the focus on each of its two buttons, before any key.
  const homes = { earlier: await focusOn(tui, 'earlier') };
  await tui.keys('j');
  homes.later = await focusOn(tui, 'later');
  await tui.keys('k');
  await tui.until((s) => s === homes.earlier, 'the Home as it first was, after j and k');
  const asked = () => w.slack.requests.filter((r) => /^(apps\.actions|reactions|chat|pins|stars|files|search|conversations\.mark|users\.info)/.test(r.method)).map((r) => r.method).join(' ');
  const before = asked();

  // Type, edit, delete, copy, the links, download, mark unread, react,
  // fold, the shortcuts, search, the editor, images, buttons, forward,
  // the profile, a preview, save and zoom the thread.
  const held = ['i', 'E', 'D', 'y', 'Y', 'C', 'c', 'v', 'o', 'O', 'M-o', 'd', 'U', 'r', 'R', 'L', 'z', '.', '/', 'n', 'N', 'C-x', 'I', 'b', 'F', 'K', 'x', 'S', 't'];
  // One key at a time, each followed by the j or k that moves the Home's
  // focus to its other button: once the focus has moved the Home has taken
  // both, and the screen is the one it showed there before any key. Without
  // o and O, which are the Home's own keys on a button: they press it.
  let at = 'earlier';
  for (const key of held.filter((k) => k !== 'o' && k !== 'O')) {
    const next = at === 'earlier' ? 'later' : 'earlier';
    await tui.keys(key, next === 'later' ? 'j' : 'k');
    const after = await tui.until(onControl(next), `the Home taking the key after ${key} (its focus on "${next}"): ${key} went nowhere`, 8000);
    assert.equal(after, homes[next], `the screen after ${key} as it was before it`);
    at = next;
  }
  await stays(async () => (await tui.screen()) === homes[at] && asked() === before && (await browser.calls()).length === 0, 'the Home as it was, no request for a message and nothing opened in the browser, after the last of the keys', 1500);

  // The same from the channel list (without /, which filters the list
  // there), each key followed by the k or j that moves the list's mark.
  await tui.keys('Escape');
  const lists = { relay: await tui.until(inList, 'the keyboard in the channel list') };
  await tui.keys('k');
  lists.above = await tui.until((s) => listMarks(s) !== listMarks(lists.relay), 'the list\'s mark a row up, after k');
  await tui.keys('j');
  await tui.until((s) => s === lists.relay, 'the channel list as it first was, after k and j');
  at = 'relay';
  for (const key of held.filter((k) => k !== '/')) {
    const next = at === 'relay' ? 'above' : 'relay';
    await tui.keys(key, next === 'above' ? 'k' : 'j');
    const after = await tui.until((s) => listMarks(s) === listMarks(lists[next]), `the channel list taking the key after ${key} (its mark moved): ${key} went nowhere from the list`, 8000);
    assert.equal(after, lists[next], `the screen after ${key} in the channel list as it was before it`);
    at = next;
  }
  await stays(async () => (await tui.screen()) === lists[at] && asked() === before && (await browser.calls()).length === 0, 'the Home behind the channel list as it was, no request for a message and nothing opened in the browser, after the last of the keys there', 1500);
});

behavior.todo('tui-apps/home-button-styles', 'a primary button is bold in the accent colour and a danger button bold in the warning colour, never red', 'the terminal door reads the screen as plain text: it gives no colour and no weight, so neither button\'s style can be seen');
