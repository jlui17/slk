// way-in: t3slack, the command a shell runs beside slk gui. It reaches
// the app by a socket file in the data folder, not by the page's port,
// so every test here runs the command in slk's own container and looks
// at what it prints, at the cache, at what slk asked Slack, and at the
// page's parts read by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { dataFile, stat } from './app.mjs';
import { asPage, byHand, line, linkTo, pins, ready, t3slack, threads, workspace, written } from './t3slack.mjs';

const TEAM = 'T0KIOSK';

behavior('way-in/t3slack-pin-pins-and-groups', 'beside a running slk gui, "slk gui t3slack pin --group reviews <link> <link>" pins both threads, one of which slk never showed, and puts them in one thread group: with --dry-run it prints "would pin" for each and writes nothing; the run prints "pinned" for each, then the counts, and exits 0; "t3slack threads" then lists both in the group; a second run prints "already pinned" for both and writes nothing; and nothing of it changes anything at Slack', async (t) => {
  const w = await world(t, { workspace: workspace() });
  await w.gui();
  const { site, checklist } = threads(w);
  await ready(w, site.link, checklist.link);
  const asked = w.slack.requests.length;

  const dry = await t3slack(w, 'pin', '--group', 'reviews', '--dry-run', site.link, checklist.link);
  t.diagnostic(`$ t3slack pin --group reviews --dry-run <link 1> <link 2>   (exit ${dry.code})\n${dry.stdout}${dry.stderr}`);
  assert.equal(dry.stdout, line('would pin', TEAM, site.channel, site.thread, 'reviews') + line('would pin', TEAM, checklist.channel, checklist.thread, 'reviews') + 'would pin 2 threads, would group 0, 0 already pinned\n', 'a dry run prints the plan');
  assert.equal(dry.code, 0, 'a dry run exits 0');
  await stays(async () => (await pins(w)).length === 0, 'a dry run pins nothing', 1500);

  const run = await t3slack(w, 'pin', '--group', 'reviews', site.link, checklist.link);
  t.diagnostic(`$ t3slack pin --group reviews <link 1> <link 2>   (exit ${run.code})\n${run.stdout}${run.stderr}`);
  assert.equal(run.stdout, line('pinned', TEAM, site.channel, site.thread, 'reviews') + line('pinned', TEAM, checklist.channel, checklist.thread, 'reviews') + 'pinned 2 threads, grouped 0, 0 already pinned\n', 'the run prints a line per thread and the counts');
  assert.equal(run.code, 0, 'the run exits 0');
  const rows = await pins(w);
  assert.deepEqual(rows.map((r) => [r.channel_id, r.thread_ts, r.group_name]).sort(), [[site.channel, site.thread, 'reviews'], [checklist.channel, checklist.thread, 'reviews']].sort(), 'the cache holds both pins, in the one group');

  const list = await t3slack(w, 'threads');
  t.diagnostic(`$ t3slack threads   (exit ${list.code})\n${list.stdout}${list.stderr}`);
  const listed = list.stdout.split('\n').filter(Boolean).map((l) => l.split('\t'));
  assert.deepEqual(listed.map((f) => f.slice(1, 5)).sort(), [[TEAM, site.channel, site.thread, 'reviews'], [TEAM, checklist.channel, checklist.thread, 'reviews']].sort(), 't3slack threads lists both threads in the group');
  assert.ok(listed.every((f) => f.length === 6 && ['needs', 'list', 'working', 'snoozed', 'settled'].includes(f[0])), `each line of t3slack threads has six fields, the first a state: ${list.stdout}`);
  assert.deepEqual(listed.map((f) => f[5]).sort(), [site.text, checklist.text].sort(), 'each line ends with the thread\'s title');

  const again = await t3slack(w, 'pin', '--group', 'reviews', site.link, checklist.link);
  t.diagnostic(`$ t3slack pin --group reviews <link 1> <link 2>   (a second run, exit ${again.code})\n${again.stdout}${again.stderr}`);
  assert.equal(again.stdout, line('already pinned', TEAM, site.channel, site.thread, 'reviews') + line('already pinned', TEAM, checklist.channel, checklist.thread, 'reviews') + 'pinned 0 threads, grouped 0, 2 already pinned\n', 'a second run says both are pinned already');
  assert.deepEqual(await pins(w), rows, 'a second run leaves the cache\'s rows as they were');

  t.diagnostic(`slk asked Slack, from the dry run on: ${[...new Set(w.slack.requests.slice(asked).map((r) => r.method))].join(', ') || 'nothing'}`);
  assert.deepEqual(written(w, asked), [], 'the pins changed nothing at Slack');
});

