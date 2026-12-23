import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { asked, connected, of, openChannel } from './terminal.mjs';
import { answerHome, answerShortcuts, HOME, openForm, ticketForm, viewOpened, viewUpdated, withDockbot } from './apps.mjs';

const RUN = 'apps.actions.v2.execute';

behavior('slack-wire/shortcut-list-request', 'for a message\'s shortcuts Slack receives one apps.actions.list with no field of its own, and slk offers each message shortcut in Slack\'s order with its app\'s name, leaving out the shortcuts that are no message\'s', async (t) => {
  const w = await world(t);
  await answerShortcuts(w.slack);
  const tui = await w.terminal();
  await connected(tui);

  await tui.keys('.');
  const screen = await tui.until((s) => /File a ticket\s+Roster/.test(s) && /Save as a note\s+Notes/.test(s), 'the two message shortcuts, each with its app\'s name');
  assert.ok(screen.indexOf('File a ticket') < screen.indexOf('Save as a note'), 'in Slack\'s order');
  assert.doesNotMatch(screen, /Open the roster/, 'a shortcut that is no message\'s is left out');
  await stays(() => of(w.slack.requests, 'apps.actions.list').length === 1, 'one apps.actions.list', 1000);
  assert.deepEqual(asked(of(w.slack.requests, 'apps.actions.list')[0]), {}, 'no field but the token');
});

behavior('slack-wire/shortcut-run-request', 'running a message\'s shortcut sends one apps.actions.v2.execute with action_id, app_id, a client_token and the conversation and message as context; an answer that is not ok is said as a refusal with Slack\'s code, or "refused", and never taken as run', async (t) => {
  const w = await world(t);
  let answer = { ok: true };
  await answerShortcuts(w.slack, () => answer);
  const tui = await w.terminal();
  await connected(tui);
  // The message above the newest: the one the shortcut is run on.
  const message = w.workspace.history('general')[1];
  await tui.keys('k');
  const run = async () => {
    await tui.keys('.');
    await tui.until((s) => /File a ticket\s+Roster/.test(s), 'the message\'s shortcuts');
    await tui.keys('Enter');
  };

  await run();
  await tui.until((s) => s.includes('Waiting for Roster…'), 'the run taken: "Waiting for Roster…"');
  await stays(() => of(w.slack.requests, RUN).length === 1, 'one apps.actions.v2.execute for the run', 1000);
  const { client_token: clientToken, context, ...rest } = asked(of(w.slack.requests, RUN)[0]);
  assert.deepEqual(rest, { action_id: '901', app_id: 'A0ROSTER' }, 'the shortcut and its app');
  assert.deepEqual(JSON.parse(context), { channel_id: w.workspace.channel('general').id, message_ts: message.ts }, 'context names the conversation and the message');
  assert.ok(clientToken, 'a client_token');
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('Waiting for Roster…'), 'the wait closed');

  // Slack refuses, with a code and without one.
  for (const [refusal, said] of [[{ ok: false, error: 'ratelimited' }, 'File a ticket failed: ratelimited'], [{ ok: false }, 'File a ticket failed: refused']]) {
    answer = refusal;
    const before = of(w.slack.requests, RUN).length;
    await run();
    await w.slack.until(() => of(w.slack.requests, RUN).length === before + 1, 'the run, sent');
    const screen = await tui.until((s) => s.includes(said), `the refusal said: "${said}"`);
    assert.doesNotMatch(screen, /Waiting for Roster…/, 'a refused run is not taken as run');
    await tui.keys('Escape');
    // Esc and a key right after it reach slk as one key with Alt: the
    // notice is seen gone before the next run's key is pressed.
    await tui.until((s) => !s.includes(said), 'the refusal\'s notice gone');
  }
});

