// The measures of tools/perf.sh, which says how to run them. Each measure
// runs on the tree this file sits in (head) and, with --base REF, on REF
// checked out in a worktree of its own, the two side by side so each pair
// of runs meets the same load. docs/performance.md is the method.
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tools = path.dirname(new URL(import.meta.url).pathname);
const head = path.resolve(tools, '..');
const git = (...a) => execFileSync('git', ['-C', head, ...a], { encoding: 'utf8' }).trim();
const common = path.resolve(head, git('rev-parse', '--git-common-dir'));
const KEPT = path.join(common, 'slk-perf');
const TIMINGS = path.join(common, 'slk-land', 'timings.tsv');
// No run starts unless tools/machine-has-room.sh says the machine has
// room, and a run in which the CPU was idle less than this share (its
// MACHINE_MIN_IDLE) is marked: its number is not to be trusted.
const MIN_IDLE = Number(process.env.MACHINE_MIN_IDLE ?? 30);
// A difference is told only when every run of one side beat every run of
// the other (with 4 runs a side, a chance of 3% when nothing changed) and
// the medians differ by this share of the base's at least.
const MIN_RUNS = 4;
const MIN_SHARE = 0.05;

const say = (s = '') => console.log(s);
const die = (msg, code = 2) => {
  console.error(`perf: ${msg}`);
  process.exit(code);
};

// run starts cmd in cwd and gives its output and seconds.
const run = (cmd, args, { cwd, env = {} }) =>
  new Promise((resolve) => {
    const t0 = performance.now();
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('exit', (code, signal) => resolve({ out, code: code ?? signal, secs: (performance.now() - t0) / 1000 }));
    // One that cannot start (a base without the tool) is a failed run.
    child.on('error', (e) => resolve({ out: e.message, code: 'none: it could not start', secs: 0 }));
  });
const tail = (out) => out.trim().split('\n').slice(-5).join('\n');

// Each measure: what it times, its argument, its metrics (all seconds,
// lower is better), and once, its run on a tree. A run answers its
// metrics, or why it failed.
const MEASURES = {
  command: {
    arg: '-- CMD...',
    what: 'any command, run with sh -c from the tree\'s root: its wall time',
    metrics: { wall: 'the command, start to end' },
    once: async (tree, cmd) => {
      const r = await run('sh', ['-c', cmd], { cwd: tree });
      return r.code === 0 ? { wall: r.secs } : { failed: `exit ${r.code}: ${tail(r.out)}` };
    },
  },
  'page-check': {
    arg: 'NAME',
    what: 'one page check (tools/pagetest/NAME.mjs, the tree\'s own): its run, and apart its wait for a slot',
    metrics: { ran: 'its run, less its wait for a slot', waited: 'its wait for a slot' },
    once: async (tree, name) => {
      const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-shots-'));
      const r = await run(process.execPath, [`${name}.mjs`], { cwd: path.join(tree, 'tools', 'pagetest'), env: { PAGE_TEST_SHOTS: shots } });
      fs.rmSync(shots, { recursive: true, force: true });
      const slot = r.out.match(/^INFO slot: waited ([\d.]+) s/m);
      const waited = slot ? Number(slot[1]) : 0;
      const fails = r.out.split('\n').filter((l) => /^(FAIL|ERROR)/.test(l));
      if (r.code !== 0 || fails.length) return { failed: `exit ${r.code}: ${(fails.join('\n') || tail(r.out)).slice(0, 600)}` };
      return { ran: r.secs - waited, waited };
    },
  },
  'page-list': {
    arg: 'LIST',
    heavy: true,
    // It runs on two lanes of its own: base and head take turns.
    lanes: 1,
    what: 'a list of page checks (fast, per-commit, all), on 2 lanes: the sum of the checks\' runs and of their waits, and its wall time',
    metrics: { work: 'the sum of its checks\' runs, less their waits', waited: 'the sum of their waits for a slot', wall: 'the list, start to end' },
    once: async (tree, list) => {
      const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-shots-'));
      const r = await run(path.join(tree, 'tools', 'page-test.sh'), ['--lanes', '2', `--${list}`], { cwd: tree, env: { PAGE_TEST_SHOTS: shots } });
      fs.rmSync(shots, { recursive: true, force: true });
      if (r.code !== 0) return { failed: `exit ${r.code}: ${tail(r.out)}` };
      let work = 0;
      let waited = 0;
      for (const m of r.out.matchAll(/^pass\s+\S+\s+\d+\/\d+\s+([\d.]+) s\s+(?:parallel|alone)(.*)$/gm)) {
        work += Number(m[1]);
        waited += Number(m[2].match(/waited ([\d.]+) s for its slot/)?.[1] || 0);
      }
      return { work, waited, wall: r.secs };
    },
  },
  'go-test': {
    arg: 'PKG',
    what: 'one Go package\'s tests through tools/go.sh (test -count=1): the whole, go\'s own time for the tests, and the rest (build, link, docker)',
    metrics: { total: 'tools/go.sh test, start to end', tests: 'the time go gives for the tests', build: 'the total less the tests: build, link and docker' },
    once: async (tree, pkg) => {
      // In the agent role, as land.sh's gate: never in the backend the
      // owner's own sessions run in.
      const r = await run(path.join(tree, 'tools', 'go.sh'), ['test', '-count=1', pkg], { cwd: tree, env: { SLK_ROLE: 'agent' } });
      const ok = [...r.out.matchAll(/^ok\s+\S+\s+([\d.]+)s/gm)];
      if (r.code !== 0 || !ok.length) return { failed: `exit ${r.code}: ${tail(r.out)}` };
      const tests = ok.reduce((k, m) => k + Number(m[1]), 0);
      return { total: r.secs, tests, build: r.secs - tests };
    },
  },
  gate: {
    arg: '',
    what: `the landing gates' timings land.sh kept (slk-land/timings.tsv in the git dir): each step's and check's median over the last --runs gates; runs nothing`,
  },
  'quiet-loss': {
    arg: '',
    what: "the last 24 hours' page check logs of tools/page-test.sh (page-test-run-* in the temp folder): the seconds checks waited for a slot while a quiet one was held, by the check that held it; runs nothing",
  },
};

