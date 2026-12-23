// Section 6 of the catalogue: the command that brings the pane back.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, herdrFor, inFront, inPane, openAgentThread, openChannel, openThread, places, quit, threadLink } from './herdr.mjs';
import { AGENT, withAgent } from './workspace.mjs';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// The command herdr holds for a pane: of the requests that carry one, the
// one with the newest seq. Two reports slk sends together can arrive in
// either order, and herdr keeps the one whose seq is newer.
const command = (herdr, pane) => herdr.requests.filter((r) => r.params?.pane_id === pane && r.params.resume_argv).reduce((newest, r) => (!newest || r.params.seq >= newest.params.seq ? r : newest), undefined)?.params.resume_argv;
const told = (herdr, pane, argv, what) => herdr.until(() => same(command(herdr, pane), argv), what);
const withoutSeq = ({ seq, ...rest }) => rest;

behavior('herdr/resume-command-names-launcher-and-thread', 'the command slk gives herdr to start it again is its launcher, followed by a Slack link to the open thread, or the launcher alone with no thread open; the link names the workspace, conversation and thread, and a slk started with it opens the same three; the launcher is the words of the configured open command, with env in front when the first is a path, and for a slk started by the docker launcher env, its role and the launcher\'s path', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const tui = await inPane(w, herdr, 'p_1');
  await told(herdr, 'p_1', ['slk'], 'the launcher alone as the command while no thread is open');
  await tui.keys('k');
  await openThread(tui);
  const thread = w.workspace.history('general')[1].ts;
  const link = threadLink(w, 'general', thread);
  await told(herdr, 'p_1', ['slk', link], 'the launcher and a link to the open thread as the command');
  assert.equal(link, `https://kiosk-behavior.slack.com/archives/C0GENERAL/p${thread.replace('.', '')}?thread_ts=${thread}&cid=C0GENERAL`, 'the link names the workspace, the conversation and the thread');
  await quit(tui);

  // The link read back: a slk started with it has the same three open.
  const back = await inPane(w, herdr, 'p_2', { args: [link] });
  await back.until((s) => inFront(s, 'general') && s.includes('› Thread') && s.includes('I can be there from nine.'), 'the thread of the command\'s link open in a slk started with it');
  await told(herdr, 'p_2', ['slk', link], 'the slk started with the link giving herdr the same link');
  assert.deepEqual((await places(w)).p_2, { workspace: 'T0KIOSK', channel: 'C0GENERAL', thread }, 'and its place is the same workspace, conversation and thread');
  await quit(back);

  // A configured open command whose first word is a path.
  await w.write(`${w.paths.config}/config.toml`, '[herdr]\nopen_command = "/opt/chat/start --pane"\n');
  const configured = await inPane(w, herdr, 'p_3');
  await told(herdr, 'p_3', ['env', '/opt/chat/start', '--pane'], 'the words of the configured open command, env in front of the path');
  await configured.keys('k');
  await openThread(configured);
  await told(herdr, 'p_3', ['env', '/opt/chat/start', '--pane', link], 'the configured open command with the link after it');
  await quit(configured);

  // A slk the docker launcher started: the launcher says so in the pane's shell.
  await inPane(w, herdr, 'p_4', { env: { SLK_HOST_LAUNCHER: '/checkout/tools/start-in-docker.sh' } });
  // A world starts a terminal's slk with no role set, and a test cannot
  // name one: the role the command carries is this slk's, which is none.
  // That an agent's slk gives the agent's role and the user's the user's
  // has no test here.
  await herdr.until(() => command(herdr, 'p_4'), 'the command of the slk the docker launcher started');
  assert.deepEqual(command(herdr, 'p_4'), ['env', 'SLK_ROLE=', '/checkout/tools/start-in-docker.sh'], 'env, the role this slk runs in and the docker launcher\'s path, whatever open command is configured');
});

behavior('herdr/idle-slk-row-holds-the-pane', 'a slk that tracks no agent thread reports its pane as an idle agent named slk, titled with the open conversation, with the command that starts it again: at its start and whenever its place changes, and the same place twice in a row once', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  const rows = () => herdr.sent('pane.report_agent').map((r) => withoutSeq(r.params));
  const titles = () => herdr.sent('pane.report_metadata').map((r) => withoutSeq(r.params));
  await herdr.until(() => rows().length === 1 && titles().length === 1, 'slk\'s report of its pane at the start');
  assert.deepEqual(rows()[0], { pane_id: 'p_1', source: 'slk', agent: 'slk', state: 'idle', resume_argv: ['slk'] }, 'an idle agent named slk, with the command');
  assert.deepEqual(titles()[0], { pane_id: 'p_1', source: 'slk', display_agent: 'slk', title: '#general' }, 'titled with the open conversation');

  await openChannel(tui, 'launch');
  await herdr.until(() => rows().length === 2 && titles().length === 2, 'the report of the new place');
  assert.deepEqual([rows()[1].state, rows()[1].agent, titles()[1].title], ['idle', 'slk', '#launch']);

  // The same conversation opened again: the same place twice in a row.
  await openChannel(tui, 'launch');
  await stays(() => rows().length === 2 && titles().length === 2, 'no second report of the same place', 1500);

  await openThread(tui);
  await herdr.until(() => rows().length === 3, 'the report of the place with the thread open');
  assert.deepEqual(rows()[2], { pane_id: 'p_1', source: 'slk', agent: 'slk', state: 'idle', resume_argv: ['slk', threadLink(w, 'launch', w.workspace.history('launch')[0].ts)] }, 'the row carries the command with the thread\'s link');
});

