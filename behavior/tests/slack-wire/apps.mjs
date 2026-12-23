// Slack's side of apps: the shortcuts installed apps offer, the form one
// opens, and an app's Home. Nothing here was copied from a real Slack;
// the shapes are the ones Slack's web client is sent.
import { kiosk } from '../../harness/world.mjs';

// Two apps: Roster offers a shortcut of the whole workspace's (type
// global_action) and a message shortcut, Notes a message shortcut.
export const SHORTCUTS = {
  ok: true,
  app_actions: [
    { app_id: 'A0ROSTER', app_name: 'Roster', actions: [{ action_id: '900', name: 'Open the roster', type: 'global_action' }, { action_id: '901', name: 'File a ticket', type: 'message_action' }] },
    { app_id: 'A0NOTES', app_name: 'Notes', actions: [{ action_id: '902', name: 'Save as a note', type: 'message_action' }] },
  ],
};

// ticketForm is Roster's form: one field, whose label is given.
export const ticketForm = (label, { id = 'V0FORM', root = id } = {}) => ({
  id, team_id: 'T0KIOSK', type: 'modal',
  blocks: [{ type: 'input', block_id: 'ticket', label: { type: 'plain_text', text: label }, optional: false, element: { type: 'plain_text_input', action_id: 'summary' } }],
  private_metadata: '', callback_id: 'ticket', state: { values: {} }, hash: 'h',
  title: { type: 'plain_text', text: 'New ticket' }, close: { type: 'plain_text', text: 'Cancel' }, submit: { type: 'plain_text', text: 'File' },
  previous_view_id: null, root_view_id: root, app_id: 'A0ROSTER', external_id: '', app_installed_team_id: 'T0KIOSK', bot_id: 'B0ROSTER',
});

// viewOpened is the frame Slack sends when an app opens a form for the
// reader: it echoes the client_token of the shortcut that asked for it.
export const viewOpened = (clientToken, view) => ({ type: 'view_opened', view_id: view.id, root_view_id: view.root_view_id, previous_view_id: null, client_token: clientToken, view_type: 'modal', app_id: view.app_id, app_installed_team_id: 'T0KIOSK', view, channel_id: null, event_ts: '1700000100.000100' });

// viewUpdated is the frame for a form the app changed; view null when
// Slack sends only its id.
export const viewUpdated = (viewId, view) => ({ type: 'view_updated', view_id: viewId, root_view_id: viewId, view, app_id: 'A0ROSTER', event_ts: '1700000200.000100' });

// answerShortcuts makes Slack answer the shortcut list, and each run with
// what run() says (ok by default). The fake has neither method.
export async function answerShortcuts(slack, run = () => ({ ok: true })) {
  await slack.answer('apps.actions.list', () => SHORTCUTS);
  await slack.answer('apps.actions.v2.execute', run);
}

// openForm runs "File a ticket" on the selected message and has Roster
// open its form for it. It answers the run's request.
export async function openForm(w, tui, view) {
  const runs = w.slack.sent('apps.actions.v2.execute').length;
  await tui.keys('.');
  await tui.until((s) => s.includes('File a ticket'), 'the message\'s shortcuts');
  await tui.keys('Enter');
  const run = await w.slack.until(() => w.slack.sent('apps.actions.v2.execute')[runs], 'the shortcut\'s run');
  await w.slack.send(viewOpened(run.fields.client_token, view));
  await tui.until((s) => s.includes(view.blocks[0].label.text), 'the app\'s form');
  return run;
}

// The Home Dockbot published: a button, and a menu of two choices.
export const HOME = {
  id: 'V0HOME', team_id: 'T0KIOSK', type: 'home',
  blocks: [
    { type: 'header', block_id: 'title', text: { type: 'plain_text', text: 'Loading docks' } },
    { type: 'section', block_id: 'dock3', text: { type: 'mrkdwn', text: 'Dock 3 is free' }, accessory: { type: 'button', text: { type: 'plain_text', text: 'Book dock 3' }, action_id: 'book', value: 'dock-3' } },
    { type: 'actions', block_id: 'sort', elements: [{ type: 'static_select', action_id: 'order', initial_option: { text: { type: 'plain_text', text: 'Nearest first' }, value: 'near' }, options: [{ text: { type: 'plain_text', text: 'Nearest first' }, value: 'near' }, { text: { type: 'plain_text', text: 'Largest first' }, value: 'large' }] }] },
  ],
  private_metadata: '', callback_id: '', state: { values: {} }, hash: 'h', title: { type: 'plain_text', text: 'Dockbot' },
  root_view_id: 'V0HOME', app_id: 'A0DOCK', external_id: '', app_installed_team_id: 'T0KIOSK', bot_id: 'B0DOCK',
};

// withDockbot is the kiosk workspace with an app, Dockbot, and the
// reader's direct message with it.
export function withDockbot() {
  const data = kiosk();
  data.users.push({ id: 'U0DOCK', name: 'dockbot', real_name: 'Dockbot', slack: { is_bot: true, profile: { bot_id: 'B0DOCK', api_app_id: 'A0DOCK' } } });
  data.channels.push({ id: 'D0DOCK', name: 'dockbot', slack: { is_im: true, is_channel: false, user: 'U0DOCK', is_open: true }, messages: [{ from: 'dockbot', text: 'Dock 3 is free until noon.' }] });
  return data;
}

// answerHome makes Slack answer for Dockbot's Home, and each press on it
// with what press() says (ok by default).
export async function answerHome(slack, press = () => ({ ok: true })) {
  await slack.adjust('conversations.info', (standard, f) => (f.return_app_home ? { ...standard, app_home: { app_id: 'A0DOCK', app_installed_team_id: 'T0KIOSK', conversation_id: 'D0DOCK', home_tab_enabled: true, messages_tab_enabled: true, home_view_id: 'V0HOME' }, home_view: HOME } : standard));
  await slack.answer('apps.home.dispatchOpenEvent', () => ({ ok: true }));
  await slack.answer('blocks.actions', press);
}
