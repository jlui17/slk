// Events: what every connection gets, what the host keeps of a session,
// and what a client that comes back is sent.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { answered, asked, asks, connect, counts, exits, key, of, pieces, range, results, sessionId, start, startHost, talk, words } from './host.mjs';

const prompts = (events, k) => of(events, k).filter((e) => e.prompt).map((e) => e.prompt);
// A session's run id, as its newest started event names it.
const run = (events, k) => of(events, k).filter((e) => e.started).at(-1).started.run;
// A send's line, for many in one write.
const send = (k, text) => ({ op: 'send', key: k, text });

behavior('session-host/prompt-and-answer-reach-every-connection', 'when one of two attached clients sends a prompt or answers an open ask, both get a prompt event with the text (a start\'s first message too) or an answered event with the ask\'s id, the choice and a deny\'s words; a client that connects later gets them in its replay, in the order prompt, ask, answered', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  const b = await connect(w, host);
  assert.equal((await a.ask({ op: 'hello' })).ok, true);
  assert.equal((await b.ask({ op: 'hello' })).ok, true);

  assert.equal((await a.ask(start(w, 1, 'please ask'))).ok, true);
  const ask = await asked(b, key(1));
  assert.equal((await b.ask({ op: 'answer', key: key(1), request_id: ask.request_id, allow: false, text: 'Not on a Friday.' })).ok, true);
  await a.until((events) => results(events, key(1)).length === 1, 'the result of the turn that asked');
  assert.equal((await a.ask(send(key(1), 'thank you anyway'))).ok, true);

  const late = await connect(w, host);
  assert.equal((await late.ask({ op: 'hello' })).ok, true);
  for (const [who, client] of [['the client that prompted', a], ['the client that answered', b], ['a client that connected later', late]]) {
    await client.until((events) => words(events, key(1)).includes('Done. You asked: thank you anyway'), 'claude\'s answer to the second prompt, on every connection');
    assert.deepEqual(prompts(client.events, key(1)), [{ text: 'please ask' }, { text: 'thank you anyway' }], `${who} got each prompt once`);
    assert.deepEqual(answered(client.events, key(1)), [{ request_id: ask.request_id, allow: false, text: 'Not on a Friday.' }], `${who} got the answer once`);
    const mine = of(client.events, key(1));
    const order = [mine.findIndex((e) => e.prompt), mine.findIndex((e) => e.line?.request_id === ask.request_id && e.line.type === 'control_request'), mine.findIndex((e) => e.answered), mine.findLastIndex((e) => e.prompt)];
    assert.deepEqual(order, [...order].sort((x, y) => x - y), `${who} got them in the order prompt, ask, answered, prompt`);
    assert.ok(order[0] >= 0 && order[1] > 0);
  }
});

behavior('session-host/hello-replays-what-was-missed-once', 'a client that saw a session\'s events up to count n of its run and says hello with that count after coming back gets the welcome first, then exactly the session\'s events after n, in order, each once, then live events: none falls between the replay and the live ones, and none comes twice', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  assert.equal((await a.ask({ op: 'hello' })).ok, true);
  assert.equal((await a.ask(start(w, 1, 'hello there'))).ok, true);
  await a.until((events) => results(events, key(1)).length === 1, 'the first turn\'s result');
  const seen = counts(a.events, key(1)).at(-1);
  assert.deepEqual(counts(a.events, key(1)), range(1, seen));
  await a.close();

  // The session goes on while that client is away.
  const b = await connect(w, host);
  assert.equal((await b.ask(send(key(1), 'while you were away'))).ok, true);
  await b.until((events) => results(events, key(1)).length === 1, 'the result of the turn the client missed');

  const back = await connect(w, host);
  const welcome = await back.ask({ op: 'hello', since: { [key(1)]: { run: run(a.events, key(1)), n: seen } } });
  assert.equal(JSON.parse(back.text.split('\n')[0]).reply, welcome.reply, 'the welcome is the first line of the connection');
  assert.deepEqual(welcome.sessions.map((s) => [s.key, 'lost' in s]), [[key(1), false]], 'nothing was lost');
  assert.ok(welcome.sessions[0].n > seen, 'the session went on');

  // Live events follow the replay.
  assert.equal((await b.ask(send(key(1), 'and one more'))).ok, true);
  await b.until((events) => results(events, key(1)).length === 2, 'the result of the turn after the hello');
  const last = counts(b.events, key(1)).at(-1);
  await back.until((events) => counts(events, key(1)).at(-1) === last, 'the session\'s last event on the connection that came back');
  assert.deepEqual(counts(back.events, key(1)), range(seen + 1, last), 'the events after the count it had, each once, with no gap between the replay and the live ones');
});

