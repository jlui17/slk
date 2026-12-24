// What the session-host tests share: a claude host of the test's own in
// the world's slk container, and connections to its socket.
//
// A world with a claude host (world(t, { claude: true })) holds the
// repo's host and its stand-in for claude in w.claude.at. The world's own
// host there runs as a launch starts it; a test here starts another, in a
// folder of its own, so that it can name the host's flags and variables,
// end it, and speak to its socket with or without the folder's secret.
//
//   const host = await startHost(w, { flags: ['--idle-exit', '2'] });
//   const c = await connect(w, host);       // a connection that sent the secret
//   await c.ask({ op: 'status' })            // the host's reply to one request
//   c.events                                 // every other line so far, parsed
//   await c.until((events) => …, what)       // waits on the events
//   await talk(w, host, lines)               // one conversation to its end
//   await hostFile(w)                        // the host's program, as a test runs it
//   await standIn(w, name, text)             // a program of the test's own in claude's place
//
// The connections are held by a small program inside the container, which
// the test speaks to through files: a test's own code runs on the Mac and
// has no way to a socket but a command in the container.
import assert from 'node:assert/strict';
import { until } from '../../harness/behavior.mjs';

const WORK = '/tmp/session-host';
// How long a host's start and a connection to it may take: on a machine
// under load a python start has taken longer than the 15 s other waits get.
const SETUP = 60_000;
const TOOL = `${WORK}/connection.py`;

// talk: stdin goes to the socket as it is; what comes back is printed.
// It ends once <replies> answers are in and nothing more came for
// <settle> seconds (0), when the host closes the connection (3), after
// <seconds> (4), or at once when nothing listens (5).
// hold: keeps one connection open. Its first line is the secret in the
// file named, or with none what <dir>/first holds. Lines written to
// <dir>/in go to the socket; "!raw <hex>" sends bytes with no line end, "!pause" stops
// reading what the host sends and "!resume" reads again, "!close" leaves.
// What the host sends is added to <dir>/out, and <dir>/state says open,
// closed (by the host), left (by us) or refused.
const PROGRAM = String.raw`import json
import os
import socket
import sys
import threading
import time


def talk(path, replies, seconds, settle):
    c = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        c.connect(path)
    except OSError:
        return 5
    try:
        c.sendall(sys.stdin.buffer.read())
    except OSError:
        pass
    c.settimeout(0.1)
    end = time.time() + seconds
    got = b""
    code = 4
    quiet = 0
    while time.time() < end:
        try:
            data = c.recv(65536)
        except socket.timeout:
            quiet += code == 0
            if quiet > settle * 10:
                break
            continue
        except OSError:
            data = b""
        if not data:
            code = 3
            break
        got += data
        answered = 0
        for line in got.split(b"\n")[:-1]:
            try:
                answered += "reply" in json.loads(line)
            except (ValueError, TypeError):
                pass
        quiet = 0
        if replies and answered >= replies:
            code = 0
    sys.stdout.buffer.write(got)
    return code


def hold(path, d, secret):
    def state(word):
        with open(os.path.join(d, "state.new"), "w") as f:
            f.write(word)
        os.replace(os.path.join(d, "state.new"), os.path.join(d, "state"))

    os.mkfifo(os.path.join(d, "in"))
    c = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        c.connect(path)
        if secret:
            with open(secret) as f:
                c.sendall((json.dumps({"secret": f.read().strip()}) + "\n").encode())
        else:
            with open(os.path.join(d, "first"), "rb") as f:
                c.sendall(f.read())
    except OSError:
        state("refused")
        return 0
    reading = threading.Event()
    reading.set()
    left = threading.Event()

    def read():
        with open(os.path.join(d, "out"), "ab", buffering=0) as out:
            while True:
                reading.wait()
                try:
                    data = c.recv(65536)
                except OSError:
                    data = b""
                if not data:
                    break
                out.write(data)
        state("left" if left.is_set() else "closed")

    open(os.path.join(d, "out"), "ab").close()
    threading.Thread(target=read, daemon=True).start()
    state("open")
    buf = b""
    with open(os.path.join(d, "in"), "r+b", buffering=0) as f:
        while True:
            buf += os.read(f.fileno(), 65536)
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                try:
                    if line == b"!close":
                        left.set()
                        reading.set()
                        c.shutdown(socket.SHUT_RDWR)
                        c.close()
                        time.sleep(0.2)
                        return 0
                    if line == b"!pause":
                        reading.clear()
                    elif line == b"!resume":
                        reading.set()
                    elif line.startswith(b"!raw "):
                        c.sendall(bytes.fromhex(line[5:].decode()))
                    else:
                        c.sendall(line + b"\n")
                except OSError:
                    pass


if sys.argv[1] == "talk":
    sys.exit(talk(sys.argv[2], int(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])))
sys.exit(hold(sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else None))
`;

