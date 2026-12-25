// A world is everything one test runs the real slk in, all of it in
// docker: a network with no route out, and on it the fake Slack's
// container, which answers there to Slack's names, and slk's, which holds
// the slk binary, a fresh volume and nothing else of the owner's. No
// container has a way out, and none publishes a port.
//
//   const w = await world(t);          // made, checked by the doctor
//   const tui = await w.terminal();    // slk, the terminal app, in a pty
//   const app = await w.gui();         // slk gui, its way in, app.http(),
//                                      // app.stream()
//   const herdr = await w.herdr();     // a stand-in for herdr (herdr.mjs)
//   await w.slk(['gui', '--help']);    // one slk command: code, stdout, stderr
//   w.slack                            // the fake Slack and its record
//   w.workspace                        // what Slack holds, and post/react
//   w.workspaces                       // the same for each workspace
//   await w.read(file), w.write(file, text), w.cache(sql)   // the volume
//
// world(t, options):
//   workspace     the invented workspace's data (kiosk by default)
//   workspaces    in its place, the data of each workspace slk is signed
//                 in to: [kiosk(), depot()]. Each has an invented token
//                 and cookie of its own (w.workspaces[1].token), and the
//                 fake answers a request from the workspace its token is
//                 of. w.workspace, w.token and w.cookie are the first's.
//                 Which one slk shows first is slk's own rule
//                 (default_workspace in its config).
//   claude        true, or { env: { FAKE_...: value } }: a claude host in
//                 the first slk container that starts the repo's stand-in
//                 for claude (tools/claude-host/fake_claude.py, whose
//                 header lists its scripts and switches), and slk told
//                 of it as a launch tells it. w.claude.folder is the
//                 folder its sessions work in, w.claude.log() the host's
//                 log, w.claude.hostFolder the host's own folder (its
//                 --dir), w.claude.script the repo's tools/claude-host.sh
//                 there, w.claude.client() a second client of the host
//                 (claude-host.mjs).
//   hosts         host names beside Slack's that resolve to the fake on
//                 the run's network, under the run's certificate and
//                 without TLS too (['api.anthropic.com']). The fake has
//                 no answer of its own there: the test answers by the
//                 host's name, w.slack.answer('api.anthropic.com', fn).
//   config        files of slk's config folder, written before slk first
//                 starts: { 'config.toml': text, 'themes/dusk.toml': text,
//                 'page-themes/dusk.json': text }
//   slks          2 makes a second slk container on the same volume:
//                 w.second has terminal, slk, exec, read and write too
//   clock         true starts a slk built with a clock a test can move
//                 on, in place of the slk every other world runs:
//                 await w.clock.forward(ms) (clock.mjs)
//
// A second slk beside the first, in the same container, is a second
// w.terminal(). tui.stop() and app.stop() end one; starting it again
// keeps the volume. w.terminal({ page: true }) is a terminal's slk that
// serves its own page: tui.openPage() answers its way in. The page is
// then at localhost, as the launcher names it; with page: '127.0.0.1' it
// is at that address, where a test's Chrome can open it.
//
// It is removed when the test ends, however it ends (docker.mjs).
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { docker, endClients, ENDED, Ledger, tracked } from './docker.mjs';
import { makeCerts } from './certs.mjs';
import { inside, keepInside } from './inside.mjs';
import { doctor } from './doctor.mjs';
import { asksForClock, CLOCK_FOLDER, CLOCK_VARIABLE, clockBinary, whyNoClock, worldClock } from './clock.mjs';
import { Terminal } from './terminal.mjs';
import { connectFakeSlack } from './fake-slack/remote.mjs';
import { fakeHerdr } from './herdr.mjs';
import { hostClient } from './claude-host.mjs';
import { hostBreak } from './mutant-file.mjs';
import { depot } from './fake-slack/workspaces/depot.mjs';
import { kiosk } from './fake-slack/workspaces/kiosk.mjs';

// The invented workspace a world holds when a test states none; a test's
// own starts from it or from nothing. depot is a second one, for a world
// of two.
export { kiosk, depot };
import { take } from '../../tools/pagetest/slots.mjs';

export const IMAGE = 'slk-behavior:1';
export const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

// The port the owner's own signed-in app is served at by default. The
// harness never listens there.
const OWNER_APP_PORT = 7740;
// slk gui's name in the agent role. The owner's browser holds a cookie
// for the user role's name, and a cookie ignores the port, so nothing of
// a test answers at that one.
const PAGE_HOST = 't3slack-agent.localhost';
// Where things are inside the two containers.
const BIN = '/slk/slk';
const STATE = '/state';
const TRUST = '/run/slk-behavior';
const FAKE = '/fake-slack';
const CLAUDE_HOST = '/claude-host';
// Where Go and the system's tools read certificate authorities from when
// no variable names another place: Go's two folders (/etc/ssl/certs,
// /etc/pki/tls/certs) and six files (under those two, /etc/pki, and
// /etc/ssl/ca-bundle.pem and /etc/ssl/cert.pem), and the folders Debian
// fills /etc/ssl/certs from. The image holds none (its Dockerfile removes
// the same list), OrbStack adds its own when a container starts, and the
// harness empties them again before the doctor looks.
const SYSTEM_TRUST = ['/etc/ssl/certs', '/etc/ssl/cert.pem', '/etc/ssl/ca-bundle.pem', '/etc/pki', '/usr/share/ca-certificates', '/usr/local/share/ca-certificates'];

// The host names slk speaks to, one by one: docker has no wildcard
// alias, so this list is the record of every host, and a request to a
// name that is not on it finds nothing.
export const slackNames = (domain) => ['slack.com', `${domain}.slack.com`, 'edgeapi.slack.com', 'wss-primary.slack.com', 'files.slack.com', 'a.slack-edge.com', 'avatars.slack-edge.com'];

