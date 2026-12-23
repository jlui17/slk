// way-in, section 1.1 of the catalogue: the command `slk gui`, its
// address, its port, and one at a time a data folder.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { NAME, TOKEN, ask, dataFile, locked, look, squat, start, stat, tokenOf } from './app.mjs';

const said = (app) => `slk gui: T3Slack is at http://${app.host}/ (open it with w in any slk). Ctrl+C stops it.\n`;

behavior('way-in/gui-serves-and-says-its-address', 'slk gui --no-open says one line on stdout, "slk gui: T3Slack is at http://<the app\'s name>/ (open it with w in any slk). Ctrl+C stops it.", with no token in it and nothing before or after it, reads nothing from stdin, answers the way in with 303, and runs until it is interrupted', async (t) => {
  const w = await world(t);
  // Its stdin holds what a terminal's slk would end on: q, a command to
  // quit, Ctrl+C, Ctrl+D, and then the end of the input.
  const app = await start(w, { input: 'q\n:q\n\u0003\u0004' }).serving();
  const token = await tokenOf(w);
  assert.match(token, TOKEN, 'gui-token holds the token');

  assert.equal((await app.ask({ path: `/${token}/` })).status, 303, 'GET of the way in answers 303');
  await stays(() => !app.result, 'slk gui running, with stdin read to its end and no interrupt', 1000);

  const end = await app.signal('INT');
  assert.equal(end.stdout, said(app), 'stdout holds the one line, with nothing before or after it');
  assert.ok(!end.stdout.includes(token) && !end.stderr.includes(token), 'no token in what it said');
  assert.ok((await app.ask()).refused, 'interrupted, it serves no more');
});

behavior('way-in/port-from-config', 'slk gui serves at [gui] port when that is a number from 1 to 65535 and at 7740 when it is unset, 0 or over 65535, and a config.toml that is no TOML stops it with exit 1 and "slk gui: loading config: …" on stderr', async (t) => {
  const w = await world(t);
  const config = `${w.paths.config}/config.toml`;
  for (const [what, text, port] of [
    ['a number, 18321', '[gui]\nport = 18321\n', 18321],
    ['unset', '', 7740],
    ['0', '[gui]\nport = 0\n', 7740],
    ['a number over 65535, 70000', '[gui]\nport = 70000\n', 7740],
  ]) {
    await w.write(config, text);
    const app = await start(w, { port }).serving(`slk gui serving at port ${port}, [gui] port being ${what}`);
    assert.equal(await w.read(dataFile(w, 'gui-address')), `${NAME}:${port}\n`, `[gui] port ${what}: gui-address names port ${port}`);
    if (port !== 7740) assert.ok((await ask(w, 7740)).refused, `[gui] port ${what}: nothing listens at 7740`);
    assert.equal((await app.signal('INT')).stdout, said(app), `[gui] port ${what}: stdout names port ${port}`);
  }

  await w.write(config, '[gui\nport = \n');
  const broken = await w.slk(['gui', '--no-open']);
  assert.equal(broken.code, 1, 'a config.toml that is no TOML: exit 1');
  assert.match(broken.stderr, /^slk gui: loading config: \S/, 'a config.toml that is no TOML: stderr says "slk gui: loading config: …"');
  assert.ok((await ask(w, 7740)).refused, 'and nothing is served');
});

behavior('way-in/address-behind-a-relay', 'behind a relay (SLK_THREAD_PAGE_ADDR) slk gui listens on every interface at the relay\'s port and not at [gui] port, names itself the app\'s name at the relay\'s port on stdout and in gui-address, and takes a request whose Host is the relay\'s address as the token form', async (t) => {
  // Not tested: a value of the variable that is not host:port stops slk
  // gui with exit 1. The variable is the world's to set.
  const w = await world(t, { config: { 'config.toml': '[gui]\nport = 18555\n' } });
  const app = await w.gui();
  const relay = app.port;
  assert.notEqual(relay, 18555);

  assert.equal(await w.read(dataFile(w, 'gui-address')), `${NAME}:${relay}\n`, 'gui-address names the app\'s name at the relay\'s port');
  assert.equal(await app.log(), `slk gui: T3Slack is at http://${NAME}:${relay}/ (open it with w in any slk). Ctrl+C stops it.\n`, 'stdout names the app\'s name at the relay\'s port');

  const own = (await w.exec(['hostname', '-i'])).stdout.trim().split(/\s+/)[0];
  assert.equal((await ask(w, relay, { at: own })).status, 404, `it answers at the relay's port on the container's own address (${own}), not on loopback alone`);
  assert.equal((await ask(w, relay, { at: '127.0.0.1' })).status, 404, 'and on loopback');
  assert.ok((await ask(w, 18555)).refused, 'nothing listens at [gui] port');

  const page = await app.http({ path: `/${app.token}/`, host: 'localhost' });
  assert.equal(page.status, 200, 'Host equal to the relay\'s address is the token form: the way in\'s path answers the page');
  assert.match(page.body, /^<!doctype html>/);
});

