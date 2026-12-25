// A world of two workspaces: world(t, { workspaces: [kiosk(), depot()] }).
// Each has an invented token and cookie of its own, the fake answers a
// request from the workspace its token is of, and an event goes to that
// workspace's sockets. The barrier is as strict as in a world of one: a
// token of one workspace with the other's token or cookie, or at the
// other's address, is refused and fails the test it comes in, so does a token that
// is not this run's, and the second workspace's address is a name only
// inside a run that asked for it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { depot, kiosk, world } from '../world.mjs';

const REFUSED = { ok: false, error: 'invalid_auth' };
const CROSSED = /^1 requests carried one workspace's token with another workspace's token or cookie, or at another workspace's address$/;
const NOT_THE_RUNS = /^1 requests carried a token or a cookie that is not this run's invented one, or none$/;
const SOCKET = ['--http1.1', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'Connection: Upgrade', '-H', 'Upgrade: websocket', '-H', 'Sec-WebSocket-Version: 13', '-H', 'Sec-WebSocket-Key: x3JJHMbDL1EzLkh9GBhXDw=='];

// inWorld makes a world of the two workspaces, has asks(w, curl) send the
// fake requests from inside the slk container (curl answers what curl
// printed), and answers what asks returned and how the world's own end
// went ('' when it passed). Each case is a world of its own whose end is
// run by hand, to see it fail.
async function inWorld(asks) {
  const atEnd = [];
  let got;
  let end = '';
  try {
    const w = await world({ diagnostic: () => {}, after: (fn) => atEnd.push(fn) }, { workspaces: [kiosk(), depot()] });
    got = await asks(w, async (...args) => (await w.exec(['curl', '-sS', '--cacert', '/run/slk-behavior/ca.pem', ...args])).stdout);
  } finally {
    for (const fn of atEnd) await fn().catch((e) => (end = e.message));
  }
  return { got, end };
}
const cookie = (s) => ['-H', `Cookie: d=${s.cookie}`];
// The edge API's calls carry JSON.
const JSON_BODY = ['-H', 'Content-Type: application/json'];

