// What a world gives for slk's page beside Chrome: a request made by
// hand, a terminal's slk that serves its own page, and a program that
// writes down what slk ran it with.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODIFIERS_ALONE, NAMED_KEYS, openPage, shotsFolder } from '../page.mjs';
import { repo, world } from '../world.mjs';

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
  const cookies = [];
  const chrome = { open: async (address) => opened.push((at = address)), js: async (script) => (script === 'location.href' ? at : 'WHAT THE PAGE SHOWS'), cdp: async (method, params) => cookies.push([method, params, `${opened.length} opened`]) };
  const app = (wayIn) => ({ wayIn, log: async () => '' });
  for (const address of ['file:///etc/hosts', 'http://localhost:7740/', 'http://localhost:55550/', 'http://127.0.0.1:7740/', 'http://127.0.0.1:55550/', 'http://t3slack.localhost:5555/', 'http://t3slack-agent.localhost:5555@elsewhere.example/', 'http://127.0.0.1:5555@elsewhere.example/']) {
    await assert.rejects(openPage(chrome, w, app(address)), /is not this world's page \(http:\/\/t3slack-agent\.localhost:5555\/, http:\/\/127\.0\.0\.1:5555\/\): Chrome is not sent there/, address);
  }
  // A terminal's page at localhost is the world's, and this Chrome
  // resolves no localhost: the refusal says how to ask for one it opens.
  await assert.rejects(openPage(chrome, w, app('http://localhost:5555/token/')), /is a terminal's page at localhost, a name a test's Chrome does not resolve: start that terminal with w\.terminal\(\{ page: '127\.0\.0\.1' \}\)/);
  assert.deepEqual(opened, []);
  for (const address of ['http://t3slack-agent.localhost:5555/token/', 'http://127.0.0.1:5555/token/']) {
    const page = await openPage(chrome, w, app(address));
    assert.equal(opened.at(-1), address);
    // The page is the driver's doors and not the driver: with Chrome in
    // hand a test would send it anywhere.
    assert.deepEqual(Object.entries(page).filter(([, value]) => value === chrome).map(([name]) => `page.${name}`), []);
    await assert.rejects(page.until(() => false, 'what never comes', 0), /It shows:\nWHAT THE PAGE SHOWS/);
    at = 'file:///etc/hosts'; // the page went elsewhere
    await assert.rejects(page.until(() => false, 'what never comes', 0), (e) => !e.message.includes('WHAT THE PAGE SHOWS') && e.message.includes('at file:///etc/hosts, which is not this world\'s page: what it shows is not printed'));
  }

  // The page's look is slk's setting page.look: the look asked for is
  // chosen with the page's own request, before the way in is followed,
  // when it is not slk's look already; with none asked slk is asked
  // nothing. Chrome is told nothing of the look.
  opened.length = cookies.length = 0;
  const wayIn = 'http://t3slack-agent.localhost:5555/token/';
  // slk gui by hand: its look, and what the test asked of it.
  const slk = { look: 't3', asked: [] };
  const served = {
    wayIn,
    log: async () => '',
    pageHeaders: async () => ({ Cookie: 'the page\'s own' }),
    http: async ({ method = 'GET', path, headers, body }) => {
      slk.asked.push(`${method} ${path}, ${opened.length} opened with ${headers.Cookie}`);
      if (path === '/settings') return { status: 200, body: JSON.stringify({ settings: [{ key: 'page.mode', value: 'dark' }, { key: 'page.look', value: slk.look }] }) };
      if (path === '/commits') return { status: 200, body: JSON.stringify({ commits: [{ place: 7, parts: {} }] }) };
      const action = JSON.parse(body);
      assert.deepEqual({ ...action, id: '' }, { id: '', place: 7, team: '', channel: '', thread: '', message: '', type: 'set-setting', key: 'page.look', value: action.value });
      assert.equal(headers['Content-Type'], 'application/json');
      slk.look = action.value;
      return { status: 202, body: '' };
    },
  };
  const asks = (list) => list.map((what) => `${what} with the page's own`);
  await openPage(chrome, w, served, { look: 'slk' });
  assert.deepEqual([slk.look, slk.asked], ['slk', asks(['GET /settings, 0 opened', 'GET /commits, 0 opened', 'POST /action, 0 opened', 'GET /settings, 0 opened'])]);
  slk.asked.length = 0;
  await openPage(chrome, w, served);
  await openPage(chrome, w, served, { look: 'slk' });
  assert.deepEqual([slk.look, slk.asked], ['slk', asks(['GET /settings, 2 opened'])], 'nothing is asked with no look, and nothing chosen when the look is slk\'s already');
  slk.asked.length = 0;
  await openPage(chrome, w, served, { look: 't3' });
  assert.deepEqual([slk.look, slk.asked.length, opened.length, cookies], ['t3', 4, 4, []]);
  // A choice slk does not take fails the opening, before Chrome is sent.
  await assert.rejects(openPage(chrome, w, { ...served, http: async (q) => (q.path === '/action' ? { status: 403, body: 'no' } : served.http(q)) }, { look: 'slk' }), /^Error: slk did not take the choice of the slk look: 403 no$/);
  // A terminal's page gives a test no requests of its own: no look there.
  await assert.rejects(openPage(chrome, w, app(wayIn), { look: 'slk' }), /^Error: a look is chosen with slk gui's own requests, which http:\/\/t3slack-agent\.localhost:5555\/token\/ gives a test none of: open it with no look$/);
  assert.equal(opened.length, 4);
  // Any other look is refused, and neither slk nor Chrome is asked anything.
  opened.length = slk.asked.length = 0;
  for (const look of ['dusk', 'SLK', '', null, true, { look: 'slk' }]) {
    await assert.rejects(openPage(chrome, w, served, { look }), /^Error: look is 'slk' or 't3', the page's two looks, or left out for the look slk has, not /, JSON.stringify(look));
  }
  assert.deepEqual([opened, slk.asked, cookies], [[], [], []]);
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
  // Two slks that notify for one message run the program at the same
  // moment: each call is written down in one piece.
  await w.exec(['sh', '-c', `for i in $(seq 1 200); do ${program.path} "title $i" "body $i" "more $i" & done; wait`]);
  const beside = (await program.calls()).slice(2);
  assert.equal(beside.length, 200);
  for (const call of beside) assert.deepEqual(call, ['title', 'body', 'more'].map((word) => `${word} ${String(call[0]).split(' ')[1]}`), 'a call made beside others holds its own arguments and no other\'s');
});

// No Chrome and no world: what the door asks of the driver, written down.
test('a file is a name and its text: a name with a path in it, and anything but name and text, is refused before the driver is asked anything, and what Chrome is handed is a file the door wrote under the world\'s folder', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-page-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const asked = [];
  // Everything the door asks is written down, the questions too: which
  // buttons are on screen, and which place shows a text.
  const driver = (picked, tookTheDrop = true) => ({
    open: async () => {},
    js: async (script) => {
      asked.push(['js', script]);
      if (script.includes('querySelectorAll(\'button')) return [{ label: 'Attach a file', text: '', pressed: false, x: 10, y: 10, near: '', group: '' }];
      return script.includes('querySelectorAll(\'body *\')') ? [{ x: 20, y: 20 }] : 0;
    },
    asReader: async (script) => (asked.push(['asReader', script]), tookTheDrop),
    mouse: async (...at) => asked.push(['mouse', ...at]),
    cdp: async (method, params) => {
      asked.push([method, params]);
      return method === 'Runtime.evaluate' ? { result: picked ? { objectId: 'the-input' } : { type: 'object', subtype: 'null' } } : {};
    },
  });
  const w = { dir, page: { port: 5555 }, slack: { summary: () => 'none' } };
  const app = { wayIn: 'http://t3slack-agent.localhost:5555/token/', log: async () => '' };

  const page = await openPage(driver(true), w, app);
  asked.length = 0; // what opening the page asked
  for (const file of [{ name: '../outside.txt', text: '' }, { name: '/etc/hosts', text: '' }, { name: 'folder/inside.txt', text: '' }, { name: 'folder\\inside.txt', text: '' }, { name: '..', text: '' }, { name: '.', text: '' }, { name: '', text: '' }, { name: 'plan.txt' }, { name: 'plan.txt', text: '', path: '/etc/hosts' }, '/etc/hosts']) {
    for (const act of [() => page.pick('Attach a file', [file]), () => page.pasteFiles([file]), () => page.drop([file], 'anything')]) {
      await assert.rejects(act(), /a file is \{ name, text \}, its name a file's name with no path in it/, JSON.stringify(file));
    }
  }
  assert.deepEqual(asked, [], 'the driver was asked nothing');
  assert.deepEqual(fs.readdirSync(dir), [], 'and nothing was written');

  // A pick: the dialog is kept from opening for the one press, Chrome
  // is handed the door's own copies, and the dialog is let be again.
  await page.pick('Attach a file', [{ name: 'plan.txt', text: 'east door' }, { name: 'note.txt', text: 'at nine' }]);
  const methods = asked.filter(([what]) => what !== 'js').map(([what, params]) => (what === 'Page.setInterceptFileChooserDialog' ? `${what} ${params.enabled}` : what.startsWith('DOM.') ? 'the files handed to the input' : what));
  assert.deepEqual(methods, ['Page.setInterceptFileChooserDialog true', 'mouse', 'Runtime.evaluate', 'the files handed to the input', 'Page.setInterceptFileChooserDialog false']);
  const handed = asked.find(([what]) => what.startsWith('DOM.'))[1].files;
  assert.deepEqual(handed.map((file) => [path.basename(file), fs.readFileSync(file, 'utf8')]), [['plan.txt', 'east door'], ['note.txt', 'at nine']]);
  assert.ok(handed.every((file) => path.dirname(path.dirname(file)) === path.join(dir, 'picked')), handed.join(' '));

  // A press that opens no dialog, a press that throws, a Chrome that
  // refuses to hold dialogs back, and one that refuses the files: after
  // each the dialog is let be again, and the page is left without the
  // door's listener, which a page loaded anew no longer holds.
  const failing = (fails, words) => ({
    ...driver(true),
    cdp: async (method, params) => {
      asked.push([method, params]);
      if (fails(method, params)) throw new Error(words);
      return method === 'Runtime.evaluate' ? { result: { objectId: 'the-input' } } : {};
    },
  });
  for (const [what, broken, words, handed] of [
    ['opens no dialog', driver(false), /opened no file dialog/, false],
    ['throws', { ...driver(true), mouse: async () => { throw new Error('the press failed'); } }, /the press failed/, false],
    ['cannot be kept from opening a dialog', failing((method, params) => method === 'Page.setInterceptFileChooserDialog' && params.enabled, 'Chrome held nothing back'), /Chrome held nothing back/, false],
    ['is handed files Chrome refuses', failing((method) => method.startsWith('DOM.'), 'Chrome took no file'), /Chrome took no file/, true],
  ]) {
    asked.length = 0;
    const other = await openPage(broken, w, app);
    await assert.rejects(other.pick('Attach a file', [{ name: 'plan.txt', text: 'east door' }]), words, what);
    const dialog = asked.filter(([method]) => method === 'Page.setInterceptFileChooserDialog').map(([, params]) => params.enabled);
    assert.deepEqual(dialog, [true, false], `a press that ${what}`);
    assert.equal(asked.some(([method]) => method.startsWith('DOM.')), handed, `a press that ${what}: the input handed files`);
    const last = asked.filter(([what]) => what === 'js').at(-1)[1];
    assert.ok(last.includes('removeEventListener') && last.includes('window.__behaviorPick?.clicked'), `a press that ${what}: the door's listener is taken away, if the page still holds it (${last})`);
  }

  // A name that reads clean at first and as a path later is refused, or
  // the file is written under the name that was checked: never outside
  // its pick's own folder, and a paste carries no other name.
  for (let clean = 1; clean <= 10; clean++) {
    let reads = 0;
    const file = { get name() { return ++reads <= clean ? 'plan.txt' : '../outside.txt'; }, text: 'east door' };
    asked.length = 0;
    const refused = (e) => assert.match(e.message, /^a file is \{ name, text \}/, `clean for ${clean} reads`);
    await page.pick('Attach a file', [file]).catch(refused);
    const files = asked.find(([what]) => what.startsWith('DOM.'))?.[1].files || [];
    assert.ok(files.every((f) => path.basename(f) === 'plan.txt' && path.dirname(path.dirname(f)) === path.join(dir, 'picked')), `clean for ${clean} reads: Chrome was handed ${files.join(' ')}`);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'picked'), { recursive: true }).filter((entry) => path.basename(entry) !== 'plan.txt' && path.basename(entry) !== 'note.txt' && entry.includes(path.sep)), [], `clean for ${clean} reads: only the picked files are in the picks' folders`);
    assert.ok(fs.readdirSync(path.join(dir, 'picked'), { withFileTypes: true }).every((entry) => entry.isDirectory()), `clean for ${clean} reads: no file beside the picks' folders`);
    reads = 0;
    asked.length = 0;
    await page.pasteFiles([file]).catch(refused);
    assert.ok(!asked.some(([, script]) => String(script).includes('outside.txt')), `clean for ${clean} reads: the paste carries the checked name`);
  }
  assert.deepEqual(fs.readdirSync(dir), ['picked']);

  // Two pages of one world that pick a file of the same name each keep
  // their own.
  const pages = [await openPage(driver(true), w, app), await openPage(driver(true), w, app)];
  asked.length = 0;
  await pages[0].pick('Attach a file', [{ name: 'same.txt', text: 'the first page\'s' }]);
  await pages[1].pick('Attach a file', [{ name: 'same.txt', text: 'the second page\'s' }]);
  assert.deepEqual(asked.filter(([what]) => what.startsWith('DOM.')).map(([, params]) => fs.readFileSync(params.files[0], 'utf8')), ['the first page\'s', 'the second page\'s']);

  // A drop the page does not take (it did not cancel the dragover, or
  // said the drop does nothing) throws, as a browser would drop nothing.
  await page.drop([{ name: 'plan.txt', text: 'east door' }], 'anything');
  const refusing = await openPage(driver(true, false), w, app);
  await assert.rejects(refusing.drop([{ name: 'plan.txt', text: 'east door' }], 'anything'), /^Error: the page took no drop at "anything": nothing was dropped$/);
});