// hostFile is the host's program as a test runs it: the world's copy of
// the repo's, which under a mutant of the host is the changed one
// (behavior/mutants/session-host/<name>.mutant names the host's file).
export const hostFile = (w) => `${w.claude.at}/host.py`;

const ready = new WeakSet();
// tool puts the program in the container, once a world, and has it hold
// a connection to the world's own host, attached: these tests start no
// slk, and with no client that host exits after its idle minute, while
// the harness looks for it at each test's end.
async function tool(w) {
  if (ready.has(w)) return;
  await w.exec(['sh', '-c', 'mkdir -p "$1/own" && cat >"$2" && { python3 -I "$2" hold "$3/host.sock" "$1/own" "$3/secret" </dev/null >/dev/null 2>&1 & }; until [ -s "$1/own/state" ]; do sleep 0.05; done; [ "$(cat "$1/own/state")" = open ] && echo \'{"op":"hello","id":1}\' >"$1/own/in"', 'sh', WORK, TOOL, `${w.claude.at}/run`], { input: PROGRAM });
  ready.add(w);
}

const lines = (text) => text.split('\n').filter(Boolean).map((line) => {
  try {
    return JSON.parse(line);
  } catch {
    return { unread: line };
  }
});

let hosts = 0;
// startHost starts a host in a folder of its own and answers once it
// serves: { dir, log(), record(), pid() }. flags are the host's own
// (--idle-exit …), env its variables, claude the one executable it
// starts (the stand-in), file the host's program (hostFile). Its output
// goes to <dir>.log, and the stand-in writes how it was started (its
// words, its folder, its variables' names) to <dir>.claude.json, which
// record() reads.
export async function startHost(w, { dir = `${WORK}/hosts/${++hosts}`, flags = [], env = {}, claude = `${w.claude.at}/fake_claude.py`, file, wait = true } = {}) {
  await tool(w);
  file ??= await hostFile(w);
  const host = { dir, file, sock: `${dir}/host.sock` };
  await w.exec(['sh', '-c', 'file=$1 dir=$2 claude=$3; shift 3; mkdir -p "$(dirname "$dir")" "$HOME"; exec python3 -I "$file" --dir "$dir" --claude "$claude" "$@" >>"$dir.log" 2>&1', 'sh', file, dir, claude, ...flags], {
    detach: true,
    env: { HOME: `${WORK}/home`, CLAUDE_CONFIG_DIR: `${dir}.claude-config`, FAKE_CLAUDE_RECORD: `${dir}.claude.json`, ...env },
  });
  host.log = async () => (await w.read(`${dir}.log`)) || '';
  // What the stand-in wrote when it was last started, or undefined when
  // none was.
  host.record = async () => {
    const text = await w.read(`${dir}.claude.json`);
    return text ? JSON.parse(text) : undefined;
  };
  host.status = () => status(w, host);
  host.pid = async () => (await host.status()).pid;
  if (wait) await until(async () => (await talk(w, host, [{ op: 'status', id: 1 }])).replies.length === 1, `the host in ${dir} to answer`, SETUP);
  return host;
}

// standIn writes a program of the test's own for a host to start in
// claude's place (startHost's claude), for what the repo's stand-in has
// no script for: it answers the file's path.
export async function standIn(w, name, text) {
  const file = `${WORK}/stand-ins/${name}`;
  await w.write(file, text);
  await w.exec(['chmod', '+x', file]);
  return file;
}

