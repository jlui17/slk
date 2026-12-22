// node behavior/harness/run-tests.mjs <lanes> <test file>...: node's test
// runner on the files, for tools/behavior-test.sh.
//
// It stands between the script and the runner for the sake of an
// interrupt. The script's shell cannot trap one when it was started with
// the interrupt ignored (a background job), node's runner answers 1 to
// it, and a test process in the middle of a test's end sees it late.
// This process does nothing but wait, so it marks the run as ended at
// once (from then on no test process makes anything in docker, docker.mjs)
// and exits with the interrupt's own status once the runner has ended.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENDED } from './docker.mjs';

const [lanes, ...files] = process.argv.slice(2);
const runner = spawn(process.execPath, ['--test', `--test-concurrency=${lanes}`, ...files], { stdio: 'inherit' });
let interrupted;
for (const [sig, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  process.on(sig, () => {
    interrupted ??= status;
    try {
      fs.writeFileSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR, ENDED), `${status}\n`);
    } catch {}
    // For a signal sent to this process alone; one sent to the whole
    // group has reached the runner already.
    runner.kill(sig);
  });
}
runner.on('exit', (code) => process.exit(interrupted ?? code ?? 1));
