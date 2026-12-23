// Section 7 of the catalogue: `slk herdr ...` on the command line.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, herdrFor, openThread, places, savePlaces, threadLink } from './herdr.mjs';
import { AGENT, withAgent } from './workspace.mjs';

const TEAM = 'T0KIOSK';
const lines = (text) => text.split('\n').filter(Boolean);
// The three commands the usage names.
const USAGE = [/^Usage: slk herdr <command>/, /^ {2}pane states /m, /^ {2}reboot \[--dry-run\] /m, /^ {2}pin open threads \[--dry-run\]$/m];

behavior('herdr/cli-help-and-unknown', 'slk herdr, slk herdr help, --help and -h print the usage with the three commands and end with 0; words slk does not know print an error that quotes them and the usage on standard error and end with 1; slk --help has a line for slk herdr', async (t) => {
  const w = await world(t);
  for (const words of [[], ['help'], ['--help'], ['-h']]) {
    const got = await w.slk(['herdr', ...words]);
    assert.equal(got.code, 0, `slk herdr ${words.join(' ')} ends with 0`);
    for (const line of USAGE) assert.match(got.stdout, line, `slk herdr ${words.join(' ')} prints the usage`);
  }
  const unknown = await w.slk(['herdr', 'reboot', 'everything']);
  assert.equal(unknown.code, 1, 'unknown words end with 1');
  assert.match(unknown.stderr, /^Error: unknown herdr command "reboot everything"\n/, 'the error quotes the words');
  for (const line of USAGE.slice(1)) assert.match(unknown.stderr, line, 'the usage follows on standard error');
  assert.equal(unknown.stdout, '');

  const help = await w.slk(['--help']);
  assert.match(help.stdout + help.stderr, /^ {2}slk herdr <command> +Restore slk across herdr panes, or pin their threads/m, 'the line for slk herdr in slk --help');
});

behavior('herdr/cli-refused-outside-herdr', 'in a shell that is no herdr pane, slk herdr reboot and slk herdr pin open threads print "Error: not running inside a herdr pane", do nothing and end with 1; slk herdr pane states works there', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  await connected(tui);
  await tui.keys('k');
  await openThread(tui);
  const thread = w.workspace.history('general')[1].ts;
  const saved = { default: { workspace: TEAM, channel: 'C0GENERAL', thread } };
  await w.slack.until(async () => JSON.stringify(await places(w)) === JSON.stringify(saved), 'the place of the slk outside herdr saved, with its thread');
  await tui.stop();

  for (const words of [['reboot'], ['pin', 'open', 'threads']]) {
    const got = await w.slk(['herdr', ...words]);
    assert.deepEqual([got.code, got.stderr, got.stdout], [1, 'Error: not running inside a herdr pane\n', ''], `slk herdr ${words.join(' ')} outside herdr`);
  }
  assert.deepEqual(await w.cache('select * from agent_thread_marks'), [], 'nothing was pinned');
  const states = await w.slk(['herdr', 'pane', 'states']);
  assert.equal(states.code, 0, 'slk herdr pane states works outside herdr');
  assert.match(states.stdout, new RegExp(`^default\\t${TEAM}\\tC0GENERAL\\t${thread.replace('.', '\\.')}\\t`));
});

behavior('herdr/cli-pane-states', 'slk herdr pane states prints one line per saved pane, sorted by pane id: the pane id, workspace, conversation, thread and the time it was saved, separated by tabs', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const clock = async () => (await w.exec(['date', '+%Y-%m-%d %H:%M:%S'])).stdout.trim();
  const thread = w.workspace.history('general')[1].ts;
  const before = await clock();
  // Saved in another order than the one printed.
  await savePlaces(w, herdr, { p_2: threadLink(w, 'general', thread) });
  await savePlaces(w, herdr, { p_10: '' });
  await savePlaces(w, herdr, { p_1: '' });
  const after = await clock();

  const got = await w.slk(['herdr', 'pane', 'states']);
  assert.equal(got.code, 0);
  const rows = lines(got.stdout).map((line) => line.split('\t'));
  assert.deepEqual(rows.map((row) => row.slice(0, 4)), [['p_1', TEAM, 'C0GENERAL', ''], ['p_10', TEAM, 'C0GENERAL', ''], ['p_2', TEAM, 'C0GENERAL', thread]], 'one line a pane, sorted by pane id: pane, workspace, conversation, thread');
  for (const row of rows) {
    assert.equal(row.length, 5, 'five fields, separated by tabs');
    assert.ok(before <= row[4] && row[4] <= after, `the time the place was saved (${row[4]}, between ${before} and ${after})`);
  }
});

