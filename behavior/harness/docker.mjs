// The docker command line, and the ledger of what a run made with it.
//
// Every container, network and volume the harness makes is written to
// the run's ledger before docker is asked to make it, and is removed by
// that exact name, and only while it still carries this run's label
// (slk.behavior=<run>). Nothing is ever removed by a pattern.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Every docker client this process has running. When the process ends
// early (an interrupt), endClients ends them before the sweep looks, so
// none goes on asking docker for what the sweep has given up on: a client
// started with the interrupt ignored would otherwise outlive the process.
const clients = new Set();
export function tracked(child) {
  clients.add(child);
  child.once('exit', () => clients.delete(child));
  return child;
}
export function endClients() {
  for (const child of clients) child.kill('SIGKILL');
}

// docker runs the docker CLI. A non-zero exit rejects unless allowFail,
// which answers { code, stdout, stderr } instead. encoding 'buffer'
// answers what it printed as bytes.
export function docker(args, { input, allowFail = false, timeout = 60_000, encoding = 'utf8' } = {}) {
  return new Promise((resolve, reject) => {
    const child = tracked(execFile('docker', args, { timeout, maxBuffer: 32 * 1024 * 1024, encoding }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
      if (err && !allowFail) return reject(new Error(`docker ${args.join(' ')}: exit ${code}\n${stderr || err.message}`));
      resolve({ code, stdout, stderr });
    }));
    if (input !== undefined) child.stdin.end(input);
  });
}

const LABEL = 'slk.behavior';
const inspectLabel = {
  container: ['inspect', '--type', 'container', '-f', `{{index .Config.Labels "${LABEL}"}}`],
  network: ['network', 'inspect', '-f', `{{index .Labels "${LABEL}"}}`],
  volume: ['volume', 'inspect', '-f', `{{index .Labels "${LABEL}"}}`],
};
const removeArgs = {
  container: ['rm', '-f', '-v'],
  network: ['network', 'rm'],
  volume: ['volume', 'rm'],
};

const quiet = { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 60_000 };
// How long a sweep goes on asking for what it could not remove: a removal
// another process has in progress, a volume a container still holds, a
// docker client that an interrupt cut off before docker answered.
const WAIT = 20_000;
// How long a sweep goes on looking for a name docker does not know: the
// request that asked for it may have been cut off (an interrupt, a
// failure beside it) while docker was still making the thing.
const SETTLE = 4_000;
// pause blocks: a sweep runs in an exit handler too, which cannot wait on
// a promise.
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// The file in a run's folder that says the run has ended or was
// interrupted (world.mjs and tools/behavior-test.sh write it): from then
// on nothing more is made in docker.
export const ENDED = 'ended';

// A ledger is one file of lines "<kind> <name>", in the order made, in a
// run's folder, which exists.
export class Ledger {
  constructor(file, run) {
    this.file = file;
    this.run = run;
    fs.writeFileSync(file, `run ${run}\n`, { flag: 'a' });
  }

  // record writes a name down before docker makes it, so a run killed
  // between the two leaves nothing the sweep does not know of. It refuses
  // once the run has ended: a test process that outlived an interrupt
  // makes nothing after the sweep has looked.
  record(kind, name) {
    if (!name.startsWith(`slk-behavior-${this.run}-`)) throw new Error(`the harness names everything slk-behavior-${this.run}-…, got ${name}`);
    if (fs.existsSync(path.join(path.dirname(this.file), ENDED))) throw new Error('the run has ended or was interrupted: nothing more is made in docker');
    fs.writeFileSync(this.file, `${kind} ${name}\n`, { flag: 'a' });
  }

  // removeAll removes what this ledger names. It runs in an exit handler
  // too, so it does not wait on promises. settled says that every request
  // this ledger's names were made by has ended on its own, so a name
  // docker does not know was never made, or is gone.
  removeAll({ settled = false } = {}) {
    return sweepLedger(this.file, { settled });
  }
}

// ask answers the run label of a name, null when docker says it knows no
// such name, and undefined when docker gave no answer: an interrupt
// reaches the docker client too, and a client that was cut off says
// nothing about the name.
function ask(kind, name) {
  try {
    return execFileSync('docker', [...inspectLabel[kind], name], quiet).trim();
  } catch (e) {
    return e.status === 1 && /no such|not found/i.test(String(e.stderr)) ? null : undefined;
  }
}

