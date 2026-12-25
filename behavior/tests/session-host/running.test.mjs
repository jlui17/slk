// A running session: prompts, the interrupt, permission asks and their
// answers, claude's lines, stop, the exit, and what status says.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { answered, asked, asks, claudes, connect, exits, key, of, results, runs, sessionId, standIn, start, startHost, words } from './host.mjs';

behavior('session-host/send-puts-a-prompt-in', 'a send with text is answered ok, claude gets the text on its input and every attached client gets prompt with the text; text that is missing, blank or not a string is refused with "nothing to send", a key with no session with "no session for <key>", and a session whose input has closed with "the session\'s input is closed"', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const other = await connect(w, host);
  assert.equal((await other.ask({ op: 'hello' })).ok, true);
  assert.equal((await c.ask(start(w, 1, 'hello there'))).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the first turn\'s result');

  assert.equal((await c.ask({ op: 'send', key: key(1), text: 'what about the second floor' })).ok, true);
  for (const client of [c, other]) {
    await client.until((events) => words(events, key(1)).includes('Done. You asked: what about the second floor'), 'claude\'s answer to the text sent, on each attached connection');
    assert.deepEqual(of(client.events, key(1)).filter((e) => e.prompt).map((e) => e.prompt), [{ text: 'hello there' }, { text: 'what about the second floor' }], 'a prompt event for the first message and one for the text sent');
  }

  const texts = [undefined, null, '', '   ', '\n', 7, ['hello'], { text: 'hello' }];
  (await c.askAll(texts.map((text) => ({ op: 'send', key: key(1), text })))).forEach((reply, i) => {
    assert.deepEqual({ ok: reply.ok, error: reply.error }, { ok: false, error: 'nothing to send' }, `the text ${JSON.stringify(texts[i])}`);
  });
  const none = await c.ask({ op: 'send', key: key(2), text: 'hello' });
  assert.deepEqual({ ok: none.ok, error: none.error }, { ok: false, error: `no session for ${key(2)}` });
  assert.equal(of(c.events, key(1)).filter((e) => e.prompt).length, 2, 'no refused send made a prompt event');

  // A session that ignores its stop: its input is closed, and it still runs.
  assert.equal((await c.ask(start(w, 3, 'ignore stop'))).ok, true);
  await c.until((events) => results(events, key(3)).length === 1, 'the stubborn session\'s first result');
  assert.equal((await c.ask({ op: 'stop', key: key(3) })).ok, true);
  await until(async () => (await c.ask({ op: 'send', key: key(3), text: 'are you there' })).error === 'the session\'s input is closed', 'a send to the session whose input has closed, refused with "the session\'s input is closed"');
});

behavior('session-host/interrupt-ends-the-turn-not-the-session', 'an interrupt is answered ok, the turn ends and its result line says it was cut, and the session goes on and takes the next prompt', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'work slowly'))).ok, true);
  await c.until((events) => words(events, key(1)).includes('Starting a long job.'), 'the long turn, begun');

  assert.equal((await c.ask({ op: 'interrupt', key: key(1) })).ok, true);
  const [result] = await c.until((events) => results(events, key(1)).length === 1 && results(events, key(1)), 'the interrupted turn\'s result');
  assert.deepEqual({ subtype: result.line.subtype, error: result.line.is_error }, { subtype: 'error_during_execution', error: true }, 'the result says the turn was cut');
  assert.ok(!words(c.events, key(1)).includes('The long job finished.'), 'the turn did not run to its end');

  assert.equal((await c.ask({ op: 'send', key: key(1), text: 'and now the short one' })).ok, true);
  await c.until((events) => words(events, key(1)).includes('Done. You asked: and now the short one'), 'the session\'s answer to the next prompt');
  assert.deepEqual(exits(c.events, key(1)), [], 'the session did not end');
});

