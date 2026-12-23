// Section 2 of the catalogue: where the pane is, and whether it is in view.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, focused, herdrFor, linkTo, openAgentThread, openChannel } from './herdr.mjs';
import { withAgent } from './workspace.mjs';

// arrives posts a message in #general and answers its text: what a slk
// whose tab is in view draws at once, and one whose tab is not leaves
// off the screen.
let said = 0;
const arrives = async (w) => {
  const text = `Crate ${++said} is on the dock.`;
  await w.workspace.post('general', { from: 'ben', text });
  return text;
};
const notDrawn = (tui, text, why) => stays(async () => !(await tui.screen()).includes(text), `the message off the screen ${why}`, 1000);
const drawn = (tui, text, why) => tui.until((s) => s.includes(text), `the message drawn ${why}`);

behavior('herdr/viewed-state-from-herdr', 'slk asks herdr for its pane and its workspace at its start and when a tab, pane or workspace closes or is made, subscribes with events.subscribe, and takes its tab as in view exactly when the workspace has focus and the tab is the workspace\'s active tab', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w, { inView: false });
  const tui = await w.terminal();
  await connected(tui);
  await herdr.subscribed();
  assert.deepEqual(herdr.of('pane.get', 'workspace.get', 'events.subscribe').slice(0, 3).map((r) => [r.method, r.params.pane_id || r.params.workspace_id]), [['pane.get', 'p_1'], ['workspace.get', 'w_1'], ['events.subscribe', undefined]], 'at its start slk asks for its pane, then its workspace, then subscribes');
  assert.deepEqual(herdr.sent('events.subscribe')[0].params.subscriptions.map((s) => s.type).sort(), ['pane.closed', 'pane.exited', 'pane.moved', 'tab.closed', 'tab.focused', 'workspace.closed', 'workspace.created', 'workspace.focused']);

  // Another tab is the workspace's active one: not in view.
  let text = await arrives(w);
  await notDrawn(tui, text, 'while another tab is the active one');
  // The tab takes focus: in view.
  herdr.event({ event: 'tab_focused', data: { type: 'tab_focused', workspace_id: 'w_1', tab_id: 't_1' } });
  await drawn(tui, text, 'once herdr says slk\'s tab took focus');

  // Another workspace takes focus: the tab is its workspace's active one, and not in view.
  herdr.event({ event: 'workspace_focused', data: { type: 'workspace_focused', workspace_id: 'w_2' } });
  text = await arrives(w);
  await notDrawn(tui, text, 'while another workspace has focus');
  herdr.event({ event: 'workspace_focused', data: { type: 'workspace_focused', workspace_id: 'w_1' } });
  await drawn(tui, text, 'once herdr says slk\'s workspace took focus');

  // A tab closes, and herdr sends no word of where focus went: slk asks.
  const asked = herdr.of('pane.get', 'workspace.get').length;
  herdr.workspaces.get('w_1').active_tab_id = 't_2';
  herdr.event({ event: 'tab_closed', data: { type: 'tab_closed', workspace_id: 'w_1', tab_id: 't_7' } });
  await herdr.until(() => herdr.of('pane.get', 'workspace.get').length === asked + 2, 'pane.get and workspace.get again after a tab closed');
  text = await arrives(w);
  await notDrawn(tui, text, 'after herdr answered that another tab is the active one');
  herdr.workspaces.get('w_1').active_tab_id = 't_1';
  herdr.event({ event: 'workspace_created', data: { type: 'workspace_created', workspace_id: 'w_3' } });
  await herdr.until(() => herdr.of('pane.get', 'workspace.get').length === asked + 4, 'pane.get and workspace.get again after a workspace was made');
  await drawn(tui, text, 'after herdr answered that slk\'s tab is the active one');
});

behavior('herdr/focus-moved-without-event', 'when herdr\'s focus moves in a way that sends slk no event, slk asks again where its pane is and whether it is in view after thirty seconds, and takes the answer', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await herdr.subscribed();
  const subscribed = Date.now();
  await connected(tui);
  const asked = herdr.of('pane.get', 'workspace.get').length;

  // herdr's focus moves to another tab, and herdr sends slk no event.
  herdr.workspaces.get('w_1').active_tab_id = 't_elsewhere';
  await herdr.until(() => herdr.of('pane.get', 'workspace.get').length >= asked + 2, 'pane.get and workspace.get again with no event from herdr, thirty seconds after the subscription', 40_000);
  const after = Date.now() - subscribed;
  assert.ok(after > 25_000, `slk asks again once thirty seconds are over, not before (it asked ${after} ms after it subscribed)`);
  assert.deepEqual(herdr.of('pane.get', 'workspace.get').slice(asked, asked + 2).map((r) => [r.method, r.params.pane_id || r.params.workspace_id]), [['pane.get', 'p_1'], ['workspace.get', 'w_1']], 'it asks for its pane, then for its workspace');
  const text = await arrives(w);
  await notDrawn(tui, text, 'after slk took herdr\'s answer that another tab is the active one');
});

