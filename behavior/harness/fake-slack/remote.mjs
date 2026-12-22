// The test's end of the fake Slack. The fake runs in a container of the
// run's own (main.mjs), on the run's network and no other; this starts
// that container with `docker run -i` and speaks to it through the docker
// client's standard input and output, so nothing of the fake listens on
// the Mac and its container needs no way out.
//
// connectFakeSlack answers
//   requests           every request slk made, in the order answered
//   sent(method)       the requests to one method
//   unknown()          the requests the fake had no answer for
//   until(fn, what)    waits until fn() is truthy and answers it
//   summary()          the methods asked for and how often
//   frames             what slk sent on the event socket, parsed
//   openSockets        how many event sockets are open now
//   tlsErrors          the TLS handshakes that failed, by their message
//   workspace          a copy of the fake's model to read (workspace.mjs),
//                      with post() and react() to script what Slack does
//   useCertificate()   the fake serves another certificate from now on
//   sync()             answers once every request made before it is in
//                      the record
//   close()
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { WorkspaceReader } from './workspace.mjs';
import { breaks } from './breaks.mjs';
import { tracked } from '../docker.mjs';

// runArgs are docker run's arguments up to the image's command; start is
// { key, cert, data, names, token, cookie, run } (main.mjs).
export async function connectFakeSlack({ runArgs, start }) {
  const broken = process.env.SLK_BEHAVIOR_BREAK || '';
  if (broken && !breaks[broken]) throw new Error(`SLK_BEHAVIOR_BREAK=${broken} is not a break; there are: ${Object.keys(breaks).join(', ')}`);

  const child = tracked(spawn('docker', runArgs, { stdio: ['pipe', 'pipe', 'pipe'] }));
  const slack = { broken, requests: [], frames: [], tlsErrors: [], openSockets: 0, workspace: null };
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  child.stdin.on('error', () => {});

  const waiting = new Map();
  let seq = 0;
  let ended = '';
  const call = (command, args = {}) =>
    new Promise((resolve, reject) => {
      if (ended) return reject(new Error(ended));
      const id = ++seq;
      waiting.set(id, { resolve, reject, command });
      child.stdin.write(`${JSON.stringify({ id, command, args })}\n`);
    });
  const setModel = (model) => {
    if (slack.workspace) Object.assign(slack.workspace, model);
    else slack.workspace = Object.assign(new WorkspaceReader(model), {
      // post is someone posting in a channel, react someone adding a
      // reaction: the fake stores it and slk hears of it on the socket.
      post: (channel, message) => call('post', { channel, message }),
      react: (channel, ts, reaction) => call('react', { channel, ts, reaction }),
    });
  };
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const m = JSON.parse(line);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error !== undefined) w.reject(new Error(`the fake Slack could not ${w.command}: ${m.error}`));
      else w.resolve(m.result);
    } else if (m.event === 'request') slack.requests.push(m.data);
    else if (m.event === 'frame') slack.frames.push(m.data);
    else if (m.event === 'tlsError') slack.tlsErrors.push(m.data);
    else if (m.event === 'sockets') slack.openSockets = m.data;
    else if (m.event === 'workspace') setModel(m.data);
  });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  exited.then((code) => {
    ended = `the fake Slack's container ended (docker run exit ${code}). It said:\n${stderr.trim() || '(nothing)'}`;
    for (const w of waiting.values()) w.reject(new Error(ended));
    waiting.clear();
  });

  setModel(await call('start', { ...start, broken }));

  slack.sent = (method) => slack.requests.filter((r) => r.method === method);
  slack.unknown = () => slack.requests.filter((r) => !r.known);
  slack.summary = () => summary(slack.requests);
  slack.until = async (fn, what, timeout = 15_000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const got = await fn();
      if (got) return got;
      if (Date.now() > end) throw new Error(`the fake Slack waited ${timeout / 1000} s for ${what} and it did not come. Requests so far: ${slack.summary()}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  slack.useCertificate = ({ key, cert }) => call('useCertificate', { key, cert });
  slack.sync = () => call('sync');
  // close ends the fake: its input closes, it exits, and the docker
  // client this started ends with it.
  slack.close = async () => {
    child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGKILL'), 5_000);
    await exited;
    clearTimeout(timer);
  };
  return slack;
}

// summary is the methods asked for and how often, in first-answered order.
function summary(requests) {
  const counts = new Map();
  for (const r of requests) {
    const name = `${r.known ? '' : 'UNKNOWN '}${r.method || `${r.host}${r.path}`}`;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts].map(([name, n]) => (n > 1 ? `${name} x${n}` : name)).join(', ') || 'none';
}