test('a world given both workspace and workspaces, or two workspaces of one team, is refused', async (t) => {
  await assert.rejects(world(t, { workspace: kiosk(), workspaces: [kiosk(), depot()] }), /a world is given workspace \(one\) or workspaces \(each of several\), not both/);
  await assert.rejects(world(t, { workspaces: [kiosk(), kiosk()] }), /each with a team id of its own, not \["T0KIOSK","T0KIOSK"\]/);
  await assert.rejects(world(t, { workspaces: [kiosk(), { ...depot(), team: { ...depot().team, domain: 'kiosk-behavior' } }] }), /each with a team domain of its own, not \["kiosk-behavior","kiosk-behavior"\]/);
  await assert.rejects(world(t, { workspaces: [] }), /a world's workspaces are one or more/);
});

test('each workspace\'s token and cookie are answered from that workspace, at the shared name, at its own and in its team\'s edge path, and the test they come in passes', async () => {
  const { got, end } = await inWorld(async (w, curl) => {
    const [first, second] = w.workspaces;
    const said = [
      await curl(...cookie(first), '-d', `token=${first.token}`, 'https://slack.com/api/auth.test'),
      await curl(...cookie(second), '-d', `token=${second.token}`, 'https://slack.com/api/auth.test'),
      await curl(...cookie(second), '-d', `token=${second.token}&slack_route=T0DEPOT`, 'https://depot-behavior.slack.com/api/auth.test'),
      await curl(...cookie(second), ...JSON_BODY, '-d', JSON.stringify({ token: second.token, ids: ['U0DARA'] }), 'https://edgeapi.slack.com/cache/T0DEPOT/users/info'),
      // A channel of the other workspace is no channel of this one.
      await curl(...cookie(second), '-d', `token=${second.token}&channel=C0GENERAL&text=in the wrong workspace`, 'https://slack.com/api/chat.postMessage'),
      // A route that names no workspace of this world is not judged: a
      // test may sign slk in to a team of its own making.
      await curl(...cookie(second), '-d', `token=${second.token}&slack_route=T0ELSEWHERE`, 'https://slack.com/api/auth.test'),
    ].map((s) => JSON.parse(s));
    await w.slack.sync();
    return { said, teams: w.slack.requests.map((r) => r.team), tokens: w.workspaces.map((s) => [s.token, s.cookie]), firsts: [w.token, w.cookie, w.workspace === first] };
  });
  assert.deepEqual(got.said.slice(0, 3).map((s) => s.team_id), ['T0KIOSK', 'T0DEPOT', 'T0DEPOT']);
  assert.deepEqual(got.said[3].results.map((u) => u.id), ['U0DARA']);
  assert.equal(got.said[4].error, 'channel_not_found');
  assert.equal(got.said[5].team_id, 'T0DEPOT');
  assert.deepEqual(got.teams, ['T0KIOSK', 'T0DEPOT', 'T0DEPOT', 'T0DEPOT', 'T0DEPOT', 'T0DEPOT']);
  // Four credentials, no two alike, and the world's own are the first's.
  assert.equal(new Set(got.tokens.flat()).size, 4);
  assert.deepEqual(got.firsts, [...got.tokens[0], true]);
  assert.equal(end, '');
});

for (const [what, asks, said, fails] of [
  ['one workspace\'s token with the other\'s cookie', (first, second) => [...cookie(first), '-d', `token=${second.token}`, 'https://slack.com/api/auth.test'], REFUSED, CROSSED],
  ['one workspace\'s token as a field with the other\'s as the bearer', (first, second) => [...cookie(second), '-H', `Authorization: Bearer ${first.token}`, '-d', `token=${second.token}`, 'https://slack.com/api/auth.test'], REFUSED, CROSSED],
  ['one workspace\'s token in the address with the other\'s in the body', (first, second) => [...cookie(second), '-d', `token=${second.token}`, `https://slack.com/api/auth.test?token=${first.token}`], REFUSED, CROSSED],
  ['one workspace\'s token with both workspaces\' cookies', (first, second) => ['-H', `Cookie: d=${second.cookie}; d=${first.cookie}`, '-d', `token=${second.token}`, 'https://slack.com/api/auth.test'], REFUSED, CROSSED],
  ['one workspace\'s token and cookie at the other\'s own name', (first, second) => [...cookie(second), '-d', `token=${second.token}`, 'https://kiosk-behavior.slack.com/api/auth.test'], REFUSED, CROSSED],
  ['one workspace\'s token and cookie in the other team\'s edge path', (first, second) => [...cookie(second), ...JSON_BODY, '-d', JSON.stringify({ token: second.token, ids: ['U0ANA'] }), 'https://edgeapi.slack.com/cache/T0KIOSK/users/info'], REFUSED, CROSSED],
  ['the event socket asked for with one workspace\'s token and the other\'s cookie', (first, second) => [...SOCKET, ...cookie(first), `https://wss-primary.slack.com/?token=${second.token}`], 403, CROSSED],
  ['a call with one workspace\'s token and cookie that names the other\'s team as its route', (first, second) => [...cookie(second), '-d', `token=${second.token}&slack_route=T0KIOSK`, 'https://slack.com/api/auth.test'], REFUSED, CROSSED],
  ['the event socket asked for with one workspace\'s token and cookie and the other\'s team as its gateway', (first, second) => [...SOCKET, ...cookie(second), `https://wss-primary.slack.com/?token=${second.token}&gateway_server=T0KIOSK-1`], 403, CROSSED],
  ['a token that is not this run\'s, with a workspace\'s cookie', (first, second) => [...cookie(second), '-d', 'token=xoxc-not-this-runs', 'https://slack.com/api/auth.test'], REFUSED, NOT_THE_RUNS],
  ['a workspace\'s token with a cookie that is not this run\'s', (first, second) => ['-H', 'Cookie: d=xoxd-not-this-runs', '-d', `token=${second.token}`, 'https://slack.com/api/auth.test'], REFUSED, NOT_THE_RUNS],
]) {
  test(`${what} is refused, and fails the test it comes in`, async () => {
    const { got, end } = await inWorld(async (w, curl) => JSON.parse(await curl(...asks(...w.workspaces))));
    assert.deepEqual(got, said);
    assert.match(end, fails);
  });
}

test('a method the test answers itself is answered by the test for a workspace\'s own token and cookie, and refused for one workspace\'s token with the other\'s cookie', async () => {
  const { got, end } = await inWorld(async (w, curl) => {
    const [first, second] = w.workspaces;
    let asks = 0;
    await w.slack.answer('auth.test', (fields, request) => ({ ok: true, answered: `by the test, for ${request.team}`, asks: ++asks }));
    // A file of one team fetched with the other workspace's own token
    // and cookie is Slack's to judge (a shared channel): the fake asks
    // the test.
    await w.slack.answer('files.slack.com', (fields, request) => w.slack.http(200, {}, `a file, asked for by ${request.team}`));
    return [
      JSON.parse(await curl(...cookie(second), '-d', `token=${second.token}`, 'https://slack.com/api/auth.test')),
      JSON.parse(await curl(...cookie(first), '-d', `token=${second.token}`, 'https://slack.com/api/auth.test')),
      await curl(...cookie(second), '-H', `Authorization: Bearer ${second.token}`, 'https://files.slack.com/files-pri/T0KIOSK-F0PLAN/floor-plan.txt'),
      asks,
    ];
  });
  // The refused request never reached the test's answer.
  assert.deepEqual(got, [{ ok: true, answered: 'by the test, for T0DEPOT', asks: 1 }, REFUSED, 'a file, asked for by T0DEPOT', 1]);
  assert.match(end, CROSSED);
});

test('a file\'s address the test answers is refused for one workspace\'s token with the other\'s cookie, and fails the test it comes in', async () => {
  const { got, end } = await inWorld(async (w, curl) => {
    const [first, second] = w.workspaces;
    await w.slack.answer('files.slack.com', () => w.slack.http(200, {}, 'a file'));
    return JSON.parse(await curl(...cookie(first), '-H', `Authorization: Bearer ${second.token}`, 'https://files.slack.com/files-pri/T0DEPOT-F0ROTA/rota.txt'));
  });
  assert.deepEqual(got, REFUSED);
  assert.match(end, CROSSED);
});

test('the second workspace\'s address resolves to the fake inside a run that has it and to nothing in a run that has not, and the doctor fails when it resolves anywhere else', async (t) => {
  const resolves = async (w) => (await w.exec(['sh', '-c', 'getent ahosts depot-behavior.slack.com | awk \'{print $1}\' | sort -u'])).stdout.trim();
  const one = await world(t);
  assert.equal(await resolves(one), '', 'a world of one workspace knows no such name');
  assert.equal(one.names.includes('depot-behavior.slack.com'), false);

  const two = await world(t, { workspaces: [kiosk(), depot()] });
  assert.deepEqual(two.names.filter((n) => /-behavior\.slack\.com$/.test(n)), ['kiosk-behavior.slack.com', 'depot-behavior.slack.com']);
  const line = 'Slack\'s 8 names resolve to the fake Slack\'s container';
  const passed = two.doctor.lines.find((l) => l.includes(line));
  assert.match(passed, /^PASS/, `the doctor's line on the names, in:\n${two.doctor.lines.join('\n')}`);
  assert.equal(await resolves(two), passed.match(/container \(([0-9.]+)\)/)[1], 'the name resolves to the fake\'s container and nowhere else');

  // The name given another address in slk's container: what a stray
  // hosts line would do.
  const hosts = (await two.exec(['cat', '/etc/hosts'])).stdout;
  await two.write('/etc/hosts', `${hosts}203.0.113.7 depot-behavior.slack.com\n`);
  const broken = (await two.examine({ full: false })).lines;
  await two.write('/etc/hosts', hosts);
  assert.match(broken.find((l) => l.includes(line)), /^FAIL.*depot-behavior\.slack\.com=203\.0\.113\.7/);
  assert.deepEqual((await two.examine({ full: false })).lines.filter((l) => l.startsWith('FAIL')), [], 'with the line gone, the doctor passes again');
});

// A client of the event socket, run by node in the slk container: it
// prints each frame it is sent and ends at one of type "done".
const LISTEN = `
const [token, cookie] = process.argv.slice(1);
const req = require('https').request({ host: 'wss-primary.slack.com', path: '/?token=' + token, ca: require('fs').readFileSync('/run/slk-behavior/ca.pem'), headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'x3JJHMbDL1EzLkh9GBhXDw==', Cookie: 'd=' + cookie } });
req.on('response', (res) => { console.log(JSON.stringify({ type: 'refused', status: res.statusCode })); process.exit(0); });
req.on('upgrade', (res, socket, head) => {
  let held = head;
  const read = () => {
    while (held.length >= 2) {
      let length = held[1] & 127;
      let at = 2;
      if (length === 126) {
        if (held.length < 4) return;
        length = held.readUInt16BE(2);
        at = 4;
      }
      if (held.length < at + length) return;
      const text = held.subarray(at, at + length).toString();
      const isText = (held[0] & 15) === 1;
      held = held.subarray(at + length);
      if (!isText) continue;
      console.log(text);
      if (JSON.parse(text).type === 'done') process.exit(0);
    }
  };
  socket.on('data', (d) => { held = Buffer.concat([held, d]); read(); });
  read();
});
req.end();
`;

test('an event of one workspace goes to that workspace\'s sockets and to no other\'s, and so does a frame a test sends for one workspace', async (t) => {
  const w = await world(t, { workspaces: [kiosk(), depot()] });
  const [first, second] = w.workspaces;
  const hears = [first, second].map((s) => w.exec(['node', '-e', LISTEN, s.token, s.cookie], { timeout: 30_000 }));
  await w.slack.until(() => w.slack.openSockets === 2, 'a socket for each workspace');
  await w.slack.send({ type: 'for the depot alone' }, second);
  await second.post('yard', { from: 'emil', text: 'The afternoon truck is early.' });
  await first.post('general', { from: 'ben', text: 'The lobby screen is up.' });
  // A workspace that is not one of the world's is no "every socket".
  await assert.rejects(async () => w.slack.send({ type: 'for nobody' }, w.workspaces[2]), /names one of the world's workspaces/);
  await w.slack.send({ type: 'done' });
  const [kioskHeard, depotHeard] = (await Promise.all(hears)).map((got) => got.stdout.trim().split('\n').map((l) => JSON.parse(l)).map((f) => [f.type, f.channel, f.text].filter(Boolean).join(' ')));
  assert.deepEqual(kioskHeard, ['hello', 'message C0GENERAL The lobby screen is up.', 'done']);
  assert.deepEqual(depotHeard, ['hello', 'for the depot alone', 'message C0YARD The afternoon truck is early.', 'done']);
  assert.deepEqual(w.slack.sent('socket').map((r) => r.team).sort(), ['T0DEPOT', 'T0KIOSK']);
  // The test reads each workspace as the fake holds it now.
  assert.equal(second.history('yard')[0].text, 'The afternoon truck is early.');
  assert.equal(first.history('general')[0].text, 'The lobby screen is up.');
});

test('slk signed in to both workspaces asks each for its own with that workspace\'s token, opens a socket for each, and the test passes', async (t) => {
  const w = await world(t, { workspaces: [kiosk(), depot()] });
  const tui = await w.terminal();
  await tui.until((s) => s.includes('● Connected'), '"Connected" in the status bar');
  const teams = (method) => w.slack.sent(method).map((r) => r.team).sort();
  await w.slack.until(() => w.slack.openSockets === 2 && new Set(teams('client.userBoot')).size === 2, 'a socket and a client.userBoot for each workspace');
  assert.deepEqual(teams('socket'), ['T0DEPOT', 'T0KIOSK']);
  assert.deepEqual([...new Set(teams('auth.test'))], ['T0DEPOT', 'T0KIOSK']);
  const nobodys = w.slack.requests.filter((r) => r.method && r.method !== 'avatar' && !r.team);
  assert.deepEqual(nobodys.map((r) => r.method), [], 'every call to a method carries one of the two tokens');
  // slk names the team beside its token: each socket as its gateway,
  // and calls as their route. Each names the token's own team.
  assert.deepEqual(w.slack.sent('socket').map((r) => [r.team, r.fields.gateway_server]).sort(), [['T0DEPOT', 'T0DEPOT-1'], ['T0KIOSK', 'T0KIOSK-1']]);
  const routed = w.slack.requests.filter((r) => r.fields.slack_route);
  assert.ok(routed.length > 0, 'slk names a route on some call');
  assert.deepEqual(routed.filter((r) => r.fields.slack_route !== r.team).map((r) => r.method), []);
});
