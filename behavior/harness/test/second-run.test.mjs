// The runner's second run of a test file that failed, in a landing's gate
// (run-tests.mjs, --second-run). The files here are node's own tests in a
// folder of the test's: no world, no docker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const runner = path.join(path.dirname(new URL(import.meta.url).pathname), '../run-tests.mjs');

// Three test files: one passes, one has a test that fails the first time
// it runs and passes after, one fails every time. Each run of a file
// adds its name to the folder's list of runs.
function folder(t) {
  // By its real path, as node names a test's file.
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-second-run-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const runs = path.join(dir, 'runs');
  const write = (name, body) => {
    const file = path.join(dir, `${name}.test.mjs`);
    fs.writeFileSync(file, `import fs from 'node:fs';\nimport test from 'node:test';\nconst before = fs.existsSync(${JSON.stringify(runs)}) ? fs.readFileSync(${JSON.stringify(runs)}, 'utf8') : '';\nfs.appendFileSync(${JSON.stringify(runs)}, '${name}\\n');\n${body}`);
    return file;
  };
  return {
    passes: write('passes', 'test(\'area/always: passes\', () => {});\n'),
    once: write('once', 'test(\'area/first-time: fails the first time its file runs\', () => { if (!before.includes(\'once\')) throw new Error(\'the first time\'); });\ntest(\'area/beside-it: passes\', () => {});\n'),
    never: write('never', 'test(\'a row that fails every time\', () => { throw new Error(\'every time\'); });\n'),
    ran: () => fs.readFileSync(runs, 'utf8').trim().split('\n').sort(),
  };
}

// The runner as tools/behavior-test.sh starts it: with an emptied
// environment (and so none of this test's own runner's).
const run = (args) => spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: os.tmpdir() } });

test('in a landing\'s gate a test file that failed runs once more, alone, and the run passes when it does, saying which file and which of its tests failed first', (t) => {
  const f = folder(t);
  const got = run(['--second-run', '2', f.passes, f.once]);
  assert.equal(got.status, 0, got.stdout + got.stderr);
  assert.ok(got.stdout.includes(`\npassed on a second run: ${f.once} (first run failed: area/first-time)\n`), `the line tools/land.sh keeps, on a line of its own:\n${got.stdout}`);
  assert.deepEqual(f.ran(), ['once', 'once', 'passes'], 'the file that failed ran twice, the one that passed once');
});

test('a file that fails its second run too fails the run, and no file runs a third time', (t) => {
  const f = folder(t);
  const got = run(['--second-run', '2', f.passes, f.once, f.never]);
  assert.equal(got.status, 1, got.stdout + got.stderr);
  assert.ok(got.stdout.includes(`\npassed on a second run: ${f.once} (first run failed: area/first-time)\n`), got.stdout);
  assert.doesNotMatch(got.stdout, /passed on a second run: \S*never/);
  assert.deepEqual(f.ran(), ['never', 'never', 'once', 'once', 'passes']);
});

test('outside a landing\'s gate a failed file fails the run and nothing runs a second time', (t) => {
  const f = folder(t);
  const got = run(['2', f.passes, f.once]);
  assert.equal(got.status, 1, got.stdout + got.stderr);
  assert.doesNotMatch(got.stdout, /second run/);
  assert.deepEqual(f.ran(), ['once', 'passes']);
});

test('a run with no failed file runs nothing a second time', (t) => {
  const f = folder(t);
  const got = run(['--second-run', '2', f.passes]);
  assert.equal(got.status, 0, got.stdout + got.stderr);
  assert.doesNotMatch(got.stdout, /second run/);
  assert.deepEqual(f.ran(), ['passes']);
});
