import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { changed, chooseTheme, configFile, connected, lockFile, mode, saved, statusBar } from './slk.mjs';

// A file of the owner's: the fork's four sections, his key with a comment
// after it, comments and blank lines of his own, and the workspace's block
// last.
const KEY = 'sk-ant-invented-for-the-config-tests';
const OWNERS = `# Mine. Keep the order.

[herdr]
anthropic_api_key = "${KEY}"  # the key
open_command = "launch-slk"

[claude_code]
folder = "/srv/work"
command = "claude"
first_message = "/follow {link}"

# The app's port.
[gui]
port = 7801

[restore]
disabled = false

# Kiosk
[workspaces.kiosk]
team_id = "T0KIOSK"
version_ts = "1"
`;
// The same file with no block of the workspace's: slk has not saved for
// the workspace yet.
const NO_BLOCK = OWNERS.slice(0, OWNERS.indexOf('# Kiosk\n'));
// What Slack says its build is, which slk writes back as version_ts at
// every start.
const BUILD = 1790000001;

// set is the lines of a text that set something: not blank, no comment.
const set = (text) => text.split('\n').filter((line) => line.trim() && !line.startsWith('#'));

behavior('config/saves-change-one-setting-and-leave-the-rest-as-written', 'each save of slk\'s (version_ts at a start, a theme chosen, an author hidden and shown again) changes the one setting in config.toml and leaves every other line, comment and blank line as written, each of the fork\'s sections once, in a file that still loads; over a file with no block of the workspace\'s, the start\'s save adds the block after the owner\'s lines and a theme\'s save adds its line to it', async (t) => {
  const w = await world(t, { config: { 'config.toml': OWNERS } });
  await w.slack.answer('client.shouldReload', () => ({ ok: true, recommended_build_version: BUILD }));
  const tui = await w.terminal();
  await connected(tui);

  // The start's own save: version_ts.
  const started = await saved(w, OWNERS, 'the start\'s save of version_ts');
  assert.deepEqual(changed(OWNERS, started), { went: ['version_ts = "1"'], came: [`version_ts = "${BUILD}"`], under: '[workspaces.kiosk]' }, 'after the start, the file differs from the owner\'s in version_ts alone');

  // A theme chosen for the workspace.
  const theme = await chooseTheme(tui);
  const themed = await saved(w, started, 'the save of the theme chosen');
  assert.deepEqual(changed(started, themed), { went: [], came: [`theme = "${theme}"`], under: '[workspaces.kiosk]' }, 'after a theme is chosen, the file differs in the theme\'s line alone');

  // An author hidden in this conversation, then shown again.
  await tui.keys(':');
  await tui.type('suppress');
  await tui.keys('Enter');
  await tui.until((s) => /Hide messages from \w+\?/.test(s), 'the question "Hide messages from …?"');
  await tui.keys('Enter');
  const hidden = await saved(w, themed, 'the save of the hidden author');
  const rule = changed(themed, hidden);
  assert.deepEqual(rule.went, [], 'hiding an author takes no line away');
  assert.deepEqual(rule.came.filter((line) => line.trim()).slice(0, 3), ['[[workspaces.kiosk.suppress]]', 'author = "U0BEN"', 'channel = "C0GENERAL"'], 'hiding an author adds one block, the rule');
  await tui.keys(':');
  await tui.type('suppressed');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('Hidden authors'), 'the list "Hidden authors"');
  await tui.keys('BSpace');
  const shown = await saved(w, hidden, 'the save that takes the rule away');
  assert.equal(shown, themed, 'showing the author again takes the block away and nothing else');

  for (const header of ['[herdr]', '[claude_code]', '[gui]', '[restore]']) assert.equal(shown.split('\n').filter((line) => line.trim() === header).length, 1, `${header} appears once`);
  assert.ok(shown.includes(`anthropic_api_key = "${KEY}"  # the key`), 'the key and its comment are as written');

  // The file still loads: slk starts on it again.
  await tui.stop();
  const again = await w.terminal();
  await connected(again);
  await again.stop();

  // The owner's file with no block of the workspace's: the start's save
  // adds one, after everything he wrote.
  await w.write(configFile(w), NO_BLOCK);
  const fresh = await w.terminal();
  await connected(fresh);
  const added = await saved(w, NO_BLOCK, 'the start\'s save of version_ts, over a file with no block of the workspace\'s');
  assert.ok(added.startsWith(NO_BLOCK), `the block the start adds comes after the owner's lines, each as written, got:\n${added}`);
  assert.deepEqual(set(added.slice(NO_BLOCK.length)), ['[workspaces.T0KIOSK]', `version_ts = "${BUILD}"`], 'the start adds the workspace\'s block, with version_ts, and nothing else');
  const picked = await chooseTheme(fresh);
  const withTheme = await saved(w, added, 'the save of the theme chosen, over the block the start added');
  assert.deepEqual(changed(added, withTheme), { went: [], came: [`theme = "${picked}"`], under: '[workspaces.T0KIOSK]' }, 'after a theme is chosen, the file differs in the theme\'s line alone, in the block the start added');

  // The file still loads.
  await fresh.stop();
  await connected(await w.terminal());
});

