// Starting claude: what a start may name, what the host runs for it, and
// what claude is given.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { asks, claudes, connect, exits, key, of, results, sessionId, start, startHost, words } from './host.mjs';

behavior('session-host/start-runs-the-hosts-own-claude-in-the-folder', 'a start with a key, the word claude, an existing folder and a first message is answered ok: the host\'s own executable runs with the folder as its working folder, the first message is not among its words but arrives on its input, and every attached client gets started (folder, options, worktree, session id, run), then prompt with the first message, then claude\'s lines', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const other = await connect(w, host);
  assert.equal((await other.ask({ op: 'hello' })).ok, true);

  // Fields that would choose another program or another folder change nothing.
  const reply = await c.ask(start(w, 1, 'hello there', { claude: '/bin/sh', program: '/bin/sh', cwd: '/tmp', env: { SHELL: '/bin/sh' } }));
  assert.equal(reply.ok, true, JSON.stringify(reply));
  for (const client of [c, other]) {
    await client.until((events) => results(events, key(1)).length === 1, 'the first turn\'s result on each attached connection');
    const [started, prompt, ...rest] = of(client.events, key(1));
    assert.deepEqual(Object.keys(started.started).sort(), ['folder', 'options', 'run', 'session_id', 'worktree'], 'the first event is started');
    assert.equal(started.started.folder, w.claude.folder);
    assert.equal(started.started.session_id, sessionId(1));
    assert.equal(started.started.worktree, null);
    assert.match(started.started.run, /^[0-9a-f]+$/);
    assert.deepEqual(prompt.prompt, { text: 'hello there' }, 'the second event is the prompt, with the first message');
    assert.ok(rest.length > 0 && rest.every((e) => 'line' in e), 'then claude\'s lines');
    // claude answers a control request (the host's initialize) before it
    // says anything of the first message.
    assert.equal(rest[0].line.type, 'control_response', 'claude\'s first line answers the host\'s initialize');
    assert.equal(rest[1].line.subtype, 'init');
    assert.equal(rest[1].line.cwd, w.claude.folder, 'claude says it works in the folder');
    assert.ok(words(client.events, key(1)).includes('Done. You asked: hello there'), 'claude answers the first message, which came on its input');
  }
  const record = await host.record();
  assert.equal(record.cwd, w.claude.folder, 'the stand-in was started in the folder');
  assert.ok(!record.argv.some((word) => word.includes('hello there')), `the first message is not among claude's words: ${record.argv.join(' ')}`);
  assert.equal((await c.ask({ op: 'status' })).claude, `${w.claude.at}/fake_claude.py`, 'what runs is the executable the host was started with');

  // Without a session id the start is taken too.
  const { session_id: _, ...bare } = start(w, 2, 'hello again');
  assert.equal((await c.ask(bare)).ok, true);
  await c.until((events) => of(events, key(2)).some((e) => e.started), 'the second session\'s started event');
  assert.equal(of(c.events, key(2))[0].started.session_id, null);
});

behavior('session-host/start-takes-only-the-word-claude', 'a start whose argv is not a list of words, whose first word is not exactly claude, or which holds any word after claude is refused with "argv must be a list of words", "the host starts only claude, not …" or "the command may hold only claude: … is not allowed …", and nothing starts', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const refused = [
    [/^argv must be a list of words$/, [undefined, null, 'claude', [], [7], ['claude', 7], ['claude', ['--model', 'opus']], { 0: 'claude' }]],
    [/^the host starts only claude, not /, [['/usr/local/bin/claude'], [`${w.claude.at}/fake_claude.py`], ['bash'], ['bash', '-c', 'claude'], ['Claude'], ['claude '], ['./claude'], ['']]],
    [/^the command may hold only claude: .* is not allowed /, [
      ['claude', '--dangerously-skip-permissions'], ['claude', '--permission-mode', 'bypassPermissions'], ['claude', '--permission-mode=bypassPermissions'],
      ['claude', '--settings', '{}'], ['claude', '--add-dir', '/'], ['claude', '--model', 'opus'], ['claude', '-c'], ['claude', '-pc'],
      ['claude', 'mcp'], ['claude', '\u2014model'], ['claude', '--MODEL', 'opus'], ['claude', '--worktree=x'], ['claude', ''], ['claude', 'claude'],
    ]],
  ];
  for (const [words, argvs] of refused) {
    (await c.askAll(argvs.map((argv) => ({ ...start(w, 1, 'hello there'), argv })))).forEach((reply, i) => {
      assert.equal(reply.ok, false, `argv ${JSON.stringify(argvs[i])} is refused`);
      assert.match(reply.error, words, `argv ${JSON.stringify(argvs[i])}`);
    });
  }
  assert.equal(await host.record(), undefined, 'no claude was started by any refused start');
  assert.deepEqual(await claudes(w), []);
  assert.deepEqual((await c.ask({ op: 'status' })).sessions, []);

  // The same on a start that resumes: a session runs to its end, then
  // each of those argvs comes with its id.
  assert.equal((await c.ask(start(w, 2, 'hello there'))).ok, true);
  await c.until((events) => results(events, key(2)).length === 1, 'the first result of the session to resume');
  assert.equal((await c.ask({ op: 'stop', key: key(2) })).ok, true);
  await c.until((events) => exits(events, key(2)).length === 1, 'the exit of the session to resume');
  await w.exec(['rm', '-f', `${host.dir}.claude.json`]);
  const { session_id: _, first_message: __, ...again } = start(w, 2, 'x');
  for (const [words, argvs] of refused) {
    (await c.askAll(argvs.map((argv) => ({ ...again, resume: sessionId(2), argv })))).forEach((reply, i) => {
      assert.equal(reply.ok, false, `argv ${JSON.stringify(argvs[i])} is refused on a start that resumes`);
      assert.match(reply.error, words, `argv ${JSON.stringify(argvs[i])} on a start that resumes`);
    });
  }
  assert.equal(await host.record(), undefined, 'no claude was started by any refused start that resumes');
  assert.deepEqual(await claudes(w), []);

  // The one word alone is taken, by the same requests.
  assert.equal((await c.ask(start(w, 1, 'hello there'))).ok, true);
  assert.equal((await c.ask({ ...again, resume: sessionId(2) })).ok, true, 'the start that resumes, with the one word');
});