behavior('way-in/both-loopbacks-and-nothing-else', 'with no relay slk gui answers at 127.0.0.1:<port> and at [::1]:<port>, and a connection to the port at another address of the machine is refused', async (t) => {
  // Not tested: a machine with no ::1, where it takes 127.0.0.1 alone.
  // A container of a world has one and cannot take it away.
  const w = await world(t);
  const app = await start(w).serving();
  assert.equal((await app.ask({ at: '127.0.0.1' })).status, 404, 'slk gui answers at 127.0.0.1');
  const six = await app.ask({ at: '[::1]' });
  assert.equal(six.status, 404, `slk gui answers at [::1] (${six.curl || 'answered'})`);
  const own = (await w.exec(['hostname', '-i'])).stdout.trim().split(/\s+/)[0];
  assert.match(own, /^\d+\.\d+\.\d+\.\d+$/);
  const other = await app.ask({ at: own });
  assert.ok(other.refused, `a connection to the port at another address of the machine (${own}) is refused, not answered with ${other.status}`);
});

behavior('way-in/port-taken-does-not-start', 'with another program listening at 127.0.0.1:<port> or at [::1]:<port>, slk gui exits 1 saying "slk gui: T3Slack could not start at <the app\'s name>: …" on stderr, with the token in neither stream, gui-address gone and nothing sent to the other program', async (t) => {
  const w = await world(t);
  for (const [family, address] of [['AF_INET', '127.0.0.1'], ['AF_INET6', '::1']]) {
    const other = await squat(w, family, address, 7740);
    const app = start(w);
    const end = await app.ended(`slk gui giving up, ${address}:7740 being taken`);
    assert.equal(end.code, 1, `${address} taken: exit 1`);
    assert.match(end.stderr, new RegExp(`^slk gui: T3Slack could not start at ${NAME}:7740: \\S`, 'm'), `${address} taken: stderr says where it could not start`);
    const token = await tokenOf(w);
    assert.match(token, TOKEN);
    assert.ok(!end.stdout.includes(token) && !end.stderr.includes(token), `${address} taken: the token is in neither stream`);
    assert.equal(await w.read(dataFile(w, 'gui-address')), undefined, `${address} taken: gui-address is gone once it has exited`);
    assert.deepEqual(await other.sent(), [], `${address} taken: the other program was sent nothing`);
    await other.stop();
    await until(async () => (await ask(w, 7740, { at: address === '::1' ? '[::1]' : address })).refused, `${address}:7740 free again`);
  }
});

behavior('way-in/second-gui-refused', 'a second slk gui on the data folder, with or without --no-open, exits 1 saying "slk gui runs already, at http://<host>:<port>/. Open it with w in any slk." ("at its address" when gui-address is not there yet), prints no token, leaves gui-token and gui-address as they are, and the first keeps serving', async (t) => {
  const w = await world(t);
  const first = await start(w).serving();
  const token = await tokenOf(w);
  const files = async () => (await w.exec(['sh', '-c', 'cd "$1" && stat -c "%n %i %Y %a" gui-token gui-address && cat gui-token gui-address', 'sh', w.paths.data])).stdout;
  const before = await files();

  for (const args of [['gui', '--no-open'], ['gui']]) {
    const second = await w.slk(args);
    assert.equal(second.code, 1, `slk ${args.join(' ')}: exit 1`);
    assert.equal(second.stderr, `slk gui runs already, at http://${first.host}/. Open it with w in any slk.\n`, `slk ${args.join(' ')}: stderr says where the first runs`);
    assert.equal(second.stdout, '', `slk ${args.join(' ')}: nothing on stdout`);
    assert.ok(!second.stderr.includes(token), `slk ${args.join(' ')}: no token in its output`);
    assert.equal(await files(), before, `slk ${args.join(' ')}: gui-token and gui-address are the same files, unchanged`);
    assert.equal((await first.ask({ path: `/${token}/` })).status, 303, `slk ${args.join(' ')}: the first keeps serving its way in`);
  }

  // The lock held and no gui-address yet: a first one that has not come
  // as far as writing it.
  await first.signal('INT');
  assert.equal(await w.read(dataFile(w, 'gui-address')), undefined);
  await w.exec(['flock', dataFile(w, 'gui.lock'), 'sleep', '60'], { detach: true });
  await until(() => locked(w), 'the lock on gui.lock held again');
  const early = await w.slk(['gui', '--no-open']);
  assert.equal(early.code, 1);
  assert.equal(early.stderr, 'slk gui runs already, at its address. Open it with w in any slk.\n', 'with no gui-address yet it says "at its address"');
});

