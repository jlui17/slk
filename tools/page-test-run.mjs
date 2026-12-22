// Runs many page checks (tools/pagetest) at once, on lanes, then the ones
// that must run alone one after another (tools/page-test.sh's flags call
// it):
//
//   tools/page-test.sh --fast           tools/page-test-fast.txt
//   tools/page-test.sh --area NAME      NAME's checks in tools/page-test-areas.txt
//   tools/page-test.sh --per-commit     tools/page-test-per-commit.txt
//   tools/page-test.sh --all            every check
//   tools/page-test.sh --lanes 6 NAME…  these, on 6 lanes
//
// The parallel part runs the longest first (by this machine's last
// times, kept in $TMPDIR/page-test-times.json). Then the serial tail, one
// check at a time: each check that says it runs alone (a line
// "// page-test: alone" in its file), then each check that failed in the
// parallel part, again. A check that fails in the parallel part and
// passes alone is reported as such, with its rows, and counted: it is
// not a failure of the run, but it is never hidden. A check that fails
// alone too fails the run. Each check has its own screenshots folder,
// stub port and Chrome profile (lib.mjs: port 0, a fresh temporary
// profile), so runs from other checkouts at the same time do not meet;
// they share the machine's cap on page checks (MACHINE_MAX). Ctrl+C
// stops the checks this runner started, by their pids, and the Chromes
// they started.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tools = path.dirname(new URL(import.meta.url).pathname);
const dir = path.join(tools, 'pagetest');
const usage = 'usage: tools/page-test.sh [--lanes N] (--fast | --area NAME | --per-commit | --all | NAME...)';

// ---------- what to run ----------
const argv = process.argv.slice(2);
// A lane starts its next check only while fewer than MACHINE_MAX page
// checks run on this machine, anyone's (other checkouts' runs count),
// or when it would have none running. Both numbers were measured
// (docs/fork.md, "Running the page checks at once").
const MACHINE_MAX = 16;
let lanes = 8;
const names = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--lanes' || a === '-j') lanes = Number(argv[++i]);
  else if (a === '--fast') names.push(...listFile('page-test-fast.txt'));
  else if (a === '--area') names.push(...areaChecks(argv[++i]));
  else if (a === '--per-commit') names.push(...listFile('page-test-per-commit.txt'));
  else if (a === '--all') names.push(...fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'lib.mjs').map((f) => f.slice(0, -4)).sort());
  else if (a.startsWith('-')) die(`unknown flag ${a}\n${usage}`);
  else names.push(path.basename(a, '.mjs'));
}
if (!names.length || !(lanes >= 1)) die(usage);
for (const n of names) if (!fs.existsSync(path.join(dir, `${n}.mjs`))) die(`no check ${n} (tools/pagetest/${n}.mjs)`);

function listFile(f) {
  return fs.readFileSync(path.join(tools, f), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}
// areaChecks is the checks of one area of tools/page-test-areas.txt: the
// lines after its "[name] what it covers" up to the next area.
function areaChecks(name) {
  const areas = new Map();
  let at = null;
  for (const l of listFile('page-test-areas.txt')) {
    const head = l.match(/^\[([a-z-]+)\]/);
    if (head) areas.set((at = head[1]), []);
    else if (at) areas.get(at).push(l);
  }
  if (!areas.has(name)) die(`no area ${name || '(none named)'}: the areas are ${[...areas.keys()].join(', ')}`);
  return areas.get(name);
}
function die(msg) {
  console.error(`page-test: ${msg}`);
  process.exit(2);
}

const checks = [...new Set(names)];
const alone = new Set(checks.filter((n) => /^\/\/ page-test: alone\b/m.test(fs.readFileSync(path.join(dir, `${n}.mjs`), 'utf8'))));
const timesFile = path.join(os.tmpdir(), 'page-test-times.json');
const times = (() => {
  try {
    return JSON.parse(fs.readFileSync(timesFile, 'utf8'));
  } catch {
    return {};
  }
})();
// Longest first, so the lanes end close together; a check with no time
// yet goes first, as it may be long.
const parallel = checks.filter((n) => !alone.has(n)).sort((a, b) => (times[b] ?? Infinity) - (times[a] ?? Infinity));

const shots = process.env.PAGE_TEST_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'page-test-run-'));
fs.mkdirSync(shots, { recursive: true });

