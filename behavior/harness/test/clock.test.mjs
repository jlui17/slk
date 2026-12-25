// The clock a test can move on (clock.mjs): what a clock world runs and
// what every other world runs, what a move does to the real slk, what
// forward takes, and what the build refuses.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { asksForClock, CLOCK_FOLDER, CLOCK_VARIABLE, clockBinary, EDITS, MOST_AHEAD, namesTheClock, onlyLinuxArm64, patched, whyNoClock } from '../clock.mjs';
import { repo } from '../declared.mjs';
import { docker, RUNNER } from '../docker.mjs';
import { builtAs } from '../mutants.mjs';
import { findings, testFileFindings } from '../static-check.mjs';
import { world } from '../world.mjs';

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const real = (ms) => new Promise((r) => setTimeout(r, ms));
// What an slk container runs as slk, and what it is told of a clock.
const runs = async (w) => ({
  binary: (await w.exec(['sha256sum', '/slk/slk'])).stdout.split(' ')[0],
  variable: (await w.exec(['sh', '-c', `printf %s "$${CLOCK_VARIABLE}"`])).stdout,
  folder: (await w.exec(['test', '-d', CLOCK_FOLDER], { allowFail: true })).code === 0,
});

test('a world without clock: true runs the slk the runner built, is told of no clock, and has none to move', async (t) => {
  const w = await world(t);
  assert.deepEqual(await runs(w), { binary: sha(process.env.SLK_BEHAVIOR_BIN), variable: '', folder: false });
  await assert.rejects(w.clock.forward(1000), /^Error: this world has no clock to move: world\(t, \{ clock: true \}\) starts a slk built with one$/);
  await assert.rejects(world(t, { clock: 'yes' }), /^Error: clock is true, for a slk built with a clock a test can move on, or left out, not "yes"$/);
});

// On a docker host that is not linux/arm64 the run built no slk with a
// clock and wrote down why: the rows that need one say so and run nothing.
const noClock = whyNoClock(process.env.SLK_BEHAVIOR_RUN_DIR || '');

test('a clock world runs the run\'s clock binary; a socket silent for 60 s of its clock is ended and dialed again, and not before; a slk started later starts where the clock is; forward takes a whole number of milliseconds and nothing else', async (t) => {
  if (noClock) return t.skip(noClock);
  const w = await world(t, { clock: true });
  const binary = clockBinary(process.env.SLK_BEHAVIOR_RUN_DIR);
  assert.deepEqual(await runs(w), { binary: sha(binary), variable: CLOCK_FOLDER, folder: true });
  assert.notEqual(sha(binary), sha(process.env.SLK_BEHAVIOR_BIN), 'the clock binary is another than the runner\'s slk');

  const tui = await w.terminal();
  await tui.until((s) => s.includes('Connected'), 'the status bar saying Connected');
  const sockets = () => w.slack.requests.filter((r) => r.method === 'socket').length;
  assert.equal(sockets(), 1);
  // Slack falls silent: no pong, no event. slk gives a socket up after
  // 60 s without a frame (internal/slack/keepalive_fork.go).
  await w.slack.adjust('pong', () => null);
  const started = Date.now();
  await real(2000);
  assert.deepEqual(await w.clock.forward(40_000), { ahead: 40_000, slks: 1 });
  await real(3000);
  assert.equal(sockets(), 1, 'no second socket at 45 s of silence');
  assert.deepEqual(await w.clock.forward(25_000), { ahead: 65_000, slks: 1 });
  await w.slack.until(() => sockets() === 2, 'a second socket, after 60 s of silence by slk\'s clock');
  assert.ok(Date.now() - started < 30_000, `in ${Date.now() - started} ms of real time, not a minute`);

  // A slk started now starts 65 s ahead: a move by nothing finds both
  // where the world's clock is.
  const second = await w.terminal();
  await second.until((s) => s.includes('Connected'), 'the second terminal Connected');
  assert.deepEqual(await w.clock.forward(0), { ahead: 65_000, slks: 2 });
  // One that ended is moved no more.
  await second.stop();
  assert.deepEqual(await w.clock.forward(1000), { ahead: 66_000, slks: 1 });

  for (const ms of [-1, 1.5, NaN, Infinity, '60', '60\n', '', null, undefined, [60], { ms: 60 }, true]) {
    await assert.rejects(w.clock.forward(ms), /^Error: forward takes a whole number of milliseconds, zero or more, and .* is not one: no clock was moved$/s, String(ms));
  }
  await assert.rejects(w.clock.forward(MOST_AHEAD), /^Error: the clock would be \d+(\.\d+)? hours ahead, and 36 is the most: /);
  assert.deepEqual(await w.clock.forward(0), { ahead: 66_000, slks: 1 }, 'none of those moved a clock');
  // The socket's folder is the container's own: no mount of the world.
  const [container] = JSON.parse((await docker(['inspect', w.container])).stdout);
  assert.ok(!container.Mounts.some((m) => CLOCK_FOLDER.startsWith(m.Destination)), 'the folder is under no mount');
});

