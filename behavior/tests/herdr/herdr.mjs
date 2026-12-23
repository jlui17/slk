// What the herdr tests say for herdr, and what they read off slk's
// terminal. The harness's herdr (w.herdr()) answers {} to everything;
// herdrFor gives it what a real herdr holds: panes, tabs and workspaces,
// the acknowledgement of the event subscription, and the events.
import { until } from '../../harness/behavior.mjs';

// The status bar is the terminal's last line.
export const statusBar = (screen) => screen.split('\n').filter((line) => line.trim()).at(-1) || '';

// connected waits until the status bar says Connected, and answers the
// screen.
export const connected = (tui) => tui.until((s) => statusBar(s).includes('● Connected'), '"Connected" in the status bar');

// herdrFor starts the world's herdr with slk's pane in it, before slk
// starts. inView says whether slk's tab is on screen at the start; label
// is the tab's name. It answers the harness's herdr with, beside:
//
//   panes, tabs, workspaces   what herdr holds, by id; a test changes them
//   view(inView)              the reader looks at slk's tab, or away: herdr
//                             holds it so and sends the focus event
//   moved(to)                 slk's pane is moved: { pane, tab, workspace }
//   subscribed()              waits until slk's event subscription stands
//   of(...methods)            the requests of those methods, in order
export async function herdrFor(w, { pane = 'p_1', tab = 't_1', workspace = 'w_1', inView = true, label = '1', terminal = 'term_1' } = {}) {
  const herdr = await w.herdr({ pane, tab, workspace });
  const other = 't_elsewhere';
  herdr.panes = new Map([[pane, { pane_id: pane, tab_id: tab, workspace_id: workspace, terminal_id: terminal, tokens: {} }]]);
  herdr.tabs = new Map([[tab, { tab_id: tab, workspace_id: workspace, label }]]);
  herdr.workspaces = new Map([[workspace, { workspace_id: workspace, focused: true, active_tab_id: inView ? tab : other }]]);
  herdr.own = { pane, tab, workspace };
  let made = 0;

  const missing = (what, id) => ({ error: { code: `${what}_not_found`, message: `${what} ${id} not found` } });
  herdr.answer('pane.get', ({ pane_id }) => (herdr.panes.has(pane_id) ? { pane: herdr.panes.get(pane_id) } : missing('pane', pane_id)));
  herdr.answer('pane.focus', ({ pane_id }) => (herdr.panes.has(pane_id) ? { pane: herdr.panes.get(pane_id) } : missing('pane', pane_id)));
  herdr.answer('pane.list', () => ({ panes: [...herdr.panes.values()] }));
  herdr.answer('workspace.get', ({ workspace_id }) => (herdr.workspaces.has(workspace_id) ? { workspace: herdr.workspaces.get(workspace_id) } : missing('workspace', workspace_id)));
  herdr.answer('tab.get', ({ tab_id }) => (herdr.tabs.has(tab_id) ? { tab: herdr.tabs.get(tab_id) } : missing('tab', tab_id)));
  herdr.answer('tab.rename', ({ tab_id, label: to }) => {
    if (!herdr.tabs.has(tab_id)) return missing('tab', tab_id);
    herdr.tabs.get(tab_id).label = to;
    return { tab: herdr.tabs.get(tab_id) };
  });
  // A pane's marks (tokens) are kept as herdr keeps them, and given back
  // with the pane.
  herdr.answer('pane.report_metadata', ({ pane_id, tokens }) => {
    if (tokens && herdr.panes.has(pane_id)) Object.assign(herdr.panes.get(pane_id).tokens, tokens);
    return {};
  });
  herdr.answer('events.subscribe', () => ({ type: 'subscription_started' }));
  herdr.answer('pane.split', ({ target_pane_id }) => {
    const from = herdr.panes.get(target_pane_id);
    if (!from) return missing('pane', target_pane_id);
    const made_ = { pane_id: `p_new${++made}`, tab_id: from.tab_id, workspace_id: from.workspace_id, terminal_id: `term_new${made}`, tokens: {} };
    herdr.panes.set(made_.pane_id, made_);
    return { pane: made_ };
  });
  herdr.answer('tab.create', ({ workspace_id, label: named }) => {
    const n = ++made;
    const t = { tab_id: `t_new${n}`, workspace_id, label: named };
    const p = { pane_id: `p_new${n}`, tab_id: t.tab_id, workspace_id, terminal_id: `term_new${n}`, tokens: {} };
    herdr.tabs.set(t.tab_id, t);
    herdr.panes.set(p.pane_id, p);
    return { tab: t, root_pane: p };
  });
  herdr.answer('pane.close', ({ pane_id }) => {
    herdr.panes.delete(pane_id);
    return {};
  });
  herdr.answer('tab.close', ({ tab_id }) => {
    herdr.tabs.delete(tab_id);
    return {};
  });

  herdr.of = (...methods) => herdr.requests.filter((r) => methods.includes(r.method));
  herdr.subscribed = () => herdr.until(() => herdr.sent('events.subscribe').length, 'slk\'s subscription to herdr\'s events');
  herdr.view = (inView_) => {
    const ws = herdr.workspaces.get(herdr.own.workspace);
    ws.active_tab_id = inView_ ? herdr.own.tab : other;
    herdr.event({ event: 'tab_focused', data: { type: 'tab_focused', workspace_id: ws.workspace_id, tab_id: ws.active_tab_id } });
  };
  herdr.moved = ({ pane: toPane, tab: toTab, workspace: toWorkspace, inView: seen = true, terminal: withTerminal = true }) => {
    const was = herdr.panes.get(herdr.own.pane);
    herdr.panes.delete(herdr.own.pane);
    const now = { ...was, pane_id: toPane, tab_id: toTab, workspace_id: toWorkspace };
    herdr.panes.set(toPane, now);
    if (!herdr.tabs.has(toTab)) herdr.tabs.set(toTab, { tab_id: toTab, workspace_id: toWorkspace, label: '1' });
    if (!herdr.workspaces.has(toWorkspace)) herdr.workspaces.set(toWorkspace, { workspace_id: toWorkspace, focused: true, active_tab_id: seen ? toTab : other });
    const previous = herdr.own.pane;
    herdr.own = { pane: toPane, tab: toTab, workspace: toWorkspace };
    const sent = { pane_id: toPane, tab_id: toTab, workspace_id: toWorkspace, ...(withTerminal ? { terminal_id: was.terminal_id } : {}) };
    herdr.event({ event: 'pane_moved', data: { type: 'pane_moved', previous_pane_id: previous, pane: sent } });
  };
  return herdr;
}