// A request by hand leaves its connection open for the next, and the
// connection runs through a relay into the container. When slk ends,
// the relay's end sees it a moment later, longer on a busy machine: a
// request written into the old connection in that moment ended with
// "socket hang up" when the old slk's end came through. Here the
// relay's end in the container is stopped while slk gui ends, and let
// go once the next request is on its way.
test('a request made by hand to a terminal\'s page, after slk gui was stopped, is answered by the terminal\'s slk, though the connection an earlier request left open sees slk gui end only then', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  assert.equal((await app.http({ path: '/' })).status, 404);
  const relays = (signal) => w.exec(['sh', '-c', `for p in /proc/[0-9]*; do [ "$(cat $p/comm 2>/dev/null)" = socat ] && kill -${signal} "\${p#/proc/}"; done; true`]);
  await relays('STOP');
  await app.stop();

  const tui = await w.terminal({ page: true });
  await tui.until((s) => s.includes('Connected'), 'the status bar saying Connected');
  const own = new URL((await tui.openPage()).wayIn);
  const asked = w.page.http({ path: own.pathname, host: 'localhost' });
  await relays('CONT');
  assert.equal((await asked).status, 200, 'the terminal\'s page answers');
});

test('page.key presses a modifier alone, down and up with no text, hands on a character and a key the driver names, and refuses any other name: the driver would type it as text', async () => {
  // No Chrome: what the door asks of the driver, written down.
  const asked = [];
  const driver = {
    open: async () => {},
    js: async () => 0,
    cdp: async (method, params) => (asked.push([method, params]), {}),
    key: async (...args) => asked.push(['key', ...args]),
    seen: async () => asked.push(['seen']),
    ended: async () => asked.push(['ended']),
    keepsLayerRule: async (what) => asked.push(['keepsLayerRule', what]),
  };
  const page = await openPage(driver, { page: { port: 5555 }, slack: { summary: () => 'none' } }, { wayIn: 'http://t3slack-agent.localhost:5555/token/', log: async () => '' });
  const asks = async (act) => {
    asked.length = 0;
    await act();
    return [...asked];
  };

  // A modifier alone: the page is seen first, as before every key, then
  // the key goes down with its own flag and comes up with none, with no
  // text on either, and the driver's own key() is not asked.
  const alone = { Shift: ['ShiftLeft', 16, 1, 8], Control: ['ControlLeft', 17, 1, 2], Meta: ['MetaLeft', 91, 1, 4], Alt: ['AltLeft', 18, 1, 1], CapsLock: ['CapsLock', 20, 0, 0] };
  assert.deepEqual(MODIFIERS_ALONE, Object.keys(alone));
  for (const [key, [code, windowsVirtualKeyCode, location, modifiers]] of Object.entries(alone)) {
    const press = { key, code, windowsVirtualKeyCode, location };
    assert.deepEqual(await asks(() => page.key(key)), [['seen'], ['Input.dispatchKeyEvent', { type: 'rawKeyDown', ...press, modifiers }], ['Input.dispatchKeyEvent', { type: 'keyUp', ...press, modifiers: 0 }], ['ended'], ['keepsLayerRule', `key ${key}`]], key);
    // Alone is alone: with another key held it is refused.
    await assert.rejects(asks(() => page.key(key, { shift: true })), (e) => e.message === `page.key('${key}') is ${key} pressed and let go alone, and takes no options: {"shift":true} was given, and no key was pressed`, key);
    assert.deepEqual(asked, []);
  }

  // A character and a key the driver names go to the driver's key() as
  // they came.
  for (const k of ['a', 'A', '7', ' ', '?', 'é', ...NAMED_KEYS]) assert.deepEqual(await asks(() => page.key(k, { shift: true })), [['key', k, { shift: true }]], k);
  // The names are the driver's own, all of them: its key() types any
  // other name as text (tools/pagetest/lib.mjs, KEYS).
  const [, table] = /\nconst KEYS = \{\n([\s\S]*?)\n\};/.exec(fs.readFileSync(path.join(repo, 'tools/pagetest/lib.mjs'), 'utf8'));
  assert.deepEqual([...table.matchAll(/(\w+|' '): \[/g)].map((m) => (m[1] === "' '" ? ' ' : m[1])).sort(), [...NAMED_KEYS].sort());

  // Any other name is refused, and nothing is asked of the driver.
  for (const k of ['Delete', 'F1', 'Cmd', 'Command', 'Option', 'Ctrl', 'shift', 'ShiftLeft', 'Shift ', 'Space', 'ab', '', undefined, null, 7]) {
    await assert.rejects(asks(() => page.key(k)), (e) => e.message === `page.key takes one character, a key the driver names (${NAMED_KEYS.map((n) => (n === ' ' ? "' '" : n)).join(', ')}) or a modifier alone (Shift, Control, Meta, Alt, CapsLock), not ${JSON.stringify(k)}: the driver types a name it does not know as text, and no key was pressed`, String(k));
    assert.deepEqual(asked, [], String(k));
  }
});

// No Chrome and no world: what the door asks of the driver, written down.
test('a file is a name and its text: a name with a path in it, and anything but name and text, is refused before the driver is asked anything, and what Chrome is handed is a file the door wrote under the world\'s folder', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-page-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const asked = [];
  // Everything the door asks is written down, the questions too: which
  // buttons are on screen, and which place shows a text.
  const driver = (picked, tookTheDrop = true) => ({
    open: async () => {},
    js: async (script) => {
      asked.push(['js', script]);
      if (script.includes('querySelectorAll(\'button')) return [{ label: 'Attach a file', text: '', pressed: false, x: 10, y: 10, near: '', group: '' }];
      return script.includes('querySelectorAll(\'body *\')') ? [{ x: 20, y: 20 }] : 0;
    },
    asReader: async (script) => (asked.push(['asReader', script]), tookTheDrop),
    mouse: async (...at) => asked.push(['mouse', ...at]),
    cdp: async (method, params) => {
      asked.push([method, params]);
      return method === 'Runtime.evaluate' ? { result: picked ? { objectId: 'the-input' } : { type: 'object', subtype: 'null' } } : {};
    },
  });
  const w = { dir, page: { port: 5555 }, slack: { summary: () => 'none' } };
  const app = { wayIn: 'http://t3slack-agent.localhost:5555/token/', log: async () => '' };

  const page = await openPage(driver(true), w, app);
  asked.length = 0; // what opening the page asked
  for (const file of [{ name: '../outside.txt', text: '' }, { name: '/etc/hosts', text: '' }, { name: 'folder/inside.txt', text: '' }, { name: 'folder\\inside.txt', text: '' }, { name: '..', text: '' }, { name: '.', text: '' }, { name: '', text: '' }, { name: 'plan.txt' }, { name: 'plan.txt', text: '', path: '/etc/hosts' }, '/etc/hosts']) {
    for (const act of [() => page.pick('Attach a file', [file]), () => page.pasteFiles([file]), () => page.drop([file], 'anything')]) {
      await assert.rejects(act(), /a file is \{ name, text \}, its name a file's name with no path in it/, JSON.stringify(file));
    }
  }
  assert.deepEqual(asked, [], 'the driver was asked nothing');
  assert.deepEqual(fs.readdirSync(dir), [], 'and nothing was written');

  // A pick: the dialog is kept from opening for the one press, Chrome
  // is handed the door's own copies, and the dialog is let be again.
  await page.pick('Attach a file', [{ name: 'plan.txt', text: 'east door' }, { name: 'note.txt', text: 'at nine' }]);
  const methods = asked.filter(([what]) => what !== 'js').map(([what, params]) => (what === 'Page.setInterceptFileChooserDialog' ? `${what} ${params.enabled}` : what.startsWith('DOM.') ? 'the files handed to the input' : what));
  assert.deepEqual(methods, ['Page.setInterceptFileChooserDialog true', 'mouse', 'Runtime.evaluate', 'the files handed to the input', 'Page.setInterceptFileChooserDialog false']);
  const handed = asked.find(([what]) => what.startsWith('DOM.'))[1].files;
  assert.deepEqual(handed.map((file) => [path.basename(file), fs.readFileSync(file, 'utf8')]), [['plan.txt', 'east door'], ['note.txt', 'at nine']]);
  assert.ok(handed.every((file) => path.dirname(path.dirname(file)) === path.join(dir, 'picked')), handed.join(' '));

  // A press that opens no dialog, a press that throws, a Chrome that
  // refuses to hold dialogs back, and one that refuses the files: after
  // each the dialog is let be again, and the page is left without the
  // door's listener, which a page loaded anew no longer holds.
  const failing = (fails, words) => ({
    ...driver(true),
    cdp: async (method, params) => {
      asked.push([method, params]);
      if (fails(method, params)) throw new Error(words);
      return method === 'Runtime.evaluate' ? { result: { objectId: 'the-input' } } : {};
    },
  });
  for (const [what, broken, words, handed] of [
    ['opens no dialog', driver(false), /opened no file dialog/, false],
    ['throws', { ...driver(true), mouse: async () => { throw new Error('the press failed'); } }, /the press failed/, false],
    ['cannot be kept from opening a dialog', failing((method, params) => method === 'Page.setInterceptFileChooserDialog' && params.enabled, 'Chrome held nothing back'), /Chrome held nothing back/, false],
    ['is handed files Chrome refuses', failing((method) => method.startsWith('DOM.'), 'Chrome took no file'), /Chrome took no file/, true],
  ]) {
    asked.length = 0;
    const other = await openPage(broken, w, app);
    await assert.rejects(other.pick('Attach a file', [{ name: 'plan.txt', text: 'east door' }]), words, what);
    const dialog = asked.filter(([method]) => method === 'Page.setInterceptFileChooserDialog').map(([, params]) => params.enabled);
    assert.deepEqual(dialog, [true, false], `a press that ${what}`);
    assert.equal(asked.some(([method]) => method.startsWith('DOM.')), handed, `a press that ${what}: the input handed files`);
    const last = asked.filter(([what]) => what === 'js').at(-1)[1];
    assert.ok(last.includes('removeEventListener') && last.includes('window.__behaviorPick?.clicked'), `a press that ${what}: the door's listener is taken away, if the page still holds it (${last})`);
  }

  // A name that reads clean at first and as a path later is refused, or
  // the file is written under the name that was checked: never outside
  // its pick's own folder, and a paste carries no other name.
  for (let clean = 1; clean <= 10; clean++) {
    let reads = 0;
    const file = { get name() { return ++reads <= clean ? 'plan.txt' : '../outside.txt'; }, text: 'east door' };
    asked.length = 0;
    const refused = (e) => assert.match(e.message, /^a file is \{ name, text \}/, `clean for ${clean} reads`);
    await page.pick('Attach a file', [file]).catch(refused);
    const files = asked.find(([what]) => what.startsWith('DOM.'))?.[1].files || [];
    assert.ok(files.every((f) => path.basename(f) === 'plan.txt' && path.dirname(path.dirname(f)) === path.join(dir, 'picked')), `clean for ${clean} reads: Chrome was handed ${files.join(' ')}`);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'picked'), { recursive: true }).filter((entry) => path.basename(entry) !== 'plan.txt' && path.basename(entry) !== 'note.txt' && entry.includes(path.sep)), [], `clean for ${clean} reads: only the picked files are in the picks' folders`);
    assert.ok(fs.readdirSync(path.join(dir, 'picked'), { withFileTypes: true }).every((entry) => entry.isDirectory()), `clean for ${clean} reads: no file beside the picks' folders`);
    reads = 0;
    asked.length = 0;
    await page.pasteFiles([file]).catch(refused);
    assert.ok(!asked.some(([, script]) => String(script).includes('outside.txt')), `clean for ${clean} reads: the paste carries the checked name`);
  }
  assert.deepEqual(fs.readdirSync(dir), ['picked']);

  // Two pages of one world that pick a file of the same name each keep
  // their own.
  const pages = [await openPage(driver(true), w, app), await openPage(driver(true), w, app)];
  asked.length = 0;
  await pages[0].pick('Attach a file', [{ name: 'same.txt', text: 'the first page\'s' }]);
  await pages[1].pick('Attach a file', [{ name: 'same.txt', text: 'the second page\'s' }]);
  assert.deepEqual(asked.filter(([what]) => what.startsWith('DOM.')).map(([, params]) => fs.readFileSync(params.files[0], 'utf8')), ['the first page\'s', 'the second page\'s']);

  // A drop the page does not take (it did not cancel the dragover, or
  // said the drop does nothing) throws, as a browser would drop nothing.
  await page.drop([{ name: 'plan.txt', text: 'east door' }], 'anything');
  const refusing = await openPage(driver(true, false), w, app);
  await assert.rejects(refusing.drop([{ name: 'plan.txt', text: 'east door' }], 'anything'), /^Error: the page took no drop at "anything": nothing was dropped$/);
});