behavior('session-host/start-refused-for-folder-or-first-message', 'a start whose folder is relative, missing, not a folder or not a string is refused with "the folder … does not exist", and one for a new session whose first message is missing, blank or not a string with "no first message"; nothing starts', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const folders = ['work/claude-folder', '.', '', '/no/such/folder', `${w.claude.folder}/missing`, `${w.claude.at}/host.py`, 7, null, [w.claude.folder], undefined];
  (await c.askAll(folders.map((folder) => ({ ...start(w, 1, 'hello there'), folder })))).forEach((reply, i) => {
    assert.equal(reply.ok, false, `the folder ${JSON.stringify(folders[i])} is refused`);
    assert.match(reply.error, /^the folder .* does not exist$/, `the folder ${JSON.stringify(folders[i])}`);
  });
  const firsts = [undefined, null, '', '   ', '\n\t', 7, ['hello'], { text: 'hello' }];
  (await c.askAll(firsts.map((first) => ({ ...start(w, 1, 'x'), first_message: first })))).forEach((reply, i) => {
    assert.deepEqual({ ok: reply.ok, error: reply.error }, { ok: false, error: 'no first message' }, `the first message ${JSON.stringify(firsts[i])}`);
  });
  assert.equal(await host.record(), undefined, 'no claude was started');
  assert.deepEqual((await c.ask({ op: 'status' })).sessions, []);
  assert.equal((await c.ask(start(w, 1, 'hello there'))).ok, true, 'with the folder and a first message the same start is taken');
});

behavior('session-host/one-session-per-key', 'while a session runs for a key, a start for that key from any client is refused with "a session already runs for <key>" and the running session is untouched; once it has ended, a start for the key is taken', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  const other = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'please ask'))).ok, true);
  await c.until((events) => asks(events, key(1)).length === 1, 'the first session\'s permission ask');
  const before = (await c.ask({ op: 'status' })).sessions;
  assert.equal(before.length, 1);

  // A session that ended earlier, under another key: its id can be resumed.
  assert.equal((await c.ask(start(w, 2, 'hello there'))).ok, true);
  await c.until((events) => of(events, key(2)).some((e) => e.line?.type === 'result'), 'the second session\'s first result');
  // It runs between turns: a start for its key is refused then too.
  for (const [who, client] of [['the client that started it', c], ['another client', other]]) {
    const between = await client.ask(start(w, 2, 'hello there'));
    assert.deepEqual({ ok: between.ok, error: between.error }, { ok: false, error: `a session already runs for ${key(2)}` }, `a second start from ${who} while the session is between turns`);
  }
  assert.equal((await claudes(w)).length, 2, 'one claude a key, also for the session between turns');
  assert.equal((await c.ask({ op: 'stop', key: key(2) })).ok, true);
  await c.until((events) => of(events, key(2)).some((e) => e.exit), 'the second session\'s exit');

  const { session_id: _, first_message: __, ...again } = start(w, 1, 'x');
  for (const [who, client] of [['the client that started it', c], ['another client', other]]) {
    const fresh = await client.ask(start(w, 1, 'hello there'));
    assert.deepEqual({ ok: fresh.ok, error: fresh.error }, { ok: false, error: `a session already runs for ${key(1)}` }, `a second start from ${who}`);
    const resumed = await client.ask({ ...again, resume: sessionId(2) });
    assert.deepEqual({ ok: resumed.ok, error: resumed.error }, { ok: false, error: `a session already runs for ${key(1)}` }, `a start from ${who} that resumes an ended session under the key`);
    // Waits on slk: a start that resumes the very session that runs for the key is refused with "This session runs in another Claude Code ..., so it was not continued", where the entry's words are "a session already runs for <key>"; either is taken here, and no other refusal.
    const own = await client.ask({ ...again, resume: sessionId(1) });
    assert.ok(own.ok === false && (own.error === `a session already runs for ${key(1)}` || /^This session runs in another Claude Code .*, so it was not continued$/.test(own.error)), `a start from ${who} that resumes the session that runs is refused because it runs: ${JSON.stringify(own)}`);
  }
  assert.deepEqual((await c.ask({ op: 'status' })).sessions, before, 'the running session is as it was: one claude, the same one, its ask still open');
  assert.equal((await claudes(w)).length, 1);

  assert.equal((await c.ask({ op: 'stop', key: key(1) })).ok, true);
  await c.until((events) => of(events, key(1)).some((e) => e.exit), 'the first session\'s exit');
  assert.equal((await other.ask(start(w, 1, 'hello there'))).ok, true, 'a start for the key after its session ended');
});