// What runs in each pane's foreground, as herdr answers pane.process_info:
// the shell has pid 100 in every pane.
const SHELL = { pid: 100, cmdline: '-zsh' };
const atPrompt = { shell_pid: 100, foreground_processes: [SHELL] };
const nothing = { shell_pid: 100, foreground_processes: [] };
const running = (cmdline) => ({ shell_pid: 100, foreground_processes: [{ pid: 222, cmdline }] });
const OPEN_COMMAND = '/opt/chat/start --pane';

// rebootWorld is a herdr with a saved place for each pane of foreground
// ({ pane: what runs there, or undefined for a pane herdr has no more }),
// and slk configured to be started with OPEN_COMMAND.
async function rebootWorld(t, foreground) {
  const w = await world(t, { config: { 'config.toml': `[herdr]\nopen_command = "${OPEN_COMMAND}"\n` } });
  const herdr = await herdrFor(w);
  await savePlaces(w, herdr, Object.fromEntries(Object.keys(foreground).map((pane) => [pane, ''])));
  for (const [pane, runs] of Object.entries(foreground)) if (!runs) herdr.panes.delete(pane);
  herdr.answer('pane.process_info', ({ pane_id }) => (typeof foreground[pane_id] === 'object' ? { process_info: foreground[pane_id] } : { error: { code: 'internal', message: foreground[pane_id] || `no pane ${pane_id}` } }));
  herdr.requests.length = 0;
  const typed = () => herdr.sent('pane.send_input').map((r) => r.params);
  return { w, herdr, foreground, typed, reboot: (...flags) => w.slk(['herdr', 'reboot', ...flags]) };
}

behavior('herdr/cli-reboot-plan', 'slk herdr reboot first prints one line per saved pane with its status and id: stale when herdr has no such pane, live when slk runs in its foreground, busy when something other than the shell does, launch when it sits at its prompt; with --dry-run it then says how many panes would be launched with which command and types nothing; with nothing to launch it says so; when herdr cannot say what runs in a pane it stops with that pane\'s id and types nothing', async (t) => {
  const { herdr, foreground, typed, reboot } = await rebootWorld(t, {
    p_1: atPrompt,
    p_2: running(`sh ${OPEN_COMMAND}`),
    p_3: { shell_pid: 100, foreground_processes: [SHELL, { pid: 222, cmdline: 'vim notes.txt' }] },
    p_4: undefined,
    p_5: nothing,
    p_6: running('docker exec -it chat-backend slk'),
  });
  const plan = ['launch\tp_1', 'live\tp_2', 'busy\tp_3', 'stale\tp_4', 'launch\tp_5', 'live\tp_6'];

  const dry = await reboot('--dry-run');
  assert.equal(dry.code, 0, dry.stderr);
  assert.deepEqual(lines(dry.stdout), [...plan, `dry run: 2 panes would be launched with "${OPEN_COMMAND}"`], 'the plan, one line a saved pane with its status and id, and what a dry run would launch');
  assert.deepEqual(typed(), [], 'a dry run types nothing');
  assert.deepEqual(herdr.sent('pane.process_info').map((r) => r.params.pane_id), ['p_1', 'p_2', 'p_3', 'p_5', 'p_6'], 'herdr is asked what runs in each pane it still has');

  // Nothing at a prompt.
  foreground.p_1 = running('htop');
  foreground.p_5 = running('less notes.txt');
  const none = await reboot();
  assert.equal(none.code, 0, none.stderr);
  assert.deepEqual(lines(none.stdout), ['busy\tp_1', 'live\tp_2', 'busy\tp_3', 'stale\tp_4', 'busy\tp_5', 'live\tp_6', 'nothing to launch'], 'with no pane at its prompt slk says there is nothing to launch');
  assert.deepEqual(typed(), [], 'and types nothing');

  // herdr cannot say what runs in p_3.
  foreground.p_1 = atPrompt;
  foreground.p_3 = 'the pane has no terminal';
  const failed = await reboot();
  assert.equal(failed.code, 1, 'the command ends with 1');
  assert.match(failed.stderr, /^Error: pane p_3: /, 'the error names the pane herdr could not answer for');
  assert.deepEqual(typed(), [], 'nothing is typed when herdr cannot say what runs in a pane');
});

