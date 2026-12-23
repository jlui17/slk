// Section 4 of the catalogue: the tab's name.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, herdrFor, nextThreadUp, openAgentThread, openThread, renames, reportedThread } from './herdr.mjs';
import { labelModel, MODEL_HOST, withLabelModel } from './model.mjs';
import { AGENT, withAgent } from './workspace.mjs';

// An agent's thread with these words as its first message.
const thread = (words) => ({ from: 'ana', text: `<@${AGENT}> ${words}`, replies: [{ from: 'claude', text: 'On it.' }] });
// Two agents' threads in #agents: the newer one is selected when the channel opens.
const twoThreads = () => withAgent({ threads: [thread('tidy the lobby signage'), thread('the badge printer jams on long names')] });

// started is a slk in a herdr pane whose tab is named label, with #agents
// open and the newest agent's thread in it.
async function started(t, { label = '1', threads = twoThreads(), model } = {}) {
  const w = await world(t, { workspace: threads, ...(model ? { hosts: [MODEL_HOST], config: { 'config.toml': withLabelModel } } : {}) });
  const asked = model ? await labelModel(w, model) : undefined;
  const herdr = await herdrFor(w, { label });
  const tui = await w.terminal();
  await connected(tui);
  await herdr.subscribed();
  await openAgentThread(tui);
  return { w, herdr, tui, asked };
}

behavior('herdr/tab-named-after-agent-thread', 'when slk starts tracking an agent thread in a tab that carries herdr\'s default name, it asks herdr for the tab, renames it to a label made from the thread\'s first message with the mention of the agent taken off, at most 30 cells wide, and leaves its mark on its own pane; when herdr answers the first question with an error it renames nothing', async (t) => {
  const { herdr, tui } = await started(t);
  await herdr.until(() => renames(herdr).length === 1, 'tab.rename after the agent\'s thread was opened');
  assert.deepEqual(herdr.sent('tab.rename')[0].params, { tab_id: 't_1', label: 'the badge printer jams on lon…' }, 'the label is the start of the first message, without the mention, 30 cells wide');
  assert.ok(herdr.requests.findIndex((r) => r.method === 'tab.get' && r.params.tab_id === 't_1') < herdr.requests.findIndex((r) => r.method === 'tab.rename'), 'slk asks for the tab before it renames it');
  await herdr.until(() => herdr.panes.get('p_1').tokens.slk_tab_label === 'the badge printer jams on lon…', 'slk\'s mark on its own pane, the label it wrote');

  // herdr's other default names, at their edge: no name at all, and a
  // number of two digits. Neither is a name slk wrote, so the tab is
  // renamed for being herdr's default alone.
  herdr.tabs.get('t_1').label = '';
  await nextThreadUp(tui);
  await herdr.until(() => renames(herdr).length === 2, 'tab.rename for a tab with no name');
  assert.equal(renames(herdr)[1], 'tidy the lobby signage');
  herdr.tabs.get('t_1').label = '12';
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed by Escape');
  await tui.keys('j');
  await openThread(tui);
  await herdr.until(() => renames(herdr).length === 3, 'tab.rename for a tab named with two digits');
  assert.equal(renames(herdr)[2], 'the badge printer jams on lon…');

  // herdr answers tab.get with an error: the next agent's thread renames nothing.
  herdr.answer('tab.get', () => ({ error: { code: 'internal', message: 'no answer about tabs today' } }));
  const asked = herdr.sent('tab.get').length;
  await nextThreadUp(tui);
  await herdr.until(() => herdr.sent('tab.get').length > asked, 'slk asking for the tab for the next thread');
  await stays(() => renames(herdr).length === 3, 'no tab.rename when herdr answers tab.get with an error', 1500);
});

behavior('herdr/tab-label-hoists-task-id', 'the tab\'s label is [<id>] and the start of the message when the first message names a task (letters, a dash, digits) or, with no task, a pull request (# and digits), the id taken out of the rest; an id that only appears inside a web address does not count', async (t) => {
  const threads = withAgent({ threads: [
    thread('tidy the lobby signage'),
    thread('see <https://example.com/issues/colony-777#issuecomment-15686> for the kiosk'),
    thread('review #1164 before lunch'),
    thread('please fix colony-562, the badge printer jams'),
  ] });
  const { herdr, tui } = await started(t, { threads });
  await herdr.until(() => renames(herdr).length === 1, 'the tab named after the thread that names a task');
  await nextThreadUp(tui);
  await herdr.until(() => renames(herdr).length === 2, 'the tab named after the thread that names a pull request');
  await nextThreadUp(tui);
  await herdr.until(() => renames(herdr).length === 3, 'the tab named after the thread whose id is inside a web address');
  await nextThreadUp(tui);
  await herdr.until(() => renames(herdr).length === 4, 'the tab named after the thread that names nothing');

  const [task, pull, address, plain] = renames(herdr);
  assert.match(task, /^\[colony-562\] please fix the badge printer/, 'the label with the task id hoisted in brackets');
  assert.equal(task.split('colony-562').length, 2, `the id is taken out of the rest (${task})`);
  assert.equal(pull, '[#1164] review before lunch', 'the label with the pull request hoisted in brackets');
  assert.doesNotMatch(address, /^\[/, `an id inside a web address is not hoisted (${address})`);
  assert.match(address, /^see /);
  assert.equal(plain, 'tidy the lobby signage', 'with no id the label is the start of the message alone');
  for (const label of [task, pull]) assert.ok([...label.replace(/^\[[^\]]+\] /, '')].length <= 30, `at most 30 cells after the id (${label})`);
});