// talk is one conversation with a host to its end: the secret (or first,
// another first line: a string goes as it is), then each of said, then it
// reads until every request with an id is answered (and, with settle,
// until nothing more came for that many seconds: a welcome's replay comes
// behind its reply), the host closes the connection, or seconds pass. It
// answers { replies, events, raw, closed, refused }: raw is every byte
// the host wrote.
export async function talk(w, host, said = [], { first, seconds = 5, replies, settle = 0 } = {}) {
  await tool(w);
  const line = (o) => (typeof o === 'string' ? o : JSON.stringify(o));
  const head = first === undefined ? JSON.stringify({ secret: (await w.read(`${host.dir}/secret`)) || '' }) : line(first);
  const want = replies ?? said.filter((o) => typeof o === 'object' && 'id' in o).length;
  const got = await w.exec(['python3', '-I', TOOL, 'talk', host.sock, String(want), String(seconds), String(settle)], { input: `${[head, ...said.map(line)].join('\n')}\n`, allowFail: true, timeout: (seconds + 30) * 1000 });
  const all = lines(got.stdout);
  return { replies: all.filter((o) => 'reply' in o), events: all.filter((o) => !('reply' in o)), raw: got.stdout, closed: got.code === 3, refused: got.code === 5 };
}

// status is the host's answer to status, asked on a connection of its
// own that sends nothing else (a probe).
export async function status(w, host) {
  const got = await talk(w, host, [{ op: 'status', id: 1 }]);
  assert.equal(got.replies.length, 1, `the host in ${host.dir} answered status`);
  return got.replies[0];
}

// serves says whether a host answers in the folder now.
export const serves = async (w, host) => (await talk(w, host, [{ op: 'status', id: 1 }])).replies.length === 1;

let connections = 0;
// connect holds a connection to a host open: the secret goes first, or
// first (a string as it is, an object as JSON, '' for nothing at all).
//   ask(request)        sends it with an id, answers the host's reply
//   askAll(requests)    sends them one behind the other, answers the replies in that order
//   say(line)           sends one line (an object as JSON) and waits for nothing
//   raw(text)           sends bytes with no line end
//   events, replies     what the host sent so far, after read()
//   until(check, what)  waits until check(events) is truthy
//   closed()            whether the host closed the connection
//   pause(), resume()   stops and starts reading what the host sends
//   close()             leaves
export async function connect(w, host, { first } = {}) {
  await tool(w);
  const dir = `${WORK}/connections/${++connections}`;
  const c = { events: [], replies: [], text: '', state: '' };
  let ids = 0;
  let pending = '';
  let offset = 0;
  const READ = 'cat "$1/state" 2>/dev/null; echo; tail -c "+$2" "$1/out" 2>/dev/null';
  // took reads what one command printed: the state's word, then what the
  // host wrote since the last time.
  const took = (stdout) => {
    const at = stdout.indexOf('\n');
    c.state = stdout.slice(0, at);
    const more = stdout.slice(at + 1);
    offset += new TextEncoder().encode(more).length;
    c.text += more;
    pending += more;
    const whole = pending.lastIndexOf('\n') + 1;
    for (const o of lines(pending.slice(0, whole))) ('reply' in o ? c.replies : c.events).push(o);
    pending = pending.slice(whole);
    return c;
  };
  c.read = async () => took((await w.exec(['sh', '-c', READ, 'sh', dir, String(offset + 1)], { allowFail: true })).stdout);
  // One command sends and then reads, a moment later: most replies are
  // in by then.
  const write = async (text) => took((await w.exec(['sh', '-c', `cat >"$1/in"; sleep 0.05; ${READ}`, 'sh', dir, String(offset + 1)], { input: text })).stdout);
  const line = (o) => (typeof o === 'string' ? o : JSON.stringify(o));
  // Nothing to say first is no input at all: docker has been seen to end
  // a command's empty input without closing it, and cat then waits for
  // good while the test waits for a connection.
  const said = first === undefined || first === '' ? undefined : `${line(first)}\n`;
  await w.exec(['sh', '-c', 'mkdir -p "$1" && cat >"$1/first" && { python3 -I "$2" hold "$3" "$1" $4 </dev/null >/dev/null 2>&1 & }', 'sh', dir, TOOL, host.sock, first === undefined ? `${host.dir}/secret` : ''], said === undefined ? {} : { input: said });
  await until(async () => (await c.read()).state, 'the connection to the host', SETUP);
  assert.equal(c.state, 'open', `a connection to the host in ${host.dir}`);
  c.say = (o) => write(`${line(o)}\n`);
  c.raw = (text) => write(`!raw ${[...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, '0')).join('')}\n`);
  const last = () => `The connection's last lines:\n${[...c.replies.slice(-2), ...c.events.slice(-5)].map((e) => JSON.stringify(e).slice(0, 300)).join('\n')}`;
  const wait = async (check, what, timeout) => {
    if (check()) return check();
    try {
      return await until(async () => check(await c.read()), what, timeout);
    } catch (e) {
      throw new Error(`${e.message}. ${last()}`);
    }
  };
  c.askAll = async (requests) => {
    const sent = requests.map((request) => ({ ...request, id: ++ids }));
    await write(sent.map((request) => `${line(request)}\n`).join(''));
    await wait(() => c.replies.some((r) => r.reply === sent.at(-1).id), `the host's reply to the last of ${sent.length} requests`);
    return sent.map((request) => c.replies.find((r) => r.reply === request.id));
  };
  c.ask = async (request) => {
    const id = ++ids;
    await c.say({ ...request, id });
    return wait(() => c.replies.find((r) => r.reply === id), `the host's reply to ${request.op}`);
  };
  c.until = (check, what, timeout) => wait(() => check(c.events), what, timeout);
  c.closed = async () => (await c.read()).state === 'closed';
  c.pause = () => write('!pause\n');
  c.resume = () => write('!resume\n');
  c.close = async () => {
    await write('!close\n');
    await until(async () => (await c.read()).state === 'left', 'the connection, left');
  };
  return c;
}

