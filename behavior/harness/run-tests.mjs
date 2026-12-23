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

const here = path.dirname(new URL(import.meta.url).pathname);
const runners = new Set();
let status;
// interrupted answers the status of the interrupt this process got, if
// any (130, 143, 129).
export const interrupted = () => status;
for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  process.on(sig, () => {
    status ??= code;
    try {
      fs.writeFileSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR, ENDED), `${code}\n`);
    } catch {}
    // For a signal sent to this process alone; one sent to the whole
    // group has reached the runners already.
    for (const runner of runners) runner.kill(sig);
  });
}

// runTests runs node's test runner on files and answers its exit status.
// only is the ids of the tests to run, all of them when it is not given.
// env is laid over this process's variables. results names a file: the
// runner then prints nothing and writes one JSON line a test there
// (reporter.mjs), which readResults reads.
export function runTests({ lanes, files, only, env = {}, results }) {
  const args = ['--test', `--test-concurrency=${lanes}`];
  if (only) args.push(`--test-name-pattern=^(${only.join('|')}): `);
  if (results) args.push(`--test-reporter=${path.join(here, 'reporter.mjs')}`, `--test-reporter-destination=${results}`);
  const runner = spawn(process.execPath, [...args, ...files], { stdio: results ? ['ignore', 'ignore', 'inherit'] : 'inherit', env: { ...process.env, ...env } });
  runners.add(runner);
  return new Promise((resolve) => {
    runner.on('exit', (code) => {
      runners.delete(runner);
      resolve(code ?? 1);
    });
  });
}

// readResults is what one run wrote: [{ name, ok, todo, skip, message }].
export function readResults(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [lanes, ...files] = process.argv.slice(2);
  const code = await runTests({ lanes, files });
  process.exit(interrupted() ?? code);
}
