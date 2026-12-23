// way-in, section 1.4 of the catalogue: the way in over HTTP. Every
// request here is made by hand, as no page would make it: the cookie form
// at the app's name, the token form at localhost.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { COOKIE, NAME, OTHER_ROLE_NAME, ask, bounded, dataFile, holdStream, start, tokenOf } from './app.mjs';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const NOT_FOUND = '404 page not found\n';
const NOT_THE_PAGE = "Only the app's own page may ask this.\n";
const NOT_THE_APP_WRITING = "Only the app's own page may write.\n";
const NOT_THE_PAGE_WRITING = 'Only the thread page may write.\n';
const WRONG_HOST = 'Wrong host.\n';
const JSON_TYPE = { 'Content-Type': 'application/json' };
// What Chrome says of a document the reader opened himself.
const OPENED_BY_THE_READER = { 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' };

// An app whose requests by hand fail when their answer does not end.
const withBoundedRequests = (app) => ({ ...app, http: (request) => bounded(app.http(request), `${request.method || 'GET'} ${request.path || '/'}`) });

// served is a world whose slk gui serves: app (w.gui()), page (what the
// page's own requests carry: the cookie, same-origin, the app's Origin),
// and the two ways of asking, at the app's name and in the token form.
async function served(t) {
  const w = await world(t);
  const app = withBoundedRequests(await w.gui());
  const page = await app.pageHeaders();
  const s = { w, app, page, cookie: page.Cookie, origin: page.Origin, port: app.port, token: app.token };
  s.tokenForm = (request) => app.http({ ...request, host: 'localhost', path: `/${app.token}${request.path}` });
  // slk's place counter now, as a commit names it: an action carries it.
  s.place = async () => JSON.parse((await app.http({ path: '/commits', headers: page })).body).commits.at(-1).place;
  // The action a page posts to open a conversation, and how often Slack
  // was asked for that conversation's messages: once when slk opens it.
  s.open = async (channel) => JSON.stringify({ type: 'open-conversation', id: `open-${channel}`, place: await s.place(), team: w.workspace.team.id, channel: w.workspace.channel(channel).id });
  s.opened = (channel) => w.slack.sent('conversations.history').filter((r) => r.fields.channel === w.workspace.channel(channel).id).length;
  return s;
}

// What a Set-Cookie line holds: the value, and its attributes in order.
function cookieLine(line) {
  const [pair, ...attributes] = line.split('; ');
  return { name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), attributes: attributes.sort() };
}
const FOUR_HUNDRED_DAYS = ['HttpOnly', 'Max-Age=34560000', 'Path=/', 'SameSite=Strict', 'Secure'];

behavior('way-in/way-in-sets-cookie-and-redirects', 'GET or HEAD of /<token>/ at the app\'s name, with or without a cookie and whatever Sec-Fetch-Site says, answers 303 to / and sets __Host-t3slack with Path=/, Max-Age=34560000, HttpOnly, Secure, SameSite=Strict and no Domain, and the cookie\'s value is not the token and does not contain it', async (t) => {
  const { app, cookie, token } = await served(t);
  for (const method of ['GET', 'HEAD']) {
    for (const [what, headers] of [
      ['no cookie', {}],
      ['its cookie', { Cookie: cookie }],
      ['Sec-Fetch-Site: cross-site', { 'Sec-Fetch-Site': 'cross-site' }],
      ['Sec-Fetch-Site: same-site and its cookie', { 'Sec-Fetch-Site': 'same-site', Cookie: cookie }],
      ['Sec-Fetch-Site: none', OPENED_BY_THE_READER],
      ['Sec-Fetch-Site: same-origin', { 'Sec-Fetch-Site': 'same-origin' }],
    ]) {
      const got = await app.http({ method, path: `/${token}/`, headers });
      assert.equal(got.status, 303, `${method} of the way in with ${what}: 303`);
      assert.equal(got.headers.location, '/', `${method} of the way in with ${what}: Location is /`);
      const set = got.headers['set-cookie'] || [];
      assert.equal(set.length, 1, `${method} of the way in with ${what}: one Set-Cookie`);
      const line = cookieLine(set[0]);
      assert.equal(line.name, COOKIE, `${method} of the way in with ${what}: the cookie is named __Host-t3slack`);
      assert.deepEqual(line.attributes, FOUR_HUNDRED_DAYS, `${method} of the way in with ${what}: the cookie has Path=/, Max-Age=34560000, HttpOnly, Secure, SameSite=Strict and no Domain`);
      assert.ok(line.value && !line.value.toUpperCase().includes(token), `${method} of the way in with ${what}: the cookie's value is not the token and does not contain it`);
    }
  }
});

