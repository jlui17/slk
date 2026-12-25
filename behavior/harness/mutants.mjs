// node behavior/harness/mutants.mjs <go image> <lanes> <area> [<mutant>]:
// sees each test of an area fail, for tools/behavior-test.sh --mutants.
//
// A test that has never failed proves nothing. A mutant is one break,
// made on purpose, and the tests that must fail under it, each with the
// words its failure must say. One file a mutant, under
// behavior/mutants/<area>/:
//
//   <name>.mutant        a change to slk's source
//       breaks: slk redials without closing its socket
//       kills: slack-wire/socket-closed-before-redial | 2 sockets open
//       file: internal/slack/connection_fork.go
//       --- find
//       <lines of the file, as they are>
//       --- replace
//       <what stands there instead>
//     The lines to find are compared without the space at either end of
//     each, and must be in the file once. file: is a Go file under cmd/
//     or internal/, or one of the claude host's two files
//     (mutant-file.mjs, HOST_FILES), which nothing builds.
//
//   <name>.mutant.mjs    a break of the fake Slack
//       export const breaks = 'Slack keeps every event off the socket';
//       export const kills = { '<area>/<entry-id>': 'words of the failure' };
//       export default (slack) => slack.adjust('event', () => null);
//     slack has answer, adjust and http (fake-slack/remote.mjs).
//
// The run: the area's tests as slk is, which must all pass; then each
// mutant. A change to the source is made in a copy of the source inside
// the run's build container, never in the checkout, and built there, in
// a container with no network that shares the repo's go caches and
// mounts nothing else, one build at a time;
// the tests a mutant names then run on that binary. A change to the
// claude host builds nothing: the tests it names run with
// SLK_BEHAVIOR_HOST_BREAK naming the mutant, and each world of theirs
// with a claude host copies the changed file into its slk container in
// place of the checkout's (world.mjs). It fails unless
// every named test fails saying its words, and when a test of the area
// is named by no mutant. With <mutant> it runs that one alone. A test
// that asks for a clock (clock.mjs) runs on a slk built with one: the
// run's, and under a mutant that changes slk's source, one built with
// the mutant's change. The tests
// of a slow file (declared.mjs, slow) are no part of the run.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { asksForClock, build as buildClock, clockBuild, overlayOf, READ } from './clock.mjs';
import { declared, repo, slow } from './declared.mjs';
import { docker, endClients, Ledger } from './docker.mjs';
import { change, HOST_FILES, parseMutant } from './mutant-file.mjs';
import { interrupted, readResults, runTests } from './run-tests.mjs';

export { change, parseMutant };

// The same flags as the runner's own build of slk.
const BUILD_FLAGS = ['-ldflags=-s -w', '-trimpath'];
// What a build reads: the source the runner's fingerprint covers.
const SOURCE = ['cmd', 'internal', 'go.mod', 'go.sum'];

// buildContainer is the docker command that starts a run's build
// container: no network, no capability and no way to gain one, and the
// two go caches, which the owner's own builds share, as its only mounts.
// A build of slk peaked at 0.7 GB and 52 processes there (2026-12-22);
// the limits are for a mutant that makes the compiler run away.
export const buildContainer = (name, run, goImage) => [
  'run', '-d', '--init', '--name', name, '--label', `slk.behavior=${run}`, '--network', 'none', '-w', '/src',
  '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '4g', '--pids-limit', '1024',
  '-v', 'slk-gomodcache:/go/pkg/mod', '-v', 'slk-gobuildcache:/root/.cache/go-build',
  '-e', 'GOFLAGS=-buildvcs=false', '-e', 'GOPROXY=off', goImage, 'sleep', 'infinity',
];

