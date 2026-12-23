// The host's folder and its one life: the files it keeps, one host a
// folder, when it exits by itself, how it ends, and what the next host
// does with what a killed one left.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { asked, claudes, connect, exists, exits, hostFile, key, of, results, runs, serves, sessionId, start, startHost, talk, words } from './host.mjs';

const WORK = '/tmp/session-host';
// The modes of paths, as "700 600 600".
const modes = async (w, ...paths) => (await w.exec(['stat', '-c', '%a', ...paths])).stdout.trim().split('\n').join(' ');
// Every command line in the container, one a line.
const commandLines = async (w) => (await w.exec(['sh', '-c', 'for f in /proc/[0-9]*/cmdline; do tr "\\0" " " <"$f" 2>/dev/null; echo; done'])).stdout;
// The hosts that run for a folder, by pid.
const hostsOf = async (w, dir) => (await w.exec(['ps', '-eo', 'pid=,args='])).stdout.split('\n').filter((l) => l.includes(`--dir ${dir} `)).map((l) => Number(l.trim().split(' ')[0]));
// end sends a host a signal.
const signal = (w, name, pid) => w.exec(['kill', `-${name}`, String(pid)]);

behavior('session-host/folder-and-files-are-the-users-alone', 'a host that starts in a folder, also one that already exists with a wider mode, leaves the folder with mode 0700, its secret with mode 0600 and 64 hex characters, a new value at each start, and host.sock with mode 0600; the secret is in no command line', async (t) => {
  const w = await world(t, { claude: true });
  const wide = `${WORK}/wide`;
  await w.exec(['sh', '-c', 'mkdir -p "$1" && chmod 0777 "$1"', 'sh', wide]);
  const secrets = [];
  for (const dir of [wide, `${WORK}/made-by-the-host`]) {
    const host = await startHost(w, { dir });
    assert.equal(await modes(w, dir, `${dir}/secret`, `${dir}/host.sock`), '700 600 600', `the modes of ${dir}, its secret and its socket`);
    const secret = await w.read(`${dir}/secret`);
    assert.match(secret, /^[0-9a-f]{64}$/);
    assert.ok(!(await commandLines(w)).includes(secret), 'the secret is in no command line');
    secrets.push(secret);

    // The same folder's next host has another secret.
    const pid = await host.pid();
    await signal(w, 'TERM', pid);
    await until(async () => !(await runs(w, pid)), 'the first host, gone');
    await startHost(w, { dir });
    const next = await w.read(`${dir}/secret`);
    assert.match(next, /^[0-9a-f]{64}$/);
    assert.notEqual(next, secret, 'a new secret at each start');
    assert.equal(await modes(w, dir, `${dir}/secret`, `${dir}/host.sock`), '700 600 600');
    secrets.push(next);
  }
  assert.equal(new Set(secrets).size, 4, 'four starts, four secrets');
});

behavior('session-host/one-host-per-folder', 'when a second host is started for a folder a host runs for, or several are started at the same moment, one host serves: the other exits with status 0 and prints nothing, changes neither the secret nor the socket, and status still names the first one\'s pid', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const pid = await host.pid();
  const files = async () => (await w.exec(['sh', '-c', 'cat "$1/secret"; stat -c " %i %Y" "$1/secret" "$1/host.sock"', 'sh', host.dir])).stdout;
  const before = await files();

  const second = await w.exec(['python3', '-I', host.file, '--dir', host.dir, '--claude', `${w.claude.at}/fake_claude.py`], { allowFail: true });
  assert.deepEqual({ code: second.code, stdout: second.stdout, stderr: second.stderr }, { code: 0, stdout: '', stderr: '' }, 'the second host exits with status 0 and prints nothing');
  assert.equal(await files(), before, 'the secret and the socket are the first host\'s');
  assert.equal(await host.pid(), pid, 'status names the first host');
  assert.deepEqual(await hostsOf(w, host.dir), [pid]);

  // Six at the same moment, for a folder no host runs for.
  const dir = `${WORK}/hosts/at-once`;
  await w.exec(['sh', '-c', 'for i in 1 2 3 4 5 6; do python3 -I "$1" --dir "$2" --claude "$3" </dev/null >>"$2.log" 2>&1 & done', 'sh', host.file, dir, `${w.claude.at}/fake_claude.py`]);
  const together = { dir, sock: `${dir}/host.sock` };
  await until(() => serves(w, together), 'a host for the folder six were started for');
  const left = await until(async () => {
    const pids = await hostsOf(w, dir);
    return pids.length === 1 && pids;
  }, 'one host left of the six started at once');
  assert.equal((await talk(w, together, [{ op: 'status', id: 1 }])).replies[0].pid, left[0], 'and it is the one that serves');
  assert.equal(await w.read(`${dir}.log`).then((log) => log.split('\n').filter((l) => l.includes('starts, code')).length), 1, 'one host said it starts');
});

