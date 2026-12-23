// What a test may ask for in an slk container. The container is sealed
// by how docker started it, and a command there is started by docker
// too: a test gives it variables and input, and nothing of docker's own.
// The two variables that say where slk's page answers are the world's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inside } from '../inside.mjs';
import { world } from '../world.mjs';

test('a command in an slk container takes variables, and a flag of docker\'s is refused', async (t) => {
  const w = await world(t, { slks: 2 });
  for (const seat of [w, w.second]) {
    await assert.rejects(async () => seat.exec(['id'], { flags: ['--privileged'] }), /exec takes env, detach, input, allowFail and timeout, not flags/);
    await assert.rejects(async () => seat.exec(['id'], { privileged: true, user: 'root' }), /not privileged, user/);
    assert.equal((await seat.exec(['sh', '-c', 'echo "$GREETING"'], { env: { GREETING: 'two words' } })).stdout, 'two words\n');
    assert.match((await seat.exec(['grep', 'CapEff', '/proc/self/status'])).stdout, /^CapEff:\s+0+\n$/, 'a command there holds no capability');
  }
  await w.exec(['sh', '-c', `sleep 0.3; echo late >${w.paths.work}/detached`], { detach: true });
  assert.equal(await w.read(`${w.paths.work}/detached`), undefined, 'a detached command is not waited for');
  const end = Date.now() + 5000;
  while ((await w.read(`${w.paths.work}/detached`)) !== 'late\n' && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  assert.equal(await w.read(`${w.paths.work}/detached`), 'late\n');
});

test('a command given an empty input has no input of docker\'s to wait on, and one given text reads that text', async (t) => {
  const w = await world(t);
  // docker has been seen to end an empty input without closing it: the
  // command then waited on its input for good, after exec had returned.
  assert.equal((await w.exec(['readlink', '/proc/self/fd/0'], { input: '' })).stdout, '/dev/null\n', 'what a command given an empty input reads from');
  assert.equal((await w.exec(['cat'], { input: '' })).stdout, '', 'it reads the end of its input at once');
  assert.equal((await w.exec(['cat'], { input: 'a line\n' })).stdout, 'a line\n');
  await w.write(`${w.paths.work}/empty`, '');
  assert.equal(await w.read(`${w.paths.work}/empty`), '', 'an empty file is written');
});

test('a test\'s variables for slk cannot name the role or the page\'s address', async (t) => {
  const w = await world(t);
  for (const env of [{ SLK_ROLE: 'user' }, { SLK_THREAD_PAGE_ADDR: 'localhost:7740' }]) {
    const refused = new RegExp(`env names ${Object.keys(env)[0]}: a world sets SLK_ROLE and SLK_THREAD_PAGE_ADDR itself`);
    await assert.rejects(async () => w.slk(['gui', '--help'], { env }), refused);
    await assert.rejects(async () => w.gui({ env }), refused);
    await assert.rejects(async () => w.terminal({ env }), refused);
    await assert.rejects(async () => w.terminal({ page: true, env }), refused);
  }
  // A command of the test's own that names either is refused too, in its
  // words or among its variables: that is how a test would start slk gui
  // in the user role by hand.
  const tui = await w.terminal();
  for (const name of ['SLK_ROLE', 'SLK_THREAD_PAGE_ADDR']) {
    const refused = new RegExp(`exec names ${name}: a world sets SLK_ROLE and SLK_THREAD_PAGE_ADDR itself`);
    await assert.rejects(async () => w.exec(['sh', '-c', `${name}=user /slk/slk gui --help`]), refused);
    await assert.rejects(async () => w.exec(['true'], { env: { [name]: 'user' } }), refused);
    await assert.rejects(async () => w.exec(['true'], { env: { OTHER: `${name}=user` } }), refused);
    await assert.rejects(async () => tui.tmux(['new-window', `${name}=user /slk/slk gui`]), refused);
  }
  assert.equal(w.page, undefined, 'no page port was opened for a refused slk gui');
  assert.equal((await w.slk(['gui', '--help'], { env: { NO_COLOR: '1' } })).code, 0, 'another variable is the test\'s to give');
});

test('a world hands a test no way to docker of the harness\'s own: it makes nothing in docker, and holds neither the run\'s ledger nor its labels', async (t) => {
  const w = await world(t);
  const held = Object.entries(w).filter(([name, value]) => ['make', 'ledger', 'labels'].includes(name) || (Array.isArray(value) && value.includes('--label')) || value?.constructor?.name === 'Ledger').map(([name]) => `w.${name}`);
  assert.deepEqual(held, []);
});

test('the doctor fails an slk gui that answers at the user role\'s name behind the page\'s port', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  await app.stop();
  // What no door of the world starts: slk gui in the user role, by a
  // command that sets the role itself.
  const pid = `${w.paths.work}/user-gui.pid`;
  await inside(w).exec(['sh', '-c', `cd ${w.paths.work} && echo $$ >${pid} && exec /slk/slk gui --no-open >user-gui.out 2>&1`], { detach: true, env: { SLK_ROLE: 'user', SLK_THREAD_PAGE_ADDR: `localhost:${app.port}` } });
  const answer = async (status) => {
    const end = Date.now() + 10_000;
    while ((await w.page.ask('t3slack.localhost')) !== status && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    return w.page.ask('t3slack.localhost');
  };
  assert.equal(await answer(404), 404, 'slk gui answers at the user role\'s name');
  const lines = (await w.examine({ full: false })).lines.filter((l) => l.includes(' page: '));
  await w.exec(['sh', '-c', `kill "$(cat ${pid})"`]);
  assert.equal(await answer(0), 0, 'it is gone before the test ends');
  assert.ok(lines.some((l) => l.startsWith('FAIL') && l.includes('the user role\'s name')), lines.join('\n'));
});
