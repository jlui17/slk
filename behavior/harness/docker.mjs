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
// which answers { code, stdout, stderr } instead.
export function docker(args, { input, allowFail = false, timeout = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = tracked(execFile('docker', args, { timeout, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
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

// node behavior/harness/docker.mjs sweep <run folder>: removes what every
// ledger in the folder names. tools/behavior-test.sh runs it at its end,
// for a test process that was killed before it could clean up.
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [cmd, dir] = process.argv.slice(2);
  if (cmd !== 'sweep' || !dir) {
    console.error('usage: node behavior/harness/docker.mjs sweep <run folder>');
    process.exit(2);
  }
  let failed = false;
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.ledger')) : []) {
    const { removed, refused } = sweepLedger(path.join(dir, name));
    for (const r of removed) console.error(`behavior-test: removed leftover ${r}`);
    for (const r of refused) console.error(`behavior-test: NOT removed: ${r}`);
    failed ||= refused.length > 0;
  }
  process.exit(failed ? 1 : 0);
}