test('slk\'s wall clock moves with its timers: the page server\'s Date is ahead of the real time by what was moved', async (t) => {
  if (noClock) return t.skip(noClock);
  const w = await world(t, { clock: true });
  const app = await w.gui();
  // What slk's own time.Now says (Go's http server stamps each answer),
  // against this Mac's clock; the stamp is in whole seconds.
  const ahead = async () => Date.parse((await app.http({ path: '/' })).headers.date) - Date.now();
  const near = (ms, want) => Math.abs(ms - want) < 5000;
  const before = await ahead();
  assert.ok(near(before, 0), `before any move slk's wall clock is the real one (${before} ms ahead)`);
  assert.deepEqual(await w.clock.forward(7_200_000), { ahead: 7_200_000, slks: 1 });
  const after = await ahead();
  assert.ok(near(after, 7_200_000), `two hours on, slk's wall clock is two hours ahead (${after} ms ahead)`);
});

test('a forward that finds a running slk which does not listen for the clock throws, naming it; with no slk running it moves none and says so', async (t) => {
  if (noClock) return t.skip(noClock);
  const w = await world(t, { clock: true });
  assert.deepEqual(await w.clock.forward(1000), { ahead: 1000, slks: 0 });
  // A slk started with the variable emptied carries the listener asleep.
  const deaf = await w.terminal({ env: { [CLOCK_VARIABLE]: '' } });
  await deaf.until((s) => s.includes('Connected'), 'the status bar saying Connected');
  await assert.rejects(w.clock.forward(1000), (e) => /^1 slk process in slk-behavior-[0-9a-f]+-slk does not listen for the clock \(pid \d+\): it was started without SLK_BEHAVIOR_CLOCK naming the world's folder, or built without the listener\. 0 slk processes were moved, 2000 ms ahead$/.test(e.message), 'the forward names the slk that does not listen');
  const hears = await w.terminal();
  await hears.until((s) => s.includes('Connected'), 'the second terminal Connected');
  await assert.rejects(w.clock.forward(1000), /^Error: 1 slk process in .* does not listen for the clock \(pid \d+\): .* 1 slk process was moved, 3000 ms ahead$/);
  await deaf.stop();
  assert.deepEqual(await w.clock.forward(0), { ahead: 3000, slks: 1 });
});

test('a clock world that is told of a clock binary which is not there is refused: under a mutant it never runs the run\'s own, unbroken one', async (t) => {
  // A mutants run names each mutant's clock binary to its tests, built
  // or not, by a name no mutant can have.
  const one = builtAs('/run/mutants-built', 'silent');
  const other = builtAs('/run/mutants-built', 'silent-clock');
  assert.deepEqual(one, { SLK_BEHAVIOR_BIN: '/run/mutants-built/silent', SLK_BEHAVIOR_CLOCK_BIN: '/run/mutants-built/silent.clock' });
  assert.equal(new Set([...Object.values(one), ...Object.values(other)]).size, 4, 'four files for two mutants');
  assert.ok(!/^[a-z0-9-]+$/.test(path.basename(one.SLK_BEHAVIOR_CLOCK_BIN)), 'no mutant is named so (static-check.mjs: [a-z0-9-]+)');
  if (noClock) return;
  process.env.SLK_BEHAVIOR_CLOCK_BIN = path.join(process.env.SLK_BEHAVIOR_RUN_DIR, 'mutants-built/never-built.clock');
  t.after(() => delete process.env.SLK_BEHAVIOR_CLOCK_BIN);
  assert.ok(fs.existsSync(clockBinary(process.env.SLK_BEHAVIOR_RUN_DIR)), 'the run has its own clock binary');
  await assert.rejects(world(t, { clock: true }), /^Error: this run built no slk with a clock: tools\/behavior-test\.sh builds one when a test file of the run says clock: true in so many words, world\(t, \{ clock: true \}\)$/);
});

test('a test file asks for the clock in so many words, and one that moves a clock without asking is found', () => {
  assert.deepEqual(['const w = await world(t, { clock: true });', 'world(t, { slks: 2, clock:true })', 'world(t, { clock: wanted })', 'world(t, { clock: false })', 'await w.clock.forward(1000);'].map(asksForClock), [true, true, false, false, false]);
  const file = 'behavior/tests/slack-wire/x.test.mjs';
  const made = (body) => `import { behavior } from '../../harness/behavior.mjs';\nimport { world } from '../../harness/world.mjs';\nbehavior('slack-wire/a-b', 'it is so', async (t) => {\n${body}\n});\n`;
  assert.deepEqual(testFileFindings(file, made('  const w = await world(t, { clock: true });\n  await w.clock.forward(60_000);')), []);
  assert.deepEqual(testFileFindings(file, made('  const w = await world(t);\n  await w.clock.forward(60_000);')), [`${file} moves a clock (clock.forward) and does not say clock: true: world(t, { clock: true }) is what has the run build a slk with a clock`]);
});

test('a world asked for a clock by a test whose file does not say clock: true in so many words is refused, in every run, before anything is made', async (t) => {
  // Another spelling of the asking, and a file of the area that makes the
  // world for the test: the runner, which reads the test file's text,
  // built no slk with a clock for either, and a mutants run none either.
  const own = fs.realpathSync(fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR || os.tmpdir(), 'clock-asking-')));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  const file = path.join(own, 'x.test.mjs');
  const asked = (source) => {
    fs.writeFileSync(file, source);
    return world({ filePath: file }, { clock: true });
  };
  for (const source of ["const w = await world(t, { 'clock': true });", 'const w = await world(t, { clock : true });', 'const clock = true;\nconst w = await world(t, { clock });', "import { silentWorld } from './worlds.mjs';\nconst w = await silentWorld(t);"]) {
    await assert.rejects(asked(source), (e) => e.message === `${path.relative(repo, file)} asks its world for a clock and does not say clock: true in so many words: the run builds a slk with a clock for the test files that say it as world(t, { clock: true }) does`, source);
  }
  await assert.rejects(world({}, { clock: true }), /^Error: a test whose file is not known asks its world for a clock and does not say clock: true in so many words: /);
  assert.deepEqual(fs.readdirSync(own), ['x.test.mjs'], 'nothing was made');
});

