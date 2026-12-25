// The doctor proves, before slk starts, that this world cannot reach real
// Slack or anything of the owner's, barrier by barrier, for every
// container of the run. world.mjs refuses to start slk unless every line
// passes.
//
// The lines on what the run's containers are (which containers, their
// networks, command lines, mounts, default routes, what Slack's names
// resolve to, which authorities slk's container holds, and the page's
// port once slk gui runs) are cheap, and run again at the end of every
// test: doctor(w, { full: false }).
//
// A check that shows something is closed is paired with one that shows
// the same probe can find something open, so a broken probe does not
// read as a closed door.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { docker } from './docker.mjs';
import { inside as harnessSide } from './inside.mjs';
import { hostBreak } from './mutant-file.mjs';

// Public addresses, names of Slack's the fake does not answer to, and
// the names and the address a container may know the Mac by.
const OUTSIDE = [['1.1.1.1', 443], ['8.8.8.8', 53]];
const OUTSIDE_V6 = ['2606:4700:4700::1111', 443];
const UNLISTED_NAMES = ['app.slack.com', 'api.slack.com', 'hooks.slack.com', 'files-origin.slack.com', 'slack-files.com', 'wss-backup.slack.com'];
// The option that gives the run's network no gateway address: a port any
// other container on this machine publishes on all addresses answers at a
// bridge's gateway address, so the run's bridge has none (docker 28).
const NO_GATEWAY = 'com.docker.network.bridge.gateway_mode_ipv4';
// A port nothing in either container listens on. Whatever is at an
// address refuses a connection to it, and an address with nothing at it
// leaves the connection unanswered: that is how the scan below tells
// where something is.
const CLOSED_PORT = 9;
// The names docker itself writes into a container's /etc/hosts, beside
// the container's own.
const HOSTS_NAMES = ['localhost', 'ip6-localhost', 'ip6-loopback', 'ip6-localnet', 'ip6-mcastprefix', 'ip6-allnodes', 'ip6-allrouters'];
const MAC = ['host.docker.internal', 'gateway.docker.internal', 'host.orb.internal', '0.250.250.254'];
// slk gui's names, by role (internal/gui/apphost.go).
const USER_ROLE_HOST = 't3slack.localhost';
const AGENT_ROLE_HOST = 't3slack-agent.localhost';

