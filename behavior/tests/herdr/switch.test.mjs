// Section 9 of the catalogue: switching between the terminal and the page.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, herdrFor, openThread } from './herdr.mjs';

// The requests that move panes about, in order.
const switching = (herdr) => herdr.of('pane.split', 'pane.focus', 'pane.zoom', 'pane.close').map((r) => [r.method, r.params]);
// The page's address, from the line slk typed to open it in a herdr pane.
const typedAddress = (herdr) => herdr.sent('pane.send_input').map((r) => r.params.text.match(/^terminal-browser open '(http:[^']+)'$/)).filter(Boolean).at(-1)?.[1];
// What herdr says runs in a pane's foreground.
const runs = (...cmdlines) => ({ process_info: { shell_pid: 100, foreground_processes: cmdlines.map((cmdline, i) => ({ pid: 200 + i, cmdline })) } });

// inHerdr is a slk in a herdr pane, in view, that can serve its page.
async function inHerdr(t) {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const tui = await w.terminal({ page: true });
  await connected(tui);
  await herdr.subscribed();
  return { w, herdr, tui };
}

// reader reads the page at address as an open page does: it holds the
// page's event stream (slk fills the page's parts only while a page
// reads), posts actions as the page's script does, and reads what became
// of each in the part the page reads it from.
async function reader(w, address) {
  const { host, pathname } = new URL(address);
  await w.exec(['curl', '-sN', '-o', '/dev/null', `http://${host}${pathname}events`], { detach: true });
  const part = async (name) => (await w.page.http({ path: `${pathname}part/${name}`, host: 'localhost' })).body;
  await until(async () => (await part('outcomes')).startsWith('<div>'), 'the page\'s parts filled once a page reads');
  let actions = 0;
  // act posts one action and answers its outcome: { state, reason }.
  const act = async (fields) => {
    const id = `by-hand-${++actions}`;
    const posted = await w.page.http({ method: 'POST', path: `${pathname}action`, host: 'localhost', headers: { Origin: `http://${host}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...fields }) });
    assert.equal(posted.status, 202, `slk takes the page's action (${posted.body})`);
    return until(async () => {
      const m = (await part('outcomes')).match(new RegExp(`<i data-id="${id}" data-state="([a-z]+)"[^>]*>([^<]*)</i>`));
      return m && m[1] !== 'pending' && { state: m[1], reason: m[2].replaceAll('&#39;', '\'').replaceAll('&amp;', '&') };
    }, `what became of the page's action ${JSON.stringify(fields)}`);
  };
  return { act, part };
}
const showTerminal = { type: 'show-pane', pane: 'terminal' };

behavior('herdr/alt-w-fills-tab-with-page', 'alt+w makes sure the page\'s pane is there, opening it when it is not and also when the reader closed it, gives it focus and asks herdr to zoom it, so the page fills the tab; slk\'s own conversation, thread and cursor are as they were', async (t) => {
  const { herdr, tui } = await inHerdr(t);
  await tui.keys('k');
  await openThread(tui);
  const before = await tui.until((s) => s.includes('I will bring the mounting kit.') && !/U0[A-Z]/.test(s), 'the thread with its replies and their authors\' names');

  // No pane yet: slk opens the page in a pane to its right and zooms it.
  await tui.keys('M-w');
  await herdr.until(() => herdr.sent('pane.zoom').length === 1, 'pane.zoom for the page\'s pane');
  assert.deepEqual(switching(herdr), [['pane.split', { direction: 'right', target_pane_id: 'p_1', focus: true }], ['pane.zoom', { pane_id: 'p_new1', mode: 'on' }]], 'a pane split to the right of slk\'s, with focus, and zoomed');
  const address = typedAddress(herdr);
  assert.ok(address, `the browser opened on the page in the new pane (${JSON.stringify(herdr.sent('pane.send_input').map((r) => r.params))})`);
  assert.equal(herdr.sent('pane.send_input')[0].params.pane_id, 'p_new1');

  // The pane is there, the browser still on the page: focus and zoom, no second pane.
  herdr.answer('pane.process_info', ({ pane_id }) => (pane_id === 'p_new1' ? runs(`terminal-browser open '${address}'`) : { error: { code: 'pane_not_found', message: `pane ${pane_id} not found` } }));
  herdr.requests.length = 0;
  await tui.keys('M-w');
  await herdr.until(() => herdr.sent('pane.zoom').length === 1, 'pane.zoom for the pane that is there');
  assert.deepEqual(switching(herdr), [['pane.focus', { pane_id: 'p_new1' }], ['pane.zoom', { pane_id: 'p_new1', mode: 'on' }]], 'the pane that shows the page is given focus and zoomed, and no second pane is made');

  // The reader closed the page's pane: slk opens it again.
  herdr.panes.delete('p_new1');
  herdr.answer('pane.process_info', ({ pane_id }) => ({ error: { code: 'pane_not_found', message: `pane ${pane_id} not found` } }));
  herdr.requests.length = 0;
  await tui.keys('M-w');
  await herdr.until(() => herdr.sent('pane.zoom').length === 1, 'pane.zoom after the reader closed the page\'s pane');
  assert.deepEqual(switching(herdr), [['pane.split', { direction: 'right', target_pane_id: 'p_1', focus: true }], ['pane.zoom', { pane_id: 'p_new2', mode: 'on' }]], 'the page is opened in a new pane again, and zoomed');

  assert.equal(await tui.screen(), before, 'slk\'s conversation, thread and cursor are as they were');
});

behavior('herdr/W-unzooms-to-side-by-side', 'W in the terminal, besides showing the page\'s pane as it always does, asks herdr to take the zoom off that pane, so terminal and page sit side by side again: with the page filling the tab after alt+w, and with the terminal filling it after the page\'s switch', async (t) => {
  const { w, herdr, tui } = await inHerdr(t);
  await tui.keys('M-w');
  await herdr.until(() => herdr.sent('pane.zoom').length === 1, 'the page filling the tab after alt+w');
  const address = typedAddress(herdr);
  herdr.answer('pane.process_info', ({ pane_id }) => (pane_id === 'p_new1' ? runs(`terminal-browser open '${address}'`) : { error: { code: 'pane_not_found', message: `pane ${pane_id} not found` } }));
  const sideBySide = [['pane.focus', { pane_id: 'p_new1' }], ['pane.zoom', { pane_id: 'p_new1', mode: 'off' }]];

  // The page fills the tab.
  herdr.requests.length = 0;
  await tui.keys('W');
  await herdr.until(() => herdr.sent('pane.zoom').length === 1, 'pane.zoom after W, with the page filling the tab');
  assert.deepEqual(switching(herdr), sideBySide, 'W with the page filling the tab: the page\'s pane is given focus, as W always does, and the zoom is taken off it');

  // The terminal fills the tab.
  const page = await reader(w, address);
  assert.deepEqual(await page.act(showTerminal), { state: 'done', reason: '' }, 'the page\'s switch has the terminal fill the tab');
  herdr.requests.length = 0;
  await tui.keys('W');
  await herdr.until(() => herdr.sent('pane.zoom').length === 1, 'pane.zoom after W, with the terminal filling the tab');
  assert.deepEqual(switching(herdr), sideBySide, 'W with the terminal filling the tab: the page\'s pane is given focus and the zoom is taken off it');
});

behavior('herdr/page-shows-terminal', 'the page\'s action show-pane with pane terminal has slk ask herdr to zoom its own pane, so the terminal fills the tab; a show-pane that names any other pane is refused with "slk shows only its terminal from the page."', async (t) => {
  const { w, herdr, tui } = await inHerdr(t);
  await tui.keys('M-w');
  await herdr.until(() => herdr.sent('pane.zoom').length === 1, 'the page open in a pane beside slk');
  const page = await reader(w, typedAddress(herdr));
  herdr.requests.length = 0;

  const shown = await page.act(showTerminal);
  assert.deepEqual(shown, { state: 'done', reason: '' }, 'the action is done');
  assert.deepEqual(herdr.sent('pane.zoom').map((r) => r.params), [{ pane_id: 'p_1', mode: 'on' }], 'herdr is asked to zoom slk\'s own pane');

  const other = await page.act({ type: 'show-pane', pane: 'page' });
  assert.deepEqual(other, { state: 'refused', reason: 'slk shows only its terminal from the page.' }, 'a show-pane for another pane is refused in these words');
  assert.equal(herdr.sent('pane.zoom').length, 1, 'and herdr is asked for nothing more');
});

behavior('herdr/switch-refusals', 'a switch that cannot be done sends herdr nothing, or nothing more, and tells the reader why: from the terminal outside herdr, with the tab not in view and with herdr failing; from the page with slk not in herdr, with the tab not in view and with herdr failing', async (t) => {
  // Outside herdr: alt+w in the terminal, then the page's action.
  {
    const w = await world(t);
    const tui = await w.terminal({ page: true });
    await connected(tui);
    await tui.keys('M-w');
    await tui.until((s) => s.includes('The web page shows in a herdr pane: run slk inside herdr'), 'the terminal\'s words outside herdr');
    const page = await reader(w, (await tui.openPage()).wayIn);
    assert.deepEqual(await page.act(showTerminal), { state: 'refused', reason: 'There is no terminal pane to show: slk is not running inside herdr.' }, 'the page\'s words when slk is not in herdr');
  }

  // Inside herdr.
  const { w, herdr, tui } = await inHerdr(t);
  await tui.keys('M-w');
  await herdr.until(() => herdr.sent('pane.zoom').length === 1, 'the page open in a pane beside slk');
  const address = typedAddress(herdr);
  herdr.answer('pane.process_info', () => runs(`terminal-browser open '${address}'`));
  const page = await reader(w, address);
  const moved = () => switching(herdr).length;

  // The tab is not in view: slk is told, and a message that comes is not drawn.
  herdr.view(false);
  await w.workspace.post('general', { from: 'ben', text: 'The van is outside.' });
  await stays(async () => !(await tui.screen()).includes('The van is outside.'), 'slk\'s tab not in view: the new message is not drawn', 1000);
  herdr.requests.length = 0;
  assert.deepEqual(await page.act(showTerminal), { state: 'refused', reason: 'slk\'s tab in herdr is not on screen, so the terminal was not shown.' }, 'the page\'s words when the tab is not in view');
  // alt+w, then Enter, which opens the selected message's thread: slk tells herdr its new place once it has read both keys.
  await tui.keys('M-w');
  await tui.keys('Enter');
  await herdr.until(() => herdr.sent('pane.report_agent').some((r) => r.params.resume_argv?.length === 2), 'slk past the alt+w, by its report of the thread it opened after it');
  assert.equal(moved(), 0, 'nothing is sent to herdr for a switch asked for while the tab is not in view');
  herdr.view(true);
  await tui.until((s) => s.includes('slk\'s herdr tab is not on screen, so the web page was not shown'), 'the terminal\'s words when the tab is not in view');

  // herdr fails the zoom.
  herdr.answer('pane.zoom', () => ({ error: { code: 'internal', message: 'no zoom today' } }));
  herdr.requests.length = 0;
  assert.deepEqual(await page.act(showTerminal), { state: 'failed', reason: 'herdr did not show the terminal.' }, 'the page\'s words when herdr fails');
  await tui.keys('M-w');
  await tui.until((s) => s.includes('herdr did not show the web page full size'), 'the terminal\'s words when herdr fails');
  assert.deepEqual(herdr.sent('pane.zoom').map((r) => r.params), [{ pane_id: 'p_1', mode: 'on' }, { pane_id: 'p_new1', mode: 'on' }], 'herdr was asked once for each switch, and for nothing more after it failed');
});

behavior.todo('herdr/terminal-button-shows-only-with-a-terminal', 'the page\'s header has a button "Alt+W Terminal" when a terminal slk inside herdr serves it and none otherwise, and a refused switch shows its reason under the header for six seconds', 'shows only on the page, in a browser: this area\'s tests may not drive one (the brief: no page checks)');
