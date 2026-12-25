// T3Slack at its own host name (internal/gui/apphost.go), in headless
// Chrome against lib.mjs's stub, which serves the app's host by the same
// rules: the way in (http://t3slack.localhost:<port>/<token>/) lands on
// /, with the token gone from the address and the tab's history and a
// host-only, HttpOnly, Secure, SameSite=Strict cookie that is not the
// token; the page works at / (its parts, a key's request, slk quitting
// and coming back, the Claude Code panel's box and Continue, a copy
// reaching the clipboard); the token is nowhere in the page or its requests there;
// and a page of another local origin,
// of the same site (t3slack.localhost at another port) or not
// (other.localhost), gets nothing with an <img>, a <script>, a fetch with
// or without credentials, an EventSource or a form POST. Every name is
// invented. It is the one check whose Chrome resolves those two names
// (browser's loopbackNames), and it holds that they resolve to nothing at
// the port of a person's own app.
//
// The rules it meets are the stub's JavaScript copy of the server's: this
// check proves what Chrome sends, stores and refuses to the page. The Go
// server's own rules are proved by internal/gui/apphost_test.go.
//
//   node tools/pagetest/shortaddress.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { APP_COOKIE, APP_PORT, lookOf, stub, browser, check, done, sleep, esc, fixture, clipboardOf } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (n) => read('session', 'following', `${n}.html`);
const outcomes = [];
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box', 'channel'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx('pinned'),
  'thread-state': () => fx('thread-state'),
  session: () => fx('session'),
  outcomes: () => '<div>' + outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
};
const APP = 't3slack.localhost';
const TOKEN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const slkLike = () => stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  appHost: APP,
  action(b, res) {
    res.statusCode = 202;
    res.end();
    outcomes.push([b.id, 'done']);
  },
});
const s = await slkLike();
const port = Number(new URL(s.url).port);

const page = await browser({ width: 1600, height: 900, loopbackNames: ['t3slack.localhost', 'other.localhost'] });
await page.cdp('Network.enable');
await page.open(s.wayIn);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};

// ---------- the way in ----------
check('the way in lands on the app\'s / at its host name', (await js('location.href')) === s.appUrl, await js('location.href'));
const entries = (await page.cdp('Page.getNavigationHistory')).entries.map((e) => e.url);
check('the tab\'s history holds / and not the token URL', entries.includes(s.appUrl) && !entries.some((u) => u.includes(TOKEN)), entries);
const cookies = (await page.cdp('Network.getCookies', { urls: [s.appUrl] })).cookies;
const c = cookies.find((x) => x.name === APP_COOKIE);
check('Chrome keeps the cookie: host-only, path /, HttpOnly, Secure, SameSite Strict, about 400 days, not the token',
  !!c && c.domain === APP && c.path === '/' && c.httpOnly && c.secure && c.sameSite === 'Strict' && !c.value.includes(TOKEN) && c.expires * 1000 - Date.now() > 399 * 86400e3,
  c && { ...c, value: c.value === TOKEN ? '<token>' : '<not the token>' });
check('the page cannot read the cookie', (await js('document.cookie')) === '', await js('document.cookie'));
check('the page runs in a secure context', await js('isSecureContext'));