behavior('herdr/never-renames-a-tab-the-user-named', 'slk sends no tab.rename on its own for a tab whose name is neither herdr\'s default nor the name slk itself last gave it: a name slk has no record of having written is the reader\'s, and a record that names a different label than the tab carries is no licence either', async (t) => {
  const { herdr, tui } = await started(t, { label: 'standup notes' });
  // looked waits until slk has asked for the tab n times; left says the name stayed.
  const looked = (n) => herdr.until(() => herdr.sent('tab.get').length === n, `slk asking for the tab, the ${n}. time`);
  const left = (why) => stays(() => renames(herdr).length === 0, `no tab.rename for a tab the reader named, ${why}`, 1500);

  // The reader named the tab before slk ever wrote to it.
  await reportedThread(herdr, 'the badge printer jams');
  await looked(1);
  await left('with no record of slk\'s own');

  // Names of the reader's that come close to herdr's default: a number of
  // three digits, and two letters.
  herdr.tabs.get('t_1').label = '100';
  await nextThreadUp(tui);
  await looked(2);
  await left('a number of three digits');
  herdr.tabs.get('t_1').label = 'qa';
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed by Escape');
  await tui.keys('j');
  await openThread(tui);
  await looked(3);
  await left('two letters');

  // The reader takes the name off, and slk names the tab after the next thread.
  herdr.tabs.get('t_1').label = '2';
  await nextThreadUp(tui);
  await reportedThread(herdr, 'tidy the lobby signage');
  await herdr.until(() => renames(herdr).length === 1, 'slk naming the tab that carries herdr\'s default name');
  await herdr.until(() => herdr.panes.get('p_1').tokens.slk_tab_label === 'tidy the lobby signage', 'slk\'s mark on its pane');
  herdr.requests.length = 0;

  // The reader names it again: slk's mark and slk's record name another label.
  herdr.tabs.get('t_1').label = 'release train';
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed by Escape');
  await tui.keys('j');
  await tui.keys('Enter');
  await reportedThread(herdr, 'the badge printer jams');
  await looked(1);
  await left('while slk\'s mark on the pane names another label');

  // herdr restarted and forgot the pane's marks: slk's record alone is left, and it names another label.
  herdr.panes.get('p_1').tokens = {};
  await nextThreadUp(tui);
  await reportedThread(herdr, 'tidy the lobby signage');
  await looked(2);
  await left('while slk\'s record names another label');
});

behavior('herdr/renames-own-label-again', 'slk renames a tab it named earlier when it has a new label: it knows the name is its own by the mark on its pane and, when the mark is gone, by its cache, which keeps the last label slk wrote to the tab', async (t) => {
  const { w, herdr, tui } = await started(t);
  await herdr.until(() => renames(herdr).length === 1, 'the tab named after the first thread');
  await herdr.until(() => herdr.panes.get('p_1').tokens.slk_tab_label === 'the badge printer jams on lon…', 'slk\'s mark on its pane');

  await nextThreadUp(tui);
  await herdr.until(() => renames(herdr).length === 2, 'the tab renamed after the second thread, the name being slk\'s own by the mark on its pane');
  assert.equal(renames(herdr)[1], 'tidy the lobby signage');
  const recorded = async () => (await w.cache('select * from herdr_tab_labels')).map((row) => Object.values(row));
  await until(async () => (await recorded()).some((row) => row.includes('p_1') && row.includes('tidy the lobby signage')), 'the cache\'s record of the label slk wrote last');

  // herdr restarted: the tab keeps its name, the pane's marks are gone.
  herdr.panes.get('p_1').tokens = {};
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed by Escape');
  await tui.keys('j');
  await tui.keys('Enter');
  await herdr.until(() => renames(herdr).length === 3, 'the tab renamed again after herdr forgot the mark on the pane, the name being slk\'s own by its cache');
  assert.equal(renames(herdr)[2], 'the badge printer jams on lon…');
  await until(async () => (await recorded()).some((row) => row.includes('p_1') && row.includes('the badge printer jams on lon…')), 'the cache\'s record brought up to the newest label');
});

