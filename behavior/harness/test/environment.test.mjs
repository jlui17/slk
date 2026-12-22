// A test runs on the Mac, in a process that could read whatever its
// caller's shell holds. The runner starts it with an emptied environment
// (tools/behavior-test.sh), so a test cannot pass on a token it was never
// given, and cannot hand one to anything it starts; and a world refuses a
// process that holds more, however it was started.
import assert from 'node:assert/strict';
import test from 'node:test';
import { unnamedVariables, world } from '../world.mjs';

test('a test\'s process holds the variables the runner names and none of its caller\'s', () => {
  const others = unnamedVariables();
  assert.deepEqual(others, [], `${others.length} variables of the caller's environment reached a test; run the tests through tools/behavior-test.sh`);
});

test('a world refuses, before it makes anything, a process that holds a variable the runner does not name', async () => {
  const atEnd = [];
  process.env.SLK_BEHAVIOR_NOT_NAMED = 'set by this test';
  try {
    await assert.rejects(world({ diagnostic: () => {}, after: (fn) => atEnd.push(fn) }), /holds 1 variables the behavior tests do not name \(SLK_BEHAVIOR_NOT_NAMED\)/);
    assert.equal(atEnd.length, 0, 'nothing was made');
  } finally {
    delete process.env.SLK_BEHAVIOR_NOT_NAMED;
    for (const fn of atEnd) await fn().catch(() => {});
  }
});