behavior('herdr/cli-reboot-types-only-at-a-bare-prompt', 'slk herdr reboot types the configured open command and Enter into the panes that sit at their shell prompt, and into no other: not one where slk runs, not one where another program runs, not one herdr no longer has', async (t) => {
  const { herdr, foreground, typed, reboot } = await rebootWorld(t, {
    p_1: atPrompt,
    p_2: running(`sh ${OPEN_COMMAND}`),
    p_3: { shell_pid: 100, foreground_processes: [SHELL, { pid: 222, cmdline: 'vim notes.txt' }] },
    p_4: undefined,
    p_5: nothing,
    p_6: running('docker exec -it chat-backend slk'),
  });
  const into = (...panes) => panes.map((pane) => ({ pane_id: pane, text: OPEN_COMMAND, keys: ['Enter'] }));

  const got = await reboot();
  assert.equal(got.code, 0, got.stderr);
  assert.deepEqual(typed(), into('p_1', 'p_5'), 'the open command and Enter typed into the panes at their prompt, and into no other pane');

  // Another arrangement: the editor was closed, slk runs where a prompt was.
  herdr.requests.length = 0;
  foreground.p_1 = running(`sh ${OPEN_COMMAND}`);
  foreground.p_3 = atPrompt;
  foreground.p_5 = running('less notes.txt');
  foreground.p_6 = nothing;
  const again = await reboot();
  assert.equal(again.code, 0, again.stderr);
  assert.deepEqual(lines(again.stdout).slice(0, 6), ['live\tp_1', 'live\tp_2', 'launch\tp_3', 'stale\tp_4', 'busy\tp_5', 'launch\tp_6']);
  assert.deepEqual(typed(), into('p_3', 'p_6'), 'the panes typed into are the ones whose status is launch, in the second arrangement too');
});

behavior('herdr/cli-reboot-waits-and-failures', 'slk herdr reboot launches the first pane alone, saying it may rebuild the binary, and waits up to 180 seconds for the pane to show NORMAL; if it does not, the command stops with an error telling the user to read the pane and launches no other; the rest are then launched, each allowed 60 seconds; it prints how many were launched, a line for each later pane that did not come up, and ends with an error naming them and 1', async (t) => {
  const { herdr, typed, reboot } = await rebootWorld(t, { p_1: atPrompt, p_2: nothing, p_3: atPrompt });
  const steps = () => herdr.of('pane.send_input', 'pane.wait_for_output').map((r) => (r.method === 'pane.send_input' ? `type ${r.params.pane_id}` : `wait ${r.params.pane_id} ${r.params.timeout_ms}`));
  const afterPlan = (out) => lines(out).slice(3);

  const all = await reboot();
  assert.equal(all.code, 0, all.stderr);
  assert.deepEqual(steps(), ['type p_1', 'wait p_1 180000', 'type p_2', 'type p_3', 'wait p_2 60000', 'wait p_3 60000'], 'the first pane is launched alone and waited for up to 180 seconds, then the rest, each allowed 60 seconds');
  assert.deepEqual(withoutPane(herdr.sent('pane.wait_for_output')[0].params), { source: 'visible', match: { type: 'substring', value: 'NORMAL' }, timeout_ms: 180000 }, 'the wait is for NORMAL on the pane\'s screen');
  assert.deepEqual(afterPlan(all.stdout), ['launching p_1 (rebuilds the binary if sources changed)...', 'launching p_2...', 'launching p_3...', 'launched 3 panes'], 'what the command prints when every pane comes up');

  // The first pane never shows NORMAL.
  herdr.requests.length = 0;
  herdr.answer('pane.wait_for_output', ({ pane_id }) => (pane_id === 'p_1' ? { error: { code: 'timeout', message: 'timed out waiting for output' } } : {}));
  const first = await reboot();
  assert.equal(first.code, 1, 'the command ends with 1 when the first pane does not come up');
  assert.match(first.stderr, /^Error: pane p_1 did not reach NORMAL \(read the pane for the error\)/, 'the error tells the user to read the pane');
  assert.deepEqual(typed().map((p) => p.pane_id), ['p_1'], 'no other pane is launched after the first did not come up');

  // A later pane does not come up.
  herdr.requests.length = 0;
  herdr.answer('pane.wait_for_output', ({ pane_id }) => (pane_id === 'p_3' ? { error: { code: 'timeout', message: 'timed out waiting for output' } } : {}));
  const later = await reboot();
  assert.equal(later.code, 1, 'the command ends with 1 when a later pane does not come up');
  assert.match(afterPlan(later.stdout).at(-2), /^pane p_3 did not reach NORMAL: /, 'a line for the later pane that did not come up');
  assert.equal(afterPlan(later.stdout).at(-1), 'launched 2 panes', 'the number of panes that did come up');
  assert.equal(later.stderr, 'Error: 1 pane did not come up: p_3\n', 'the error names the panes that did not come up');
});
const withoutPane = ({ pane_id, ...rest }) => rest;

