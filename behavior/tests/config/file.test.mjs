import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { reader } from './byhand.mjs';
import { anthropic, changed, chooseTheme, configFile, connected, ended, guiCannotStart, inPane, openThreadAbove, saved, signIn, widest } from './slk.mjs';
import { LONG, WORD, agentThread, linkPosted, office } from './workspace.mjs';

const KEY = 'sk-ant-invented-for-the-config-tests';

// The fork's 21 keys, spelled and placed as wiki/Configuration.md shows
// them, each with a value of a kind the key does not take.
const KEYS = [
  ['gui', 'port', '"7801"'],
  ['claude_code', 'folder', '7'],
  ['claude_code', 'command', '7'],
  ['claude_code', 'first_message', '7'],
  ['claude_code', 'model', '7'],
  ['claude_code', 'effort', '7'],
  ['claude_code', 'permission_mode', '7'],
  ['claude_code', 'worktree', '"yes"'],
  ['claude_code', 'chrome', '"off"'],
  ['claude_code', 'continue_message', '7'],
  ['herdr', 'disabled', '"true"'],
  ['herdr', 'open_command', '7'],
  ['herdr', 'browser_command', '7'],
  ['herdr', 'tab_name_model', '7'],
  ['herdr', 'tab_name_effort', '7'],
  ['herdr', 'agent_status_judge_model', '7'],
  ['herdr', 'agent_status_judge_effort', '7'],
  ['herdr', 'anthropic_api_key', '7'],
  ['herdr', 'tab_name_hints', '"one line"'],
  ['restore', 'disabled', '"true"'],
  ['appearance', 'message_width', '"wide"'],
];

// names says a reason names a key: it holds the section's name and then
// the key's, whatever the case and the marks between the words.
const letters = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const names = (reason, section, key) => letters(reason).includes(letters(section) + letters(key));

// shown says a screen shows the long message's end and the link under it.
const shown = (screen) => screen.includes('cell69') && screen.includes('The checklist:');

// The words slk gui prints when another program has its port.
const cannotStartAt = (port) => new RegExp(`could not start at [^ :]+:${port}:`);

