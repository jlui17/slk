// Section 1 of the catalogue: finding herdr and speaking to it.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, herdrFor, openAgentThread, openChannel, quit } from './herdr.mjs';
import { withAgent } from './workspace.mjs';

behavior('herdr/found-from-environment', 'slk speaks to herdr at the TCP address when SLK_HERDR_ADDR is set and at the unix socket of HERDR_SOCKET_PATH otherwise; with HERDR_ENV not 1, no pane id, or no address it sends herdr nothing and runs as a plain terminal app; a tab id and a workspace id are optional', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const reportsOf = (pane) => herdr.sent('pane.report_agent').filter((r) => r.params.pane_id === pane);

  // Three slks whose environment lacks one of the three: each runs, and
  // herdr hears nothing.
  const plain = await Promise.all([
    w.terminal({ env: { HERDR_ENV: '0', HERDR_PANE_ID: 'p_env_off' } }),
    w.terminal({ env: { HERDR_PANE_ID: '' } }),
    w.terminal({ env: { HERDR_PANE_ID: 'p_no_address', SLK_HERDR_ADDR: '' } }),
  ]);
  for (const tui of plain) await connected(tui);
  await stays(() => herdr.requests.length === 0, `herdr is sent nothing by a slk with HERDR_ENV not 1, with no pane id, or with no address (it got ${JSON.stringify(herdr.requests)})`, 1500);
  for (const tui of plain) await tui.stop();
  assert.equal(herdr.requests.length, 0, 'nor as they end');

  // The TCP address, also when a unix socket is named beside it.
  const overTCP = await w.terminal({ env: { HERDR_SOCKET_PATH: `${w.paths.work}/no-such.sock` } });
  await herdr.until(() => reportsOf('p_1').length, 'a report from the slk given a TCP address and a unix socket: it speaks at the TCP address');
  await overTCP.stop();

  // With no tab id and no workspace id slk still reports.
  herdr.panes.set('p_bare', { pane_id: 'p_bare', tab_id: 't_1', workspace_id: 'w_1', terminal_id: 'term_bare', tokens: {} });
  const bare = await w.terminal({ env: { HERDR_PANE_ID: 'p_bare', HERDR_TAB_ID: '', HERDR_WORKSPACE_ID: '' } });
  await herdr.until(() => reportsOf('p_bare').length, 'a report from the slk given no tab id and no workspace id');
  await bare.stop();

  // The unix socket, when no TCP address is set. The socket here passes
  // every connection on to the harness's herdr.
  const socket = `${w.paths.work}/herdr.sock`;
  await w.exec(['socat', `UNIX-LISTEN:${socket},fork`, `TCP:${herdr.env.SLK_HERDR_ADDR}`], { detach: true });
  await until(async () => (await w.exec(['test', '-S', socket], { allowFail: true })).code === 0, 'the unix socket that leads to herdr');
  herdr.panes.set('p_unix', { pane_id: 'p_unix', tab_id: 't_1', workspace_id: 'w_1', terminal_id: 'term_unix', tokens: {} });
  await w.terminal({ env: { HERDR_PANE_ID: 'p_unix', SLK_HERDR_ADDR: '', HERDR_SOCKET_PATH: socket } });
  await herdr.until(() => reportsOf('p_unix').length, 'a report from the slk given only a unix socket');
});

behavior('herdr/disabled-by-config', 'with [herdr] disabled = true a slk inside a herdr pane sends herdr nothing: no report, no tab name, no focus watch', async (t) => {
  const w = await world(t, { workspace: withAgent(), config: { 'config.toml': '[herdr]\ndisabled = true\n' } });
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  // An agent's thread, which a slk that speaks to herdr reports and names its tab after.
  await openAgentThread(tui);
  await stays(() => herdr.requests.length === 0, `herdr is sent nothing with [herdr] disabled = true (it got ${herdr.requests.map((r) => r.method).join(', ')})`, 1500);
});

behavior('herdr/one-request-per-connection', 'slk opens a fresh connection for each request and closes it once answered: the event subscription is the one connection it keeps open', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await herdr.subscribed();
  await openChannel(tui, 'launch');
  await herdr.until(() => herdr.sent('pane.report_metadata').some((r) => r.params.title === '#launch'), 'the report of #launch');
  assert.ok(herdr.requests.length >= 7, `slk made several requests (${herdr.requests.length})`);

  // The container's connections to herdr's port that slk has not closed:
  // established (01), or closed by herdr alone (08).
  const port = Number(herdr.env.SLK_HERDR_ADDR.split(':')[1]).toString(16).toUpperCase().padStart(4, '0');
  const open = async () => Number((await w.exec(['sh', '-c', `awk '$3 ~ /:${port}$/ && ($4 == "01" || $4 == "08")' /proc/net/tcp | wc -l`])).stdout.trim());
  await until(async () => (await open()) === 1, `one connection of slk's to herdr left open after ${herdr.requests.length} requests, the event subscription's`, 3000);
});

