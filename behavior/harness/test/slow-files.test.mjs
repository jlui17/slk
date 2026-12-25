import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { repo } from '../declared.mjs';

// A made checkout: the runner's script and the catalogue's reader as they
// are, five test files of which two are slow, and stand-ins for docker and
// for everything else the script starts, which make nothing. What the
// script hands the tests' runner is written to run/ran.
function checkout(t) {
  const own = fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR || os.tmpdir(), 'slow-files-test-'));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  const put = (file, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(own, file)), { recursive: true });
    fs.writeFileSync(path.join(own, file), text, { mode });
  };
  for (const file of ['tools/behavior-test.sh', 'behavior/harness/declared.mjs']) put(file, fs.readFileSync(path.join(repo, file)), 0o755);
  for (const file of ['behavior/harness/test/h.test.mjs', 'behavior/harness/test/h.slow.test.mjs', 'behavior/tests/composer/c.test.mjs', 'behavior/tests/slack-wire/a.test.mjs', 'behavior/tests/slack-wire/b.slow.test.mjs']) put(file, '');
  put('behavior/harness/Dockerfile', 'FROM scratch\n');
  put('behavior/harness/static-check.mjs', '');
  put('behavior/harness/docker.mjs', '');
  put('behavior/harness/clock.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(path.join(own, 'run/clock'))}, process.argv.slice(2).join('\\n'));\n`);
  put('behavior/harness/run-tests.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(path.join(own, 'run/ran'))}, process.argv.slice(2).join('\\n'));\n`);
  put('behavior/harness/mutants.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(path.join(own, 'run/ran'))}, 'the mutants run');\n`);
  // docker answers its version, and that the image is built already.
  put('bin/docker', '#!/bin/sh\ncase "$1" in\n  version) echo 28.0.0 ;;\n  image) shasum -a 256 behavior/harness/Dockerfile | cut -c1-16 ;;\nesac\n', 0o755);
  fs.mkdirSync(path.join(own, 'run'));
  // ran is what one run of the script handed the tests' runner, its
  // lanes left off, and what the script said. clock is what the last run
  // handed the clock's build.
  const clock = () => fs.readFileSync(path.join(own, 'run/clock'), 'utf8').split('\n');
  return Object.assign((...args) => {
    fs.rmSync(path.join(own, 'run/ran'), { force: true });
    const run = spawnSync('bash', [path.join(own, 'tools/behavior-test.sh'), ...args], {
      env: { PATH: `${path.join(own, 'bin')}:${process.env.PATH}`, HOME: process.env.HOME, TMPDIR: path.join(own, 'run'), SLK_BEHAVIOR_BIN: '/nowhere/slk' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    const ran = fs.existsSync(path.join(own, 'run/ran')) ? fs.readFileSync(path.join(own, 'run/ran'), 'utf8').split('\n').slice(1) : null;
    return { status: run.status, ran, said: run.stderr };
  }, { clock });
}

const h = 'behavior/harness/test/h.test.mjs';
const hSlow = 'behavior/harness/test/h.slow.test.mjs';
const a = 'behavior/tests/slack-wire/a.test.mjs';
const bSlow = 'behavior/tests/slack-wire/b.slow.test.mjs';
const c = 'behavior/tests/composer/c.test.mjs';

test('a run of everything takes the slow files; a run of named areas leaves them out and says so, unless --slow asks for them', (t) => {
  const run = checkout(t);
  assert.deepEqual(run(), { status: 0, ran: [hSlow, h, c, a, bSlow], said: '' });
  assert.deepEqual(run('slack-wire'), { status: 0, ran: [a], said: `behavior-test: 1 slow file left out, which --slow runs: ${bSlow}\n` });
  assert.deepEqual(run('slack-wire', '--slow'), { status: 0, ran: [a, bSlow], said: '' });
  assert.deepEqual(run('harness', 'slack-wire'), { status: 0, ran: [h, a], said: `behavior-test: 2 slow files left out, which --slow runs: ${hSlow}, ${bSlow}\n` });
  assert.deepEqual(run('--slow', 'harness', 'composer'), { status: 0, ran: [hSlow, h, c], said: '' });
  // An area with no slow file says nothing of them.
  assert.deepEqual(run('composer'), { status: 0, ran: [c], said: '' });
  // The run was given its slk (SLK_BEHAVIOR_BIN): the clock's build, which
  // builds this checkout's all the same, is told so and says it.
  assert.deepEqual(run.clock(), ['build', 'slk-go:1.26', '--beside-a-given-slk', c]);
  assert.deepEqual(run('nowhere'), { status: 2, ran: null, said: 'behavior-test: no area behavior/tests/nowhere\n' });
  // A mutants run never runs a slow file: asked for them, it is refused.
  for (const args of [['--mutants', 'slack-wire', '--slow'], ['--slow', '--mutants', 'slack-wire']]) {
    assert.deepEqual(run(...args), { status: 2, ran: null, said: 'behavior-test: --slow is not for a mutants run, which never runs a slow file\n' }, args.join(' '));
  }
  assert.deepEqual(run('--mutants', 'slack-wire'), { status: 0, ran: [], said: '' });
});

test('a mutants run runs no test of a slow file, and says in one line which it left out', (t) => {
  // A made checkout with the mutants run as it is, an area of one quick
  // test and one slow one, no mutant, and a docker that knows no name.
  // By its real path: the run knows itself by the path it was started by.
  const own = fs.realpathSync(fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR || os.tmpdir(), 'slow-mutants-test-')));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  const put = (file, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(own, file)), { recursive: true });
    fs.writeFileSync(path.join(own, file), text, { mode });
  };
  for (const file of ['mutants.mjs', 'clock.mjs', 'declared.mjs', 'docker.mjs', 'mutant-file.mjs', 'run-tests.mjs', 'reporter.mjs']) put(`behavior/harness/${file}`, fs.readFileSync(path.join(repo, 'behavior/harness', file)));
  // A test here is node's own, named as a behavior's is; the comment is
  // what declares it to the catalogue's reader.
  const made = (id, body) => `import fs from 'node:fs';\nimport test from 'node:test';\n// behavior('${id}', 'it is so', async () => {});\ntest('${id}: it is so', () => {${body}});\n`;
  put('behavior/tests/slack-wire/a.test.mjs', made('slack-wire/quick', ''));
  put('behavior/tests/slack-wire/b.slow.test.mjs', made('slack-wire/a-minute', ` fs.writeFileSync(${JSON.stringify(path.join(own, 'run/the-slow-test-ran'))}, ''); `));
  put('behavior/tests/slack-wire/c.slow.test.mjs', made('slack-wire/two-minutes', ''));
  put('bin/docker', '#!/bin/sh\necho "Error: No such object" >&2\nexit 1\n', 0o755);
  fs.mkdirSync(path.join(own, 'run'));
  const run = spawnSync(process.execPath, [path.join(own, 'behavior/harness/mutants.mjs'), 'no-image', '1', 'slack-wire'], {
    cwd: own,
    env: { PATH: `${path.join(own, 'bin')}:${process.env.PATH}`, HOME: process.env.HOME, SLK_BEHAVIOR_RUN_DIR: path.join(own, 'run') },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const said = run.stdout.split('\n');
  assert.deepEqual(said.slice(0, 2), ['mutants of slack-wire: 1 tests, 0 mutants', '2 tests of slow files left out, which a mutants run never runs: slack-wire/a-minute, slack-wire/two-minutes'], run.stdout + run.stderr);
  assert.match(said[2], /^as slk is: 1 of 1 tests pass /, run.stdout + run.stderr);
  assert.equal(fs.existsSync(path.join(own, 'run/the-slow-test-ran')), false, 'the slow test did not run');
});

test('a slow file is one named <name>.slow.test.mjs, and a mutants run neither runs its tests nor takes a mutant that names one', async () => {
  const { slow } = await import('../declared.mjs');
  const { judged, killsFault } = await import('../mutants.mjs');
  assert.deepEqual([a, bSlow, 'behavior/tests/slack-wire/slow.test.mjs', 'behavior/tests/slack-wire/slow/x.test.mjs'].map(slow), [false, true, false, false]);
  const tests = [
    { id: 'slack-wire/quick', file: a },
    { id: 'slack-wire/later', file: a, todo: 'needs a door' },
    { id: 'slack-wire/a-minute', file: bSlow },
  ];
  assert.deepEqual(judged(tests).map((d) => d.id), ['slack-wire/quick']);
  assert.equal(killsFault({ 'slack-wire/quick': 'words' }, tests, 'slack-wire'), undefined);
  assert.equal(killsFault({ 'slack-wire/quick': 'words', 'slack-wire/a-minute': 'words' }, tests, 'slack-wire'), 'it names slack-wire/a-minute, a test of a slow file, which a mutants run leaves out: nothing would run it');
  assert.equal(killsFault({ 'slack-wire/gone': 'words', 'slack-wire/later': 'words' }, tests, 'slack-wire'), 'it names slack-wire/gone, slack-wire/later, which are no tests of slack-wire');
});