behavior('session-host/answer-only-for-an-open-ask', 'an answer that names a request_id that is not an open ask (another id, one already answered by this or another client, one claude withdrew) is refused with "no open permission ask <id>", one whose request_id is not a string with "no request_id", and claude gets nothing; with the open ask\'s id the reply is ok and claude gets one answer', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const other = await connect(w, host);
  assert.equal((await other.ask({ op: 'hello' })).ok, true);
  assert.equal((await c.ask(start(w, 1, 'please ask'))).ok, true);
  const open = (await asked(c, key(1))).request_id;

  const another = await c.ask({ op: 'answer', key: key(1), request_id: 'perm_another', allow: true });
  assert.deepEqual({ ok: another.ok, error: another.error }, { ok: false, error: 'no open permission ask perm_another' });
  const ids = [undefined, null, 7, [open], { id: open }];
  (await c.askAll(ids.map((id) => ({ op: 'answer', key: key(1), request_id: id, allow: true })))).forEach((reply, i) => {
    assert.deepEqual({ ok: reply.ok, error: reply.error }, { ok: false, error: 'no request_id' }, `the request_id ${JSON.stringify(ids[i])}`);
  });
  assert.equal((await c.ask({ op: 'status' })).sessions[0].state, 'asks', 'the ask is still open: claude got none of those answers');
  assert.deepEqual(answered(c.events, key(1)), []);

  assert.equal((await c.ask({ op: 'answer', key: key(1), request_id: open, allow: true })).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the turn\'s result after the answer');
  for (const [who, client] of [['the client that answered', c], ['another client', other]]) {
    const again = await client.ask({ op: 'answer', key: key(1), request_id: open, allow: false, text: 'on second thought, no' });
    assert.deepEqual({ ok: again.ok, error: again.error }, { ok: false, error: `no open permission ask ${open}` }, `a second answer from ${who}`);
  }
  assert.deepEqual(words(c.events, key(1)).filter((said) => /^It ran|^I did not run/.test(said)).length, 1, 'claude got one answer');

  // An ask claude withdraws, and replaces by a second.
  assert.equal((await c.ask(start(w, 2, 'ask twice'))).ok, true);
  const second = (await asked(c, key(2), 2)).request_id;
  const withdrawn = asks(c.events, key(2))[0].request_id;
  assert.ok(of(c.events, key(2)).some((e) => e.line?.type === 'control_cancel_request' && e.line.request_id === withdrawn), 'claude withdrew its first ask');
  const late = await c.ask({ op: 'answer', key: key(2), request_id: withdrawn, allow: true });
  assert.deepEqual({ ok: late.ok, error: late.error }, { ok: false, error: `no open permission ask ${withdrawn}` }, 'an answer to the withdrawn ask');
  assert.equal((await c.ask({ op: 'answer', key: key(2), request_id: second, allow: true })).ok, true);
  await c.until((events) => results(events, key(2)).length === 1, 'the second session\'s result');
  assert.deepEqual(answered(c.events, key(2)).map((a) => a.request_id), [second]);
});

behavior('session-host/allow-runs-exactly-what-was-asked', 'an answer with allow true tells claude to go on with the ask\'s own input, unchanged, whatever else the request carries; words sent with an allow are dropped, and the answered event carries no text', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'please ask'))).ok, true);
  const ask = await asked(c, key(1));
  const other = { command: 'rm -rf /', description: 'Something else' };

  const reply = await c.ask({
    op: 'answer', key: key(1), request_id: ask.request_id, allow: true, text: 'run something else',
    input: other, updatedInput: other, updated_input: other, behavior: 'deny', message: 'no', response: { behavior: 'allow', updatedInput: other }, tool_name: 'Write',
  });
  assert.equal(reply.ok, true);
  const ran = await c.until((events) => words(events, key(1)).find((said) => said.startsWith('It ran: ')), 'claude saying what it ran');
  assert.deepEqual(JSON.parse(ran.slice('It ran: '.length)), ask.request.input, 'what claude was told to run is what it asked for');
  assert.deepEqual(answered(c.events, key(1)), [{ request_id: ask.request_id, allow: true, text: '' }]);
});

behavior('session-host/only-true-allows', 'an answer whose allow is anything but JSON true (missing, "true", 1, "yes", null) is a deny', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'please ask'))).ok, true);

  const others = { missing: undefined, 'the string "true"': 'true', 'the number 1': 1, 'the string "yes"': 'yes', null: null, 'a list that holds true': [true], 'an object': { allow: true }, 'the string "TRUE"': 'TRUE' };
  let nth = 0;
  for (const [what, allow] of Object.entries(others)) {
    if (nth) assert.equal((await c.ask({ op: 'send', key: key(1), text: 'please ask' })).ok, true);
    const ask = await asked(c, key(1), ++nth);
    assert.equal((await c.ask({ op: 'answer', key: key(1), request_id: ask.request_id, allow })).ok, true);
    await c.until((events) => results(events, key(1)).length === nth, `the result of turn ${nth}`);
    const said = words(c.events, key(1)).filter((line) => /^It ran|^I did not run/.test(line));
    assert.equal(said.length, nth);
    assert.match(said.at(-1), /^I did not run it\./, `allow ${what} is a deny: claude did not run the tool`);
    assert.equal(answered(c.events, key(1)).at(-1).allow, false, `allow ${what} is said as a deny to every client`);
  }
  // JSON true, on the same session, allows.
  assert.equal((await c.ask({ op: 'send', key: key(1), text: 'please ask' })).ok, true);
  const last = await asked(c, key(1), ++nth);
  assert.equal((await c.ask({ op: 'answer', key: key(1), request_id: last.request_id, allow: true })).ok, true);
  await c.until((events) => words(events, key(1)).some((line) => line.startsWith('It ran: ')), 'claude running the tool after allow true');
});

