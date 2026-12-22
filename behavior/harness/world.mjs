// A world is everything one test runs the real slk in, all of it in
// docker: a network with no route out, and on it two containers and no
// other. One holds the fake Slack and answers there to Slack's names; the
// other holds the slk binary, a fresh volume and nothing else of the
// owner's. Neither has a way out, and neither publishes a port.
//
//   const w = await world(t);          // made, checked by the doctor
//   const tui = await w.terminal();    // slk, the terminal app, in a pty
//   const app = await w.gui();         // slk gui, and its way in
//   w.slack                            // the fake Slack and its record
//   w.workspace                        // what Slack holds, and post/react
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
import { doctor } from './doctor.mjs';
import { Terminal } from './terminal.mjs';
import { connectFakeSlack } from './fake-slack/remote.mjs';
import { kiosk } from './fake-slack/workspaces/kiosk.mjs';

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
const NAMED = /^(PATH|HOME|TMPDIR|DOCKER_(HOST|CONTEXT|CONFIG)|SLK_BEHAVIOR_(BIN|RUN_DIR|BREAK)|CHROME|PAGE_TEST_SHOTS|NODE_TEST_(CONTEXT|WORKER_ID)|__CF_USER_TEXT_ENCODING)$/;
export const unnamedVariables = () => Object.keys(process.env).filter((k) => !NAMED.test(k)).sort();

