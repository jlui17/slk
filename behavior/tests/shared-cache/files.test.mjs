// 1.5 of the catalogue: the files beside the cache that several slks
// write.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, exists, imagesFolder, openGeneral, openLaunch, sh, statusBar } from './seat.mjs';

const configFile = (w) => `${w.paths.config}/config.toml`;
const lockFile = (w) => `${configFile(w)}.lock`;

// addWorkspace is `slk --add-workspace` given a browser session's token
// and cookie on its input, as its prompts take them.
const addWorkspace = (w) => w.slk(['--add-workspace', '--browser'], { input: `${w.token}\n${w.cookie}\n` });

// Something that is not this slk holds config.toml.lock and does not
// let go: a slk that is stopped or hung. It answers once the lock is
// held.
async function hungHolder(w) {
  await w.exec(['mkdir', '-p', w.paths.config]);
  await sh(w, `flock ${lockFile(w)} sleep 600`, { detach: true });
  await until(async () => (await sh(w, `flock -n ${lockFile(w)} true`)).code !== 0, 'config.toml.lock held by something that does not let go');
}

// The theme the config names for the kiosk workspace, '' when none.
const savedTheme = async (w) => ((await w.read(configFile(w))) || '').match(/^\s*theme = "(.*)"$/m)?.[1] || '';

// A reader that opens the token file again and again, as a slk that
// starts does, until the stop file is there. It writes down how many
// reads it made and how many of them were no whole token of the
// workspace: a file that was not there, did not parse, or named no team
// or no token.
const TOKEN_READER = `import json, os, sys
path, stop, out = sys.argv[1:4]
reads = cut = 0
while not os.path.exists(stop):
    reads += 1
    try:
        with open(path) as f:
            token = json.load(f)
        if token['team_id'] != 'T0KIOSK' or not token['access_token']:
            cut += 1
    except Exception:
        cut += 1
with open(out + '.part', 'w') as f:
    json.dump({'reads': reads, 'cut': cut}, f)
os.rename(out + '.part', out)
`;

behavior('shared-cache/token-file-is-whole-or-old-never-partial', 'while one sign-in after another (slk --add-workspace) writes tokens/<TEAM_ID>.json, every read of it gets a whole token, the old one or the new one; the folder holds the one file per workspace, mode 0600, and no temporary file', async (t) => {
  const w = await world(t);
  const folder = `${w.paths.data}/tokens`;
  const file = `${folder}/T0KIOSK.json`;
  const [script, stop, out] = ['reader.py', 'reader.stop', 'reader.out'].map((name) => `${w.paths.work}/${name}`);
  await w.write(script, TOKEN_READER);
  await w.exec(['python3', script, file, stop, out], { detach: true });

  for (let i = 0; i < 5; i++) {
    const run = await addWorkspace(w);
    assert.equal(run.code, 0, `slk --add-workspace writes the token: ${run.stdout}${run.stderr}`);
  }
  await w.write(stop, '');
  await until(() => exists(w, out), 'the reader\'s count');
  const { reads, cut } = JSON.parse(await w.read(out));
  assert.ok(reads > 100, `the reader read the file while slk wrote it (${reads} reads)`);
  assert.equal(cut, 0, `every read of the token file got a whole token (${cut} of ${reads} did not)`);

  assert.equal(JSON.parse(await w.read(file)).access_token, w.token, 'the file holds the token slk wrote');
  assert.equal((await sh(w, `ls -A ${folder}`)).stdout.trim(), 'T0KIOSK.json', 'the folder holds the one file of the workspace, and no temporary file');
  assert.equal((await sh(w, `stat -c %a ${file}`)).stdout.trim(), '600', 'the token file is mode 600: its owner\'s alone');
});