behavior('session-host/at-most-8-sessions', 'with 8 sessions running, a start for a ninth key is refused with "8 sessions run already; stop one first." and nothing starts', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  (await c.askAll([1, 2, 3, 4, 5, 6, 7, 8].map((n) => start(w, n, 'hello there')))).forEach((reply, i) => assert.equal(reply.ok, true, `session ${i + 1} starts`));
  const ninth = await c.ask(start(w, 9, 'hello there'));
  assert.deepEqual({ ok: ninth.ok, error: ninth.error }, { ok: false, error: '8 sessions run already; stop one first.' }, 'the start for a ninth key');
  assert.equal((await c.ask({ op: 'status' })).sessions.length, 8);
  assert.equal((await claudes(w)).length, 8, 'eight claudes run, not nine');
  assert.ok(!c.events.some((e) => e.key === key(9)), 'no event for the ninth key');
});

behavior('session-host/claude-that-cannot-start-says-so', 'when the host\'s executable cannot be run, a start that passes every check is answered "could not start: <why>", attached clients get an exit event for the key with that reason, no code, no signal, by_stop false and no stderr, and the key is free for another start', async (t) => {
  const w = await world(t, { claude: true });
  // An executable file whose interpreter is missing.
  const cannot = '/tmp/session-host/no-interpreter';
  await w.write(cannot, '#!/no/such/interpreter\n');
  await w.exec(['chmod', '+x', cannot]);
  const host = await startHost(w, { claude: cannot });
  const c = await connect(w, host);
  const other = await connect(w, host);
  assert.equal((await other.ask({ op: 'hello' })).ok, true);

  for (const round of [1, 2]) {
    const reply = await c.ask(start(w, 1, 'hello there'));
    assert.equal(reply.ok, false);
    assert.match(reply.error, /^could not start: \S/, `start number ${round} for the key says why claude could not start`);
    for (const client of [c, other]) {
      await client.until((events) => of(events, key(1)).filter((e) => e.exit).length === round, `exit number ${round} for the key on each attached connection`);
      assert.deepEqual(of(client.events, key(1)).filter((e) => e.exit).at(-1).exit, { code: null, signal: null, by_stop: false, reason: reply.error, stderr: [] });
    }
  }
  assert.deepEqual((await c.ask({ op: 'status' })).sessions, []);
});

behavior('session-host/session-gets-none-of-slks-variables', 'a host started with CLAUDECODE, an SLK_HOST_CONFIG_… key, SLK_CLAUDE_HOST_TOKEN and other SLK_ variables in its environment gives claude no CLAUDECODE and no variable whose name starts with SLK_', async (t) => {
  const w = await world(t, { claude: true });
  const given = { CLAUDECODE: '1', SLK_HOST_CONFIG_ANTHROPIC_API_KEY: 'invented-key', SLK_CLAUDE_HOST_TOKEN: 'invented-token', SLK_CLAUDE_HOST_ADDR: '127.0.0.1:1', SLK_ANYTHING: 'x', SLK_: 'y' };
  const host = await startHost(w, { env: given });
  // The host itself holds them: what claude lacks, the host took away.
  const held = (await w.exec(['sh', '-c', 'tr "\\0" "\\n" </proc/"$1"/environ', 'sh', String(await host.pid())])).stdout.split('\n').map((l) => l.split('=')[0]);
  assert.deepEqual(Object.keys(given).filter((name) => !held.includes(name)), [], 'the host holds every variable it was started with');

  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'hello there'))).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the first turn\'s result');
  const record = await host.record();
  assert.deepEqual({ claudecode: record.claudecode, token: record.has_token, slk: record.slk_env }, { claudecode: false, token: false, slk: [] }, 'what claude was given of CLAUDECODE, the token, and the names that start with SLK_');
});