behavior('config/no-file-or-no-fork-section-means-the-defaults', 'with no config.toml, and with one that sets two keys of [herdr] and no other of the fork\'s, slk starts and each key that is not set acts as its default: slk gui serves at port 7740, message text wraps at 120 cells, the place is saved, in a herdr pane slk reports to herdr, O types `slk \'<permalink>\'` and W types `terminal-browser open \'<address>\'`, and no model call is made; a key that is set changes its own behaviour alone', async (t) => {
  const w = await world(t, { workspace: office(), hosts: ['api.anthropic.com'] });
  await w.workspace.post('general', { from: 'ben', text: LONG });
  const link = await linkPosted(w);
  const asked = await anthropic(w);
  const herdr = await inPane(w);

  // No config.toml.
  assert.equal(await w.read(configFile(w)), undefined, 'no config.toml before slk starts');
  assert.match((await guiCannotStart(w, 7740)).stderr, cannotStartAt(7740), 'with no config.toml, slk gui serves at port 7740');
  const none = await w.terminal({ cols: 250 });
  await connected(none);
  const first = await none.until(shown, 'the long message and the link');
  assert.ok(widest(first) <= 120 && widest(first) > 120 - WORD, `with no config.toml, the widest row of message text is 120 cells or less than a word short of it, got ${widest(first)}`);
  await herdr.until(() => herdr.requests.length > 0, 'a request of slk\'s to herdr, with no config.toml');
  await none.keys('O');
  await herdr.until(() => herdr.typed().length === 1, 'what O has herdr type, with no config.toml');
  assert.equal(herdr.typed()[0].text, `slk '${link}'`, 'with no config.toml, O types slk and the link');
  await none.keys('W');
  await herdr.until(() => herdr.typed().length === 2, 'what W has herdr type, with no config.toml');
  assert.match(herdr.typed()[1].text, /^terminal-browser open 'http:\/\/[^' ]+'$/, 'with no config.toml, W types terminal-browser open and the page\'s address');
  await none.stop();

  // Two keys of [herdr]: a key for the model calls, and browser_command.
  await w.write(configFile(w), `[herdr]\nanthropic_api_key = "${KEY}"\nbrowser_command = "show-page --beside"\n`);
  assert.match((await guiCannotStart(w, 7740)).stderr, cannotStartAt(7740), 'with [herdr] set in part, slk gui serves at port 7740');
  const part = await w.terminal({ cols: 250 });
  await connected(part);
  const second = await part.until(shown, 'the long message and the link');
  assert.ok(widest(second) <= 120 && widest(second) > 120 - WORD, `with [herdr] set in part, the widest row of message text is 120 cells or less than a word short of it, got ${widest(second)}`);
  await part.keys('W');
  await herdr.until(() => herdr.typed().length === 3, 'what W has herdr type, with browser_command set');
  assert.match(herdr.typed()[2].text, /^show-page --beside 'http:\/\/[^' ]+'$/, 'the key that is set, browser_command, is what W types');
  await part.keys('O');
  await herdr.until(() => herdr.typed().length === 4, 'what O has herdr type, with browser_command set');
  assert.equal(herdr.typed()[3].text, `slk '${link}'`, 'with browser_command set and open_command not, O still types slk and the link');

  // The place is saved, and with a key and no tab_name_model no model
  // call is made: the agent's thread is opened, and the agent posts.
  await openThreadAbove(part, 'Drafting the delivery note now.', 2);
  const thread = agentThread(w).ts;
  await w.workspace.post('general', { from: 'helper', text: 'The delivery note is drafted.', thread });
  await part.until((s) => s.includes('The delivery note is drafted.'), 'the agent\'s new message in the thread');
  await until(async () => (await w.cache('select thread_ts from pane_state')).some((row) => row.thread_ts === thread), 'the pane\'s place saved in pane_state: the open thread');
  await stays(() => asked.length === 0, 'no model call with tab_name_model not set, after the agent\'s thread is opened and the agent posts', 1500);
});

// Where a machine's Chrome keeps Claude in Chrome's extension host, under
// the home of whoever runs the claude host.
const CLAUDE_IN_CHROME = 'Library/Application Support/Google/Chrome/NativeMessagingHosts/com.anthropic.claude_code_browser_extension.json';