behavior('session-host/host-refuses-a-claude-that-is-no-executable', 'a host started with --claude naming something that is not an absolute path to an executable file (the bare word claude, a missing file) exits with a status that is not 0, says "claude-host: <path> is not an executable" on stderr, and makes no folder, secret or socket', async (t) => {
  const w = await world(t, { claude: true });
  const dir = `${WORK}/hosts/never`;
  const notExecutable = `${WORK}/not-executable`;
  await w.write(notExecutable, '#!/bin/sh\n');
  // Waits on slk: the host takes a folder as --claude (it starts and serves), where the entry wants an executable file, so a folder is not among the cases here.
  // --idle-exit has a host that took what it was given come back in a
  // second, with status 0.
  for (const claude of ['claude', '/no/such/claude', 'fake_claude.py', `../..${w.claude.at}/fake_claude.py`, notExecutable, '']) {
    const got = await w.exec(['python3', '-I', await hostFile(w), '--dir', dir, '--idle-exit', '1', '--claude', claude], { allowFail: true });
    assert.notEqual(got.code, 0, `--claude ${JSON.stringify(claude)} is refused`);
    assert.equal(got.stderr, `claude-host: ${claude} is not an executable\n`);
    assert.equal(got.stdout, '');
  }
  assert.equal(await exists(w, dir), false, 'no folder was made');
  // The same command with the stand-in's absolute path serves.
  await startHost(w, { dir });
});

behavior('session-host/nothing-runs-until-a-start', 'while no client sends an accepted start, status and the welcome name no session and no claude runs, also for a host started in a folder where an earlier host ran sessions: no session is started or resumed by the host\'s own start', async (t) => {
  const w = await world(t, { claude: true });
  const quiet = async (host, what) => {
    const got = await talk(w, host, [{ op: 'status', id: 1 }, { op: 'about', id: 2 }, { op: 'hello', id: 3 }, { op: 'send', key: key(1), text: 'hello', id: 4 }, { op: 'stop', key: key(1), id: 5 }, { ...start(w, 1, 'hello there'), argv: ['claude', '--resume'], id: 6 }], { settle: 0.5 });
    assert.equal(got.replies.length, 6);
    assert.deepEqual({ status: got.replies[0].sessions, welcome: got.replies[2].sessions, events: got.events }, { status: [], welcome: [], events: [] }, `${what}: status and the welcome name no session`);
    assert.deepEqual(await claudes(w), [], `${what}: no claude runs`);
    assert.equal(await host.record(), undefined, `${what}: no claude was started`);
  };
  const host = await startHost(w);
  await quiet(host, 'a host that has just started');

  // Sessions run, one of them with an id claude could resume, and the host ends.
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'hello there'))).ok, true);
  assert.equal((await c.ask(start(w, 2, 'please ask'))).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the first session\'s result');
  await asked(c, key(2));
  const pid = await host.pid();
  await signal(w, 'TERM', pid);
  await until(async () => !(await runs(w, pid)) && (await claudes(w)).length === 0, 'the first host and its sessions, gone');
  await w.exec(['rm', '-f', `${host.dir}.claude.json`]);

  const next = await startHost(w, { dir: host.dir });
  await quiet(next, 'a host started in a folder where an earlier host ran sessions');
});

