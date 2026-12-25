// The doctor must be seen to refuse. This makes a world the doctor
// passed, never starts slk in it, breaks one barrier at a time in that
// world's own containers, and looks for the doctor's FAIL on each.
import assert from 'node:assert/strict';
import test from 'node:test';
import { world, IMAGE } from '../world.mjs';
import { docker } from '../docker.mjs';
import { inside } from '../inside.mjs';
import { makeCerts } from '../certs.mjs';

test('the doctor fails each barrier that is broken', async (t) => {
  const w = await world(t);
  assert.equal(w.doctor.ok, true);
  const fails = async (opts) => (await w.examine(opts)).lines.filter((l) => l.startsWith('FAIL'));
  const expectFail = (lines, what) => assert.ok(lines.some((l) => l.includes(what)), `the doctor says FAIL for "${what}"; it said:\n${lines.join('\n') || '(no FAIL)'}`);

  // A network with a route out, made for this test and removed with the
  // world: joining it is how a container of the run would get a way out.
  const out = `slk-behavior-${w.run}-out`;
  await inside(w).make('network', out, ['network', 'create', ...inside(w).labels, out]);

  for (const [container, role] of [[w.container, 'the slk container'], [w.fake, 'the fake Slack\'s container']]) {
    await t.test(`a route out of ${role}`, async () => {
      await docker(['network', 'connect', out, container]);
      const lines = await fails();
      // What runs again at the end of every test finds it too.
      const again = await fails({ full: false });
      await docker(['network', 'disconnect', out, container]);
      for (const found of [lines, again]) {
        expectFail(found, `${role} is on one network`);
        expectFail(found, `${role} has no default route`);
      }
      expectFail(lines, `from ${role}, a connection to 1.1.1.1 port 443 or 8.8.8.8 port 53 fails`);
      expectFail(lines, `from ${role}, a listener opened for this check on the Mac's loopback`);
      // The joined network has a gateway address: something is there.
      expectFail(lines, `from ${role}, something is at two addresses of ${role}'s networks and no other`);
    });
  }

  for (const [container, role] of [[w.container, 'the slk container'], [w.fake, 'the fake Slack\'s container']]) {
    await t.test(`${role} with no limit on its processes`, async () => {
      await docker(['update', '--pids-limit', '-1', container]);
      const lines = await fails();
      const again = await fails({ full: false });
      await docker(['update', '--pids-limit', String(w.limits.processes), container]);
      for (const found of [lines, again]) expectFail(found, `${role} may use no more than`);
      assert.deepEqual(await fails({ full: false }), [], 'with the limit back, the lines pass again');
    });
  }

  await t.test('a third container with the run\'s label', async () => {
    const third = `slk-behavior-${w.run}-third`;
    await inside(w).make('container', third, ['run', '-d', '--name', third, ...inside(w).labels, '--network', 'none', IMAGE, 'sleep', 'infinity']);
    const again = await fails({ full: false });
    await docker(['rm', '-f', third]);
    expectFail(again, 'the run\'s containers are the fake Slack\'s and slk\'s, both running, and no other');
  });

  await t.test('a volume that is not empty', async () => {
    await w.exec(['touch', '/state/left-by-an-earlier-run']);
    const lines = await fails();
    await w.exec(['rm', '/state/left-by-an-earlier-run']);
    expectFail(lines, 'volume is empty before slk starts');
  });

  await t.test('a second authority beside the run\'s own', async () => {
    const other = makeCerts(`${w.dir}/other-authority`, `${w.run}-other`, w.names);
    const own = (await w.exec(['cat', '/run/slk-behavior/ca.pem'])).stdout;
    await w.write('/run/slk-behavior/ca.pem', own + other.ca);
    const lines = await fails();
    const again = await fails({ full: false });
    await w.write('/run/slk-behavior/ca.pem', own);
    for (const found of [lines, again]) expectFail(found, 'SSL_CERT_FILE holds one certificate');
  });

  // One of the folders and one of the files Go reads authorities from
  // when no variable names another.
  for (const file of ['/etc/ssl/certs/other.pem', '/etc/ssl/ca-bundle.pem']) {
    await t.test(`an authority in the system's store, at ${file}`, async () => {
      const other = makeCerts(`${w.dir}/system-authority`, `${w.run}-system`, w.names);
      await w.write(file, other.ca);
      const lines = await fails();
      const again = await fails({ full: false });
      await w.exec(['rm', '-rf', '/etc/ssl/certs', file]);
      for (const found of [lines, again]) expectFail(found, 'holds no certificate authority of the system');
    });
  }

  // A name of Slack's that the fake does not answer to, given an address
  // in the slk container: what a wider alias or a stray hosts line would do.
  await t.test('a Slack name off the list that resolves', async () => {
    const hosts = (await w.exec(['cat', '/etc/hosts'])).stdout;
    await w.write('/etc/hosts', `${hosts}203.0.113.7 hooks.slack.com\n`);
    const lines = await fails();
    const again = await fails({ full: false });
    await w.write('/etc/hosts', hosts);
    for (const found of [lines, again]) expectFail(found, 'names the fake does not answer to');
  });

  // A name the doctor asks for on neither list: the line on what
  // /etc/hosts holds covers every name at once.
  await t.test('a name on no list of the doctor\'s that /etc/hosts gives an address', async () => {
    const hosts = (await w.exec(['cat', '/etc/hosts'])).stdout;
    await w.write('/etc/hosts', `${hosts}203.0.113.7 upload.slack.com\n`);
    const lines = await fails();
    const again = await fails({ full: false });
    await w.write('/etc/hosts', hosts);
    for (const found of [lines, again]) expectFail(found, '/etc/hosts names localhost and the container itself and nothing else');
  });

  // Each break was undone: the doctor finds nothing else. (The volume
  // holds the invented token by now, which the world wrote once the
  // doctor had passed.)
  assert.deepEqual((await fails()).filter((l) => !l.includes('volume is empty before slk starts')), []);
});

