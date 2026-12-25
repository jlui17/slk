import assert from 'node:assert/strict';
import test from 'node:test';
import { kiosk, world } from '../world.mjs';

// A workspace's messages are dated from an hour before the run unless its
// data says when the first was posted: a test that reads a whole screen
// gives a date, and reads the same days and times on every run.
test('a workspace with firstMessageAt dates its messages from then, a minute apart, and slk shows those days and times', async (t) => {
  const w = await world(t, { workspace: { ...kiosk(), firstMessageAt: '2019-03-04T12:00:00Z' } });
  const first = Date.parse('2019-03-04T12:00:00Z') / 1000;
  const stamps = (channel) => w.workspace.channel(channel).messages.map((m) => m.ts);
  // #general's five (a parent's replies come right after it), then #launch's one.
  assert.deepEqual(stamps('general'), [0, 1, 2, 3, 4].map((n) => `${first + 60 * n}.000100`));
  assert.deepEqual(stamps('launch'), [`${first + 300}.000100`]);

  const tui = await w.terminal();
  await tui.until((s) => s.includes('Connected') && s.includes('── Monday, March 4, 2019 ──') && s.includes('ben  12:00 PM') && s.includes('cleo  12:01 PM') && s.includes('12:04 PM'), '#general with its day of 2019 and its times, in UTC');

  // What is posted later counts on from there.
  const posted = await w.workspace.post('general', { from: 'cleo', text: 'The courier just called: ten minutes away.' });
  assert.equal(posted.ts, `${first + 360}.000100`);
  await tui.until((s) => s.includes('12:06 PM'), 'the posted message at 12:06 PM');
});

test('a firstMessageAt that is no date is refused', async (t) => {
  await assert.rejects(world(t, { workspace: { ...kiosk(), firstMessageAt: 'last spring' } }), /firstMessageAt is the time of the workspace's first message as Date\.parse reads it \('2019-03-04T12:00:00Z'\), not "last spring"/);
});
