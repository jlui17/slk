// Who may speak to the claude host: the folder's secret as a connection's
// first line, and what the host does with a line it cannot read or a
// request it does not know.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { claudes, connect, key, start, startHost, talk } from './host.mjs';

const nested = '['.repeat(50_000) + ']'.repeat(50_000);

behavior('session-host/connection-taken-only-with-the-secret', 'a connection whose first line is not the folder\'s secret (another secret, a value that is not a string, a line that is not JSON, JSON nested thousands deep, a first line longer than 4,096 bytes, no complete line within 5 s) is closed without a byte written, nothing sent behind that line is acted on, and the host goes on serving its other connections', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const secret = await w.read(`${host.dir}/secret`);
  const served = await connect(w, host);
  assert.equal((await served.ask({ op: 'hello' })).ok, true);

  const firsts = {
    'another secret': { secret: 'f'.repeat(64) },
    'the secret with one character more': { secret: `${secret}0` },
    'an empty secret': { secret: '' },
    'no secret at all': {},
    'a secret that is a number': { secret: 7 },
    'the secret inside a list': { secret: [secret] },
    'the secret as a bare string, not an object': JSON.stringify(secret),
    'a line that is not JSON': 'let me in',
    'JSON nested thousands deep': nested,
    'the right secret in a first line longer than 4,096 bytes': { pad: 'x'.repeat(5000), secret },
  };
  // Only the first line counts: the secret behind another first line opens nothing.
  const late = await talk(w, host, [{ secret }, { ...start(w, 1, 'hello there'), id: 1 }, { op: 'status', id: 2 }], { first: 'let me in', seconds: 8 });
  assert.deepEqual({ closed: late.closed, wrote: late.raw }, { closed: true, wrote: '' }, 'after a first line that is not the secret, the secret on the second line opens nothing');

  for (const [what, first] of Object.entries(firsts)) {
    // Behind the first line: a start that would pass every check.
    const got = await talk(w, host, [{ ...start(w, 1, 'hello there'), id: 1 }, { op: 'status', id: 2 }], { first, seconds: 8 });
    assert.deepEqual({ closed: got.closed, wrote: got.raw }, { closed: true, wrote: '' }, `after ${what} as its first line the host closed the connection and wrote nothing`);
  }

  // No complete line: the half of the right first line, and nothing more.
  const slow = await connect(w, host, { first: '' });
  await slow.raw(`{"secret": "${secret.slice(0, 32)}`);
  await until(() => slow.closed(), 'the connection that sent no complete line, closed by the host', 10_000);
  assert.equal(slow.text, '', 'nothing was written to the connection that sent no complete line');

  assert.equal(await host.record(), undefined, 'no claude was started');
  assert.deepEqual(await claudes(w), []);
  assert.deepEqual((await served.ask({ op: 'status' })).sessions, [], 'the host serves on, and runs no session');
});

behavior.todo('session-host/another-users-process-is-refused', 'a connection from a process of another user of the machine that knows the secret is closed by the host without a byte written, and the process is no client', 'needs a second user of the machine in the world: the slk container runs as one user and holds no capability to become another');

behavior('session-host/unreadable-request-is-skipped', 'for a line that is not JSON, is JSON but not an object, or is nested thousands deep, the host writes nothing, keeps the connection, and answers the next request', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const unreadable = {
    'a line that is not JSON': 'this is no request',
    'half an object': '{"op": "status", "id": 1',
    'a list': '["op", "status"]',
    'a number': '7',
    'a string': '"status"',
    'null': 'null',
    'JSON nested thousands deep': nested,
  };
  let answered = 0;
  for (const [what, line] of Object.entries(unreadable)) {
    await c.say(line);
    const reply = await c.ask({ op: 'status' });
    answered++;
    assert.equal(reply.ok, true, `the request after ${what} is answered`);
    assert.equal(c.text.split('\n').filter(Boolean).length, answered, `the host wrote nothing for ${what}: one line a request so far`);
  }
  assert.equal(await c.closed(), false, 'the connection is kept');
});

behavior('session-host/unknown-op-or-bad-key-refused', 'a request whose op the host does not know is answered "unknown op …", and a session request whose key is not 1 to 200 characters of letters, digits, ".", "_", "/" and "-" is answered "bad key"; nothing runs, and each request is answered once, by its id', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);

  const ops = ['restart', 'exec', 'START', 'start ', '', 7, null, ['start'], undefined];
  (await c.askAll(ops.map((op) => ({ ...start(w, 1, 'hello there'), op })))).forEach((reply, i) => {
    assert.equal(reply.ok, false, `op ${JSON.stringify(ops[i])} is refused`);
    assert.match(reply.error, /^unknown op /, `op ${JSON.stringify(ops[i])}`);
  });
  const bad = ['a key', `${key(1)}\n`, `\n${key(1)}`, '', 'x'.repeat(201), 'T1/C1/1.0;id', 'T1/C1/é', 'T1:C1', 7, null, [key(1)], undefined];
  (await c.askAll(bad.map((k) => ({ ...start(w, 1, 'hello there'), key: k })))).forEach((reply, i) => {
    assert.deepEqual({ ok: reply.ok, error: reply.error }, { ok: false, error: 'bad key' }, `a start for the key ${JSON.stringify(bad[i])}`);
  });
  // A key of the 200 characters allowed is taken: the host looks for its session.
  const longest = 'Az09._/-'.repeat(25);
  assert.equal((await c.ask({ op: 'send', key: longest, text: 'hello' })).error, `no session for ${longest}`);

  const ids = c.replies.map((r) => r.reply);
  assert.deepEqual(ids, ids.map((_, i) => i + 1), 'one reply a request, each by its id');
  assert.equal(await host.record(), undefined, 'no claude was started');
  assert.deepEqual((await c.ask({ op: 'status' })).sessions, []);
});