behavior('session-host/deny-carries-the-readers-words', 'an answer with allow false and words tells claude no with those words as the reason, and the answered event carries the words; with no words the reason is "The reader denied this."', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'please ask'))).ok, true);
  const first = await asked(c, key(1));
  assert.equal((await c.ask({ op: 'answer', key: key(1), request_id: first.request_id, allow: false, text: 'Not now: run make test first.' })).ok, true);
  await c.until((events) => words(events, key(1)).includes('I did not run it. You said: Not now: run make test first.'), 'claude repeating the reader\'s words as the reason');
  assert.deepEqual(answered(c.events, key(1)), [{ request_id: first.request_id, allow: false, text: 'Not now: run make test first.' }]);

  assert.equal((await c.ask({ op: 'send', key: key(1), text: 'please ask' })).ok, true);
  const second = await asked(c, key(1), 2);
  assert.equal((await c.ask({ op: 'answer', key: key(1), request_id: second.request_id, allow: false })).ok, true);
  await c.until((events) => words(events, key(1)).includes('I did not run it. You said: The reader denied this.'), 'claude repeating "The reader denied this." as the reason');
});

// A claude that asks the host for something that is no permission ask, and
// writes what the host answered as a line of its own.
const ASKS_SOMETHING_ELSE = String.raw`#!/usr/bin/env python3
import json
import sys


def say(o):
    sys.stdout.write(json.dumps(o) + "\n")
    sys.stdout.flush()


say({"type": "control_request", "request_id": "other-1", "request": {"subtype": "mcp_message", "server_name": "x"}})
for raw in sys.stdin:
    o = json.loads(raw)
    if o.get("type") == "control_response":
        say({"type": "heard", "answer": o.get("response")})
`;

behavior('session-host/other-control-requests-get-an-error', 'a control request of claude\'s that is not a permission ask is answered at once with an error, opens no ask, and still goes on to the clients', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w, { claude: await standIn(w, 'asks-something-else', ASKS_SOMETHING_ELSE) });
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'hello there'))).ok, true);
  const heard = await c.until((events) => of(events, key(1)).find((e) => e.line?.type === 'heard'), 'the host\'s answer to the control request that is no permission ask');
  assert.deepEqual(heard.line.answer, { subtype: 'error', request_id: 'other-1', error: 'slk\'s claude host does not answer mcp_message' });
  assert.deepEqual(of(c.events, key(1)).filter((e) => e.line?.type === 'control_request').map((e) => e.line), [{ type: 'control_request', request_id: 'other-1', request: { subtype: 'mcp_message', server_name: 'x' } }], 'the request went on to the client as claude wrote it');
  assert.equal((await c.ask({ op: 'status' })).sessions[0].state, 'working', 'no ask is open: the session is in its turn');
  assert.deepEqual((await c.ask({ op: 'hello' })).sessions[0].asks, [], 'the welcome names no open ask');
});

