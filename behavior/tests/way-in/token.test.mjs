// way-in, section 1.1 of the catalogue: the token file, the same address
// after a restart, --new-token, and the token in no output.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { COOKIE, NAME, TOKEN, dataFile, squat, start, stat, tokenOf } from './app.mjs';

// What a browser keeps of the way in's answer: the cookie, as it sends it.
const cookieOf = (answer) => (answer.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');
const asThePage = (cookie) => ({ Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' });

behavior('way-in/token-file-owner-only', 'at its first start slk gui makes gui-token a plain file of mode 0600 holding one token of 26 characters from A to Z and 2 to 7 and a newline, and whenever a file of that name is there it has that mode and the whole token', async (t) => {
  const w = await world(t);
  const file = dataFile(w, 'gui-token');
  assert.equal(await stat(w, file), undefined, 'no gui-token before the first start');

  // Another program looks at the name as fast as it can, from before the
  // start until the app serves, and writes down each mode and length it
  // met there.
  const seen = `${w.paths.work}/token-file-seen`;
  const watch = [
    'import os, stat, sys',
    'seen = set()',
    'while not os.path.exists(sys.argv[2] + ".stop"):',
    '    try:',
    '        st = os.lstat(sys.argv[1])',
    '        data = open(sys.argv[1], "rb").read()',
    '    except OSError:',
    '        continue',
    '    seen.add("%o %s %d bytes" % (stat.S_IMODE(st.st_mode), "plain" if stat.S_ISREG(st.st_mode) else "not plain", len(data)))',
    'open(sys.argv[2], "w").write("\\n".join(sorted(seen)))',
  ].join('\n');
  await w.exec(['python3', '-c', watch, file, seen], { detach: true });

  await start(w).serving();
  await w.write(`${seen}.stop`, '');
  const met = await until(() => w.read(seen), 'what the other program met at the name gui-token');

  assert.equal(await stat(w, file), '600 regular file', 'gui-token is a plain file of mode 0600');
  assert.match(await w.read(file), /^[A-Z2-7]{26}\n$/, 'gui-token holds one token of 26 characters from A to Z and 2 to 7, and a newline');
  assert.equal(met, '600 plain 27 bytes', 'whenever a file of that name was there, it had mode 0600 and the whole token');
});

behavior('way-in/unsafe-token-file-replaced', 'a gui-token that is readable by group or others, a link to another file, empty, not one token (too short, too long, lower case) or larger than 256 bytes is replaced at the start by a new plain file of mode 0600 with a new token, and the way in built from the old text answers 404; a folder there stops slk gui with exit 1', async (t) => {
  const w = await world(t);
  const file = dataFile(w, 'gui-token');
  const elsewhere = `${w.paths.work}/a-token-elsewhere`;
  const valid = 'ABCDEFGHIJKLMNOPQRSTUVWX23';
  assert.match(valid, TOKEN);
  const plain = (text, mode) => async () => {
    await w.write(file, text);
    await w.exec(['chmod', mode, file]);
  };
  const cases = [
    ['readable by group', plain(`${valid}\n`, '640'), valid],
    ['readable by others', plain(`${valid}\n`, '604'), valid],
    ['a link to another file', async () => {
      await w.write(elsewhere, `${valid}\n`);
      await w.exec(['chmod', '600', elsewhere]);
      await w.exec(['ln', '-sf', elsewhere, file]);
    }, valid],
    ['empty', plain('', '600'), ''],
    ['too short', plain(`${valid.slice(1)}\n`, '600'), valid.slice(1)],
    ['too long', plain(`${valid}A\n`, '600'), `${valid}A`],
    ['in lower case', plain(`${valid.toLowerCase()}\n`, '600'), valid.toLowerCase()],
    ['larger than 256 bytes', plain(`${valid}${'\n'.repeat(300)}`, '600'), valid],
  ];
  for (const [what, make, old] of cases) {
    await w.exec(['rm', '-rf', file]);
    await make();
    const app = await start(w).serving(`slk gui serving, gui-token being ${what}`);
    const now = await tokenOf(w);
    assert.ok(TOKEN.test(now) && now !== old, `gui-token ${what}: a new token, not the text the file held`);
    assert.equal(await stat(w, file), '600 regular file', `gui-token ${what}: a new plain file of mode 0600`);
    if (old) assert.equal((await app.ask({ path: `/${old}/` })).status, 404, `gui-token ${what}: the way in built from the old text answers 404`);
    assert.equal((await app.ask({ path: `/${now}/` })).status, 303, `gui-token ${what}: the new token's way in lets in`);
    await app.signal('INT');
  }
  assert.equal(await w.read(elsewhere), `${valid}\n`, 'the file the link named is as it was');

  await w.exec(['rm', '-rf', file]);
  await w.exec(['mkdir', file]);
  const folder = start(w);
  const end = await folder.ended('slk gui giving up, gui-token being a folder');
  assert.equal(end.code, 1, 'gui-token a folder: exit 1');
  assert.match(end.stderr, /^slk gui: \S/, 'gui-token a folder: an error on stderr');
  assert.ok((await folder.ask()).refused, 'gui-token a folder: nothing is served');
});

behavior('way-in/same-address-after-restart', 'started again on the same data folder and config, after an interrupt and after a kill, slk gui has the port and the token from before: gui-token holds the same bytes, the way in lets in and a request with the old cookie is served', async (t) => {
  const w = await world(t, { config: { 'config.toml': '[gui]\nport = 18200\n' } });
  const first = await start(w, { port: 18200 }).serving();
  const bytes = await w.read(dataFile(w, 'gui-token'));
  const token = bytes.trim();
  const cookie = cookieOf(await first.ask({ path: `/${token}/` }));
  assert.match(cookie, new RegExp(`^${COOKIE}=\\S+$`));
  assert.equal((await first.ask({ headers: asThePage(cookie) })).status, 200, 'the cookie opens the app at the first start');

  for (const signal of ['INT', 'KILL']) {
    await first.signal(signal);
    await until(async () => (await first.ask()).refused, `slk gui gone after SIG${signal}`);
    const again = await start(w, { port: 18200 }).serving(`slk gui serving at port 18200 again, after SIG${signal}`);
    assert.equal(await w.read(dataFile(w, 'gui-token')), bytes, `after SIG${signal}: gui-token holds the same bytes`);
    assert.equal(await w.read(dataFile(w, 'gui-address')), `${NAME}:18200\n`, `after SIG${signal}: the same address`);
    assert.equal((await again.ask({ path: `/${token}/` })).status, 303, `after SIG${signal}: the way in from before lets in`);
    assert.equal((await again.ask({ headers: asThePage(cookie) })).status, 200, `after SIG${signal}: a request with the old cookie is served`);
  }
});

behavior('way-in/new-token-rotates', 'with no slk gui running, slk gui --new-token exits 0, serves nothing, says "slk gui has a new address. The old one no longer opens T3Slack; …" and prints neither token, and gui-token holds a new token at mode 0600; at the next start the old way in answers 404 with no cookie set and a request with a cookie from before answers 404', async (t) => {
  const w = await world(t);
  const before = await start(w).serving();
  const old = await tokenOf(w);
  const cookie = cookieOf(await before.ask({ path: `/${old}/` }));
  assert.equal((await before.ask({ headers: asThePage(cookie) })).status, 200, 'the cookie opens the app before the rotation');
  await before.signal('INT');

  const rotate = await w.slk(['gui', '--new-token']);
  assert.equal(rotate.code, 0, 'slk gui --new-token: exit 0');
  assert.match(rotate.stdout, /^slk gui has a new address\. The old one no longer opens T3Slack; .+\n$/, 'it says "slk gui has a new address. The old one no longer opens T3Slack; …"');
  assert.equal(rotate.stderr, '');
  const now = await tokenOf(w);
  assert.ok(TOKEN.test(now) && now !== old, 'gui-token holds a new token');
  assert.equal(await stat(w, dataFile(w, 'gui-token')), '600 regular file', 'at mode 0600');
  for (const token of [old, now]) assert.ok(!rotate.stdout.includes(token), 'neither the old nor the new token is printed');
  assert.ok((await before.ask()).refused, 'it serves nothing');
  assert.equal(await w.read(dataFile(w, 'gui-address')), undefined, 'and leaves no gui-address');

  const after = await start(w).serving();
  const wayIn = await after.ask({ path: `/${old}/` });
  assert.equal(wayIn.status, 404, 'at the next start the old way in answers 404');
  assert.equal(wayIn.headers['set-cookie'], undefined, 'with no cookie set');
  assert.equal((await after.ask({ headers: asThePage(cookie) })).status, 404, 'a request with a cookie from before answers 404');
  assert.equal((await after.ask({ path: `/${now}/` })).status, 303, 'the new way in lets in');
});

behavior('way-in/new-token-refused-while-running', 'while slk gui runs, slk gui --new-token exits 1 saying "slk gui is running. Stop it first, then run slk gui --new-token again: a running app keeps the address it started with.", gui-token is unchanged and the running app still serves its way in', async (t) => {
  const w = await world(t);
  const app = await start(w).serving();
  const bytes = await w.read(dataFile(w, 'gui-token'));

  const rotate = await w.slk(['gui', '--new-token']);
  assert.equal(rotate.code, 1, 'slk gui --new-token while slk gui runs: exit 1');
  assert.equal(rotate.stderr, 'slk gui is running. Stop it first, then run slk gui --new-token again: a running app keeps the address it started with.\n', 'stderr says to stop it first');
  assert.equal(rotate.stdout, '');
  assert.equal(await w.read(dataFile(w, 'gui-token')), bytes, 'gui-token is unchanged');
  assert.equal((await app.ask({ path: `/${bytes.trim()}/` })).status, 303, 'the running app still serves its way in');
});

behavior('way-in/token-in-no-output', 'the token is in nothing slk gui or a pane\'s w wrote but gui-token and the spool\'s url- file: not in stdout, stderr, the debug log, an argument list or any other file, on a clean start, a second one, --new-token, a taken port, an unreadable config, no workspace, and an opener that fails', async (t) => {
  const w = await world(t);
  const spool = `${w.paths.work}/spool`;
  await w.exec(['mkdir', '-p', spool]);
  const browser = await w.recorder('browser');
  const debug = { SLK_DEBUG: '1' };
  // Every token gui-token has held, in a file outside the volume.
  const known = '/run/way-in-tokens';
  const tokens = [];
  const note = async () => {
    const token = await tokenOf(w);
    assert.match(token, TOKEN);
    if (!tokens.includes(token)) tokens.push(token);
    await w.write(known, `${tokens.join('\n')}\n`);
  };
  // Where a token is now: every file of the volume, and the argument list
  // and variables of every program that runs in the container.
  const allowed = (file) => file === dataFile(w, 'gui-token') || file.startsWith(`${spool}/url-`);
  const clean = async (what, ...outputs) => {
    await note();
    for (const out of outputs) for (const token of tokens) assert.ok(!`${out.stdout}${out.stderr}`.includes(token), `${what}: the token is in its stdout or stderr`);
    const found = (await w.exec(['sh', '-c', `grep -rlaF -f ${known} /state /proc/[0-9]*/cmdline /proc/[0-9]*/environ 2>/dev/null; true`])).stdout.split('\n').filter(Boolean);
    assert.deepEqual(found.filter((file) => !allowed(file)), [], `${what}: the token is in a file, an argument list or a variable that is neither gui-token nor the spool's url- file`);
    for (const call of await browser.calls()) for (const token of tokens) assert.ok(!call.join(' ').includes(token), `${what}: the token is in the argument list of the browser slk ran`);
    return found;
  };

  // A clean start, which opens the way in through the spool.
  const app = await start(w, { args: [], env: { ...debug, SLK_SPOOL_DIR: spool } }).serving();
  const spooled = await until(async () => (await w.exec(['sh', '-c', `cat ${spool}/url-* 2>/dev/null; true`])).stdout, 'the way in, in the spool');
  await note();
  assert.equal(spooled, `http://${app.host}/${tokens[0]}/\n`);
  const found = await clean('a clean start');
  assert.ok(found.includes(dataFile(w, 'gui-token')) && found.some((file) => file.startsWith(`${spool}/url-`)), 'the search does find the token where it may be');
  assert.match((await w.read(`${w.paths.work}/slk-debug.log`)) || '', /slk debug session started/, 'and the debug log is written');

  // A second one, and --new-token, while it runs.
  await clean('a second slk gui', await w.slk(['gui'], { env: debug }), await w.slk(['gui', '--no-open'], { env: debug }));
  await clean('slk gui --new-token while it runs', await w.slk(['gui', '--new-token'], { env: debug }));

  // w in a pane, which opens the running app.
  const tui = await w.terminal({ env: { ...debug, SLK_SPOOL_DIR: spool, BROWSER: browser.path } });
  await tui.until((s) => s.includes('Connected'), '"Connected" in the pane');
  await tui.keys('w');
  await until(async () => Number((await w.exec(['sh', '-c', `ls ${spool} | wc -l`])).stdout) === 2, 'the way in spooled a second time, by the pane\'s w');
  // The pane's screen, for as long as a message of slk's stands (3 s).
  await stays(async () => {
    const screen = await tui.screen();
    return tokens.every((token) => !screen.includes(token));
  }, 'w in a pane, with the app running: the token is nowhere on the pane\'s screen', 3000);
  await clean('w in a pane, with the app running');
  await tui.stop();
  await clean('the app, interrupted', await app.signal('INT'));

  // A taken port.
  const other = await squat(w, 'AF_INET', '127.0.0.1', 7740);
  await clean('a taken port', await start(w, { env: debug }).ended('slk gui giving up, its port being taken'));
  assert.deepEqual(await other.sent(), []);
  await other.stop();
  await until(async () => (await app.ask()).refused, 'the port free again');

  // An opener that fails: the spool is no folder.
  const failing = await start(w, { args: [], env: { ...debug, SLK_SPOOL_DIR: `${spool}/none/at/all` } }).serving();
  await clean('an opener that fails');
  await clean('an opener that fails, interrupted', await failing.signal('INT'));

  // --new-token, an unreadable config, no workspace.
  await clean('slk gui --new-token', await w.slk(['gui', '--new-token'], { env: debug }));
  assert.equal(tokens.length, 2, 'the token was rotated');
  await w.write(`${w.paths.config}/config.toml`, '[gui\n');
  await clean('an unreadable config', await w.slk(['gui', '--no-open'], { env: debug }));
  await w.exec(['rm', `${w.paths.config}/config.toml`]);
  await w.exec(['sh', '-c', 'rm -r "$1"/tokens', 'sh', w.paths.data]);
  await clean('no workspace', await w.slk(['gui', '--no-open'], { env: debug }));
});
