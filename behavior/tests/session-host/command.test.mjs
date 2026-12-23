// The status and stop commands for a role's host, and where a role's host
// lives. The world holds the host's program and not the shell script that
// passes its words on to it (tools/claude-host.sh), so these tests give
// the same words to the program the script runs.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { asked, claudes, connect, exists, hostFile, key, results, runs, serves, sessionId, start, startHost } from './host.mjs';

const WORK = '/tmp/session-host';
const CACHE = `${WORK}/cache`;
const USER = `${CACHE}/slk-sandbox/claude-host-user`;
// command runs the host's program with the command's words, as the
// script does, under a cache folder of the test's own.
const command = async (w, words, { file, env = {} } = {}) => w.exec(['python3', '-I', file ?? await hostFile(w), ...words], { env: { XDG_CACHE_HOME: CACHE, ...env }, allowFail: true });
const said = (got) => ({ code: got.code, stdout: got.stdout });

behavior('session-host/folder-per-role-and-checkout', 'the user role\'s host lives in slk-sandbox/claude-host-user/ under the cache folder ($XDG_CACHE_HOME, else ~/.cache); each agent checkout\'s host lives in its own slk-sandbox/claude-host-agent-<8 hex>/ there, the same folder every time for the same checkout path and another folder for another path; status agent run in a checkout looks in that checkout\'s folder', async (t) => {
  const w = await world(t, { claude: true });
  // Two checkouts, each with the host's program where a checkout keeps it.
  const checkouts = { a: `${WORK}/checkouts/a`, b: `${WORK}/checkouts/b` };
  const program = (name) => `${checkouts[name]}/tools/claude-host/host.py`;
  for (const name of ['a', 'b']) await w.exec(['sh', '-c', 'mkdir -p "$(dirname "$2")" && cp "$1" "$2"', 'sh', await hostFile(w), program(name)]);
  // The agent role's folder for each of the two paths: the 8 hex digits
  // are the first of the SHA-256 of the checkout's path, worked out once
  // by hand for these two.
  const agent = { a: `${CACHE}/slk-sandbox/claude-host-agent-93908bb9`, b: `${CACHE}/slk-sandbox/claude-host-agent-2dabd384` };
  const none = (role) => ({ code: 0, stdout: `No claude host runs for the ${role} role.\n` });
  const found = (role, pid) => ({ code: 0, stdout: `The claude host for the ${role} role runs: pid ${pid}, 0 sessions, no slk attached.\n` });

  for (const name of ['a', 'b']) for (const role of ['user', 'agent']) assert.deepEqual(said(await command(w, ['status', role], { file: program(name) })), none(role), `before any host runs, status ${role} in checkout ${name}`);

  const hostA = await startHost(w, { dir: agent.a, file: program('a') });
  const pidA = await hostA.pid();
  for (const round of [1, 2]) assert.deepEqual(said(await command(w, ['status', 'agent'], { file: program('a') })), found('agent', pidA), `status agent in checkout a finds the host in its folder, time ${round}`);
  assert.deepEqual(said(await command(w, ['status', 'agent'], { file: program('b') })), none('agent'), 'status agent in checkout b does not look in checkout a\'s folder');
  assert.deepEqual(said(await command(w, ['status', 'user'], { file: program('a') })), none('user'), 'nor does status user');

  const hostB = await startHost(w, { dir: agent.b, file: program('b') });
  const pidB = await hostB.pid();
  assert.deepEqual(said(await command(w, ['status', 'agent'], { file: program('b') })), found('agent', pidB), 'status agent in checkout b finds its own');
  assert.deepEqual(said(await command(w, ['status', 'agent'], { file: program('a') })), found('agent', pidA));

  // The user role's folder is the same from every checkout.
  const user = await startHost(w, { dir: USER });
  const pidU = await user.pid();
  for (const name of ['a', 'b']) assert.deepEqual(said(await command(w, ['status', 'user'], { file: program(name) })), found('user', pidU), `status user in checkout ${name} finds the host in slk-sandbox/claude-host-user under $XDG_CACHE_HOME`);
  // With no XDG_CACHE_HOME, the cache folder is ~/.cache.
  const home = `${WORK}/other-home`;
  const atHome = await startHost(w, { dir: `${home}/.cache/slk-sandbox/claude-host-user` });
  assert.deepEqual(said(await w.exec(['env', '-u', 'XDG_CACHE_HOME', `HOME=${home}`, 'python3', '-I', program('a'), 'status', 'user'], { allowFail: true })), found('user', await atHome.pid()), 'with no XDG_CACHE_HOME, status user looks under ~/.cache');
});