// The variables a test's process may hold: where programs, the home
// folder and temporary files are, which docker to speak to, the harness's
// own switches, the Chrome to drive and where its driver keeps pictures
// (page.mjs sets that one), the two node's test runner adds and the one
// macOS gives every process. tools/behavior-test.sh starts node with
// these and no other.
const NAMED = /^(PATH|HOME|TMPDIR|DOCKER_(HOST|CONTEXT|CONFIG)|SLK_BEHAVIOR_(BIN|RUN_DIR|BREAK|HOST_BREAK|CLOCK_BIN)|CHROME|PAGE_TEST_SHOTS|NODE_TEST_(CONTEXT|WORKER_ID)|__CF_USER_TEXT_ENCODING)$/;
export const unnamedVariables = () => Object.keys(process.env).filter((k) => !NAMED.test(k)).sort();

// How many worlds stand at once on this machine, whichever checkout or
// runner made them: a world past this waits its turn before it makes
// anything, in the order asked (the page checks' queue, on a folder of
// its own). Measured: behavior/README.md, "Many runs at once".
export const WORLDS_MAX = 12;
const WORLD_SLOTS = path.join(os.homedir(), '.cache', 'slk-sandbox', 'behavior-world-slots');

// SLK_BEHAVIOR_BREAK names a mutant that breaks the fake Slack, by its
// file's path in the repo (mutants.mjs).
const BREAK_FILE = /^behavior\/mutants\/[a-z-]+\/[a-z0-9-]+\.mutant\.mjs$/;

const worlds = new Set();
// discard removes what a world made: in docker, by its ledger, and on
// this Mac its folder, which holds its certificate authority's key. A
// folder the world made for its ledger goes too, unless the ledger still
// names something that could not be removed.
function discard(w, { settled }) {
  const result = inside(w).ledger.removeAll({ settled });
  worlds.delete(w);
  w.slot?.release();
  fs.rmSync(w.dir, { recursive: true, force: true });
  if (w.madeRunDir && !result.refused.length) fs.rmSync(w.runDir, { recursive: true, force: true });
  return result;
}

// However the process ends, what its worlds made goes. An exit handler
// cannot wait, so the removal there is synchronous; the docker clients
// still running are ended first, so that none makes a thing after the
// sweep has looked for it. An interrupt is written down in the run's
// folder, as the runner's own process does (run-tests.mjs): no test
// process of the run makes anything from then on (a test's end in the
// middle of its removal does not see the signal until its next test has
// begun).
process.on('exit', () => {
  endClients();
  for (const w of worlds) discard(w, { settled: false });
});
for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  process.on(sig, () => {
    try {
      if (process.env.SLK_BEHAVIOR_RUN_DIR) fs.writeFileSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR, ENDED), `${code}\n`);
    } catch {}
    process.exit(code);
  });
}

