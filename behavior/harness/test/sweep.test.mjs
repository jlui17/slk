// The sweep is what removes a run's things after an interrupt, so it
// must not give a name up while docker may still be making the thing,
// and nothing may be made once a run is marked as ended.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { docker, ENDED, Ledger, sweepLedger } from '../docker.mjs';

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
