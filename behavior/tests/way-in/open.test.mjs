// way-in: how the app's way in reaches the reader's browser (the end of
// section 1.1 of the catalogue), the w key in a terminal slk (1.6), and a
// pane's own page (the last entry of 1.4).
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { NAME, ask, dataFile, holdStream, locked, squat, start, stat, tokenOf } from './app.mjs';

const OWN_PAGE = /^http:\/\/localhost:(\d+)\/([A-Z2-7]{26})\/$/;
const connected = (tui) => tui.until((screen) => screen.includes('● Connected'), '"Connected" in the terminal slk');

// A spool folder, as a launch gives slk in a container: a link to open is
// written there as a file. links() answers the files in it, by name.
async function spoolFolder(w) {
  const folder = `${w.paths.work}/spool`;
  await w.exec(['mkdir', '-p', folder]);
  return { folder, links: async () => (await w.exec(['ls', folder])).stdout.split('\n').filter(Boolean) };
}

// The address a recorder standing for BROWSER was called with, call n
// (from 1), once it has been called that often.
async function openedWith(browser, n, what) {
  const calls = await until(async () => {
    const all = await browser.calls();
    return all.length >= n && all;
  }, what);
  assert.equal(calls.length, n, `BROWSER was run ${calls.length} times, not ${n}`);
  assert.equal(calls[n - 1].length, 1, 'BROWSER is run with the address as its one argument');
  return calls[n - 1][0];
}

// The ports something listens at in slk's container.
async function listening(w) {
  const out = (await w.exec(['sh', '-c', 'cat /proc/net/tcp /proc/net/tcp6'])).stdout;
  return out.split('\n').map((line) => line.trim().split(/\s+/)).filter((f) => f[3] === '0A').map((f) => parseInt(f[1].split(':').at(-1), 16)).sort((a, b) => a - b);
}

behavior('way-in/opens-browser-at-start', 'started without --no-open in a container, slk gui hands the way in to the reader\'s browser once as the page starts to serve: one new file in the spool folder whose name starts with url-, mode 0600, holding the way in and a newline; with --no-open no such file is written', async (t) => {
  // Not tested: on a Mac the way in goes to osascript on stdin. slk runs
  // in a Linux container here.
  const w = await world(t);
  const spool = await spoolFolder(w);

  const quiet = await start(w, { args: ['--no-open'], env: { SLK_SPOOL_DIR: spool.folder } }).serving();
  await stays(async () => (await spool.links()).length === 0, 'the spool folder empty, slk gui serving with --no-open', 1500);
  await quiet.signal('INT');

  const app = await start(w, { args: [], env: { SLK_SPOOL_DIR: spool.folder } }).serving();
  const links = await until(async () => {
    const all = await spool.links();
    return all.length && all;
  }, 'the way in handed to the browser, as a file in the spool folder');
  assert.equal(links.length, 1, 'one new file in the spool folder');
  assert.match(links[0], /^url-/, 'whose name starts with url-');
  assert.equal(await stat(w, `${spool.folder}/${links[0]}`), '600 regular file', 'at mode 0600');
  assert.equal(await w.read(`${spool.folder}/${links[0]}`), `http://${app.host}/${await tokenOf(w)}/\n`, 'holding the way in and a newline');
  await stays(async () => (await spool.links()).length === 1, 'one file in the spool folder: the way in is handed over once', 1500);
});

behavior('way-in/no-opener-does-not-open', 'with no spool, on a system that is not a Mac, and BROWSER naming a command, the app\'s way in is not opened: neither slk gui at its start nor w in a terminal slk runs BROWSER or anything else with it, and slk gui keeps serving', async (t) => {
  const w = await world(t);
  // BROWSER, and the other programs a system opens a link with, first on
  // the PATH: each writes down what it is run with.
  const browser = await w.recorder('browser');
  const others = [];
  for (const name of ['xdg-open', 'open', 'osascript', 'sensible-browser', 'x-www-browser', 'wslview']) others.push(await w.recorder(name));
  const env = { BROWSER: browser.path, PATH: `${w.paths.work}/bin:/usr/local/bin:/usr/bin:/bin` };
  const runs = async () => (await Promise.all([browser, ...others].map((p) => p.calls()))).flat().map((call) => call.join(' '));

  const app = await start(w, { args: [], env }).serving();
  const token = await tokenOf(w);
  const withTheWayIn = async () => (await runs()).filter((run) => run.includes(token) || run.includes(NAME));
  await stays(async () => (await withTheWayIn()).length === 0, 'no program run with the way in, at slk gui\'s start', 1500);
  assert.equal((await app.ask({ path: `/${token}/` })).status, 303, 'slk gui keeps serving');

  const tui = await w.terminal({ env });
  await connected(tui);
  await tui.keys('w');
  // The terminal slk opens its own page instead: once BROWSER has been
  // run with that, the key was taken.
  assert.match(await openedWith(browser, 1, 'the w key taken: BROWSER run with the terminal slk\'s own page'), OWN_PAGE);
  assert.deepEqual(await withTheWayIn(), [], 'w in a terminal slk: no program is run with the way in');
  await w.write('/run/way-in-token', `${token}\n`);
  const inArguments = (await w.exec(['sh', '-c', 'grep -laF -f /run/way-in-token /proc/[0-9]*/cmdline 2>/dev/null; true'])).stdout.trim();
  assert.equal(inArguments, '', 'and the way in is in no running program\'s arguments');
  assert.equal((await app.ask({ path: `/${token}/` })).status, 303, 'slk gui keeps serving');
});