behavior('session-host/idle-host-exits', 'a host exits, and its socket file is gone, once no session runs and no client is attached for its idle time (60 s; --idle-exit sets another); while a session runs and no client is attached it stays, and while a client is attached and no session runs it stays', async (t) => {
  const w = await world(t, { claude: true });
  const idle = await startHost(w, { flags: ['--idle-exit', '4'] });
  const idlePid = await idle.pid();
  await until(async () => !(await exists(w, idle.sock)) && !(await runs(w, idlePid)), 'the idle host gone, and its socket file with it');

  const host = await startHost(w, { flags: ['--idle-exit', '4'] });
  const c = await connect(w, host);
  assert.equal((await c.ask({ op: 'hello' })).ok, true);
  const pid = await host.pid();
  await stays(async () => (await runs(w, pid)) && (await exists(w, host.sock)), 'the host, while a client is attached and no session runs', 6000);

  assert.equal((await c.ask(start(w, 1, 'hello there'))).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the session\'s first result');
  await c.close();
  await stays(async () => (await runs(w, pid)) && (await exists(w, host.sock)), 'the host, while a session runs and no client is attached', 6000);
  assert.equal((await host.status()).sessions.length, 1);

  // The session stops and its client leaves: the host is idle again.
  const last = await connect(w, host);
  assert.equal((await last.ask({ op: 'stop', key: key(1) })).ok, true);
  await last.until((events) => exits(events, key(1)).length === 1, 'the session\'s exit');
  await last.close();
  await until(async () => !(await exists(w, host.sock)) && !(await runs(w, pid)), 'the host gone once it was idle again');
});

behavior('session-host/probe-is-no-client', 'a connection that sent the secret and then only about, status or shutdown gets its replies and no event, does not hold off the interrupt of an ask nobody answered, and does not keep the host from its idle exit; its first request of another kind makes it an attached client from then on', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w, { flags: ['--ask-wait', '3', '--idle-exit', '4'] });
  const a = await connect(w, host);
  assert.equal((await a.ask({ op: 'hello' })).ok, true);
  const pid = await host.pid();
  const probe = await connect(w, host);
  assert.equal((await probe.ask({ op: 'status' })).ok, true);
  assert.equal(typeof (await probe.ask({ op: 'about' })).chrome, 'boolean');

  // Sessions write lines while the probe is connected.
  assert.equal((await a.ask(start(w, 1, 'please ask'))).ok, true);
  assert.equal((await a.ask(start(w, 2, 'hello there'))).ok, true);
  await asked(a, key(1));
  await a.until((events) => results(events, key(2)).length === 1, 'the second session\'s result');
  await a.close();

  // Only the probe is left, and it goes on asking: the ask is interrupted all the same.
  await until(async () => (await probe.ask({ op: 'status' })).sessions.find((s) => s.key === key(1)).state === 'following', 'the unanswered ask interrupted while only a probe is connected');
  assert.deepEqual(probe.events, [], 'the probe got its replies and no event');
  assert.equal(await probe.closed(), false);

  // Its first request of another kind: from then on it gets events.
  assert.equal((await probe.ask({ op: 'send', key: key(2), text: 'are you there' })).ok, true);
  await probe.until((events) => words(events, key(2)).includes('Done. You asked: are you there'), 'the session\'s lines on the connection that was a probe, after its first request of another kind');
  (await probe.askAll([{ op: 'stop', key: key(1) }, { op: 'stop', key: key(2) }])).forEach((r) => assert.equal(r.ok, true));
  await probe.until((events) => exits(events, key(1)).length === 1 && exits(events, key(2)).length === 1, 'both sessions\' exits');

  // No session, and a probe connected that goes on asking: the host idles out.
  const second = await connect(w, host);
  assert.equal((await second.ask({ op: 'status' })).ok, true);
  await probe.close();
  await until(async () => {
    if (await second.closed()) return !(await exists(w, host.sock)) && !(await runs(w, pid));
    await second.say({ op: 'status', id: 0 });
    return false;
  }, 'the host gone by its idle exit while a probe was connected and asking');
});