// HELD keeps the port the doctor's scan asks for (9) from refusing, in
// the container it runs in: it listens there with room for one waiting
// connection, makes that one itself and never takes it, so the kernel
// drops every later one unanswered, as a busy machine's late refusal
// looks to the scan. It writes its own pid to /tmp/port-held once the
// port is held, waits for the first connection the kernel drops (the
// scan's), and lets go the given number of seconds after it: the port
// refuses again.
const HELD = `
import os, socket, sys, time
def drops():
    names, values = [line.split() for line in open("/proc/net/netstat") if line.startswith("TcpExt:")]
    return int(values[names.index("ListenDrops")])
listener = socket.socket()
listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
listener.bind(("0.0.0.0", 9))
listener.listen(0)
waiting = socket.create_connection(("127.0.0.1", 9))
before = drops()
open("/tmp/port-held", "w").write(str(os.getpid()))
while drops() == before:
    time.sleep(0.02)
time.sleep(float(sys.argv[1]))
os.remove("/tmp/port-held")
`;

// The scan's proof that it can tell an address with something at it from
// one with nothing is each container of the run refusing. On a busy
// machine a refusal can come after the scan's wait, and the doctor then
// scans again and waits longer; it passes only on a scan that had the
// proof, and what is at any other address fails it whenever it is seen.
test('the doctor\'s scan waits for a refusal that comes late, fails without it, and fails for an address that is no container\'s of the run', async (t) => {
  const w = await world(t);
  const line = 'something is at two addresses';
  const scans = async () => (await w.examine()).lines.filter((l) => l.includes(line));
  const held = async () => (await w.exec(['cat', '/tmp/port-held'], { allowFail: true })).stdout.trim();
  const hold = async (seconds) => {
    await w.exec(['python3', '-I', '-c', HELD, String(seconds)], { detach: true });
    for (let i = 0; !(await held()); i++) {
      assert.ok(i < 100, 'the slk container\'s port 9 was never held');
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const letGo = async () => {
    const pid = await held();
    if (pid) await w.exec(['sh', '-c', `kill ${Number(pid)}; rm -f /tmp/port-held`]);
  };
  const address = async (container) => (await docker(['inspect', '--format', `{{(index .NetworkSettings.Networks "${w.net}").IPAddress}}`, container])).stdout.trim();
  const slk = await address(w.container);

  await t.test('a refusal that comes a second and a half after the scan began', async () => {
    await hold(1.5);
    const lines = await scans();
    await letGo();
    assert.deepEqual(lines.map((l) => l.slice(0, 4)), ['PASS', 'PASS'], `the doctor passes both scans; it said:\n${lines.join('\n')}`);
    assert.ok(lines.some((l) => /tried [23] times/.test(l)), `a scan was made again; the doctor said:\n${lines.join('\n')}`);
  });

  await t.test('a refusal that does not come', async () => {
    await hold(60);
    const lines = await scans();
    await letGo();
    assert.deepEqual(lines.map((l) => l.slice(0, 4)), ['FAIL', 'FAIL'], `the doctor fails both scans; it said:\n${lines.join('\n')}`);
    for (const l of lines) assert.ok(l.includes(`tried 3 times`) && l.includes(`no refusal from ${slk}`), l);
  });

  // A container on the run's network that is none of the run's two:
  // the scan finds its address whether or not a refusal comes late.
  await t.test('a third address on the run\'s network, with a refusal that comes late and with none late', async () => {
    const third = `slk-behavior-${w.run}-at-a-third-address`;
    await inside(w).make('container', third, ['run', '-d', '--name', third, '--cap-drop', 'ALL', '--network', w.net, IMAGE, 'sleep', 'infinity']);
    const at = await address(third);
    await hold(1.5);
    const late = await scans();
    await letGo();
    const none = await scans();
    await docker(['rm', '-f', third]);
    for (const lines of [late, none]) {
      assert.deepEqual(lines.map((l) => l.slice(0, 4)), ['FAIL', 'FAIL'], `the doctor fails both scans; it said:\n${lines.join('\n')}`);
      for (const l of lines) assert.ok(l.includes(`something is at ${at}`), l);
    }
  });

  const after = await scans();
  assert.deepEqual(after.map((l) => l.slice(0, 4)), ['PASS', 'PASS'], after.join('\n'));
  assert.ok(after.every((l) => !/ times/.test(l)), `with nothing held, one scan is enough; the doctor said:\n${after.join('\n')}`);
});