behavior('slack-wire/form-submit-and-close-requests', 'submitting an app\'s form sends one views.submit with view_id, a client_token and the fields\' values as state, read as accepted only when ok with no errors: field messages when errors is an object, else Slack\'s code or "refused"; closing it sends one views.close with view_id, root_view_id and a client_token', async (t) => {
  const w = await world(t);
  await answerShortcuts(w.slack);
  let answer;
  await w.slack.answer('views.submit', () => answer);
  await w.slack.answer('views.close', () => ({ ok: true }));
  const tui = await w.terminal();
  await connected(tui);
  await openForm(w, tui, ticketForm('What is broken?'));
  await tui.type('The lobby screen');
  await tui.until((s) => s.includes('The lobby screen'), 'the typed words in the form\'s field');

  // Each answer of Slack's that is not an acceptance leaves the form open
  // and says why.
  const refusals = [
    [{ ok: true, response_action: 'errors', errors: { ticket: 'Say which screen.' } }, '! Say which screen.'],
    [{ ok: false, error: 'invalid_arguments', errors: { ticket: 'Name the floor too.' } }, '! Name the floor too.'],
    [{ ok: false, error: 'ratelimited' }, '! ratelimited'],
    [{ ok: false }, '! refused'],
    [{ ok: false, error: 'invalid_state', errors: ['state is not valid'] }, '! invalid_state'],
  ];
  for (const [refusal, said] of refusals) {
    answer = refusal;
    const before = of(w.slack.requests, 'views.submit').length;
    await tui.keys('C-s');
    await w.slack.until(() => of(w.slack.requests, 'views.submit').length === before + 1, 'a views.submit');
    const screen = await tui.until((s) => s.includes(said), `"${said}" under the form, for ${JSON.stringify(refusal)}`);
    assert.ok(screen.includes('What is broken?'), 'the form stays open: the submit was not read as accepted');
  }
  const { client_token: submitToken, state, ...submit } = asked(of(w.slack.requests, 'views.submit')[0]);
  assert.deepEqual(submit, { view_id: 'V0FORM' });
  assert.deepEqual(JSON.parse(state), { values: { ticket: { summary: { type: 'plain_text_input', value: 'The lobby screen' } } } }, 'state is the fields\' values');
  assert.ok(submitToken, 'a client_token');

  // ok with no errors: accepted, and the form closes.
  answer = { ok: true };
  await tui.keys('C-s');
  await tui.until((s) => !s.includes('What is broken?'), 'the form closed, once Slack accepted it');
  assert.equal(of(w.slack.requests, 'views.submit').length, refusals.length + 1, 'one views.submit a submit');
  assert.equal(of(w.slack.requests, 'views.close').length, 0, 'an accepted form is not closed in Slack as well');

  // A form the reader closes.
  await openForm(w, tui, ticketForm('Which door is stuck?', { id: 'V0SECOND', root: 'V0FIRST' }));
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('Which door is stuck?'), 'the form closed by the reader');
  await w.slack.until(() => of(w.slack.requests, 'views.close').length === 1, 'a views.close');
  await stays(() => of(w.slack.requests, 'views.close').length === 1, 'one views.close', 1000);
  const { client_token: closeToken, ...close } = asked(of(w.slack.requests, 'views.close')[0]);
  assert.deepEqual(close, { view_id: 'V0SECOND', root_view_id: 'V0FIRST' });
  assert.ok(closeToken, 'a client_token');
});

