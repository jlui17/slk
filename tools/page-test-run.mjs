// Runs many page checks (tools/pagetest) at once, on lanes, then the ones
// that must run alone one after another (tools/page-test.sh's flags call
// it):
//
//   tools/page-test.sh --fast           tools/page-test-fast.txt
//   tools/page-test.sh --area NAME      NAME's checks in tools/page-test-areas.txt
//   tools/page-test.sh --per-commit     tools/page-test-per-commit.txt
//   tools/page-test.sh --changed BASE   of those, the ones that reach a
//                                       file changed since BASE
//   tools/page-test.sh --dry-run …      the checks it would run; runs none
//   tools/page-test.sh --all            every check
//   tools/page-test.sh --lanes 6 NAME…  these, on 6 lanes
//   tools/page-test.sh --failed-again --fast   and each check that
//                                       failed, again alone
//
// The parallel part runs the longest first (by this machine's last
// times, kept in $TMPDIR/page-test-times.json). Then the serial tail, one
// check at a time: each check that says it runs alone (a line
// "// page-test: alone" in its file; of a list's, only in a landing's
// gate, below), then, in a landing's gate
// (tools/land.sh sets PAGE_TEST_LANDING=1) and in a run that asks with
// --failed-again, each check that failed in the parallel part, again. A
// check that fails in the parallel part and passes alone is reported as
// such, with its rows, and counted: it is not a failure of the run, but
// it is never hidden. A check that fails alone too fails the run. In any
// other run a check that failed in the parallel part is not run again:
// it fails the run, and a line says how to run it again alone. That is
// the default because a second run holds a quiet slot, which holds the
// machine to QUIET_OTHERS + 1 checks at a time for QUIET_HOLD_MS,
// and with many builders at once most runs fail on purpose (a test
// written before its fix), where a second run says nothing: some run's
// second run nearly always held the quiet slot (docs/fork.md, "Running
// the page checks at once"). For the same reason a list's run (--fast,
// --area, --per-commit, --all) leaves out the checks that say they run
// alone, outside a landing's gate, and a line names them and says how
// to run them: one named on the command line runs, alone on a quiet
// slot, and so does every one of a landing's lists.
// Each check has its own screenshots folder,
// stub port and Chrome profile (lib.mjs: port 0, a fresh temporary
// profile), so runs from other checkouts at the same time do not meet;
// they wait in the machine's one queue of slots for page checks
// (tools/pagetest/slots.mjs: each check's Chrome takes one, so the cap
// is not this runner's to keep), and an alone run waits there for a
// quiet slot, with QUIET_OTHERS other checks at most. One that was
// first in line for QUIET_WAIT_MS with more than that held takes its
// slot beside them (slots.mjs): its line says NOT QUIET. More can hold one
// while it runs: its slot keeps the others out for QUIET_HOLD_MS only,
// and never another run's quiet waiter whose own wait ran out. Its line
// then says NOT QUIET THROUGHOUT and how many held one. If either fails
// its result says so and a line says to run it again alone, as the
// failure may be the machine's. In a landing's gate an alone run that
// failed on such a slot, a check's first or its second after the lanes,
// is followed by one more, told to wait for a quiet slot however long
// and to keep it quiet (PAGE_TEST_QUIET=wait), and that run is
// its result: a landing that fails for the machine's reason costs an
// hour in the landing line. Its rows that failed and then passed are
// named, as no failure of the run. A failure on a quiet slot stands. A
// check's time
// here leaves out its wait for a slot. Every row that failed on the
// lanes and passed alone is written to TIMING_ROWS with the slots held
// and the load when its check failed, when both runs read the same files
// (readBy): a check whose script, shared files, fixtures or page changed
// between its two runs passed alone on other files, which says nothing of
// timing, and is reported as that. Ctrl+C stops the checks this runner
// started, by their pids, and the Chromes they started.
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { always, jumping } from './pagetest/clock/checks.mjs';
import { status as slots, QUIET_OTHERS, QUIET_WAIT_MS, TIMING_ROWS } from './pagetest/slots.mjs';