test('the clock\'s variable is named under behavior/ and nowhere else in the checkout, so no script outside it builds or starts a slk with a clock', (t) => {
  assert.deepEqual(findings(), []);
  // A made checkout, so that nothing is planted in this one: a tracked
  // file and an untracked one outside behavior/ are found, one under
  // behavior/ and one git ignores are not.
  const made = fs.realpathSync(fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR || os.tmpdir(), 'clock-checkout-')));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const git = (...args) => spawnSync('git', ['-C', made, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { encoding: 'utf8' });
  for (const [file, text] of [['tools/tracked.sh', `${CLOCK_VARIABLE}=/tmp/clock bin/slk\n`], ['cmd/slk/untracked.go', `// ${CLOCK_VARIABLE}\n`], ['behavior/harness/clock.mjs', `'${CLOCK_VARIABLE}'\n`], ['ignored/notes.txt', `${CLOCK_VARIABLE}\n`], ['.gitignore', 'ignored/\n'], ['README.md', 'nothing of it\n']]) {
    fs.mkdirSync(path.dirname(path.join(made, file)), { recursive: true });
    fs.writeFileSync(path.join(made, file), text);
  }
  assert.deepEqual(namesTheClock(made), [`the checkout could not be searched for ${CLOCK_VARIABLE} outside behavior/, so nothing says that no file there names it: fatal: not a git repository (or any of the parent directories): .git`]);
  git('init', '-q');
  git('add', 'tools/tracked.sh', '.gitignore', 'README.md');
  git('commit', '-q', '-m', 'made');
  const names = (file) => `${file} names ${CLOCK_VARIABLE}: a slk with a clock is built and started by the behavior tests alone, and no file outside behavior/ names what it listens by`;
  assert.deepEqual(namesTheClock(made), [names('cmd/slk/untracked.go'), names('tools/tracked.sh')]);
  fs.rmSync(path.join(made, 'cmd'), { recursive: true });
  fs.rmSync(path.join(made, 'tools/tracked.sh'));
  assert.deepEqual(namesTheClock(made), []);
  // The listener is no Go file and sits under behavior/: no build of
  // slk reads it but the clock's.
  assert.deepEqual(fs.readdirSync(path.join(repo, 'behavior/harness/clock')), ['listener.go.txt']);
});