behavior('slack-wire/form-events-in', 'a view_opened frame opens the view it carries for the shortcut that asked for it, a view_updated frame replaces it, one whose view is null makes slk send one views.get for that view_id and use its answer, and a frame with neither changes nothing', async (t) => {
  const w = await world(t);
  await answerShortcuts(w.slack);
  await w.slack.answer('views.get', () => ({ ok: true, view: ticketForm('Which floor is it on?') }));
  await w.slack.answer('views.close', () => ({ ok: true }));
  const tui = await w.terminal();
  await connected(tui);

  // view_opened: the frame's view, as Slack sent it.
  await openForm(w, tui, ticketForm('What is broken?'));
  // view_updated with a view: the form is the new one.
  await w.slack.send(viewUpdated('V0FORM', ticketForm('Which screen is broken?')));
  await tui.until((s) => s.includes('Which screen is broken?') && !s.includes('What is broken?'), 'the form as the view_updated frame has it');
  assert.equal(of(w.slack.requests, 'views.get').length, 0, 'a frame that carries its view asks Slack nothing');

  // view_updated with no view: slk asks Slack for it.
  await w.slack.send(viewUpdated('V0FORM', null));
  await tui.until((s) => s.includes('Which floor is it on?'), 'the form as views.get answered it');
  await stays(() => of(w.slack.requests, 'views.get').length === 1, 'one views.get', 1000);
  assert.deepEqual(asked(of(w.slack.requests, 'views.get')[0]), { view_id: 'V0FORM' });

  // Neither a view nor an id: nothing changes.
  await w.slack.send({ type: 'view_updated', view: null, event_ts: '1700000300.000100' });
  // A frame slk does take, after it: its effect shows the one before was read.
  await w.slack.send(viewUpdated('V0FORM', ticketForm('Is it urgent?')));
  await tui.until((s) => s.includes('Is it urgent?'), 'the form as the last frame has it');
  assert.equal(of(w.slack.requests, 'views.get').length, 1, 'no views.get for a frame with neither a view nor an id');
});

behavior('slack-wire/app-home-requests', 'opening an app\'s direct message sends two conversations.info with channel and return_app_home=true, the Home\'s read and the check whether the reader may post, and once the Home shows one apps.home.dispatchOpenEvent with id, type=home and as service_team_id the team the answer says the app is installed in; an answer whose home_view is null shows a Home with no blocks, and one with a view shows that view', async (t) => {
  const w = await world(t, { workspace: withDockbot() });
  // What Slack holds of Dockbot's Home: none published yet. The app is
  // installed in another team than the reader's.
  let view = null;
  await w.slack.adjust('conversations.info', (standard, f) => (f.return_app_home ? { ...standard, app_home: { app_id: 'A0DOCK', app_installed_team_id: 'T0DOCKYARD', conversation_id: 'D0DOCK', home_tab_enabled: true, messages_tab_enabled: true, home_view_id: view?.id }, home_view: view } : standard));
  await w.slack.answer('apps.home.dispatchOpenEvent', () => ({ ok: true }));
  const reads = () => of(w.slack.requests, 'conversations.info').filter((r) => r.fields.return_app_home);
  const opens = () => of(w.slack.requests, 'apps.home.dispatchOpenEvent');
  const read = { channel: 'D0DOCK', return_app_home: 'true' };
  const open = { id: 'D0DOCK', type: 'home', service_team_id: 'T0DOCKYARD' };
  const tui = await w.terminal();
  await connected(tui);

  await openChannel(tui, 'dockbot');
  const empty = await tui.until((s) => /Home   Messages/.test(s) && /m messages/.test(s), 'the app\'s Home with its two tabs');
  assert.doesNotMatch(empty, /Loading docks|Dock 3 is free until noon\./, 'a Home with no blocks for an answer whose home_view is null, and not the direct message');
  await w.slack.until(() => reads().length >= 2 && opens().length >= 1, 'the requests of one opening');
  await stays(() => reads().length === 2 && opens().length === 1, 'two conversations.info and one apps.home.dispatchOpenEvent for one opening', 1500);
  assert.deepEqual(reads().map(asked), [read, read], 'each conversations.info names the direct message and asks for the app\'s Home');
  assert.deepEqual(opens().map(asked), [open], 'the open event names the conversation, type home, and the team the answer says the app is installed in');

  view = HOME;
  await openChannel(tui, 'general');
  await tui.until((s) => /Home   Messages/.test(s) === false, '#general in front');
  await openChannel(tui, 'dockbot');
  await tui.until((s) => s.includes('Loading docks') && s.includes('[ Book dock 3 ]'), 'the Home view as Slack sent it, at the next opening');
  await w.slack.until(() => reads().length >= 4 && opens().length >= 2, 'the requests of the second opening');
  await stays(() => reads().length === 4 && opens().length === 2, 'two conversations.info and one apps.home.dispatchOpenEvent for the second opening', 1500);
  assert.deepEqual(asked(opens()[1]), open);
});