// ---------- running one check ----------
const running = new Map(); // pid -> child
const t0 = performance.now();
const secs = (ms) => Math.round(ms / 100) / 10;

function run(name, part) {
  return new Promise((resolve) => {
    const folder = path.join(shots, part === 'alone' ? `${name}.alone` : name);
    fs.mkdirSync(folder, { recursive: true });
    const log = fs.openSync(`${folder}.log`, 'w');
    const start = performance.now();
    // An alone run is alone among this run's checks; other checkouts' may
    // run beside it, and its line says how many.
    const beside = part === 'alone' ? ` (${pageChecks()} other page checks on the machine)` : '';
    const child = spawn(process.execPath, [`${name}.mjs`], { cwd: dir, env: { ...process.env, PAGE_TEST_SHOTS: folder }, stdio: ['ignore', log, log] });
    running.set(child.pid, child);
    child.on('exit', (code, signal) => {
      running.delete(child.pid);
      fs.closeSync(log);
      const lines = fs.readFileSync(`${folder}.log`, 'utf8').split('\n');
      const fails = lines.filter((l) => /^(FAIL|ERROR)/.test(l));
      const r = {
        name, part, code: code ?? signal, ms: performance.now() - start,
        pass: lines.filter((l) => l.startsWith('PASS')).length, fail: fails.length,
        fails, tally: lines.findLast((l) => /^\d+ passed, \d+ failed$/.test(l)) || '',
      };
      r.ok = r.code === 0 && !r.fail;
      console.log(`${r.ok ? 'pass' : stopping ? 'stop' : 'FAIL'}  ${name.padEnd(32)} ${String(r.pass).padStart(4)}/${r.fail}  ${String(secs(r.ms)).padStart(6)} s  ${part}${beside}${r.ok ? '' : `  (${folder}.log)`}`);
      resolve(r);
    });
  });
}

// stop ends every check still running, and the Chromes they started
// (each in a process group of its own, lib.mjs), by pid.
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  const pids = [...running.keys()];
  const chromes = pids.flatMap((pid) => {
    try {
      return execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number);
    } catch {
      return [];
    }
  });
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {}
  }
  // A check's own exit takes its Chrome and profile; one that does not
  // exit in 3 s goes, with its Chrome's group.
  const end = () => {
    for (const pid of running.keys()) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
    for (const pid of chromes) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {}
    }
    // A pipe takes writes asynchronously: exit once they are out.
    process.stdout.write('', () => process.exit(130));
  };
  const t = setTimeout(end, 3000);
  const poll = setInterval(() => {
    if (running.size) return;
    clearTimeout(t);
    clearInterval(poll);
    end();
  }, 50);
  console.log(`\nstopping ${pids.length} checks`);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, stop);

// ---------- the run ----------
console.log(`${checks.length} checks: ${parallel.length} on ${Math.min(lanes, parallel.length)} lanes, then ${alone.size} alone${alone.size ? ` (${[...alone].join(', ')})` : ''} and any that failed. Logs: ${shots}`);
const results = new Map();
const queue = [...parallel];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// pageChecks counts the page checks running on this machine: the Chromes
// on a profile lib.mjs made (page-test-chrome-*), not their helpers.
const pageChecks = () => execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8' }).split('\n').filter((l) => /--user-data-dir=\S*page-test-chrome-/.test(l) && !/ --type=/.test(l)).length;
// turn lets one lane start a check: STAGGER_MS after the last start (a
// Chrome is up by then, so the count sees it, and Chromes started all at
// once slow each other's start), once the machine has room.
const STAGGER_MS = 1000;
let turns = Promise.resolve();
let first = true;
let waitedForMachine = 0;
const turn = () => (turns = turns.then(async () => {
  if (!first) await wait(STAGGER_MS);
  first = false;
  while (running.size && pageChecks() >= MACHINE_MAX && !stopping) {
    waitedForMachine += 2;
    await wait(2000);
  }
}));
await Promise.all(Array.from({ length: Math.min(lanes, queue.length) }, async () => {
  while (queue.length && !stopping) {
    await turn();
    if (!queue.length || stopping) break;
    const r = await run(queue.shift(), 'parallel');
    results.set(r.name, r);
  }
}));
const parallelMs = performance.now() - t0;
const retried = parallel.filter((n) => !results.get(n)?.ok);
const tail = [...alone, ...retried];
if (tail.length && !stopping) console.log(`serial tail: ${tail.join(' ')}`);
const alones = new Map();
for (const n of tail) {
  if (stopping) break;
  alones.set(n, await run(n, 'alone'));
}
if (stopping) await new Promise(() => {}); // stop() exits