const tools = path.dirname(new URL(import.meta.url).pathname);
const dir = path.join(tools, 'pagetest');
const usage = 'usage: tools/page-test.sh [--lanes N] [--failed-again] [--dry-run] (--fast | --area NAME | --per-commit | --changed BASE | --all | NAME...)';

// ---------- what to run ----------
const argv = process.argv.slice(2);
// Measured (docs/fork.md, "Running the page checks at once").
let lanes = 8;
const landing = process.env.PAGE_TEST_LANDING === '1';
// Whether a check that failed in the parallel part runs again, alone.
let failedAgain = landing;
const names = [];
// The checks named on the command line, not by a list.
const named = new Set();
// Whether --changed asked: a change no check reaches runs none.
let changedOnly = false;
// --dry-run prints the checks the run would run, a line each, and runs none.
let dryRun = false;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--lanes' || a === '-j') lanes = Number(argv[++i]);
  else if (a === '--failed-again') failedAgain = true;
  else if (a === '--dry-run') dryRun = true;
  else if (a === '--fast') names.push(...listFile('page-test-fast.txt'));
  else if (a === '--area') names.push(...areaChecks(argv[++i]));
  else if (a === '--per-commit') names.push(...listFile('page-test-per-commit.txt'));
  else if (a === '--changed') {
    names.push(...changedChecks(argv[++i]));
    changedOnly = true;
  }
  else if (a === '--all') names.push(...fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'lib.mjs' && f !== 'slots.mjs').map((f) => f.slice(0, -4)).sort());
  else if (a.startsWith('-')) die(`unknown flag ${a}\n${usage}`);
  else {
    names.push(path.basename(a, '.mjs'));
    named.add(names.at(-1));
  }
}
if (changedOnly && !names.length) process.exit(0);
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
// changedChecks is the per-commit checks that reach a file this tree
// changed since it left base (page-test-lists.mjs --reaches: a page asset
// reaches every check), with its changes not committed and the files git
// does not track yet; a renamed file is its old name and its new one.
// static, which reads the whole tree, runs always. A change to how the
// list runs (this runner, page-test.sh, the list, the lists tool) or to a
// fixture runs the whole list: the lists tool sees a fixture read only in
// the forms it knows, and every past change to a fixture also changed the
// page. A name in the list that is no check fails. A line says what it
// chose.
function changedChecks(base) {
  if (!base) die(`--changed needs a commit to compare with, as in --changed main\n${usage}`);
  const git = (...a) => execFileSync('git', ['-C', tools, ...a], { encoding: 'utf8' });
  let from;
  try {
    from = git('merge-base', base, 'HEAD').trim();
  } catch {
    die(`--changed ${base}: git finds no commit this tree shares with it`);
  }
  // -z: a name git would quote (a letter outside ASCII) comes as it is.
  const touched = [...new Set([...git('diff', '--name-only', '--no-renames', '-z', from).split('\0'), ...git('ls-files', '--others', '--exclude-standard', '--full-name', '-z', ':/').split('\0')].filter(Boolean))];
  const list = listFile('page-test-per-commit.txt');
  const gone = list.filter((n) => !fs.existsSync(path.join(dir, `${n}.mjs`)));
  if (gone.length) die(`--changed ${base}: tools/page-test-per-commit.txt names what is no check (tools/pagetest/NAME.mjs): ${gone.join(' ')}`);
  const whole = touched.filter((f) => ['tools/page-test.sh', 'tools/page-test-run.mjs', 'tools/page-test-per-commit.txt', 'tools/page-test-lists.mjs', 'tools/page-test-reads.mjs'].includes(f) || f.startsWith('tools/pagetest/fixture/'));
  if (whole.length) {
    console.log(`page-test: --changed ${base}: the whole per-commit list, as ${whole.slice(0, 5).join(', ')}${whole.length > 5 ? ` and ${whole.length - 5} more` : ''} changed`);
    return list;
  }
  let reached = [];
  try {
    if (touched.length) reached = execFileSync(process.execPath, [path.join(tools, 'page-test-lists.mjs'), '--reaches', ...touched], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch (e) {
    die(`--changed ${base}: tools/page-test-lists.mjs could not say which checks reach the files changed:\n${e.stdout || e.message}`);
  }
  const chosen = list.filter((n) => n === 'static' || reached.includes(n));
  const outside = reached.filter((n) => !list.includes(n));
  console.log(`page-test: --changed ${base}: ${chosen.length} of the ${list.length} per-commit checks, static and those that reach the ${touched.length} files changed${outside.length ? `; ${outside.length} checks not in the list reach them too, not run: ${outside.join(' ')}` : ''}`);
  return chosen;
}
function die(msg) {
  console.error(`page-test: ${msg}`);
  process.exit(2);
}

const saysAlone = (n) => /^\/\/ page-test: alone\b/m.test(fs.readFileSync(path.join(dir, `${n}.mjs`), 'utf8'));
// A list's checks that say they run alone are left out, outside a
// landing's gate.
const leftOut = landing ? [] : [...new Set(names)].filter((n) => !named.has(n) && saysAlone(n));
const checks = [...new Set(names)].filter((n) => !leftOut.includes(n));
const alone = new Set(checks.filter(saysAlone));
if (dryRun) {
  for (const n of checks) console.log(n);
  process.exit(0);
}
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

// readBy is what a check's run reads, as one hash of names and contents:
// every file under tools/pagetest (its script, what it imports, its
// fixtures) and the page's files, which a check loads at each page load.
function readBy() {
  const h = crypto.createHash('sha256');
  for (const root of [dir, path.join(tools, '..', 'internal', 'gui', 'assets')]) {
    if (!fs.existsSync(root)) continue;
    const files = fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
    for (const f of files.sort()) h.update(f).update(fs.readFileSync(f));
  }
  return h.digest('hex');
}

// run runs one check: on the lanes (part 'parallel') or alone, on a quiet
// slot (part 'alone'), which it waits for however long when wait says so.
// again says a check that failed on the lanes runs again: on the real
// clock, so a failure it has only while it skips the time it sleeps
// (pagetest/clock) is told from one it has on both.
function run(name, part, { wait = false, again = false } = {}) {
  return new Promise((resolve) => {
    const read = readBy();
    const folder = path.join(shots, part === 'alone' ? `${name}.alone${wait ? '.quiet' : ''}` : name);
    fs.mkdirSync(folder, { recursive: true });
    const log = fs.openSync(`${folder}.log`, 'w');
    const start = performance.now();
    // An alone run is alone among this run's checks; other runs' checks
    // may run beside it, QUIET_OTHERS at most (it waits for a quiet slot),
    // and its line says how many held a slot as it took its own.
    // tools/page-test-reads.mjs records the files of the repository it reads.
    const clock = again ? 'real' : process.env.PAGE_TEST_CLOCK;
    const child = spawn(process.execPath, ['--import', path.join(tools, 'page-test-reads.mjs'), `${name}.mjs`], { cwd: dir, env: { ...process.env, ...(clock && { PAGE_TEST_CLOCK: clock }), PAGE_TEST_SHOTS: folder, PAGE_TEST_READS: `${folder}.reads.json`, PAGE_TEST_QUIET: part === 'alone' ? (wait ? 'wait' : '1') : '' }, stdio: ['ignore', log, log] });
    running.set(child.pid, child);
    // The most slots others held at once while it held its own, read
    // every second.
    let cameIn = 0;
    const look = part === 'alone' && setInterval(() => {
      const { held } = slots();
      if (held.some((h) => h.pid === child.pid)) cameIn = Math.max(cameIn, held.length - 1);
    }, 1000);
    child.on('exit', (code, signal) => {
      clearInterval(look);
      running.delete(child.pid);
      fs.closeSync(log);
      const lines = fs.readFileSync(`${folder}.log`, 'utf8').split('\n');
      const fails = lines.filter((l) => /^(FAIL|ERROR)/.test(l));
      // lib.mjs's line as the check's Chrome took its slot; a check with
      // no Chrome (static) has none.
      const slot = lines.map((l) => l.match(/^INFO slot: waited ([\d.]+) s for a (?:quiet )?slot, (\d+) others held$/)).find(Boolean);
      const waited = slot ? Number(slot[1]) * 1000 : 0;
      const r = {
        name, part, read, code: code ?? signal, ms: performance.now() - start - waited, waited,
        pass: lines.filter((l) => l.startsWith('PASS')).length, fail: fails.length,
        fails, tally: lines.findLast((l) => /^\d+ passed, \d+ failed$/.test(l)) || '',
      };
      r.ok = r.code === 0 && !r.fail;
      r.skips = !always.has(name) && (clock ? clock === 'jump' : jumping.has(name));
      try {
        r.reads = JSON.parse(fs.readFileSync(`${folder}.reads.json`, 'utf8'));
      } catch {
        r.reads = [];
        r.noReads = true;
      }
      // An alone run whose slot was not quiet: it waited QUIET_WAIT_MS
      // first in line and took one beside more than QUIET_OTHERS, or
      // more than that held one while it ran.
      const crowdedStart = part === 'alone' && !!slot && Number(slot[2]) > QUIET_OTHERS;
      const crowdedLater = cameIn > Math.max(QUIET_OTHERS, crowdedStart ? Number(slot[2]) : 0);
      r.notQuiet = crowdedStart || crowdedLater;
      // In a landing's gate such a failure is not the check's result: it
      // runs once more (the serial tail).
      r.onceMore = !r.ok && r.notQuiet && landing && !wait;
      // What the machine held when a check that will run again failed on
      // the lanes, for its rows if they turn out to be timing rows: the slots others held as
      // it took its own and as it ended, the checks then waiting, the
      // page checks' Chromes and the load.
      if (!r.ok && part === 'parallel' && failedAgain && !stopping) {
        const now = slots();
        r.machine = { othersAtStart: slot ? Number(slot[2]) : null, othersAtEnd: now.held.length, waitingAtEnd: now.waiting.length, chromesAtEnd: pageChromes(), load: os.loadavg().map((n) => Math.round(n * 100) / 100), cpus: os.cpus().length };
      }
      const beside = slot && (part === 'alone' || waited >= 1000) ? ` (${part === 'alone' ? `${wait ? `${alone.has(name) ? 'second run, as its first' : 'third run, as its second'} failed not quiet; ` : ''}${crowdedStart ? 'NOT QUIET: ' : ''}${slot[2]} others held a slot, ${QUIET_OTHERS} at most${crowdedStart ? ' on a quiet one' : ''}; ${crowdedLater ? `NOT QUIET THROUGHOUT: ${cameIn} others held one while it ran; ` : ''}${r.onceMore ? 'it runs once more, on a quiet slot however long the wait; ' : ''}` : ''}waited ${secs(waited)} s for its slot)` : '';
      console.log(`${r.ok ? 'pass' : stopping ? 'stop' : 'FAIL'}  ${name.padEnd(32)} ${String(r.pass).padStart(4)}/${r.fail}  ${String(secs(r.ms)).padStart(6)} s  ${part}${wait ? ' again' : ''}${beside}${r.ok ? '' : `  (${folder}.log)`}`);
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
console.log(`${checks.length} checks: ${parallel.length} on ${Math.min(lanes, parallel.length)} lanes, then ${alone.size} alone${alone.size ? ` (${[...alone].join(', ')})` : ''}${failedAgain ? ' and any that failed' : ''}. Logs: ${shots}`);
const results = new Map();
const queue = [...parallel];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// pageChromes counts the page checks' Chromes on this machine: those on
// a profile lib.mjs made (page-test-chrome-*), not their helpers. More
// than the slots held means checkouts that take no slot yet ran beside.
const pageChromes = () => execFileSync('ps', ['-axo', 'command='], { encoding: 'utf8' }).split('\n').filter((l) => /--user-data-dir=\S*page-test-chrome-/.test(l) && !/ --type=/.test(l)).length;
// turn lets one lane start a check: STAGGER_MS after the last start
// (Chromes started all at once slow each other's start).
const STAGGER_MS = 1000;
let turns = Promise.resolve();
let first = true;
const turn = () => (turns = turns.then(async () => {
  if (!first) await wait(STAGGER_MS);
  first = false;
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
const retried = failedAgain ? parallel.filter((n) => !results.get(n)?.ok) : [];
const tail = [...alone, ...retried];
if (tail.length && !stopping) console.log(`serial tail: ${tail.join(' ')}`);
const alones = new Map();
for (const n of tail) {
  if (stopping) break;
  alones.set(n, await run(n, 'alone', { again: !alone.has(n) }));
}
// The runs that failed on a slot that was not quiet, of the checks that
// then ran once more: that last run is the check's result.
const notQuiet = new Map();
for (const n of tail) {
  if (stopping) break;
  if (!alones.get(n).onceMore) continue;
  notQuiet.set(n, alones.get(n));
  alones.set(n, await run(n, 'alone', { wait: true, again: !alone.has(n) }));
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
const once = []; // failed in the parallel part and not run again
const timing = [];
const changed = [];
const skipping = []; // failed while they skipped the time they sleep, passed on the real clock
const table = [];
for (const n of checks) {
  const p = results.get(n);
  const a = alones.get(n);
  let status;
  if (alone.has(n)) status = a.ok ? (notQuiet.has(n) ? 'pass on a quiet slot, failed not quiet' : 'pass (alone)') : a.notQuiet ? 'FAIL (alone, not quiet)' : 'FAIL (alone)';
  else if (p.ok) status = 'pass';
  else if (!a) status = 'FAIL in parallel, not run again';
  else if (a.ok && a.read === p.read && p.skips) status = 'pass alone on the real clock, failed skipping its sleep';
  else if (a.ok) status = a.read === p.read ? 'pass alone, failed in parallel: timing' : 'pass alone on changed files, failed in parallel';
  else status = a.notQuiet ? 'FAIL in parallel, alone not quiet' : 'FAIL in parallel and alone';
  if (a && !a.ok) real.push({ name: n, rows: a.fails });
  if (!a && !p.ok) once.push({ name: n, rows: p.fails });
  if (p && !p.ok && a) {
    const aloneRows = new Set(a.fails.map(rowName));
    const rows = p.fails.filter((l) => !aloneRows.has(rowName(l)));
    if (rows.length) (a.read !== p.read ? changed : p.skips ? skipping : timing).push({ name: n, rows });
    if (a.read === p.read && !p.skips) for (const l of rows) fs.appendFileSync(TIMING_ROWS, JSON.stringify({ at: new Date().toISOString(), check: n, row: rowName(l), lanes: Math.min(lanes, parallel.length), ...p.machine, passedQuiet: !a.notQuiet }) + '\n');
  }
  if (p && notQuiet.has(n)) status += ' (third run)';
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
  console.log(`\nfailed in the parallel part, passed alone (timing rows, each written to ${TIMING_ROWS}): ${rows} rows in ${timing.length} checks`);
  for (const t of timing) for (const l of t.rows) console.log(`  ${t.name}: ${l.slice(0, 240)}`);
}
if (skipping.length) {
  console.log(`\nfailed while they skipped the time they sleep, passed alone on the real clock (the row or the clock is wrong; not timing rows, none written): ${skipping.reduce((k, t) => k + t.rows.length, 0)} rows in ${skipping.length} checks`);
  for (const t of skipping) for (const l of t.rows) console.log(`  ${t.name}: ${l.slice(0, 240)}`);
}
if (changed.length) {
  console.log(`\nfailed in the parallel part, passed alone after files the check reads changed (tools/pagetest or the page's; not timing rows, none written): ${changed.reduce((k, t) => k + t.rows.length, 0)} rows in ${changed.length} checks`);
  for (const t of changed) for (const l of t.rows) console.log(`  ${t.name}: ${l.slice(0, 240)}`);
}
const quietPassed = [...notQuiet].filter(([n]) => alones.get(n).ok).map(([n, first]) => {
  const still = new Set(alones.get(n).fails.map(rowName));
  return { name: n, rows: first.fails.filter((l) => !still.has(rowName(l))) };
});
if (quietPassed.length) {
  console.log(`\nfailed alone on a slot that was not quiet, passed on a quiet one: ${quietPassed.reduce((k, t) => k + t.rows.length, 0)} rows in ${quietPassed.length} checks`);
  for (const t of quietPassed) for (const l of t.rows.length ? t.rows : ['(no FAIL line: see its log)']) console.log(`  ${t.name}: ${l.slice(0, 240)}`);
}
if (real.length) {
  console.log(`\nfailed alone too:`);
  for (const t of real) for (const l of t.rows.length ? t.rows : ['(no FAIL line: see its log)']) console.log(`  ${t.name}: ${l.slice(0, 240)}`);
  const crowded = real.map((t) => t.name).filter((n) => alones.get(n).notQuiet);
  if (crowded.length) console.log(`failed beside more than ${QUIET_OTHERS} others, as no quiet slot came in ${QUIET_WAIT_MS / 1000} s first in line, or as more took one while it ran, which may be the machine's doing: ${crowded.join(', ')}. To run them again alone: tools/page-test.sh --lanes 1 ${crowded.join(' ')}`);
}
if (once.length) {
  console.log(`\nfailed in the parallel part, and not run again:`);
  for (const t of once) for (const l of t.rows.length ? t.rows : ['(no FAIL line: see its log)']) console.log(`  ${t.name}: ${l.slice(0, 240)}`);
  console.log(`to run them again alone, each on a quiet slot: tools/page-test.sh --failed-again ${once.map((t) => t.name).join(' ')}`);
  const skipped = once.map((t) => t.name).filter((n) => results.get(n).skips);
  if (skipped.length) console.log(`on the real clock (each skipped the time it sleeps): PAGE_TEST_CLOCK=real tools/page-test.sh --lanes 2 ${skipped.join(' ')}`);
}
if (leftOut.length) console.log(`\nleft out, as each runs alone on a quiet slot (a landing's gate runs those in its list): ${leftOut.join(', ')}. To run them: tools/page-test.sh --lanes 1 ${leftOut.join(' ')}`);
console.log(`\n${checks.length} checks in ${secs(performance.now() - t0)} s (parallel part ${secs(parallelMs)} s on ${Math.min(lanes, parallel.length)} lanes, serial tail ${tail.length} checks; ${secs([...results.values(), ...alones.values()].reduce((k, r) => k + r.waited, 0))} s of the checks' waits for a slot, left out of their times); ${real.length + once.length} failed, ${rows} timing rows passed alone. Logs and tallies (run.txt): ${shots}`);
// Every file a check read must be one the lists tool sees it reach, as
// tools/page-test.sh --changed chooses checks by what it sees: one it
// does not see fails the run, as a check of the choice. static is left
// out: it reads the whole tree, and --changed runs it always.
const reads = {};
for (const r of [...results.values(), ...alones.values()]) if (r.name !== 'static' && r.reads.length) reads[r.name] = [...new Set([...(reads[r.name] || []), ...r.reads])];
let unseen = '';
// A check that passed with no record of its reads went past the guard.
const unrecorded = [...new Set([...results.values(), ...alones.values()].filter((r) => r.name !== 'static' && r.ok && r.noReads).map((r) => r.name))];
if (unrecorded.length) {
  unseen = unrecorded.join(' ');
  console.log(`\npassed with no record of the files they read (tools/page-test-reads.mjs writes it as the check's process ends), so their reads went unchecked: ${unseen}`);
}
if (Object.keys(reads).length) {
  fs.writeFileSync(path.join(shots, 'reads.json'), JSON.stringify(reads));
  try {
    execFileSync(process.execPath, [path.join(tools, 'page-test-lists.mjs'), '--unseen', path.join(shots, 'reads.json')], { encoding: 'utf8' });
  } catch (e) {
    const lines = e.stdout || e.message;
    unseen += lines;
    console.log(`\nread files tools/page-test-lists.mjs does not see them reach, so a change to one would not choose them (teach it how they read them):\n${lines.trim().split('\n').map((l) => `  ${l}`).join('\n')}`);
  }
}
process.exitCode = real.length + once.length || unseen ? 1 : 0;
