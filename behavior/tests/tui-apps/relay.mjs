// Slack's side of the tui-apps tests: an invented app, Relay, installed
// in the kiosk workspace, and what Slack answers and sends for it. The
// fake Slack has no method for an app's Home, for message shortcuts or
// for views, so each is answered here, in the shapes Slack's web client
// gets. A test that needs another answer gives its own with
// w.slack.answer.
//
// The methods answered here that the fake lacks: apps.home.dispatchOpenEvent,
// blocks.actions, apps.actions.list, apps.actions.v2.execute, views.submit,
// views.close, dnd.teamInfo. Tests answer views.get and conversations.open
// where they meet them.
import { kiosk, world } from '../../harness/world.mjs';

export const RELAY = { name: 'Relay', user: 'U0RELAY', dm: 'D0RELAY', app: 'A0RELAY', bot: 'B0RELAY', home: 'V0RELAYHOME' };
// Relay's row in the channel list, and its name as slk says it (its handle).
export const ROW = '▣ relay';

// withRelay is the kiosk workspace with Relay in it: a bot user, and the
// direct message between Relay and the reader, with what was said there:
// a text is Relay's, { from, text } someone else's (the reader is ana).
export function withRelay({ said = ['Relay is set up for this workspace.'] } = {}) {
  const data = kiosk();
  data.users.push({ id: RELAY.user, name: 'relay', real_name: RELAY.name, slack: { is_bot: true, is_app_user: true, profile: { bot_id: RELAY.bot, api_app_id: RELAY.app } } });
  data.channels.push({
    id: RELAY.dm,
    name: 'relay',
    slack: { is_channel: false, is_im: true, is_open: true, user: RELAY.user, name: undefined, name_normalized: undefined },
    messages: said.map((m) => (typeof m === 'string' ? { from: 'relay', text: m } : m)),
  });
  return data;
}

export const plain = (t) => ({ type: 'plain_text', text: t, emoji: true });

// What an app publishes: blocks, by their short forms.
export const header = (t, id) => ({ type: 'header', block_id: id || `h-${t}`, text: plain(t) });
export const section = (t, id, accessory) => ({ type: 'section', block_id: id || `s-${t}`, text: { type: 'mrkdwn', text: t, verbatim: false }, ...(accessory ? { accessory } : {}) });
export const button = (label, action, more = {}) => ({ type: 'button', action_id: action, text: plain(label), ...more });
export const actions = (id, ...elements) => ({ type: 'actions', block_id: id, elements });
export const option = (label, value) => ({ text: plain(label), value });
export const select = (action, options, initial) => ({ type: 'static_select', action_id: action, options, ...(initial ? { initial_option: initial } : {}) });
export const confirm = (title, body, yes, no) => ({ title: plain(title), text: plain(body), ...(yes ? { confirm: plain(yes) } : {}), ...(no ? { deny: plain(no) } : {}) });
export const input = (id, label, element, { optional = false } = {}) => ({ type: 'input', block_id: id, label: plain(label), optional, dispatch_action: false, element });
export const textInput = (action, more = {}) => ({ type: 'plain_text_input', action_id: action, ...more });

// homeView is Relay's Home as Slack holds it: the view object of
// conversations.info's home_view and of a view_updated event.
export function homeView(w, blocks, { id = RELAY.home, state = {}, app = RELAY.app } = {}) {
  const team = w.workspace.team.id;
  return {
    id, team_id: team, type: 'home', blocks, private_metadata: '', callback_id: '', state: { values: state }, hash: '1.relay',
    title: plain('Relay'), clear_on_close: false, notify_on_close: false, close: null, submit: null, previous_view_id: null,
    root_view_id: id, app_id: app, external_id: '', app_installed_team_id: team, bot_id: RELAY.bot,
  };
}

// modalView is a modal Relay opens, as view_opened and view_updated carry it.
export function modalView(w, blocks, { id = 'V0TICKET', title = 'File a ticket', submit = 'File', close = 'Discard' } = {}) {
  const team = w.workspace.team.id;
  return {
    id, team_id: team, type: 'modal', blocks, private_metadata: '', callback_id: 'ticket', state: { values: {} }, hash: '1.ticket',
    title: title === null ? null : plain(title), submit: submit ? plain(submit) : null, close: close ? plain(close) : null,
    clear_on_close: false, notify_on_close: false, previous_view_id: null, root_view_id: id, app_id: RELAY.app, external_id: '', app_installed_team_id: team, bot_id: RELAY.bot,
  };
}