// ---------- the table ----------
for (const r of [...results.values(), ...alones.values()]) if (r.ok) times[r.name] = Math.round(r.ms);
try {
  fs.writeFileSync(`${timesFile}.${process.pid}`, JSON.stringify(times));
  fs.renameSync(`${timesFile}.${process.pid}`, timesFile);
} catch {}

const rowName = (l) => l.replace(/^(FAIL|ERROR)\s+/, '').split('  ')[0];
const real = [];
const timing = [];
const table = [];
for (const n of checks) {
  const p = results.get(n);
  const a = alones.get(n);
  let status;
  if (alone.has(n)) status = a.ok ? 'pass (alone)' : 'FAIL (alone)';
  else if (p.ok) status = 'pass';
  else if (a.ok) status = 'pass alone, failed in parallel: timing';
  else status = 'FAIL in parallel and alone';
  if (a && !a.ok) real.push({ name: n, rows: a.fails });
  if (p && !p.ok && a) {
    const aloneRows = new Set(a.fails.map(rowName));
    const rows = p.fails.filter((l) => !aloneRows.has(rowName(l)));
    if (rows.length) timing.push({ name: n, rows });
  }
  const r = a && !p ? a : p;
  table.push([n, status, `${r.pass}/${r.fail}`, secs(r.ms), a && p ? secs(a.ms) : '']);
}
// run.txt is the run's tallies as tools/page-test-lists.mjs reads them
// (RUN: a line per check, its name and passed/failed), from the last run
// of each.
fs.writeFileSync(path.join(shots, 'run.txt'), checks.map((n) => {
  const r = alones.get(n) || results.get(n);
  return `${n} ${r.pass}/${r.fail}\n`;
}).join(''));

console.log(`\n${'check'.padEnd(32)} ${'result'.padEnd(40)} ${'pass/fail'.padStart(9)} ${'s'.padStart(7)} ${'alone s'.padStart(8)}`);
for (const [n, st, pf, s, as] of table) console.log(`${n.padEnd(32)} ${st.padEnd(40)} ${pf.padStart(9)} ${String(s).padStart(7)} ${String(as).padStart(8)}`);
const rows = timing.reduce((k, t) => k + t.rows.length, 0);
if (timing.length) {
  console.log(`\nfailed in the parallel part, passed alone (timing rows): ${rows} rows in ${timing.length} checks`);
  for (const t of timing) for (const l of t.rows) console.log(`  ${t.name}: ${l.slice(0, 240)}`);
}
if (real.length) {
  console.log(`\nfailed alone too:`);
  for (const t of real) for (const l of t.rows.length ? t.rows : ['(no FAIL line: see its log)']) console.log(`  ${t.name}: ${l.slice(0, 240)}`);
}
console.log(`\n${checks.length} checks in ${secs(performance.now() - t0)} s (parallel part ${secs(parallelMs)} s on ${Math.min(lanes, parallel.length)} lanes, serial tail ${tail.length} checks; ${waitedForMachine} s waiting for the machine's other page checks); ${real.length} failed, ${rows} timing rows passed alone. Logs and tallies (run.txt): ${shots}`);
process.exitCode = real.length ? 1 : 0;
