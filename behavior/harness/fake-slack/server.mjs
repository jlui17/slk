// The fake Slack: one HTTPS server on port 443 of its own container
// (main.mjs), which Slack's host names resolve to on the run's network.
// It answers for every one of them from an invented workspace
// (workspace.mjs), with the event socket on the same listener. It reports
// every request, and answers a method it does not know with {"ok": false,
// "error": "unknown_method"}, which fails the test at its end (world.mjs).
//
// What it answers a method with is that method's file under methods/
// (methods/<method>.mjs; the edge API's calls under methods/edge/), one
// file a method: it takes the workspace and the request's fields and
// returns the JSON body. A test may answer in a method's place, or change
// the answer, for its own world (remote.mjs, answer and adjust): the fake
// then asks the test, through ask.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { accept } from './websocket.mjs';
import { AVATAR_HOST } from './shapes.mjs';

// loadMethods reads methods/: { 'chat.postMessage': fn, …,
// 'edge:users/info': fn }.
export async function loadMethods() {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), 'methods');
  const out = {};
  for (const e of fs.readdirSync(dir, { recursive: true })) {
    if (!e.endsWith('.mjs')) continue;
    const name = e.slice(0, -4);
    out[name.startsWith('edge/') ? `edge:${name.slice(5)}` : name] = (await import(path.join(dir, e))).default;
  }
  return out;
}

// Everyone's picture: one grey pixel.
export const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOor68HAAL+AX66JXAlAAAAAElFTkSuQmCC', 'base64');