behavior('session-host/hello-for-another-run-gets-everything', 'a hello that names no count for a session, another run\'s id, or a count that is not a whole number of 0 or more is sent every event the host still keeps for the session, from the first kept', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  assert.equal((await a.ask(start(w, 1, 'hello there'))).ok, true);
  await a.until((events) => results(events, key(1)).length === 1, 'the first turn\'s result');
  const total = counts(a.events, key(1)).at(-1);
  const mine = run(a.events, key(1));
  const replayed = async (since) => counts((await talk(w, host, [{ op: 'hello', id: 1, since }], { settle: 0.5 })).events, key(1));

  // The run's own id with a whole count gets what comes after it.
  assert.deepEqual(await replayed({ [key(1)]: { run: mine, n: 4 } }), range(5, total), 'a hello with the run and the count 4 gets the events after 4');
  const sinces = {
    'no since': undefined,
    'a since that names another session only': { [key(2)]: { run: mine, n: 4 } },
    'another run\'s id': { [key(1)]: { run: mine === '0'.repeat(8) ? '1'.repeat(8) : '0'.repeat(8), n: 4 } },
    'no run': { [key(1)]: { n: 4 } },
    'no count': { [key(1)]: { run: mine } },
    'a count below 0': { [key(1)]: { run: mine, n: -1 } },
    'a count that is a string': { [key(1)]: { run: mine, n: '4' } },
    'a count that is not whole': { [key(1)]: { run: mine, n: 4.5 } },
    'a count that is null': { [key(1)]: { run: mine, n: null } },
    'a bare number for the session': { [key(1)]: 4 },
    'a since that is a list': [key(1), mine, 4],
  };
  for (const [what, since] of Object.entries(sinces)) assert.deepEqual(await replayed(since), range(1, total), `a hello with ${what} gets every event kept, from the first`);
});

behavior('session-host/new-run-counts-from-one', 'when a session starts again for a key whose session ended, new or resumed, its started event names a new run id and its events count from 1, and the earlier run\'s events and exit are no longer in any welcome or replay', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  assert.equal((await a.ask({ op: 'hello' })).ok, true);
  const { session_id: _, ...resume } = start(w, 1, 'hello again');
  const starts = [start(w, 1, 'hello there'), { ...resume, resume: sessionId(1) }, start(w, 1, 'hello anew', { session_id: sessionId(7) })];
  for (const [i, request] of starts.entries()) {
    assert.equal((await a.ask(request)).ok, true, `start number ${i + 1} for the key`);
    await a.until((events) => results(events, key(1)).length === i + 1, `the first result of run ${i + 1}`);
    if (i === starts.length - 1) break;
    assert.equal((await a.ask({ op: 'stop', key: key(1) })).ok, true);
    await a.until((events) => exits(events, key(1)).length === i + 1, `the exit of run ${i + 1}`);
  }
  // The key's events, run by run: each begins at its started event.
  const mine = of(a.events, key(1));
  const begins = mine.flatMap((e, i) => (e.started ? [i] : []));
  const runs = begins.map((at, i) => mine.slice(at, begins[i + 1]));
  assert.equal(runs.length, 3);
  assert.equal(new Set(runs.map((events) => events[0].started.run)).size, 3, 'each run has an id of its own');
  for (const events of runs) assert.deepEqual(events.map((e) => e.n), range(1, events.length), 'a run\'s events count from 1');

  const late = await connect(w, host);
  const welcome = await late.ask({ op: 'hello' });
  assert.deepEqual(welcome.sessions.map((s) => [s.key, s.run, 'exit' in s]), [[key(1), runs[2][0].started.run, false]], 'the welcome names the newest run, and no earlier exit');
  await late.until((events) => results(events, key(1)).length === 1, 'the newest run\'s result in the replay');
  assert.deepEqual(late.events.map((e) => [e.key, e.n]), runs[2].map((e) => [key(1), e.n]), 'the replay holds the newest run\'s events and nothing of the earlier runs');
  assert.deepEqual(exits(late.events, key(1)), []);
});