behavior('session-host/changed-host-file-exits-once-no-session-runs', 'once the host\'s file changed on disk its welcome says stale: true (false before); while a session runs it goes on serving, and within about a second of the last session\'s end, or of the change when none runs, it exits, also with clients attached, whose connections close', async (t) => {
  const w = await world(t, { claude: true });
  // Two hosts, each from its own copy of the host's file.
  const copies = [`${WORK}/copy-a/host.py`, `${WORK}/copy-b/host.py`];
  for (const copy of copies) await w.exec(['sh', '-c', 'mkdir -p "$(dirname "$2")" && cp "$1" "$2"', 'sh', await hostFile(w), copy]);
  const change = (copy) => w.exec(['sh', '-c', 'echo "# changed" >>"$1"', 'sh', copy]);

  const busy = await startHost(w, { file: copies[0] });
  const c = await connect(w, busy);
  assert.equal((await c.ask({ op: 'hello' })).stale, false, 'before the change');
  assert.equal((await c.ask(start(w, 1, 'hello there'))).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the session\'s first result');
  await change(copies[0]);
  assert.equal((await c.ask({ op: 'hello' })).stale, true, 'after the change');
  await stays(() => serves(w, busy), 'the host that runs older code, while its session runs', 3000);
  assert.equal((await c.ask({ op: 'send', key: key(1), text: 'still with me' })).ok, true);
  await c.until((events) => words(events, key(1)).includes('Done. You asked: still with me'), 'the session\'s answer after the change');
  assert.equal((await c.ask({ op: 'stop', key: key(1) })).ok, true);
  await until(async () => (await c.closed()) && !(await exists(w, busy.sock)), 'the host that runs older code gone once its last session ended, and its client\'s connection closed');

  const still = await startHost(w, { file: copies[1] });
  const d = await connect(w, still);
  assert.equal((await d.ask({ op: 'hello' })).stale, false);
  await stays(() => serves(w, still), 'the host whose file did not change, with a client attached', 3000);
  await change(copies[1]);
  await until(async () => (await d.closed()) && !(await exists(w, still.sock)), 'the host with no session gone after its file changed, and its client\'s connection closed');
});

behavior('session-host/signal-or-shutdown-stops-every-session', 'when a host with sessions running gets SIGTERM, SIGINT or SIGHUP, or a client sends shutdown (answered ok first), every session is stopped, its exit saying the host\'s end stopped it and, for shutdown alone, that the end was asked for, no claude of the host is left, its clients\' connections close and the socket file is gone; a start that arrives meanwhile is answered "the host is stopping"', async (t) => {
  const w = await world(t, { claude: true });
  for (const way of ['SIGTERM', 'SIGINT', 'SIGHUP', 'shutdown']) {
    const host = await startHost(w);
    const pid = await host.pid();
    const c = await connect(w, host);
    (await c.askAll([start(w, 1, 'hello there'), start(w, 2, 'please ask'), start(w, 3, 'work slowly')])).forEach((r) => assert.equal(r.ok, true));
    await asked(c, key(2));
    await c.until((events) => results(events, key(1)).length === 1 && words(events, key(3)).includes('Starting a long job.'), 'the three sessions, running');
    const pids = (await c.ask({ op: 'status' })).sessions.map((s) => s.pid);
    assert.equal(pids.length, 3);

    if (way === 'shutdown') assert.equal((await c.ask({ op: 'shutdown' })).ok, true, 'shutdown is answered ok');
    else await signal(w, way.slice(3), pid);
    await until(async () => (await c.closed()) && !(await exists(w, host.sock)) && !(await runs(w, pid)) && (await claudes(w)).length === 0, `after ${way}: the host gone, its client's connection closed, its socket file gone and no claude left`);
    // The host's own end stopped them, not a client's stop; only the shutdown request is an end that was asked for.
    const how = way === 'shutdown' ? { by_stop: false, by_host: true, by_request: true, reason: 'the claude host was stopped' } : { by_stop: false, by_host: true, by_request: false, reason: 'the claude host stopped' };
    for (const n of [1, 2, 3]) assert.deepEqual(exits(c.events, key(n)).map((e) => ({ by_stop: e.by_stop, by_host: e.by_host, by_request: e.by_request, reason: e.reason })), [how], `after ${way}, session ${n}'s one exit says the host's end stopped it`);
  }

  // A session that takes its 10 s to stop: a start that arrives meanwhile.
  const host = await startHost(w);
  const c = await connect(w, host);
  assert.equal((await c.ask(start(w, 1, 'ignore stop'))).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the stubborn session\'s first result');
  await signal(w, 'TERM', await host.pid());
  const meanwhile = await c.ask(start(w, 2, 'hello there'));
  assert.deepEqual({ ok: meanwhile.ok, error: meanwhile.error }, { ok: false, error: 'the host is stopping' }, 'a start that arrives while the host stops its sessions');
  await until(async () => (await c.closed()) && (await claudes(w)).length === 0, 'the stopping host gone, and no claude left', 20_000);
  assert.deepEqual(of(c.events, key(2)), [], 'the start that arrived meanwhile started nothing');
});