// loadMutants reads an area's mutants: [{ name, file, breaks, kills,
// source: { file, find, replace } | fake: true }], each with error when
// it cannot be read.
export async function loadMutants(area) {
  const dir = path.join(repo, 'behavior/mutants', area);
  const out = [];
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    const file = path.join('behavior/mutants', area, f);
    const m = { name: f.replace(/\.mutant(\.mjs)?$/, ''), file, kills: {} };
    try {
      if (f.endsWith('.mutant.mjs')) {
        const loaded = await import(path.join(repo, file));
        Object.assign(m, { breaks: loaded.breaks, kills: loaded.kills || {}, fake: true });
        if (typeof loaded.default !== 'function') throw new Error('its default export is not a function of the fake Slack');
      } else if (f.endsWith('.mutant')) {
        const parsed = parseMutant(fs.readFileSync(path.join(repo, file), 'utf8'));
        Object.assign(m, { breaks: parsed.breaks, kills: parsed.kills, source: { file: parsed.file, find: parsed.find, replace: parsed.replace } });
      } else continue;
      if (!m.breaks) throw new Error('it does not say what it breaks');
      if (!Object.keys(m.kills).length) throw new Error('it names no test it kills');
      for (const [id, words] of Object.entries(m.kills)) if (!words) throw new Error(`it does not say what ${id}'s failure must say`);
    } catch (e) {
      m.error = e.message;
    }
    out.push(m);
  }
  return out;
}

// builtAs is what a mutant of slk's source is built as, in the run's
// folder of mutants, and named to its tests by: the slk, and the slk
// with a clock, whose name no mutant can have (a mutant's holds no dot),
// so two mutants never share a file. The clock's is named whether it
// was built or not: a clock world under a mutant is told that no clock
// binary was built before it runs the run's own, unbroken one.
export const builtAs = (binaries, name) => ({ SLK_BEHAVIOR_BIN: path.join(binaries, name), SLK_BEHAVIOR_CLOCK_BIN: path.join(binaries, `${name}.clock`) });

// judged is the tests a mutants run runs and judges, of an area's
// declared ones: those that are tested and not in a slow file.
export const judged = (tests) => tests.filter((d) => d.todo === undefined && !slow(d.file));

