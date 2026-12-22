// The fake Slack answers only what carries the run's invented token and
// cookie, and a request that carries anything else fails the test it
// comes in. Each case here is a world of its own whose end is run by
// hand, to see it fail.
import assert from 'node:assert/strict';
import test from 'node:test';
import { world } from '../world.mjs';

const POST = 'https://slack.com/api/chat.postMessage';
const REFUSED = { ok: false, error: 'invalid_auth' };
const FAILS = /^1 requests carried a token or a cookie that is not this run's invented one, or none$/;
// What a client sends to open the event socket.
const SOCKET = ['--http1.1', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'Connection: Upgrade', '-H', 'Upgrade: websocket', '-H', 'Sec-WebSocket-Version: 13', '-H', 'Sec-WebSocket-Key: x3JJHMbDL1EzLkh9GBhXDw=='];

// asked makes a world, sends the fake one request from inside the slk
// container with curl's arguments, and answers what curl printed and how
// the world's own end went ('' when it passed).
async function asked(curlArgs) {
  const atEnd = [];
  let said;
  let end = '';
  try {
    const w = await world({ diagnostic: () => {}, after: (fn) => atEnd.push(fn) });
    said = (await w.exec(['curl', '-sS', '--cacert', '/run/slk-behavior/ca.pem', ...curlArgs(w)])).stdout;
  } finally {
    for (const fn of atEnd) await fn().catch((e) => (end = e.message));
  }
  return { said, end };
}

test('a request with the run\'s token and cookie is answered, and the test it comes in passes', async () => {
  const { said, end } = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-d', `token=${w.token}&channel=C0GENERAL&text=with the run's token`, POST]);
  assert.equal(JSON.parse(said).ok, true);
  assert.equal(end, '');
});

test('a request with no token is refused, and fails the test it comes in', async () => {
  const { said, end } = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-d', 'channel=C0GENERAL&text=with no token', POST]);
  assert.deepEqual(JSON.parse(said), REFUSED);
  assert.match(end, FAILS);
});

test('a request with a d cookie that is not the run\'s is refused, and fails the test it comes in', async () => {
  const { said, end } = await asked((w) => ['-H', 'Cookie: d=xoxd-not-this-runs', '-d', `token=${w.token}&channel=C0GENERAL&text=with another cookie`, POST]);
  assert.deepEqual(JSON.parse(said), REFUSED);
  assert.match(end, FAILS);
});

test('a request with a d cookie that cannot be decoded is refused, fails the test it comes in, and the fake goes on', async () => {
  const { said, end } = await asked((w) => ['-H', 'Cookie: d=%', '-d', `token=${w.token}&channel=C0GENERAL&text=with a broken cookie`, POST]);
  assert.deepEqual(JSON.parse(said), REFUSED);
  assert.match(end, FAILS);
});

test('the event socket asked for with no cookie is refused, and fails the test it comes in', async () => {
  const { said, end } = await asked((w) => [...SOCKET, `https://wss-primary.slack.com/?token=${w.token}`]);
  assert.equal(said, '403');
  assert.match(end, FAILS);
});