behavior('session-host/kept-events-are-bounded-and-lost-is-counted', 'for a session that has written more than its last 2,000 events, a hello with a count older than the oldest kept gets what is kept, and the welcome\'s entry for the session says lost: how many events after its count are gone; with nothing gone the entry has no lost', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  assert.equal((await a.ask(start(w, 1, 'hello there'))).ok, true);
  await a.until((events) => results(events, key(1)).length === 1, 'the first turn\'s result');
  const seen = counts(a.events, key(1)).at(-1);
  const mine = run(a.events, key(1));

  // 320 more turns, each a prompt and claude's lines: well past 2,000 events.
  await a.say(range(1, 320).map((i) => JSON.stringify(send(key(1), `question ${i}`))).join('\n'));
  await a.until((events) => results(events, key(1)).length === 321, 'the result of the last of 321 turns', 90_000);
  const total = counts(a.events, key(1)).at(-1);
  assert.ok(total > 2000 + seen, `the session wrote ${total} events`);

  const old = await connect(w, host);
  const welcome = await old.ask({ op: 'hello', since: { [key(1)]: { run: mine, n: seen } } });
  await old.until((events) => counts(events, key(1)).at(-1) === total, 'the last kept event in the replay', 60_000);
  assert.deepEqual(counts(old.events, key(1)), range(total - 1999, total), 'the replay is the session\'s last 2,000 events');
  assert.equal(welcome.sessions[0].lost, total - seen - 2000, 'lost counts the events after the client\'s count that are gone');

  const recent = await talk(w, host, [{ op: 'hello', id: 1, since: { [key(1)]: { run: mine, n: total - 10 } } }], { settle: 0.5 });
  assert.deepEqual(counts(recent.events, key(1)), range(total - 9, total));
  assert.equal('lost' in recent.replies[0].sessions[0], false, 'with nothing gone the entry has no lost');
});

behavior('session-host/reply-pieces-are-live-only', 'a piece of a message claude is still writing (a stream_event line, which claude writes because the host starts it with --include-partial-messages) is sent to every attached client as it comes, carries no count and is kept for no replay: the session\'s counted events count on as if no piece came between them, and a client that says hello afterwards gets every counted event and no piece', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  const b = await connect(w, host);
  assert.equal((await a.ask({ op: 'hello' })).ok, true);
  assert.equal((await b.ask({ op: 'hello' })).ok, true);
  assert.equal((await a.ask(start(w, 1, 'hello there'))).ok, true);

  const written = (events) => pieces(events, key(1)).filter((e) => e.line.event.delta?.type === 'text_delta').map((e) => e.line.event.delta.text);
  for (const [who, client] of [['the client that started the session', a], ['the other attached client', b]]) {
    await client.until((events) => results(events, key(1)).length === 1, `the first turn's result on ${who}`);
    assert.ok(written(client.events).length > 1, `${who} got the reply's text in pieces`);
    assert.equal(written(client.events).join(''), words(client.events, key(1)).join(''), `on ${who}, the pieces together are the text of the whole lines`);
    assert.deepEqual(pieces(client.events, key(1)).filter((e) => 'n' in e), [], `on ${who}, no piece carries a count`);
    const mine = counts(client.events, key(1));
    assert.deepEqual(mine, range(1, mine.length), `on ${who}, the counted events count on as if no piece came between them`);
  }

  const total = counts(a.events, key(1)).at(-1);
  const late = await connect(w, host);
  const welcome = await late.ask({ op: 'hello' });
  assert.deepEqual(welcome.sessions.map((s) => [s.key, s.n, 'lost' in s]), [[key(1), total, false]], 'the welcome counts no piece and says nothing was lost');
  await late.until((events) => counts(events, key(1)).at(-1) === total, 'the session\'s last counted event in the replay');
  await stays(async () => pieces((await late.read()).events, key(1)).length === 0, 'no piece in the replay', 1000);
  assert.deepEqual(counts(late.events, key(1)), range(1, total), 'the replay is every counted event, each once');
});