test('the runtime\'s two files are made by exact edits: one that does not match once fails, saying to make the patch again', () => {
  const nofake = '//go:build !faketime\n\npackage runtime\n\nimport "unsafe"\n\n//go:nosplit\nfunc nanotime() int64 {\n\treturn nanotime1()\n}\n';
  const made = patched('time_nofake.go', nofake, 'go1.26.5');
  assert.ok(made.includes('return nanotime1() + behaviorClock.Load()') && made.includes('"internal/runtime/atomic"') && made.includes('func behaviorClockTo(ns int64) int64 {'), made);
  const builtFor = '//go:build !faketime && !windows && !(linux && amd64) && !plan9\n';
  const stub = `${builtFor}func time_now() (sec int64, nsec int32, mono int64) {\n\tsec, nsec = walltime()\n\treturn sec, nsec, nanotime()\n}\n`;
  assert.ok(patched('timestub.go', stub, 'go1.26.5').includes('nanotime1() + ahead'));
  // Go moved: a line is gone, or is there twice.
  const fails = (file, source, times) => assert.throws(() => patched(file, source, 'go1.27.0'), (e) => e.message.startsWith(`Go's clock files changed, make the patch again: runtime/${file} of go1.27.0: the lines to find are in the file ${times} times, not once (`), `${file}, ${times} times`);
  fails('time_nofake.go', nofake.replace('return nanotime1()', 'return nanotime2()'), 0);
  fails('time_nofake.go', nofake.replace('import "unsafe"', 'import (\n\t"unsafe"\n)'), 0);
  fails('timestub.go', stub + stub, 2);
  fails('timestub.go', 'package runtime\n', 0);
  // Go builds the file for other platforms than it did: the wall clock
  // of linux/arm64 may be read elsewhere now.
  fails('timestub.go', stub.replace(builtFor, '//go:build !faketime && !windows && !(linux && (amd64 || arm64)) && !plan9\n'), 0);
  fails('time_nofake.go', nofake.replace('//go:build !faketime\n', ''), 0);
  assert.deepEqual(Object.keys(EDITS), ['time_nofake.go', 'timestub.go']);
});