// serveFakeSlack serves workspace under the run's certificate and tells
// report(event, data) what happens:
//   request    one request, once answered: { at, host, verb, path, method,
//              fields, known }, where method is the Web API's
//              ("chat.postMessage"), "edge:users/info", "avatar" or "socket"
//   frame      what the client sent on the event socket, parsed
//   tlsError   a TLS handshake that failed, by its message
//   sockets    how many event sockets are open now
// It answers { send(frame), sendBytes(hex), dropSockets(),
// useCertificate() }.
// names are the hosts it answers for; a request to any other is reported
// and refused. token and cookie are the run's invented credentials: every
// call to a method and the event socket must carry both (the token as a
// field, or as the Authorization header's bearer where there is no such
// field, which is how slk's client sends its GET methods; the cookie as
// slk's d cookie), as slk's do. run is what it
// answers the doctor's own request with (doctor.mjs), which is not
// reported.
//
// ask(kind, name, request, standard) asks the test, and answers undefined
// when the test has nothing to say for that name. kind 'answer' comes
// before the fake's own method and stands in its place; kind 'adjust'
// comes after and is given the fake's own answer (standard). Either
// answers { body } or { http: { status, headers, body } }. The names are
// a method's, a host's for a request that is no method call, and
// 'socket', 'pong' and 'event' for the event socket.
export async function serveFakeSlack({ key, cert, workspace, names, others = [], token, cookie, run, report, methods, ask }) {
  const sockets = new Set();
  const slack = {};

  const answer = (res, status, body, headers = {}) => {
    const bytes = body?.base64 !== undefined ? Buffer.from(body.base64, 'base64') : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers, 'Content-Length': bytes.length });
    res.end(bytes);
  };
  // said answers what the test said: a body, or a whole HTTP answer.
  const said = (res, a) => (a.http ? answer(res, a.http.status, a.http.body ?? '', a.http.headers) : answer(res, 200, a.body));

  // A request may give a token in two places, a field and the
  // Authorization header's bearer: it gives one at least, and each it
  // gives is the run's.
  const tokensAreTheRuns = (req, fields) => {
    const given = [fields.token, req.headers.authorization === undefined ? undefined : (req.headers.authorization.match(/^Bearer (.*)$/)?.[1] ?? '')].filter((t) => t !== undefined);
    return given.length > 0 && given.every((t) => t === token);
  };

  const handle = async (req, res) => {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    const url = new URL(req.url, `https://${host || 'unnamed'}`);
    if (url.pathname === '/slk-behavior-doctor') return answer(res, 200, { ok: true, run });
    const body = await readBody(req);
    const fields = { ...Object.fromEntries(url.searchParams), ...parseBody(req.headers['content-type'] || '', body) };
    const record = { at: Date.now(), host, verb: req.method, path: url.pathname, method: null, fields, known: false };
    res.once('close', () => report('request', record));
    // Without TLS it answers only for the hosts a test named beside
    // Slack's: slk speaks to Slack over TLS alone.
    const served = names.includes(host) && (req.socket.encrypted || others.includes(host));
    const avatar = served && host === AVATAR_HOST && req.method === 'GET' && /^\/behavior\/[A-Z0-9]+\.png$/.test(url.pathname);
    const api = url.pathname.match(/^\/api\/([A-Za-z0-9_.]+)$/);
    const edge = url.pathname.match(/^\/cache\/([A-Z0-9]+)\/([a-z]+\/[A-Za-z]+)$/);
    if (avatar) record.method = 'avatar';
    else if (served && api && (host === 'slack.com' || host === `${workspace.team.domain}.slack.com`)) record.method = api[1];
    else if (served && edge && host === 'edgeapi.slack.com' && edge[1] === workspace.team.id) record.method = `edge:${edge[2]}`;
    // A request is told twice: here as asked, and above as a request
    // once its answer has gone, which a test may hold back.
    report('asked', { at: record.at, host, verb: record.verb, path: record.path, method: record.method, fields });
    if (!served) return answer(res, 421, { ok: false, error: 'unknown_host' });
    if (avatar) {
      record.known = true;
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PIXEL.length });
      return res.end(PIXEL);
    }
    const request = { method: record.method, host, verb: req.method, path: url.pathname, headers: req.headers };
    // A request that is no method call (a file's address) has no answer
    // of the fake's own: only a test's, by the host's name.
    if (!record.method) {
      const a = await ask('answer', host, request, fields);
      if (!a) return answer(res, 200, { ok: false, error: 'unknown_method' });
      record.known = true;
      return said(res, a);
    }
    const fn = methods[record.method];
    const instead = await ask('answer', record.method, request, fields);
    if (!fn && !instead) return answer(res, 200, { ok: false, error: 'unknown_method' });
    record.known = true;
    // Anything but the run's invented token and cookie, or neither, is
    // what real Slack would call invalid_auth, and fails the test
    // (world.mjs).
    if (!tokensAreTheRuns(req, fields) || dCookie(req) !== cookie) {
      record.badToken = true;
      return answer(res, 200, { ok: false, error: 'invalid_auth' });
    }
    if (instead) return said(res, instead);
    let out;
    try {
      out = await fn(workspace, fields, record);
    } catch (e) {
      record.error = e.message;
      out = { ok: false, error: e.code || 'fake_slack_error', detail: e.message };
    }
    said(res, (await ask('adjust', record.method, request, fields, out)) || { body: out });
  };
  const server = https.createServer({ key, cert }, handle);
  const plain = http.createServer(handle);
  server.on('tlsClientError', (e) => report('tlsError', e.message));

  server.on('upgrade', async (req, socket, head) => {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    const url = new URL(req.url, `https://${host}`);
    const record = { at: Date.now(), host, verb: 'UPGRADE', path: url.pathname, method: 'socket', fields: Object.fromEntries(url.searchParams), known: host === 'wss-primary.slack.com' };
    record.badToken = !tokensAreTheRuns(req, record.fields) || dCookie(req) !== cookie;
    report('asked', { at: record.at, host, verb: record.verb, path: record.path, method: record.method, fields: record.fields });
    // A test may refuse the socket: its answer's status is all that is sent.
    const refused = record.known && !record.badToken ? await ask('answer', 'socket', { method: 'socket', host, verb: 'UPGRADE', path: url.pathname }, record.fields) : undefined;
    if (refused) record.refused = refused.http?.status || 403;
    report('request', record);
    if (!record.known || record.badToken) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    if (refused) return socket.end(`HTTP/1.1 ${record.refused} Refused\r\n${Object.entries(refused.http?.headers || {}).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
    const conn = accept(req, socket, head);
    if (!conn) return;
    sockets.add(conn);
    report('sockets', sockets.size);
    conn.onClose(() => {
      sockets.delete(conn);
      report('sockets', sockets.size);
    });
    conn.onText(async (text) => {
      let frame;
      try {
        frame = JSON.parse(text);
      } catch {
        return;
      }
      report('frame', frame);
      if (frame.type !== 'ping') return;
      const pong = { type: 'pong', reply_to: frame.id };
      const a = await ask('adjust', 'pong', { method: 'pong' }, frame, pong);
      if (!a) conn.send(JSON.stringify(pong));
      else if (a.body) conn.send(JSON.stringify(a.body));
    });
    conn.send(JSON.stringify({ type: 'hello' }));
  });

  // Every change to the workspace goes to every open socket, as Slack
  // sends each client the events of its workspace, in the order they
  // happened. A test may change an event or keep it back (adjust 'event').
  slack.send = (frame) => {
    for (const conn of sockets) conn.send(typeof frame === 'string' ? frame : JSON.stringify(frame));
  };
  let events = Promise.resolve();
  workspace.onEvent((event) => {
    events = events.then(async () => {
      const a = await ask('adjust', 'event', { method: 'event' }, {}, event);
      if (!a) slack.send(event);
      else if (a.body) slack.send(a.body);
    });
  });
  // sendBytes writes bytes on every open event socket as they are.
  slack.sendBytes = (hex) => {
    for (const conn of sockets) conn.bytes(Buffer.from(hex, 'hex'));
  };
  // dropSockets ends every open event socket.
  slack.dropSockets = () => {
    for (const conn of sockets) conn.close();
  };

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(443, '0.0.0.0', () => plain.listen(80, '0.0.0.0', resolve));
  });
  // useCertificate serves another certificate from now on (a test of
  // what slk does with one it should not trust).
  slack.useCertificate = ({ key, cert }) => server.setSecureContext({ key, cert });
  return slack;
}

// dCookie is the request's d cookie, where slk sends Slack's session
// cookie: undefined when there is none, or one that cannot be decoded.
function dCookie(req) {
  const d = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith('d='));
  try {
    return d === undefined ? undefined : decodeURIComponent(d.slice(2));
  } catch {
    return undefined;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// parseBody reads the three bodies slk sends: a form, a multipart form
// (text fields only; a file's bytes are kept as a Buffer), and JSON.
function parseBody(type, body) {
  if (!body.length) return {};
  if (type.startsWith('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(body.toString('utf8')));
  if (type.startsWith('application/json') || type.startsWith('text/plain')) {
    try {
      const parsed = JSON.parse(body.toString('utf8'));
      return parsed && typeof parsed === 'object' ? parsed : { body: parsed };
    } catch {
      return { body: body.toString('utf8') };
    }
  }
  const boundary = type.match(/^multipart\/form-data;.*boundary=("?)([^";]+)\1/)?.[2];
  if (!boundary) return { body: body.toString('utf8') };
  const out = {};
  const mark = Buffer.from(`--${boundary}`);
  let at = body.indexOf(mark);
  while (at !== -1) {
    const next = body.indexOf(mark, at + mark.length);
    if (next === -1) break;
    const part = body.subarray(at + mark.length + 2, next - 2); // between the CRLFs
    const split = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, split).toString('utf8');
    const name = head.match(/name="([^"]*)"/)?.[1];
    if (name) out[name] = /filename="/.test(head) ? part.subarray(split + 4) : part.subarray(split + 4).toString('utf8');
    at = next;
  }
  return out;
}