behavior('config/save-keeps-the-files-mode', 'a save keeps the mode config.toml has (0600 stays 0600) and leaves no other file with the key in the folder; a file slk creates itself gets 0644', async (t) => {
  const w = await world(t, { config: { 'config.toml': OWNERS } });
  const file = configFile(w);
  await w.exec(['chmod', '600', file]);
  await w.slack.answer('client.shouldReload', () => ({ ok: true, recommended_build_version: BUILD }));
  const tui = await w.terminal();
  await connected(tui);

  const started = await saved(w, OWNERS, 'the start\'s save of version_ts');
  assert.equal(await mode(w, file), '600', 'after the start\'s save the file\'s mode is still 0600');
  await chooseTheme(tui);
  const themed = await saved(w, started, 'the save of the theme chosen');
  assert.equal(await mode(w, file), '600', 'after a theme\'s save the file\'s mode is still 0600');
  const holders = (await w.exec(['grep', '-rl', KEY, w.paths.config])).stdout.trim().split('\n');
  assert.deepEqual(holders, [file], 'no other file in the folder holds the key');

  // Any mode the file has is kept.
  await w.exec(['chmod', '640', file]);
  await chooseTheme(tui, { down: 2 });
  await saved(w, themed, 'the save of a second theme');
  assert.equal(await mode(w, file), '640', 'a file of mode 0640 is still 0640 after a save');

  // With no file, the save makes one.
  await w.exec(['rm', file]);
  await chooseTheme(tui, { down: 3 });
  await until(async () => (await w.read(file)) !== undefined, 'a config.toml made by the save');
  assert.equal(await mode(w, file), '644', 'a file slk creates itself has mode 0644');
});

// free says whether the lock on the lock file can be taken now.
const free = async (w) => (await w.exec(['flock', '-n', lockFile(w), 'true'], { allowFail: true })).code === 0;

behavior('config/saves-of-two-slks-both-survive', 'a save of slk\'s waits for another writer that holds the lock on config.toml.lock, so the file ends with both changes and loads; two slks that save at the same moment both keep theirs; and the lock is let go after each save', async (t) => {
  const w = await world(t, { config: { 'config.toml': OWNERS } });
  await w.slack.answer('client.shouldReload', () => ({ ok: true, recommended_build_version: BUILD }));
  const file = configFile(w);
  const tui = await w.terminal();
  await connected(tui);
  const started = await saved(w, OWNERS, 'the start\'s save of version_ts');
  await until(() => free(w), 'the lock on config.toml.lock free again after the start\'s save');

  // Another writer, as the launch's copy of the host's keys is: it takes
  // the lock, reads the file, and replaces it with its own change a
  // moment later. While it holds the lock the reader takes a theme in
  // slk (the Enter is pressed from inside the lock).
  const theme = await chooseTheme(tui, { take: false });
  await w.exec(['sh', '-ec', `
    exec 9>"$1.lock"
    flock 9
    cp "$1" "$1.read"
    tmux -L "$2" send-keys -t slk Enter
    sleep 0.08
    sed 's/^open_command = .*/open_command = "launch-slk --synced"/' "$1.read" >"$1.new"
    rm "$1.read"
    mv "$1.new" "$1"
  `, 'sh', file, tui.name]);
  const both = await until(async () => {
    const now = await w.read(file);
    return now.includes(`theme = "${theme}"`) && now;
  }, 'the theme\'s save, made once the other writer let the lock go');
  assert.ok(both.includes('open_command = "launch-slk --synced"'), `the file holds the other writer's change beside slk's theme, both changes:\n${both}`);
  assert.deepEqual(changed(started, both.replace('open_command = "launch-slk --synced"', 'open_command = "launch-slk"')), { went: [], came: [`theme = "${theme}"`], under: '[workspaces.kiosk]' }, 'and nothing else changed');
  await until(() => free(w), 'the lock free again after the theme\'s save');

  // Two slks, each changing a different thing at the same moment: one
  // hides an author while the other takes a theme.
  const other = await w.terminal();
  await connected(other);
  await tui.keys(':');
  await tui.type('suppress');
  await tui.keys('Enter');
  await tui.until((s) => /Hide messages from \w+\?/.test(s), 'the question "Hide messages from …?"');
  const second = await chooseTheme(other, { down: 2, take: false });
  await Promise.all([tui.keys('Enter'), other.keys('Enter')]);
  await until(async () => {
    const now = await w.read(file);
    return now.includes('author = "U0BEN"') && now.includes(`theme = "${second}"`);
  }, 'the file holding both the hidden author and the other slk\'s theme');

  // It loads: a slk starts on it.
  await tui.stop();
  await other.stop();
  await connected(await w.terminal());
});

// What the status bar says of a theme slk did not save, up to its cause.
const NOT_SAVED = 'slk could not save the theme: ';