behavior('session-host/host-after-a-kill-ends-only-what-it-left', 'a host that starts for the folder of a host killed outright ends, before it takes a connection, each claude children.json lists whose start time still matches; it signals nothing whose start time differs and nothing that is not listed; children.json then lists nothing, and it serves in the dead host\'s place', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  // Another folder's host with a session of its own: a claude that runs
  // and that this folder's children.json will not list.
  const other = await startHost(w);
  const d = await connect(w, other);
  assert.equal((await d.ask(start(w, 3, 'hello there'))).ok, true);
  await d.until((events) => results(events, key(3)).length === 1, 'the first result of the other folder\'s session');
  const [{ pid: theirs }] = (await d.ask({ op: 'status' })).sessions;

  // Two sessions that go on when their host is gone, and ignore SIGTERM.
  (await c.askAll([start(w, 1, 'ignore stop'), start(w, 2, 'ignore stop')])).forEach((r) => assert.equal(r.ok, true));
  await c.until((events) => results(events, key(1)).length === 1 && results(events, key(2)).length === 1, 'both sessions\' first results');
  const sessions = (await c.ask({ op: 'status' })).sessions.sort((x, y) => x.key.localeCompare(y.key));
  const children = `${host.dir}/children.json`;
  const listed = JSON.parse(await w.read(children));
  assert.deepEqual(listed.map((r) => [r.pid, r.key, r.session_id, typeof r.started]).sort(), sessions.map((s) => [s.pid, s.key, s.session_id, 'string']).sort(), 'children.json lists each claude the host runs: pid, start time, key, session id');
  const left = async () => Promise.all(sessions.map((s) => runs(w, s.pid)));

  // Two programs the host never ran, each the first of a group of its own
  // as a claude is (the host signals groups): one listed with a start time
  // that is not its own (its pid, used again), one not listed.
  await w.exec(['sh', '-c', 'setsid sleep 601 </dev/null >/dev/null 2>&1 & setsid sleep 602 </dev/null >/dev/null 2>&1 &']);
  const pidOf = async (words) => Number((await w.exec(['pgrep', '-x', '-f', words])).stdout.trim());
  const [reused, unlisted] = [await pidOf('sleep 601'), await pidOf('sleep 602')];

  const pid = await host.pid();
  await signal(w, 'KILL', pid);
  await until(async () => !(await runs(w, pid)), 'the killed host, gone');
  assert.deepEqual(await left(), [true, true], 'the killed host left its two claudes running');
  await w.write(children, JSON.stringify([...listed, { pid: reused, started: listed[0].started.replace(/\d\d:\d\d:\d\d/, '00:00:01'), key: key(8), session_id: null }, { pid: reused }, { pid: String(reused), started: 'x' }, 'text', null]));

  const next = await startHost(w, { dir: host.dir });
  assert.deepEqual(await left(), [false, false], 'by the time the new host answers, the claudes the old one left are gone, though they ignore SIGTERM');
  assert.deepEqual([await runs(w, reused), await runs(w, unlisted)], [true, true], 'the program listed with another start time and the one not listed still run');
  assert.equal(await runs(w, theirs), true, 'the claude of another folder\'s host, which children.json does not list, still runs');
  assert.deepEqual((await d.ask({ op: 'status' })).sessions.map((s) => s.pid), [theirs], 'and its host still runs it');
  assert.deepEqual(JSON.parse(await w.read(children)), [], 'children.json lists nothing');
  const status = await next.status();
  assert.notEqual(status.pid, pid);
  assert.deepEqual(status.sessions, []);
});