// ---------- the numbers ----------
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const r1 = (x) => (Math.abs(x) >= 100 ? Math.round(x) : Math.round(x * 10) / 10);
const r2 = (x) => Math.round(x * 100) / 100;
const spread = (xs) => `${r2(median(xs))} (${r2(Math.min(...xs))} to ${r2(Math.max(...xs))})`;
// judge says whether head differs from base, by the rule above.
function judge(base, now) {
  const mb = median(base);
  const mh = median(now);
  const share = mb ? (mh - mb) / mb : 0;
  const by = `${r2(Math.abs(mh - mb))} s (${r1(Math.abs(share) * 100)}%)`;
  if (base.length < MIN_RUNS || now.length < MIN_RUNS) return `too few runs to tell (${MIN_RUNS} a side at least)`;
  if (!mb) return `no difference I can tell: the base's median is 0, so there is no share of it to judge by`;
  if (Math.abs(share) >= MIN_SHARE && Math.max(...now) < Math.min(...base)) return `head FASTER by ${by}: every head run beat every base run`;
  if (Math.abs(share) >= MIN_SHARE && Math.min(...now) > Math.max(...base)) return `head SLOWER by ${by}: every base run beat every head run`;
  return 'no difference I can tell';
}

function table(measure, sides) {
  const [a, b] = sides;
  for (const [metric, about] of Object.entries(MEASURES[measure].metrics)) {
    const xs = (side) => side.runs.map((x) => x[metric]);
    say(`  ${metric}: ${about}; seconds, lower is better`);
    if (!b) {
      say(`    ${a.label}  ${spread(xs(a))}`);
      continue;
    }
    say(`    ${a.label}  ${spread(xs(a))}`);
    say(`    ${b.label}  ${spread(xs(b))}`);
    say(`    ${judge(xs(a), xs(b))}`);
  }
  for (const side of sides) {
    const idle = side.runs.map((x) => x.idle);
    const busy = idle.filter((x) => x < MIN_IDLE).length;
    say(`  CPU idle, ${side.label}: ${Math.min(...idle)}% to ${Math.max(...idle)}% (its share over each run, ${os.cpus().length} cores)${busy ? `; ${busy} of its runs had the CPU under ${MIN_IDLE}% idle: DO NOT TRUST THEM` : ''}`);
  }
}

// ---------- the command line ----------
const [date, ...argv] = process.argv.slice(2);
const usage = `usage: tools/perf.sh MEASURE [ARG] [--base REF] [--runs N] [--heavy] | --list | --compare OLD.json NEW.json`;
if (!date || !argv.length) die(usage);

if (argv[0] === '--list') {
  for (const [name, m] of Object.entries(MEASURES)) say(`${`${name} ${m.arg}`.trim().padEnd(22)} ${m.what}${m.heavy ? ' (heavy: asks for --heavy)' : ''}`);
  process.exit(0);
}

if (argv[0] === '--compare') {
  const [oldF, newF] = argv.slice(1).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  if (!oldF || !newF) die(usage);
  if (oldF.measure !== newF.measure || oldF.arg !== newF.arg) die(`${oldF.measure} ${oldF.arg} and ${newF.measure} ${newF.arg} are not the same measure`);
  const side = (f, label) => ({ label: `${label} ${f.head.ref} ${f.date}`, runs: f.head.runs });
  say(`perf: ${oldF.measure} ${oldF.arg}, the head runs of two kept results`);
  table(oldF.measure, [side(oldF, 'older'), side(newF, 'newer')]);
  process.exit(0);
}