behavior('herdr/follows-a-moved-pane', 'after herdr\'s move event for slk\'s own pane, known by its terminal id or by its previous id, every later request names the pane\'s new id; a move of somebody else\'s pane changes nothing', async (t) => {
  const w = await world(t, { workspace: withAgent() });
  // The newest message of #general holds a Slack link, for O to open in a new tab.
  await w.workspace.post('general', { from: 'ben', text: `The checklist is here: <${linkTo(w, 'launch', w.workspace.history('launch')[0].ts)}>` });
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await herdr.subscribed();
  const reportOf = (title) => herdr.sent('pane.report_metadata').find((r) => r.params.title === title);

  // Somebody else's pane moves: herdr holds that pane too, where it went.
  herdr.panes.set('p_71', { pane_id: 'p_71', tab_id: 't_70', workspace_id: 'w_70', terminal_id: 'term_70', tokens: {} });
  herdr.tabs.set('t_70', { tab_id: 't_70', workspace_id: 'w_70', label: '1' });
  herdr.workspaces.set('w_70', { workspace_id: 'w_70', focused: true, active_tab_id: 't_70' });
  herdr.event({ event: 'pane_moved', data: { type: 'pane_moved', previous_pane_id: 'p_70', pane: { pane_id: 'p_71', tab_id: 't_70', workspace_id: 'w_70', terminal_id: 'term_70' } } });
  await openChannel(tui, 'launch');
  await herdr.until(() => reportOf('#launch'), 'the report of #launch');
  assert.equal(reportOf('#launch').params.pane_id, 'p_1', 'after somebody else\'s pane moved, slk\'s report names its own pane as before');

  // slk's pane moves to another workspace: herdr's event carries its terminal id.
  herdr.moved({ pane: 'p_5', tab: 't_5', workspace: 'w_5' });
  await herdr.until(() => herdr.sent('workspace.get').some((r) => r.params.workspace_id === 'w_5'), 'slk asking for the workspace its pane moved to');
  await openChannel(tui, 'general');
  await herdr.until(() => herdr.sent('pane.report_metadata').filter((r) => r.params.title === '#general').length === 2, 'the report of #general after the move');
  assert.equal(herdr.sent('pane.report_metadata').at(-1).params.pane_id, 'p_5', 'the report after the move names the pane\'s new id');
  assert.equal(herdr.sent('pane.report_agent').at(-1).params.pane_id, 'p_5');
  // A new tab, opened by O on the message with the link, is made in the workspace the pane is in now.
  await tui.keys('O');
  await herdr.until(() => herdr.sent('pane.send_input').length === 1, 'the link opened in a new tab after the move');
  assert.deepEqual(herdr.sent('tab.create').map((r) => r.params.workspace_id), ['w_5'], 'the new tab is made in the workspace the pane moved to');

  // It moves again, and this herdr's event carries no terminal id: the previous id says whose pane it is.
  herdr.moved({ pane: 'p_6', tab: 't_6', workspace: 'w_6', terminal: false });
  await herdr.until(() => herdr.sent('workspace.get').some((r) => r.params.workspace_id === 'w_6'), 'slk asking for the workspace its pane moved to, the second time');
  await openChannel(tui, 'launch');
  await herdr.until(() => herdr.sent('pane.report_metadata').filter((r) => r.params.title === '#launch').length === 2, 'the report of #launch after the second move');
  assert.equal(herdr.sent('pane.report_metadata').at(-1).params.pane_id, 'p_6', 'the report after the second move names the pane\'s newest id');
  // The tab slk names after an agent's thread is the one the pane is in now.
  await openAgentThread(tui);
  await herdr.until(() => herdr.sent('tab.rename').length === 1, 'the tab named after the agent\'s thread, after the second move');
  assert.deepEqual([herdr.sent('tab.get').at(-1).params.tab_id, herdr.sent('tab.rename')[0].params.tab_id], ['t_6', 't_6'], 'slk asks for the tab the pane moved to, and renames that one');
});

behavior('herdr/reconnects-after-herdr-restart', 'when herdr answers the subscription with anything but subscription_started, slk asks for its pane again and subscribes again five seconds later, and goes on every five seconds until herdr acknowledges', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  herdr.answer('events.subscribe', () => ({ type: 'something_else' }));
  const subscribes = () => herdr.sent('events.subscribe').length;
  const at = [];
  const tries = async (n, what) => {
    await herdr.until(() => subscribes() === n, what);
    at.push(Date.now());
  };
  const tui = await w.terminal();
  await tries(1, 'slk\'s first subscription');
  await tries(2, 'slk subscribing again after herdr answered the subscription with something else');
  herdr.answer('events.subscribe', () => ({ type: 'subscription_started' }));
  await tries(3, 'slk subscribing a third time');
  assert.ok(at[1] - at[0] > 4000 && at[2] - at[1] > 4000, `each try comes five seconds after the one before, not sooner (${at[1] - at[0]} ms, ${at[2] - at[1]} ms)`);
  assert.equal(herdr.sent('pane.get').length, 3, 'slk asks for its pane before each subscription');

  // Acknowledged: slk reads on. A tab closes, and slk asks where its pane is.
  await connected(tui);
  herdr.event({ event: 'tab_closed', data: { type: 'tab_closed', workspace_id: 'w_1', tab_id: 't_7' } });
  await herdr.until(() => herdr.sent('pane.get').length === 4, 'slk reading herdr\'s events once the subscription was acknowledged');
  assert.equal(subscribes(), 3, 'and it subscribes no more');
});

