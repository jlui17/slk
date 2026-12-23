import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { configFile, connected, inPane, knowsHelper, openThreadAbove, statusBar } from './slk.mjs';
import { agentThread, linkPosted, office, permalink } from './workspace.mjs';

// A command with no "slk" in it, so that a pane counted as running is
// counted for the command's own text.
const COMMAND = 'kiosk-chat --role agent';

behavior('config/open-command-is-what-a-new-tab-pane-or-reboot-runs', 'a link opened with O (a new tab) or alt+o (a new pane) has herdr type `<open_command> \'<permalink>\'` and Enter, with `slk` for the command when the key is not set and a single quote in the link escaped for the shell; slk herdr reboot types the command alone into a pane at its prompt, counts a pane whose front command line holds it as running, and names it with --dry-run; the resume command left with herdr is the command\'s words and then the thread\'s link', async (t) => {
  const w = await world(t, { workspace: office() });
  // Above the newest message, the same link with a single quote in it.
  const quoted = `${permalink(w, 'launch')}?note=it's`;
  await w.workspace.post('general', { from: 'ben', text: `With a note: <${quoted}>` });
  const link = await linkPosted(w);
  const herdr = await inPane(w);

  // The key is not set: slk.
  const plain = await w.terminal();
  await connected(plain);
  await plain.until((s) => s.includes('The checklist:'), 'the message with the link');
  await plain.keys('O');
  await herdr.until(() => herdr.typed().length === 1, 'what O has herdr type into the new tab, with the key not set');
  assert.deepEqual(herdr.typed()[0], { pane_id: 'p_tab', text: `slk '${link}'`, keys: ['Enter'] }, 'with the key not set, O types slk, the link in single quotes, and Enter');
  await plain.stop();

  // The key is set.
  await w.write(configFile(w), `[herdr]\nopen_command = "${COMMAND}"\n`);
  const tui = await w.terminal();
  await connected(tui);
  await tui.until((s) => s.includes('The checklist:'), 'the message with the link');
  await tui.keys('O');
  await herdr.until(() => herdr.typed().length === 2, 'what O has herdr type into the new tab');
  assert.deepEqual(herdr.typed()[1], { pane_id: 'p_tab', text: `${COMMAND} '${link}'`, keys: ['Enter'] }, 'O types the open command, the link in single quotes, and Enter, into the new tab');
  await tui.keys('M-o');
  await herdr.until(() => herdr.typed().length === 3, 'what alt+o has herdr type into the new pane');
  assert.deepEqual(herdr.typed()[2], { pane_id: 'p_split', text: `${COMMAND} '${link}'`, keys: ['Enter'] }, 'alt+o types the same line into the new pane');

  // The link with a single quote in it, in the message above: the quote
  // goes to the shell as '\'', so the shell reads it as part of the link.
  const escaped = `${COMMAND} '${link}?note=it'\\''s'`;
  await tui.keys('k');
  await tui.keys('O');
  await herdr.until(() => herdr.typed().length === 4, 'what O has herdr type for a link with a single quote in it');
  assert.deepEqual(herdr.typed()[3], { pane_id: 'p_tab', text: escaped, keys: ['Enter'] }, 'O types the link with its single quote escaped for the shell');
  await tui.keys('M-o');
  await herdr.until(() => herdr.typed().length === 5, 'what alt+o has herdr type for a link with a single quote in it');
  assert.deepEqual(herdr.typed()[4], { pane_id: 'p_split', text: escaped, keys: ['Enter'] }, 'alt+o types the link with its single quote escaped for the shell');

  // The resume command: the command's words, then the open thread's link.
  await knowsHelper(w);
  await openThreadAbove(tui, 'Drafting the delivery note now.');
  const words = COMMAND.split(' ');
  const named = () => herdr.requests.map((r) => r.params?.resume_argv).filter((argv) => argv?.length > words.length).at(-1);
  await herdr.until(named, 'a resume command that names the open thread');
  const resume = named();
  assert.deepEqual(resume.slice(0, -1), words, 'the resume command starts with the open command\'s words');
  assert.ok(resume.at(-1).startsWith(`https://kiosk-behavior.slack.com/archives/C0GENERAL/p${agentThread(w).ts.replace('.', '')}`), `and ends with the thread's link, got ${resume.at(-1)}`);
  await tui.stop();

  // slk herdr reboot, for the pane slk just ran in.
  let front = [{ pid: 10, cmdline: '-zsh' }];
  herdr.answer('pane.list', () => ({ panes: [{ pane_id: 'p_7', tab_id: 't_3', workspace_id: 'w_1' }] }));
  herdr.answer('pane.process_info', () => ({ process_info: { shell_pid: 10, foreground_processes: front } }));
  const dry = await w.slk(['herdr', 'reboot', '--dry-run'], { env: herdr.env });
  assert.equal(dry.stdout, `launch\tp_7\ndry run: 1 pane would be launched with "${COMMAND}"\n`, `--dry-run names the open command (stderr: ${dry.stderr})`);
  assert.equal(herdr.typed().length, 5, '--dry-run types nothing');
  const run = await w.slk(['herdr', 'reboot'], { env: herdr.env });
  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(herdr.typed().slice(5), [{ pane_id: 'p_7', text: COMMAND, keys: ['Enter'] }], 'reboot types the open command alone, and Enter, into the pane at its prompt');
  front = [{ pid: 10, cmdline: '-zsh' }, { pid: 11, cmdline: `${COMMAND} ${link}` }];
  const running = await w.slk(['herdr', 'reboot', '--dry-run'], { env: herdr.env });
  assert.match(running.stdout, /^live\tp_7\n/, 'a pane whose front command line holds the open command counts as running already');
});