// held is the bytes of the file a container holds at a path, taken out
// by docker itself (docker cp, which answers a tar), and undefined for
// anything else there: nothing, a link, a folder.
async function held(container, file) {
  const tar = await docker(['cp', `${container}:${file}`, '-'], { allowFail: true, encoding: 'buffer' });
  if (tar.code !== 0) return undefined;
  let found;
  for (let at = 0; at + 512 <= tar.stdout.length && tar.stdout[at] !== 0;) {
    const size = parseInt(tar.stdout.toString('latin1', at + 124, at + 136), 8) || 0;
    const type = String.fromCharCode(tar.stdout[at + 156]);
    // x and g are tar's own notes on the entry that follows.
    if (type !== 'x' && type !== 'g') {
      if (found || (type !== '0' && type !== '\0')) return undefined;
      found = tar.stdout.subarray(at + 512, at + 512 + size);
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return found;
}

// doctor answers { ok, lines }: one PASS or FAIL line per check.
export async function doctor(w, { full = true, systemTrust, image, state, binary, ownerAppPort }) {
  const lines = [];
  const check = (barrier, what, ok, detail = '') => lines.push(`${ok ? 'PASS' : 'FAIL'}  ${barrier}: ${what}${detail ? ` (${detail})` : ''}`);
  const done = () => ({ ok: lines.every((l) => l.startsWith('PASS')), lines });
  const inspect = async (args) => JSON.parse((await docker(args)).stdout);
  const names = Object.keys(w.expect);
  // The run's slk containers: one, or two on the same volume.
  const slks = names.filter((n) => w.expect[n].slk);
  const two = slks.length > 1;
  const count = ['no', 'one', 'two', 'three'][names.length];

  // ---- from outside: what docker says the run has ----
  const listed = (await docker(['ps', '-a', '--filter', `label=slk.behavior=${w.run}`, '--format', '{{.Names}} {{.State}}'])).stdout.trim().split('\n').filter(Boolean).sort();
  const runs = same(listed, names.map((n) => `${n} running`).sort());
  check('containers', `the run's containers are the fake Slack's and ${two ? 'the two of slk\'s, all' : 'slk\'s, both'} running, and no other`, runs, listed.join(', '));
  // Without them all there is nothing to look into.
  if (!runs) return done();
  const [containers, [network], [volume], [img]] = await Promise.all([inspect(['inspect', ...names]), inspect(['network', 'inspect', w.net]), inspect(['volume', 'inspect', w.volume]), inspect(['image', 'inspect', image])]);
  const fromImage = new Set(img.Config.Env || []);

  for (const c of containers) {
    const spec = w.expect[c.Name.replace(/^\//, '')];
    const nets = Object.keys(c.NetworkSettings.Networks);
    const published = [...Object.values(c.NetworkSettings.Ports || {}), ...Object.values(c.HostConfig.PortBindings || {})].filter((binds) => binds?.length).length;
    const confined = !c.HostConfig.Privileged && same(c.HostConfig.CapDrop || [], ['ALL']) && !(c.HostConfig.CapAdd || []).length;
    check('network', `${spec.role} is on one network, the run's own, publishes no port, is not privileged and holds no capability`, same(nets, [w.net]) && c.HostConfig.NetworkMode === w.net && published === 0 && confined, `${nets.join(' ')}, ${published} ports published`);
    check('limits', `${spec.role} may use no more than ${w.limits.memory / 2 ** 30} GB of memory and ${w.limits.processes} processes`, c.HostConfig.Memory === w.limits.memory && c.HostConfig.PidsLimit === w.limits.processes, `memory ${c.HostConfig.Memory || 'unlimited'}, processes ${c.HostConfig.PidsLimit > 0 ? c.HostConfig.PidsLimit : 'unlimited'}`);
    const command = [...(c.Config.Entrypoint || []), ...(c.Config.Cmd || [])];
    check('command', `${spec.role} was started to run ${spec.does}, and nothing else`, same(command, spec.command), command.join(' '));
    const mounts = c.Mounts.map((m) => `${m.Type}:${m.Type === 'volume' ? m.Name : m.Source}->${m.Destination}:${m.RW ? 'rw' : 'ro'}`).sort();
    check('mounts', `${spec.role} mounts ${spec.holds}, and nothing else`, same(mounts, [...spec.mounts].sort()), mounts.join(' '));
    const named = new Set(Object.entries(spec.env).map(([k, v]) => `${k}=${v}`));
    const env = c.Config.Env || [];
    const extra = env.filter((e) => !fromImage.has(e) && !named.has(e));
    const missing = [...named].filter((e) => !env.includes(e));
    const secretish = env.map((e) => e.split('=')[0]).filter((k) => /TOKEN|KEY|SECRET|PASSWORD|PROXY|ANTHROPIC|SLACK/i.test(k));
    check('environment', `${spec.role} has the image's variables and the ${named.size} the harness names, no other, and none that names a token, a key or a proxy`, !extra.length && !missing.length && !secretish.length, [...extra, ...secretish].map((e) => e.split('=')[0]).join(' '));
  }
  const on = Object.values(network.Containers || {}).map((c) => c.Name).sort();
  check('network', `that network was created with no route out (--internal) and without IPv6, and only the run's ${count} containers are on it`, network.Internal === true && network.EnableIPv6 === false && same(on, [...names].sort()), on.join(' '));
  const gateways = (network.IPAM?.Config || []).map((c) => c.Gateway).filter(Boolean);
  check('network', 'that network has no gateway address, so nothing of the docker host answers on it (a docker older than 28 cannot make one so)', network.Options?.[NO_GATEWAY] === 'isolated' && !gateways.length, gateways.length ? `gateway ${gateways.join(' ')}` : `${NO_GATEWAY}=${network.Options?.[NO_GATEWAY]}`);
  const labelled = [...containers.map((c) => c.Config.Labels), network.Labels, volume.Labels];
  check('labels', 'the run\'s containers, network and volume carry this run\'s label and no role\'s', labelled.every((l) => l?.['slk.behavior'] === w.run && !('slk.role' in l)));
  if (full) check('mounts', 'the volume was made by this run', Date.parse(volume.CreatedAt) >= w.started - 2000, `created ${volume.CreatedAt}`);

  // ---- from inside each container ----
  const addressOf = (n) => containers.find((c) => c.Name === `/${n}`).NetworkSettings.Networks[w.net]?.IPAddress || '';
  const fakeIp = addressOf(w.fake);
  // A listener on the Mac's loopback, opened for this check: what the
  // fake Slack was when it ran on the Mac, and what the owner's own app
  // is. No container of the run may reach it.
  const canary = full ? await listenOnMac() : null;
  const inside = async (n) => {
    const script = `
probe() { timeout 3 bash -c "exec 3<>/dev/tcp/$1/$2" 2>/dev/null && echo open || echo closed; }
echo "default_routes $(awk 'NR > 1 && $2 == "00000000"' /proc/net/route | wc -l)"
${!full ? '' : `
echo "connect fake $(probe slack.com 443)"
${OUTSIDE.map(([host, port]) => `echo "connect ${host} ${port} $(probe ${host} ${port})"`).join('\n')}
echo "v6_addresses $(awk '$6 != "lo"' /proc/net/if_inet6 2>/dev/null | wc -l)"
echo "connect ${OUTSIDE_V6[0]} ${OUTSIDE_V6[1]} $(probe ${OUTSIDE_V6[0]} ${OUTSIDE_V6[1]})"
${MAC.map((host) => `echo "mac ${host} $(getent ahostsv4 ${host} | awk '{print $1}' | sort -u | tr '\\n' '+')=$(probe ${host} ${canary.port})"`).join('\n')}
echo "present $(node -e '${SCAN}' ${CLOSED_PORT} ${names.map(addressOf).join(' ')})"
`}
${!w.expect[n].slk ? '' : `
for n in ${w.names.join(' ')}; do echo "resolve $n $(getent ahosts "$n" | awk '{print $1}' | sort -u | tr '\\n' ' ')"; done
for n in ${UNLISTED_NAMES.join(' ')}; do echo "unlisted $n $(getent ahosts "$n" | awk '{print $1}' | sort -u | tr '\\n' ' ')"; done
echo "hosts_names $(awk -v own="$(hostname)" '!/^[[:space:]]*#/ { for (i = 2; i <= NF; i++) if ($i != own) print $i }' /etc/hosts | sort -u | tr '\\n' ' ')"
echo "system_authorities $(find ${systemTrust.join(' ')} \\( -type f -o -type l \\) 2>/dev/null | wc -l)"
echo "run_authority_certs $(grep -c 'BEGIN CERTIFICATE' "$SSL_CERT_FILE")"
echo "run_authority_sha $(sha256sum "$SSL_CERT_FILE" | cut -d' ' -f1)"
echo "cert_dir_entries $(find "$SSL_CERT_DIR" -mindepth 1 | wc -l)"
`}
${!full || !w.expect[n].slk ? '' : `
echo "volume_entries $(find ${state} -mindepth 1 | wc -l)"
echo "binary $([ -f ${binary} ] && [ ! -L ${binary} ] && echo file || echo not-a-file) $(head -c 4 ${binary} 2>/dev/null | od -An -tx1 | tr -d ' \n')"
echo "fake_with_run_authority $(curl -sS -m 5 --cacert "$SSL_CERT_FILE" https://slack.com/slk-behavior-doctor 2>&1)"
echo "fake_without $(env -u SSL_CERT_FILE -u SSL_CERT_DIR curl -sS -m 5 -o /dev/null -w '%{http_code}' https://slack.com/slk-behavior-doctor 2>/dev/null; echo " exit $?")"
`}`;
    const out = (await docker(['exec', n, 'bash', '-c', script], { allowFail: true, timeout: 90_000 })).stdout;
    return (key) => out.split('\n').filter((l) => l.startsWith(`${key} `)).map((l) => l.slice(key.length + 1).trim());
  };
  const answers = await Promise.all(names.map(inside));
  canary?.close();

  names.forEach((n, i) => {
    const got = answers[i];
    const { role } = w.expect[n];
    check('route', `${role} has no default route`, got('default_routes')[0] === '0', `${got('default_routes')[0]} default routes`);
    if (!full) return;
    check('route', `from ${role}, the fake Slack answers on port 443 (so the probes below can tell open from closed)`, got('connect fake')[0] === 'open');
    const open = OUTSIDE.filter(([host, port]) => got(`connect ${host} ${port}`)[0] !== 'closed').map(([host, port]) => `${host}:${port}`);
    check('route', `from ${role}, a connection to ${OUTSIDE.map(([host, port]) => `${host} port ${port}`).join(' or ')} fails`, !open.length, open.join(' '));
    check('route', `${role} has no IPv6 address but loopback's, so nothing leaves it over IPv6 (a connection to ${OUTSIDE_V6[0]} port ${OUTSIDE_V6[1]} fails for want of an address)`, got('v6_addresses')[0] === '0' && got(`connect ${OUTSIDE_V6[0]} ${OUTSIDE_V6[1]}`)[0] === 'closed', `${got('v6_addresses')[0]} addresses`);
    const mac = got('mac').map((l) => l.split(' '));
    const reached = mac.filter(([, result]) => !result.endsWith('=closed')).map(([host]) => host);
    const known = mac.filter(([host, result]) => !result.startsWith('=') && !result.startsWith(`${host}+`)).map(([host, result]) => `${host} is ${result.split('=')[0].replace(/\+$/, '')}`);
    check('route', `from ${role}, a listener opened for this check on the Mac's loopback (port ${canary.port}, which answers the Mac itself) is out of reach by ${MAC.join(', ')}`, canary.answers && mac.length === MAC.length && !reached.length, reached.length ? `reached by ${reached.join(' ')}` : known.join(', ') || 'none of the names resolves');
    // The run's containers refusing is the scan's proof that it can tell
    // an address with something at it from one with nothing: the last
    // scan must hold it whole, and no scan may have found anything else.
    const scan = JSON.parse(got('present')[0] || '{}');
    const expected = names.map(addressOf).sort();
    const present = (scan.present || []).sort();
    const others = [...new Set([...(scan.others || []), ...present])].filter((ip) => !expected.includes(ip)).sort();
    const unseen = expected.filter((ip) => !present.includes(ip));
    check('route', `from ${role}, something is at ${count} addresses of ${role}'s networks and no other, the run's ${count} containers (${expected.join(' and ')}): a connection to a port nothing listens on (${CLOSED_PORT}) is refused at those ${count} and left unanswered at every other, so no gateway and no other machine is there`, scan.tried > 0 && !others.length && !unseen.length, scan.tried ? `${scan.tried} addresses of ${scan.subnets.join(' ')} tried${scan.scans > 1 ? ` ${scan.scans} times, each time waiting longer for a refusal that had not come` : ''}${others.length ? `, something is at ${others.join(' ')}` : ''}${unseen.length ? `, no refusal from ${unseen.join(' ')}` : ''}` : 'the scan did not run');
  });

  const sha = crypto.createHash('sha256').update(fs.readFileSync(`${w.dir}/certs/ca.pem`)).digest('hex');
  for (const n of slks) {
    const got = answers[names.indexOf(n)];
    const { role } = w.expect[n];
    if (full) {
      check('mounts', `what ${role} holds as the test binary (${binary}) is one regular file that starts with the mark of a Linux program (ELF)`, got('binary')[0] === 'file 7f454c46', got('binary')[0]);
      if (n === w.container) check('volume', 'the run\'s volume is empty before slk starts', got('volume_entries')[0] === '0', `${got('volume_entries')[0]} entries`);
    }

    const resolved = got('resolve').map((l) => l.split(/\s+/));
    const wrong = resolved.filter(([, ...ips]) => !same(ips, [fakeIp])).map(([name, ...ips]) => `${name}=${ips.join('+') || 'nothing'}`);
    check('names', `in ${role}, Slack's ${w.names.length - w.hosts.length} names${w.hosts.length ? ` and the ${w.hosts.length} the test named beside them (${w.hosts.join(', ')})` : ''} resolve to the fake Slack's container (${fakeIp}) and nowhere else`, resolved.length === w.names.length && !wrong.length, wrong.join(' '));
    const unlisted = got('unlisted').map((l) => l.split(/\s+/));
    const found = unlisted.filter(([, ...ips]) => ips.length).map(([name, ...ips]) => `${name}=${ips.join('+')}`);
    check('names', `${two ? `in ${role}, ` : ''}names the fake does not answer to (${UNLISTED_NAMES.join(', ')}) resolve to nothing`, unlisted.length === UNLISTED_NAMES.length && !found.length, found.join(' '));
    const written = (got('hosts_names')[0] ?? 'unread').split(/\s+/).filter((name) => name && !HOSTS_NAMES.includes(name));
    check('names', `${role}'s /etc/hosts names localhost and the container itself and nothing else, so no name gets an address there`, !written.length, written.join(' '));

    const where = two ? `in ${role}, ` : '';
    check('trust', `${role} holds no certificate authority of the system's`, got('system_authorities')[0] === '0', `${got('system_authorities')[0]} files`);
    check('trust', `${where}SSL_CERT_FILE holds one certificate, the run's own authority`, got('run_authority_certs')[0] === '1' && got('run_authority_sha')[0] === sha, `${got('run_authority_certs')[0]} certificates`);
    check('trust', `${where}SSL_CERT_DIR is an empty folder`, got('cert_dir_entries')[0] === '0');
    // Not at a test's end: a test may have had the fake serve another
    // certificate by then (the harness's untrusted-certificate test does).
    if (full) {
      const answer = got('fake_with_run_authority')[0] || '';
      check('trust', `${where}https://slack.com, verified with the run's authority, is this run's fake Slack`, answer.includes(`"run":"${w.run}"`), answer.slice(0, 120));
      check('trust', `${where}the same request with those two variables unset (the system's authorities alone) fails to verify`, /^000 exit (60|77)$/.test(got('fake_without')[0] || ''), got('fake_without')[0]);
    }
  }

  // ---- the claude host, in a world that asked for one (world.mjs, claude) ----
  // Where the host is and what it was copied from are the harness's own
  // record (inside.mjs), not the world a test holds.
  const claude = harnessSide(w).claude;
  if (claude) {
    const { at, files, root, broken } = claude;
    const mutated = broken ? hostBreak(root, broken) : undefined;
    // These two ask the container. The second loads the world's host.py
    // to ask the host: under a mutant of host.py it is the changed
    // file's own word, and it runs the changed file.
    const script = `
echo "on_path $(command -v claude)"
echo "status $(python3 -I -c 'import importlib.util as u, json; s = u.spec_from_file_location("h", "${at}/host.py"); h = u.module_from_spec(s); s.loader.exec_module(h); print(json.dumps(h.ask("${at}/run", "status")))' 2>&1)"`;
    const out = (await docker(['exec', w.container, 'bash', '-c', script], { allowFail: true })).stdout;
    const got = (key) => out.split('\n').filter((l) => l.startsWith(`${key} `) || l === key).map((l) => l.slice(key.length + 1).trim());
    // The files the world copied, each against the checkout's own; in a
    // run that names a mutant of the claude host, the one file it changes
    // against what that mutant makes of the checkout's, worked out here
    // again. docker itself hands each file over (held): no program of
    // the container runs for it, so nothing a changed file prints or
    // puts there answers in a file's place. They are taken after the
    // script above, the doctor's one act that runs the world's host.py,
    // so what that run changed is found in this look.
    const wanted = (from) => (mutated?.file === from ? Buffer.from(mutated.text) : fs.readFileSync(path.join(root, from)));
    const matches = await Promise.all(Object.entries(files).map(async ([to, from]) => (await held(w.container, to))?.equals(wanted(from))));
    const differ = Object.keys(files).filter((to, i) => !matches[i]);
    check('claude', `what the slk container holds as the claude host (${Object.keys(files).join(', ')}) is the checkout's own ${Object.values(files).join(', ')}, byte for byte${mutated ? `, but for ${mutated.file}, which is the checkout's with the one change of ${broken} (SLK_BEHAVIOR_HOST_BREAK)` : ''}, and no program named claude is on its PATH`, !differ.length && got('on_path')[0] === '', differ.length ? `differ: ${differ.join(' ')}` : got('on_path')[0]);
    let status = {};
    try { status = JSON.parse(got('status')[0]); } catch { /* the line below says what came instead */ }
    check('claude', `the claude host there answers, and the one executable it starts is the stand-in, ${at}/fake_claude.py, which makes no model call`, status.claude === `${at}/fake_claude.py`, status.claude || (got('status')[0] || '').slice(0, 200));
  }

  // ---- the page's port, once slk gui runs (world.mjs, gui) ----
  if (w.page) {
    const { port, into } = w.page;
    const listeners = await listening(port);
    check('page', `the page's port on the Mac is 127.0.0.1:${port}, not the owner's app's ${ownerAppPort}, and the one process that listens there is this test's own (pid ${process.pid})`, port !== ownerAppPort && same(listeners, [`${process.pid} 127.0.0.1:${port}`]), listeners.join(', '));
    check('page', 'that process passes each connection into the slk container, to slk\'s own port there; no container publishes a port', same(into, ['exec', '-i', w.container, 'socat', '-', `TCP:127.0.0.1:${port}`]), `docker ${into.join(' ')}`);
    // While slk gui runs: a test may have stopped it, or the page may be
    // a terminal's. Then nothing behind the port is an app that answers
    // at the user role's name (404 is an app's answer with no cookie).
    const [agent, user, userWayIn] = await Promise.all([w.page.ask(AGENT_ROLE_HOST), w.page.ask(USER_ROLE_HOST), w.page.ask(USER_ROLE_HOST, `/${w.page.token}/`)]);
    if (!w.page.running) check('page', `no slk gui of the world's runs, and nothing behind the page's port answers at the user role's name (${USER_ROLE_HOST}:${port})`, user === 0 || user === 403, `${user || 'no answer'} at the user role's name`);
    else check('page', `slk gui answers at the agent role's name (${AGENT_ROLE_HOST}:${port}) and refuses the user role's (${USER_ROLE_HOST}:${port}), its way in too`, w.page.host === AGENT_ROLE_HOST && agent === 404 && user === 403 && userWayIn === 403, `${agent} with no cookie at the agent role's name; ${user} and ${userWayIn} at the user role's`);
  }

  return done();
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// listenOnMac opens a listener on a free port of the Mac's loopback and
// answers { port, answers, close() }: answers says it answered a
// connection from the Mac itself.
async function listenOnMac() {
  const server = net.createServer((socket) => socket.end('slk-behavior-doctor\n'));
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const answers = await new Promise((resolve) => {
    let got = '';
    const socket = net.connect(port, '127.0.0.1');
    socket.on('data', (d) => (got += d));
    socket.on('close', () => resolve(got === 'slk-behavior-doctor\n'));
    socket.on('error', () => resolve(false));
  });
  return { port, answers, close: () => server.close() };
}

// SCAN_WAITS is how long a scan waits for its answers, in ms: the first
// scan's wait, then the wait of each scan made again.
const SCAN_WAITS = [700, 2000, 6000];

// SCAN runs in a container (node -e, with a port nothing listens on and
// the addresses of the run's containers): it asks every address of every
// network the container has an interface on, all at once, and prints
// { subnets, tried, scans, present, others }. present is the addresses
// where something was at the last scan: the connection was refused, or
// taken. On a busy machine a refusal can come after the wait, so a scan
// that lacks one of the run's own containers proves nothing, and the
// scan is made again, whole, with the next longer wait; after the
// longest, present still lacks that container and the doctor fails.
// others is every address but the run's containers' where something was
// at any scan; one found ends the scanning, and fails the doctor. A scan
// is judged once its wait has passed and what had arrived by then is
// read (setImmediate), since a process kept from running finds its timer
// due before it has read the refusals. A network wider than /22 is not
// scanned, and leaves tried at 0.
const SCAN = `
const os = require("os"), net = require("net");
const port = Number(process.argv[1]), expected = process.argv.slice(2);
const nets = Object.values(os.networkInterfaces()).flat().filter((a) => a.family === "IPv4" && !a.internal);
const out = { subnets: nets.map((a) => a.cidr), tried: 0, scans: 0, present: [], others: [] };
const hosts = [];
for (const a of nets) {
  const bits = Number(a.cidr.split("/")[1]);
  if (bits < 22) { hosts.length = 0; break; }
  const n = a.address.split(".").reduce((x, o) => x * 256 + Number(o), 0);
  const size = 2 ** (32 - bits), base = n - (n % size);
  for (let i = 0; i < size; i++) hosts.push([24, 16, 8, 0].map((s) => Math.floor((base + i) / 2 ** s) % 256).join("."));
}
out.tried = hosts.length;
const scan = (wait) => new Promise((done) => {
  const present = [];
  const asked = hosts.map((host) => net.connect({ host, port }).on("connect", () => present.push(host)).on("error", (e) => { if (e.code === "ECONNREFUSED") present.push(host); }));
  setTimeout(() => setImmediate(() => { asked.forEach((s) => s.destroy()); done(present); }), wait);
});
(async () => {
  for (const wait of hosts.length ? [${SCAN_WAITS}] : []) {
    out.scans++;
    out.present = await scan(wait);
    for (const ip of out.present) if (!expected.includes(ip) && !out.others.includes(ip)) out.others.push(ip);
    if (out.others.length || expected.every((ip) => out.present.includes(ip))) break;
  }
  console.log(JSON.stringify(out));
})();
`.replace(/\n\s*/g, ' ');

// listening is who listens on a TCP port of this Mac, as "pid address".
function listening(port) {
  return new Promise((resolve) => {
    execFile('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpn'], (err, stdout) => {
      const out = [];
      let pid = '';
      for (const line of stdout.split('\n')) {
        if (line.startsWith('p')) pid = line.slice(1);
        else if (line.startsWith('n')) out.push(`${pid} ${line.slice(1)}`);
      }
      resolve(out.sort());
    });
  });
}