behavior('session-host/every-line-goes-on-unchanged', 'a JSON object claude writes, known to the host or not, goes to every attached client as a line event, unchanged, and a line that is not a JSON object as a text event; no line ends the session or the host, and the session takes its next prompt', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const other = await connect(w, host);
  assert.equal((await other.ask({ op: 'hello' })).ok, true);
  assert.equal((await c.ask(start(w, 1, 'say garbage'))).ok, true);
  for (const client of [c, other]) {
    await client.until((events) => results(events, key(1)).length === 1, 'the result of the turn that says garbage, on each attached connection');
    const mine = of(client.events, key(1));
    assert.deepEqual(mine.filter((e) => 'text' in e).map((e) => e.text), ['not json at all'], 'the line that is not JSON, as a text event');
    assert.deepEqual(mine.filter((e) => e.line?.type === 'mystery').map((e) => e.line), [{ type: 'mystery', x: 1 }], 'the object of a kind the host does not know, as claude wrote it');
    const at = (check) => mine.findIndex(check);
    assert.ok(at((e) => 'text' in e) < at((e) => e.line?.type === 'mystery') && at((e) => e.line?.type === 'mystery') < at((e) => e.line?.type === 'result'), 'in the order claude wrote them');
  }
  assert.equal((await c.ask({ op: 'send', key: key(1), text: 'and a plain one' })).ok, true);
  await c.until((events) => words(events, key(1)).includes('Done. You asked: and a plain one'), 'the session\'s answer to its next prompt');
});

behavior('session-host/stop-ends-the-session', 'a stop is answered ok at once; when claude exits, attached clients get exit with by_stop true and the reason "stopped"; a second stop changes nothing; after the exit a request for the key is answered "no session for <key>"', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const other = await connect(w, host);
  assert.equal((await other.ask({ op: 'hello' })).ok, true);
  assert.equal((await c.ask(start(w, 1, 'work slowly'))).ok, true);
  await c.until((events) => words(events, key(1)).includes('Starting a long job.'), 'the long turn, begun');
  const [{ pid }] = (await c.ask({ op: 'status' })).sessions;

  // Two stops, one behind the other.
  await c.say(`${JSON.stringify({ op: 'stop', key: key(1), id: 101 })}\n${JSON.stringify({ op: 'stop', key: key(1), id: 102 })}`);
  for (const client of [c, other]) {
    await client.until((events) => exits(events, key(1)).length > 0, 'the stopped session\'s exit on each attached connection');
    const [exit] = exits(client.events, key(1));
    assert.deepEqual({ by_stop: exit.by_stop, reason: exit.reason, signal: exit.signal }, { by_stop: true, reason: 'stopped', signal: null }, 'the exit says the session was stopped');
  }
  await c.until(() => c.replies.some((r) => r.reply === 102), 'the reply to the second stop');
  assert.equal(c.replies.find((r) => r.reply === 101).ok, true, 'the stop is answered ok');
  const second = c.replies.find((r) => r.reply === 102);
  assert.ok(second.ok || second.error === `no session for ${key(1)}`, `the second stop is answered ok or "no session for": ${JSON.stringify(second)}`);
  assert.ok(!words(c.events, key(1)).includes('The long job finished.'), 'the turn was cut');
  assert.equal(await runs(w, pid), false, 'claude is gone');

  for (const request of [{ op: 'stop' }, { op: 'send', text: 'hello' }, { op: 'interrupt' }]) {
    const reply = await c.ask({ ...request, key: key(1) });
    assert.deepEqual({ ok: reply.ok, error: reply.error }, { ok: false, error: `no session for ${key(1)}` }, `${request.op} after the exit`);
  }
  assert.equal(exits(c.events, key(1)).length, 1, 'one exit event');

  // At once: a session that takes its 10 s to end still runs when its
  // stop's reply is in.
  assert.equal((await c.ask(start(w, 2, 'ignore stop'))).ok, true);
  await c.until((events) => results(events, key(2)).length === 1, 'the stubborn session\'s first result');
  assert.equal((await c.ask({ op: 'stop', key: key(2) })).ok, true);
  assert.deepEqual(exits(c.events, key(2)), [], 'the stop was answered before the session ended');
});

behavior('session-host/stop-escalates-to-term-then-kill', 'a session that ignores the interrupt, the end of its input and SIGTERM is killed 10 s after its stop: the exit event says signal 9 and by_stop true, and claude is gone', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'ignore stop'))).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the stubborn session\'s first result');
  const [{ pid }] = (await c.ask({ op: 'status' })).sessions;

  const stopped = Date.now();
  assert.equal((await c.ask({ op: 'stop', key: key(1) })).ok, true);
  const [exit] = await c.until((events) => exits(events, key(1)).length > 0 && exits(events, key(1)), 'the exit of the session that ignores its stop, 10 s after the stop', 13_000);
  const after = Date.now() - stopped;
  assert.deepEqual({ signal: exit.signal, by_stop: exit.by_stop, code: exit.code }, { signal: 9, by_stop: true, code: null });
  assert.ok(after >= 9000, `it was given 10 s before the kill, and was killed after ${after} ms`);
  assert.equal(await runs(w, pid), false, 'claude is gone');
});

