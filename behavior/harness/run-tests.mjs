// node behavior/harness/run-tests.mjs [--second-run] <lanes> <test file>...:
// node's test runner on the files, for tools/behavior-test.sh.
//
// With --second-run, which the script gives in a landing's gate
// (tools/land.sh), a test file that holds a failed test runs once more,
// alone and after the others, and counts as passed if that run passes:
// never a third time, and nowhere else. A line "passed on a second run:
// FILE (first run failed: its tests)" says so, in the words tools/land.sh
// keeps in its list of second runs, so that a test that fails now and
// then is counted and not forgotten.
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
import os from 'node:os';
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
// (reporter.mjs), which readResults reads; with shown it prints as it
// does without results, and writes the file too.
export function runTests({ lanes, files, only, env = {}, results, shown = false }) {
  const args = ['--test', `--test-concurrency=${lanes}`];
  if (only) args.push(`--test-name-pattern=^(${only.join('|')}): `);
  if (results && shown) args.push('--test-reporter=spec', '--test-reporter-destination=stdout');
  if (results) args.push(`--test-reporter=${path.join(here, 'reporter.mjs')}`, `--test-reporter-destination=${results}`);
  const runner = spawn(process.execPath, [...args, ...files], { stdio: results && !shown ? ['ignore', 'ignore', 'inherit'] : 'inherit', env: { ...process.env, ...env } });
  runners.add(runner);
  return new Promise((resolve) => {
    runner.on('exit', (code) => {
      runners.delete(runner);
      resolve(code ?? 1);
    });
  });
}

// readResults is what one run wrote: [{ name, file, ok, todo, skip, message }].
export function readResults(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

// withSecondRuns runs the files, then each file that holds a failed test
// once more, alone, and answers 0 when every such second run passed. A
// failure that names no file (it is no test's) fails the run as it is.
async function withSecondRuns({ lanes, files }) {
  const dir = fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR || os.tmpdir(), 'results-'));
  try {
    const results = path.join(dir, 'first');
    const code = await runTests({ lanes, files, results, shown: true });
    const failed = readResults(results).filter((r) => !r.ok && !r.todo && !r.skip);
    if (!code || interrupted() || !failed.length || failed.some((r) => !r.file)) return code;
    // A behavior's test is named "<area>/<id>: <sentence>": its id says it.
    const said = (name) => (/^[a-z-]+\/[A-Za-z0-9-]+: /.test(name) ? name.slice(0, name.indexOf(': ')) : name);
    const shownAs = (file) => (path.relative(process.cwd(), file).startsWith('..') ? file : path.relative(process.cwd(), file));
    let again = 0;
    for (const file of new Set(failed.map((r) => r.file))) {
      if (interrupted()) return code;
      console.log(`second run of: ${shownAs(file)}`);
      if (await runTests({ lanes: 1, files: [file] })) again = 1;
      else console.log(`passed on a second run: ${shownAs(file)} (first run failed: ${failed.filter((r) => r.file === file).map((r) => said(r.name)).join(', ')})`);
    }
    return again;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const args = process.argv.slice(2);
  const second = args[0] === '--second-run';
  const [lanes, ...files] = second ? args.slice(1) : args;
  const code = await (second ? withSecondRuns : runTests)({ lanes, files });
  process.exit(interrupted() ?? code);
}