behavior('way-in/w-opens-the-running-app', 'with slk gui running on the data folder, w in a terminal slk hands the app\'s way in to the browser through the spool\'s url- file, starts no page of its own, and sends nothing to the app\'s port', async (t) => {
  const w = await world(t);
  const spool = await spoolFolder(w);
  const browser = await w.recorder('browser');
  const app = await start(w).serving();
  const wayIn = `http://${app.host}/${await tokenOf(w)}/\n`;

  const tui = await w.terminal({ env: { SLK_SPOOL_DIR: spool.folder, BROWSER: browser.path } });
  await connected(tui);
  const before = await listening(w);
  await tui.keys('w');
  const links = await until(async () => {
    const all = await spool.links();
    return all.length && all;
  }, 'the app\'s way in handed to the browser through the spool, at the w key');
  assert.deepEqual(links.map((name) => name.slice(0, 4)), ['url-']);
  assert.equal(await w.read(`${spool.folder}/${links[0]}`), wayIn, 'the spool\'s file holds the app\'s way in');
  assert.equal(await stat(w, `${spool.folder}/${links[0]}`), '600 regular file');
  assert.deepEqual(await browser.calls(), [], 'BROWSER is not run: the way in is in no command line');
  assert.deepEqual(await listening(w), before, 'the terminal slk started no page of its own: nothing new listens');

  // "Sends nothing to the port": what a terminal slk takes for a running
  // slk gui is the lock held on gui.lock. So here slk gui is killed,
  // another program holds its lock, and a third listens at the app's
  // port, on both loopback addresses, and writes down what it is sent.
  await app.signal('KILL');
  await until(async () => (await app.ask()).refused, 'slk gui gone');
  assert.equal(await w.read(dataFile(w, 'gui-address')), `${app.host}\n`, 'killed, slk gui left its gui-address');
  await w.exec(['flock', dataFile(w, 'gui.lock'), 'sleep', '120'], { detach: true });
  await until(() => locked(w), 'the lock on gui.lock held by another program');
  const at = [await squat(w, 'AF_INET', '127.0.0.1', app.port), await squat(w, 'AF_INET6', '::1', app.port)];
  await tui.keys('w');
  await until(async () => (await spool.links()).length === 2, 'the way in handed to the browser a second time, at the second w');
  for (const name of await spool.links()) assert.equal(await w.read(`${spool.folder}/${name}`), wayIn);
  assert.deepEqual([await at[0].sent(), await at[1].sent()], [[], []], 'the program at the app\'s port was sent nothing');
});

behavior('way-in/w-without-app-opens-own-page', 'with no slk gui holding the lock, w in a terminal slk runs BROWSER with its own page, http://localhost:<port>/<token>/, which shows the open thread; a second w opens the same address; and a gui-address left by a slk gui that was killed is removed', async (t) => {
  const w = await world(t);
  const killed = await start(w).serving();
  await killed.signal('KILL');
  await until(async () => (await killed.ask()).refused, 'slk gui gone');
  assert.equal(await w.read(dataFile(w, 'gui-address')), `${killed.host}\n`, 'killed, slk gui left its gui-address');

  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await connected(tui);
  // The thread of #general: the message above the newest holds it.
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((screen) => screen.includes('› Thread') && screen.includes('I will bring the mounting kit.'), 'the thread open in the terminal slk');

  await tui.keys('w');
  const address = await openedWith(browser, 1, 'BROWSER run with the terminal slk\'s own page, at the w key');
  assert.match(address, OWN_PAGE, 'the address is http://localhost:<port>/<token>/');
  const [, port, token] = OWN_PAGE.exec(address);
  const own = { host: `localhost:${port}` };
  const frame = await ask(w, port, { ...own, path: `/${token}/` });
  assert.equal(frame.status, 200, 'the address answers the page');
  assert.match(frame.body, /^<!doctype html>/);
  // A page reads its parts while it holds the event stream: one is held
  // here, as an open page holds it.
  await holdStream(w, port, { ...own, path: `/${token}/events` });
  await until(async () => (await ask(w, port, { ...own, path: `/${token}/part/thread` })).body.includes('I will bring the mounting kit.'), 'the page showing the open thread, with its newest reply');

  await tui.keys('w');
  assert.equal(await openedWith(browser, 2, 'BROWSER run a second time, at the second w'), address, 'the second w opens the same address');
  assert.equal(await w.read(dataFile(w, 'gui-address')), undefined, 'the gui-address left behind is removed');
});