behavior('way-in/help-and-unknown-argument', 'slk gui --help, -h and help print the usage on stdout and exit 0, an unknown argument prints "slk gui: unknown argument "<it>"" and the usage on stderr and exits 2, and neither starts anything, takes the lock or writes a file, whether or not slk gui runs', async (t) => {
  const w = await world(t);
  const folder = async () => (await w.exec(['sh', '-c', 'find "$1" | sort', 'sh', w.paths.data])).stdout;
  const before = await folder();
  let usage;
  const tried = async (where) => {
    for (const arg of ['--help', '-h', 'help']) {
      const help = await w.slk(['gui', arg]);
      assert.equal(help.code, 0, `slk gui ${arg} ${where}: exit 0`);
      assert.equal(help.stderr, '', `slk gui ${arg} ${where}: nothing on stderr`);
      assert.match(help.stdout, /^Usage: slk gui /, `slk gui ${arg} ${where}: the usage on stdout`);
      assert.match(help.stdout, /http:\/\/\S+:<port>\/(?!<)/, `slk gui ${arg} ${where}: the usage names the short address`);
      assert.match(help.stdout, /http:\/\/\S+:<port>\/<token>\//, `slk gui ${arg} ${where}: the usage names the way in`);
      usage = help.stdout;
    }
    for (const arg of ['--frob', 'serve', '--no-open=1']) {
      const unknown = await w.slk(['gui', arg]);
      assert.equal(unknown.code, 2, `slk gui ${arg} ${where}: an unknown argument exits 2`);
      assert.equal(unknown.stderr, `slk gui: unknown argument "${arg}"\n${usage}`, `slk gui ${arg} ${where}: stderr names the argument, then the usage`);
      assert.equal(unknown.stdout, '', `slk gui ${arg} ${where}: nothing on stdout`);
    }
    // An unknown argument beside a known one is refused all the same.
    assert.equal((await w.slk(['gui', '--no-open', '--frob'])).code, 2, `slk gui --no-open --frob ${where}: exit 2`);
  };

  await tried('on a folder no slk gui ran on');
  assert.equal(await folder(), before, 'no file was written: no lock, no token, no address');

  const app = await start(w).serving();
  const running = await folder();
  await tried('while slk gui runs');
  assert.equal(await folder(), running, 'while slk gui runs, no file was written or removed');
  assert.equal((await app.ask()).status, 404, 'and slk gui serves on');
});

behavior('way-in/no-workspace-exits', 'on a data folder with no workspace token file, slk gui exits 1 with "slk gui: no workspace is set up; add one with slk --add-workspace, then start slk gui again" on stderr, asks nothing, and gui-address is gone when it has exited', async (t) => {
  const w = await world(t);
  await w.exec(['sh', '-c', 'rm -r "$1"/tokens', 'sh', w.paths.data]);
  // Its stdin is open and holds an answer, should it ask anything.
  const app = start(w, { input: 'y\n' });
  const end = await app.ended('slk gui exiting, with no workspace set up');
  assert.equal(end.stderr, 'slk gui: no workspace is set up; add one with slk --add-workspace, then start slk gui again\n', 'stderr says to add a workspace, and nothing else');
  assert.equal(end.code, 1, 'exit 1');
  assert.doesNotMatch(end.stdout, /\?|\[y\/n\]|token|cookie/i, 'it asks nothing on stdout');
  assert.equal(await w.read(dataFile(w, 'gui-address')), undefined, 'gui-address is gone when it has exited');
  assert.equal(w.slack.requests.length, 0, 'and Slack was asked nothing');
});

behavior('way-in/address-file-while-running', 'while slk gui runs gui-address holds the app\'s name and a newline at mode 0600 with no token, and gui.lock is locked; after an interrupt the file is gone and the lock is free', async (t) => {
  const w = await world(t);
  assert.equal(await locked(w), false, 'before it starts, nothing holds gui.lock');
  const app = await start(w).serving();
  const token = await tokenOf(w);

  const address = await w.read(dataFile(w, 'gui-address'));
  assert.equal(address, `${app.host}\n`, 'while it runs, gui-address holds the app\'s name and a newline');
  assert.ok(!address.includes(token), 'with no token');
  assert.equal(await stat(w, dataFile(w, 'gui-address')), '600 regular file', 'at mode 0600');
  assert.equal(await locked(w), true, 'while it runs, gui.lock is locked');

  await app.signal('INT');
  assert.equal(await w.read(dataFile(w, 'gui-address')), undefined, 'after the interrupt, gui-address is gone');
  assert.equal(await locked(w), false, 'after the interrupt, gui.lock is free');
});

behavior('way-in/gui-waits-out-a-panes-look', 'started while another program holds the lock on gui.lock for a moment, as a pane\'s w does to look whether the app runs, slk gui starts and serves and does not exit saying one runs already', async (t) => {
  const w = await world(t);
  // The other program lets go 50 ms after slk gui first reached for the
  // lock. slk gui tries the lock again for about two tenths of a second.
  const other = await look(w, 50);
  const app = await start(w).serving('slk gui serving, once the other program let go of the lock');
  assert.equal(await other.state(), 'held let go');
  assert.equal(app.result, undefined, 'it did not exit');
  assert.equal(await locked(w), true, 'and the lock is slk gui\'s now');
});