behavior('config/every-fork-key-is-read-under-its-documented-name', 'each of the fork\'s 21 keys, spelled and placed as wiki/Configuration.md shows it, is a key slk reads: a value of a kind the key does not take, alone in the file, stops the start, and the same values under names slk does not know stop nothing; and [claude_code] chrome = false in the file starts a session with Claude in Chrome off on a machine whose claude host finds it', async (t) => {
  const w = await world(t, { claude: true });
  assert.equal(KEYS.length, 21);
  for (const [section, key, wrong] of KEYS) {
    await w.write(configFile(w), `[${section}]\n${key} = ${wrong}\n`);
    const run = await w.slk();
    assert.ok(run.code === 1 && run.stderr.startsWith('Error: loading config: '), `[${section}] ${key} = ${wrong}, alone in the file, stops the start, got status ${run.code} and: ${run.stderr}`);
  }

  // The same values, each under a name slk does not know.
  const sections = [...new Set(KEYS.map(([section]) => section))];
  await w.write(configFile(w), sections.map((section) => `[${section}]\n${KEYS.filter((k) => k[0] === section).map(([, key, wrong]) => `${key}_ = ${wrong}\n`).join('')}`).join('\n'));
  const run = await guiCannotStart(w, 7740);
  assert.match(run.stderr, cannotStartAt(7740), `the same values under names slk does not know stop nothing, got: ${run.stderr}`);

  // What one key does, the one whose default costs most when the key is
  // lost: chrome = false. The machine has Claude in Chrome, so a session
  // with no word on it would start with Chrome on.
  const host = w.claude.client();
  await w.exec(['sh', '-c', 'mkdir -p "$(dirname "$1")" && echo "{}" >"$1"', 'sh', `${w.claude.at}/home/${CLAUDE_IN_CHROME}`]);
  await host.until(async () => (await host.ask({ op: 'about' })).chrome === true, 'the claude host finding Claude in Chrome on this machine');
  await host.ask({ op: 'hello', since: {} });
  await w.write(configFile(w), `[claude_code]\nfolder = "${w.claude.folder}"\ncommand = "claude"\nfirst_message = "{link}"\nchrome = false\n`);
  const thread = w.workspace.history('general').find((m) => m.text.includes('Who is on site to sign for the delivery?'));
  const target = { team: w.workspace.team.id, channel: w.workspace.channel('general').id, thread: thread.ts };
  const app = await w.gui();
  const page = await reader(w, app);
  assert.equal((await page.act({ type: 'pin-thread', ...target, open: true })).state, 'done', 'the thread is pinned and opened');
  assert.equal((await page.act({ type: 'read-session-options', ...target })).state, 'done', 'slk read the thread\'s options');
  const shown = await until(async () => (await page.part('session')).match(/ data-choice="([^"]+)"/)?.[1], 'the options the thread\'s Claude Code panel shows for a start');
  assert.deepEqual(await page.act({ type: 'start-session', ...target, shown }), { state: 'done', reason: '' }, 'the page\'s start-session starts a session');
  await host.until(() => host.events.some((e) => e.started), 'the claude host starting the session');
  assert.equal(host.events.find((e) => e.started).started.options.chrome, 'off', '[claude_code] chrome = false starts the session with Claude in Chrome off, on a machine that has it');
  host.close();
  await app.stop();
});

// Lines slk does not know: a key at the top, a misspelled key in three
// of the fork's sections, a section of a newer slk, and a key of a newer
// slk in the workspace's own block.
const UNKNOWN = ['future_top', 'modle', 'open_comand', 'tab_name_hint', 'message_widht', 'future_section', 'future_per_workspace'];
const WITH_UNKNOWN = `future_top = "a newer slk reads this"

[claude_code]
modle = "opus"

[herdr]
open_comand = "launch-slk"
tab_name_hint = 5

[appearance]
message_widht = 30

[future_section]
anything = true

[future_section.deeper]
list = [1, 2]

[workspaces.kiosk]
team_id = "T0KIOSK"
version_ts = "1"
future_per_workspace = "kept"
`;

behavior('config/unknown-key-or-section-is-ignored', 'with keys and sections slk does not know in config.toml (a misspelled key, a key or a section of a newer slk), slk starts as if the lines were not there and says nothing about them, and a later save leaves them in the file', async (t) => {
  const w = await world(t);
  await w.workspace.post('general', { from: 'ben', text: LONG });
  const link = await linkPosted(w);
  const herdr = await inPane(w);
  await w.write(configFile(w), WITH_UNKNOWN);

  const gui = await guiCannotStart(w, 7740);
  assert.match(gui.stderr, cannotStartAt(7740), `slk gui starts on a file with keys and sections slk does not know, got: ${gui.stderr}`);
  assert.deepEqual(UNKNOWN.filter((name) => (gui.stdout + gui.stderr).includes(name)), [], 'slk gui prints nothing about the lines');

  // As if the lines were not there: slk for the open command, 120 cells.
  // Slack names the build the start saves as version_ts. (Answered from
  // here on: slk gui above ended with its requests to Slack under way.)
  await w.slack.answer('client.shouldReload', () => ({ ok: true, recommended_build_version: 1790000002 }));
  const tui = await w.terminal({ cols: 250 });
  await connected(tui);
  const screen = await tui.until(shown, 'the long message and the link');
  assert.deepEqual(UNKNOWN.filter((name) => screen.includes(name)), [], 'the terminal shows nothing about the lines');
  assert.ok(widest(screen) <= 120 && widest(screen) > 120 - WORD, `message_widht caps nothing: the widest row is 120 cells or less than a word short of it, got ${widest(screen)}`);
  await tui.keys('O');
  await herdr.until(() => herdr.typed().length === 1, 'what O has herdr type');
  assert.equal(herdr.typed()[0].text, `slk '${link}'`, 'open_comand is no open command: O types slk and the link');

  // The saves: version_ts at the start, then a theme.
  // (slk gui above may have saved a version_ts of its own before it ended.)
  const started = await until(async () => {
    const now = await w.read(configFile(w));
    return now?.includes('version_ts = "1790000002"') && now;
  }, 'the start\'s save of version_ts');
  assert.deepEqual(changed(WITH_UNKNOWN, started), { went: ['version_ts = "1"'], came: ['version_ts = "1790000002"'], under: '[workspaces.kiosk]' }, 'the start\'s save leaves every line slk does not know in the file');
  const theme = await chooseTheme(tui);
  const themed = await saved(w, started, 'the theme\'s save');
  assert.deepEqual(changed(started, themed), { went: [], came: [`theme = "${theme}"`], under: '[workspaces.kiosk]' }, 'the theme\'s save leaves every line slk does not know in the file');
});

