// The sweep is what removes a run's things after an interrupt, so it
// must not give a name up while docker may still be making the thing,
// and nothing may be made once a run is marked as ended. A run that was
// killed outright sweeps nothing: the next run reaps it, by the record
// of its runner in its folder.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { docker, ENDED, Ledger, reapRuns, RUNNER, runnerOf, sweepLedger } from '../docker.mjs';

// ownFolder is a folder of the test's own, removed at its end.
function ownFolder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-sweep-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
// ledgerIn starts a ledger of a run of its own in a folder.
function ledgerIn(dir) {
  const run = crypto.randomBytes(4).toString('hex');
  return { run, dir, ledger: new Ledger(path.join(dir, `${run}.ledger`), run) };
}

test('the sweep removes a thing that docker finishes making after the sweep first looked', async (t) => {
  // The ledger sits in the run's folder when the runner gave one, so an
  // interrupt of this very test leaves its volume to the runner's sweep.
  const { run, ledger } = ledgerIn(process.env.SLK_BEHAVIOR_RUN_DIR || ownFolder(t));
  const name = `slk-behavior-${run}-late`;
  t.after(() => docker(['volume', 'rm', name], { allowFail: true }));
  ledger.record('volume', name);
  // What an interrupt leaves: the name is written down, and docker makes
  // the thing a moment after the sweep has begun.
  const late = spawn('sh', ['-c', `sleep 1.5; exec docker volume create --label slk.behavior=${run} ${name}`], { stdio: 'ignore' });
  const made = new Promise((resolve) => late.on('exit', resolve));
  const { removed, refused } = sweepLedger(ledger.file);
  await made;
  assert.deepEqual({ removed, refused }, { removed: [`volume ${name}`], refused: [] });
  assert.notEqual((await docker(['volume', 'inspect', name], { allowFail: true })).code, 0, 'the volume is gone');
  assert.equal(fs.existsSync(ledger.file), false, 'the ledger is deleted once nothing it names is left');
});

test('a ledger takes no new name once its run is marked as ended', (t) => {
  const { run, dir, ledger } = ledgerIn(ownFolder(t));
  ledger.record('volume', `slk-behavior-${run}-before`);
  fs.writeFileSync(path.join(dir, ENDED), '');
  assert.throws(() => ledger.record('volume', `slk-behavior-${run}-after`), /the run has ended or was interrupted/);
  assert.equal(fs.readFileSync(ledger.file, 'utf8'), `run ${run}\nvolume slk-behavior-${run}-before\n`);
});

test('the run\'s folder names its runner, which lives', () => {
  const dir = process.env.SLK_BEHAVIOR_RUN_DIR;
  assert.ok(dir, 'this test was given no run folder: run the tests through tools/behavior-test.sh');
  const record = fs.readFileSync(path.join(dir, RUNNER), 'utf8');
  assert.match(record, /^\d+ \S.*\n$/);
  assert.equal(record, runnerOf(Number(record.split(' ')[0])), 'the process the record names runs, and is the one that started when the record says');
});

test('a run whose runner is gone is reaped: what its ledgers name, then its folder. A run whose runner lives is left, and so is a folder with no record of a runner', async (t) => {
  // One real volume a folder, all of one run of this test's own, which
  // an interrupt of this very test leaves to the runner's sweep.
  const outer = ledgerIn(process.env.SLK_BEHAVIOR_RUN_DIR || ownFolder(t));
  t.after(() => outer.ledger.removeAll({ settled: true }));
  // What stands for the temporary folder: run folders, as runners leave them.
  const temporary = fs.mkdtempSync(path.join(outer.dir, 'reap-test-'));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  const folders = {
    // Killed: the process its record names has ended.
    'slk-behavior-killed': `${gone} Mon Dec 21 10:00:00 2026\n`,
    // Killed long ago: its pid is another process's by now.
    'slk-behavior-reused': `${process.pid} Mon Jan  1 00:00:00 2001\n`,
    'slk-behavior-living': runnerOf(process.pid),
    'slk-behavior-unsaid': null,
    'slk-behavior-unread': 'not a record\n',
    // Not named as a run's folder: not looked into.
    'another-folder': `${gone} Mon Dec 21 10:00:00 2026\n`,
  };
  const volume = (folder) => `slk-behavior-${outer.run}-${folder.replace('slk-behavior-', '')}`;
  for (const [folder, record] of Object.entries(folders)) {
    const dir = path.join(temporary, folder);
    fs.mkdirSync(path.join(dir, 'world', 'certs'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'world', 'certs', 'ca.key'), 'a key');
    if (record !== null) fs.writeFileSync(path.join(dir, RUNNER), record);
    outer.ledger.record('volume', volume(folder));
    new Ledger(path.join(dir, `${outer.run}.ledger`), outer.run).record('volume', volume(folder));
    await docker(['volume', 'create', '--label', `slk.behavior=${outer.run}`, volume(folder)]);
  }

  const reaped = reapRuns(temporary);

  const stands = async (folder) => `${fs.existsSync(path.join(temporary, folder)) ? 'folder' : 'no folder'}, ${(await docker(['volume', 'inspect', volume(folder)], { allowFail: true })).code === 0 ? 'volume' : 'no volume'}`;
  const after = {};
  for (const folder of Object.keys(folders)) after[folder] = await stands(folder);
  assert.deepEqual(after, {
    'slk-behavior-killed': 'no folder, no volume',
    'slk-behavior-reused': 'no folder, no volume',
    'slk-behavior-living': 'folder, volume',
    'slk-behavior-unsaid': 'folder, volume',
    'slk-behavior-unread': 'folder, volume',
    'another-folder': 'folder, volume',
  });
  assert.deepEqual(
    reaped.map((r) => ({ ...r, dir: path.basename(r.dir) })).sort((a, b) => a.dir.localeCompare(b.dir)),
    ['killed', 'reused'].map((name) => ({ dir: `slk-behavior-${name}`, removed: [`volume ${volume(name)}`], refused: [] })),
  );
  assert.equal(fs.existsSync(path.join(temporary, 'slk-behavior-living', ENDED)), false, 'a living run is not marked as ended');
});