const measure = argv[0];
const m = MEASURES[measure];
if (!m) die(`no measure ${measure}: tools/perf.sh --list names them`);
let arg = '';
let base = '';
let runs = 5;
let heavy = false;
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--base') base = argv[++i] || die('--base needs a ref');
  else if (a === '--runs') runs = Number(argv[++i]);
  else if (a === '--heavy') heavy = true;
  else if (a === '--' && measure === 'command') {
    arg = argv.slice(i + 1).join(' ');
    break;
  } else if (!a.startsWith('-') && !arg && measure !== 'command') arg = a;
  else die(`unknown argument ${a}\n${usage}`);
}
if (!(runs >= 1)) die('--runs needs a number, 1 or more');
if (m.arg && !arg) die(`${measure} needs ${m.arg}\n${usage}`);

if (measure === 'gate') {
  if (!fs.existsSync(TIMINGS)) die(`no gate timings yet (${TIMINGS}): land.sh writes them`);
  const lines = fs.readFileSync(TIMINGS, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t'));
  // A gate's lines end with its own line: the last --runs gates.
  const ends = lines.map((l, i) => (l[2] === 'gate' ? i : -1)).filter((i) => i >= 0).slice(-runs);
  const from = ends.length > 0 ? (lines.slice(0, ends[0]).findLastIndex((l) => l[2] === 'gate') + 1) : 0;
  const kept = lines.slice(from, (ends.at(-1) ?? -1) + 1);
  const by = new Map();
  for (const [, , what, name, secs, waited] of kept) {
    const k = `${what}\t${name}`;
    if (!by.has(k)) by.set(k, { what, name, ran: [], waited: [] });
    by.get(k).ran.push(Number(secs));
    if (waited) by.get(k).waited.push(Number(waited));
  }
  say(`perf: gate, the last ${ends.length} gates (${TIMINGS}); seconds, lower is better: median (least to most) of the times each ran`);
  const rows = [...by.values()];
  for (const what of ['gate', 'step', 'suite']) for (const r of rows.filter((x) => x.what === what)) say(`  ${what.padEnd(5)} ${spread(r.ran).padEnd(26)} ${r.name}`);
  const checks = rows.filter((x) => x.what === 'check').sort((p, q) => median(q.ran) - median(p.ran));
  say(`  the ${Math.min(15, checks.length)} slowest of ${checks.length} page checks, ran (waited for a slot):`);
  for (const r of checks.slice(0, 15)) say(`  check ${spread(r.ran).padEnd(26)} ${r.name} (waited ${r.waited.length ? spread(r.waited) : '-'})`);
  process.exit(0);
}
if (measure === 'quiet-loss') {
  // Each log is made as its check starts, says how long it waited for a
  // slot and whether a quiet one, and for how long that keeps the others
  // out (with no number, for as long as it runs), and is last written as
  // it ends. Checks
  // run without the runner (node NAME.mjs, the behaviour tests) leave no
  // log here, so the waits are a floor.
  const since = Date.now() - 24 * 3600_000;
  const runs = [];
  for (const d of fs.readdirSync(os.tmpdir()).filter((d) => d.startsWith('page-test-run-'))) {
    const dir = path.join(os.tmpdir(), d);
    if (fs.statSync(dir).mtimeMs < since) continue;
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.log'))) {
      const st = fs.statSync(path.join(dir, f));
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      const slot = text.match(/^INFO slot: waited ([\d.]+) s for a (quiet )?slot/m);
      if (st.birthtimeMs < since || !slot) continue;
      const took = st.birthtimeMs + Number(slot[1]) * 1000;
      const keepsOut = Number(text.match(/^INFO slot: keeps the others out for ([\d.]+) s$/m)?.[1] ?? Infinity) * 1000;
      runs.push({ name: f.replace(/(\.alone)?(\.quiet)?\.log$/, ''), quiet: !!slot[2], waited: [st.birthtimeMs, took], held: [took, Math.min(st.mtimeMs, took + keepsOut)] });
    }
  }
  // behind is the seconds the others waited inside [a, b].
  const behind = ([a, b]) => runs.filter((r) => !r.quiet).reduce((k, r) => k + Math.max(0, Math.min(b, r.waited[1]) - Math.max(a, r.waited[0])) / 1000, 0);
  const by = new Map();
  for (const r of runs.filter((x) => x.quiet)) {
    const t = by.get(r.name) || { n: 0, held: 0, behind: 0 };
    by.set(r.name, { n: t.n + 1, held: t.held + (r.held[1] - r.held[0]) / 1000, behind: t.behind + behind(r.held) });
  }
  // The total counts once a wait behind two quiet slots held at once.
  const spans = [];
  for (const [a, b] of runs.filter((x) => x.quiet).map((x) => x.held).sort((p, q) => p[0] - q[0])) {
    if (spans.length && a <= spans.at(-1)[1]) spans.at(-1)[1] = Math.max(spans.at(-1)[1], b);
    else spans.push([a, b]);
  }
  const rows = [...by].sort((p, q) => q[1].behind - p[1].behind);
  say(`perf: quiet-loss, the last 24 hours: ${runs.length} page checks' logs; seconds checks waited for a slot while a quiet one kept them out: ${Math.round(spans.reduce((k, x) => k + behind(x), 0))}`);
  for (const [name, t] of rows) say(`  ${String(Math.round(t.behind)).padStart(7)} s waited behind ${name} (${t.n} quiet runs, ${Math.round(t.held)} s keeping others out)`);
  process.exit(0);
}
if (m.heavy && !heavy) die(`${measure} is heavy (a list takes from minutes to an hour a run): ask for it with --heavy`);