const worlds = new Set();
// discard removes what a world made: in docker, by its ledger, and on
// this Mac its folder, which holds its certificate authority's key. A
// folder the world made for its ledger goes too, unless the ledger still
// names something that could not be removed.
function discard(w, { settled }) {
  const result = w.ledger.removeAll({ settled });
  worlds.delete(w);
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

// world makes one. t is the node:test context its removal hangs on;
// workspace is the invented workspace's data (kiosk by default).
export async function world(t, { workspace = kiosk() } = {}) {
  // A test runs on the Mac: it starts with no variable of its caller's
  // shell, however it was started.
  const unnamed = unnamedVariables();
  if (unnamed.length) throw new Error(`this process holds ${unnamed.length} variables the behavior tests do not name (${unnamed.slice(0, 3).join(', ')}${unnamed.length > 3 ? ', …' : ''}): start the tests through tools/behavior-test.sh, which empties the environment`);
  const run = crypto.randomBytes(4).toString('hex');
  const name = (part) => `slk-behavior-${run}-${part}`;
  const bin = path.resolve(process.env.SLK_BEHAVIOR_BIN || path.join(repo, 'bin/slk-linux-behavior'));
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
  // The runner gives every test of a run one folder and removes it at the
  // run's end; a test started without the runner makes its own. A run
  // that has ended or was interrupted gets no new world: its folder is
  // gone, or says so.
  const madeRunDir = !process.env.SLK_BEHAVIOR_RUN_DIR;
  const runDir = process.env.SLK_BEHAVIOR_RUN_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-'));
  if (!fs.existsSync(runDir) || fs.existsSync(path.join(runDir, ENDED))) throw new Error('the run has ended or was interrupted: no world is made');
  const dir = path.join(runDir, run);
  fs.mkdirSync(dir);

  const w = { run, dir, runDir, madeRunDir, bin, started: Date.now(), ledger: new Ledger(path.join(runDir, `${run}.ledger`), run) };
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
  // test: a boot or an act that makes a call nobody wrote down.
  w.problems = () => {
    const out = [];
    const unknown = w.slack.unknown();
    if (unknown.length) out.push(`slk asked the fake Slack for what it has no answer to: ${[...new Set(unknown.map((r) => r.method || `${r.verb} ${r.host}${r.path}`))].join(', ')}`);
    const badToken = w.slack.requests.filter((r) => r.badToken);
    if (badToken.length) out.push(`${badToken.length} requests carried a token or a cookie that is not this run's invented one, or none`);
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
    if (w.doctor?.ok) {
      const again = await w.examine({ full: false }).catch((e) => ({ lines: [`FAIL  the doctor could not look again: ${e.message}`] }));
      const failed = again.lines.filter((l) => !l.startsWith('PASS'));
      for (const line of failed) say(line);
      if (failed.length) problems.push(`at the test's end the doctor found:\n${failed.join('\n')}`);
      else say(`the doctor, at the test's end: all ${again.lines.length} lines on the run's containers, their networks, command lines, routes, names and authorities pass again`);
    }
    await w.remove();
    if (problems.length) throw new Error(problems.join('\n'));
  });

  w.names = slackNames(workspace.team.domain);
  w.token = `xoxc-behavior-invented-${run}`;
  w.cookie = `xoxd-behavior-invented-${run}`;
  const certs = makeCerts(path.join(dir, 'certs'), run, w.names);

  // Docker: one network, a volume, the fake Slack's container, slk's.
  // The network has no route out (--internal) and no gateway address, so
  // not even a port another container publishes answers on it; docker 28
  // is the first that can make one so, and the doctor refuses any other.
  // Each carries the run's label and no other, so nothing that sweeps a
  // role's containers takes these for its own.
  const labels = ['--label', `slk.behavior=${run}`];
  // Neither container needs a capability: nothing in them changes a
  // route, opens a raw socket or gains a privilege.
  const confined = ['--init', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'];
  w.make = async (kind, n, args) => {
    w.ledger.record(kind, n);
    await docker(args);
  };
  w.labels = labels;
  w.net = name('net');
  w.volume = name('state');
  w.fake = name('fake');
  w.container = name('slk');
  await Promise.all([
    w.make('network', w.net, ['network', 'create', '--internal', '-o', 'com.docker.network.bridge.gateway_mode_ipv4=isolated', ...labels, w.net]),
    w.make('volume', w.volume, ['volume', 'create', ...labels, w.volume]),
  ]);
  // The slk container's variables: only the ones named here.
  w.env = {
    XDG_CONFIG_HOME: `${STATE}/xdg/config`,
    XDG_DATA_HOME: `${STATE}/xdg/data`,
    XDG_CACHE_HOME: `${STATE}/xdg/cache`,
    HOME: `${STATE}/home`,
    SSL_CERT_FILE: `${TRUST}/ca.pem`,
    SSL_CERT_DIR: `${TRUST}/no-certs`,
    TZ: 'UTC',
    LANG: 'C.UTF-8',
  };
  // What each container of the run is given, which the doctor compares
  // with what docker says it has.
  const fakeSource = path.join(repo, 'behavior/harness/fake-slack');
  w.expect = {
    [w.fake]: { role: 'the fake Slack\'s container', does: 'the fake Slack', command: ['node', `${FAKE}/main.mjs`], mounts: [`bind:${fakeSource}->${FAKE}:ro`], env: {} },
    [w.container]: { role: 'the slk container', does: 'nothing until the test starts slk in it', command: ['sleep', 'infinity'], mounts: [`bind:${bin}->${BIN}:ro`, `volume:${w.volume}->${STATE}:rw`], env: w.env },
  };
  // The fake Slack: Slack's names are its names on the run's network. It
  // mounts its own source, read-only, and is spoken to through the docker
  // client's input and output (remote.mjs).
  w.ledger.record('container', w.fake);
  const fakeStarts = connectFakeSlack({
    runArgs: [
      'run', '-i', '--name', w.fake, ...labels, ...confined, '--network', w.net, ...w.names.flatMap((n) => ['--network-alias', n]),
      '--mount', `type=bind,source=${fakeSource},target=${FAKE},readonly`, '-w', '/', IMAGE, ...w.expect[w.fake].command,
    ],
    start: { key: certs.key, cert: certs.cert, data: workspace, names: w.names, token: w.token, cookie: w.cookie, run },
  });
  // The slk container: the same network, two mounts (the binary,
  // read-only, and the run's own volume).
  const slkStarts = w.make('container', w.container, [
    'run', '-d', '--name', w.container, ...labels, ...confined, '--network', w.net,
    '--mount', `type=bind,source=${bin},target=${BIN},readonly`,
    '--mount', `type=volume,source=${w.volume},target=${STATE}`,
    ...Object.entries(w.env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
    '-w', '/', IMAGE, ...w.expect[w.container].command,
  ]);
  [w.slack] = await Promise.all([fakeStarts, slkStarts]);
  w.workspace = w.slack.workspace;
  if (w.slack.broken) say(`BROKEN ON PURPOSE: ${w.slack.broken} (SLK_BEHAVIOR_BREAK)`);

  // exec runs a command in the slk container and answers its output.
  w.exec = (args, opts = {}) => docker(['exec', ...(opts.input !== undefined ? ['-i'] : []), ...(opts.flags || []), w.container, ...args], opts);
  w.write = (file, text) => w.exec(['sh', '-c', `mkdir -p "$(dirname "$1")" && cat >"$1"`, 'sh', file], { input: text });

  // Trust: the run's authority alone. Every other authority in the
  // container is deleted, and the doctor checks that none is left.
  await w.exec(['sh', '-c', `rm -rf ${SYSTEM_TRUST.join(' ')} && mkdir -p ${TRUST}/no-certs`]);
  await w.write(`${TRUST}/ca.pem`, certs.ca);

  // The doctor proves each barrier before slk starts, or stops the run.
  w.examine = ({ full = true } = {}) => doctor(w, { full, systemTrust: SYSTEM_TRUST, image: IMAGE, state: STATE, binary: BIN, ownerAppPort: OWNER_APP_PORT });
  w.doctor = await w.examine();
  for (const line of w.doctor.lines) say(line);
  if (!w.doctor.ok) throw new Error(`the doctor refused to start slk:\n${w.doctor.lines.filter((l) => l.startsWith('FAIL')).join('\n')}`);

  // The volume's only contents: an invented token. slk starts with no
  // config file, as on a machine where none was ever written.
  const team = w.workspace.team;
  await w.write(`${STATE}/xdg/data/slk/tokens/${team.id}.json`, JSON.stringify({ access_token: w.token, cookie: w.cookie, domain: team.domain, team_id: team.id, team_name: team.name, source: 'browser' }, null, 2));
  await w.exec(['mkdir', '-p', `${STATE}/home`, `${STATE}/work`]);

  // terminal starts slk, the terminal app, in a pty of cols x rows.
  w.terminal = async ({ cols = 160, rows = 48, args = [] } = {}) => {
    const tui = new Terminal(w, { cols, rows });
    await tui.start([BIN, ...args], `${STATE}/work`);
    return tui;
  };

  // gui starts `slk gui` in the agent role and answers { wayIn, appUrl,
  // port, token, log() }: the token address a browser on the Mac opens.
  //
  // No container publishes a port. The page's port on the Mac's loopback
  // is held by this process, which passes each connection into the slk
  // container (docker exec, socat to slk's port there) and nowhere else.
  // slk gui itself listens on every interface of its container (naming
  // its address makes it so), where the run's network holds the fake's
  // container and nothing else.
  // The doctor's lines on it are checked here, and again at the test's
  // end.
  w.gui = async () => {
    const port = await freePort();
    const host = `${PAGE_HOST}:${port}`;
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
    const page = { port, host: PAGE_HOST, into };
    page.close = () => {
      server.close();
      for (const child of passing) child.kill();
    };
    // ask sends one request to the page's port under a host name and
    // answers its status (0: no answer).
    page.ask = (hostName, urlPath = '/') =>
      new Promise((resolve) => {
        const req = http.request({ host: '127.0.0.1', port, path: urlPath, headers: { Host: `${hostName}:${port}` } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', () => resolve(0));
        req.end();
      });
    w.page = page;

    await w.exec(['sh', '-c', `cd ${STATE}/work && exec ${BIN} gui --no-open >${STATE}/work/gui.out 2>&1`], { flags: ['-d', '-e', 'SLK_ROLE=agent', '-e', `SLK_THREAD_PAGE_ADDR=localhost:${port}`] });
    const log = async () => (await w.exec(['cat', `${STATE}/work/gui.out`], { allowFail: true })).stdout;
    const end = Date.now() + 20_000;
    for (;;) {
      if (!page.token) page.token = (await w.exec(['cat', `${STATE}/xdg/data/slk/gui-token`], { allowFail: true })).stdout.trim();
      // Up once the app's name answers at all: 404 is its answer to a
      // request with no cookie.
      if (page.token && (await page.ask(PAGE_HOST)) === 404) break;
      if (Date.now() > end) throw new Error(`slk gui did not serve at ${host} within 20 s. Its output:\n${await log()}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    const lines = (await w.examine({ full: false })).lines.filter((l) => l.includes(' page: '));
    for (const line of lines) say(line);
    if (!lines.length || lines.some((l) => !l.startsWith('PASS'))) throw new Error(`the doctor refused to hand out the page's address:\n${lines.filter((l) => !l.startsWith('PASS')).join('\n')}`);
    return { wayIn: `http://${host}/${page.token}/`, appUrl: `http://${host}/`, port, token: page.token, log };
  };

  say(`world ${run} ready in ${((Date.now() - w.started) / 1000).toFixed(1)} s`);
  w.ready = true;
  return w;
}