// The socket frames Slack sends for a view: opened in answer to the run or
// press that carried token, and updated (with the view, or with none).
export const viewOpened = (view, token) => ({
  type: 'view_opened', view_id: view.id, root_view_id: view.root_view_id, previous_view_id: null, client_token: token, title: view.title, submit: view.submit, close: view.close,
  view_type: view.type, app_id: view.app_id, app_installed_team_id: view.app_installed_team_id, view, channel_id: null, event_ts: '1700000000.000200',
});
export const viewUpdated = (view, { inline = true } = {}) => ({
  type: 'view_updated', view_id: view.id, root_view_id: view.root_view_id, previous_view_id: null, view_type: view.type, app_id: view.app_id, app_installed_team_id: view.app_installed_team_id,
  view: inline ? view : null, event_ts: '1700000000.000300',
});

// slackHoldsRelay makes the fake answer for Relay as Slack does: the
// direct message is one of the reader's open ones, its conversations.info
// with return_app_home carries the app's tabs and its Home (home: a view
// object, or null for an app that has published none), and Slack takes
// the open event, a press, a shortcut's run, a submit and a close, and
// lists the workspace's shortcuts.
// It answers what Slack holds, for a test to change: { view, homeTab,
// messagesTab, shortcuts, info } (info: a function that answers
// conversations.info with return_app_home in Slack's place, when set).
export const SHORTCUTS = [
  { app_id: RELAY.app, app_name: 'Relay', actions: [{ action_id: '111', name: 'File a ticket', description: 'File a ticket about a message.', type: 'message_action' }, { action_id: '112', name: 'Open Relay', description: 'A shortcut of the whole workspace.', type: 'global_action' }] },
  { app_id: 'A0NOTES', app_name: 'Notes', actions: [{ action_id: '211', name: 'Save as note', description: 'Keep a message.', type: 'message_action' }] },
];
export async function slackHoldsRelay(w, { home = null, homeTab = true, messagesTab = true, shortcuts = SHORTCUTS } = {}) {
  const held = { view: home, homeTab, messagesTab, shortcuts, info: null };
  const team = w.workspace.team.id;
  // The direct messages of the workspace: Relay's, and any a test's data adds.
  const ims = w.workspace.channels.filter((c) => c.slack?.is_im).map((c) => c.id);
  await w.slack.adjust('client.userBoot', (std) => ({
    ...std,
    channels: std.channels.filter((c) => !c.is_im),
    ims: std.channels.filter((c) => c.is_im).map((c) => ({ id: c.id, user: c.user, is_im: true, is_open: true, is_archived: false, is_org_shared: false, created: c.created, updated: c.updated, context_team_id: team })),
  }));
  await w.slack.adjust('client.counts', (std) => ({
    ...std,
    channels: std.channels.filter((c) => !ims.includes(c.id)),
    ims: std.channels.filter((c) => ims.includes(c.id)).map((c) => ({ ...c, dm_count: c.has_unreads ? 1 : 0 })),
  }));
  await w.slack.adjust('users.channelSections.list', (std) => ({
    ...std,
    channel_sections: std.channel_sections.map((s) => (s.type !== 'channels' ? s : { ...s, channel_ids_page: { channel_ids: s.channel_ids_page.channel_ids.filter((id) => !ims.includes(id)), count: s.channel_ids_page.channel_ids.filter((id) => !ims.includes(id)).length } })),
  }));
  await w.slack.adjust('conversations.info', async (std, fields, request) => {
    if (fields.channel !== RELAY.dm || fields.return_app_home !== 'true') return std;
    if (held.info) {
      const said = await held.info(fields, request);
      if (said !== undefined) return said;
    }
    return {
      ...std,
      app_home: { app_id: RELAY.app, app_installed_team_id: team, conversation_id: RELAY.dm, home_tab_enabled: held.homeTab, messages_tab_enabled: held.messagesTab, home_view_id: held.view?.id },
      home_view: held.view,
    };
  });
  await w.slack.answer('apps.actions.list', () => ({ ok: true, app_actions: held.shortcuts }));
  // What slk asks about a bot's do-not-disturb, which the fake does not hold.
  await w.slack.answer('dnd.teamInfo', () => ({ ok: true, users: {} }));
  for (const method of ['apps.home.dispatchOpenEvent', 'blocks.actions', 'apps.actions.v2.execute', 'views.submit', 'views.close']) await w.slack.answer(method, () => ({ ok: true }));
  return held;
}

// publish is the app drawing its Home again: Slack holds the new view and
// tells the reader's clients on the socket.
export async function publish(w, held, view) {
  held.view = view;
  await w.slack.send(viewUpdated(view));
}

// The requests of a record that are one of the methods named.
export const of = (requests, ...methods) => requests.filter((r) => methods.includes(r.method));
// A request's own fields, without what Slack's client adds to every one.
export const own = (r) => Object.fromEntries(Object.entries(r.fields).filter(([k]) => !/^(token|fp|slack_route|_x_.*)$/.test(k)));

