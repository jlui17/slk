// Section 5 of the catalogue: the place, saved, and opened again.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, herdrFor, inFront, inPane, openChannel, openThread, places, quit } from './herdr.mjs';
import { withAgent } from './workspace.mjs';

const TEAM = 'T0KIOSK';
// The config that names #general the workspace's default conversation.
const withDefault = `[workspaces.kiosk]\nteam_id = "${TEAM}"\ndefault_channel = "general"\n`;

// savedAt waits until the cache holds place for pane.
const savedAt = (w, pane, channel, thread, what) =>
  until(async () => {
    const at = (await places(w))[pane];
    return at && at.workspace === TEAM && at.channel === channel && at.thread === thread;
  }, what);

behavior('herdr/place-saved-as-it-changes', 'when the reader opens a conversation, opens a thread or closes one, slk\'s cache holds for this pane the workspace, the conversation and the thread now open, the thread empty when none is; changes made one right after the other end with the last one saved', async (t) => {
  const w = await world(t);
  await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await savedAt(w, 'p_1', 'C0GENERAL', '', 'the conversation slk opened at its start saved for the pane, with no thread');

  await openChannel(tui, 'launch');
  await savedAt(w, 'p_1', 'C0LAUNCH', '', 'the conversation the reader opened saved for the pane');
  const root = w.workspace.history('launch')[0].ts;
  await openThread(tui);
  await savedAt(w, 'p_1', 'C0LAUNCH', root, 'the thread the reader opened saved for the pane');
  await tui.keys('Escape');
  await savedAt(w, 'p_1', 'C0LAUNCH', '', 'the thread taken off the saved place when the reader closed it');

  // One right after the other: open, close, open, close, open.
  await tui.keys('Enter', 'Escape', 'Enter', 'Escape', 'Enter');
  await tui.until((s) => s.includes('› Thread'), 'the thread\'s side after the last Enter');
  await savedAt(w, 'p_1', 'C0LAUNCH', root, 'the last of the quick changes saved: the thread open');
  await stays(async () => (await places(w)).p_1.thread === root, 'the saved place equal to the place on screen once slk is quiet', 1000);
  assert.deepEqual(Object.keys(await places(w)), ['p_1'], 'one row, the pane\'s own');
});

behavior('herdr/each-pane-has-its-own-place', 'each slk saves its place under the pane id its shell was started with, a slk outside herdr under one shared slot, and none overwrites another\'s', async (t) => {
  const w = await world(t, { workspace: withAgent() });
  const outside = await w.terminal();
  await connected(outside);
  const herdr = await herdrFor(w);
  const one = await inPane(w, herdr, 'p_1');
  const two = await inPane(w, herdr, 'p_2');

  await openChannel(outside, 'launch');
  await openChannel(one, 'general');
  await one.keys('k');
  await openThread(one);
  await openChannel(two, 'agents');
  const thread = w.workspace.history('general')[1].ts;
  const each = { default: { workspace: TEAM, channel: 'C0LAUNCH', thread: '' }, p_1: { workspace: TEAM, channel: 'C0GENERAL', thread }, p_2: { workspace: TEAM, channel: 'C0AGENTS', thread: '' } };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  await until(async () => same(await places(w), each), 'each pane\'s place under its own pane id, and the shared slot of the slk outside herdr');

  // One pane moves on: the others' places stay.
  await one.keys('Escape');
  await one.until((s) => !s.includes('› Thread'), 'the thread closed by Escape');
  await openChannel(one, 'launch');
  each.p_1 = { workspace: TEAM, channel: 'C0LAUNCH', thread: '' };
  await until(async () => same(await places(w), each), 'the first pane\'s new place, the other two as they were');
  await openChannel(outside, 'agents');
  each.default = { workspace: TEAM, channel: 'C0AGENTS', thread: '' };
  await until(async () => same(await places(w), each), 'the new place of the slk outside herdr, the panes\' as they were');
});

behavior('herdr/relaunch-opens-saved-place', 'a slk started again in a pane with a saved place and no link opens the saved conversation and the saved thread, also a thread with no replies, whatever the configured default conversation and the last conversation visited are; a pane with no saved place opens the default', async (t) => {
  const w = await world(t, { workspace: withAgent(), config: { 'config.toml': withDefault } });
  const herdr = await herdrFor(w);
  const first = await inPane(w, herdr, 'p_1');
  await openChannel(first, 'launch');
  await openThread(first);
  await savedAt(w, 'p_1', 'C0LAUNCH', w.workspace.history('launch')[0].ts, 'the pane\'s place saved: #launch and the thread with no replies');
  await quit(first);

  // Another pane visits #agents after it: the last conversation visited.
  const other = await inPane(w, herdr, 'p_2');
  await openChannel(other, 'agents');
  await savedAt(w, 'p_2', 'C0AGENTS', '', 'the other pane\'s place saved');
  await quit(other);

  const again = await inPane(w, herdr, 'p_1');
  await again.until((s) => inFront(s, 'launch') && s.includes('› Thread') && s.includes('No replies yet'), '#launch and its thread open again in the pane they were saved for, not the default #general');
  await quit(again);

  // A pane with nothing saved opens the configured default.
  const fresh = await inPane(w, herdr, 'p_3');
  await fresh.until((s) => inFront(s, 'general') && !s.includes('› Thread'), 'the default conversation #general in a pane with no saved place');
  await quit(fresh);

  // With no default configured the last visit (#general, just now) would be opened: the saved place still wins.
  await w.write(`${w.paths.config}/config.toml`, '');
  const third = await inPane(w, herdr, 'p_1');
  await third.until((s) => inFront(s, 'launch') && s.includes('› Thread') && s.includes('No replies yet'), '#launch and its thread open again with no default configured, not the last conversation visited');
});