behavior('herdr/one-automatic-model-label-per-agent-thread', 'with a model for tab labels configured, slk asks the model for a label once for the tracked agent thread, renames the tab with the answer, asks no second time while the same thread stays tracked, and asks again when another thread is tracked', async (t) => {
  const { w, herdr, tui, asked } = await started(t, { model: (said) => (said.includes('badge printer') ? 'none\nprinter jam' : 'none\nlobby signs') });
  await herdr.until(() => renames(herdr).includes('printer jam'), 'the tab renamed with the model\'s label');
  assert.equal(asked.length, 1, 'one request to the label model');
  assert.match(asked[0], /the badge printer jams on long names/, 'which holds the thread');

  // The same thread stays tracked: a reply arrives, the thread is closed and opened again.
  await w.workspace.post('agents', { from: 'claude', text: 'The queue is clear now.', thread: w.workspace.history('agents')[0].ts });
  await tui.until((s) => s.includes('The queue is clear now.'), 'the new reply in the thread');
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('› Thread') && s.includes('The queue is clear now.'), 'the thread open again, with its replies');
  await stays(() => asked.length === 1, 'one request to the label model for the thread, also after a reply came and it was closed and opened again', 1500);

  // Another agent's thread: asked again.
  await nextThreadUp(tui);
  await herdr.until(() => renames(herdr).includes('lobby signs'), 'the tab renamed with the model\'s label for the second thread');
  assert.equal(asked.length, 2, 'one more request for the other thread');
});

behavior('herdr/model-label-is-cleaned', 'of the label model\'s answer only the first line is used, quotes around it are taken off, the task id the label carries in brackets is taken out of the text once, runs of spaces become one and the result is cut to 30 cells; words like utf-8 stay; an answer that comes out empty leaves the tab\'s name as it is', async (t) => {
  const threads = withAgent({ threads: [thread('tidy the lobby signage'), thread('please fix colony-562, the badge printer jams'), thread('the badge printer jams on long names')] });
  const answers = [
    ['long names', 'none\n"Badge   printer  queue"\nI chose this because the thread is about printing.'],
    ['colony-562', 'colony-562\ncolony-562 utf-8 export of the long names for every badge'],
    ['lobby signage', 'none\n""'],
  ];
  const { herdr, tui, asked } = await started(t, { threads, model: (said) => answers.find(([words]) => said.includes(words))[1] });
  await herdr.until(() => renames(herdr).length === 2, 'the tab renamed with the first answer, cleaned');
  assert.equal(renames(herdr)[1], 'Badge printer queue', 'the label of the model\'s answer: its first line, without the quotes, runs of spaces made one');

  await nextThreadUp(tui);
  await herdr.until(() => renames(herdr).length === 4, 'the tab renamed with the second answer, cleaned');
  assert.equal(renames(herdr)[3], '[colony-562] utf-8 export of the long name…', 'the id is in brackets and out of the text, utf-8 stays, and the text is cut to 30 cells');

  await nextThreadUp(tui);
  await herdr.until(() => asked.length === 3 && renames(herdr).length === 5, 'the third thread named from its first message, and the model asked');
  await stays(() => renames(herdr).length === 5 && herdr.tabs.get('t_1').label === 'tidy the lobby signage', 'the tab\'s name as it is after an answer that comes out empty', 1500);
});

behavior('herdr/forced-rename-claims-the-tab', 'when the reader asks for a new title himself with :retitle, slk renames the tab whatever name it carries, and from then on treats the name as its own', async (t) => {
  const { herdr, tui, asked } = await started(t, { label: 'standup notes', model: (said) => (said.includes('badge printer') ? 'none\nprinter jam' : 'none\nlobby signs') });
  await herdr.until(() => asked.length === 1 && herdr.sent('tab.get').length >= 2, 'the model\'s label for the thread, and slk asking for the tab with it');
  await stays(() => renames(herdr).length === 0, 'the reader\'s name left alone by the automatic label', 1000);

  await tui.keys(':');
  await tui.type('retitle');
  await tui.keys('Enter');
  await herdr.until(() => renames(herdr).length === 1, 'the tab renamed after :retitle, over the name the reader gave it');
  assert.equal(renames(herdr)[0], 'printer jam');
  await herdr.until(() => herdr.panes.get('p_1').tokens.slk_tab_label === 'printer jam', 'slk\'s mark on its pane for the name it forced');

  // The name is slk's own now: the next agent's thread renames the tab without being asked.
  await nextThreadUp(tui);
  await herdr.until(() => renames(herdr).includes('lobby signs'), 'the tab renamed on slk\'s own for the next thread, the forced name being slk\'s own');
});