const room = spawnSync('sh', [path.join(tools, 'machine-has-room.sh')], { encoding: 'utf8' });
if (room.status !== 0) die(`${(room.stdout + room.stderr).trim()}: numbers taken now would not be trusted. Run again when it has room. (Only the start is refused: a run in which the CPU was under ${MIN_IDLE}% idle still runs, and is marked.)`);
// cpu is the CPU's idle and whole time, over every core, so far.
const cpu = () => os.cpus().reduce((a, { times: t }) => ({ idle: a.idle + t.idle, all: a.all + t.user + t.nice + t.sys + t.idle + t.irq }), { idle: 0, all: 0 });

const short = (ref) => git('rev-parse', '--short', ref);
const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';
const sides = [];
let baseTree = '';
const cleanup = () => {
  if (!baseTree) return;
  try {
    execFileSync('git', ['-C', head, 'worktree', 'remove', '--force', baseTree], { stdio: 'ignore' });
  } catch {}
  baseTree = '';
};
// The base's worktree goes however this ends: a signal, a failed run, a
// throw.
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));
if (base) {
  let sha;
  try {
    sha = git('rev-parse', '--verify', '-q', `${base}^{commit}`);
  } catch {
    die(`no commit ${base}`);
  }
  // Under the main checkout's .claude/worktrees, as every worktree is:
  // tools/go.sh runs go there in the shared backend.
  baseTree = path.join(path.dirname(common), '.claude', 'worktrees', `perf-base-${sha.slice(0, 9)}-${process.pid}`);
  execFileSync('git', ['-C', head, 'worktree', 'add', '-q', '--detach', baseTree, sha], { stdio: 'ignore' });
  sides.push({ label: `base ${base} (${short(sha)})`, ref: base, sha, tree: baseTree, runs: [] });
}
const headSha = git('rev-parse', 'HEAD');
sides.push({ label: `head ${short(headSha)}${dirty ? ' with changes not committed' : ''}`, ref: 'HEAD', sha: headSha, dirty, tree: head, runs: [] });

const lanes = m.lanes ?? 2;
say(`perf: ${measure} ${arg} on ${sides.map((s) => s.label).join(' and ')}, ${runs} run${runs > 1 ? 's' : ''} each, ${lanes === 1 || sides.length === 1 ? 'one at a time' : 'side by side'}`);
let failed = '';
try {
  for (let i = 0; i < runs && !failed; i++) {
    const once = async (side) => {
      const at = cpu();
      const r = await m.once(side.tree, arg);
      const to = cpu();
      if (r.failed) failed = `${side.label}, run ${i + 1}: ${r.failed}`;
      else side.runs.push({ ...r, idle: Math.round((100 * (to.idle - at.idle)) / (to.all - at.all)) });
    };
    if (lanes === 1) for (const side of sides) await once(side);
    else await Promise.all(sides.map(once));
  }
} finally {
  cleanup();
}
if (failed) die(`a run failed, so nothing is judged: ${failed}`, 1);

table(measure, sides);
fs.mkdirSync(KEPT, { recursive: true });
const kept = path.join(KEPT, `${[measure, arg.replace(/[^\w.-]+/g, '_').slice(0, 60)].filter(Boolean).join('-')}-${date}-${short(headSha)}.json`);
const sideOut = (s) => ({ ref: s.ref, sha: s.sha, ...(s.dirty !== undefined && { dirty: s.dirty }), runs: s.runs });
fs.writeFileSync(kept, JSON.stringify({ measure, arg, date, cores: os.cpus().length, ...(base && { base: sideOut(sides[0]) }), head: sideOut(sides.at(-1)) }, null, 1) + '\n');
say(`kept: ${kept} (tools/perf.sh --compare it with a later one)`);