behavior('herdr/resume-rides-every-agent-report', 'every pane.report_agent of an agent thread slk tracks carries the command of the place slk is in, from the one sent as the thread opens, which a session does not follow; a later change of place goes as pane.report_agent_session with the new command and no state', async (t) => {
  const w = await world(t, { workspace: withAgent() });
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await herdr.subscribed();
  await openAgentThread(tui);
  const root = w.workspace.history('agents')[0].ts;
  const link = threadLink(w, 'agents', root);
  const sessions = () => herdr.sent('pane.report_agent_session').map((r) => withoutSeq(r.params));
  const ofThread = () => herdr.sent('pane.report_agent').filter((r) => r.params.agent !== 'slk');

  // The thread opens: its row carries the thread's link, and nothing
  // follows to set the command right.
  await herdr.until(() => herdr.sent('pane.report_metadata').some((r) => r.params.display_agent === '@claude'), 'the row of the agent\'s thread and its title');
  assert.ok(ofThread().length > 0);
  for (const r of ofThread()) assert.deepEqual(r.params.resume_argv, ['slk', link], `every pane.report_agent of the thread carries the command of the place slk is in, from the first one on (${r.params.state})`);
  await stays(() => sessions().length === 0, 'no pane.report_agent_session after the thread opened: its row carried the command', 1500);

  // The thread's state reported later, as a plain report: the agent says
  // it is working, and then that it is done.
  const status = (words) => w.slack.send({ type: 'ai_assistant_status', channel_id: 'C0AGENTS', thread_ts: root, bot_user_id: AGENT, status: words });
  const since = (n, state) => ofThread().slice(n).filter((r) => r.params.state === state);
  let before = ofThread().length;
  await status('is checking the printer queue');
  await herdr.until(() => since(before, 'working').length, 'the report of the agent working, after its status came');
  await status('');
  await herdr.until(() => since(before, 'idle').length, 'the report of the agent idle, after its status was taken off');
  for (const r of ofThread().slice(before)) assert.deepEqual(r.params.resume_argv, ['slk', link], `a plain report of the thread's state carries the command of the place slk is in (${r.params.state})`);

  // And as something new to read: a reply from the agent.
  before = ofThread().length;
  await w.workspace.post('agents', { from: 'claude', text: 'The queue is clear now.', thread: root });
  await herdr.until(() => ofThread().length >= before + 2, 'the reports of the thread\'s state after the agent\'s reply');
  for (const r of ofThread().slice(before)) assert.deepEqual(r.params.resume_argv, ['slk', link], `a report of something new to read in the thread carries the command of the place slk is in (${r.params.state})`);

  // The place changes while the thread stays tracked: the reader closes the thread.
  await tui.keys('Escape');
  await herdr.until(() => sessions().length === 1, 'pane.report_agent_session for the place with the thread closed');
  assert.deepEqual(sessions()[0], { pane_id: 'p_1', source: 'slk', agent: 'slack-claude', resume_argv: ['slk'] }, 'the change of place carries the new command and no state');
  before = ofThread().length;
  await status('is printing a test badge');
  await herdr.until(() => since(before, 'working').length, 'the report of the agent working, after the place changed');
  await status('');
  await herdr.until(() => since(before, 'idle').length, 'the report of the agent idle, after the place changed');
  await w.workspace.post('agents', { from: 'claude', text: 'Printing again.', thread: root });
  await herdr.until(() => ofThread().length >= before + 4, 'the reports of the agent\'s reply after the place changed');
  for (const r of ofThread().slice(before)) assert.deepEqual(r.params.resume_argv, ['slk'], `a later pane.report_agent carries the command of the place slk is in now (${r.params.state})`);
});

behavior.todo('herdr/pane-comes-back-after-herdr-restart', 'after herdr restarts, each pane that ran slk runs it again on the thread it had open, and a pane slk was quit in stays a shell', 'needs a real herdr that restarts and runs each pane\'s command in a shell: the harness\'s herdr answers requests and has no panes of its own');