// A picture Slack serves for a file: 32 by 32 pixels of one colour, as
// a PNG. withPicture puts a message that carries it in #launch, and
// answers what a test sees of it: how often Slack was asked for the
// picture, whether a screen draws it (as half blocks, where a terminal
// has no pictures, and wider than a person's picture, which is four
// cells), and its files in the image cache's folder. People's pictures
// are in that folder too, as avatar-<user>-…, and are none of its files.
const PICTURE = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR42mPQiDpBU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAODvKExmO3+hAAAAAElFTkSuQmCC';
async function withPicture(w) {
  await w.slack.answer('files.slack.com', () => w.slack.http(200, { 'Content-Type': 'image/png' }, { base64: PICTURE }));
  const url = `https://files.slack.com/files-pri/${w.workspace.team.id}-F0PLAN/plan.png`;
  const file = { id: 'F0PLAN', name: 'plan.png', title: 'plan.png', mimetype: 'image/png', filetype: 'png', size: 99, url_private: url, url_private_download: url, thumb_360: url, thumb_360_w: 32, thumb_360_h: 32, thumb_480: url, thumb_480_w: 32, thumb_480_h: 32, original_w: 32, original_h: 32 };
  await w.workspace.post('launch', { from: 'ben', text: 'The floor plan', slack: { files: [file] } });
  return {
    fetched: () => w.slack.requests.filter((r) => r.host === 'files.slack.com').length,
    drawn: (screen) => screen.includes('▀▀▀▀▀'),
    stored: async () => (await sh(w, `ls ${imagesFolder(w)} 2>/dev/null`)).stdout.split('\n').filter((name) => name && !name.startsWith('avatar-')),
  };
}

// A reader that reads every picture in the image cache's folder but
// people's again and again, as a slk that draws one does, until the stop file is
// there. It writes down how many reads it made and how many got
// anything but the whole picture.
const PICTURE_READER = `import base64, json, os, sys
folder, stop, out, whole = sys.argv[1:5]
whole = base64.b64decode(whole)
reads = cut = 0
while not os.path.exists(stop):
    try:
        names = [n for n in os.listdir(folder) if not n.startswith('.') and not n.startswith('avatar-')]
    except FileNotFoundError:
        continue
    for name in names:
        try:
            with open(os.path.join(folder, name), 'rb') as f:
                data = f.read()
        except FileNotFoundError:
            continue
        reads += 1
        if data != whole:
            cut += 1
with open(out + '.part', 'w') as f:
    json.dump({'reads': reads, 'cut': cut}, f)
os.rename(out + '.part', out)
`;

behavior('shared-cache/image-cache-entry-is-whole-or-old-never-partial', 'while two slks that draw the same message each store its picture under the same name in the image cache\'s folder, every read of that file gets the whole picture, never a shorter file', async (t) => {
  const w = await world(t);
  const picture = await withPicture(w);
  // Both slks start before the picture is stored: neither has it.
  const slks = [await w.terminal(), await w.terminal()];
  for (const tui of slks) await connected(tui);
  const [script, stop, out] = ['reader.py', 'reader.stop', 'reader.out'].map((name) => `${w.paths.work}/${name}`);
  await w.write(script, PICTURE_READER);
  await w.exec(['python3', script, imagesFolder(w), stop, out, PICTURE], { detach: true });

  await Promise.all(slks.map((tui) => openLaunch(tui)));
  for (const tui of slks) await tui.until(picture.drawn, 'the picture drawn by each slk');
  await w.slack.until(() => picture.fetched() === 2, 'the picture fetched by each slk, so that each stores it');
  assert.equal((await picture.stored()).length, 1, 'both stored it under the one name');
  await w.write(stop, '');
  await until(() => exists(w, out), 'the reader\'s count');
  const { reads, cut } = JSON.parse(await w.read(out));
  assert.ok(reads > 0, 'the reader read the picture\'s file');
  assert.equal(cut, 0, `every read of the picture's file got the whole picture (${cut} of ${reads} did not)`);
});

behavior('shared-cache/image-deleted-by-another-slk-is-a-miss', 'a slk asked for a picture that is in its own list of the image cache\'s folder, but whose file another slk has deleted to make room, treats it as not cached: it fetches the picture from Slack again, stores it and draws it', async (t) => {
  const w = await world(t);
  const picture = await withPicture(w);
  const first = await w.terminal();
  await connected(first);
  await openLaunch(first);
  await first.until(picture.drawn, 'the picture drawn by the slk that stores it');
  const [name] = await until(async () => {
    const names = await picture.stored();
    return names.length === 1 && names;
  }, 'the picture in the image cache\'s folder');
  assert.equal(picture.fetched(), 1);

  // The first slk goes back to #general, the place a slk that starts
  // now opens at. So the second slk lists the folder at its start, the
  // picture in it, and has not been asked for the picture yet.
  await openGeneral(first);
  await until(async () => (await w.cache('select channel_id from pane_state')).every((row) => row.channel_id === w.workspace.channel('general').id), '#general saved as the place a slk starts at');
  const second = await w.terminal();
  const started = await connected(second);
  assert.ok(statusBar(started).includes('#general') && !picture.drawn(started), 'the second slk starts in #general and has not drawn the picture');
  // The file goes, as when the first slk deletes it to make room.
  assert.equal((await sh(w, `rm ${imagesFolder(w)}/${name}`)).code, 0);

  await openLaunch(second);
  await second.until(picture.drawn, 'the picture drawn by the slk whose list still held the deleted file');
  await w.slack.until(() => picture.fetched() === 2, 'the picture fetched from Slack again by the slk whose list still held it');
  await until(async () => (await picture.stored()).includes(name), 'the picture stored in the folder again');
});

