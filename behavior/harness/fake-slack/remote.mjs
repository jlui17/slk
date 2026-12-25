// The test's end of the fake Slack. The fake runs in a container of the
// run's own (main.mjs), on the run's network and no other; this starts
// that container with `docker run -i` and speaks to it through the docker
// client's standard input and output, so nothing of the fake listens on
// the Mac and its container needs no way out.
//
// connectFakeSlack answers
//   requests           every request slk made that has its answer, in
//                      the order answered: one whose answer the test
//                      holds back is not here yet
//   sent(method)       those of them to one method
//   asked(method)      every request slk made to one method, answered or
//                      not, in the order made; with no method, to any
//   unknown()          the requests the fake had no answer for
//   until(fn, what)    waits until fn() is truthy and answers it
//   summary()          the methods asked for and how often
//   frames             what slk sent on the event socket, parsed
//   openSockets        how many event sockets are open now
//   tlsErrors          the TLS handshakes that failed, by their message
//   workspace          a copy of the fake's model to read (workspace.mjs),
//                      with post() and react() to script what Slack does
//   workspaces         the same for each workspace of the world, in the
//                      order the test gave them; workspace is the first.
//                      A request's team is the id of the workspace its
//                      tokens are of, whatever cookie it carries
//   answer(name, fn)   from now on this test answers in the fake's place:
//                      fn(fields, request) returns the JSON body, or
//                      http(status, headers, body), or nothing to let the
//                      fake's own answer stand. name is a method's
//                      ("pins.list", "edge:users/info"), a host's for a
//                      request that is no method call ("files.slack.com";
//                      request.path says which), or "socket" (answering
//                      refuses the event socket with that status). fn
//                      is not run for a request the fake refuses for
//                      its credentials
//   adjust(name, fn)   from now on fn(standard, fields, request) changes
//                      the fake's own answer and returns what is sent.
//                      "event" changes each event the fake sends on the
//                      socket and "pong" its answer to a ping; null keeps
//                      either back
//   http(status, headers, body)   a whole HTTP answer, for answer and
//                      adjust (a rate limit: 429 with Retry-After)
//   send(frame)        puts one frame on every open event socket, as is
//                      (a string goes as that text, not as JSON). Every
//                      socket is the default only for the tests that
//                      were written for one workspace: a test of two
//                      names the workspace, send(frame, w.workspaces[1]),
//                      and the frame goes to that workspace's sockets.
//                      A second argument that is none of the world's
//                      workspaces is refused
//   sendBytes(hex)     puts bytes on every open event socket as they are:
//                      'c100' is a frame no client can read (a reserved
//                      bit set)
//   dropSockets()      ends every open event socket
//   late(ms)           for an answer of the test's that Slack gives late:
//                      await it inside answer() or adjust()
//   mostSockets        the most event sockets ever open at once
//
// One function a name: a second answer() for a name replaces the first,
// and fn undefined takes it away. The functions run here, in the test's
// process, so they read and change the test's own variables; the fake
// asks for each answer over the pipe. Await answer() and adjust() before
// making slk ask.
//   useCertificate()   the fake serves another certificate from now on
//   sync()             answers once every request made before it is in
//                      the record
//   close()
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { WorkspaceReader } from './workspace.mjs';
import { tracked } from '../docker.mjs';

const HTTP = Symbol('a whole HTTP answer');