behavior('session-host/welcome-names-each-session-as-it-stands', 'the welcome holds the protocol number, the host\'s id, its code, stale, the models claude listed, the sessions a shutdown request ended (none here), and one entry per session: key, run, session id, folder, worktree, the options it runs with, when it started, and its last count; a running one also says whether it is in a turn and carries each open ask\'s line as claude wrote it, and an ended one carries its exit instead', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  const began = Date.now() / 1000;
  assert.equal((await a.ask(start(w, 1, 'hello there'))).ok, true);
  assert.equal((await a.ask(start(w, 2, 'please ask', { options: { model: 'sonnet', effort: 'high' } }))).ok, true);
  assert.equal((await a.ask(start(w, 3, 'crash now'))).ok, true);
  await a.until((events) => results(events, key(1)).length === 1, 'the first session\'s result');
  const ask = await asked(a, key(2));
  await a.until((events) => exits(events, key(3)).length === 1, 'the third session\'s exit');

  const b = await connect(w, host);
  const { reply, ok, sessions, ...head } = await b.ask({ op: 'hello' });
  assert.equal(ok, true);
  assert.deepEqual(Object.keys(head).sort(), ['code', 'host_id', 'models', 'protocol', 'stale', 'stopped']);
  assert.deepEqual(head.stopped, [], 'no session was ended by a shutdown request');
  assert.deepEqual({ protocol: head.protocol, stale: head.stale }, { protocol: 2, stale: false });
  assert.match(head.code, /^[0-9a-f]{12}$/);
  assert.match(head.host_id, /^[0-9a-f]+$/);

  const [between, asking, ended] = [1, 2, 3].map((n) => sessions.find((s) => s.key === key(n)));
  assert.equal(sessions.length, 3);
  const options = { model: 'default', effort: 'default', mode: 'auto', where: 'folder', chrome: 'off', fast: 'off' };
  for (const [n, entry, more] of [[1, between, options], [2, asking, { ...options, model: 'sonnet', effort: 'high' }], [3, ended, options]]) {
    const { started_at: startedAt, in_turn: inTurn, asks: open, exit, ...rest } = entry;
    assert.deepEqual(rest, { key: key(n), run: run(a.events, key(n)), session_id: sessionId(n), folder: w.claude.folder, worktree: null, options: more, n: counts(a.events, key(n)).at(-1) }, `the entry of session ${n}`);
    assert.ok(startedAt >= began - 5 && startedAt <= Date.now() / 1000 + 5, `session ${n} says when it started, in seconds: ${startedAt}`);
  }
  assert.deepEqual({ in_turn: between.in_turn, asks: between.asks, exit: 'exit' in between }, { in_turn: false, asks: [], exit: false }, 'the session between turns');
  assert.deepEqual({ in_turn: asking.in_turn, asks: asking.asks, exit: 'exit' in asking }, { in_turn: true, asks: [ask], exit: false }, 'the session with an open ask carries the ask\'s line as claude wrote it');
  assert.deepEqual({ in_turn: 'in_turn' in ended, asks: 'asks' in ended, exit: ended.exit }, { in_turn: false, asks: false, exit: exits(a.events, key(3))[0] }, 'the ended session carries its exit instead');
});

behavior('session-host/ended-session-forgotten-after-30-minutes', 'once the time the host keeps an ended session has passed (30 minutes; the host\'s --ended-keep sets another), a welcome does not name it and a replay holds nothing of it', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w, { flags: ['--ended-keep', '6'] });
  const a = await connect(w, host);
  assert.equal((await a.ask(start(w, 2, 'hello there'))).ok, true);
  await a.until((events) => results(events, key(2)).length === 1, 'the second session\'s result');
  assert.equal((await a.ask(start(w, 1, 'crash now'))).ok, true);
  await a.until((events) => exits(events, key(1)).length === 1, 'the first session\'s exit');
  const welcome = () => talk(w, host, [{ op: 'hello', id: 1 }], { settle: 0.5 });

  const first = await welcome();
  assert.deepEqual(first.replies[0].sessions.map((s) => s.key).sort(), [key(1), key(2)], 'just after its end the welcome names the ended session');
  assert.ok(of(first.events, key(1)).length > 0, 'and the replay holds its events');

  const later = await until(async () => {
    const got = await welcome();
    return !got.replies[0].sessions.some((s) => s.key === key(1)) && got;
  }, 'a welcome that no longer names the ended session');
  assert.deepEqual(of(later.events, key(1)), [], 'the replay holds nothing of it');
  assert.deepEqual(later.replies[0].sessions.map((s) => s.key), [key(2)], 'the session that still runs is kept');
  assert.ok(of(later.events, key(2)).length > 0);
});