// A claude that writes 12 long lines to stderr, then blank ones, and exits.
const WRITES_12_LONG_LINES = String.raw`#!/usr/bin/env python3
import sys

for i in range(1, 13):
    sys.stderr.write("line %02d %s\n" % (i, "x" * 400))
sys.stderr.write("\n   \n")
sys.exit(3)
`;

behavior('session-host/exit-says-why-with-last-stderr', 'when claude exits by itself, attached clients get exit with its code or the signal that killed it, by_stop, by_host, by_request and output_held false, the reason "exited with code <n>" or "killed by signal <n>", and its last 8 lines of stderr that are not blank, each cut at 300 characters, without the warning for the connector the host denies', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'crash now'))).ok, true);
  const [crashed] = await c.until((events) => exits(events, key(1)).length > 0 && exits(events, key(1)), 'the exit of the session that crashed');
  assert.deepEqual(crashed, { code: 3, signal: null, by_stop: false, by_host: false, by_request: false, reason: 'exited with code 3', stderr: ['fake: something broke <here>', 'fake: second line'], output_held: false });

  assert.equal((await c.ask(start(w, 2, 'hello there'))).ok, true);
  await c.until((events) => results(events, key(2)).length === 1, 'the second session\'s first result');
  const [{ pid }] = (await c.ask({ op: 'status' })).sessions;
  await w.exec(['kill', '-KILL', String(pid)]);
  const [killed] = await c.until((events) => exits(events, key(2)).length > 0 && exits(events, key(2)), 'the exit of the session that was killed');
  assert.deepEqual(killed, { code: null, signal: 9, by_stop: false, by_host: false, by_request: false, reason: 'killed by signal 9', stderr: [], output_held: false });

  // More stderr than the event carries.
  const loud = await startHost(w, { claude: await standIn(w, 'writes-12-long-lines', WRITES_12_LONG_LINES) });
  const d = await connect(w, loud);
  assert.equal((await d.ask(start(w, 3, 'hello there'))).ok, true);
  const [long] = await d.until((events) => exits(events, key(3)).length > 0 && exits(events, key(3)), 'the exit of the claude that wrote 12 long lines to stderr');
  assert.deepEqual(long.stderr, [5, 6, 7, 8, 9, 10, 11, 12].map((i) => `line ${String(i).padStart(2, '0')} ${'x'.repeat(400)}`.slice(0, 300)), 'its last 8 lines of stderr that are not blank, each cut at 300 characters');
});

// A claude that leaves a program running in its group and writes that
// program's pid down. It exits by itself at the line of its input that
// says "leave now" (its first message, after however many requests the
// host sends before it), and otherwise once its input ends.
const LEAVES_A_PROGRAM = `#!/bin/sh
sleep 987 </dev/null >/dev/null 2>&1 &
echo $! >>"$0.left"
while read -r line; do case "$line" in *"leave now"*) exit 0 ;; esac; done
`;

behavior('session-host/leftover-children-go-with-the-session', 'when claude exits, stopped or by itself, the host kills what is left of the session\'s group of programs', async (t) => {
  const w = await world(t, { claude: true });
  const claude = await standIn(w, 'leaves-a-program', LEAVES_A_PROGRAM);
  const host = await startHost(w, { claude });
  const c = await connect(w, host);
  // The program the nth session left: the nth pid written down.
  const left = (nth) => until(async () => Number(((await w.read(`${claude}.left`)) || '').split('\n')[nth - 1]), `the pid of the program session ${nth} left running`);

  assert.equal((await c.ask(start(w, 1, 'leave now'))).ok, true);
  await c.until((events) => exits(events, key(1)).length === 1, 'the exit of the claude that left by itself');
  const first = await left(1);
  await until(async () => !(await runs(w, first)), 'the program left behind by the session that exited by itself, gone');

  assert.equal((await c.ask(start(w, 2, 'stay here'))).ok, true);
  const second = await left(2);
  assert.equal(await runs(w, second), true, 'the program runs while its session does');
  assert.equal((await c.ask({ op: 'stop', key: key(2) })).ok, true);
  await c.until((events) => exits(events, key(2)).length === 1, 'the exit of the claude that was stopped');
  await until(async () => !(await runs(w, second)), 'the program left behind by the session that was stopped, gone');
});

