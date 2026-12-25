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
// the world's own end went ('' when it passed). before(w), when given,
// runs in the world first.
async function asked(curlArgs, before = () => {}) {
  const atEnd = [];
  let said;
  let end = '';
  try {
    const w = await world({ diagnostic: () => {}, after: (fn) => atEnd.push(fn) });
    await before(w);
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

// The client's GET methods (chat.getPermalink) carry the token in the
// Authorization header and not among the fields.
const PERMALINK = (w) => `https://slack.com/api/chat.getPermalink?channel=C0GENERAL&message_ts=${w.workspace.channel('C0GENERAL').messages[0].ts}`;

test('a request that carries the run\'s token as the Authorization header\'s bearer is answered, and the test it comes in passes', async () => {
  const { said, end } = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-H', `Authorization: Bearer ${w.token}`, PERMALINK(w)]);
  assert.match(JSON.parse(said).permalink, /^https:\/\/kiosk-behavior\.slack\.com\/archives\/C0GENERAL\/p\d{16}$/);
  assert.equal(end, '');
});

test('a request whose bearer is not the run\'s token is refused, and fails the test it comes in', async () => {
  const { said, end } = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-H', 'Authorization: Bearer xoxc-not-this-runs', PERMALINK(w)]);
  assert.deepEqual(JSON.parse(said), REFUSED);
  assert.match(end, FAILS);
});

test('a request with the run\'s token as a field and another token as its bearer is refused, and fails the test it comes in', async () => {
  const { said, end } = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-H', 'Authorization: Bearer xoxc-not-this-runs', '-d', `token=${w.token}&channel=C0GENERAL&text=with two tokens`, POST]);
  assert.deepEqual(JSON.parse(said), REFUSED);
  assert.match(end, FAILS);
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

// Every token and every d cookie a request gives is judged, in whatever
// place and however often it gives one: a second one is not hidden
// behind the first or the last.
for (const [what, curlArgs] of [
  ['a token that is not the run\'s in its address, with the run\'s in its body', (w) => ['-H', `Cookie: d=${w.cookie}`, '-d', `token=${w.token}&channel=C0GENERAL&text=with a second token in the address`, `${POST}?token=xoxc-not-this-runs`]],
  ['the token field twice in its body, the first not the run\'s', (w) => ['-H', `Cookie: d=${w.cookie}`, '-d', `token=xoxc-not-this-runs&token=${w.token}&channel=C0GENERAL&text=with the field twice`, POST]],
  ['two Authorization headers, the second not the run\'s', (w) => ['-H', `Cookie: d=${w.cookie}`, '-H', `Authorization: Bearer ${w.token}`, '-H', 'Authorization: Bearer xoxc-not-this-runs', PERMALINK(w)]],
  ['two d cookies, the second not the run\'s', (w) => ['-H', `Cookie: d=${w.cookie}; d=xoxd-not-this-runs`, '-d', `token=${w.token}&channel=C0GENERAL&text=with a second cookie`, POST]],
]) {
  test(`a request with ${what} is refused, and fails the test it comes in`, async () => {
    const { said, end } = await asked(curlArgs);
    assert.deepEqual(JSON.parse(said), REFUSED);
    assert.match(end, FAILS);
  });
}

test('the event socket asked for with the token twice in its address, the first not the run\'s, is refused, and fails the test it comes in', async () => {
  const { said, end } = await asked((w) => [...SOCKET, '-H', `Cookie: d=${w.cookie}`, `https://wss-primary.slack.com/?token=xoxc-not-this-runs&token=${w.token}`]);
  assert.equal(said, '403');
  assert.match(end, FAILS);
});

// A file's address is no method call: the fake has no answer of its own
// there, only the test's. What credentials the request gives are judged
// all the same; one that gives none is not.
const FILE = 'https://files.slack.com/files-pri/T0KIOSK-F0PLAN/floor-plan.txt';
const fileAnswered = (w) => w.slack.answer('files.slack.com', () => w.slack.http(200, { 'Content-Type': 'text/plain' }, 'the floor plan'));

test('a file\'s address asked for with the run\'s token and cookie, or with neither, is answered by the test, and the test passes', async () => {
  const withBoth = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-H', `Authorization: Bearer ${w.token}`, FILE], fileAnswered);
  assert.deepEqual([withBoth.said, withBoth.end], ['the floor plan', '']);
  const withNeither = await asked(() => [FILE], fileAnswered);
  assert.deepEqual([withNeither.said, withNeither.end], ['the floor plan', '']);
});

test('a file\'s address asked for with a token that is not the run\'s is refused, and fails the test it comes in', async () => {
  const { said, end } = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-H', 'Authorization: Bearer xoxc-not-this-runs', FILE], fileAnswered);
  assert.deepEqual(JSON.parse(said), REFUSED);
  assert.match(end, FAILS);
});

test('a method the test answers itself is not asked of the test for a request the fake refuses', async () => {
  let asks = 0;
  const { said, end } = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-d', 'token=xoxc-not-this-runs&channel=C0GENERAL&text=to a method the test answers', POST], (w) => w.slack.answer('chat.postMessage', () => ({ ok: true, asked: ++asks })));
  assert.deepEqual(JSON.parse(said), REFUSED);
  assert.equal(asks, 0, 'the test\'s answer did not run');
  assert.match(end, FAILS);
});

test('a method only the test answers, with no file of the fake\'s, is not asked of the test for a request the fake refuses', async () => {
  let asks = 0;
  const { said, end } = await asked((w) => ['-H', `Cookie: d=${w.cookie}`, '-d', 'token=xoxc-not-this-runs', 'https://slack.com/api/invented.onlyTheTestAnswers'], (w) => w.slack.answer('invented.onlyTheTestAnswers', () => ({ ok: true, asked: ++asks })));
  assert.deepEqual(JSON.parse(said), REFUSED);
  assert.equal(asks, 0, 'the test\'s answer did not run');
  assert.match(end, FAILS);
});

test('the event socket asked for with no cookie is refused, and fails the test it comes in', async () => {
  const { said, end } = await asked((w) => [...SOCKET, `https://wss-primary.slack.com/?token=${w.token}`]);
  assert.equal(said, '403');
  assert.match(end, FAILS);
});