behavior('way-in/t3slack-pin-keeps-a-pinned-threads-state', 'a thread that is pinned and settled keeps every column of its pin when "t3slack pin --group reviews <its link>" puts it in a group: only its group changes, the line says "grouped", and "t3slack threads" still lists it as settled', async (t) => {
  const w = await world(t, { workspace: workspace() });
  const app = await w.gui();
  const { site } = threads(w);
  await ready(w, site.link);
  const act = await byHand(w, app);
  await act('pin-thread', { channel: site.channel, thread: site.thread, open: false });
  await until(async () => (await pins(w)).length === 1, 'the thread pinned from the page');
  await act('settle-thread', { channel: site.channel, thread: site.thread });
  const [before] = await until(async () => {
    const rows = await pins(w);
    return rows[0].settled_at > 0 && rows;
  }, 'the pinned thread settled from the page');

  const run = await t3slack(w, 'pin', '--group', 'reviews', site.link);
  t.diagnostic(`$ t3slack pin --group reviews <the settled thread's link>   (exit ${run.code})\n${run.stdout}${run.stderr}`);
  assert.equal(run.stdout, line('grouped', TEAM, site.channel, site.thread, 'reviews') + 'pinned 0 threads, grouped 1, 0 already pinned\n', 'the run says the thread was grouped');
  assert.equal(run.code, 0, 'the run exits 0');
  const [after] = await pins(w);
  assert.equal(after.group_name, 'reviews', 'the pin is in the group');
  assert.deepEqual({ ...after, thread_group: 0, group_name: '' }, { ...before, thread_group: 0, group_name: '' }, 'the pin\'s row is as it was, but for its group');

  const list = await t3slack(w, 'threads');
  t.diagnostic(`$ t3slack threads   (exit ${list.code})\n${list.stdout}${list.stderr}`);
  assert.equal(list.stdout, line('settled', TEAM, site.channel, site.thread, 'reviews', site.text), 't3slack threads lists it as settled, in the group');
});

behavior('way-in/t3slack-pin-names-a-link-it-cannot-pin', '"t3slack pin" with a link to a workspace slk is not signed in to and a link Slack has no message at, among a link it can pin, pins that one, names each of the other two on stderr with its reason, and exits 1', async (t) => {
  const w = await world(t, { workspace: workspace() });
  await w.gui();
  const { site, checklist } = threads(w);
  await ready(w, site.link);
  const elsewhere = 'https://harbourside.slack.com/archives/C0QUAY01/p1765400000000100';
  const gone = linkTo(w, checklist.channel, '1700000000.000900');

  const run = await t3slack(w, 'pin', elsewhere, site.link, gone);
  t.diagnostic(`$ t3slack pin <link to another workspace> <link 1> <link to no message>   (exit ${run.code})\n${run.stdout}${run.stderr}`);
  assert.equal(run.code, 1, 'exit 1 when a link was not pinned');
  assert.equal(run.stdout, line('pinned', TEAM, site.channel, site.thread, '') + 'pinned 1 thread, grouped 0, 0 already pinned, 2 links not pinned\n', 'the link it can pin is pinned, and the counts name the two it cannot');
  const said = run.stderr.split('\n').filter(Boolean);
  assert.equal(said.length, 2, `stderr has one line per link not pinned: ${run.stderr}`);
  assert.ok(said[0].startsWith(`t3slack pin: not pinned: ${elsewhere}: `) && said[0].includes('not signed in'), `the first line names the other workspace's link and why: ${said[0]}`);
  assert.ok(said[1].startsWith(`t3slack pin: not pinned: ${gone}: `) && said[1].includes('so nothing was pinned'), `the second line names the link to no message and why: ${said[1]}`);
  assert.deepEqual((await pins(w)).map((r) => r.thread_ts), [site.thread], 'the cache holds the one pin');
});

behavior('way-in/t3slack-with-no-app-exits-4', 'with no slk gui running, "slk gui t3slack threads" and "slk gui t3slack pin <link>" say on stderr that T3Slack is not running, print nothing on stdout, exit 4, and start no slk gui', async (t) => {
  const w = await world(t, { workspace: workspace() });
  const link = 'https://kiosk-behavior.slack.com/archives/C0GENERAL/p1765400000000100';
  for (const args of [['threads'], ['pin', link]]) {
    const run = await t3slack(w, ...args);
    t.diagnostic(`$ t3slack ${args[0]} …   (no app, exit ${run.code})\n${run.stdout}${run.stderr}`);
    assert.equal(run.code, 4, `t3slack ${args[0]}: with no slk gui running, exit 4`);
    assert.equal(run.stderr, `t3slack ${args[0]}: T3Slack is not running, so nothing was done. Start it (slk gui), then run this again.\n`, `t3slack ${args[0]}: stderr says T3Slack is not running`);
    assert.equal(run.stdout, '', `t3slack ${args[0]}: nothing on stdout`);
  }
  assert.equal(await stat(w, dataFile(w, 'gui-token')), undefined, 'no slk gui was started: the data folder holds no token');
});