behavior('config/held-lock-saves-nothing-and-says-so', 'while another program holds the lock on config.toml.lock and does not let go, slk writes nothing to config.toml: the start\'s version_ts is not saved, and for a theme chosen the status bar says "slk could not save the theme: another slk is saving its settings. Pick it again to save it."; slk goes on taking keys, and once the lock is free a theme picked again is saved, with no version_ts written late', async (t) => {
  const w = await world(t, { config: { 'config.toml': OWNERS } });
  await w.slack.answer('client.shouldReload', () => ({ ok: true, recommended_build_version: BUILD }));
  const file = configFile(w);
  // The holder: it takes the lock before slk starts and keeps it until
  // the test makes the file it waits for.
  const letGo = `${w.paths.work}/let-the-lock-go`;
  await w.exec(['flock', lockFile(w), 'sh', '-c', 'until [ -e "$1" ]; do sleep 0.05; done', 'sh', letGo], { detach: true });
  await until(async () => !(await free(w)), 'the lock held by another program');

  const tui = await w.terminal();
  await connected(tui);
  // The start's save waits five seconds for the lock and then drops its
  // value.
  await stays(async () => (await w.read(file)) === OWNERS, 'config.toml as the owner wrote it, with no version_ts saved, while another program holds the lock', 8000);

  await chooseTheme(tui);
  await tui.until((s) => s.includes(`${NOT_SAVED}another slk is saving its settings. Pick it again to save it.`), 'the status bar saying the theme was not saved, why, and how to save it');
  assert.equal(await w.read(file), OWNERS, 'config.toml is not written while another program holds the lock');
  assert.equal(await free(w), false, 'the other program still holds the lock');

  // slk goes on taking keys, and saves once the lock is free.
  await w.exec(['touch', letGo]);
  await until(() => free(w), 'the lock let go by the other program');
  const theme = await chooseTheme(tui, { down: 2 });
  const themed = await saved(w, OWNERS, 'the save of the theme picked once the lock is free');
  assert.deepEqual(changed(OWNERS, themed), { went: [], came: [`theme = "${theme}"`], under: '[workspaces.kiosk]' }, 'the file differs in the theme\'s line alone: the start\'s version_ts was dropped, not written late');
});

behavior('config/unusable-lock-saves-nothing-and-says-so', 'with a folder where config.toml.lock goes, so that the lock cannot be taken at all, slk writes nothing to config.toml: the start\'s version_ts is not saved, and for a theme chosen the status bar says "slk could not save the theme: the settings file could not be locked" and its cause; the file is the owner\'s still, and loads at the next start', async (t) => {
  const w = await world(t, { config: { 'config.toml': OWNERS } });
  await w.slack.answer('client.shouldReload', () => ({ ok: true, recommended_build_version: BUILD }));
  const file = configFile(w);
  await w.exec(['mkdir', lockFile(w)]);

  const tui = await w.terminal();
  await connected(tui);
  await stays(async () => (await w.read(file)) === OWNERS, 'config.toml as the owner wrote it, with no version_ts saved, with a folder where the lock file goes', 3000);
  await chooseTheme(tui);
  await tui.until((s) => s.includes(`${NOT_SAVED}the settings file could not be locked: `), 'the status bar saying the theme was not saved because the settings file could not be locked');
  await stays(async () => (await w.read(file)) === OWNERS, 'config.toml not written with a folder where the lock file goes', 1500);
  assert.equal((await w.exec(['test', '-d', lockFile(w)], { allowFail: true })).code, 0, 'the folder is still where the lock file goes');

  // The file loads as the owner wrote it: the next start tells Slack the
  // version_ts it read there.
  await tui.stop();
  const before = w.slack.requests.length;
  await connected(await w.terminal());
  assert.equal(w.slack.requests.slice(before).find((r) => r.method === 'auth.test').fields._x_version_ts, '1', 'the next start reads the owner\'s version_ts');
});

behavior('config/first-save-makes-the-config-folder', 'with no config folder at all, slk\'s first save makes the folder, the lock file and config.toml, and the file loads with the value saved', async (t) => {
  const w = await world(t);
  await w.slack.answer('client.shouldReload', () => ({ ok: true, recommended_build_version: BUILD }));
  assert.equal((await w.exec(['test', '-e', w.paths.config], { allowFail: true })).code, 1, 'there is no config folder before slk starts');

  const tui = await w.terminal();
  await connected(tui);
  const made = await until(() => w.read(configFile(w)), 'config.toml in a config folder slk made');
  assert.deepEqual(made.split('\n').filter((line) => line && !line.startsWith('#')), ['[workspaces.T0KIOSK]', `version_ts = "${BUILD}"`], 'the file holds the value saved, under the workspace');
  assert.equal((await w.exec(['test', '-f', lockFile(w)], { allowFail: true })).code, 0, 'the lock file is beside it');

  // The file loads with the value saved: the next start tells Slack the
  // version_ts it read.
  await tui.stop();
  const before = w.slack.requests.length;
  await connected(await w.terminal());
  assert.equal(w.slack.requests.slice(before).find((r) => r.method === 'auth.test').fields._x_version_ts, String(BUILD), 'the next start reads the saved version_ts');
});