// Files slk refuses to load, and what the reason must be: toml's own
// words for a file that is not TOML, a key (its section and name) for a
// value of the wrong kind, or the word refused.
const REFUSED = [
  { what: 'a file that is not TOML', text: '[gui]\nport = 7801\n\n[herdr\nopen_command = "launch-slk"\n', toml: true },
  { what: '[gui] port = "7801"', text: '[gui]\nport = "7801"\n', key: ['gui', 'port'] },
  { what: '[claude_code] worktree = "yes"', text: '[claude_code]\nworktree = "yes"\n', key: ['claude_code', 'worktree'] },
  { what: '[claude_code] chrome = "off"', text: '[claude_code]\nchrome = "off"\n', key: ['claude_code', 'chrome'] },
  { what: '[herdr] disabled = "true"', text: '[herdr]\ndisabled = "true"\n', key: ['herdr', 'disabled'] },
  { what: '[herdr] tab_name_hints = "one line"', text: '[herdr]\ntab_name_hints = "one line"\n', key: ['herdr', 'tab_name_hints'] },
  { what: '[appearance] message_width = "wide"', text: '[appearance]\nmessage_width = "wide"\n', key: ['appearance', 'message_width'] },
  { what: 'a [claude_code] command with --add-dir', text: '[claude_code]\nfolder = "/work"\ncommand = "claude --add-dir /"\nfirst_message = "Read {link}"\n', word: '"--add-dir" is not allowed' },
];