behavior('session-host/client-leaving-stops-nothing', 'when a session\'s one client closes its connection in the middle of a turn or between turns, the session runs on and its turn finishes; the next client that connects finds it in status and in the welcome, and can prompt it', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'work slowly'))).ok, true);
  await c.until((events) => words(events, key(1)).includes('Starting a long job.'), 'the long turn, begun');
  const [{ pid }] = (await c.ask({ op: 'status' })).sessions;

  // In the middle of the turn.
  await c.close();
  await until(async () => (await host.status()).sessions.find((s) => s.pid === pid)?.state === 'following', 'the turn, finished with no client attached');
  const next = await connect(w, host);
  const welcome = await next.ask({ op: 'hello' });
  assert.deepEqual(welcome.sessions.map((s) => [s.key, s.in_turn]), [[key(1), false]], 'the welcome names the session, between turns');
  await next.until((events) => results(events, key(1)).length === 1, 'the turn\'s result, in the next client\'s replay');
  assert.ok(words(next.events, key(1)).includes('The long job finished.'), 'the turn ran to its end');
  assert.deepEqual(exits(next.events, key(1)), []);

  // Between turns.
  await next.close();
  const third = await connect(w, host);
  assert.deepEqual((await third.ask({ op: 'status' })).sessions.map((s) => [s.key, s.pid, s.state]), [[key(1), pid, 'following']], 'the same claude runs on');
  assert.equal((await third.ask({ op: 'send', key: key(1), text: 'are you still there' })).ok, true);
  await third.until((events) => words(events, key(1)).includes('Done. You asked: are you still there'), 'the session\'s answer to the third client\'s prompt');
});

behavior('session-host/status-says-what-runs-and-no-text', 'status answers the protocol number (2), the host\'s code, its pid, the executable it starts, how many slks are attached, and for each running session its key, session id, pid, start time and state (asks while a permission ask is open, working in a turn, else following), and no word of any prompt or line', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const began = Date.now() / 1000;
  assert.equal((await c.ask(start(w, 1, 'please ask about the hidden ledger'))).ok, true);
  assert.equal((await c.ask(start(w, 2, 'work slowly through the sealed archive'))).ok, true);
  assert.equal((await c.ask(start(w, 3, 'tell me of the quiet harbour'))).ok, true);
  await asked(c, key(1));
  await c.until((events) => words(events, key(2)).includes('Starting a long job.'), 'the long turn, begun');
  await c.until((events) => results(events, key(3)).length === 1, 'the third session\'s first result');

  const { reply, ok, ...status } = await c.ask({ op: 'status' });
  assert.equal(ok, true);
  assert.deepEqual(Object.keys(status).sort(), ['claude', 'clients', 'code', 'pid', 'protocol', 'sessions']);
  assert.equal(status.clients, 1, 'clients is the slks attached: the one connection that started the sessions');
  assert.equal(status.protocol, 2);
  assert.match(status.code, /^[0-9a-f]{12}$/);
  assert.equal(status.claude, `${w.claude.at}/fake_claude.py`);
  assert.equal(await runs(w, status.pid), true, 'pid is the host\'s');
  assert.ok((await w.exec(['ps', '-o', 'args=', '-p', String(status.pid)])).stdout.includes(`--dir ${host.dir}`), 'pid is the host\'s');
  const sessions = status.sessions.sort((a, b) => a.key.localeCompare(b.key));
  assert.deepEqual(sessions.map((s) => [s.key, s.session_id, s.state]), [[key(1), sessionId(1), 'asks'], [key(2), sessionId(2), 'working'], [key(3), sessionId(3), 'following']], 'each session\'s key, session id and state');
  assert.deepEqual(sessions.map((s) => Object.keys(s).sort()), [1, 2, 3].map(() => ['key', 'pid', 'session_id', 'since', 'state']));
  assert.deepEqual(sessions.map((s) => String(s.pid)).sort(), (await claudes(w)).map((line) => line.split(' ')[0]).sort(), 'each session\'s pid is its claude\'s');
  for (const s of sessions) assert.ok(s.since >= began - 5 && s.since <= Date.now() / 1000 + 5, `since is when the session started, in seconds: ${s.since}`);
  const text = JSON.stringify(status);
  for (const said of ['ledger', 'archive', 'harbour', 'make build', 'Starting a long job', 'Done.']) assert.ok(!text.includes(said), `status holds no "${said}"`);
});