behavior('shared-cache/stranded-image-temp-files-are-reaped-after-ten-minutes', 'when a slk starts, a temporary file left in the image cache\'s folder more than ten minutes ago is deleted, and one younger than that, which another slk may be writing, stays', async (t) => {
  const w = await world(t);
  const folder = imagesFolder(w);
  const made = await sh(w, `mkdir -p ${folder} && cd ${folder} && for f in .tmp-crashed .tmp-nine .tmp-writing; do echo half-a-picture >$f; done && now=$(date +%s) && touch -d @$((now - 11 * 60)) .tmp-crashed && touch -d @$((now - 9 * 60)) .tmp-nine`);
  assert.equal(made.code, 0, made.stderr);

  const tui = await w.terminal();
  await connected(tui);
  await until(async () => !(await exists(w, `${folder}/.tmp-crashed`)), 'the temporary file left eleven minutes ago deleted');
  assert.ok(await exists(w, `${folder}/.tmp-nine`), 'the temporary file nine minutes old stays');
  assert.ok(await exists(w, `${folder}/.tmp-writing`), 'the temporary file a few seconds old stays');
});

// Another slk's save of a rule that hides an author, as slk makes a
// save: it takes config.toml.lock, reads the whole file, and writes it
// back with its rule. It first presses the key that makes the slk in
// the terminal save a theme, which that slk does one second after the
// press, and keeps the lock from before that second is up until just
// after it: the terminal's slk comes to save between this one's read
// and its write. The key is pressed from here, inside slk's container,
// and not by the terminal's own keys: slk gives the lock a quarter of a
// second from when its save falls due, so the press and the lock are
// timed by one clock.
const OTHER_SAVER = `import fcntl, os, subprocess, sys, time
config, lock, terminal, rule = sys.argv[1:5]
subprocess.run(['tmux', '-L', terminal, 'send-keys', '-t', 'slk', 'M-y'], check=True)
pressed = time.monotonic()
time.sleep(0.5)
with open(lock, 'a') as held:
    fcntl.flock(held, fcntl.LOCK_EX)
    try:
        with open(config) as f:
            text = f.read()
    except FileNotFoundError:
        text = ''
    time.sleep(max(0, pressed + 1.1 - time.monotonic()))
    with open(config + '.new', 'w') as f:
        f.write(text + rule)
    os.replace(config + '.new', config)
    fcntl.flock(held, fcntl.LOCK_UN)
`;

behavior('shared-cache/config-saves-of-two-slks-both-survive', 'when two slks save different keys of one config.toml at nearly the same moment, each by reading the whole file and writing it back, the second waits for the first, which holds config.toml.lock for its read and write, and the file ends with both changes', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);
  assert.equal(await savedTheme(w), '', 'no theme is saved yet');

  const script = `${w.paths.work}/other-saver.py`;
  await w.write(script, OTHER_SAVER);
  const rule = '\n[[workspaces.T0KIOSK.suppress]]\nauthor = "U0BEN"\nchannel = "C0GENERAL"\nnote = "ben in #general"\n';
  const saved = await w.exec(['python3', script, configFile(w), lockFile(w), tui.name, rule], { allowFail: true });
  assert.equal(saved.code, 0, saved.stderr);

  await until(async () => {
    const text = (await w.read(configFile(w))) || '';
    return text.includes('author = "U0BEN"') && (await savedTheme(w)) !== '';
  }, 'both saves in the file: the theme one slk saved and the rule the other saved');
  const listed = await w.slk(['--list-workspaces']);
  assert.equal(listed.code, 0, `the file still loads: ${listed.stderr}`);
});

