// The fake Slack: one HTTPS server on port 443 of its own container
// (main.mjs), which Slack's host names resolve to on the run's network.
// It answers for every one of them from an invented workspace
// (workspace.mjs), with the event socket on the same listener. It reports
// every request, and answers a method it does not know with {"ok": false,
// "error": "unknown_method"}, which fails the test at its end (world.mjs).
import https from 'node:https';
import { accept } from './websocket.mjs';
import { methods, edgeCalls, AVATAR_HOST } from './methods.mjs';

// Everyone's picture: one grey pixel.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOor68HAAL+AX7vOF2TAAAAAElFTkSuQmCC', 'base64');

// serveFakeSlack serves workspace under the run's certificate and tells
// report(event, data) what happens:
//   request    one request, once answered: { at, host, verb, path, method,
//              fields, known }, where method is the Web API's
//              ("chat.postMessage"), "edge:users/info", "avatar" or "socket"
//   frame      what the client sent on the event socket, parsed
//   tlsError   a TLS handshake that failed, by its message
//   sockets    how many event sockets are open now
// It answers { broken, muted, useCertificate() }: broken[method] answers
// in a method's place and muted(event) keeps an event off the socket
// (breaks.mjs).
// names are the hosts it answers for; a request to any other is reported
// and refused. token and cookie are the run's invented credentials: every
// call to a method and the event socket must carry both (the token as a
// field, the cookie as slk's d cookie), as slk's do. run is what it
// answers the doctor's own request with (doctor.mjs), which is not
// reported.
export async function serveFakeSlack({ key, cert, workspace, names, token, cookie, run, report }) {
  const sockets = new Set();
  const slack = {};

  const answer = (res, status, body) => {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text) });
    res.end(text);
  };

  const server = https.createServer({ key, cert }, async (req, res) => {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    const url = new URL(req.url, `https://${host || 'unnamed'}`);
    if (url.pathname === '/slk-behavior-doctor') return answer(res, 200, { ok: true, run });
    const body = await readBody(req);
    const fields = { ...Object.fromEntries(url.searchParams), ...parseBody(req.headers['content-type'] || '', body) };
    const record = { at: Date.now(), host, verb: req.method, path: url.pathname, method: null, fields, known: false };
    res.once('close', () => report('request', record));
    if (!names.includes(host)) return answer(res, 421, { ok: false, error: 'unknown_host' });
    if (host === AVATAR_HOST && req.method === 'GET' && /^\/behavior\/[A-Z0-9]+\.png$/.test(url.pathname)) {
      record.method = 'avatar';
      record.known = true;
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PIXEL.length });
      return res.end(PIXEL);
    }

    const api = url.pathname.match(/^\/api\/([A-Za-z0-9_.]+)$/);
    const edge = url.pathname.match(/^\/cache\/([A-Z0-9]+)\/([a-z]+\/[A-Za-z]+)$/);
    let fn;
    if (api && (host === 'slack.com' || host === `${workspace.team.domain}.slack.com`)) {
      record.method = api[1];
      fn = methods[api[1]];
    } else if (edge && host === 'edgeapi.slack.com' && edge[1] === workspace.team.id) {
      record.method = `edge:${edge[2]}`;
      fn = edgeCalls[edge[2]];
    }
    if (!fn) return answer(res, 200, { ok: false, error: 'unknown_method' });
    record.known = true;
    // Anything but the run's invented token and cookie, or neither, is
    // what real Slack would call invalid_auth, and fails the test
    // (world.mjs).
    if (fields.token !== token || dCookie(req) !== cookie) {
      record.badToken = true;
      return answer(res, 200, { ok: false, error: 'invalid_auth' });
    }
    const broken = slack.broken?.[record.method];
    try {
      const out = await (broken || fn)(workspace, fields, record);
      answer(res, 200, out);
    } catch (e) {
      record.error = e.message;
      answer(res, 200, { ok: false, error: e.code || 'fake_slack_error', detail: e.message });
    }
  });
  server.on('tlsClientError', (e) => report('tlsError', e.message));

  server.on('upgrade', (req, socket, head) => {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    const url = new URL(req.url, `https://${host}`);
    const record = { at: Date.now(), host, verb: 'UPGRADE', path: url.pathname, method: 'socket', fields: Object.fromEntries(url.searchParams), known: host === 'wss-primary.slack.com' };
    record.badToken = record.fields.token !== token || dCookie(req) !== cookie;
    report('request', record);
    if (!record.known || record.badToken) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const conn = accept(req, socket, head);
    if (!conn) return;
    sockets.add(conn);
    report('sockets', sockets.size);
    conn.onClose(() => {
      sockets.delete(conn);
      report('sockets', sockets.size);
    });
    conn.onText((text) => {
      let frame;
      try {
        frame = JSON.parse(text);
      } catch {
        return;
      }
      report('frame', frame);
      if (frame.type === 'ping') conn.send(JSON.stringify({ type: 'pong', reply_to: frame.id }));
    });
    conn.send(JSON.stringify({ type: 'hello' }));
  });

  // Every change to the workspace goes to every open socket, as Slack
  // sends each client the events of its workspace.
  workspace.onEvent((event) => {
    if (slack.muted?.(event)) return;
    for (const conn of sockets) conn.send(JSON.stringify(event));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(443, '0.0.0.0', resolve);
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
