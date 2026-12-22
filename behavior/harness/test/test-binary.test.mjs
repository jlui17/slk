// What SLK_BEHAVIOR_BIN names is mounted into slk's container, so it is
// settled on the Mac, before anything is made in docker, that it is one
// regular file that starts as a Linux program.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { world } from '../world.mjs';

// refusal sets SLK_BEHAVIOR_BIN, asks for a world, and answers why it was
// refused and whether the world had begun: it hangs its end on the test
// before it makes its first thing in docker.
async function refusal(bin) {
  const real = process.env.SLK_BEHAVIOR_BIN;
  const atEnd = [];
  process.env.SLK_BEHAVIOR_BIN = bin;
  try {
    const said = await world({ diagnostic: () => {}, after: (fn) => atEnd.push(fn) }).then(() => 'a world was made', (e) => e.message);
    return { said, begun: atEnd.length > 0 };
  } finally {
    for (const fn of atEnd) await fn().catch(() => {});
    if (real === undefined) delete process.env.SLK_BEHAVIOR_BIN;
    else process.env.SLK_BEHAVIOR_BIN = real;
  }
}

test('a world refuses, before it makes anything, a binary that is a folder, not a Linux program, or has a comma in its path', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-binary-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'a-folder'));
  fs.writeFileSync(path.join(dir, 'a-text-file'), 'not a program\n');
  fs.mkdirSync(path.join(dir, 'other'));
  // What docker would read as "mount the folder other instead".
  const withComma = `${path.join(dir, 'a-text-file')},source=${path.join(dir, 'other')}`;

  for (const [bin, why] of [[path.join(dir, 'a-folder'), /it must be a regular file/], [path.join(dir, 'a-text-file'), /is not a Linux program/], [withComma, /holds a comma/]]) {
    const { said, begun } = await refusal(bin);
    assert.match(said, why);
    assert.equal(begun, false, `nothing was made for ${bin}`);
  }
});