behavior('shared-cache/config-save-is-refused-when-the-lock-is-stuck', 'when config.toml.lock is held by a slk that is hung, or cannot be taken at all, a slk that saves a theme writes nothing to the file and says so in its status bar after a short wait ("slk could not save the theme: another slk is saving its settings. Pick it again to save it.", or "slk could not save the theme: the settings file could not be locked" and the cause); slk does not freeze: it says so again for the next theme', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);
  const before = await w.read(configFile(w));
  const notSaved = (why, what) => tui.until((s) => s.includes(`slk could not save the theme: ${why}`), what, 4000);
  const gone = () => tui.until((s) => !s.includes('slk could not save the theme'), 'the status bar without the notice again');

  // slk saves a theme one second after the key, and gives the lock a
  // quarter of a second more: each notice below comes within four
  // seconds of its key, or slk waited on the lock.
  await hungHolder(w);
  await tui.keys('M-y');
  await notSaved('another slk is saving its settings. Pick it again to save it.', 'the status bar saying the theme was not saved while a hung slk holds the lock');
  assert.equal(await w.read(configFile(w)), before, 'the config file is as it was while a hung slk holds the lock');
  // slk goes on answering keys: the next theme is refused and said too.
  await gone();
  await tui.keys('M-y');
  await notSaved('another slk is saving its settings. Pick it again to save it.', 'the status bar saying so for the next theme: slk did not freeze');
  assert.equal(await w.read(configFile(w)), before, 'the config file is as it was after the second theme');

  // Something else sits where the lock file would be.
  await gone();
  assert.equal((await sh(w, `rm ${lockFile(w)} && mkdir ${lockFile(w)}`)).code, 0);
  await tui.keys('M-y');
  await notSaved('the settings file could not be locked: ', 'the status bar saying the theme was not saved when the lock cannot be taken at all');
  assert.equal(await w.read(configFile(w)), before, 'the config file is as it was when the lock cannot be taken at all');
});

behavior('shared-cache/add-workspace-refused-while-another-slk-holds-the-config-lock', 'while another slk holds config.toml.lock for longer than a quarter of a second, `slk --add-workspace` writes no block to the config and says "another slk is saving its settings", with no word of deleting the lock file', async (t) => {
  const w = await world(t);
  const before = '# The config as it was.\n';
  await w.write(configFile(w), before);
  await hungHolder(w);

  const run = await addWorkspace(w);
  assert.equal(await w.read(configFile(w)), before, 'the config file is as it was');
  const said = `${run.stdout}${run.stderr}`;
  assert.ok(said.includes('could not write config.toml: another slk is saving its settings'), `slk says another slk is saving its settings: ${said}`);
  assert.ok(!said.includes('.lock') && !/delete/i.test(said), `slk does not name the lock file or say to delete it: ${said}`);
});

behavior('shared-cache/two-add-workspace-runs-get-distinct-names', 'four `slk --add-workspace` runs at once, for four workspaces of the same name, leave a config.toml that loads and holds each workspace once, each under a name of its own: kiosk, kiosk-2, kiosk-3, kiosk-4', async (t) => {
  const w = await world(t);
  // Slack names four workspaces called Kiosk, one to each run, and
  // answers all four at the same moment.
  let asked = 0;
  let answerAll;
  const together = new Promise((resolve) => (answerAll = resolve));
  await w.slack.adjust('auth.test', async (standard) => {
    const team = `T0KIOSK${++asked}`;
    await together;
    return { ...standard, team_id: team };
  });
  const runs = [1, 2, 3, 4].map(() => addWorkspace(w));
  await until(() => asked === 4, 'the four runs asking Slack which workspace they have');
  answerAll();
  for (const run of await Promise.all(runs)) assert.equal(run.code, 0, `each run adds its workspace: ${run.stdout}${run.stderr}`);

  const text = await w.read(configFile(w));
  const names = [...text.matchAll(/^\[workspaces\.(.+)\]$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(names, ['kiosk', 'kiosk-2', 'kiosk-3', 'kiosk-4'], 'each workspace\'s block has a name of its own');
  const teams = [...text.matchAll(/^team_id = "(.+)"$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(teams, ['T0KIOSK1', 'T0KIOSK2', 'T0KIOSK3', 'T0KIOSK4'], 'the file holds every workspace once');
  const listed = await w.slk(['--list-workspaces']);
  assert.equal(listed.code, 0, `the file loads: ${listed.stderr}`);
  for (const name of names) assert.match(listed.stdout, new RegExp(`\\b${name}\\b`), `slk lists ${name}`);
});