behavior('config/browser-command-is-what-the-page-pane-runs', 'W has herdr type `<browser_command> \'<the page\'s address>\'` and Enter into a new pane, with `terminal-browser open` for the command when the key is not set; w, which opens the page in the reader\'s own browser, does not use the key', async (t) => {
  const w = await world(t);
  const herdr = await inPane(w);

  // The key is not set: terminal-browser open.
  const plain = await w.terminal({ page: true });
  await connected(plain);
  await plain.keys('W');
  await herdr.until(() => herdr.typed().length === 1, 'what W has herdr type into the new pane, with the key not set');
  const address = `http://localhost:${w.page.port}/[^/' ]+/`;
  assert.equal(herdr.typed()[0].pane_id, 'p_split');
  assert.match(herdr.typed()[0].text, new RegExp(`^terminal-browser open '${address}'$`), 'with the key not set, W types terminal-browser open and the page\'s address in single quotes');
  assert.deepEqual(herdr.typed()[0].keys, ['Enter']);
  await plain.stop();

  // The key is set.
  await w.write(configFile(w), '[herdr]\nbrowser_command = "show-page --beside"\n');
  const tui = await w.terminal({ page: true });
  await connected(tui);
  await tui.keys('W');
  await herdr.until(() => herdr.typed().length === 2, 'what W has herdr type into the new pane');
  assert.match(herdr.typed()[1].text, new RegExp(`^show-page --beside '${address}'$`), 'W types the browser command and the page\'s address in single quotes');
  assert.deepEqual(herdr.typed()[1].keys, ['Enter']);

  // w opens the same page in the reader's own browser, without the key.
  const own = await tui.openPage();
  assert.equal(`show-page --beside '${own.wayIn}'`, herdr.typed()[1].text, 'the reader\'s own browser is given the page\'s address, the one W typed');
  await stays(() => herdr.typed().length === 2, 'herdr asked to type nothing for w', 1000);
});

behavior('config/herdr-disabled-makes-slk-act-as-outside-herdr', 'with [herdr] disabled = true a slk started in a herdr pane sends herdr nothing from its start to its end: O and alt+o open the link in this slk, W says the page opens in a herdr pane, no row is written to herdr_pane_ids or herdr_tab_labels, and the pane\'s place is still saved under its herdr pane id; slk herdr reboot still talks to herdr', async (t) => {
  const w = await world(t, { workspace: office(), config: { 'config.toml': '[herdr]\ndisabled = true\n' } });
  await linkPosted(w);
  const herdr = await inPane(w);
  const tui = await w.terminal();
  await connected(tui);

  // An agent's thread is opened, and a message arrives in it.
  await openThreadAbove(tui, 'Drafting the delivery note now.');
  await w.workspace.post('general', { from: 'helper', text: 'The delivery note is drafted.', thread: agentThread(w).ts });
  await tui.until((s) => s.includes('The delivery note is drafted.'), 'the agent\'s new message in the thread');
  await tui.keys('q');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed');

  // W, as outside herdr.
  await tui.keys('W');
  await tui.until((s) => statusBar(s).includes('The thread page opens in a herdr pane: run slk inside herdr'), 'the notice "The thread page opens in a herdr pane: run slk inside herdr"');

  // O and alt+o, as outside herdr: the link opens in this slk.
  await tui.keys('j');
  for (const key of ['O', 'M-o']) {
    await tui.until((s) => /┃ # general/.test(s), '#general in front');
    await tui.keys(key);
    await tui.until((s) => s.includes('Launch checklist is ready for review.') && /# launch/.test(s.split('\n')[1]), `the linked message of #launch in this slk, after ${key}`);
    await tui.keys('C-h');
  }

  await tui.stop();
  assert.deepEqual(herdr.requests.map((r) => r.method), [], 'herdr heard nothing from slk, from its start to its end');
  assert.deepEqual(await w.cache('select * from herdr_pane_ids'), []);
  assert.deepEqual(await w.cache('select * from herdr_tab_labels'), []);
  assert.deepEqual((await w.cache('select pane_key from pane_state')).map((row) => row.pane_key), ['p_7'], 'the pane\'s place is saved under its herdr pane id');

  // slk herdr reboot does not read the key.
  herdr.answer('pane.list', () => ({ panes: [{ pane_id: 'p_7', tab_id: 't_3', workspace_id: 'w_1' }] }));
  herdr.answer('pane.process_info', () => ({ process_info: { shell_pid: 10, foreground_processes: [{ pid: 10, cmdline: '-zsh' }] } }));
  const dry = await w.slk(['herdr', 'reboot', '--dry-run'], { env: herdr.env });
  assert.match(dry.stdout, /^launch\tp_7\n/, `slk herdr reboot still asks herdr about the pane (stderr: ${dry.stderr})`);
  assert.deepEqual(herdr.requests.map((r) => r.method), ['pane.list', 'pane.process_info']);
});
