// What the way-in tests do with `slk gui` beside the harness's own
// w.gui(): start it with no relay in front of it (the catalogue's "outside
// docker"), end it by a signal, and ask it things from inside its own
// container, where its loopback is.
import { until } from '../../harness/behavior.mjs';

// The app's name in the role every world runs slk in.
export const NAME = 't3slack-agent.localhost';
// The name of the other role's app, which no world may serve.
export const OTHER_ROLE_NAME = 't3slack.localhost';
// One token: 26 characters from A to Z and 2 to 7.
export const TOKEN = /^[A-Z2-7]{26}$/;
export const COOKIE = '__Host-t3slack';

// The files `slk gui` keeps in the data folder.
export const dataFile = (w, name) => `${w.paths.data}/${name}`;
export const tokenOf = async (w) => ((await w.read(dataFile(w, 'gui-token'))) || '').trim();

// stat answers "<mode> <kind>" of a file in slk's container ("600 regular
// file"), or undefined when there is none. A link is not followed.
export async function stat(w, file) {
  const got = await w.exec(['stat', '-c', '%a %F', file], { allowFail: true });
  return got.code === 0 ? got.stdout.trim() : undefined;
}

// locked says whether some program holds the lock on gui.lock now.
export async function locked(w) {
  const got = await w.exec(['sh', '-c', '[ -e "$1" ] && ! flock -n "$1" true', 'sh', dataFile(w, 'gui.lock')], { allowFail: true });
  return got.code === 0;
}

// ask sends one request from inside slk's container, to at:port, and
// answers { status, headers, body, refused }: refused when nothing took
// the connection. headers are lower case; set-cookie is a list.
export async function ask(w, port, { path = '/', host = `${NAME}:${port}`, at = '127.0.0.1', method = 'GET', headers = {}, body, max = 5 } = {}) {
  const args = ['curl', '-sS', '-g', '-m', String(max), '-X', method, '-D', '-', '-H', `Host: ${host}`];
  for (const [name, value] of Object.entries(headers)) args.push('-H', `${name}: ${value}`);
  if (body !== undefined) args.push('--data-binary', body);
  const got = await w.exec([...args, `http://${at}:${port}${path}`], { allowFail: true });
  const cut = got.stdout.indexOf('\r\n\r\n');
  const [first, ...lines] = (cut === -1 ? '' : got.stdout.slice(0, cut)).split('\r\n');
  const out = { status: Number(first.split(' ')[1]) || 0, headers: {}, body: cut === -1 ? '' : got.stdout.slice(cut + 4), refused: got.code === 7, curl: got.stderr.trim() };
  for (const line of lines) {
    const name = line.slice(0, line.indexOf(':')).toLowerCase();
    const value = line.slice(line.indexOf(':') + 1).trim();
    if (name === 'set-cookie') (out.headers[name] ||= []).push(value);
    else out.headers[name] = value;
  }
  return out;
}

// start runs `slk gui <args>` with no relay in front of it: it listens
// where its config says, on the container's own loopback. It answers at
// once, with
//   port, host      where the app is expected: 7740 unless told
//   result          { code, stdout, stderr } once it has ended
//   ended(what)     waits for that
//   serving(what)   waits until the app's name answers at the port, and
//                   answers this; it fails when slk gui ended instead
//   signal(name)    sends every slk gui of the container a signal and
//                   waits for this one's end
//   ask(request)    one request to its port (ask, above)
export function start(w, { args = ['--no-open'], env = {}, input, port = 7740 } = {}) {
  const app = { port, host: `${NAME}:${port}` };
  const run = w.slk(['gui', ...args], { env, input, timeout: 90_000 }).then((r) => (app.result = r));
  app.ended = async (what = 'slk gui ending') => {
    await until(() => app.result, what);
    return app.result;
  };
  app.serving = async (what = `slk gui answering at ${app.host}`) => {
    await until(async () => {
      if (app.result) throw new Error(`${what} never came: slk gui ended first, with exit ${app.result.code}, saying\n${app.result.stdout}${app.result.stderr}`);
      return (await ask(w, port)).status === 404;
    }, what);
    return app;
  };
  app.signal = async (name = 'INT') => {
    await w.exec(['pkill', `-${name}`, '-f', 'slk gui'], { allowFail: true });
    return run;
  };
  app.ask = (request) => ask(w, port, request);
  return app;
}