behavior('session-host/hello-again-on-a-live-connection', 'an attached client that says hello again on the same connection gets a welcome and the replay again, and each later event once, not twice', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  assert.equal((await a.ask(start(w, 1, 'hello there'))).ok, true);
  await a.until((events) => results(events, key(1)).length === 1, 'the first turn\'s result');
  const had = counts(a.events, key(1)).length;
  assert.deepEqual(counts(a.events, key(1)), range(1, had));

  const welcome = await a.ask({ op: 'hello' });
  assert.deepEqual(welcome.sessions.map((s) => [s.key, s.n]), [[key(1), had]]);
  await a.until((events) => counts(events, key(1)).length === 2 * had, 'the replay, again, behind the second hello');
  assert.deepEqual(counts(a.events, key(1)), [...range(1, had), ...range(1, had)]);

  assert.equal((await a.ask(send(key(1), 'and once more'))).ok, true);
  await a.until((events) => results(events, key(1)).length >= 3, 'the result of the turn after the second hello');
  const later = () => counts(a.events, key(1)).slice(2 * had);
  const last = later().at(-1);
  await stays(async () => {
    await a.read();
    return JSON.stringify(later()) === JSON.stringify(range(had + 1, last));
  }, 'each later event once', 1000);
});

behavior('session-host/events-in-order-on-every-connection', 'with several sessions taking turns, options being set again and again, and clients saying hello and leaving, each session\'s events arrive on every connection in the order of their count, with no gap after the replay\'s first, and no connection stalls', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const a = await connect(w, host);
  assert.equal((await a.ask({ op: 'hello' })).ok, true);
  const keys = [key(1), key(2), key(3)];
  (await a.askAll([1, 2, 3].map((n) => start(w, n, 'hello there')))).forEach((r) => assert.equal(r.ok, true));

  // One round: ten prompts a session, the sessions in turn, and a model
  // set between them.
  let sets = 0;
  const round = (n) => a.say(range(1, 10).flatMap((i) => [
    ...keys.map((k) => JSON.stringify(send(k, `round ${n} question ${i}`))),
    JSON.stringify({ op: 'set', key: keys[i % 3], option: 'model', value: ++sets % 2 ? 'sonnet' : 'opus', id: 10_000 + sets }),
  ]).join('\n'));

  const clients = { 'the client there from the start': a };
  await round(1);
  clients['a client that said hello after the first round began'] = await connect(w, host);
  await clients['a client that said hello after the first round began'].say({ op: 'hello', id: 1 });
  await round(2);
  const leaver = await connect(w, host);
  await leaver.say({ op: 'hello', id: 1 });
  await round(3);
  await leaver.close();
  clients['a client that said hello after the third round began'] = await connect(w, host);
  await clients['a client that said hello after the third round began'].say({ op: 'hello', id: 1 });
  await round(4);

  await a.until((events) => keys.every((k) => results(events, k).length === 41), 'the last result of every session, on the first connection', 90_000);
  await a.until(() => a.replies.filter((r) => r.reply > 10_000).length === sets, 'the reply to every set', 30_000);
  const last = Object.fromEntries(keys.map((k) => [k, counts(a.events, k).at(-1)]));
  for (const [who, client] of Object.entries(clients)) {
    await client.until((events) => keys.every((k) => counts(events, k).at(-1) === last[k]), `every session's last event on ${who}: no connection stalls`, 60_000);
    for (const k of keys) {
      const got = counts(client.events, k);
      assert.deepEqual(got, range(got[0], last[k]), `on ${who}, a session's events come in the order of their count, with no gap`);
    }
  }
  assert.deepEqual(keys.map((k) => counts(a.events, k)[0]), [1, 1, 1]);
  assert.ok(a.events.some((e) => e.options), 'options were set while the sessions took turns');
  const left = keys.map((k) => counts(leaver.events, k));
  for (const got of left) assert.deepEqual(got, range(got[0], got.at(-1)), 'in order too on the connection that left');
});