// A request by hand leaves its connection open for the next, and the
// connection runs through a relay into the container. When slk ends,
// the relay's end sees it a moment later, longer on a busy machine: a
// request written into the old connection in that moment ended with
// "socket hang up" when the old slk's end came through. Here the
// relay's end in the container is stopped while slk gui ends, and let
// go once the next request is on its way.
test('a request made by hand to a terminal\'s page, after slk gui was stopped, is answered by the terminal\'s slk, though the connection an earlier request left open sees slk gui end only then', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  assert.equal((await app.http({ path: '/' })).status, 404);
  const relays = (signal) => w.exec(['sh', '-c', `for p in /proc/[0-9]*; do [ "$(cat $p/comm 2>/dev/null)" = socat ] && kill -${signal} "\${p#/proc/}"; done; true`]);
  await relays('STOP');
  await app.stop();

  const tui = await w.terminal({ page: true });
  await tui.until((s) => s.includes('Connected'), 'the status bar saying Connected');
  const own = new URL((await tui.openPage()).wayIn);
  const asked = w.page.http({ path: own.pathname, host: 'localhost' });
  await relays('CONT');
  assert.equal((await asked).status, 200, 'the terminal\'s page answers');
});

test('page.key presses a modifier alone, down and up with no text, hands on a character and a key the driver names, and refuses any other name: the driver would type it as text', async () => {
  // No Chrome: what the door asks of the driver, written down.
  const asked = [];
  const driver = {
    open: async () => {},
    js: async () => 0,
    cdp: async (method, params) => (asked.push([method, params]), {}),
    key: async (...args) => asked.push(['key', ...args]),
    seen: async () => asked.push(['seen']),
    ended: async () => asked.push(['ended']),
    keepsLayerRule: async (what) => asked.push(['keepsLayerRule', what]),
  };
  const page = await openPage(driver, { page: { port: 5555 }, slack: { summary: () => 'none' } }, { wayIn: 'http://t3slack-agent.localhost:5555/token/', log: async () => '' });
  const asks = async (act) => {
    asked.length = 0;
    await act();
    return [...asked];
  };

  // A modifier alone: the page is seen first, as before every key, then
  // the key goes down with its own flag and comes up with none, with no
  // text on either, and the driver's own key() is not asked.
  const alone = { Shift: ['ShiftLeft', 16, 1, 8], Control: ['ControlLeft', 17, 1, 2], Meta: ['MetaLeft', 91, 1, 4], Alt: ['AltLeft', 18, 1, 1], CapsLock: ['CapsLock', 20, 0, 0] };
  assert.deepEqual(MODIFIERS_ALONE, Object.keys(alone));
  for (const [key, [code, windowsVirtualKeyCode, location, modifiers]] of Object.entries(alone)) {
    const press = { key, code, windowsVirtualKeyCode, location };
    assert.deepEqual(await asks(() => page.key(key)), [['seen'], ['Input.dispatchKeyEvent', { type: 'rawKeyDown', ...press, modifiers }], ['Input.dispatchKeyEvent', { type: 'keyUp', ...press, modifiers: 0 }], ['ended'], ['keepsLayerRule', `key ${key}`]], key);
    // Alone is alone: with another key held it is refused.
    await assert.rejects(asks(() => page.key(key, { shift: true })), (e) => e.message === `page.key('${key}') is ${key} pressed and let go alone, and takes no options: {"shift":true} was given, and no key was pressed`, key);
    assert.deepEqual(asked, []);
  }

  // A character and a key the driver names go to the driver's key() as
  // they came.
  for (const k of ['a', 'A', '7', ' ', '?', 'é', ...NAMED_KEYS]) assert.deepEqual(await asks(() => page.key(k, { shift: true })), [['key', k, { shift: true }]], k);
  // The names are the driver's own, all of them: its key() types any
  // other name as text (tools/pagetest/lib.mjs, KEYS).
  const [, table] = /\nconst KEYS = \{\n([\s\S]*?)\n\};/.exec(fs.readFileSync(path.join(repo, 'tools/pagetest/lib.mjs'), 'utf8'));
  assert.deepEqual([...table.matchAll(/(\w+|' '): \[/g)].map((m) => (m[1] === "' '" ? ' ' : m[1])).sort(), [...NAMED_KEYS].sort());

  // Any other name is refused, and nothing is asked of the driver.
  for (const k of ['Delete', 'F1', 'Cmd', 'Command', 'Option', 'Ctrl', 'shift', 'ShiftLeft', 'Shift ', 'Space', 'ab', '', undefined, null, 7]) {
    await assert.rejects(asks(() => page.key(k)), (e) => e.message === `page.key takes one character, a key the driver names (${NAMED_KEYS.map((n) => (n === ' ' ? "' '" : n)).join(', ')}) or a modifier alone (Shift, Control, Meta, Alt, CapsLock), not ${JSON.stringify(k)}: the driver types a name it does not know as text, and no key was pressed`, String(k));
    assert.deepEqual(asked, [], String(k));
  }
});