// The status bar is the terminal's last line with anything on it.
export const statusBar = (screen) => screen.split('\n').filter((line) => line.trim()).at(-1) || '';
export const connected = (tui) => tui.until((s) => statusBar(s).includes('● Connected'), '"Connected" in the status bar');

// The channel list is the screen's left column, the first 30 cells; the
// rest is the messages pane (and a thread beside it).
const LIST = 30;
export const pane = (screen) => screen.split('\n').map((line) => line.slice(LIST)).join('\n');
// The pane's rows as a reader reads them, top to bottom: without its
// borders, its blank rows and the status bar under it.
export const paneRows = (screen) => screen.split('\n').filter((line) => line.trim()).slice(0, -1).map((line) => line.slice(LIST))
  .filter((line) => !/^[\s┏┓┗┛━╭╮╰╯─]*$/.test(line)).map((line) => line.replace(/[┃│]/g, '').trim()).filter(Boolean);
// The Home's line of key hints: the pane's last row, above its border.
export const hint = (screen) => {
  const rows = screen.split('\n');
  const border = rows.findLastIndex((line) => /[┗╰]/.test(line));
  return border > 0 ? rows[border - 1].slice(LIST).replace(/[┃│]/g, '').trim() : '';
};
// Whether the keyboard is in the channel list: its border is drawn heavy.
export const inList = (screen) => screen.split('\n').filter((line) => line.startsWith('┃')).length > 3;
// The rows of the pane that the Home's bar `▌` marks: the focused section.
export const barred = (screen) => pane(screen).split('\n').filter((line) => /^\s*[┃│]▌/.test(line)).map((line) => line.replace(/^\s*[┃│]▌/, '').replace(/[┃│█\s]+$/, '').trim());

// Whether the message the keyboard is on in the messages pane is the one
// that says text: the selected message alone carries its whole date
// ("Wed Dec 23, 6:39 AM"), on its first row.
const WHOLE_DATE = /\b[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M/;
export const selected = (screen, text) => {
  const rows = pane(screen).split('\n');
  const at = rows.findIndex((row) => WHOLE_DATE.test(row));
  return at >= 0 && rows.slice(at, at + 2).join(' ').includes(text);
};

// click is a left click at a cell of the screen (column and row from 1),
// as a terminal reports it to a program that asked for the mouse: a press
// and a release, in the SGR form.
export const click = (tui, col, row) => tui.type(`\x1b[<0;${col};${row}M\x1b[<0;${col};${row}m`);
// clickOn clicks where the screen shows text: on its first cell, or dx
// cells to the right of it and dy rows under it.
export async function clickOn(tui, text, { dx = 0, dy = 0 } = {}) {
  const rows = (await tui.screen()).split('\n');
  const row = rows.findIndex((line) => line.includes(text));
  if (row < 0) throw new Error(`the screen does not show "${text}" to click on`);
  await click(tui, rows[row].indexOf(text) + 1 + dx, row + 1 + dy);
}

// The channel list's mark `▌` stands before the row the keyboard is on
// (and before the open conversation's).
export const listMarks = (screen) => screen.split('\n').map((line) => line.slice(0, LIST)).filter((line) => line.includes('▌')).join('\n');
const onRow = (screen, row) => screen.split('\n').some((line) => line.slice(0, LIST).includes(`▌${row}`));

// chooseRow chooses a row of the channel list with the keyboard, as a
// reader does: the keyboard goes to the list (h, unless it is there), the
// mark moves down or up a row at a time (j, or k for `up`) until it
// stands on the row, and Enter opens it. row is the row as drawn:
// "▣ relay", "# launch".
export async function chooseRow(tui, row, { up = false } = {}) {
  if (!inList(await tui.screen())) await tui.keys('h');
  await tui.until(inList, 'the keyboard in the channel list (its border drawn heavy)');
  for (let step = 0; step < 12; step++) {
    const screen = await tui.screen();
    if (onRow(screen, row)) break;
    await tui.keys(up ? 'k' : 'j');
    await tui.until((s) => listMarks(s) !== listMarks(screen), `the channel list's mark moving toward "${row}"`);
  }
  await tui.until((s) => onRow(s, row), `the channel list's mark on "${row}"`);
  await tui.keys('Enter');
}

// relayHome is a world with Relay in it and slk in a terminal, where the
// reader has chosen Relay's row: { w, tui, held, browser }. blocks is the
// Home Relay published (null: none yet); browser records what slk gives
// the program BROWSER names. The test waits for what the Home shows.
export async function relayHome(t, blocks, { state, said, rows, cols, herdr = false, choose = true, ...slack } = {}) {
  const w = await world(t, { workspace: withRelay(said ? { said } : {}) });
  const held = await slackHoldsRelay(w, { home: blocks ? homeView(w, blocks, { state }) : null, ...slack });
  const browser = await w.recorder('browser');
  const inHerdr = herdr ? await w.herdr() : undefined;
  const tui = await w.terminal({ env: { BROWSER: browser.path }, ...(rows ? { rows } : {}), ...(cols ? { cols } : {}) });
  await connected(tui);
  if (choose) await chooseRow(tui, ROW);
  return { w, tui, held, browser, herdr: inHerdr };
}

// presses is the presses Slack got (blocks.actions), each with its
// actions, container and state read from their JSON.
export const presses = (w) => w.slack.sent('blocks.actions').map((r) => ({ ...own(r), actions: JSON.parse(r.fields.actions), container: JSON.parse(r.fields.container), state: JSON.parse(r.fields.state) }));

// relayInGeneral is a world with Relay's shortcuts, and slk in a terminal
// on #general with its newest message selected: { w, tui, held, browser }.
export async function relayInGeneral(t, { rows, cols, workspace, ...slack } = {}) {
  const w = await world(t, { workspace: workspace || withRelay() });
  const held = await slackHoldsRelay(w, slack);
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path }, ...(rows ? { rows } : {}), ...(cols ? { cols } : {}) });
  await connected(tui);
  await tui.until((s) => s.includes('Reminder: the floor plan is pinned in the lobby.'), '#general with its newest message');
  return { w, tui, held, browser };
}

