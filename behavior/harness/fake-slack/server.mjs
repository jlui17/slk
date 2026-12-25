// The fake Slack: one HTTPS server on port 443 of its own container
// (main.mjs), which Slack's host names resolve to on the run's network.
// It answers for every one of them from an invented workspace
// (workspace.mjs), or from the one of several a request's token is of,
// with the event socket on the same listener. It reports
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

// serveFakeSlack serves workspaces, [{ workspace, token, cookie }], under
// the run's certificate and tells report(event, data) what happens:
//   request    one request, once answered: { at, host, verb, path, method,
//              fields, known, team }, where method is the Web API's
//              ("chat.postMessage"), "edge:users/info", "avatar" or
//              "socket", and team the id of the workspace its token is of
//   frame      what the client sent on the event socket, parsed
//   tlsError   a TLS handshake that failed, by its message
//   sockets    how many event sockets are open now
// It answers { send(frame, team), sendBytes(hex), dropSockets(),
// useCertificate() }.
// names are the hosts it answers for; a request to any other is reported
// and refused. Each workspace's token and cookie are the run's invented
// credentials for it: every call to a method and the event socket must
// carry both of one workspace (the token as a field, or as the
// Authorization header's bearer where there is no such field, which is
// how slk's client sends its GET methods; the cookie as slk's d cookie),
// as slk's do, and is answered from that workspace. Every token and
// every d cookie a request gives is judged, wherever and however often
// it gives one, and before a test is asked for its own answer. A
// request that is no method call (a file's address) may give none; what
// it gives is judged the same. slk sends every
// workspace's calls to the same names, so the token is what says which
// workspace a request is for. run is what it answers the doctor's own
// request with (doctor.mjs), which is not reported.
//
// ask(kind, name, request, standard) asks the test, and answers undefined
// when the test has nothing to say for that name. kind 'answer' comes
// before the fake's own method and stands in its place; kind 'adjust'
// comes after and is given the fake's own answer (standard). Either
// answers { body } or { http: { status, headers, body } }. The names are
// a method's, a host's for a request that is no method call, and
// 'socket', 'pong' and 'event' for the event socket.
export async function serveFakeSlack({ key, cert, workspaces, names, others = [], run, report, methods, ask }) {
  const sockets = new Map(); // each open event socket, and the workspace it was opened for
  const slack = {};

  const answer = (res, status, body, headers = {}) => {
    const bytes = body?.base64 !== undefined ? Buffer.from(body.base64, 'base64') : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers, 'Content-Length': bytes.length });
    res.end(bytes);
  };
  // said answers what the test said: a body, or a whole HTTP answer.
  const said = (res, a) => (a.http ? answer(res, a.http.status, a.http.body ?? '', a.http.headers) : answer(res, 200, a.body));

  // credentials is every token and every d cookie a request gives: each
  // token in its address, each in its body (pairs), each bearer of an
  // Authorization header, and each d= of a Cookie header. None is left
  // out for coming second: one place does not hide another, and a
  // name given twice is two.
  const credentials = (req, url, pairs = []) => ({
    tokens: [...url.searchParams.getAll('token'), ...pairs.filter(([name]) => name === 'token').map(([, value]) => value), ...headerValues(req, 'authorization').map((a) => a.match(/^Bearer (.*)$/)?.[1] ?? '')],
    cookies: dCookies(req),
  });
  // tokenOf is the workspace whose token a request carries: it gives one
  // at least, and each it gives is that workspace's.
  const tokenOf = (creds) => (creds.tokens.length > 0 ? workspaces.find((s) => creds.tokens.every((t) => t === s.token)) : undefined);
  // ofTeam is the workspace a team id names: none for no id, and none
  // for the id of a team that is no workspace of this world (a test may
  // sign slk in to a team of its own making).
  const ofTeam = (id) => workspaces.find((s) => s.workspace.team.id === id);
  // refusal is why a request is not answered for the credentials it
  // gives, '' when it is. named are the workspaces the request names
  // beside its credentials, each one or none: by its own host or its
  // team in an edge path (none at a name all workspaces share), by the
  // team a call gives as its route (slack_route), by the team the event
  // socket gives as its gateway (gateway_server). 'badToken': a token
  // or a d cookie it gives is no workspace's invented one. 'crossed':
  // what it gives is of two workspaces, or of one while it names
  // another. Real Slack would call either invalid_auth, and either
  // fails the test (world.mjs).
  const refusal = (creds, ...named) => {
    const owners = [...creds.tokens.map((t) => workspaces.find((s) => s.token === t)), ...creds.cookies.map((c) => workspaces.find((s) => s.cookie === c))];
    if (owners.includes(undefined)) return 'badToken';
    return [...owners, ...named].some((s) => s && s !== owners[0]) ? 'crossed' : '';
  };
  // callRefusal is refusal for a call to a method and for the event
  // socket, which must give a token and a d cookie: without either it is
  // 'badToken'.
  const callRefusal = (creds, ...named) => (creds.tokens.length && creds.cookies.length ? refusal(creds, ...named) : 'badToken');

  const handle = async (req, res) => {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    const url = new URL(req.url, `https://${host || 'unnamed'}`);
    if (url.pathname === '/slk-behavior-doctor') return answer(res, 200, { ok: true, run });
    const body = await readBody(req);
    const pairs = bodyPairs(req.headers['content-type'] || '', body);
    const fields = { ...Object.fromEntries(url.searchParams), ...Object.fromEntries(pairs) };
    const creds = credentials(req, url, pairs);
    const mine = tokenOf(creds);
    const record = { at: Date.now(), host, verb: req.method, path: url.pathname, method: null, fields, known: false, team: mine?.workspace.team.id };
    res.once('close', () => report('request', record));
    // Without TLS it answers only for the hosts a test named beside
    // Slack's: slk speaks to Slack over TLS alone.
    const served = names.includes(host) && (req.socket.encrypted || others.includes(host));
    const avatar = served && host === AVATAR_HOST && req.method === 'GET' && /^\/behavior\/[A-Z0-9]+\.png$/.test(url.pathname);
    const api = url.pathname.match(/^\/api\/([A-Za-z0-9_.]+)$/);
    const edge = url.pathname.match(/^\/cache\/([A-Z0-9]+)\/([a-z]+\/[A-Za-z]+)$/);
    // The workspace the address names: by its own host, or by its team
    // in an edge path.
    const named = workspaces.find((s) => (host === 'edgeapi.slack.com' ? edge?.[1] === s.workspace.team.id : host === `${s.workspace.team.domain}.slack.com`));
    if (avatar) record.method = 'avatar';
    else if (served && api && (host === 'slack.com' || named)) record.method = api[1];
    else if (served && edge && host === 'edgeapi.slack.com' && named) record.method = `edge:${edge[2]}`;
    // A request is told twice: here as asked, and above as a request
    // once its answer has gone, which a test may hold back.
    report('asked', { at: record.at, host, verb: record.verb, path: record.path, method: record.method, fields, team: record.team });
    if (!served) return answer(res, 421, { ok: false, error: 'unknown_host' });
    if (avatar) {
      record.known = true;
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PIXEL.length });
      return res.end(PIXEL);
    }
    const request = { method: record.method, host, verb: req.method, path: url.pathname, headers: req.headers, team: record.team };
    // A request that is no method call (a file's address) has no answer
    // of the fake's own: only a test's, by the host's name. At one of
    // Slack's names the credentials it gives are judged first, and it
    // may give none. The team in a file's path is not compared: Slack
    // serves a shared channel's file to another team's member.
    if (!record.method) {
      const why = others.includes(host) ? '' : refusal(creds);
      if (why) {
        record.known = true;
        record[why] = true;
        return answer(res, 403, { ok: false, error: 'invalid_auth' });
      }
      const a = await ask('answer', host, request, fields);
      if (!a) return answer(res, 200, { ok: false, error: 'unknown_method' });
      record.known = true;
      return said(res, a);
    }
    const fn = methods[record.method];
    // The credentials are judged before the test is asked for its own
    // answer, so a refused request runs nothing of the test's and is
    // refused though the test's answer never comes. Whether anything
    // answers its method is then not asked, so it is no unknown method:
    // the credentials are what fails the test.
    const why = callRefusal(creds, named, ofTeam(fields.slack_route));
    if (why) {
      record.known = true;
      record[why] = true;
      return answer(res, 200, { ok: false, error: 'invalid_auth' });
    }
    const instead = await ask('answer', record.method, request, fields);
    if (!fn && !instead) return answer(res, 200, { ok: false, error: 'unknown_method' });
    record.known = true;
    if (instead) return said(res, instead);
    let out;
    try {
      out = await fn(mine.workspace, fields, record);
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
    const creds = credentials(req, url);
    const mine = tokenOf(creds);
    const record = { at: Date.now(), host, verb: 'UPGRADE', path: url.pathname, method: 'socket', fields: Object.fromEntries(url.searchParams), known: host === 'wss-primary.slack.com', team: mine?.workspace.team.id };
    // slk names the team in the socket's address too: <team id>-<number>.
    const why = callRefusal(creds, ofTeam((record.fields.gateway_server || '').replace(/-\d+$/, '')));
    record.badToken = why === 'badToken';
    if (why === 'crossed') record.crossed = true;
    report('asked', { at: record.at, host, verb: record.verb, path: record.path, method: record.method, fields: record.fields, team: record.team });
    // A test may refuse the socket: its answer's status is all that is sent.
    const refused = record.known && !why ? await ask('answer', 'socket', { method: 'socket', host, verb: 'UPGRADE', path: url.pathname, team: record.team }, record.fields) : undefined;
    if (refused) record.refused = refused.http?.status || 403;
    report('request', record);
    if (!record.known || why) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    if (refused) return socket.end(`HTTP/1.1 ${record.refused} Refused\r\n${Object.entries(refused.http?.headers || {}).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
    const conn = accept(req, socket, head);
    if (!conn) return;
    sockets.set(conn, mine);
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

  // send puts one frame on every open socket, or with team (a
  // workspace's id) on the sockets opened for that workspace alone.
  slack.send = (frame, team) => {
    for (const [conn, s] of sockets) if (!team || s.workspace.team.id === team) conn.send(typeof frame === 'string' ? frame : JSON.stringify(frame));
  };
  // Every change to a workspace goes to every socket open for it and to
  // no other workspace's, as Slack sends each client the events of its
  // workspace, in the order they happened. A test may change an event or
  // keep it back (adjust 'event').
  let events = Promise.resolve();
  for (const { workspace } of workspaces) {
    const team = workspace.team.id;
    workspace.onEvent((event) => {
      events = events.then(async () => {
        const a = await ask('adjust', 'event', { method: 'event', team }, {}, event);
        if (!a) slack.send(event, team);
        else if (a.body) slack.send(a.body, team);
      });
    });
  }
  // sendBytes writes bytes on every open event socket as they are.
  slack.sendBytes = (hex) => {
    for (const conn of sockets.keys()) conn.bytes(Buffer.from(hex, 'hex'));
  };
  // dropSockets ends every open event socket.
  slack.dropSockets = () => {
    for (const conn of sockets.keys()) conn.close();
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

// headerValues is each value of a header a request gives, however often
// it gives the header.
const headerValues = (req, name) => req.rawHeaders.filter((value, i) => i % 2 === 1 && req.rawHeaders[i - 1].toLowerCase() === name);

// dCookies is each d cookie of a request, where slk sends Slack's
// session cookie: undefined for one that cannot be decoded.
function dCookies(req) {
  return headerValues(req, 'cookie')
    .flatMap((header) => header.split(/;\s*/))
    .filter((c) => c.startsWith('d='))
    .map((c) => {
      try {
        return decodeURIComponent(c.slice(2));
      } catch {
        return undefined;
      }
    });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// bodyPairs reads the three bodies slk sends, as [name, value] for each
// field in the order given, a name as often as it comes: a form, a
// multipart form (text fields only; a file's bytes are kept as a
// Buffer), and JSON. (JSON keeps the last of a name given twice, and
// Go's encoder, which writes slk's, gives no name twice.)
function bodyPairs(type, body) {
  if (!body.length) return [];
  if (type.startsWith('application/x-www-form-urlencoded')) return [...new URLSearchParams(body.toString('utf8'))];
  if (type.startsWith('application/json') || type.startsWith('text/plain')) {
    try {
      const parsed = JSON.parse(body.toString('utf8'));
      return parsed && typeof parsed === 'object' ? Object.entries(parsed) : [['body', parsed]];
    } catch {
      return [['body', body.toString('utf8')]];
    }
  }
  const boundary = type.match(/^multipart\/form-data;.*boundary=("?)([^";]+)\1/)?.[2];
  if (!boundary) return [['body', body.toString('utf8')]];
  const out = [];
  const mark = Buffer.from(`--${boundary}`);
  let at = body.indexOf(mark);
  while (at !== -1) {
    const next = body.indexOf(mark, at + mark.length);
    if (next === -1) break;
    const part = body.subarray(at + mark.length + 2, next - 2); // between the CRLFs
    const split = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, split).toString('utf8');
    const name = head.match(/name="([^"]*)"/)?.[1];
    if (name) out.push([name, /filename="/.test(head) ? part.subarray(split + 4) : part.subarray(split + 4).toString('utf8')]);
    at = next;
  }
  return out;
}