behavior('way-in/t3slack-incomplete-command-prints-its-help', 'a t3slack command that is not complete (no command, a pin with no link, a link that is no Slack message link, a command it has not) says what is missing in one line on stderr, then the help of that level, prints nothing on stdout, exits 2 and changes nothing, with slk gui running or not; --help at each level prints that help on stdout and exits 0', async (t) => {
  const w = await world(t, { workspace: workspace() });
  await w.gui();
  const { site } = threads(w);
  await ready(w, site.link);
  const top = await t3slack(w, '--help');
  const pin = await t3slack(w, 'pin', '--help');
  assert.deepEqual([top.code, pin.code, top.stderr, pin.stderr], [0, 0, '', ''], '--help exits 0 and prints nothing on stderr');
  assert.ok(top.stdout.startsWith('t3slack: ') && top.stdout.includes('\nCommands:\n') && top.stdout.includes('\nExit codes:\n'), `t3slack --help prints the command's help: ${top.stdout}`);
  assert.ok(pin.stdout.startsWith('t3slack pin: ') && pin.stdout.includes('\nUsage: t3slack pin ') && pin.stdout.includes('--dry-run'), `t3slack pin --help prints pin's help: ${pin.stdout}`);

  const notALink = `https://kiosk-behavior.slack.com/archives/${site.channel}`;
  for (const [what, args, first, help] of [
    ['no command', [], 't3slack: no command given.', top.stdout],
    ['a pin with no link', ['pin', '--group', 'reviews'], 't3slack pin: no link given. Give one Slack link or more.', pin.stdout],
    ['a link that is no Slack message link', ['pin', site.link, notALink], `t3slack pin: not a link to a Slack message: ${notALink}`, pin.stdout],
    ['a command it has not', ['unpin', site.link], 't3slack: unknown command: unpin', top.stdout],
  ]) {
    const run = await t3slack(w, ...args);
    if (what === 'a pin with no link') t.diagnostic(`$ t3slack pin --group reviews   (exit ${run.code})\n${run.stderr.split('\n').slice(0, 4).join('\n')}\n…`);
    assert.equal(run.code, 2, `${what} exits 2`);
    assert.equal(run.stderr, `${first}\n\n${help}`, `${what}: stderr says what is missing, then the help`);
    assert.equal(run.stdout, '', `${what}: nothing on stdout`);
  }
  assert.deepEqual(await pins(w), [], 'none of them pinned anything');
});

behavior('way-in/t3slack-socket-is-its-users-alone', 'slk gui listens for t3slack on gui.sock in its data folder, a socket of mode 600 in a folder of mode 700, and on no port more than the page\'s; when slk gui is stopped the socket is gone, and t3slack exits 4', async (t) => {
  const w = await world(t, { workspace: workspace() });
  // The ports something in slk's container listens at, in hex as the
  // kernel lists them: docker's own name server has one before slk starts.
  const listening = async () => (await w.exec(['sh', '-c', 'cat /proc/net/tcp /proc/net/tcp6 | awk \'$4 == "0A" { n = split($2, a, ":"); print a[n] }\' | sort -u'])).stdout.trim().split('\n').filter(Boolean);
  const before = await listening();
  const app = await w.gui();
  const { site } = threads(w);
  await ready(w, site.link);
  assert.equal(await stat(w, dataFile(w, 'gui.sock')), '600 socket', 'gui.sock is mode 600');
  assert.equal(await stat(w, w.paths.data), '700 directory', 'the data folder is mode 700');
  assert.deepEqual((await listening()).filter((port) => !before.includes(port)), [app.port.toString(16).toUpperCase().padStart(4, '0')], 'slk gui listens at the page\'s port and no other');

  await app.stop('TERM');
  assert.equal(await stat(w, dataFile(w, 'gui.sock')), undefined, 'gui.sock is gone once slk gui stopped');
  assert.equal((await t3slack(w, 'threads')).code, 4, 'with slk gui stopped, t3slack exits 4');
});

behavior('way-in/t3slack-change-shows-on-the-open-page', 'a page that is open while "t3slack pin --group reviews <link> <link>" runs shows, with no reload and no restart of slk gui, both threads under the group "reviews" in its pinned list, and a toast that names t3slack and says what it did; the pinned list shows no notice with an Undo for it, which is the reader\'s own', async (t) => {
  const w = await world(t, { workspace: workspace() });
  const app = await w.gui();
  const { site, checklist } = threads(w);
  await ready(w, site.link, checklist.link);
  const part = await asPage(w, app);
  await until(async () => (await part('pinned')).length > 0, 'the open page\'s pinned list, with nothing pinned');
  assert.ok(!(await part('pinned')).includes('reviews'), 'before the pin the pinned list names no group');

  const run = await t3slack(w, 'pin', '--group', 'reviews', site.link, checklist.link);
  assert.equal(run.code, 0, `the run exits 0: ${run.stderr}`);
  const shown = await until(async () => {
    const text = await part('pinned');
    return text.includes('reviews') && text.includes(site.text) && text.includes(checklist.text) && text;
  }, 'the open page\'s pinned list showing both threads and the group reviews');
  t.diagnostic(`the open page's pinned list, as text:\n${shown.trim()}`);
  assert.ok(!shown.includes('Moved to') && !shown.includes('Undo'), 'the pinned list shows no notice and no Undo for a shell\'s pin');
  const toast = await until(async () => {
    const text = await part('toasts');
    return text.includes('t3slack: pinned 2 threads, grouped 0, 0 already pinned.') && text;
  }, 'a toast that names t3slack and says "pinned 2 threads, grouped 0, 0 already pinned."');
  t.diagnostic(`the open page's toasts, as text:\n${toast.trim()}`);
});