// A thread's key as slk makes one, and a session id as slk makes one.
export const key = (n) => `T1/C1/170000000${n}.000100`;
export const sessionId = (n) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;

// start is a start request for a new session in the world's session
// folder, whose first message picks the stand-in's script.
export const start = (w, n, first, more = {}) => ({ op: 'start', key: key(n), argv: ['claude'], folder: w.claude.folder, first_message: first, options: {}, session_id: sessionId(n), ...more });

// The lines of one session on a connection's events: the ones the host
// counts and keeps for a replay. Two kinds of line have a session's key
// and no count. One names the models claude listed to it, which the host
// holds for every session and says again in each welcome. The other is a
// piece of a message claude is still writing (pieces), which the host
// sends as it comes and keeps for no replay.
export const of = (events, k) => events.filter((e) => e.key === k && !('models' in e) && e.line?.type !== 'stream_event');
// The pieces of a session's messages as claude wrote them: its
// stream_event lines.
export const pieces = (events, k) => events.filter((e) => e.key === k && e.line?.type === 'stream_event');
// Whether a turn's result is among events (a session between turns).
export const results = (events, k) => of(events, k).filter((e) => e.line?.type === 'result');
// What the stand-in said in words, in order.
export const words = (events, k) => of(events, k).flatMap((e) => (e.line?.type === 'assistant' ? e.line.message.content.filter((b) => b.type === 'text').map((b) => b.text) : []));
// The open permission ask's line among events, or undefined.
export const asks = (events, k) => of(events, k).filter((e) => e.line?.type === 'control_request' && e.line.request?.subtype === 'can_use_tool').map((e) => e.line);

// A session's permission asks answered so far, its exits, and its events' counts.
export const answered = (events, k) => of(events, k).filter((e) => e.answered).map((e) => e.answered);
export const exits = (events, k) => of(events, k).filter((e) => e.exit).map((e) => e.exit);
export const counts = (events, k) => of(events, k).map((e) => e.n);
// The whole numbers from a to b.
export const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
// asked waits for a session's nth permission ask and answers its line.
export const asked = async (c, k, nth = 1) => (await c.until((events) => asks(events, k).length >= nth && asks(events, k), `permission ask number ${nth} of the session`))[nth - 1];

// claudes is the stand-ins that run in the container now, as "pid words".
export async function claudes(w) {
  const got = await w.exec(['ps', '-eo', 'pid=,args='], { allowFail: true });
  return got.stdout.split('\n').map((l) => l.trim()).filter((l) => l.includes('fake_claude.py') && !l.includes('host.py'));
}

// runs says whether a pid is a running program now (not one that ended
// and waits to be collected).
export async function runs(w, pid) {
  const got = await w.exec(['ps', '-o', 'stat=', '-p', String(pid)], { allowFail: true });
  return got.code === 0 && got.stdout.trim() !== '' && !got.stdout.trim().startsWith('Z');
}

// exists says whether a path is there.
export const exists = async (w, path) => (await w.exec(['test', '-e', path], { allowFail: true })).code === 0;