// The channel list's rows on the screen, top to bottom: { name, marked }.
const channelRows = (screen) => screen.split('\n').map((line) => line.match(/^[│┃]\s*(▌?)\s*# ([a-z0-9-]+)\s/)).filter(Boolean).map((m) => ({ name: m[2], marked: m[1] === '▌' }));

// openChannel opens a channel from the channel list, by the keys a reader
// uses: h to the list, j or k to the row, Enter. It answers the screen
// with the channel in front. No thread may be open.
export async function openChannel(tui, name) {
  const before = channelRows(await tui.screen());
  const from = before.findIndex((r) => r.marked);
  const to = before.findIndex((r) => r.name === name);
  if (from < 0 || to < 0) throw new Error(`the channel list does not show #${name} and the open channel: ${JSON.stringify(before)}`);
  await tui.keys('h');
  await tui.until((s) => s.startsWith('┏'), 'the channel list focused after h');
  for (let i = 0; i < Math.abs(to - from); i++) await tui.keys(to < from ? 'k' : 'j');
  await tui.keys('Enter');
  return tui.until((s) => new RegExp(`[┃│] # ${name}\\s`).test(s.split('\n')[1] || '') && statusBar(s).includes(`#${name}`), `#${name} open`);
}

// openThread opens the thread of the selected message (Enter) and answers
// the screen once the thread's side is up.
export async function openThread(tui) {
  await tui.keys('Enter');
  return tui.until((s) => s.includes('› Thread'), 'the thread\'s side');
}

// A Slack link to a message, as Slack writes them.
export const linkTo = (w, channel, ts, thread) => {
  const c = w.workspace.channel(channel);
  return `https://${w.workspace.team.domain}.slack.com/archives/${c.id}/p${ts.replace('.', '')}${thread ? `?thread_ts=${thread}&cid=${c.id}` : ''}`;
};

// openAgentThread opens #agents and the thread of its selected message,
// once the mention in it shows the agent's name: slk takes a thread for an
// agent's only when it knows the mentioned user is a bot.
export async function openAgentThread(tui) {
  await openChannel(tui, 'agents');
  await tui.until((s) => s.includes('@claude') && !s.includes('@U0CLAUDE'), 'the agent\'s name in the mention');
  return openThread(tui);
}

// focused is the terminal telling slk that it has focus, as a terminal
// does when its window comes to the front (the report ESC [ I). Inside
// tmux, where the harness runs slk, slk marks nothing read on arrival
// until it has heard one such report.
export const focused = (tui) => tui.type('\x1b[I');

// reportedThread waits until slk has reported the agent's thread whose
// first message holds words: the thread is the tracked one from then on.
export const reportedThread = (herdr, words) => herdr.until(() => herdr.sent('pane.report_metadata').some((r) => (r.params.title || '').includes(words)), `slk's report of the agent's thread "${words}"`);

// nextThread closes the open thread and opens the one of the message
// above the selected one.
export async function nextThreadUp(tui) {
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('› Thread'), 'the thread closed by Escape');
  await tui.keys('k');
  return openThread(tui);
}

// The cells a label takes: the tests' labels are plain letters, one cell each.
export const renames = (herdr) => herdr.sent('tab.rename').map((r) => r.params.label);

// quit is the reader quitting slk: Q, y to the question, and slk gone.
export async function quit(tui) {
  await tui.keys('Q');
  await tui.until((s) => s.includes('Quit slk?'), 'the question "Quit slk?"');
  await tui.keys('y');
  await until(() => tui.exited(), 'slk ended after Q and y');
}

// inPane starts a slk whose shell says it is herdr's pane id, in the tab
// of the world's own pane (so in view), and answers its terminal once
// connected. herdr holds the pane from then on.
export async function inPane(w, herdr, id, { args = [], env = {} } = {}) {
  if (!herdr.panes.has(id)) herdr.panes.set(id, { pane_id: id, tab_id: herdr.own.tab, workspace_id: herdr.own.workspace, terminal_id: `term_of_${id}`, tokens: {} });
  const tui = await w.terminal({ args, env: { HERDR_PANE_ID: id, ...env } });
  await connected(tui);
  return tui;
}

// places is what slk's cache holds as each pane's saved place, by pane:
// { workspace, channel, thread }.
export async function places(w) {
  const rows = await w.cache('select pane_key, workspace_id, channel_id, thread_ts from pane_state order by pane_key');
  return Object.fromEntries(rows.map((r) => [r.pane_key, { workspace: r.workspace_id, channel: r.channel_id, thread: r.thread_ts }]));
}

// The header's channel: the conversation in front.
export const inFront = (screen, name) => new RegExp(`[┃│] # ${name}\\s`).test(screen.split('\n')[1] || '') && statusBar(screen).includes(`#${name}`);

// A link to a thread, the way slk writes one for herdr.
export const threadLink = (w, channel, thread) => linkTo(w, channel, thread, thread);

// savePlaces leaves a saved place for each pane of wanted ({ pane: link }):
// a slk is started in each, with the link to open when one is given, and
// stopped once its place is in the cache. The panes stay in herdr.
export async function savePlaces(w, herdr, wanted) {
  const tuis = await Promise.all(Object.entries(wanted).map(([pane, link]) => inPane(w, herdr, pane, { args: link ? [link] : [] })));
  await until(async () => {
    const at = await places(w);
    return Object.entries(wanted).every(([pane, link]) => at[pane] && (link ? at[pane].thread && link.includes(`thread_ts=${at[pane].thread}`) : true));
  }, 'the place of every pane saved in the cache', 30_000);
  await Promise.all(tuis.map((tui) => tui.stop()));
}
