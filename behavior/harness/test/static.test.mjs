import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { findings, FORBIDDEN, BINARY_SAMPLES } from '../static-check.mjs';

test('no file of the harness names the launcher, a shared backend, a signed-in volume or the owner\'s folders, and behavior/tests holds only areas of the catalogue', () => {
  assert.deepEqual(findings(), []);
});

test('the check finds each name when a file does hold it', () => {
  // The check reads the repo's files, so this plants one and takes it away.
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const notAnArea = path.join(dir, `tests/planted-${process.pid}`);
  const planted = path.join(dir, `planted-${process.pid}.txt`);
  try {
    fs.writeFileSync(planted, [...FORBIDDEN, ...BINARY_SAMPLES.found, ...BINARY_SAMPLES.allowed].join(os.EOL));
    const found = findings().filter((f) => f.startsWith(`behavior/planted-${process.pid}.txt`));
    // Every name, and each binary that is not the harness's own.
    assert.equal(found.length, FORBIDDEN.length + BINARY_SAMPLES.found.length, found.join('\n'));
    // A folder under behavior/tests that the catalogue does not name.
    fs.mkdirSync(notAnArea);
    assert.ok(findings().includes(`behavior/tests/planted-${process.pid} is not an area of the catalogue`));
  } finally {
    fs.rmSync(planted, { force: true });
    fs.rmSync(notAnArea, { recursive: true, force: true });
  }
});