behavior('way-in/w-falls-back-when-app-cannot-open', 'with slk gui running, w in a terminal slk that has no way to open the app\'s way in off a command line (no spool, not a Mac), or that cannot read gui-token, opens its own page as when no app runs, and does not stop at a message that the open failed', async (t) => {
  const w = await world(t);
  const spool = await spoolFolder(w);
  const browser = await w.recorder('browser');
  const app = await start(w).serving();
  const token = await tokenOf(w);

  // No spool, and no Mac.
  const bare = await w.terminal({ env: { BROWSER: browser.path } });
  await connected(bare);
  await bare.keys('w');
  const first = await openedWith(browser, 1, 'BROWSER run with the terminal slk\'s own page, the app having no opener');
  assert.match(first, OWN_PAGE, 'the address is the terminal slk\'s own page');
  assert.ok(!first.includes(token));
  assert.doesNotMatch(await bare.screen(), /Failed to open/, 'no message that the open failed');
  await bare.stop();

  // A spool, and a gui-token that cannot be read: it is gone.
  await w.exec(['rm', dataFile(w, 'gui-token')]);
  const blind = await w.terminal({ env: { BROWSER: browser.path, SLK_SPOOL_DIR: spool.folder } });
  await connected(blind);
  await blind.keys('w');
  const second = await openedWith(browser, 2, 'BROWSER run with the terminal slk\'s own page, gui-token being unreadable');
  assert.match(second, OWN_PAGE);
  assert.notEqual(second, first);
  assert.deepEqual(await spool.links(), [], 'nothing is spooled');
  assert.doesNotMatch(await blind.screen(), /Failed to open/, 'no message that the open failed');
  assert.equal((await app.ask()).status, 404, 'slk gui serves on');
});

behavior('way-in/pane-page-address', 'a terminal slk\'s own page is at http://localhost:<a free port>/<a new token>/, listening on loopback only, with a token and a port new for each slk, and serves nothing under the app\'s name; with SLK_THREAD_PAGE_ADDR set it listens on every interface at that port and names that address', async (t) => {
  const w = await world(t);
  const browser = await w.recorder('browser');
  const container = (await w.exec(['hostname', '-i'])).stdout.trim().split(/\s+/)[0];
  const pages = [];
  for (const n of [1, 2]) {
    const tui = await w.terminal({ env: { BROWSER: browser.path } });
    await connected(tui);
    await tui.keys('w');
    const address = await openedWith(browser, n, `BROWSER run with the page of terminal slk ${n}`);
    assert.match(address, OWN_PAGE, 'the page is at http://localhost:<port>/<token>/');
    const [, port, token] = OWN_PAGE.exec(address);
    const path = `/${token}/`;
    assert.equal((await ask(w, port, { host: `localhost:${port}`, path })).status, 200, 'the address answers the page at 127.0.0.1');
    assert.equal((await ask(w, port, { host: `localhost:${port}`, path, at: '[::1]' })).status, 200, 'and at [::1]');
    assert.ok((await ask(w, port, { host: `localhost:${port}`, path, at: container })).refused, `it listens on loopback only: a connection at ${container} is refused`);
    const underTheApp = await ask(w, port, { host: `${NAME}:${port}`, path });
    assert.deepEqual([underTheApp.status, underTheApp.body], [403, 'Wrong host.\n'], 'it serves nothing under the app\'s name');
    pages.push({ port, token });
    await tui.stop();
  }
  assert.notEqual(pages[1].token, pages[0].token, 'a new token for each slk');
  assert.notEqual(pages[1].port, pages[0].port, 'and a new port');

  // With the variable set: the world's page port, behind its relay.
  const relayed = await w.terminal({ page: true });
  await connected(relayed);
  const { wayIn } = await relayed.openPage();
  const named = new URL(wayIn);
  assert.equal(named.host, `localhost:${w.page.port}`, 'with SLK_THREAD_PAGE_ADDR set, the page names that address');
  assert.match(named.pathname, /^\/[A-Z2-7]{26}\/$/);
  assert.equal((await ask(w, w.page.port, { host: named.host, path: named.pathname, at: container })).status, 200, `and listens on every interface at that port: it answers at ${container}`);
});
