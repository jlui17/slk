import assert from 'node:assert/strict';
import test from 'node:test';
import { world } from '../../harness/world.mjs';
import { saidBy } from '../../harness/terminal.mjs';

test('slk in a terminal shows the channel list and the newest message of the open channel', async (t) => {
  const w = await world(t);
  const newest = w.workspace.history('general')[0];
  const tui = await w.terminal();

  const author = w.workspace.user(newest.user).name;
  const screen = await tui.until((s) => saidBy(s, author, newest.text), `the newest message of #general, "${newest.text}", under ${author}'s name`);

  // The channel list: both channels of the workspace, each on a line of its own.
  for (const channel of ['general', 'launch']) assert.match(screen, new RegExp(`^.*# ${channel}\\b`, 'm'), `the channel list names #${channel}`);
  // The newest message is the last one shown.
  const older = w.workspace.history('general')[1];
  assert.ok(screen.includes(older.text) && screen.indexOf(older.text) < screen.indexOf(newest.text), 'the newest message is below the one before it');
});