// sweepLedger removes what one ledger file names, each only when it
// carries the ledger's run label. It goes through the names, containers
// first, then networks and volumes, again and again until each is gone:
// what could not be removed yet (a removal in progress elsewhere, a
// volume that a container made late still holds) is tried again until
// WAIT is over, and, unless settled, a name docker does not know is
// looked for again until SETTLE is over. It answers what it removed and
// what it refused, and deletes the ledger once nothing it names is left.
export function sweepLedger(file, { settled = false } = {}) {
  let lines;
  try {
    lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch {
    return { removed: [], refused: [] };
  }
  const run = lines.find((l) => l.startsWith('run '))?.slice(4);
  const removed = [];
  const refused = [];
  const began = Date.now();
  let left = lines.filter((l) => !l.startsWith('run ')).map((l) => l.split(' '));
  for (;;) {
    const again = [];
    for (const kind of ['container', 'network', 'volume']) {
      for (const [k, name] of left.filter(([k]) => k === kind).reverse()) {
        const has = ask(k, name);
        if (has === undefined) again.push([k, name, 'docker gave no answer']);
        else if (has === null) {
          if (!settled && Date.now() < began + SETTLE) again.push([k, name]);
        } else if (!run || has !== run) refused.push(`${k} ${name} (its label is "${has}", not this run's)`);
        else {
          try {
            execFileSync('docker', [...removeArgs[k], name], quiet);
            removed.push(`${k} ${name}`);
          } catch (e) {
            // What is gone by now was removed, by another sweep.
            if (ask(k, name) !== null) again.push([k, name, String(e.stderr || e.message).trim()]);
          }
        }
      }
    }
    left = again;
    if (!left.length) break;
    if (Date.now() > began + WAIT) {
      // A name that was never seen stays unknown; the rest could not be removed.
      refused.push(...left.filter(([, , why]) => why).map(([k, name, why]) => `${k} ${name} (${why})`));
      break;
    }
    pause(250);
  }
  if (!refused.length) fs.rmSync(file, { force: true });
  return { removed, refused };
}

// sweepFolder removes what every ledger in a run's folder names.
function sweepFolder(dir) {
  const out = { removed: [], refused: [] };
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.ledger')) : []) {
    const { removed, refused } = sweepLedger(path.join(dir, name));
    out.removed.push(...removed);
    out.refused.push(...refused);
  }
  return out;
}

// The file in a run's folder that names its runner: the runner's pid and
// when that process started. A runner that was killed outright (kill -9,
// a command that timed out) sweeps nothing; the next run finds its
// folder by this record.
export const RUNNER = 'runner';
// runnerOf answers the record of the process pid as it runs now, '' when
// no such process runs, and undefined when ps could not say: ps says "no
// such process" by ending with status 1 and no word, and anything else
// (it could not be started, was killed, ended otherwise, or complained)
// is no answer. The time a process started tells it from a later one
// that was given the same pid.
export function runnerOf(pid) {
  try {
    const started = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { ...quiet, env: { PATH: process.env.PATH, LC_ALL: 'C', TZ: 'UTC' } }).trim();
    return started ? `${pid} ${started}\n` : undefined;
  } catch (e) {
    return e.status === 1 && !e.stdout && !e.stderr ? '' : undefined;
  }
}

// reapRuns removes what killed runs left: for each run folder in
// temporary (the runner's own slk-behavior-XXXXXX folders) whose record
// names a runner that no longer runs, what its ledgers name in docker,
// as every sweep does it, and then the folder, which holds each world's
// certificate authority's key. The run is first marked as ended, for a
// test process of it that is still alive. A folder with no record, or
// whose runner lives, or whose runner ps could not answer for, is not
// touched; nothing is found by a pattern in docker. It answers
// [{ dir, removed, refused }].
export function reapRuns(temporary) {
  const out = [];
  for (const name of fs.readdirSync(temporary).filter((n) => n.startsWith('slk-behavior-'))) {
    const dir = path.join(temporary, name);
    let record;
    try {
      const is = fs.lstatSync(dir);
      if (!is.isDirectory() || is.uid !== process.getuid()) continue;
      record = fs.readFileSync(path.join(dir, RUNNER), 'utf8');
    } catch {
      continue;
    }
    const pid = record.match(/^(\d+) \S.*\n$/)?.[1];
    const runs = pid && runnerOf(pid);
    if (!pid || runs === undefined || runs === record) continue;
    try {
      fs.writeFileSync(path.join(dir, ENDED), '', { flag: 'a' });
    } catch (e) {
      // Another runner reaped this run while ps was asked: it is that
      // runner's to report.
      if (e.code === 'ENOENT') continue;
      throw e;
    }
    const { removed, refused } = sweepFolder(dir);
    if (!refused.length) fs.rmSync(dir, { recursive: true, force: true });
    out.push({ dir, removed, refused });
  }
  return out;
}

// node behavior/harness/docker.mjs, for tools/behavior-test.sh:
//   sweep <run folder>         removes what every ledger in the folder
//                              names: the runner's end, for a test
//                              process that was killed before it could
//                              clean up
//   begin <run folder> <pid>   the runner's start: writes down the
//                              runner (pid) in its folder, and reaps the
//                              run folders beside it whose runner is gone
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [cmd, dir, pid] = process.argv.slice(2);
  const said = ({ removed, refused }) => {
    for (const r of removed) console.error(`behavior-test: removed leftover ${r}`);
    for (const r of refused) console.error(`behavior-test: NOT removed: ${r}`);
  };
  if (cmd === 'sweep' && dir) {
    const swept = sweepFolder(dir);
    said(swept);
    process.exit(swept.refused.length ? 1 : 0);
  }
  const runner = cmd === 'begin' && dir ? runnerOf(pid) : undefined;
  if (cmd === 'begin' && dir && pid && !runner) {
    console.error(`behavior-test: ps did not say when the runner (pid ${pid}) started, so the run cannot name its runner and does not start`);
    process.exit(1);
  }
  if (runner) {
    fs.writeFileSync(path.join(dir, RUNNER), runner);
    for (const reaped of reapRuns(path.dirname(dir))) {
      console.error(`behavior-test: a run whose runner is gone left ${reaped.dir}${reaped.refused.length ? ', which is kept' : ': removed, with what it held in docker'}`);
      said(reaped);
    }
    process.exit(0);
  }
  console.error('usage: node behavior/harness/docker.mjs sweep <run folder> | begin <run folder> <runner pid>');
  process.exit(2);
}