// runShortcut opens the shortcuts box on the selected message and runs
// its first shortcut, Relay's "File a ticket"; it answers the request
// Slack got for the run.
export async function runShortcut(w, tui) {
  const before = w.slack.sent('apps.actions.v2.execute').length;
  await tui.keys('.');
  await tui.until((s) => s.includes('Message actions') && s.includes('▌ File a ticket'), 'the box "Message actions" with "File a ticket" marked');
  await tui.keys('Enter');
  return w.slack.until(() => w.slack.sent('apps.actions.v2.execute')[before], 'the shortcut\'s run (apps.actions.v2.execute)');
}

// openForm runs the shortcut and has Relay answer with view, a modal; it
// answers once the modal's title shows.
export async function openForm(w, tui, view) {
  const run = await runShortcut(w, tui);
  await w.slack.send(viewOpened(view, run.fields.client_token));
  await tui.until((s) => formRows(s).length > 0 && formRows(s)[0].includes(view.title.text), `the form "${view.title.text}"`);
  return run;
}

// The rows of the box drawn over the screen (a form, the shortcuts box):
// what stands between its two side borders, top to bottom, without the
// indent. Left of the box a row may show the picture of a message's
// author, drawn as half blocks.
export const formRows = (screen) => pane(screen).split('\n').map((line) => /^\s*[┃│]▌?[▀\s]*│ (.*?)\s*│\s*[┃│]?\s*$/.exec(line)?.[1]).filter((row) => row !== undefined).map((row) => row.trim());

// Where the box's two side borders stand on each of its rows: [left,
// right] columns, one pair a row.
export const boxEdges = (screen) => screen.split('\n').map((line) => /^(.{30}\s*[┃│]▌?[▀\s]*)│ .*│(?=\s*[┃│]?\s*$)/.exec(line)).filter(Boolean).map((m) => [m[1].length, m[0].length - 1]);
// Whether a row of the box matches.
export const boxHas = (re) => (screen) => formRows(screen).some((row) => re.test(row));

// ticket is the modal most form tests fill: a title of 3 to 20
// characters, optional notes of several lines, an urgency (radio
// buttons) and an optional team (a select).
export const ticket = (w, over) => modalView(w, [
  input('b_title', 'Title', textInput('title', { placeholder: plain('A short title'), min_length: 3, max_length: 20 })),
  input('b_notes', 'Notes', textInput('notes', { multiline: true }), { optional: true }),
  input('b_urgency', 'Urgency', { type: 'radio_buttons', action_id: 'urgency', options: [option('Low', 'low'), option('High', 'high')] }),
  input('b_team', 'Team', { type: 'static_select', action_id: 'team', placeholder: plain('Pick a team'), options: [option('Floor', 'floor'), option('Desk', 'desk')] }, { optional: true }),
], over);

// ephemeral is the frame of a message Slack shows the reader alone, from
// Relay, in channel (an id) at ts.
export const ephemeral = (channel, ts, text, more = {}) => ({ type: 'message', subtype: 'bot_message', is_ephemeral: true, channel, user: RELAY.user, bot_id: RELAY.bot, text, ts, event_ts: ts, ...more });
// after is a time a little after a message's, for a frame of the test's own.
export const after = (ts, seconds = 30) => `${Number(ts.split('.')[0]) + seconds}.000200`;