// ---------- the page works at / ----------
check('the page shows the pinned thread at /', await until(() => js(`!!document.querySelector('#thread > .msgs article') && !!document.querySelector('#pinned .pn-row')`)));
await page.asReader('slk.pinned?.view?.("thread"), true');
await sleep(200);
await page.asReader("(slk.pinnedList?.leave?.(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
await sleep(200);
await page.endHold();
const before = s.posts.length;
if (look === 't3') {
  await page.key('e'); // Settle the open pinned thread
  check('e at / sends slk its request', await until(async () => s.posts.slice(before).some((p) => p.type === 'settle-thread'), 2000), s.posts.slice(before).map((p) => p.type));
  const sent = s.appSeen.filter((r) => r.method === 'POST' && r.url.endsWith('action')).at(-1);
  check('it went to the app\'s host, same-origin, with the app\'s exact Origin and the cookie', !!sent && sent.site === 'same-origin' && sent.origin === `http://${APP}:${port}` && sent.cookie && sent.status === 200, sent);
}
const token = await js(`(() => {
  const t = ${JSON.stringify(TOKEN)};
  return { dom: document.documentElement.outerHTML.includes(t), url: location.href.includes(t), referrer: document.referrer.includes(t),
    requests: performance.getEntriesByType('resource').filter((e) => e.name.includes(t)).map((e) => e.name.replace(t, '<token>')) };
})()`);
check('at /, the token is nowhere in the page, its address, its referrer or its requests', !token.dom && !token.url && !token.referrer && !token.requests.length, token);
check('every request of the page at / went to the app\'s host as the page\'s own', s.appSeen.filter((r) => r.url !== `/${TOKEN}/`).every((r) => r.status === 200 && r.cookie), s.appSeen.filter((r) => r.status !== 200 && r.url !== `/${TOKEN}/`));

// The Claude Code panel's box at /.
if (look === 't3') {
  await page.asReader('(slk.session?.enter?.() ?? true)');
  await sleep(200);
  const box = await js(`!!document.getElementById('session-box')?.getClientRects().length`);
  check('the Claude Code panel shows beside the thread at /', box);
  await page.asReader("(document.getElementById('session-box').focus(), true)");
  await page.type('look at the logs');
  await sleep(700);
  const n = s.posts.length;
  await page.key('Enter');
  check('Enter in the panel\'s box at / sends the session its prompt', await until(async () => s.posts.slice(n).some((p) => p.type === 'send-to-session' && p.text === 'look at the logs'), 2000), s.posts.slice(n));
  // A session that stopped by itself, with Continue on its card, at /.
  parts.session = () => read('session', 'crashed-continues', 'session.html');
  s.push('session');
  check('the stopped card with Continue shows at /', await until(() => js(`!!document.querySelector('#session [data-action="continue-session"]')`)));
  await page.endHold(); // the card changed under his place in the panel
  // Continue names the options row it showed, so the row, drawn again
  // with the card, must have held still too.
  await until(() => js("[...document.querySelectorAll('#session .sp-opt')].every((o) => slk.keyStill(o, performance.now()))"));
  const m = s.posts.length;
  await page.click('#session [data-action="continue-session"]');
  check('a click on Continue at / sends continue-session', await until(async () => s.posts.slice(m).some((p) => p.type === 'continue-session'), 2000), s.posts.slice(m));
  const cont = s.appSeen.filter((r) => r.method === 'POST' && r.url.endsWith('action')).at(-1);
  check('Continue went to the app\'s host as the page\'s own', !!cont && cont.site === 'same-origin' && cont.origin === `http://${APP}:${port}` && cont.cookie && cont.status === 200, cont);
}

// A copy at / reaches the clipboard (copy.js): the app's host is a secure
// context, where Chrome gives the page the Clipboard API.
await page.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
const { read: clip, mark } = clipboardOf(page);
check('(the clipboard is marked before the copy at /)', (await mark('before the copy at /')) === 'ok');
await page.asReader("(window.__copied = slk.copy('copied at the short address'), true)");
const copiedWhy = await js('window.__copied');
const onClip = await clip();
check('a copy at / reaches the clipboard', copiedWhy === '' && onClip === 'copied at the short address', { why: copiedWhy, clipboard: onClip });

// slk quits and comes back, at the same address: the notice shows and goes.
const notice = () => js(`(() => { const n = document.getElementById('stream-down'); return !!n && !n.hidden && !!n.getClientRects().length; })()`);
const server = [...s.streams][0]?.socket?.server;
for (const r of s.streams) r.socket.destroy();
server.close();
server.closeAllConnections?.();
check('slk gone: the notice shows at /', await until(notice, 3000));
const s2 = await slkLike();
const piped = [];
const back = net.createServer((conn) => {
  const up = net.connect(Number(new URL(s2.url).port), '127.0.0.1');
  piped.push(conn, up);
  conn.pipe(up).pipe(conn);
  conn.on('error', () => up.destroy());
  up.on('error', () => conn.destroy());
});
await new Promise((r) => setTimeout(r, 100));
await new Promise((r) => back.listen(port, '127.0.0.1', r));
check('slk back at the same address: the notice goes, the cookie still opens the page', await until(async () => !(await notice()), 5000));
check('slk back: the page shows the thread again', await until(() => js(`!!document.querySelector('#thread > .msgs article')`), 3000));

check('no script errors at /', !page.scriptErrors().length, page.scriptErrors());

// ---------- another local page gets nothing ----------
// It runs as a page of the same site (t3slack.localhost at another port,
// which the browser sends the cookie from) and of another site
// (other.localhost), and reports what it could read.
const attempts = (app) => `(async () => {
  const out = {};
  const loaded = (el) => new Promise((r) => { el.onload = () => r('loaded'); el.onerror = () => r('error'); setTimeout(() => r('timeout'), 1500); });
  const img = new Image(); img.src = '${app}img/x'; out.img = await loaded(img);
  const sc = document.createElement('script'); sc.src = '${app}page.js'; document.body.append(sc); out.script = await loaded(sc);
  for (const [k, init] of [['fetchWithCookie', { credentials: 'include' }], ['fetchWithout', { credentials: 'omit' }], ['fetchNoCors', { credentials: 'include', mode: 'no-cors' }]]) {
    try { const r = await fetch('${app}themes', init); out[k] = r.type === 'opaque' ? 'opaque' : r.status + ':' + (await r.text()).slice(0, 40); } catch (e) { out[k] = 'blocked'; }
  }
  try { const r = await fetch('${app}action', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'text/plain' }, body: '{"type":"reply","id":"x","text":"from another page"}' }); out.post = r.status; } catch (e) { out.post = 'blocked'; }
  out.events = await new Promise((r) => { const es = new EventSource('${app}events', { withCredentials: true }); es.onopen = () => { es.close(); r('open'); }; es.onerror = () => { es.close(); r('error'); }; setTimeout(() => { es.close(); r('timeout'); }, 1500); });
  const f = document.createElement('iframe'); f.name = 'sink'; document.body.append(f);
  const form = document.createElement('form'); form.method = 'POST'; form.action = '${app}action'; form.target = 'sink';
  const i = document.createElement('input'); i.name = 'type'; i.value = 'reply'; form.append(i); document.body.append(form); form.submit();
  await new Promise((r) => setTimeout(r, 800));
  return out;
})()`;
const hostile = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html');
  res.end('<p>another page</p>');
});
await new Promise((r) => hostile.listen(0, '127.0.0.1', r));
const hp = hostile.address().port;
for (const origin of [`http://${APP}:${hp}`, `http://other.localhost:${hp}`]) {
  const seenFrom = s2.appSeen.length;
  const postsFrom = s2.posts.length;
  await page.open(`${origin}/`);
  const got = await js(attempts(s.appUrl));
  // The app's page, going away as the tab opens origin, may still post
  // (pagehide's keepalive writes): its own request, which no other page
  // can send (same-origin, with the app's Origin), so not one of these.
  const asks = s2.appSeen.slice(seenFrom).filter((r) => !(r.site === 'same-origin' && r.origin === `http://${APP}:${port}`));
  check(`${origin}: no request was served`, asks.length > 0 && asks.every((r) => r.status !== 200 && r.status !== 303), asks);
  if (origin.startsWith(`http://${APP}:`)) {
    // The case the Sec-Fetch-Site rule exists for: the browser sent the
    // cookie from the other port, and said same-site.
    check(`${origin}: its requests carried the cookie and said same-site, and were refused`, asks.some((r) => r.cookie && r.site === 'same-site' && r.status === 403), asks);
  }
  check(`${origin}: nothing reached slk`, s2.posts.length === postsFrom, s2.posts.slice(postsFrom));
  check(`${origin}: the page read nothing and loaded nothing`, got.img !== 'loaded' && got.script !== 'loaded' && got.events !== 'open' && !/^200/.test(got.fetchWithCookie) && !/^200/.test(got.fetchWithout) && got.post !== 200, got);
  console.log('OBS', origin, JSON.stringify(got), JSON.stringify(asks.map((r) => `${r.method} ${r.url} site=${r.site} cookie=${r.cookie} -> ${r.status}`)));
}

// ---------- a person's own app is out of reach ----------
// This check's Chrome resolves the app's name, which is the name of the
// app a person runs signed in to his Slack: at that app's port the name
// resolves to nothing, so no request leaves Chrome.
for (const host of [APP, 'other.localhost', '127.0.0.1']) {
  const went = await page.cdp('Page.navigate', { url: `http://${host}:${APP_PORT}/` });
  check(`http://${host}:${APP_PORT}/ does not resolve: a person's own app is out of this Chrome's reach`, went.errorText === 'net::ERR_NAME_NOT_RESOLVED', went.errorText || 'it loaded');
}
hostile.close();
back.close();
for (const x of piped) x.destroy();
done();