behavior('slack-wire/app-home-click-request', 'a press on a button or a choice from a menu of an app\'s Home sends one blocks.actions with service_id, app_id, service_team_id, the one element as the view has it with its block\'s id and the choice made, the view as container, a client_token and the view\'s state; an answer that is not ok is said as a refusal with Slack\'s code', async (t) => {
  const w = await world(t, { workspace: withDockbot() });
  let answer = { ok: true };
  await answerHome(w.slack, () => answer);
  const tui = await w.terminal();
  await connected(tui);
  await openChannel(tui, 'dockbot');
  await tui.until((s) => s.includes('Loading docks') && s.includes('[ Book dock 3 ]'), 'the app\'s Home, with its button');

  // The button.
  await tui.keys('Enter');
  await w.slack.until(() => of(w.slack.requests, 'blocks.actions').length === 1, 'a blocks.actions for the press');
  const { client_token: pressToken, actions, container, state, ...press } = asked(of(w.slack.requests, 'blocks.actions')[0]);
  assert.deepEqual(press, { service_id: 'B0DOCK', app_id: 'A0DOCK', service_team_id: 'T0KIOSK' }, 'the view\'s bot, its app, and the team it is installed in');
  assert.deepEqual(JSON.parse(actions), [{ ...HOME.blocks[1].accessory, block_id: 'dock3' }], 'the one element as the view has it, with its block\'s id');
  assert.deepEqual(JSON.parse(container), { type: 'view', view_id: 'V0HOME' });
  assert.deepEqual(JSON.parse(state), { values: {} }, 'the view\'s field values, of which it has none');
  assert.ok(pressToken, 'a client_token');

  // The menu: down to it, open it, down to the second choice, choose.
  const menu = HOME.blocks[2].elements[0];
  await tui.keys('j');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('( ) Largest first'), 'the menu\'s choices');
  await tui.keys('j');
  await tui.keys('Enter');
  await w.slack.until(() => of(w.slack.requests, 'blocks.actions').length === 2, 'a blocks.actions for the choice');
  const chosen = JSON.parse(of(w.slack.requests, 'blocks.actions')[1].fields.actions);
  assert.deepEqual(chosen, [{ ...menu, block_id: 'sort', selected_option: menu.options[1] }], 'the menu as the view has it, with its block\'s id and the choice made');
  // The choice is a field value of the view from then on.
  const values = { values: { sort: { order: { type: 'static_select', selected_option: menu.options[1] } } } };
  assert.deepEqual(JSON.parse(of(w.slack.requests, 'blocks.actions')[1].fields.state), values, 'the view\'s field values: the choice just made');
  await stays(() => of(w.slack.requests, 'blocks.actions').length === 2, 'one blocks.actions a press', 1000);

  // Slack refuses a press.
  answer = { ok: false, error: 'ratelimited' };
  await tui.keys('k');
  await tui.keys('Enter');
  await w.slack.until(() => of(w.slack.requests, 'blocks.actions').length === 3, 'a blocks.actions for the refused press');
  assert.deepEqual(JSON.parse(of(w.slack.requests, 'blocks.actions')[2].fields.state), values, 'the view\'s field values on the press after the choice: the choice made');
  await tui.until((s) => /failed: ratelimited/.test(s), 'the refusal said with Slack\'s code: "… failed: ratelimited"');
});
