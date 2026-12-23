import assert from 'node:assert/strict';
import test from 'node:test';
import { docker } from '../docker.mjs';
import { inside } from '../inside.mjs';
import { world } from '../world.mjs';

// A world asked for two slk containers: the doctor looks into the second
// as into the first before slk starts in either, and the two share the
// run's volume and nothing else.
test('a second slk container is sealed as the first, and shares its volume', async (t) => {
  const w = await world(t, { slks: 2 });
  const lines = w.doctor.lines;
  assert.ok(lines.every((l) => l.startsWith('PASS')), 'every line of the doctor passes');
  for (const about of ['network: the second slk container is on one network, the run\'s own, publishes no port', 'mounts: the second slk container mounts the test binary, read-only, and the run\'s own volume, and nothing else', 'route: the second slk container has no default route', 'names: in the second slk container, Slack\'s 7 names resolve to the fake Slack\'s container', 'trust: the second slk container holds no certificate authority of the system\'s']) {
    assert.ok(lines.some((l) => l.includes(about)), `the doctor says: ${about}`);
  }
  assert.ok(lines.some((l) => /something is at three addresses .* the run's three containers/.test(l)), 'the scan finds the three containers and nothing else');

  // One volume: what slk wrote in the first container, the second reads.
  const first = await w.terminal();
  await first.until((s) => s.includes('Connected'), 'slk connected in the first container');
  const second = await w.second.terminal();
  await second.until((s) => s.includes('Connected') && s.includes('Reminder: the floor plan is pinned in the lobby.'), 'slk connected in the second container, on the same data folder');
  assert.equal(await w.second.read(`${w.paths.data}/tokens/${w.workspace.team.id}.json`), await w.read(`${w.paths.data}/tokens/${w.workspace.team.id}.json`));
  await w.slack.until(() => w.slack.openSockets === 2, 'a socket from each slk');
});

// Two slks side by side in one container, as the panes of a role are.
test('two terminals in one container are two slks on one data folder', async (t) => {
  const w = await world(t);
  const one = await w.terminal();
  const two = await w.terminal();
  await one.until((s) => s.includes('Connected'), 'the first slk connected');
  await two.until((s) => s.includes('Connected'), 'the second slk connected');
  await w.slack.until(() => w.slack.openSockets === 2, 'a socket from each slk');
  await one.stop();
  await w.slack.until(() => w.slack.openSockets === 1, 'the first slk\'s socket gone');
  assert.equal(await two.exited(), false, 'the second goes on');
});

// The doctor must be seen to refuse for the second container too.
test('the doctor fails a barrier broken in the second slk container', async (t) => {
  const w = await world(t, { slks: 2 });
  const fails = async (opts) => (await w.examine(opts)).lines.filter((l) => l.startsWith('FAIL'));
  const expectFail = (lines, what) => assert.ok(lines.some((l) => l.includes(what)), `the doctor says FAIL for "${what}"; it said:\n${lines.join('\n') || '(no FAIL)'}`);
  const role = 'the second slk container';

  const out = `slk-behavior-${w.run}-out`;
  await inside(w).make('network', out, ['network', 'create', ...inside(w).labels, out]);
  await docker(['network', 'connect', out, w.second.container]);
  const lines = await fails();
  const again = await fails({ full: false });
  await docker(['network', 'disconnect', out, w.second.container]);
  for (const found of [lines, again]) {
    expectFail(found, `${role} is on one network`);
    expectFail(found, `${role} has no default route`);
  }
  expectFail(lines, `from ${role}, a connection to 1.1.1.1 port 443 or 8.8.8.8 port 53 fails`);
  expectFail(lines, `from ${role}, something is at three addresses of ${role}'s networks and no other`);

  const hosts = (await w.second.exec(['cat', '/etc/hosts'])).stdout;
  await w.second.write('/etc/hosts', `${hosts}203.0.113.7 hooks.slack.com\n`);
  const named = await fails({ full: false });
  await w.second.write('/etc/hosts', hosts);
  expectFail(named, `${role}, names the fake does not answer to`);
  expectFail(named, `${role}'s /etc/hosts names localhost and the container itself and nothing else`);

  assert.deepEqual((await fails()).filter((l) => !l.includes('volume is empty before slk starts')), []);
});