behavior('herdr/seq-always-rises', 'every request of slk\'s that carries a seq reaches herdr with a seq that is not older than any this pane sent before: rows, titles, marks on the pane, changes of place and the release at the quit, and the first of a slk started again in the same pane is newer than the last of the one before', async (t) => {
  const w = await world(t, { workspace: withAgent() });
  const herdr = await herdrFor(w);
  // The harness's herdr reads a seq as a number of JSON, and slk's seqs
  // (nanoseconds) are past what such a number holds exactly: two seqs
  // less than 256 apart read as one, so "not older" is all that can be
  // held between two requests slk stamps one after the other.
  const withSeq = () => herdr.requests.filter((r) => typeof r.params.seq === 'number');
  const rises = (from = 0) => {
    const all = withSeq();
    for (let i = Math.max(from, 1); i < all.length; i++) assert.ok(all[i].params.seq >= all[i - 1].params.seq, `the seq of every request is not older than the seq of the request before it (${all[i].method} with ${all[i].params.seq} after ${all[i - 1].method} with ${all[i - 1].params.seq})`);
  };

  // A row, an agent's thread, something new in it, a change of place, the quit.
  const tui = await w.terminal();
  await connected(tui);
  await openAgentThread(tui);
  await herdr.until(() => herdr.sent('tab.rename').length && withSeq().some((r) => r.params.tokens), 'the thread tracked: its tab named and the mark on the pane');
  await w.workspace.post('agents', { from: 'claude', text: 'The queue is clear now.', thread: w.workspace.history('agents')[0].ts });
  await herdr.until(() => herdr.sent('pane.report_agent').some((r) => r.params.message), 'the report of the new reply');
  await tui.keys('Escape');
  await herdr.until(() => herdr.sent('pane.report_agent_session').length, 'pane.report_agent_session for the place with the thread closed');
  await quit(tui);
  await herdr.until(() => herdr.sent('pane.release_agent').length, 'pane.release_agent at the quit');
  const kinds = new Set(withSeq().map((r) => r.method));
  assert.deepEqual([...kinds].sort(), ['pane.release_agent', 'pane.report_agent', 'pane.report_agent_session', 'pane.report_metadata'], 'the requests that carry a seq');
  rises();

  // slk started again in the same pane.
  const before = withSeq().length;
  const last = withSeq().at(-1).params.seq;
  const again = await w.terminal();
  await connected(again);
  await openChannel(again, 'launch');
  await herdr.until(() => withSeq().slice(before).some((r) => r.params.title === '#launch'), 'the report of #launch from the slk started again');
  assert.ok(withSeq()[before].params.seq > last, `the first seq of the slk started again in the pane is newer than the last of the one before (${withSeq()[before].params.seq} after ${last})`);
  rises(before);
});

behavior('herdr/report-shape', 'a report is pane.report_agent with the pane id, source slk, the agent\'s name, the state and the seq, with message left out when there is none, then pane.report_metadata with the pane id, source, the name to show, the title and a seq', async (t) => {
  const w = await world(t, { workspace: withAgent() });
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await openAgentThread(tui);

  const named = (r) => r.method === 'pane.report_metadata' && r.params.display_agent === '@claude';
  await herdr.until(() => herdr.requests.some(named), 'the report of the agent\'s thread, and its metadata');
  const at = herdr.requests.findIndex((r) => r.method === 'pane.report_agent' && r.params.agent === 'slack-claude');
  assert.ok(at >= 0 && at < herdr.requests.findIndex(named), 'pane.report_agent comes first, then pane.report_metadata');
  const { seq, resume_argv: resume, ...agent } = herdr.requests[at].params;
  assert.deepEqual(agent, { pane_id: 'p_1', source: 'slk', agent: 'slack-claude', state: 'idle' }, 'pane.report_agent names the pane, the source, the agent and the state, and message is left out when there is none');
  assert.equal(typeof seq, 'number');
  const { seq: metaSeq, ...metadata } = herdr.requests.find(named).params;
  assert.deepEqual(metadata, { pane_id: 'p_1', source: 'slk', display_agent: '@claude', title: '#agents @claude the badge printer jams on long names' });
  assert.equal(typeof metaSeq, 'number');
});

