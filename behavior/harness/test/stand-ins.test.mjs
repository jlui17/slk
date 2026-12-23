// The stand-ins a world can hold beside the fake Slack: a claude host
// that starts the repo's stand-in for claude, and a herdr. Both are
// processes inside the slk container, on its loopback.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hostClient } from '../claude-host.mjs';
import { world } from '../world.mjs';

test('a world with a claude host: the doctor names the stand-in, slk holds a connection to the host, and a session there is the stand-in\'s', async (t) => {
  const w = await world(t, { claude: true });
  const lines = w.doctor.lines.filter((l) => l.includes(' claude: '));
  assert.equal(lines.length, 2);
  assert.ok(lines.every((l) => l.startsWith('PASS')), lines.join('\n'));
  assert.match(lines[0], /is the checkout's own tools\/claude-host\/host\.py, tools\/claude-host\/fake_claude\.py, behavior\/harness\/claude-host-relay\.py, tools\/claude-host\.sh, byte for byte, and no program named claude is on its PATH/);
  assert.match(lines[1], /the one executable it starts is the stand-in, \/claude-host\/fake_claude\.py/);

  // slk gui, told of the host as a launch tells it, connects on its own:
  // one connection to the relay's port is open from then on.
  await w.gui();
  const port = w.claude.port.toString(16).toUpperCase().padStart(4, '0');
  const open = async () => (await w.exec(['sh', '-c', `awk '$3 ~ /:${port}$/ && $4 == "01"' /proc/net/tcp | wc -l`])).stdout.trim();
  const end = Date.now() + 10_000;
  while ((await open()) !== '1') {
    assert.ok(Date.now() < end, `slk gui did not connect to the claude host within 10 s (${await open()} connections to the relay's port)`);
    await new Promise((r) => setTimeout(r, 50));
  }

  // A second client starts a session: what runs is the stand-in, in the
  // world's session folder, and it answers with its script.
  const other = w.claude.client();
  const reply = await other.ask({ op: 'start', key: 'T1/C1/1.0', argv: ['claude'], folder: w.claude.folder, first_message: 'hello there', options: {}, session_id: '11111111-1111-4111-8111-111111111111' });
  assert.equal(reply.ok, true, JSON.stringify(reply));
  await other.until(() => other.events.some((e) => e.line?.type === 'result'), 'the turn\'s result');
  const init = other.events.find((e) => e.line?.subtype === 'init').line;
  assert.equal(init.model, 'fake-model');
  assert.equal(init.cwd, w.claude.folder);
  assert.ok(other.events.some((e) => e.line?.message?.content?.[0]?.text === 'Done. You asked: hello there'));
  other.close();
});

test('a wrong token gets nothing from the claude host, and the doctor fails another claude in the container', async (t) => {
  const w = await world(t, { claude: true });
  const stranger = hostClient(w.container, { port: w.claude.port, token: 'not-the-token' });
  await assert.rejects(stranger.ask({ op: 'status' }), /closed the connection/);

  const fails = async () => (await w.examine({ full: false })).lines.filter((l) => l.startsWith('FAIL'));
  // A program named claude on the PATH.
  await w.write('/usr/local/bin/claude', '#!/bin/sh\n');
  await w.exec(['chmod', '+x', '/usr/local/bin/claude']);
  assert.match((await fails()).join('\n'), /no program named claude is on its PATH \(\/usr\/local\/bin\/claude\)/);
  await w.exec(['rm', '/usr/local/bin/claude']);
  // A stand-in that is not the checkout's.
  const standIn = await w.read('/claude-host/fake_claude.py');
  await w.write('/claude-host/fake_claude.py', `${standIn}# changed\n`);
  assert.match((await fails()).join('\n'), /byte for byte.*\(differ: \/claude-host\/fake_claude\.py\)/);
  await w.write('/claude-host/fake_claude.py', standIn);
  assert.deepEqual(await fails(), []);
});

test('a world with a herdr: slk reports its pane there, and the test answers for herdr', async (t) => {
  const w = await world(t);
  const herdr = await w.herdr({ pane: 'p_7', tab: 't_3', workspace: 'w_1' });
  let asked;
  herdr.answer('pane.get', (params) => {
    asked = params;
    return { pane: { pane_id: 'p_7', tab_id: 't_3', workspace_id: 'w_1', terminal_id: 'term_1' } };
  });
  const tui = await w.terminal();
  await herdr.until(() => herdr.sent('pane.report_agent').length, 'slk\'s report of itself');
  assert.deepEqual(asked, { pane_id: 'p_7' });
  const report = herdr.sent('pane.report_agent')[0].params;
  assert.equal(report.pane_id, 'p_7');
  assert.equal(report.agent, 'slk');

  await tui.stop();
  await herdr.until(() => herdr.sent('pane.release_agent').length, 'slk giving the pane back as it ends');
});

test('a host a test names beside Slack\'s resolves to the fake, which answers there only what the test says, with TLS and without', async (t) => {
  const w = await world(t, { hosts: ['api.anthropic.com'] });
  assert.ok(w.doctor.lines.some((l) => l.startsWith('PASS') && l.includes('Slack\'s 7 names and the 1 the test named beside them (api.anthropic.com) resolve to the fake Slack\'s container')), w.doctor.lines.filter((l) => l.includes(' names: ')).join('\n'));

  let seen;
  await w.slack.answer('api.anthropic.com', (fields, request) => {
    seen = { fields, path: request.path, key: request.headers['x-api-key'] };
    return { id: 'msg_1', content: [{ type: 'text', text: 'a label' }] };
  });
  const curl = (...args) => w.exec(['sh', '-c', 'curl -sS -m 5 --cacert "$SSL_CERT_FILE" "$@"', 'sh', ...args], { allowFail: true });
  const overTLS = await curl('-H', 'x-api-key: invented', '-H', 'content-type: application/json', '-d', '{"model":"m"}', 'https://api.anthropic.com/v1/messages');
  assert.deepEqual(JSON.parse(overTLS.stdout), { id: 'msg_1', content: [{ type: 'text', text: 'a label' }] });
  assert.deepEqual(seen, { fields: { model: 'm' }, path: '/v1/messages', key: 'invented' });
  assert.equal(JSON.parse((await curl('http://api.anthropic.com/token')).stdout).id, 'msg_1', 'without TLS, the same answer');

  // Slack's own names are answered over TLS alone.
  assert.equal((await curl('-o', '/dev/null', '-w', '%{http_code}', 'http://slack.com/api/auth.test')).stdout, '421');
  w.slack.requests.length = 0; // what this test asked by hand is no call of slk's
});

test('a world refuses a host that is Slack\'s or the machine\'s own, or an address', async (t) => {
  for (const host of ['hooks.slack.com', 'host.docker.internal', 'localhost', 't3slack.localhost', 'LOCALHOST.example', '1.1.1.1', '127.0.0.1', '10.0.0.14', '0.250.250.254', '1.2.3.0x4', '1.2.3.0x']) {
    await assert.rejects(world(t, { hosts: [host] }), /hosts names public hosts beside Slack's/, host);
  }
});