behavior('session-host/log-holds-no-session-text', 'the host\'s log holds lifecycle lines only (the host\'s start with its code, each start with key, session id and pid, each stop, each exit with its reason, the host\'s exit) and never the words of a prompt, of an answer, of claude\'s output or of its stderr', async (t) => {
  const w = await world(t, { claude: true });
  const host = await startHost(w);
  const c = await connect(w, host);
  // What is sent through the sessions: two first messages, a deny's words, a prompt.
  const sent = ['please ask about the walnut cabinet', 'never open the velvet drawer', 'tell me of the copper kettle', 'crash now beside the marble statue'];
  assert.equal((await c.ask(start(w, 1, sent[0]))).ok, true);
  const ask = await asked(c, key(1));
  assert.equal((await c.ask({ op: 'answer', key: key(1), request_id: ask.request_id, allow: false, text: sent[1] })).ok, true);
  await c.until((events) => results(events, key(1)).length === 1, 'the result of the turn that asked');
  assert.equal((await c.ask({ op: 'send', key: key(1), text: sent[2] })).ok, true);
  await c.until((events) => results(events, key(1)).length === 2, 'the result of the second turn');
  assert.equal((await c.ask(start(w, 2, sent[3]))).ok, true);
  await c.until((events) => exits(events, key(2)).length === 1, 'the exit of the session that crashed');
  const pids = Object.fromEntries((await c.ask({ op: 'status' })).sessions.map((s) => [s.key, s.pid]));
  assert.equal((await c.ask({ op: 'stop', key: key(1) })).ok, true);
  await c.until((events) => exits(events, key(1)).length === 1, 'the exit of the session that was stopped');
  const pid = await host.pid();
  await signal(w, 'TERM', pid);
  await until(async () => !(await runs(w, pid)), 'the host, gone');

  const log = await host.log();
  const lines = log.split('\n').filter(Boolean);
  const has = (...parts) => lines.some((l) => parts.every((part) => l.includes(String(part))));
  assert.ok(has('host', pid, 'starts, code'), `the host's start with its code:\n${log}`);
  assert.ok(has('start', key(1), sessionId(1), pids[key(1)]), `the first start with key, session id and pid:\n${log}`);
  assert.ok(has('start', key(2), sessionId(2)), `the second start:\n${log}`);
  assert.ok(has('stop', key(1)), `the stop:\n${log}`);
  assert.ok(has('exit', key(1), 'stopped'), `the stopped session's exit with its reason:\n${log}`);
  assert.ok(has('exit', key(2), 'exited with code 3'), `the crashed session's exit with its reason:\n${log}`);
  assert.ok(has('host', pid, 'exits'), `the host's exit:\n${log}`);
  const said = [...words(c.events, key(1)), ...words(c.events, key(2)), ...exits(c.events, key(2))[0].stderr];
  assert.ok(said.length >= 5 && exits(c.events, key(2))[0].stderr.length === 2);
  // No word of what was sent, of what claude asked to run, of what it
  // said or of its stderr is in the log.
  const texts = [...sent, 'make build', 'Build the project', ...said];
  for (const word of new Set(texts.flatMap((text) => text.match(/[A-Za-z]{2,}/g)))) assert.ok(!new RegExp(`\\b${word}\\b`, 'i').test(log), `the log holds no "${word}", a word of a session's text:\n${log}`);
});