behavior('herdr/completion-is-working-then-idle', 'to tell herdr there is something new to read slk sends three requests in order: the agent working, the agent idle with the message, then the metadata', async (t) => {
  const w = await world(t, { workspace: withAgent() });
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await openAgentThread(tui);
  await herdr.until(() => herdr.sent('tab.rename').length, 'the thread tracked: its tab named');
  await stays(() => !herdr.sent('pane.report_agent').some((r) => r.params.message), 'no report with a message before anything is new', 500);
  const before = herdr.requests.length;

  await w.workspace.post('agents', { from: 'claude', text: 'The queue is clear now.', thread: w.workspace.history('agents')[0].ts });
  await herdr.until(() => herdr.requests.slice(before).some((r) => r.method === 'pane.report_metadata'), 'the reports of the new reply');
  const told = herdr.requests.slice(before).filter((r) => r.method.startsWith('pane.report_')).slice(0, 3).map((r) => [r.method, r.params.state, r.params.message]);
  assert.deepEqual(told, [['pane.report_agent', 'working', undefined], ['pane.report_agent', 'idle', '1 new'], ['pane.report_metadata', undefined, undefined]], 'the agent working, then idle with the message, then the metadata');
});

behavior('herdr/herdr-down-does-not-stall-slk', 'with herdr refusing every connection nothing is shown to the reader for a report that did not get through, and slk\'s keys and Slack traffic go on as before', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  // slk reaches herdr through a unix socket that passes every connection
  // on, so that the test can take herdr away once slk is up.
  const socket = `${w.paths.work}/herdr.sock`;
  const relay = `${w.paths.work}/herdr-relay.pid`;
  await w.exec(['setsid', 'sh', '-c', `echo $$ >${relay} && exec socat UNIX-LISTEN:${socket},fork TCP:${herdr.env.SLK_HERDR_ADDR}`], { detach: true });
  await until(async () => (await w.exec(['test', '-S', socket], { allowFail: true })).code === 0, 'the unix socket that leads to herdr');
  const tui = await w.terminal({ env: { SLK_HERDR_ADDR: '', HERDR_SOCKET_PATH: socket } });
  await tui.until((s) => s.includes('● Connected') && s.includes('Reminder: the floor plan is pinned in the lobby.'), '#general, connected, while herdr still answers');
  await herdr.subscribed();
  await herdr.until(() => herdr.sent('pane.report_metadata').length, 'slk\'s first report, while herdr still answers');

  // herdr goes: the relay and its connections end, the subscription's
  // too, and the socket refuses from then on.
  await w.exec(['sh', '-c', `kill -TERM -$(cat ${relay})`]);
  await until(async () => (await w.exec(['socat', '-u', 'OPEN:/dev/null', `UNIX-CONNECT:${socket}`], { allowFail: true })).code !== 0, 'herdr\'s socket refusing a connection');
  const heard = herdr.requests.length;
  const down = 'while herdr refuses every connection';

  // A thread opened and closed: each changes slk's place, which it reports.
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('› Thread') && s.includes('I will bring the mounting kit.'), `the thread opened by Enter, ${down}`);
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), `the thread closed by Escape, ${down}`);
  await w.workspace.post('general', { from: 'ben', text: 'The van is booked for eight.' });
  const screen = await tui.until((s) => s.includes('The van is booked for eight.'), `a message that arrives ${down}`);
  assert.doesNotMatch(screen, /herdr/i, 'the screen says nothing of herdr');
  assert.equal(herdr.requests.length, heard, 'herdr heard nothing more: every connection was refused');
});

behavior('herdr/quit-releases-the-pane', 'when the reader quits slk cleanly, slk sends pane.release_agent for its pane after the reports already on their way', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await herdr.until(() => herdr.sent('pane.report_metadata').length, 'slk\'s report of its pane');
  assert.equal(herdr.sent('pane.release_agent').length, 0);

  await tui.keys('Q');
  await tui.until((s) => s.includes('Quit slk?'), 'the question "Quit slk?"');
  await tui.keys('y');
  await herdr.until(() => herdr.sent('pane.release_agent').length, 'pane.release_agent for slk\'s pane at the quit');
  await until(() => tui.exited(), 'slk ended');
  const { seq, ...release } = herdr.sent('pane.release_agent')[0].params;
  assert.deepEqual(release, { pane_id: 'p_1', source: 'slk', agent: 'slk' });
  assert.equal(herdr.requests.at(-1).method, 'pane.release_agent', 'the release is the last request: the reports went before it');
  assert.ok(seq >= herdr.sent('pane.report_metadata').at(-1).params.seq, 'and its seq is not older than the last report\'s');
});