behavior('herdr/command-line-link-beats-saved-place', 'a slk started with a Slack link on the command line opens the link\'s conversation and thread, not the pane\'s saved place; a link to a workspace that is not configured stops slk with an error that names the workspace', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const first = await inPane(w, herdr, 'p_1');
  await openChannel(first, 'launch');
  await openThread(first);
  await savedAt(w, 'p_1', 'C0LAUNCH', w.workspace.history('launch')[0].ts, 'the pane\'s place saved: #launch and a thread');
  await quit(first);

  const thread = w.workspace.history('general')[1].ts;
  const again = await inPane(w, herdr, 'p_1', { args: [`https://kiosk-behavior.slack.com/archives/C0GENERAL/p${thread.replace('.', '')}?thread_ts=${thread}&cid=C0GENERAL`] });
  await again.until((s) => inFront(s, 'general') && s.includes('› Thread') && s.includes('I can be there from nine.'), 'the link\'s conversation and thread open, not the saved #launch');
  await quit(again);

  const refused = await w.slk([`https://elsewhere.slack.com/archives/C0GENERAL/p${thread.replace('.', '')}`]);
  assert.notEqual(refused.code, 0, 'slk ends with an error');
  assert.match(refused.stderr + refused.stdout, /link is for elsewhere\.slack\.com, which is not a configured workspace \(see slk --list-workspaces\)/, 'the error names the link\'s workspace');
});

behavior('herdr/saved-place-gone-falls-back', 'a saved thread that is gone closes and slk stays in its conversation; a saved conversation the workspace no longer lists gives way to the last conversation visited, and to the default conversation when one is configured', async (t) => {
  const w = await world(t, { workspace: withAgent() });
  const herdr = await herdrFor(w);

  // The thread: saved, then gone from Slack.
  const reader = await inPane(w, herdr, 'p_7');
  await reader.keys('k');
  await openThread(reader);
  const thread = w.workspace.history('general')[1].ts;
  await savedAt(w, 'p_7', 'C0GENERAL', thread, 'the place saved with the thread open');
  await quit(reader);
  await w.slack.answer('conversations.replies', () => ({ ok: false, error: 'thread_not_found' }));
  const asked = w.slack.sent('conversations.replies').length;
  const back = await inPane(w, herdr, 'p_7');
  await w.slack.until(() => w.slack.sent('conversations.replies').length > asked, 'slk asking Slack for the saved thread');
  await back.until((s) => inFront(s, 'general') && !s.includes('› Thread'), 'the gone thread closed, slk in its conversation #general');
  await savedAt(w, 'p_7', 'C0GENERAL', '', 'the saved place without the gone thread');
  await quit(back);
  await w.slack.answer('conversations.replies', undefined);

  // The conversation: two panes saved in #launch, #agents visited before it.
  const one = await inPane(w, herdr, 'p_1');
  await openChannel(one, 'agents');
  await openChannel(one, 'launch');
  await savedAt(w, 'p_1', 'C0LAUNCH', '', 'the first pane\'s place saved: #launch');
  await quit(one);
  const two = await inPane(w, herdr, 'p_2');
  await two.until((s) => inFront(s, 'launch'), 'the last conversation visited, #launch, in the second pane');
  await savedAt(w, 'p_2', 'C0LAUNCH', '', 'the second pane\'s place saved: #launch');
  await quit(two);

  // The workspace lists #launch no more.
  const without = (list) => list.filter((c) => (c.id || c) !== 'C0LAUNCH');
  await w.slack.adjust('client.userBoot', (standard) => ({ ...standard, channels: without(standard.channels), is_open: without(standard.is_open) }));
  await w.slack.adjust('users.conversations', (standard) => ({ ...standard, channels: without(standard.channels) }));
  await w.slack.adjust('client.counts', (standard) => ({ ...standard, channels: without(standard.channels) }));

  const noDefault = await inPane(w, herdr, 'p_1');
  await noDefault.until((s) => inFront(s, 'agents'), 'the last conversation visited that is still listed, #agents, in place of the saved #launch');
  await quit(noDefault);

  await w.write(`${w.paths.config}/config.toml`, withDefault);
  const withIt = await inPane(w, herdr, 'p_2');
  await withIt.until((s) => inFront(s, 'general'), 'the default conversation #general in place of the saved #launch');
});

behavior('herdr/restore-off-by-config', 'with [restore] disabled = true slk saves no place and opens none: a pane with a place saved earlier starts on the last conversation visited, as a slk with nothing saved does', async (t) => {
  const w = await world(t, { workspace: withAgent() });
  const herdr = await herdrFor(w);
  const first = await inPane(w, herdr, 'p_1');
  await openChannel(first, 'launch');
  await savedAt(w, 'p_1', 'C0LAUNCH', '', 'the pane\'s place saved while the restore is on');
  await quit(first);
  const other = await inPane(w, herdr, 'p_2');
  await openChannel(other, 'agents');
  await savedAt(w, 'p_2', 'C0AGENTS', '', 'the other pane\'s place saved: the last conversation visited');
  await quit(other);
  const before = await places(w);

  await w.write(`${w.paths.config}/config.toml`, '[restore]\ndisabled = true\n');
  const again = await inPane(w, herdr, 'p_1');
  await again.until((s) => inFront(s, 'agents'), 'the last conversation visited, #agents, not the place saved for the pane');
  await openChannel(again, 'general');
  await again.keys('k');
  await openThread(again);
  await stays(async () => JSON.stringify(await places(w)) === JSON.stringify(before), 'no place saved with [restore] disabled = true', 1500);
});