behavior('session-host/status-command-prints-what-runs', 'the status command for a role exits with status 0 and prints "The claude host for the <role> role runs: pid <n>, <m> session(s), <k> slk(s) attached." ("no slk attached" with none), with "; it runs older code, and updates once no session runs" before the full stop when the host\'s code is not the file\'s, then one line per session: key, state, pid, start time, session id (or -), and no text of any session; with no host it prints "No claude host runs for the <role> role." and exits 0', async (t) => {
  const w = await world(t, { claude: true });
  assert.deepEqual(said(await command(w, ['status', 'user'])), { code: 0, stdout: 'No claude host runs for the user role.\n' });

  const host = await startHost(w, { dir: USER });
  const pid = await host.pid();
  assert.deepEqual(said(await command(w, ['status', 'user'])), { code: 0, stdout: `The claude host for the user role runs: pid ${pid}, 0 sessions, no slk attached.\n` });

  const c = await connect(w, host);
  const { session_id: _, ...bare } = start(w, 2, 'tell me of the quiet harbour');
  (await c.askAll([start(w, 1, 'please ask about the hidden ledger'), bare])).forEach((r) => assert.equal(r.ok, true));
  await asked(c, key(1));
  await c.until((events) => results(events, key(2)).length === 1, 'the second session\'s first result');
  const pids = Object.fromEntries((await c.ask({ op: 'status' })).sessions.map((s) => [s.key, s.pid]));

  const got = await command(w, ['status', 'user']);
  assert.equal(got.code, 0);
  const [head, ...rows] = got.stdout.split('\n').filter(Boolean);
  assert.equal(head, `The claude host for the user role runs: pid ${pid}, 2 sessions, 1 slk attached.`);
  const since = '\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d';
  assert.equal(rows.length, 2, got.stdout);
  assert.match(rows.find((r) => r.includes(key(1))), new RegExp(`^  ${key(1)}  asks  pid ${pids[key(1)]}  since ${since}  session ${sessionId(1)}$`), 'the line of the session with an open ask');
  assert.match(rows.find((r) => r.includes(key(2))), new RegExp(`^  ${key(2)}  following  pid ${pids[key(2)]}  since ${since}  session -$`), 'the line of the session with no session id');
  for (const text of ['ledger', 'harbour', 'make build', 'Done.']) assert.ok(!got.stdout.includes(text), `the command prints no "${text}"`);

  // The same command from a file that is no longer the host's code.
  const newer = `${WORK}/newer/host.py`;
  await w.exec(['sh', '-c', 'mkdir -p "$(dirname "$2")" && cp "$1" "$2" && echo "# newer" >>"$2"', 'sh', await hostFile(w), newer]);
  const older = await command(w, ['status', 'user'], { file: newer });
  assert.equal(older.stdout.split('\n')[0], `The claude host for the user role runs: pid ${pid}, 2 sessions, 1 slk attached; it runs older code, and updates once no session runs.`);
  assert.equal(older.code, 0);

  assert.equal((await c.ask({ op: 'stop', key: key(2) })).ok, true);
  await until(async () => (await command(w, ['status', 'user'])).stdout.startsWith(`The claude host for the user role runs: pid ${pid}, 1 session, 1 slk attached.\n`), 'the command saying "1 session" once one of the two has stopped');
});

behavior('session-host/stop-command-stops-host-and-sessions', 'the stop command for a role stops every session and the host, waits for the socket file to go, prints "Stopped the claude host for … and its <n> session(s) (each stays stopped until you continue it or write to it in its panel)." (no "and its" with none) and exits 0; with no host it prints "No claude host runs for …" and exits 0', async (t) => {
  const w = await world(t, { claude: true });
  assert.deepEqual(said(await command(w, ['stop', 'user'])), { code: 0, stdout: 'No claude host runs for the user role.\n' });

  for (const [n, words] of [[2, ' and its 2 sessions (each stays stopped until you continue it or write to it in its panel)'], [1, ' and its 1 session (each stays stopped until you continue it or write to it in its panel)'], [0, '']]) {
    const host = await startHost(w, { dir: USER });
    const pid = await host.pid();
    const c = await connect(w, host);
    if (n) (await c.askAll([start(w, 1, 'please ask'), start(w, 2, 'hello there')].slice(0, n))).forEach((r) => assert.equal(r.ok, true));
    if (n) await asked(c, key(1));
    assert.equal((await claudes(w)).length, n);

    const got = await command(w, ['stop', 'user']);
    assert.deepEqual(said(got), { code: 0, stdout: `Stopped the claude host for the user role${words}.\n` }, `stop with ${n} sessions`);
    // By the time the command has ended: nothing to wait for.
    assert.deepEqual({ socket: await exists(w, host.sock), sessions: await claudes(w) }, { socket: false, sessions: [] }, 'the socket file is gone and no claude runs when the command ends');
    await until(async () => !(await runs(w, pid)), 'the stopped host, gone');
    assert.equal(await c.closed(), true);
  }
  assert.deepEqual(said(await command(w, ['stop', 'user'])), { code: 0, stdout: 'No claude host runs for the user role.\n' });
});

behavior('session-host/command-usage-and-default-role', 'a role other than user or agent exits 2 with a line naming the choices; with no role the command acts on the agent role\'s host when CLAUDECODE is set, else on the user role\'s', async (t) => {
  const w = await world(t, { claude: true });
  for (const words of [['status', 'owner'], ['stop', 'owner'], ['status', 'USER'], ['status', '']]) {
    const got = await command(w, words);
    assert.equal(got.code, 2, `${words.join(' ')} exits 2`);
    assert.ok(got.stderr.includes('user') && got.stderr.includes('agent'), `the line names the choices: ${got.stderr}`);
    assert.equal(got.stdout, '');
  }

  // The user role's host runs, with a session.
  const host = await startHost(w, { dir: USER });
  const pid = await host.pid();
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'please ask'))).ok, true);
  await asked(c, key(1));

  // In an agent's session, no role means the agent's: the user's host is not touched.
  for (const words of [['status'], ['stop']]) assert.deepEqual(said(await command(w, words, { env: { CLAUDECODE: '1' } })), { code: 0, stdout: 'No claude host runs for the agent role.\n' }, `${words[0]} with no role and CLAUDECODE set`);
  assert.equal(await serves(w, host), true, 'the user role\'s host still runs after an agent\'s stop with no role');
  assert.equal((await claudes(w)).length, 1);

  // Elsewhere, no role means the user's.
  assert.equal((await command(w, ['status'])).stdout.split('\n')[0], `The claude host for the user role runs: pid ${pid}, 1 session, 1 slk attached.`);
  assert.deepEqual(said(await command(w, ['stop'])), { code: 0, stdout: 'Stopped the claude host for the user role and its 1 session (each stays stopped until you continue it or write to it in its panel).\n' });
  assert.equal(await serves(w, host), false);
});
