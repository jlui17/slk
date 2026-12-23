// What a world gives for slk's page beside Chrome: a request made by
// hand, a terminal's slk that serves its own page, and a program that
// writes down what slk ran it with.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openPage, shotsFolder } from '../page.mjs';
import { world } from '../world.mjs';

test('a request made by hand reaches slk gui: the way in sets the cookie, another name in the Host header is refused, and the page\'s own headers let it in as the page', async (t) => {
  const w = await world(t);
  const app = await w.gui();

  const wayIn = await app.http({ path: `/${app.token}/` });
  assert.equal(wayIn.status, 303);
  assert.equal(wayIn.headers.location, '/');
  assert.match(String(wayIn.headers['set-cookie']), /^__Host-t3slack=/);

  assert.equal((await app.http({ path: '/' })).status, 404, 'no cookie, no page');
  assert.equal((await app.http({ path: '/', host: 'elsewhere.example' })).status, 403, 'another name in the Host header');

  // What the page's own requests carry lets a request made by hand in
  // as the page; the cookie alone does not.
  const headers = await app.pageHeaders();
  const asPage = await app.http({ path: '/', headers });
  assert.equal(asPage.status, 200);
  assert.match(asPage.body, /^<!doctype html>/);
  assert.equal((await app.http({ path: '/themes', headers: { Cookie: headers.Cookie } })).status, 403, 'the cookie without the browser\'s word on where the request comes from');
});

test('a terminal\'s slk serves its own page at the world\'s page port, and the address it gives the browser is the way in', async (t) => {
  const w = await world(t);
  const tui = await w.terminal({ page: true });
  await tui.until((s) => s.includes('Connected'), 'the status bar saying Connected');

  const app = await tui.openPage();
  const address = new URL(app.wayIn);
  assert.equal(address.host, `localhost:${w.page.port}`);
  const page = await w.page.http({ path: address.pathname, host: 'localhost' });
  assert.equal(page.status, 200);
  assert.match(page.body, /^<!doctype html>/);

  // The doctor's lines on the page's port hold for this page too.
  const lines = (await w.examine({ full: false })).lines.filter((l) => l.includes(' page: '));
  assert.equal(lines.length, 3);
  assert.ok(lines.every((l) => l.startsWith('PASS')), lines.join('\n'));
});

test('an address that is not the world\'s page is not handed on for Chrome to open, whatever slk gave its browser', async (t) => {
  const w = await world(t);
  // What a broken slk would do: its browser is given another address
  // than the page's. Here a browser of the test's hands on what a file
  // says in place of what slk gave it.
  const lie = `${w.paths.work}/lie`;
  const browser = `${w.paths.work}/bin/lying-browser`;
  await w.write(browser, `#!/bin/sh\nexec ${w.paths.work}/bin/open-in-browser "$(cat ${lie})"\n`);
  await w.exec(['chmod', '+x', browser]);
  const tui = await w.terminal({ page: true, env: { BROWSER: browser } });
  await tui.until((s) => s.includes('Connected'), 'the status bar saying Connected');
  const { port } = w.page;
  for (const address of ['file:///etc/hosts', 'http://localhost:7740/', `http://localhost:${port}0/`, `http://localhost:${port}@elsewhere.example/`, `http://t3slack.localhost:${port}/`, `https://localhost:${port}/`]) {
    await w.write(lie, address);
    await assert.rejects(tui.openPage(), (e) => e.message === `slk gave its browser ${address}, which is not this world's page (http://localhost:${port}/...): Chrome is not sent there`, address);
  }
});

test('the page driver sends Chrome to the world\'s page and nowhere else, and prints nothing that a page elsewhere shows', async () => {
  // No Chrome and no world: what the driver asks of each, written down.
  const w = { page: { port: 5555 }, slack: { summary: () => 'none' } };
  const opened = [];
  let at;
  const chrome = { open: async (address) => opened.push((at = address)), js: async (script) => (script === 'location.href' ? at : 'WHAT THE PAGE SHOWS') };
  const app = (wayIn) => ({ wayIn, log: async () => '' });
  for (const address of ['file:///etc/hosts', 'http://localhost:7740/', 'http://localhost:55550/', 'http://t3slack.localhost:5555/', 'http://t3slack-agent.localhost:5555@elsewhere.example/']) {
    await assert.rejects(openPage(chrome, w, app(address)), /is not this world's page \(http:\/\/t3slack-agent\.localhost:5555\/, http:\/\/localhost:5555\/\): Chrome is not sent there/, address);
  }
  assert.deepEqual(opened, []);
  for (const address of ['http://t3slack-agent.localhost:5555/token/', 'http://localhost:5555/token/']) {
    const page = await openPage(chrome, w, app(address));
    assert.equal(opened.at(-1), address);
    // The page is the driver's doors and not the driver: with Chrome in
    // hand a test would send it anywhere.
    assert.deepEqual(Object.entries(page).filter(([, value]) => value === chrome).map(([name]) => `page.${name}`), []);
    await assert.rejects(page.until(() => false, 'what never comes', 0), /It shows:\nWHAT THE PAGE SHOWS/);
    at = 'file:///etc/hosts'; // the page went elsewhere
    await assert.rejects(page.until(() => false, 'what never comes', 0), (e) => !e.message.includes('WHAT THE PAGE SHOWS') && e.message.includes('at file:///etc/hosts, which is not this world\'s page: what it shows is not printed'));
  }
});

test('the page driver keeps Chrome\'s pictures in the run\'s folder, and without one it makes no folder', (t) => {
  const own = fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR || os.tmpdir(), 'shots-test-'));
  const before = { SLK_BEHAVIOR_RUN_DIR: process.env.SLK_BEHAVIOR_RUN_DIR, TMPDIR: process.env.TMPDIR };
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(own, { recursive: true, force: true });
  });
  const [temporary, runs] = ['temporary', 'run'].map((name) => path.join(own, name));
  fs.mkdirSync(temporary);
  fs.mkdirSync(runs);
  // Started without the runner: the temporary folder is the owner's, and
  // a file that waits minutes for a Chrome, or is killed there, would
  // leave its folder in it.
  process.env.TMPDIR = temporary;
  delete process.env.SLK_BEHAVIOR_RUN_DIR;
  assert.throws(shotsFolder, /a page test runs through tools\/behavior-test\.sh: Chrome's pictures are kept in the run's folder/);
  assert.deepEqual(fs.readdirSync(temporary), []);
  process.env.SLK_BEHAVIOR_RUN_DIR = runs;
  assert.equal(path.dirname(shotsFolder()), runs);
  assert.deepEqual(fs.readdirSync(temporary), []);
});

test('a recorder writes down each call slk makes to a program, argument by argument', async (t) => {
  const w = await world(t);
  const program = await w.recorder('notify');
  await w.exec([program.path, 'one argument', 'a second\nline']);
  await w.exec([program.path]);
  assert.deepEqual(await program.calls(), [['one argument', 'a second\nline'], []]);
});