// Two runners that start at once both find a killed run. The one that
// comes second to a folder finds it gone, between reading its record and
// marking it as ended.
test('a dead run that another runner removes while this one asks after its runner is left to that runner, and the reap goes on', (t) => {
  const temporary = fs.mkdtempSync(path.join(ownFolder(t), 'reap-twice-'));
  const real = process.env.PATH;
  t.after(() => (process.env.PATH = real));
  const [taken, other] = ['slk-behavior-taken', 'slk-behavior-other'].map((name) => {
    const dir = path.join(temporary, name);
    fs.mkdirSync(dir);
    const gone = spawnSync(process.execPath, ['-e', '']).pid;
    fs.writeFileSync(path.join(dir, RUNNER), `${gone} Mon Dec 21 10:00:00 2026\n`);
    return { dir, gone };
  });
  assert.notEqual(taken.gone, other.gone);
  // The other runner, standing in for ps: asked after the first run's
  // runner, it removes that run's folder before ps answers.
  const bin = path.join(temporary, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'ps'), `#!/bin/sh\nfor a in "$@"; do [ "$a" = "${taken.gone}" ] && rm -rf "${taken.dir}"; done\nexec /bin/ps "$@"\n`, { mode: 0o755 });
  process.env.PATH = `${bin}:${real}`;

  const reaped = reapRuns(temporary);

  assert.deepEqual(reaped, [{ dir: other.dir, removed: [], refused: [] }]);
  assert.deepEqual([fs.existsSync(taken.dir), fs.existsSync(other.dir)], [false, false]);
});

// The process table is asked through ps, and on a machine where two dozen
// runs press on it ps can fail. A ps that could not answer has not said
// the runner is gone.
test('a ps that could not answer leaves a run alone: only "no such process" says its runner is gone', async (t) => {
  const outer = ledgerIn(process.env.SLK_BEHAVIOR_RUN_DIR || ownFolder(t));
  const temporary = fs.mkdtempSync(path.join(outer.dir, 'reap-ps-test-'));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  // Stand-ins for ps, first on PATH: each fails in one way for this
  // process's pid and is the real ps for any other.
  const real = process.env.PATH;
  t.after(() => (process.env.PATH = real));
  const standIn = (name, fails) => {
    const bin = path.join(temporary, name);
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'ps'), `#!/bin/sh\nfor a in "$@"; do [ "$a" = "${process.pid}" ] && { ${fails}; }; done\nexec /bin/ps "$@"\n`, { mode: 0o755 });
    return `${bin}:${real}`;
  };
  const failing = {
    killed: standIn('killed', 'kill -9 $$'),
    'exit 2': standIn('exit-2', 'exit 2'),
    'exit 1 with words': standIn('exit-1-words', 'echo "ps: cannot get process list" >&2; exit 1'),
    'no ps': path.join(temporary, 'empty'),
  };
  const living = runnerOf(process.pid);
  assert.match(living, /^\d+ \S.*\n$/);
  assert.equal(runnerOf(spawnSync(process.execPath, ['-e', '']).pid), '', 'a process that has ended: ps says so');
  // A living run's folder, with a world's key in it.
  const dir = path.join(temporary, 'slk-behavior-living');
  fs.mkdirSync(path.join(dir, 'world', 'certs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'world', 'certs', 'ca.key'), 'a key');
  fs.writeFileSync(path.join(dir, RUNNER), living);
  for (const [how, PATH] of Object.entries(failing)) {
    process.env.PATH = PATH;
    const said = runnerOf(process.pid);
    const reaped = reapRuns(temporary);
    process.env.PATH = real;
    assert.equal(said, undefined, `ps ${how}: the runner is not known to be gone`);
    assert.deepEqual(reaped, [], `ps ${how}: nothing is reaped`);
    assert.equal(fs.existsSync(path.join(dir, 'world', 'certs', 'ca.key')) && !fs.existsSync(path.join(dir, ENDED)), true, `ps ${how}: the living run's folder stands, not marked as ended`);
  }
});