// killsFault is what is wrong with the tests a mutant names, of an
// area's declared ones, or nothing.
export function killsFault(kills, tests, area) {
  const unknown = Object.keys(kills).filter((id) => !judged(tests).some((d) => d.id === id));
  const slowOnes = unknown.filter((id) => tests.some((d) => d.id === id && d.todo === undefined && slow(d.file)));
  if (slowOnes.length) return `it names ${slowOnes.join(', ')}, ${slowOnes.length > 1 ? 'tests' : 'a test'} of a slow file, which a mutants run leaves out: nothing would run it`;
  if (unknown.length) return `it names ${unknown.join(', ')}, which ${unknown.length > 1 ? 'are no tests' : 'is no test'} of ${area}`;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [goImage, lanes, area, only] = process.argv.slice(2);
  const runDir = process.env.SLK_BEHAVIOR_RUN_DIR;
  const say = (line) => console.log(line);
  const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(1)} s`;
  let failed = 0;
  const fail = (line) => {
    failed++;
    say(line);
  };

  const all = declared(area);
  const tests = judged(all);
  let mutants = await loadMutants(area);
  if (only) {
    mutants = mutants.filter((m) => m.name === only);
    if (!mutants.length) {
      console.error(`behavior-test: no mutant behavior/mutants/${area}/${only}.mutant or ${only}.mutant.mjs`);
      process.exit(2);
    }
  }
  if (!tests.length) {
    console.error(`behavior-test: the area ${area} has no test`);
    process.exit(2);
  }
  const fileOf = new Map(tests.map((d) => [d.id, d.file]));
  for (const m of mutants) {
    if (m.error) continue;
    const fault = killsFault(m.kills, all, area);
    if (fault) m.error = fault;
  }
  say(`mutants of ${area}: ${tests.length} tests, ${mutants.length} mutants`);
  const leftOut = all.filter((d) => d.todo === undefined && slow(d.file));
  if (leftOut.length) say(`${leftOut.length} test${leftOut.length > 1 ? 's' : ''} of slow files left out, which a mutants run never runs: ${leftOut.map((d) => d.id).join(', ')}`);

  // What this run makes in docker: one build container at a time.
  const run = crypto.randomBytes(4).toString('hex');
  const ledger = new Ledger(path.join(runDir, `${run}.ledger`), run);
  const container = `slk-behavior-${run}-build`;
  process.on('exit', () => {
    endClients();
    ledger.removeAll({ settled: !interrupted() });
  });
  const done = () => {
    if (interrupted()) process.exit(interrupted());
  };
  // An interrupt reaches the docker client the run waits on too, and
  // that client's failure is the interrupt's, not the run's: the run
  // ends with the interrupt's status, whichever docker call it was in.
  process.on('uncaughtException', (e) => {
    done();
    console.error(e);
    process.exit(1);
  });

  // The tests that ask for a clock run on the run's slk with one, as slk
  // is and under a mutant that builds nothing. Where none can be built
  // (clock.mjs, build) those tests fail as slk is, saying why.
  const asks = (file) => asksForClock(fs.readFileSync(path.join(repo, file), 'utf8'));
  const clock = tests.some((d) => asks(d.file)) && buildClock(goImage, runDir);

  // 1. As slk is, every test of the area passes.
  if (!only) {
    const started = Date.now();
    const results = path.join(runDir, 'mutants-unbroken.jsonl');
    await runTests({ lanes, files: [...new Set(tests.map((d) => d.file))], results });
    done();
    const got = readResults(results);
    const bad = tests.filter((d) => !got.some((r) => r.name.startsWith(`${d.id}: `) && r.ok));
    for (const d of bad) {
      const r = got.find((x) => x.name.startsWith(`${d.id}: `));
      fail(`FAILS AS SLK IS  ${d.id}${r ? `\n${indent(r.message)}` : ': it did not run'}`);
    }
    for (const r of got.filter((x) => !x.ok && !tests.some((d) => x.name.startsWith(`${d.id}: `)))) fail(`FAILS AS SLK IS  ${r.name}\n${indent(r.message)}`);
    say(`as slk is: ${tests.length - bad.length} of ${tests.length} tests pass (${seconds(started)})`);
    if (failed) {
      say('nothing was broken: the area\'s tests must pass first');
      process.exit(1);
    }
  }

  // 2. Each mutant: built when it changes slk's source, then its tests.
  // The copy of the source is in the build container's own files, and is
  // changed and built there: a file rewritten on the Mac is read in a
  // container at its old size or with its old bytes for a while (7 of 15
  // rewrites, measured on OrbStack), so a mounted copy built the last
  // mutant's change, or half a file. Each binary is copied out to the
  // run's folder.
  const binaries = path.join(runDir, 'mutants-built');
  const inBuild = (args, opts = {}) => docker(['exec', ...(opts.input !== undefined ? ['-i'] : []), container, ...args], opts);
  // What a clock build reads, written into the build container once.
  let overlaid = false;
  const overlay = async () => {
    for (const [file, text] of Object.entries(overlayOf((await inBuild(READ)).stdout, '/clock'))) await inBuild(['sh', '-c', 'mkdir -p /clock && cat >"$1"', 'sh', `/clock/${file}`], { input: text });
    overlaid = true;
  };
  let copied = false;
  const copySource = async () => {
    fs.mkdirSync(binaries, { recursive: true });
    ledger.record('container', container);
    await docker(buildContainer(container, run, goImage));
    const source = execFileSync('tar', ['-C', repo, '-cf', '-', ...SOURCE], { maxBuffer: 512 * 1024 * 1024, env: { ...process.env, COPYFILE_DISABLE: '1' } });
    await inBuild(['sh', '-c', 'mkdir -p /out && tar -C /src --no-same-owner -xf -'], { input: source });
  };
  const judging = [];
  const judge = async (m, env, built) => {
    const started = Date.now();
    const ids = Object.keys(m.kills);
    const results = path.join(runDir, `mutant-${m.name}.jsonl`);
    await runTests({ lanes, files: [...new Set(ids.map((id) => fileOf.get(id)))], only: ids, env, results });
    const got = readResults(results);
    for (const id of ids) {
      const r = got.find((x) => x.name.startsWith(`${id}: `) && !x.skip);
      const line = `${m.name} (${m.breaks}) -> ${id}`;
      if (!r) fail(`DID NOT RUN    ${line}`);
      else if (r.ok) fail(`SURVIVED       ${line}: the test passes with this broken`);
      else if (!r.message.includes(m.kills[id])) fail(`WRONG REASON   ${line}: it failed without saying "${m.kills[id]}". It said:\n${indent(r.message.split('\n').slice(0, 12).join('\n'))}`);
      else say(`KILLED         ${line} ("${m.kills[id]}"; ${built ? `built in ${built}, ` : ''}ran in ${seconds(started)})`);
    }
  };
  for (const m of mutants) {
    done();
    if (m.error) {
      fail(`UNREADABLE     ${m.file}: ${m.error}`);
      continue;
    }
    if (m.fake) {
      judging.push(judge(m, { SLK_BEHAVIOR_BREAK: m.file }));
      continue;
    }
    const target = path.join(repo, m.source.file);
    const original = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : undefined;
    let changed;
    try {
      if (original === undefined) throw new Error(`the checkout has no file ${m.source.file}`);
      changed = change(original, m.source.find, m.source.replace);
    } catch (e) {
      fail(`DOES NOT APPLY ${m.file}: ${e.message}`);
      continue;
    }
    if (HOST_FILES.includes(m.source.file)) {
      judging.push(judge(m, { SLK_BEHAVIOR_HOST_BREAK: m.file }));
      continue;
    }
    if (!copied) {
      await copySource();
      copied = true;
      done();
    }
    const started = Date.now();
    const put = (text) => inBuild(['sh', '-c', 'cat >"$1"', 'sh', `/src/${m.source.file}`], { input: text });
    await put(changed);
    let built = await inBuild(['go', 'build', ...BUILD_FLAGS, '-o', `/out/${m.name}`, './cmd/slk'], { allowFail: true, timeout: 600_000 });
    // And with a clock, for the tests it names that ask for one.
    const withClock = clock && built.code === 0 && Object.keys(m.kills).some((id) => asks(fileOf.get(id)));
    if (withClock) {
      if (!overlaid) await overlay();
      built = await inBuild(clockBuild('/clock', `/out/${m.name}.clock`), { allowFail: true, timeout: 600_000 });
    }
    await put(original);
    done();
    if (built.code !== 0) {
      fail(`DOES NOT BUILD ${m.file}:\n${indent(built.stderr.trim().split('\n').slice(0, 15).join('\n'))}`);
      continue;
    }
    const env = builtAs(binaries, m.name);
    await docker(['cp', `${container}:/out/${m.name}`, env.SLK_BEHAVIOR_BIN]);
    if (withClock) await docker(['cp', `${container}:/out/${m.name}.clock`, env.SLK_BEHAVIOR_CLOCK_BIN]);
    judging.push(judge(m, env, seconds(started)));
  }
  await Promise.all(judging);
  done();

  // 3. Every test of the area is named by a mutant.
  if (!only) {
    const killed = new Set(mutants.flatMap((m) => Object.keys(m.kills)));
    for (const d of tests) if (!killed.has(d.id)) fail(`NO MUTANT      ${d.id}: no mutant of ${area} names it, so it has never been seen to fail`);
  }
  say(failed ? `mutants of ${area}: ${failed} not as they must be` : `mutants of ${area}: every test was seen to fail, each saying its words`);
  process.exit(failed ? 1 : 0);
}

function indent(text) {
  return text.split('\n').map((l) => `    ${l}`).join('\n');
}