behavior('herdr/moved-pane-found-after-restart', 'a slk relaunched in a pane that was moved, with the launch id herdr no longer knows, uses the id it saved in its cache the last time it found its pane, sends again under that id the row, command and title that left under the launch id, and carries on from there', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const first = await w.terminal();
  await connected(first);
  await herdr.subscribed();
  herdr.moved({ pane: 'p_9', tab: 't_9', workspace: 'w_9' });
  await until(async () => (await w.cache('select * from herdr_pane_ids')).some((row) => Object.values(row).includes('p_1') && Object.values(row).includes('p_9')), 'the moved pane\'s id saved in the cache under the launch id');
  await first.stop();

  // herdr now knows the pane as p_9 alone; the pane's shell still says
  // p_1. herdr answers an error to what slk asks about a pane until the
  // first row of the slk started again has come: so that row leaves under
  // the launch id, the only one slk has, where slk would else have found
  // its pane before it sent a row.
  const before = herdr.requests.length;
  const since = () => herdr.requests.slice(before);
  const under = (pane) => since().filter((r) => r.method.startsWith('pane.report_') && r.params.pane_id === pane).map((r) => [r.method, r.params.resume_argv ?? r.params.title]);
  const known = ({ pane_id }) => (herdr.panes.has(pane_id) ? { pane: herdr.panes.get(pane_id) } : { error: { code: 'pane_not_found', message: `pane ${pane_id} not found` } });
  herdr.answer('pane.get', (asked) => (under('p_1').length < 2 ? { error: { code: 'starting', message: 'herdr is starting' } } : known(asked)));
  const again = await w.terminal();
  await connected(again);
  await herdr.until(() => under('p_1').length === 2, 'the row and title of the slk started again, under the launch id');
  await herdr.until(() => since().some((r) => r.method === 'workspace.get' && r.params.workspace_id === 'w_9'), 'the slk started again asking for the moved pane\'s workspace');
  assert.deepEqual(since().filter((r) => r.method === 'pane.get').map((r) => r.params.pane_id).slice(-2), ['p_1', 'p_9'], 'slk asks for the launch id, then for the id it saved');
  // The row that left under the launch id goes again under the saved id,
  // with no change of place.
  await herdr.until(() => under('p_9').length === 2, 'the row and title of the slk started again, sent again under the id it found its pane by');
  assert.deepEqual(under('p_9'), [['pane.report_agent', ['slk']], ['pane.report_metadata', '#general']], 'the row with the command, then the title, under the saved id');
  assert.deepEqual(under('p_1'), under('p_9'), 'the same pair as left under the launch id');
  await openChannel(again, 'launch');
  await herdr.until(() => since().some((r) => r.method === 'pane.report_metadata' && r.params.title === '#launch'), 'the report of #launch from the slk started again');
  assert.equal(since().find((r) => r.method === 'pane.report_metadata' && r.params.title === '#launch').params.pane_id, 'p_9', 'a report from the slk started again names the moved pane\'s id, the one it saved');
});

behavior('herdr/outside-herdr-pane-counts-as-viewed', 'outside herdr, and inside herdr before herdr\'s first answer about the pane, the pane counts as in view: frames are drawn and read marks go', async (t) => {
  const w = await world(t);
  const read = (m) => w.slack.sent('conversations.mark').filter((r) => r.fields.ts === m.ts).length;

  const outside = await w.terminal();
  await connected(outside);
  await focused(outside);
  let m = await w.workspace.post('general', { from: 'ben', text: 'The first crate is on the dock.' });
  await drawn(outside, m.text, 'by a slk outside herdr');
  await w.slack.until(() => read(m) === 1, 'the read mark of a slk outside herdr', 12_000);
  await outside.stop();

  // A herdr that has not said where the pane is: every answer is empty.
  const herdr = await w.herdr();
  const inside = await w.terminal();
  await connected(inside);
  await herdr.until(() => herdr.sent('pane.get').length, 'slk asking herdr for its pane');
  await focused(inside);
  m = await w.workspace.post('general', { from: 'ben', text: 'The second crate is on the dock.' });
  await drawn(inside, m.text, 'by a slk inside herdr before herdr\'s first answer about its pane');
  await w.slack.until(() => read(m) === 1, 'the read mark of a slk inside herdr before herdr\'s first answer about its pane', 12_000);
});
