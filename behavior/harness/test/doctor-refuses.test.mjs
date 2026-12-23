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