// runArgs are docker run's arguments up to the image's command; start is
// { key, cert, workspaces: [{ data, token, cookie }], names, run }
// (main.mjs). breakFake is
// a mutant's break of the fake (mutants.mjs): it is given answer and
// adjust of its own, which come after the test's, so a test that answers
// a method itself is broken all the same.
export async function connectFakeSlack({ runArgs, start, breakFake }) {
  const child = tracked(spawn('docker', runArgs, { stdio: ['pipe', 'pipe', 'pipe'] }));
  const slack = { requests: [], frames: [], tlsErrors: [], openSockets: 0, mostSockets: 0, workspace: null, workspaces: [], failures: [] };
  const made = []; // every request as it arrived, answered or not (asked)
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
  const setModels = (models) => {
    models.forEach((model, i) => {
      if (slack.workspaces[i]) return Object.assign(slack.workspaces[i], model);
      const team = model.team.id;
      slack.workspaces[i] = Object.assign(new WorkspaceReader(model), {
        // post is someone posting in a channel, react someone adding a
        // reaction: the fake stores it and slk hears of it on the
        // socket of that workspace.
        post: (channel, message) => call('post', { team, channel, message }),
        react: (channel, ts, reaction) => call('react', { team, channel, ts, reaction }),
      });
    });
    slack.workspace = slack.workspaces[0];
  };
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const m = JSON.parse(line);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error !== undefined) w.reject(new Error(`the fake Slack could not ${w.command}: ${m.error}`));
      else w.resolve(m.result);
    } else if (m.event === 'request') slack.requests.push(m.data);
    else if (m.event === 'asked') made.push(m.data);
    else if (m.event === 'frame') slack.frames.push(m.data);
    else if (m.event === 'tlsError') slack.tlsErrors.push(m.data);
    else if (m.event === 'sockets') {
      slack.openSockets = m.data;
      slack.mostSockets = Math.max(slack.mostSockets, m.data);
    }
    else if (m.event === 'workspace') setModels(m.data);
    else if (m.ask) said(m);
  });

  // What this test answers itself, and after it what a mutant breaks.
  const own = { answer: new Map(), adjust: new Map() };
  const broken = { answer: new Map(), adjust: new Map() };
  const tell = () => call('asks', Object.fromEntries(['answer', 'adjust'].map((kind) => [kind, [...new Set([...own[kind].keys(), ...broken[kind].keys()])]])));
  const setter = (layer, kind) => (name, fn) => {
    if (fn) layer[kind].set(name, fn);
    else layer[kind].delete(name);
    return tell();
  };
  slack.answer = setter(own, 'answer');
  slack.adjust = setter(own, 'adjust');
  slack.http = (status, headers = {}, body = '') => ({ [HTTP]: { status, headers, body: Buffer.isBuffer(body) ? { base64: body.toString('base64') } : body } });
  const wire = (v) => (v?.[HTTP] ? { http: v[HTTP] } : { body: v });
  // said answers one question of the fake's. A function that throws
  // fails the test at its end (world.mjs) and lets the fake's own answer
  // stand.
  async function said({ ask, kind, name, request, fields, standard }) {
    let value;
    try {
      if (kind === 'answer') {
        const v = (await broken.answer.get(name)?.(fields, request)) ?? (await own.answer.get(name)?.(fields, request));
        if (v !== undefined) value = v?.[HTTP] || !broken.adjust.has(name) ? wire(v) : wire(await broken.adjust.get(name)(v, fields, request));
      } else {
        let v = standard;
        for (const layer of [own, broken]) if (layer.adjust.has(name) && !v?.[HTTP]) v = await layer.adjust.get(name)(v, fields, request);
        value = wire(v);
      }
    } catch (e) {
      slack.failures.push(`the test's ${kind} for ${name} threw: ${e.stack || e.message}`);
    }
    call('said', { ask, value }).catch(() => {});
  }
  if (breakFake) breakFake({ answer: setter(broken, 'answer'), adjust: setter(broken, 'adjust'), http: slack.http });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  exited.then((code) => {
    ended = `the fake Slack's container ended (docker run exit ${code}). It said:\n${stderr.trim() || '(nothing)'}`;
    for (const w of waiting.values()) w.reject(new Error(ended));
    waiting.clear();
  });

  setModels(await call('start', start));
  await tell();

  slack.sent = (method) => slack.requests.filter((r) => r.method === method);
  slack.asked = (method) => made.filter((r) => method === undefined || r.method === method);
  slack.unknown = () => slack.requests.filter((r) => !r.known);
  // A request made and not answered is named too: it is what a test that
  // holds an answer back, or a Slack that never answers, waits on.
  slack.summary = () => {
    const name = (r) => r.method || `${r.host}${r.path}`;
    const open = new Map();
    for (const r of made) open.set(name(r), (open.get(name(r)) || 0) + 1);
    for (const r of slack.requests) open.set(name(r), open.get(name(r)) - 1);
    const waiting = [...open].filter(([, n]) => n > 0).map(([what, n]) => (n > 1 ? `${what} x${n}` : what));
    return summary(slack.requests) + (waiting.length ? `\nasked and not yet answered: ${waiting.join(', ')}` : '');
  };
  slack.until = async (fn, what, timeout = 15_000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const got = await fn();
      if (got) return got;
      if (Date.now() > end) throw new Error(`the fake Slack waited ${timeout / 1000} s for ${what} and it did not come. Requests so far: ${slack.summary()}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  // A second argument that is none of the world's workspaces (a place
  // in w.workspaces that holds nothing) is refused: it would read as
  // "every socket".
  slack.send = async (frame, ...to) => {
    if (to.length && !slack.workspaces.includes(to[0])) throw new Error('send(frame, workspace) names one of the world\'s workspaces (w.workspaces[1]), and what it was given is none of them: nothing was sent');
    return call('send', { frame, team: to[0]?.team.id });
  };
  slack.sendBytes = (hex) => call('sendBytes', { hex });
  slack.dropSockets = () => call('dropSockets');
  slack.late = (ms) => new Promise((r) => setTimeout(r, ms));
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