async function freePort() {
  for (;;) {
    const port = await new Promise((resolve, reject) => {
      const s = net.createServer();
      s.once('error', reject);
      s.listen(0, '127.0.0.1', () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
    });
    if (port !== OWNER_APP_PORT) return port;
  }
}

const envFlags = (env) => Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
const EXEC_OPTIONS = ['env', 'detach', 'input', 'allowFail', 'timeout'];
const OWN_VARIABLES = ['SLK_ROLE', 'SLK_THREAD_PAGE_ADDR'];

// world makes one. t is the node:test context its removal hangs on; the
// options are named at the top of this file.
export async function world(t, { workspace, workspaces, config = {}, slks = 1, claude = false, hosts = [], clock = false } = {}) {
  if (workspace && workspaces) throw new Error('a world is given workspace (one) or workspaces (each of several), not both: with both, which one slk is signed in to would be a guess');
  workspaces ||= [workspace || kiosk()];
  // Each workspace has a token file, an address and requests of its own,
  // told apart by its team's id and domain.
  for (const key of ['id', 'domain']) {
    const seen = workspaces.map((s) => s.team[key]);
    if (!seen.length || new Set(seen).size !== seen.length) throw new Error(`a world's workspaces are one or more, each with a team ${key} of its own, not ${JSON.stringify(seen)}`);
  }
  // A test runs on the Mac: it starts with no variable of its caller's
  // shell, however it was started.
  const unnamed = unnamedVariables();
  if (unnamed.length) throw new Error(`this process holds ${unnamed.length} variables the behavior tests do not name (${unnamed.slice(0, 3).join(', ')}${unnamed.length > 3 ? ', …' : ''}): start the tests through tools/behavior-test.sh, which empties the environment`);
  const run = crypto.randomBytes(4).toString('hex');
  const name = (part) => `slk-behavior-${run}-${part}`;
  if (clock !== true && clock !== false) throw new Error(`clock is true, for a slk built with a clock a test can move on, or left out, not ${JSON.stringify(clock)}`);
  // A clock world runs the run's clock binary, which the runner had
  // built because a test file of the run asks for it in so many words;
  // every other world runs the slk the runner built or was given.
  // (A mutants run names the one it built with the mutant's change.)
  // The file is read as the runner read it: a test that reaches a clock
  // world by another spelling, or through a file of its area, fails here
  // in every run, and no mutants run judges it on a slk it did not build.
  if (clock && !(t.filePath && asksForClock(fs.readFileSync(t.filePath, 'utf8')))) throw new Error(`${t.filePath ? path.relative(repo, t.filePath) : 'a test whose file is not known'} asks its world for a clock and does not say clock: true in so many words: the run builds a slk with a clock for the test files that say it as world(t, { clock: true }) does`);
  const runsFolder = process.env.SLK_BEHAVIOR_RUN_DIR || '';
  const clockBin = clock && path.resolve(process.env.SLK_BEHAVIOR_CLOCK_BIN || clockBinary(runsFolder));
  if (clock && !fs.existsSync(clockBin)) throw new Error(whyNoClock(runsFolder) || 'this run built no slk with a clock: tools/behavior-test.sh builds one when a test file of the run says clock: true in so many words, world(t, { clock: true })');
  const bin = clock ? clockBin : path.resolve(process.env.SLK_BEHAVIOR_BIN || path.join(repo, 'bin/slk-linux-behavior'));
  // One regular file that starts as a Linux program (ELF) and nothing
  // else is mounted as the binary, and this is settled before anything is
  // made: a folder given by mistake would be mounted whole, and a comma in
  // the path would read to docker as one more option of the mount.
  if (bin.includes(',')) throw new Error(`the slk binary's path holds a comma (${bin}): docker would read what follows it as an option of the mount`);
  if (!fs.statSync(bin, { throwIfNoEntry: false })?.isFile()) throw new Error(`no slk binary at ${bin} (it must be a regular file): run tools/behavior-test.sh, which builds it, or set SLK_BEHAVIOR_BIN to a linux build of slk`);
  const mark = Buffer.alloc(4);
  const fd = fs.openSync(bin, 'r');
  fs.readSync(fd, mark, 0, 4, 0);
  fs.closeSync(fd);
  if (mark.toString('hex') !== '7f454c46') throw new Error(`${bin} is not a Linux program (it starts ${mark.toString('hex')}, not with the ELF mark 7f454c46): set SLK_BEHAVIOR_BIN to a linux build of slk`);
  if (slks !== 1 && slks !== 2) throw new Error(`a world has one slk container or two, not ${slks}`);
  // A host a test names is a public name that is not Slack's: Slack's are
  // listed once (slackNames), and a name of the machine's own (localhost,
  // docker's and OrbStack's) must go on meaning what it means. A name
  // whose last part is a number, decimal or hex (0x4), is an address,
  // which resolves to itself.
  for (const host of hosts) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /\.(\d+|0x[0-9a-f]*)$/.test(host) || /(^|\.)(localhost|local|internal|orb|test|invalid)$/.test(host) || /(^|\.)(slack|slack-edge|slack-files)\.com$/.test(host)) throw new Error(`hosts names public hosts beside Slack's that the fake answers for, not ${host}`);
  }
  for (const rel of Object.keys(config)) if (path.isAbsolute(rel) || rel.split('/').includes('..')) throw new Error(`config names files inside slk's config folder, not ${rel}`);
  const breakFile = process.env.SLK_BEHAVIOR_BREAK;
  if (breakFile && !BREAK_FILE.test(breakFile)) throw new Error(`SLK_BEHAVIOR_BREAK names a mutant of the fake Slack by its path, behavior/mutants/<area>/<name>.mutant.mjs, not ${breakFile}`);
  const breakFake = breakFile ? (await import(path.join(repo, breakFile))).default : undefined;
  // SLK_BEHAVIOR_HOST_BREAK names a mutant of the claude host
  // (mutant-file.mjs): a world with a claude host then holds what the
  // mutant makes of the checkout's file, in that file's place.
  const hostBreakFile = process.env.SLK_BEHAVIOR_HOST_BREAK;
  const hostBroken = hostBreakFile ? hostBreak(repo, hostBreakFile) : undefined;
  // The runner gives every test of a run one folder and removes it at the
  // run's end; a test started without the runner makes its own. A run
  // that has ended or was interrupted gets no new world: its folder is
  // gone, or says so.
  const madeRunDir = !process.env.SLK_BEHAVIOR_RUN_DIR;
  const runDir = process.env.SLK_BEHAVIOR_RUN_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-'));
  const ended = () => !fs.existsSync(runDir) || fs.existsSync(path.join(runDir, ENDED));
  if (ended()) throw new Error('the run has ended or was interrupted: no world is made');
  const dir = path.join(runDir, run);
  fs.mkdirSync(dir);

  const w = { run, dir, runDir, madeRunDir, bin, started: Date.now() };
  // The world's way to docker stays out of a test's hands (inside.mjs).
  const ledger = new Ledger(path.join(runDir, `${run}.ledger`), run);
  const own = { ledger };
  keepInside(w, own);
  worlds.add(w);
  const say = (line) => t.diagnostic(line);

  w.remove = async () => {
    if (!worlds.has(w)) return;
    w.page?.close();
    await w.slack?.close();
    // A world that never came up may have left a request cut off.
    const { removed, refused } = discard(w, { settled: w.ready === true });
    say(`removed: ${removed.join(', ') || 'nothing'}`);
    if (refused.length) throw new Error(`the run could not remove: ${refused.join('; ')}`);
  };
  // What slk asked the fake that the fake could not answer fails the
  // test: a boot or an act that makes a call nobody wrote down. So does
  // an answer of the test's own that threw.
  const standIns = [];
  w.problems = () => {
    const out = [...w.slack.failures, ...standIns.flatMap((s) => s.failures)];
    const unknown = w.slack.unknown();
    if (unknown.length) out.push(`slk asked the fake Slack for what it has no answer to: ${[...new Set(unknown.map((r) => r.method || `${r.verb} ${r.host}${r.path}`))].join(', ')}`);
    const badToken = w.slack.requests.filter((r) => r.badToken);
    if (badToken.length) out.push(`${badToken.length} requests carried a token or a cookie that is not this run's invented one, or none`);
    const crossed = w.slack.requests.filter((r) => r.crossed);
    if (crossed.length) out.push(`${crossed.length} requests carried one workspace's token with another workspace's token or cookie, or at another workspace's address`);
    return out;
  };
  // At the test's end, before anything is removed: what the fake was
  // asked, and the doctor's lines on what the run's containers are, once
  // more. slk has run by now, so a line that fails here fails the test.
  t.after(async () => {
    const problems = [];
    if (w.slack) {
      await w.slack.sync().catch((e) => problems.push(e.message));
      problems.push(...w.problems());
      say(`fake Slack was asked: ${w.slack.summary()}`);
    }
    if (own.doctor?.ok) {
      const again = await own.examine({ full: false }).catch((e) => ({ lines: [`FAIL  the doctor could not look again: ${e.message}`] }));
      const failed = again.lines.filter((l) => !l.startsWith('PASS'));
      for (const line of failed) say(line);
      if (failed.length) problems.push(`at the test's end the doctor found:\n${failed.join('\n')}`);
      else say(`the doctor, at the test's end: all ${again.lines.length} lines on the run's containers, their networks, command lines, routes, names and authorities pass again`);
    }
    await w.remove();
    if (problems.length) throw new Error(problems.join('\n'));
  });

  // The machine's cap: nothing is made in docker before this world's turn.
  w.slot = await take({ dir: WORLD_SLOTS, max: WORLDS_MAX, what: `world ${run} of ${path.relative(repo, process.argv[1] || '') || 'a test'}` }).catch((e) => {
    throw new Error(`a world is made only while its process holds one of the machine's ${WORLDS_MAX} world slots (${WORLD_SLOTS}), and this one got none: ${e.message}`);
  });
  if (w.slot.waitedMs > 1000) say(`waited ${(w.slot.waitedMs / 1000).toFixed(1)} s for one of the machine's ${WORLDS_MAX} world slots`);
  if (ended()) throw new Error('the run has ended or was interrupted: no world is made');
  w.started = Date.now();

  w.names = [...new Set(workspaces.flatMap((s) => slackNames(s.team.domain))), ...hosts];
  w.hosts = hosts;
  // An invented token and cookie for each workspace: the first's as a
  // world of one has them, each further one's with its place after.
  const credentials = workspaces.map((s, i) => ({ token: `xoxc-behavior-invented-${run}${i ? `-${i + 1}` : ''}`, cookie: `xoxd-behavior-invented-${run}${i ? `-${i + 1}` : ''}` }));
  [{ token: w.token, cookie: w.cookie }] = credentials;
  const certs = makeCerts(path.join(dir, 'certs'), run, w.names);

  // Docker: one network, a volume, the fake Slack's container, slk's (and
  // a second one of slk's when asked for). The network has no route out
  // (--internal) and no gateway address, so not even a port another
  // container publishes answers on it; docker 28 is the first that can
  // make one so, and the doctor refuses any other. Each carries the run's
  // label and no other, so nothing that sweeps a role's containers takes
  // these for its own.
  const labels = ['--label', `slk.behavior=${run}`];
  // No container needs a capability: nothing in them changes a route,
  // opens a raw socket or gains a privilege. And each has a limit on
  // its memory and on its processes: slk may be broken on purpose (a
  // mutant), in the docker the owner's own containers run in. The limits
  // cost nothing at a container's start (422 ms with, 461 ms without,
  // the median of 8 each, 2026-12-22).
  w.limits = { memory: 2 * 2 ** 30, processes: 1024 };
  const confined = ['--init', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', String(w.limits.memory), '--pids-limit', String(w.limits.processes)];
  const make = async (kind, n, args) => {
    ledger.record(kind, n);
    await docker(args);
  };
  Object.assign(own, { make, labels });
  w.net = name('net');
  w.volume = name('state');
  w.fake = name('fake');
  w.container = name('slk');
  const slkContainers = [w.container, ...(slks === 2 ? [name('slk2')] : [])];
  await Promise.all([
    make('network', w.net, ['network', 'create', '--internal', '-o', 'com.docker.network.bridge.gateway_mode_ipv4=isolated', ...labels, w.net]),
    make('volume', w.volume, ['volume', 'create', ...labels, w.volume]),
  ]);
  // An slk container's variables: only the ones named here.
  w.env = {
    XDG_CONFIG_HOME: `${STATE}/xdg/config`,
    XDG_DATA_HOME: `${STATE}/xdg/data`,
    XDG_CACHE_HOME: `${STATE}/xdg/cache`,
    HOME: `${STATE}/home`,
    SSL_CERT_FILE: `${TRUST}/ca.pem`,
    SSL_CERT_DIR: `${TRUST}/no-certs`,
    TZ: 'UTC',
    LANG: 'C.UTF-8',
    // Where every slk process of a clock world listens for the clock's
    // moves (clock.mjs): a folder of its container's own.
    ...(clock ? { [CLOCK_VARIABLE]: CLOCK_FOLDER } : {}),
  };
  // Where slk keeps things in the volume.
  w.paths = { config: `${STATE}/xdg/config/slk`, data: `${STATE}/xdg/data/slk`, work: `${STATE}/work`, home: `${STATE}/home` };
  // What each container of the run is given, which the doctor compares
  // with what docker says it has.
  const fakeSource = path.join(repo, 'behavior/harness/fake-slack');
  w.expect = {
    [w.fake]: { role: 'the fake Slack\'s container', does: 'the fake Slack', command: ['node', `${FAKE}/main.mjs`], mounts: [`bind:${fakeSource}->${FAKE}:ro`], holds: 'the fake Slack\'s own source, read-only', env: {} },
  };
  slkContainers.forEach((n, i) => {
    w.expect[n] = { slk: true, role: i ? 'the second slk container' : 'the slk container', does: 'nothing until the test starts slk in it', command: ['sleep', 'infinity'], mounts: [`bind:${bin}->${BIN}:ro`, `volume:${w.volume}->${STATE}:rw`], holds: 'the test binary, read-only, and the run\'s own volume', env: w.env };
  });
  // The fake Slack: Slack's names are its names on the run's network. It
  // mounts its own source, read-only, and is spoken to through the docker
  // client's input and output (remote.mjs).
  ledger.record('container', w.fake);
  const fakeStarts = connectFakeSlack({
    runArgs: [
      'run', '-i', '--name', w.fake, ...labels, ...confined, '--network', w.net, ...w.names.flatMap((n) => ['--network-alias', n]),
      '--mount', `type=bind,source=${fakeSource},target=${FAKE},readonly`, '-w', '/', IMAGE, ...w.expect[w.fake].command,
    ],
    start: { key: certs.key, cert: certs.cert, workspaces: workspaces.map((data, i) => ({ data, ...credentials[i] })), names: w.names, others: hosts, run },
    breakFake,
  });
  // An slk container: the same network, two mounts (the binary,
  // read-only, and the run's own volume).
  const slkStarts = slkContainers.map((n) =>
    make('container', n, [
      'run', '-d', '--name', n, ...labels, ...confined, '--network', w.net,
      '--mount', `type=bind,source=${bin},target=${BIN},readonly`,
      '--mount', `type=volume,source=${w.volume},target=${STATE}`,
      ...envFlags(w.env),
      '-w', '/', IMAGE, ...w.expect[n].command,
    ]),
  );
  [w.slack] = await Promise.all([fakeStarts, ...slkStarts]);
  if (clock) await Promise.all(slkContainers.map((n) => docker(['exec', n, 'mkdir', CLOCK_FOLDER])));
  w.clock = worldClock(clock, slkContainers, BIN);
  w.workspaces = w.slack.workspaces;
  w.workspaces.forEach((s, i) => Object.assign(s, credentials[i]));
  w.workspace = w.workspaces[0];
  if (breakFile) say(`BROKEN ON PURPOSE: the fake Slack, by ${breakFile} (SLK_BEHAVIOR_BREAK)`);

  // What every slk process of this world is started with beyond its
  // container's variables: the agent role, whose page name the owner's
  // browser holds no cookie for, and the page's address once there is one.
  const slkEnv = (n) => ({ SLK_ROLE: 'agent', ...(w.page ? { SLK_THREAD_PAGE_ADDR: `localhost:${w.page.port}` } : {}), ...hostEnv(n) });
  // Those two are the world's to set. A test's env for slk that names
  // one is refused: the user role's page name is the one the owner's
  // browser holds a cookie for.
  const testEnv = (env) => {
    const own = Object.keys(env).filter((k) => OWN_VARIABLES.includes(k));
    if (own.length) throw new Error(`env names ${own.join(' and ')}: a world sets ${OWN_VARIABLES.join(' and ')} itself (slk gui runs in the agent role, and a page is served at the world's one page port)`);
    return env;
  };
  // With a claude host: its address and the launch's token, in the first
  // slk container, where it runs, and the session's folder, command and
  // first message as a try launch names them (slk reads those three only
  // when config.toml sets no [claude_code] key).
  // And with a herdr (w.herdr()): the pane slk is told it runs in.
  const hostEnv = (n) =>
    n !== w.container
      ? {}
      : {
          ...(w.claude ? { SLK_CLAUDE_HOST_ADDR: `127.0.0.1:${w.claude.port}`, SLK_CLAUDE_HOST_TOKEN: w.claude.token, SLK_CLAUDE_CODE_FOLDER: w.claude.folder, SLK_CLAUDE_CODE_COMMAND: 'claude', SLK_CLAUDE_CODE_FIRST_MESSAGE: '{link}' } : {}),
          ...(herdr ? herdr.env : {}),
        };
  // herdr starts a stand-in for herdr in the first slk container
  // (herdr.mjs says what it answers); every slk started there afterwards
  // is told it runs in that pane.
  let herdr;
  w.herdr = async (pane) => {
    if (herdr) throw new Error('this world has its herdr already');
    herdr = await fakeHerdr(w, pane);
    standIns.push(herdr);
    return herdr;
  };

  // seat is what a test does in one slk container:
  //   exec(args, opts)       a command there: { code, stdout, stderr }.
  //                          opts: env (its variables), input, detach
  //                          (not waited for), allowFail, timeout. No
  //                          flag of docker's own: one would give the
  //                          command what the container was started
  //                          without (--privileged, --user). And no
  //                          word of SLK_ROLE or SLK_THREAD_PAGE_ADDR.
  //   write(file, text), read(file)   a file there (read answers
  //                          undefined when there is none)
  //   terminal(opts)         slk, the terminal app, in a pty of cols x rows
  //   slk(args, opts)        one slk command to its end: { code, stdout,
  //                          stderr }
  const seat = (n) => {
    const s = { container: n };
    // ownExec is the harness's: slk is started through it, with the two
    // variables that are the world's. A test's exec refuses a command
    // that names either, in its words or among its variables. That
    // catches the plain way to start slk gui in the user role by hand; a
    // name built in the container (a script the test wrote there) gets
    // past it, and what holds then is the doctor's line on the user
    // role's name, which fails the test at its end.
    const ownExec = async (args, opts = {}) => {
      const others = Object.keys(opts).filter((k) => !EXEC_OPTIONS.includes(k));
      if (others.length) throw new Error(`exec takes ${EXEC_OPTIONS.slice(0, -1).join(', ')} and ${EXEC_OPTIONS.at(-1)}, not ${others.join(', ')}: a command in an slk container gets no flag of docker's own`);
      // An empty input is no input: docker has ended one without closing
      // it, and the command then waited on it after exec had returned.
      // With no -i the command reads the end at once, from /dev/null.
      return docker(['exec', ...(opts.input?.length ? ['-i'] : []), ...(opts.detach ? ['-d'] : []), ...envFlags(opts.env || {}), n, ...args], opts);
    };
    s.exec = async (args, opts = {}) => {
      const words = [...args, ...Object.entries(opts.env || {}).flat()].map(String);
      const named = OWN_VARIABLES.filter((k) => words.some((word) => word.includes(k)));
      if (named.length) throw new Error(`exec names ${named.join(' and ')}: a world sets ${OWN_VARIABLES.join(' and ')} itself (slk gui runs in the agent role, and a page is served at the world's one page port)`);
      return ownExec(args, opts);
    };
    if (n === w.container) own.exec = ownExec;
    s.write = (file, text) => s.exec(['sh', '-c', `mkdir -p "$(dirname "$1")" && cat >"$1"`, 'sh', file], { input: text });
    s.read = async (file) => {
      const got = await s.exec(['cat', file], { allowFail: true });
      return got.code === 0 ? got.stdout : undefined;
    };
    let terminals = 0;
    s.terminal = async ({ cols = 160, rows = 48, args = [], env = {}, page = false } = {}) => {
      // With page, this slk serves its own page at the world's one page
      // port, and what it would open a browser with is written down.
      // slk names its page as it is told (SLK_THREAD_PAGE_ADDR): at
      // localhost, as the launcher tells it, or at 127.0.0.1, the one
      // address of a terminal's page that a test's Chrome resolves
      // (page.mjs).
      let opened;
      testEnv(env);
      if (![false, true, '127.0.0.1'].includes(page)) throw new Error(`page is true (the terminal's page at localhost, as the launcher names it) or '127.0.0.1' (at the address a test's Chrome can open), not ${JSON.stringify(page)}`);
      const pageName = page === true ? 'localhost' : page;
      if (page) {
        if (n !== w.container) throw new Error('the page\'s port is passed into the first slk container: start the terminal that serves a page there');
        if (w.page?.running) throw new Error('slk gui holds this world\'s page port: a world has one page, slk gui\'s or one terminal\'s');
        if (!w.page) await openPort();
        w.page.hangUp();
        opened = await w.recorder('open-in-browser');
        env = { SLK_THREAD_PAGE_ADDR: `${pageName}:${w.page.port}`, BROWSER: opened.path, ...env };
      }
      const tui = new Terminal(s, w.slack, { cols, rows, name: `slk${++terminals}` });
      await tui.start([BIN, ...args], w.paths.work, { ...hostEnv(n), ...env }, ownExec);
      // openPage presses w, the key that opens this slk's page in a
      // browser, and answers { wayIn, log() } for chrome.open: the
      // address slk gave the browser. slk chose it inside the container
      // and Chrome on the Mac would follow it, so any address but one
      // at the world's page port is refused here (a file:// address
      // would have Chrome open a file of the owner's).
      if (page) {
        tui.openPage = async () => {
          const before = (await opened.calls()).length;
          await tui.keys('w');
          const end = Date.now() + 15_000;
          for (;;) {
            const call = (await opened.calls())[before];
            if (call) {
              const address = String(call.at(-1));
              const ours = `http://${pageName}:${w.page.port}/`;
              if (!address.startsWith(ours)) throw new Error(`slk gave its browser ${address}, which is not this world's page (${ours}...): Chrome is not sent there`);
              return { wayIn: address, log: async () => '' };
            }
            if (Date.now() > end) throw new Error(`slk opened no browser within 15 s of the w key. The screen:\n${await tui.screen()}`);
            await new Promise((r) => setTimeout(r, 50));
          }
        };
      }
      return tui;
    };
    s.slk = async (args = [], { env = {}, input, timeout = 30_000 } = {}) => {
      const got = await ownExec(['sh', '-c', `cd ${w.paths.work} && exec "$@"`, 'sh', BIN, ...args], { env: { ...slkEnv(n), ...testEnv(env) }, input, timeout, allowFail: true });
      return { code: got.code, stdout: got.stdout, stderr: got.stderr };
    };
    return s;
  };
  const seats = slkContainers.map(seat);
  Object.assign(w, seats[0]);
  w.second = seats[1];
  // recorder puts a program into the volume that does nothing but write
  // down the arguments of each call, and answers { path, calls() }: what
  // a test gives slk where it would run a program of the reader's
  // (BROWSER, a notify command, a status command). A call is written in
  // one piece, so two slks that run the program at the same moment (each
  // notifying for one message) leave two whole calls.
  w.recorder = async (name) => {
    const file = `${w.paths.work}/bin/${name}`;
    const calls = `${w.paths.work}/${name}.calls`;
    await w.write(file, `#!/bin/sh\ncall=\nfor a in "$@"; do call="$call$a$(printf '\\037')"; done\nprintf '%s\\036' "$call" >>${calls}\n`);
    await w.exec(['chmod', '+x', file]);
    return { path: file, calls: async () => ((await w.read(calls)) || '').split('\x1e').slice(0, -1).map((call) => call.split('\x1f').slice(0, -1)) };
  };
  // cache answers the rows of one query on slk's cache file, read-only.
  w.cache = async (sql) => JSON.parse((await w.exec(['sqlite3', '-readonly', '-json', `${w.paths.data}/cache.db`, sql])).stdout || '[]');

  // Trust: the run's authority alone. Every other authority in an slk
  // container is deleted, and the doctor checks that none is left.
  await Promise.all(seats.map(async (s) => {
    await s.exec(['sh', '-c', `rm -rf ${SYSTEM_TRUST.join(' ')} && mkdir -p ${TRUST}/no-certs`]);
    await s.write(`${TRUST}/ca.pem`, certs.ca);
  }));

  // A claude host, when the test asked for one: the repo's host and its
  // stand-in for claude, copied into the first slk container's own files
  // (no mount is added), and the harness's relay to it, started there.
  // The host's folder and the stand-in's own (CLAUDE_CONFIG_DIR) are the
  // container's, not the volume's: where slk runs for its reader, they
  // are on his Mac. claude.env is the stand-in's switches (FAKE_...).
  if (claude) {
    const switches = claude.env || {};
    for (const key of Object.keys(switches)) if (!key.startsWith('FAKE_')) throw new Error(`claude.env holds the stand-in's switches (FAKE_...), not ${key}`);
    // tools/claude-host.sh sits beside the folder, as it does in the
    // repo: it runs the host.py in claude-host/ beside itself.
    const script = `${CLAUDE_HOST}.sh`;
    const files = { [`${CLAUDE_HOST}/host.py`]: 'tools/claude-host/host.py', [`${CLAUDE_HOST}/fake_claude.py`]: 'tools/claude-host/fake_claude.py', [`${CLAUDE_HOST}/relay.py`]: 'behavior/harness/claude-host-relay.py', [script]: 'tools/claude-host.sh' };
    await Promise.all(Object.entries(files).map(([to, from]) => w.write(to, hostBroken?.file === from ? hostBroken.text : fs.readFileSync(path.join(repo, from)))));
    await w.exec(['chmod', '+x', `${CLAUDE_HOST}/fake_claude.py`, script]);
    // What the doctor compares the container's files with stays out of
    // the test's hands (inside.mjs).
    own.claude = { at: CLAUDE_HOST, files, root: repo, broken: hostBreakFile };
    if (hostBroken) say(`BROKEN ON PURPOSE: the claude host's ${hostBroken.file}, by ${hostBreakFile} (SLK_BEHAVIOR_HOST_BREAK)`);
    const run = `${CLAUDE_HOST}/run`;
    await w.exec(['python3', '-I', `${CLAUDE_HOST}/relay.py`, run], { detach: true, env: { HOME: `${CLAUDE_HOST}/home`, CLAUDE_CONFIG_DIR: `${CLAUDE_HOST}/claude-config`, ...switches } });
    const end = Date.now() + 15_000;
    let told;
    while (!(told = await w.read(`${run}/relay.json`))) {
      if (Date.now() > end) throw new Error(`the claude host's relay did not start within 15 s. The host's log:\n${await w.read(`${run}/host.log`)}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    w.claude = { ...JSON.parse(told), at: CLAUDE_HOST, script, hostFolder: run, folder: `${STATE}/work/claude-folder`, log: async () => (await w.read(`${run}/host.log`)) || '' };
    w.claude.client = () => hostClient(w.container, w.claude);
  }

  // The doctor proves each barrier before slk starts, or stops the run.
  // A test may ask the doctor again (w.examine) and read what it found
  // (w.doctor); the doctor at the test's end and the one before the
  // page's address is handed out are the harness's own (inside.mjs).
  own.examine = ({ full = true } = {}) => doctor(w, { full, systemTrust: SYSTEM_TRUST, image: IMAGE, state: STATE, binary: BIN, ownerAppPort: OWNER_APP_PORT });
  own.doctor = await own.examine();
  w.examine = own.examine;
  w.doctor = own.doctor;
  for (const line of own.doctor.lines) say(line);
  if (!own.doctor.ok) throw new Error(`the doctor refused to start slk:\n${own.doctor.lines.filter((l) => l.startsWith('FAIL')).join('\n')}`);

  // The volume's contents before slk first starts: each workspace's
  // invented token, and the config files the test gave. With none, slk
  // starts as on a machine where no config was ever written.
  for (const { team, token, cookie } of w.workspaces) await w.write(`${w.paths.data}/tokens/${team.id}.json`, JSON.stringify({ access_token: token, cookie, domain: team.domain, team_id: team.id, team_name: team.name, source: 'browser' }, null, 2));
  for (const [rel, text] of Object.entries(config)) await w.write(`${w.paths.config}/${rel}`, text);
  await w.exec(['mkdir', '-p', w.paths.home, w.paths.work, ...(w.claude ? [w.claude.folder] : [])]);

  // gui starts `slk gui` in the agent role and answers { wayIn, appUrl,
  // port, token, log(), stop() }: the token address a browser on the Mac
  // opens. One runs at a time; after stop() the next gui() is slk gui
  // started again on the same volume and at the same address.
  //
  // No container publishes a port. The page's port on the Mac's loopback
  // is held by this process, which passes each connection into the slk
  // container (docker exec, socat to slk's port there) and nowhere else.
  // slk gui itself listens on every interface of its container (naming
  // its address makes it so), where the run's network holds the run's
  // other containers and nothing else.
  // The doctor's lines on it are checked here, and again at the test's
  // end.
  const openPort = async () => {
    const port = await freePort();
    const into = ['exec', '-i', w.container, 'socat', '-', `TCP:127.0.0.1:${port}`];
    const passing = new Set();
    const server = net.createServer((client) => {
      const child = tracked(spawn('docker', into, { stdio: ['pipe', 'pipe', 'ignore'] }));
      passing.add(child);
      client.pipe(child.stdin);
      child.stdout.pipe(client);
      client.on('error', () => {});
      child.stdin.on('error', () => {});
      client.on('close', () => child.kill());
      child.on('exit', () => {
        passing.delete(child);
        client.destroy();
      });
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
    const page = { port, host: PAGE_HOST, into, running: false };
    const streams = new Set();
    // A request by hand leaves its connection open for the next one, as
    // node's own requests do, and the connection runs through the relay
    // above. When slk ends, the relay's end sees it a moment later (the
    // exec into the container has to end), longer on a busy machine, and
    // a request written into the old connection in that moment ended
    // with "socket hang up" once the old slk's end came through. So an
    // slk started behind the port is asked on connections of its own:
    // hangUp ends the ones left open.
    const kept = () => new http.Agent({ keepAlive: true, scheduling: 'lifo', timeout: 5000 });
    let agent = kept();
    page.hangUp = () => {
      agent.destroy();
      agent = kept();
    };
    page.close = () => {
      for (const stream of streams) stream.close();
      agent.destroy();
      server.close();
      for (const child of passing) child.kill();
    };
    // ask sends one request to the page's port under a host name and
    // answers its status (0: no answer).
    page.ask = (hostName, urlPath = '/') =>
      new Promise((resolve) => {
        const req = http.request({ agent, host: '127.0.0.1', port, path: urlPath, headers: { Host: `${hostName}:${port}` } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', () => resolve(0));
        req.end();
      });
    // http sends one request made by hand, as no page would: { method,
    // path, headers, body, host } (host: the name in the Host header,
    // slk gui's own by default), and answers { status, headers, body }.
    page.http = ({ method = 'GET', path: urlPath = '/', headers = {}, body, host = PAGE_HOST } = {}) =>
      new Promise((resolve, reject) => {
        const req = http.request({ agent, host: '127.0.0.1', port, method, path: urlPath, headers: { Host: `${host}:${port}`, ...headers } }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
        });
        req.on('error', reject);
        req.end(body);
      });
    // stream sends one request as http does, for an answer that does not
    // end (slk gui's /events): it answers once the answer's head is
    // there, or gives the request up after timeout ms, with
    //   status, headers
    //   lines     every whole line of the body so far, without its end
    //   ended     true once the answer ended, from either side
    //   until(check, what, timeout = 15 s)   waits until check(lines)
    //             answers something truthy, and answers it; fails when
    //             the time is up or the stream ended first
    //   close()   ends it from this end. The world closes what a test
    //             leaves open.
    page.stream = ({ method = 'GET', path: urlPath = '/', headers = {}, body, host = PAGE_HOST } = {}, timeout = 15_000) =>
      new Promise((resolve, reject) => {
        const stream = { lines: [], ended: false };
        const last = () => stream.lines.slice(-8).join('\n') || '(none)';
        const req = http.request({ agent, host: '127.0.0.1', port, method, path: urlPath, headers: { Host: `${host}:${port}`, ...headers } }, (res) => {
          clearTimeout(givenUp);
          Object.assign(stream, { status: res.statusCode, headers: res.headers });
          let rest = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            const lines = (rest + chunk).split('\n');
            rest = lines.pop();
            stream.lines.push(...lines.map((line) => line.replace(/\r$/, '')));
          });
          res.on('close', () => {
            if (rest) stream.lines.push(rest);
            rest = '';
            stream.ended = true;
            streams.delete(stream);
          });
          res.on('error', () => {});
          resolve(stream);
        });
        stream.close = () => req.destroy();
        stream.until = async (check, what, wait = 15_000) => {
          const end = Date.now() + wait;
          for (;;) {
            const got = await check(stream.lines);
            if (got) return got;
            if (stream.ended) throw new Error(`the stream ended before ${what}. Its last lines:\n${last()}`);
            if (Date.now() > end) throw new Error(`the stream of ${urlPath} was read for ${wait / 1000} s and ${what} did not come. Its last lines:\n${last()}`);
            await new Promise((r) => setTimeout(r, 25));
          }
        };
        streams.add(stream);
        const givenUp = setTimeout(() => req.destroy(new Error(`${urlPath} sent no head of an answer within ${timeout / 1000} s`)), timeout);
        req.on('error', (e) => {
          clearTimeout(givenUp);
          streams.delete(stream);
          reject(e);
        });
        req.end(body);
      });
    w.page = page;
  };
  w.gui = async ({ env = {} } = {}) => {
    testEnv(env);
    if (!w.page) await openPort();
    const page = w.page;
    if (page.running) throw new Error('slk gui runs already in this world: stop it first (app.stop()); a second one beside it is w.slk([\'gui\', \'--no-open\'])');
    const { port } = page;
    const host = `${PAGE_HOST}:${port}`;
    const out = `${w.paths.work}/gui.out`;
    const pidFile = `${w.paths.work}/gui.pid`;
    page.hangUp();
    await own.exec(['sh', '-c', `cd ${w.paths.work} && echo $$ >${pidFile} && exec ${BIN} gui --no-open >>${out} 2>&1`], { detach: true, env: { ...slkEnv(w.container), ...env } });
    page.running = true;
    const log = async () => (await w.read(out)) || '';
    const end = Date.now() + 20_000;
    for (;;) {
      page.token = ((await w.read(`${w.paths.data}/gui-token`)) || '').trim();
      // Up once the app's name answers at all: 404 is its answer to a
      // request with no cookie.
      if (page.token && (await page.ask(PAGE_HOST)) === 404) break;
      if (Date.now() > end) throw new Error(`slk gui did not serve at ${host} within 20 s. Its output:\n${await log()}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    const lines = (await own.examine({ full: false })).lines.filter((l) => l.includes(' page: '));
    for (const line of lines) say(line);
    if (!lines.length || lines.some((l) => !l.startsWith('PASS'))) throw new Error(`the doctor refused to hand out the page's address:\n${lines.filter((l) => !l.startsWith('PASS')).join('\n')}`);
    // stop ends slk gui by a signal (TERM, as a launcher's stop; KILL, as
    // a crash) and answers once the process is gone.
    const stop = async (signal = 'TERM') => {
      const gone = await w.exec(['sh', '-c', `pid=$(cat ${pidFile}) && kill -${signal} "$pid" && for i in $(seq 100); do kill -0 "$pid" 2>/dev/null || exit 0; sleep 0.1; done; exit 1`], { allowFail: true });
      if (gone.code !== 0) throw new Error(`slk gui did not end within 10 s of SIG${signal}. Its output:\n${await log()}`);
      page.running = false;
    };
    // pageHeaders follows the way in and answers what the page's own
    // requests carry from then on: the cookie it was given, and the
    // browser's word that the request is the page's own.
    const pageHeaders = async () => {
      const cookies = (await page.http({ path: `/${page.token}/` })).headers['set-cookie'] || [];
      return { Cookie: cookies.map((c) => c.split(';')[0]).join('; '), 'Sec-Fetch-Site': 'same-origin', Origin: `http://${host}` };
    };
    return { wayIn: `http://${host}/${page.token}/`, appUrl: `http://${host}/`, port, token: page.token, log, stop, http: page.http, stream: page.stream, pageHeaders };
  };

  say(`world ${run} ready in ${((Date.now() - w.started) / 1000).toFixed(1)} s`);
  w.ready = true;
  return w;
}