behavior('config/config-that-does-not-load-stops-the-start-and-says-why', 'with a config.toml that is not TOML, that gives one of the fork\'s keys a value of the wrong kind, or that holds a [claude_code] command slk refuses, each of slk, slk <permalink>, slk gui and slk herdr reboot exits with status 1 and one line on stderr, "Error: loading config: <reason>" ("slk gui: loading config: <reason>" from slk gui), where the reason is toml\'s own words for the file that is not TOML and names the section and key of the wrong kind or the word refused; no request goes to Slack, no cache is made, slk gui writes no gui-address and the file is as it was; a slk that runs already goes on; --version, --help, gui --new-token, herdr pane states and herdr pin open threads still run, and --add-workspace keeps the token and says the file does not load', async (t) => {
  const w = await world(t);
  const link = await linkPosted(w);
  const herdr = await inPane(w);
  herdr.answer('pane.list', () => ({ panes: [{ pane_id: 'p_7', tab_id: 't_3', workspace_id: 'w_1' }] }));
  herdr.answer('pane.process_info', () => ({ process_info: { shell_pid: 10, foreground_processes: [{ pid: 10, cmdline: '-zsh' }] } }));

  const reasons = [];
  for (const { what, text, toml, key, word } of REFUSED) {
    await w.write(configFile(w), text);
    const plain = await w.slk();
    const reason = plain.stderr.replace(/^Error: loading config: /, '').trimEnd();
    assert.ok(plain.code === 1 && plain.stderr === `Error: loading config: ${reason}\n` && reason && !reason.includes('\n'), `slk on ${what}: status 1 and one line on stderr, "Error: loading config: <reason>", got status ${plain.code} and: ${plain.stderr}`);
    if (toml) assert.match(reason, /^toml: \S/, `the reason for ${what} is toml's own words`);
    if (key) assert.ok(names(reason, ...key), `the reason for ${what} names the key, got: ${reason}`);
    if (word) assert.ok(reason.includes(word), `the reason for ${what} names the word refused, got: ${reason}`);
    for (const [command, args, env, line] of [
      ['slk <permalink>', [link], {}, `Error: loading config: ${reason}\n`],
      ['slk gui', ['gui', '--no-open'], {}, `slk gui: loading config: ${reason}\n`],
      ['slk herdr reboot', ['herdr', 'reboot'], herdr.env, `Error: loading config: ${reason}\n`],
    ]) {
      const run = await w.slk(args, { env });
      assert.deepEqual([run.code, run.stderr, run.stdout], [1, line, ''], `${command} on ${what}`);
    }
    assert.equal(await w.read(configFile(w)), text, `${what} is left as it was`);
    reasons.push(reason);
  }
  assert.equal(w.slack.requests.length, 0, `no request went to Slack: ${w.slack.summary()}`);
  assert.deepEqual(herdr.typed(), [], 'slk herdr reboot had herdr type nothing');
  const made = (await w.exec(['ls', '-A', w.paths.data], { allowFail: true })).stdout.split('\n');
  assert.ok(!made.includes('cache.db') && !made.includes('gui-address'), `no cache and no gui-address were made, the data folder holds: ${made.join(' ')}`);

  // What still runs, on one of those files.
  const { text, what } = REFUSED[1];
  await w.write(configFile(w), text);
  for (const [args, env] of [[['--version'], {}], [['--help'], {}], [['gui', '--new-token'], {}], [['herdr', 'pane', 'states'], {}], [['herdr', 'pin', 'open', 'threads'], herdr.env]]) {
    const run = await w.slk(args, { env });
    assert.deepEqual([run.code, run.stderr], [0, ''], `slk ${args.join(' ')} still runs on ${what}`);
  }

  // A slk that runs already goes on with what it read at its start.
  await w.write(configFile(w), '[herdr]\nopen_command = "kiosk-chat"\n');
  const tui = await w.terminal();
  await connected(tui);
  await tui.until((s) => s.includes('The checklist:'), 'the message with the link');
  await w.write(configFile(w), REFUSED[0].text);
  await tui.keys('O');
  await herdr.until(() => herdr.typed().length === 1, 'what O has herdr type, after the file was broken under a running slk');
  assert.equal(herdr.typed()[0].text, `kiosk-chat '${link}'`, 'the running slk goes on with the open command it read at its start');
  await tui.stop();

  // --add-workspace, signed in to a workspace this folder holds no token
  // of yet (Slack says whose the pasted token is: Acme's).
  await w.write(configFile(w), text);
  await w.slack.adjust('auth.test', (standard) => ({ ...standard, team: 'Acme', team_id: 'T0ACME1', url: 'https://acme.slack.com/' }));
  const token = `${w.paths.data}/tokens/T0ACME1.json`;
  assert.equal(await w.read(token), undefined, 'no token of Acme\'s before --add-workspace');
  const added = await ended(await signIn(w), 'the end of the --add-workspace run');
  assert.ok(added.includes('Added Acme') && added.includes(`Note: config.toml does not load (${reasons[1]}), left as is.`), `--add-workspace says "Added Acme" and "Note: config.toml does not load (<reason>), left as is.", got:\n${added}`);
  assert.ok((await w.read(token))?.includes('"team_id": "T0ACME1"'), '--add-workspace kept the new token');
  assert.equal(await w.read(configFile(w)), text, `--add-workspace left ${what} as it was`);
});