behavior('herdr/cli-pin-open-threads', 'slk herdr pin open threads pins each thread open in a pane herdr still has, once also when two panes show it, leaves a thread already pinned as it is and passes over a pane herdr no longer has; it prints one line per thread and a last line with the number pinned, already pinned and of live panes with no thread open; with --dry-run it says what it would pin and pins nothing', async (t) => {
  const reply = { from: 'claude', text: 'On it.' };
  const w = await world(t, { workspace: withAgent({ threads: [{ from: 'ana', text: `<@${AGENT}> tidy the lobby signage`, replies: [reply] }, { from: 'ana', text: `<@${AGENT}> the badge printer jams`, replies: [reply] }] }) });
  const herdr = await herdrFor(w);
  const delivery = w.workspace.history('general')[1].ts;
  const [printer, signage] = w.workspace.history('agents').map((m) => m.ts);
  await savePlaces(w, herdr, {
    p_1: threadLink(w, 'general', delivery),
    p_2: threadLink(w, 'general', delivery),
    p_3: threadLink(w, 'agents', printer),
    p_4: '',
    p_5: threadLink(w, 'agents', signage),
  });
  herdr.panes.delete('p_5');
  const pins = async () => (await w.cache('select workspace_id, channel_id, thread_ts from agent_thread_marks order by channel_id')).map((row) => Object.values(row).join(' '));
  const pin = (...flags) => w.slk(['herdr', 'pin', 'open', 'threads', ...flags]);
  const threads = [`${TEAM}\tC0GENERAL\t${delivery}`, `${TEAM}\tC0AGENTS\t${printer}`];

  const dry = await pin('--dry-run');
  assert.equal(dry.code, 0, dry.stderr);
  assert.deepEqual(lines(dry.stdout), [...threads.map((thread) => `would pin\t${thread}`), 'dry run: would pin 2 threads; 0 already pinned; 1 live pane with no thread open'], 'a dry run says what it would pin');
  assert.deepEqual(await pins(), [], 'and pins nothing');

  const real = await pin();
  assert.equal(real.code, 0, real.stderr);
  assert.deepEqual(lines(real.stdout), [...threads.map((thread) => `pinned\t${thread}`), 'pinned 2 threads; 0 already pinned; 1 live pane with no thread open'], 'one line a thread, the thread two panes show once, and the counts');
  assert.deepEqual(await pins(), [`${TEAM} C0AGENTS ${printer}`, `${TEAM} C0GENERAL ${delivery}`], 'each thread open in a pane herdr still has is pinned once, the thread of the pane herdr has no more is not');

  const again = await pin();
  assert.equal(again.code, 0, again.stderr);
  assert.deepEqual(lines(again.stdout), [...threads.map((thread) => `already pinned\t${thread}`), 'pinned 0 threads; 2 already pinned; 1 live pane with no thread open'], 'a second run leaves the pinned threads as they are');
  assert.equal((await pins()).length, 2);
});