// squat is another program listening at address:port in slk's container
// (family: AF_INET or AF_INET6). It writes down every connection it gets
// and what it was sent: sent() answers them.
export async function squat(w, family, address, port) {
  const log = `${w.paths.work}/squat-${family}-${port}.log`;
  const program = [
    'import socket, sys',
    `s = socket.socket(socket.${family})`,
    's.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)',
    's.bind((sys.argv[1], int(sys.argv[2])))',
    's.listen(8)',
    'open(sys.argv[3], "w").write("listening\\n")',
    'while True:',
    '    c, _ = s.accept()',
    '    c.settimeout(1)',
    '    try:',
    '        d = c.recv(65536)',
    '    except Exception:',
    '        d = b""',
    '    open(sys.argv[3], "a").write("connection " + repr(d) + "\\n")',
    '    c.close()',
  ].join('\n');
  await w.exec(['python3', '-c', program, address, String(port), log], { detach: true });
  await until(async () => (await w.read(log))?.startsWith('listening'), `another program listening at ${address}:${port}`);
  return {
    sent: async () => (await w.read(log)).split('\n').filter((line) => line.startsWith('connection')),
    stop: () => w.exec(['pkill', '-f', log], { allowFail: true }),
  };
}

// look is another program that takes the lock on gui.lock, as a pane's w
// does to see whether slk gui runs, and lets go ms after another program
// first opens gui.lock, which is slk gui reaching for the lock: so slk
// gui's first try always finds the lock held, however slowly it starts.
// It answers once the lock is held; state() is "held", then
// "held let go".
export async function look(w, ms) {
  const mark = `${w.paths.work}/look-${ms}.state`;
  const program = [
    'import ctypes, fcntl, os, sys, time',
    'f = open(sys.argv[1], "a+")',
    'fcntl.flock(f, fcntl.LOCK_EX)',
    // The kernel tells this program of the next open of the file (inotify, IN_OPEN).
    'libc = ctypes.CDLL(None, use_errno=True)',
    'watch = libc.inotify_init()',
    'if watch < 0 or libc.inotify_add_watch(watch, sys.argv[1].encode(), 0x20) < 0:',
    '    raise OSError(ctypes.get_errno(), "no watch on the lock file")',
    'open(sys.argv[3], "w").write("held")',
    'os.read(watch, 4096)',
    'time.sleep(float(sys.argv[2]) / 1000)',
    'fcntl.flock(f, fcntl.LOCK_UN)',
    'open(sys.argv[3], "a").write(" let go")',
  ].join('\n');
  await w.exec(['python3', '-c', program, dataFile(w, 'gui.lock'), String(ms), mark], { detach: true });
  await until(async () => (await w.read(mark)) === 'held', 'another program holding the lock on gui.lock');
  return { state: () => w.read(mark) };
}

// bounded answers what a request answers, and fails when no answer has
// ended within ten seconds: an event stream never ends, and a request
// that was to be refused must not wait on one.
export async function bounded(request, what = 'the request') {
  let got;
  const asked = request.then((answer) => (got = answer));
  return Promise.race([asked, until(() => got, `an answer to ${what} that ends`, 10_000)]);
}

// holdStream holds the page's event stream open for a minute, as an open
// page does, from inside slk's container: slk feeds the page's parts only
// while some page holds the stream.
export async function holdStream(w, port, { path = '/events', host = `${NAME}:${port}`, headers = {} } = {}) {
  const args = ['curl', '-sS', '-N', '-m', '60', '-o', '/dev/null', '-H', `Host: ${host}`];
  for (const [name, value] of Object.entries(headers)) args.push('-H', `${name}: ${value}`);
  await w.exec([...args, `http://127.0.0.1:${port}${path}`], { detach: true });
}