behavior('session-host/connection-that-reads-nothing-is-dropped', 'a client that stops reading without closing is dropped once events have waited for it for the host\'s send wait (10 s; --send-wait sets another): the host closes that connection; meanwhile and afterwards the other client gets every event, a new client is welcomed at once, and a stop reports its exit', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w, { flags: ['--send-wait', '1'] });
  const a = await connect(w, host);
  const frozen = await connect(w, host);
  assert.equal((await a.ask({ op: 'hello' })).ok, true);
  assert.equal((await frozen.ask({ op: 'hello' })).ok, true);
  assert.equal((await a.ask(start(w, 1, 'hello there'))).ok, true);
  await frozen.until((events) => results(events, key(1)).length === 1, 'the first turn\'s result on the connection that will stop reading');
  await frozen.pause();
  const before = a.text.length;

  // More than a connection that reads nothing can hold: the host asks
  // the kernel to hold 1 MB for each. These 400 turns wrote 5.9 MB
  // (2026-12-23), and the kernel of the test's container held 0.5 MB of
  // them for the connection (44 kB with nothing asked).
  await a.say(range(1, 400).map((i) => JSON.stringify(send(key(1), `question ${i}`))).join('\n'));
  await a.until((events) => results(events, key(1)).length === 401, 'the result of the last of 401 turns, on the client that reads', 90_000);
  const wrote = a.text.length - before;
  assert.ok(wrote > 2 ** 20, `the session wrote ${wrote} bytes while one client read nothing, more than the 1 MB the host holds for it`);
  const total = counts(a.events, key(1)).at(-1);
  assert.deepEqual(counts(a.events, key(1)), range(1, total), 'the client that reads got every event');

  const fresh = await connect(w, host);
  assert.equal((await fresh.ask({ op: 'hello' })).ok, true, 'a new client is welcomed');
  assert.equal((await a.ask({ op: 'stop', key: key(1) })).ok, true);
  await fresh.until((events) => exits(events, key(1)).length === 1, 'the stop\'s exit, on the new client');
  await a.until((events) => exits(events, key(1)).length === 1, 'the stop\'s exit, on the client that reads');

  // Reading again, the frozen connection finds what was sent before the
  // host gave up on it, and then its end.
  await frozen.resume();
  await until(() => frozen.closed(), 'the connection that read nothing, closed by the host');
  assert.ok(counts(frozen.events, key(1)).length < total, 'it was not sent everything');
});

behavior('session-host/unanswered-ask-interrupted-when-nobody-is-attached', 'when a session\'s ask has been open and no client attached for the host\'s ask wait (30 minutes; --ask-wait sets another), counted from the later of the ask\'s start and the last client\'s leaving, the host interrupts the turn, once: claude withdraws the ask, the session is between turns, and a client that comes back gets the note "Interrupted: nobody answered for … min while slk was away." in its replay; while a client is attached the ask waits', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w, { flags: ['--ask-wait', '4'] });
  const a = await connect(w, host);
  assert.equal((await a.ask({ op: 'hello' })).ok, true);
  assert.equal((await a.ask(start(w, 1, 'please ask'))).ok, true);
  const ask = await asked(a, key(1));
  const state = async () => (await host.status()).sessions[0].state;

  // Longer than the ask wait, with a client attached: the ask stays open.
  await stays(async () => (await state()) === 'asks', 'the ask, open while a client is attached', 6000);
  assert.deepEqual(of(a.events, key(1)).filter((e) => e.note), []);
  const seen = counts(a.events, key(1)).at(-1);
  await a.close();
  const left = Date.now();

  await until(async () => (await state()) === 'following', 'the session between turns, its ask interrupted with nobody attached');
  const after = Date.now() - left;
  assert.ok(after >= 2500, `the wait counts from the last client's leaving, not from the ask's start: interrupted ${after} ms after it left`);

  const back = await connect(w, host);
  const welcome = await back.ask({ op: 'hello', since: { [key(1)]: { run: run(a.events, key(1)), n: seen } } });
  assert.deepEqual(welcome.sessions.map((s) => [s.in_turn, s.asks]), [[false, []]], 'the welcome names no open ask');
  await back.until((events) => results(events, key(1)).length === 1, 'the interrupted turn\'s result in the replay');
  const notes = of(back.events, key(1)).filter((e) => e.note).map((e) => e.note);
  assert.equal(notes.length, 1, 'one note: the host interrupted once');
  assert.match(notes[0], /^Interrupted: nobody answered for \d+ min while slk was away\.$/);
  assert.ok(of(back.events, key(1)).some((e) => e.line?.type === 'control_cancel_request' && e.line.request_id === ask.request_id), 'claude withdrew the ask');
  assert.equal(asks(back.events, key(1)).length, 0);
});