behavior('way-in/cookie-serves-the-app-at-root', 'with the cookie the way in set, GET / as a document the browser opened itself answers 200 with the page\'s frame under the app\'s name in any letter case and sets the cookie again for 400 days, the page\'s own reads answer as they do under the token, and its POST /action with the app\'s Origin answers 202 and slk takes that one action', async (t) => {
  const s = await served(t);
  const { w, app, cookie, port } = s;

  let frame;
  for (const name of [NAME, NAME.toUpperCase(), 'T3Slack-Agent.LocalHost']) {
    const got = await app.http({ path: '/', headers: { Host: `${name}:${port}`, Cookie: cookie, ...OPENED_BY_THE_READER } });
    assert.equal(got.status, 200, `${name}: GET / as a document the reader opened answers 200`);
    assert.match(got.body, /^<!doctype html>/, `${name}: with the page's frame`);
    const set = (got.headers['set-cookie'] || []).map(cookieLine);
    assert.deepEqual(set.map((c) => [c.name, c.value, c.attributes]), [[COOKIE, cookie.split('=')[1], FOUR_HUNDRED_DAYS]], `${name}: GET / sets the cookie again for 400 days`);
    frame = got.body;
  }

  // The page's own reads: the same answer as under the token.
  const script = /<script[^>]*\ssrc="([^"]+)"/.exec(frame)?.[1];
  assert.ok(script, 'the frame names a script');
  // The event stream does not end: its first bytes are read inside the
  // container, for two seconds. Then one is held open, as a page holds
  // it: slk feeds the parts only while a page does.
  const stream = await ask(w, port, { path: '/events', headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' }, max: 2 });
  assert.deepEqual([stream.status, stream.headers['content-type']], [200, 'text/event-stream'], 'the page\'s own GET /events answers the event stream');
  assert.match(stream.body, /^retry: 250\n\ndata: \{/);
  await holdStream(w, port, { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' } });
  await until(async () => (await app.http({ path: '/part/channel', headers: s.page })).status === 200, 'the page\'s own GET /part/channel answering 200, a page holding the stream');
  for (const path of [`/${script}`, '/themes', '/commits?since=0', '/part/channel']) {
    const own = await app.http({ path, headers: s.page });
    const under = await s.tokenForm({ path });
    assert.equal(own.status, 200, `the page's own GET ${path} answers 200`);
    assert.deepEqual([own.status, own.headers['content-type']], [under.status, under.headers['content-type']], `GET ${path} answers as under the token`);
    if (path === `/${script}` || path === '/themes') assert.equal(own.body, under.body, `GET ${path}: the same body as under the token`);
  }

  // The page's own write.
  assert.equal(s.opened('launch'), 0);
  const write = await app.http({ method: 'POST', path: '/action', headers: { ...s.page, ...JSON_TYPE }, body: await s.open('launch') });
  assert.equal(write.status, 202, 'POST /action with the app\'s Origin and a JSON body answers 202');
  await w.slack.until(() => s.opened('launch') === 1, 'slk opening #launch, the one action');
  await until(async () => (await w.cache("select channel_id from pane_state where pane_key = 'gui'"))[0]?.channel_id === w.workspace.channel('launch').id, 'slk gui\'s place being #launch');
});

behavior('way-in/no-cookie-is-not-found', 'at the app\'s name a request with no cookie, a wrong value, the token as the value, another token\'s cookie or the right value under another name, and a wrong token\'s way in, the token in lower case, a POST of the way in or a path under the way in, each answers 404 with the body a wrong token gets in the token form, no word about a cookie, and no cookie set', async (t) => {
  // Another token's cookie: the one this data folder's app gave out
  // before its token was rotated.
  const w = await world(t);
  const before = await w.gui();
  const others = (await before.pageHeaders()).Cookie;
  await before.stop();
  assert.equal((await w.slk(['gui', '--new-token'])).code, 0);
  const app = withBoundedRequests(await w.gui());
  const { Cookie: cookie } = await app.pageHeaders();
  const { token, port } = app;
  const value = cookie.slice(cookie.indexOf('=') + 1);
  assert.notEqual(cookie, others);

  const wrongToken = await app.http({ path: `/${before.token}/x`, host: 'localhost' });
  assert.deepEqual([wrongToken.status, wrongToken.body], [404, NOT_FOUND], 'a wrong token in the token form: 404');
  assert.equal((await app.http({ path: '/', headers: { Cookie: cookie, ...OPENED_BY_THE_READER } })).status, 200, 'the right cookie opens the app');

  const asPage = { 'Sec-Fetch-Site': 'same-origin', Origin: `http://${NAME}:${port}` };
  const cases = [];
  for (const [what, headers] of [
    ['no cookie', {}],
    ['a cookie with a wrong value', { Cookie: `${COOKIE}=${value.slice(0, -1)}${value.endsWith('A') ? 'B' : 'A'}` }],
    ['an empty cookie', { Cookie: `${COOKIE}=` }],
    ['the token itself as the cookie\'s value', { Cookie: `${COOKIE}=${token}` }],
    ['another token\'s cookie', { Cookie: others }],
    ['the right value under the name t3slack', { Cookie: `t3slack=${value}` }],
    ['the right value under the name __Secure-t3slack', { Cookie: `__Secure-t3slack=${value}` }],
  ]) {
    cases.push([`${what}, GET /`, { path: '/', headers: { ...headers, ...OPENED_BY_THE_READER } }]);
    cases.push([`${what}, the page's GET /themes`, { path: '/themes', headers: { ...headers, ...asPage } }]);
    cases.push([`${what}, the page's GET /events`, { path: '/events', headers: { ...headers, ...asPage } }]);
    cases.push([`${what}, the page's POST /action`, { method: 'POST', path: '/action', headers: { ...headers, ...asPage, ...JSON_TYPE }, body: '{}' }]);
  }
  for (const [who, headers] of [['no cookie', {}], ['the right cookie', { Cookie: cookie, ...asPage }]]) {
    cases.push([`a wrong token's way in, with ${who}`, { path: `/${before.token}/`, headers }]);
    cases.push([`the token in lower case as the way in, with ${who}`, { path: `/${token.toLowerCase()}/`, headers }]);
    cases.push([`a POST of the way in, with ${who}`, { method: 'POST', path: `/${token}/`, headers }]);
    cases.push([`a path under the way in, /<token>/themes, with ${who}`, { path: `/${token}/themes`, headers }]);
    cases.push([`the way in with no slash at its end, with ${who}`, { path: `/${token}`, headers }]);
  }
  for (const [what, request] of cases) {
    const got = await app.http(request);
    assert.equal(got.status, 404, `${what}: 404`);
    assert.equal(got.body, NOT_FOUND, `${what}: the body a wrong token gets in the token form`);
    assert.doesNotMatch(`${got.body}${JSON.stringify(got.headers)}`, /cookie/i, `${what}: no word about a cookie, and no cookie set`);
  }
});

behavior('way-in/only-the-pages-own-requests', 'with the valid cookie, a request at the app\'s name that says Sec-Fetch-Site same-site or cross-site or nothing, on any route, or none on anything but a GET / that is a navigation to a document, answers 403 "Only the app\'s own page may ask this." and nothing reaches slk', async (t) => {
  const s = await served(t);
  const { w, app, cookie, origin } = s;
  const open = await s.open('launch');

  const cases = [];
  for (const [what, site] of [['Sec-Fetch-Site: same-site', { 'Sec-Fetch-Site': 'same-site' }], ['Sec-Fetch-Site: cross-site', { 'Sec-Fetch-Site': 'cross-site' }], ['no Sec-Fetch-Site', {}]]) {
    for (const path of ['/', '/events', '/part/channel', '/img/1', '/page.js', '/themes', '/file/1', '/commits?since=0']) cases.push([`${what}, GET ${path}`, { path, headers: { Cookie: cookie, ...site } }]);
    cases.push([`${what}, GET / as a navigation to a document`, { path: '/', headers: { Cookie: cookie, 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', ...site } }]);
    cases.push([`${what}, POST /action with the app's Origin`, { method: 'POST', path: '/action', headers: { Cookie: cookie, Origin: origin, ...JSON_TYPE, ...site }, body: open }]);
  }
  const none = { Cookie: cookie, 'Sec-Fetch-Site': 'none' };
  cases.push(['Sec-Fetch-Site: none, GET / that the page asked for (mode cors)', { path: '/', headers: { ...none, 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' } }]);
  cases.push(['Sec-Fetch-Site: none, GET / into a frame', { path: '/', headers: { ...none, 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'iframe' } }]);
  cases.push(['Sec-Fetch-Site: none, GET / with no mode', { path: '/', headers: none }]);
  for (const path of ['/themes', '/events', '/part/channel', '/commits']) cases.push([`Sec-Fetch-Site: none, GET ${path} as a navigation to a document`, { path, headers: { Cookie: cookie, ...OPENED_BY_THE_READER } }]);
  cases.push(['Sec-Fetch-Site: none, POST / as a navigation to a document', { method: 'POST', path: '/', headers: { Cookie: cookie, Origin: origin, ...OPENED_BY_THE_READER } }]);
  cases.push(['Sec-Fetch-Site: none, POST /action with the app\'s Origin', { method: 'POST', path: '/action', headers: { ...none, 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', Origin: origin, ...JSON_TYPE }, body: open }]);

  for (const [what, request] of cases) {
    const got = await app.http(request);
    assert.deepEqual([got.status, got.body], [403, NOT_THE_PAGE], `${what}: 403 "Only the app's own page may ask this."`);
  }
  await stays(() => s.opened('launch') === 0, 'slk asked to open nothing by the refused writes', 1000);

  // The two shapes that are the page's own are served.
  assert.equal((await app.http({ path: '/', headers: { Cookie: cookie, ...OPENED_BY_THE_READER } })).status, 200, 'GET / as a navigation the reader made is served');
  assert.equal((await app.http({ method: 'POST', path: '/action', headers: { ...s.page, ...JSON_TYPE }, body: open })).status, 202, 'the same write as the page\'s own is taken');
  await w.slack.until(() => s.opened('launch') === 1, 'slk opening #launch for the page\'s own write');
});

behavior('way-in/app-write-needs-exact-origin', 'with the valid cookie and Sec-Fetch-Site same-origin, a write at the app\'s name (POST /action, /upload, /search, /jump, or a POST to a route that takes none) with no Origin or one that is not exactly http://<the app\'s name> answers 403 "Only the app\'s own page may write." and nothing reaches slk; the same write with the exact Origin passes', async (t) => {
  const s = await served(t);
  const { w, app, cookie, origin, port } = s;
  const open = await s.open('launch');
  const own = { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' };
  const writes = [
    ['POST /action', { method: 'POST', path: '/action', headers: JSON_TYPE, body: open }],
    ['POST /upload', { method: 'POST', path: '/upload?id=up-1', headers: { 'Content-Type': 'application/octet-stream' }, body: 'bytes' }],
    ['POST /search', { method: 'POST', path: '/search', headers: JSON_TYPE, body: JSON.stringify({ team: w.workspace.team.id, query: 'kiosk' }) }],
    ['POST /jump', { method: 'POST', path: '/jump?q=launch', headers: JSON_TYPE, body: '{}' }],
    ['POST /themes, a route that takes no write', { method: 'POST', path: '/themes', headers: JSON_TYPE, body: '{}' }],
  ];
  const origins = [
    ['no Origin', {}],
    ['the app\'s name with no port', { Origin: `http://${NAME}` }],
    ['the app\'s name at another port', { Origin: `http://${NAME}:${port + 1}` }],
    ['https of the app\'s name', { Origin: `https://${NAME}:${port}` }],
    ['the app\'s Origin with a slash after it', { Origin: `${origin}/` }],
    ['the app\'s Origin as the start of another host', { Origin: `${origin}.elsewhere.example` }],
    ['the app\'s name in capitals', { Origin: `http://${NAME.toUpperCase()}:${port}` }],
    ['the token form\'s Origin', { Origin: `http://localhost:${port}` }],
    ['127.0.0.1 at the port', { Origin: `http://127.0.0.1:${port}` }],
    ['the Origin null', { Origin: 'null' }],
    ['a foreign Origin', { Origin: 'http://elsewhere.example' }],
  ];
  for (const [which, write] of writes) {
    for (const [what, wrong] of origins) {
      const got = await app.http({ ...write, headers: { ...own, ...write.headers, ...wrong } });
      assert.deepEqual([got.status, got.body], [403, NOT_THE_APP_WRITING], `${which} with ${what}: 403 "Only the app's own page may write."`);
    }
  }
  await stays(() => s.opened('launch') === 0 && w.slack.requests.every((r) => !/^search\./.test(r.method || '')), 'slk and Slack asked nothing by the refused writes', 1000);

  // The same writes with the exact Origin get past the check.
  for (const [which, write] of writes) {
    const got = await app.http({ ...write, headers: { ...own, ...write.headers, Origin: origin } });
    assert.ok(got.status !== 403 && got.body !== NOT_THE_APP_WRITING, `${which} with the exact Origin passes the check (it answered ${got.status})`);
    if (which === 'POST /action') assert.equal(got.status, 202, 'POST /action with the exact Origin: 202');
  }
  await w.slack.until(() => s.opened('launch') === 1, 'slk opening #launch for the write with the exact Origin');
});

behavior('way-in/each-role-own-name-and-cookie', 'the agent role\'s app names itself t3slack-agent.localhost:<port> everywhere it says its address, and answers 403 to every request under the other role\'s name, its own way in and its own cookie included', async (t) => {
  // Not tested: an app in the user role, the other half of the entry
  // (each app refuses the other's cookie with 404, and the user role's
  // app refuses the agent role's name). A world runs slk in the agent
  // role alone: the user role's name is the one the owner's browser
  // holds a cookie for.
  const w = await world(t);
  const app = await start(w).serving();
  const token = await tokenOf(w);
  const cookie = (await app.ask({ path: `/${token}/` })).headers['set-cookie'][0].split(';')[0];
  assert.equal((await app.ask({ headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' } })).status, 200, 'under its own name the cookie opens the app');

  assert.equal(await w.read(dataFile(w, 'gui-address')), `${NAME}:7740\n`, 'gui-address names t3slack-agent.localhost');
  assert.equal((await w.slk(['gui', '--no-open'])).stderr, `slk gui runs already, at http://${NAME}:7740/. Open it with w in any slk.\n`, 'a second slk gui names t3slack-agent.localhost');

  const other = `${OTHER_ROLE_NAME}:7740`;
  for (const [what, request] of [
    ['GET / with no cookie', {}],
    ['the way in', { path: `/${token}/` }],
    ['GET / with the cookie, as a navigation', { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' } }],
    ['the page\'s GET /themes with the cookie', { path: '/themes', headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' } }],
    ['the page\'s POST /action with the cookie', { method: 'POST', path: '/action', headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin', Origin: `http://${other}`, ...JSON_TYPE }, body: '{}' }],
  ]) {
    const got = await app.ask({ ...request, host: other });
    assert.deepEqual([got.status, got.body], [403, WRONG_HOST], `under the other role's name, ${what}: 403`);
  }
  const end = await app.signal('INT');
  assert.equal(end.stdout, `slk gui: T3Slack is at http://${NAME}:7740/ (open it with w in any slk). Ctrl+C stops it.\n`, 'stdout names t3slack-agent.localhost');
});

behavior('way-in/wrong-host-refused', 'any request, a read or a write, on any route, the right token and the right cookie included, whose Host is neither the token form\'s name nor this app\'s name answers 403 "Wrong host." and nothing reaches slk, and so does a request under the app\'s name to a terminal slk\'s own page', async (t) => {
  const s = await served(t);
  const { w, app, cookie, origin, port, token } = s;
  const open = await s.open('launch');
  const container = (await w.exec(['hostname'])).stdout.trim();
  const hosts = [
    ['127.0.0.1:<port>', `127.0.0.1:${port}`],
    ['the app\'s name at another port', `${NAME}:${port + 1}`],
    ['localhost at another port', `localhost:${port + 1}`],
    ['the app\'s name with no port', NAME],
    ['localhost with no port', 'localhost'],
    ['a foreign name at the port', `elsewhere.example:${port}`],
    ['a foreign name that starts as the app\'s', `${NAME}.elsewhere.example:${port}`],
    ['the other role\'s name', `${OTHER_ROLE_NAME}:${port}`],
    ['the container\'s own name', `${container}:${port}`],
    ['[::1]:<port>', `[::1]:${port}`],
  ];
  for (const [what, host] of hosts) {
    const from = `http://${host}`;
    for (const [which, request] of [
      ['GET of the way in', { path: `/${token}/` }],
      ['GET /<token>/themes', { path: `/${token}/themes` }],
      ['GET /<token>/events', { path: `/${token}/events` }],
      ['POST /<token>/action from its own Origin', { method: 'POST', path: `/${token}/action`, headers: { Origin: from, ...JSON_TYPE }, body: open }],
      ['POST /<token>/action from the page\'s Origin', { method: 'POST', path: `/${token}/action`, headers: { Origin: `http://localhost:${port}`, ...JSON_TYPE }, body: open }],
      ['GET / with the cookie, as a navigation', { path: '/', headers: { Cookie: cookie, ...OPENED_BY_THE_READER } }],
      ['the page\'s GET /themes with the cookie', { path: '/themes', headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' } }],
      ['the page\'s POST /action with the cookie', { method: 'POST', path: '/action', headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin', Origin: origin, ...JSON_TYPE }, body: open }],
      ['POST /<token>/upload', { method: 'POST', path: `/${token}/upload?id=up-1`, headers: { Origin: from, 'Content-Type': 'application/octet-stream' }, body: 'bytes' }],
      ['POST /<token>/search', { method: 'POST', path: `/${token}/search`, headers: { Origin: from, ...JSON_TYPE }, body: '{}' }],
    ]) {
      const got = await app.http({ ...request, headers: { Host: host, ...request.headers } });
      assert.deepEqual([got.status, got.body], [403, WRONG_HOST], `Host ${what}, ${which}: 403 "Wrong host."`);
    }
  }
  await stays(() => s.opened('launch') === 0, 'slk asked to open nothing by the refused writes', 1000);
  assert.equal((await s.tokenForm({ path: '/' })).status, 200, 'the token form\'s name is served');

  // A terminal slk's own page, at the same port once slk gui is gone.
  await app.stop();
  const tui = await w.terminal({ page: true });
  await tui.until((screen) => screen.includes('Connected'), '"Connected" in the terminal');
  const own = new URL((await tui.openPage()).wayIn);
  assert.equal((await w.page.http({ path: own.pathname, host: 'localhost' })).status, 200, 'the terminal\'s page answers at its own address');
  for (const path of ['/', own.pathname, `/${token}/`]) {
    const got = await bounded(w.page.http({ path, host: NAME, headers: { Cookie: cookie, ...OPENED_BY_THE_READER } }));
    assert.deepEqual([got.status, got.body], [403, WRONG_HOST], `a request under the app's name to a terminal slk's own page: 403 "Wrong host."`);
  }
});

behavior('way-in/token-form-needs-the-token', 'a request with Host localhost:<port> for a path without the token, with a wrong token, with one character of it changed or with it in lower case, as a read or a write, or for the short paths with the valid cookie, answers 404 with nothing of the page and no action reaches slk; the right token answers the page', async (t) => {
  const s = await served(t);
  const { w, app, cookie, origin, port, token } = s;
  const open = await s.open('launch');
  const changed = `${token.slice(0, 12)}${token[12] === 'A' ? 'B' : 'A'}${token.slice(13)}`;
  const local = `http://localhost:${port}`;
  const cases = [];
  for (const [what, prefix] of [
    ['a path without the token', ''],
    ['a wrong token', '/ABCDEFGHIJKLMNOPQRSTUVWX23'],
    ['one character of the token changed', `/${changed}`],
    ['the token in lower case', `/${token.toLowerCase()}`],
    ['the token after another folder', `/x/${token}`],
  ]) {
    for (const path of ['/', '/themes', '/events', '/page.js', '/part/channel', '/commits']) cases.push([`${what}, GET ${prefix}${path}`, { path: `${prefix}${path}` }]);
    cases.push([`${what}, POST ${prefix}/action from the page's Origin`, { method: 'POST', path: `${prefix}/action`, headers: { Origin: local, ...JSON_TYPE }, body: open }]);
  }
  for (const path of ['/', '/events', '/page.js', '/themes']) {
    cases.push([`the short path ${path} with the valid cookie, as the page's own`, { path, headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' } }]);
    cases.push([`the short path ${path} with the valid cookie, as a navigation`, { path, headers: { Cookie: cookie, ...OPENED_BY_THE_READER } }]);
  }
  cases.push(['the short path /action with the valid cookie and the app\'s Origin', { method: 'POST', path: '/action', headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin', Origin: origin, ...JSON_TYPE }, body: open }]);
  for (const [what, request] of cases) {
    const got = await app.http({ ...request, host: 'localhost' });
    assert.deepEqual([got.status, got.body], [404, NOT_FOUND], `Host localhost:<port>, ${what}: 404 and nothing of the page`);
  }
  await stays(() => s.opened('launch') === 0, 'slk asked to open nothing by the refused writes', 1000);

  const page = await s.tokenForm({ path: '/' });
  assert.equal(page.status, 200, 'the right token answers the page');
  assert.match(page.body, /^<!doctype html>/);
  assert.equal((await s.tokenForm({ method: 'POST', path: '/action', headers: { Origin: local, ...JSON_TYPE }, body: open })).status, 202, 'and takes the page\'s write');
  await w.slack.until(() => s.opened('launch') === 1, 'slk opening #launch for the write under the right token');
});

behavior('way-in/token-form-write-from-the-page-only', 'a write in the token form (POST to action, upload, search or jump) whose Origin is not exactly http://<the page\'s address>, or with no Origin and a Sec-Fetch-Site that is not same-origin, answers 403 "Only the thread page may write."; a body type another page can send without asking first answers 415; OPTIONS answers 405; nothing reaches slk or Slack; the page\'s Origin, or no Origin with Sec-Fetch-Site same-origin, passes', async (t) => {
  const s = await served(t);
  const { w, port } = s;
  const open = await s.open('launch');
  const local = `http://localhost:${port}`;
  const writes = [
    ['action', { path: '/action', headers: JSON_TYPE, body: open }],
    ['upload', { path: '/upload?id=up-1', headers: { 'Content-Type': 'application/octet-stream' }, body: 'bytes' }],
    ['search', { path: '/search', headers: JSON_TYPE, body: JSON.stringify({ team: w.workspace.team.id, query: 'kiosk' }) }],
    ['jump', { path: '/jump?q=launch', headers: JSON_TYPE, body: '{}' }],
  ];
  const post = (write, headers) => s.tokenForm({ method: 'POST', path: write.path, body: write.body, headers: { ...write.headers, ...headers } });
  for (const [which, write] of writes) {
    for (const [what, from] of [
      ['a foreign Origin', { Origin: 'http://elsewhere.example' }],
      ['the Origin of another port', { Origin: `http://localhost:${port + 1}` }],
      ['the Origin 127.0.0.1 at the same port', { Origin: `http://127.0.0.1:${port}` }],
      ['the Origin https of the same host', { Origin: `https://localhost:${port}` }],
      ['the Origin null', { Origin: 'null' }],
      ['the app\'s name as the Origin', { Origin: `http://${NAME}:${port}` }],
      ['the page\'s Origin with a slash after it', { Origin: `${local}/` }],
      ['no Origin and no Sec-Fetch-Site', {}],
      ['no Origin and Sec-Fetch-Site same-site', { 'Sec-Fetch-Site': 'same-site' }],
      ['no Origin and Sec-Fetch-Site cross-site', { 'Sec-Fetch-Site': 'cross-site' }],
      ['no Origin and Sec-Fetch-Site none', { 'Sec-Fetch-Site': 'none' }],
      ['a foreign Origin and Sec-Fetch-Site same-origin', { Origin: 'http://elsewhere.example', 'Sec-Fetch-Site': 'same-origin' }],
    ]) {
      const got = await post(write, from);
      assert.deepEqual([got.status, got.body], [403, NOT_THE_PAGE_WRITING], `POST ${which} with ${what}: 403 "Only the thread page may write."`);
    }
    for (const [what, type] of [
      ['a form', { 'Content-Type': 'application/x-www-form-urlencoded' }],
      ['multipart/form-data', { 'Content-Type': 'multipart/form-data; boundary=x' }],
      ['text/plain', { 'Content-Type': 'text/plain' }],
      ['no body type', { 'Content-Type': '' }],
    ]) {
      const got = await post(write, { Origin: local, ...type });
      assert.equal(got.status, 415, `POST ${which} from the page's Origin with ${what}: 415`);
    }
    const asking = await s.tokenForm({ method: 'OPTIONS', path: write.path, headers: { Origin: 'http://elsewhere.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
    assert.equal(asking.status, 405, `OPTIONS of ${which}: 405`);
    assert.equal(asking.headers['access-control-allow-origin'], undefined, `OPTIONS of ${which}: no leave given`);
  }
  await stays(() => s.opened('launch') === 0 && w.slack.requests.every((r) => !/^search\./.test(r.method || '')), 'slk and Slack asked nothing by the refused writes', 1000);

  // The two shapes that are the page's own.
  assert.equal((await post(writes[0][1], { 'Sec-Fetch-Site': 'same-origin' })).status, 202, 'POST action with no Origin and Sec-Fetch-Site same-origin passes');
  await w.slack.until(() => s.opened('launch') === 1, 'slk opening #launch for the page\'s write');
  assert.equal((await post({ path: '/action', headers: JSON_TYPE, body: await s.open('general') }, { Origin: local })).status, 202, 'POST action with the page\'s Origin passes');
  await until(async () => (await w.cache("select channel_id from pane_state where pane_key = 'gui'"))[0]?.channel_id === w.workspace.channel('general').id, 'slk back in #general for the write with the page\'s Origin');
});

// A picture someone posts: a file as Slack's JSON names it, and the bytes
// Slack's file host answers its thumbnail with (one grey pixel, a PNG).
const PICTURE = {
  id: 'F0FLOORPLAN',
  name: 'floor-plan.png',
  title: 'floor-plan.png',
  mimetype: 'image/png',
  filetype: 'png',
  pretty_type: 'PNG',
  mode: 'hosted',
  size: 69,
  original_w: 1,
  original_h: 1,
  url_private: 'https://files.slack.com/files-pri/T0KIOSK-F0FLOORPLAN/floor-plan.png',
  url_private_download: 'https://files.slack.com/files-pri/T0KIOSK-F0FLOORPLAN/download/floor-plan.png',
  thumb_360: 'https://files.slack.com/files-tmb/T0KIOSK-F0FLOORPLAN-0a1b2c3d4e/floor-plan_360.png',
  thumb_360_w: 1,
  thumb_360_h: 1,
};
const PICTURE_BYTES = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mOor68HAAL+AX6E2KOJAAAAAElFTkSuQmCC';

behavior('way-in/every-response-headers', 'every response, in either form, served or refused (200, 303, 403, 404), carries the Content-Security-Policy, X-Frame-Options: DENY, Cross-Origin-Resource-Policy: same-origin, Referrer-Policy: no-referrer and X-Content-Type-Options: nosniff, and Cache-Control: no-store, except a served picture (GET /img/<id>), which says private, max-age=86400', async (t) => {
  const s = await served(t);
  const { w, app, cookie, origin, port, token } = s;
  const local = { host: 'localhost' };
  const own = { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' };
  // A page holds the event stream, so that slk feeds the page's parts.
  await holdStream(w, port, { headers: own });
  await until(async () => (await app.http({ path: '/part/channel', headers: own })).status === 200, 'a part of the page being served, a page holding the stream');
  // A picture posted in the open channel: the channel's part names where
  // the page gets it, img/<id>.
  await w.slack.answer('files.slack.com', () => w.slack.http(200, { 'Content-Type': 'image/png' }, Buffer.from(PICTURE_BYTES, 'base64')));
  await w.workspace.post('general', { from: 'ben', text: 'The floor plan, as built.', slack: { files: [PICTURE] } });
  const picture = await until(async () => {
    const images = (await app.http({ path: '/part/channel', headers: own })).body.match(/<img\b[^>]*>/g) || [];
    return images.find((image) => image.includes(`alt="${PICTURE.name}"`))?.match(/\bsrc="(img\/[^"]+)"/)?.[1];
  }, 'the posted picture in the channel\'s part, with the address the page gets it at');
  const PRIVATE_FOR_A_DAY = 'private, max-age=86400';  const responses = [
    [200, 'the page under the token', { ...local, path: `/${token}/` }],
    [200, 'a script under the token', { ...local, path: `/${token}/page.js` }],
    [200, 'a stylesheet under the token', { ...local, path: `/${token}/page.css` }],
    [200, 'the themes under the token', { ...local, path: `/${token}/themes` }],
    [200, 'the commits under the token', { ...local, path: `/${token}/commits` }],
    [200, 'a part under the token', { ...local, path: `/${token}/part/channel` }],
    [200, 'a picture the page shows, under the token', { ...local, path: `/${token}/${picture}` }, PRIVATE_FOR_A_DAY],
    [404, 'a part the page has none of, under the token', { ...local, path: `/${token}/part/none-such` }],
    [404, 'a picture the page does not show, under the token', { ...local, path: `/${token}/img/1` }],
    [404, 'a wrong token', { ...local, path: '/ABCDEFGHIJKLMNOPQRSTUVWX23/' }],
    [403, 'a write from another Origin under the token', { ...local, method: 'POST', path: `/${token}/action`, headers: { Origin: 'http://elsewhere.example', ...JSON_TYPE }, body: '{}' }],
    [415, 'a form posted under the token', { ...local, method: 'POST', path: `/${token}/action`, headers: { Origin: `http://localhost:${port}`, 'Content-Type': 'text/plain' }, body: '{}' }],
    [400, 'a write slk cannot read, under the token', { ...local, method: 'POST', path: `/${token}/action`, headers: { Origin: `http://localhost:${port}`, ...JSON_TYPE }, body: '{' }],
    [405, 'OPTIONS under the token', { ...local, method: 'OPTIONS', path: `/${token}/action` }],
    [303, 'the way in', { path: `/${token}/` }],
    [303, 'HEAD of the way in', { method: 'HEAD', path: `/${token}/` }],
    [200, 'the page at the app\'s name', { path: '/', headers: { Cookie: cookie, ...OPENED_BY_THE_READER } }],
    [200, 'a script at the app\'s name', { path: '/page.js', headers: own }],
    [200, 'the commits at the app\'s name', { path: '/commits', headers: own }],
    [200, 'a picture the page shows, at the app\'s name', { path: `/${picture}`, headers: own }, PRIVATE_FOR_A_DAY],
    [404, 'the app\'s name with no cookie', { path: '/' }],
    [404, 'a part the page has none of, at the app\'s name', { path: '/part/none-such', headers: own }],
    [403, 'a request that is not the page\'s own', { path: '/themes', headers: { Cookie: cookie, 'Sec-Fetch-Site': 'cross-site' } }],
    [403, 'a write with no Origin at the app\'s name', { method: 'POST', path: '/action', headers: { ...own, ...JSON_TYPE }, body: '{}' }],
    [400, 'a write slk does not know, at the app\'s name', { method: 'POST', path: '/action', headers: { ...own, Origin: origin, ...JSON_TYPE }, body: '{"type":"none-such","id":"x"}' }],
    [403, 'a wrong host', { path: `/${token}/`, headers: { Host: `127.0.0.1:${port}` } }],
    [403, 'a wrong host with nothing right about it', { path: '/', headers: { Host: 'elsewhere.example' } }],
  ];
  for (const [status, what, request, cache = 'no-store'] of responses) {
    const got = await app.http(request);
    assert.equal(got.status, status, `${what}: ${status}`);
    const h = got.headers;
    if (cache === PRIVATE_FOR_A_DAY) assert.equal(h['content-type'], 'image/png', `${what}: the picture's bytes, as image/png`);
    assert.equal(h['content-security-policy'], CSP, `${what} (${status}): the Content-Security-Policy`);
    assert.equal(h['x-frame-options'], 'DENY', `${what} (${status}): X-Frame-Options: DENY`);
    assert.equal(h['cross-origin-resource-policy'], 'same-origin', `${what} (${status}): Cross-Origin-Resource-Policy: same-origin`);
    assert.equal(h['referrer-policy'], 'no-referrer', `${what} (${status}): Referrer-Policy: no-referrer`);
    assert.equal(h['x-content-type-options'], 'nosniff', `${what} (${status}): X-Content-Type-Options: nosniff`);
    assert.equal(h['cache-control'], cache, `${what} (${status}): Cache-Control: ${cache}`);
  }
});

behavior('way-in/page-comes-back-by-itself', 'the event stream\'s first line is "retry: 250", in either form, and when slk gui answers again at the same address with the same token the cookie a page holds still opens the stream and slk\'s snapshot', async (t) => {
  // Not tested: the page's half, that with no act of the reader the
  // notice goes and the page shows what slk shows now. It needs Chrome.
  const s = await served(t);
  const { w, app, cookie, port, token } = s;
  const own = { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' };
  const streams = [
    ['at the short address', { path: '/events', headers: own }],
    ['under the token', { path: `/${token}/events`, host: `localhost:${port}` }],
  ];
  // A stream does not end: its first bytes are read inside the container,
  // for two seconds.
  const first = async (when) => {
    for (const [where, request] of streams) {
      const stream = await ask(w, port, { ...request, max: 2 });
      assert.deepEqual([stream.status, stream.headers['content-type']], [200, 'text/event-stream'], `${when}, the event stream ${where} is served`);
      assert.equal(stream.body.split('\n')[0], 'retry: 250', `${when}, the event stream's first line ${where} is "retry: 250"`);
    }
  };
  await first('at the first start');

  await app.stop('KILL');
  await until(async () => (await ask(w, port)).refused, 'slk gui gone');
  const again = await w.gui();
  assert.deepEqual([again.port, again.token], [port, token], 'slk gui answers again at the same address with the same token');
  await first('after slk gui came back');
  const snapshot = await again.http({ path: '/commits', headers: own });
  assert.equal(snapshot.status, 200, 'after slk gui came back, the cookie the page holds opens slk\'s snapshot');
  assert.equal(JSON.parse(snapshot.body).snapshot, true);
});