test('no slk with a clock is built for another platform than linux/arm64, nor into a folder that is no run\'s own', async (t) => {
  onlyLinuxArm64('linux', 'arm64');
  for (const [system, arch] of [['linux', 'amd64'], ['darwin', 'arm64']]) {
    assert.throws(() => onlyLinuxArm64(system, arch), (e) => e.message.startsWith(`no slk with a clock is built for ${system}/${arch}: the clock is patched into the files Go's runtime reads its clock from on linux/arm64`));
  }
  // The build, with a docker that writes down each call and does nothing.
  const own = fs.realpathSync(fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR || os.tmpdir(), 'clock-test-')));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  fs.mkdirSync(path.join(own, 'bin'));
  fs.writeFileSync(path.join(own, 'bin/docker'), `#!/bin/sh\necho "$@" >>${JSON.stringify(path.join(own, 'docker-calls'))}\n`, { mode: 0o755 });
  const asks = path.join(own, 'asks.test.mjs');
  const asksNot = path.join(own, 'asks-not.test.mjs');
  fs.writeFileSync(asks, 'const w = await world(t, { clock: true });\n');
  fs.writeFileSync(asksNot, 'const w = await world(t);\n');
  const build = (runDir, ...files) => {
    const run = spawnSync(process.execPath, [path.join(repo, 'behavior/harness/clock.mjs'), 'build', 'no-image', ...files], { env: { PATH: `${path.join(own, 'bin')}:${process.env.PATH}`, HOME: process.env.HOME, ...(runDir ? { SLK_BEHAVIOR_RUN_DIR: runDir } : {}) }, encoding: 'utf8', timeout: 60_000 });
    return { status: run.status, said: run.stderr, docker: fs.existsSync(path.join(own, 'docker-calls')) };
  };
  // No file asks: nothing is built, wherever.
  assert.deepEqual(build(path.join(repo, 'bin'), asksNot), { status: 0, said: '', docker: false });
  // A folder that no runner made: the repo's bin, a folder of any kind, none.
  const noRun = path.join(own, 'not-a-run');
  fs.mkdirSync(noRun);
  for (const dir of [path.join(repo, 'bin'), noRun, undefined]) {
    assert.deepEqual(build(dir, asksNot, asks), { status: 1, said: `behavior-test: a slk with a clock is built into a run's own folder, which its runner made and names in SLK_BEHAVIOR_RUN_DIR, and nowhere else: ${dir || 'no folder'} is not one\n`, docker: false });
    assert.equal(fs.existsSync(clockBinary(dir || own)), false);
  }
  // A run's folder holds its runner's record: there the build starts.
  // This docker's Go image is for linux/amd64: no slk with a clock is
  // built, the run goes on, and the folder says why for the tests that
  // ask for one.
  fs.writeFileSync(path.join(noRun, RUNNER), `${process.pid} now\n`);
  fs.writeFileSync(path.join(own, 'bin/docker'), `#!/bin/sh\necho "$@" >>${JSON.stringify(path.join(own, 'docker-calls'))}\nprintf 'linux\\namd64\\n/usr/local/go\\ngo1.26.5\\n'\n`, { mode: 0o755 });
  const why = 'no slk with a clock is built for linux/amd64: the clock is patched into the files Go\'s runtime reads its clock from on linux/arm64, and on linux/amd64 Go reads the wall clock elsewhere (on linux/amd64, in assembly), where it would stay unmoved';
  assert.equal(whyNoClock(noRun), undefined);
  assert.deepEqual(build(noRun, asks), { status: 0, said: `behavior-test: ${why}. The 1 test file that asks for a clock fails saying so\n`, docker: true });
  assert.match(fs.readFileSync(path.join(own, 'docker-calls'), 'utf8'), /^run --rm --name slk-behavior-clock-read-\d+ --label slk\.behavior=build --network none no-image sh -c [^\n]*\n$/, 'one container, to read, and none to build');
  assert.equal(whyNoClock(noRun), why);
  assert.equal(fs.existsSync(clockBinary(noRun)), false);
  // A world of that run that is asked for a clock fails with the line.
  const runDir = process.env.SLK_BEHAVIOR_RUN_DIR;
  t.after(() => (runDir === undefined ? delete process.env.SLK_BEHAVIOR_RUN_DIR : (process.env.SLK_BEHAVIOR_RUN_DIR = runDir)));
  process.env.SLK_BEHAVIOR_RUN_DIR = noRun;
  await assert.rejects(world(t, { clock: true }), (e) => e.message === why);
  process.env.SLK_BEHAVIOR_RUN_DIR = runDir ?? '';
  // With a slk given to the run, the clock tests still run this checkout's.
  assert.ok(build(noRun, '--beside-a-given-slk', asks).said.startsWith('behavior-test: SLK_BEHAVIOR_BIN gives the slk that every other world runs: the 1 test file that asks for a clock runs this checkout\'s slk, built with one\n'));
  assert.deepEqual(build(noRun, '--beside-a-given-slk', asksNot), { status: 0, said: '', docker: true });
});
