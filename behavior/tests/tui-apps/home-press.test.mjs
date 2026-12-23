// Pressing a control of an app's Home: what Slack gets, the link a press
// opens or waits for, the confirm box, a select, and the modal an app
// answers a press with.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { actions, barred, button, chooseRow, confirm, formRows, hint, homeView, option, pane, presses, publish, relayHome, section, select, statusBar, ticket, viewOpened, RELAY, ROW } from './relay.mjs';

const focusOn = (tui, name, what) => tui.until((s) => new RegExp(`enter ${name}  m messages$`).test(hint(s)), what || `the focus on the button "${name}" (the hint line names its keys)`);
const TRACK = button('Track', 'track', { value: 'screens' });
const HOME = [section('Screens arrive Thursday', 's1', TRACK), actions('a1', button('Earlier', 'earlier'), button('Later', 'later'))];
const waiting = (screen) => pane(screen).includes('Waiting for relay…');
const opened = (browser) => browser.calls();
// A link button's section is focused when the Home's bar stands on its row.
const onLink = (tui, label) => tui.until((s) => barred(s).some((row) => row.includes(`[ ${label} ]`)), `the focus on the link button "${label}" (the bar on its row)`);

behavior('tui-apps/home-enter-presses-button', 'Enter on a button of an app\'s Home sends Slack one blocks.actions with service_id, app_id, service_team_id, actions (the button as published, with its block\'s block_id), container (the view), client_token (web-<milliseconds>) and state (the Home\'s input state); the button keeps its label, nothing waits and the Home keeps its keys', async (t) => {
  const state = { b_sort: { sort: { type: 'static_select', selected_option: option('Oldest first', 'old') } } };
  const { w, tui } = await relayHome(t, HOME, { state });
  await focusOn(tui, 'track');
  await tui.keys('Enter');
  await w.slack.until(() => presses(w).length === 1, 'a blocks.actions for the press');
  const press = presses(w)[0];
  assert.deepEqual(Object.keys(press).sort(), ['actions', 'app_id', 'client_token', 'container', 'service_id', 'service_team_id', 'state'], 'the fields of the press');
  assert.deepEqual([press.service_id, press.app_id, press.service_team_id], [RELAY.bot, RELAY.app, w.workspace.team.id], 'service_id is the view\'s bot, app_id the app, service_team_id its team');
  assert.deepEqual(press.actions, [{ ...TRACK, block_id: 's1' }], 'actions is a list of one: the button as the app published it, with its block\'s block_id');
  assert.deepEqual(press.container, { type: 'view', view_id: RELAY.home }, 'container names the Home\'s view');
  assert.match(press.client_token, /^web-\d{13}$/, 'client_token is web-<milliseconds>');
  assert.deepEqual(press.state, { values: state }, 'state is the Home\'s input state');

  await stays(async () => { const s = await tui.screen(); return presses(w).length === 1 && pane(s).includes('[ Track ]') && !waiting(s) && !/failed|did not answer/.test(statusBar(s)); }, 'one press, the button\'s label and no wait', 1500);
  await tui.keys('j');
  await focusOn(tui, 'earlier', 'the Home taking j after the press');
});

behavior('tui-apps/home-link-button', 'Enter, o and O on a link button of an app\'s Home send Slack the press and open the link: Enter and o here (the browser, or slk itself for a link to a Slack message), O in the browser outside herdr and in a new herdr tab in herdr; the hint line says "o open  O open in browser", and "o open  O herdr tab" in herdr', async (t) => {
  const blocks = (w) => [
    section('The handbook', 's1', button('Docs', 'docs', { url: 'https://example.com/handbook' })),
    section('The checklist', 's2', button('Checklist', 'checklist', { url: `https://${w.workspace.team.domain}.slack.com/archives/C0LAUNCH/p${w.workspace.channel('C0LAUNCH').messages[0].ts.replace('.', '')}` })),
  ];
  {
    const { w, tui, held, browser } = await relayHome(t, null, { choose: false });
    held.view = homeView(w, blocks(w));
    await chooseRow(tui, ROW);
    const home = await onLink(tui, 'Docs');
    assert.match(hint(home), /^o open  O open in browser /, 'outside herdr the hint line reads "o open  O open in browser"');

    for (const [n, key] of [[1, 'Enter'], [2, 'o'], [3, 'O']]) {
      await tui.keys(key);
      await w.slack.until(() => presses(w).length === n, `the press sent to Slack (blocks.actions) for ${key} on the link button`);
      await until(async () => (await opened(browser)).length === n, `the link given to the browser by ${key}`);
    }
    assert.deepEqual(await opened(browser), [['https://example.com/handbook'], ['https://example.com/handbook'], ['https://example.com/handbook']]);
    assert.equal(presses(w)[0].actions[0].action_id, 'docs');

    await tui.keys('j');
    await onLink(tui, 'Checklist');
    await tui.keys('Enter');
    const moved = await tui.until((s) => pane(s).includes('Launch checklist is ready for review.'), 'slk moved to the message a Slack link names (#launch)');
    assert.doesNotMatch(pane(moved), /The handbook/, 'the Home is gone');
    assert.equal(presses(w).length, 4, 'with its press sent');
    assert.equal((await opened(browser)).length, 3, 'and nothing more given to the browser');
  }
  {
    const { w, tui, held, herdr } = await relayHome(t, null, { choose: false, herdr: true });
    await herdr.answer('tab.create', () => ({ tab: { tab_id: 't_2' }, root_pane: { pane_id: 'p_2' } }));
    held.view = homeView(w, blocks(w));
    await chooseRow(tui, ROW);
    const home = await onLink(tui, 'Docs');
    assert.match(hint(home), /^o open  O herdr tab /, 'in herdr the hint line reads "o open  O herdr tab"');
    await tui.keys('j');
    await onLink(tui, 'Checklist');
    await tui.keys('O');
    await herdr.until(() => herdr.sent('tab.create').length === 1, 'a new herdr tab asked for (tab.create) by O on the link button');
    await w.slack.until(() => presses(w).length === 1, 'the press sent to Slack');
    assert.match(pane(await tui.screen()), /The handbook/, 'the Home stays here');
  }
});

behavior('tui-apps/home-o-waits-for-new-link', 'o on a button of an app\'s Home that opens no link sends the press, the button reads "Waiting for <app>…" and the hint line begins "esc stop waiting"; the other keys keep working, a redraw with no new link keeps waiting, and a redraw with exactly one new link button opens that link; Esc stops a wait', async (t) => {
  const { w, tui, held, browser } = await relayHome(t, HOME);
  await focusOn(tui, 'track');
  await tui.keys('o');
  const wait = await tui.until((s) => waiting(s) && hint(s).startsWith('esc stop waiting'), 'the button reading "Waiting for relay…" and the hint line beginning "esc stop waiting"');
  assert.doesNotMatch(pane(wait), /\[ Track \]/, 'the label stands in the button\'s place');
  await w.slack.until(() => presses(w).length === 1, 'the press sent to Slack');
  assert.equal(presses(w)[0].actions[0].action_id, 'track');

  await tui.keys('j');
  await tui.until((s) => hint(s).includes('enter earlier') && waiting(s), 'the focus moved by j while the press waits');
  await tui.keys('k');

  await publish(w, held, homeView(w, [section('Screens arrive Friday', 's1', TRACK), HOME[1]]));
  await tui.until((s) => pane(s).includes('Screens arrive Friday'), 'the redraw with no new link');
  await stays(async () => waiting(await tui.screen()) && (await opened(browser)).length === 0, 'still waiting, with nothing opened, after a redraw with no new link', 1500);

  await publish(w, held, homeView(w, [section('Screens arrive Friday', 's1', TRACK), section('Your parcel', 's2', button('See the parcel', 'parcel', { url: 'https://example.com/parcel/7' })), HOME[1]]));
  await until(async () => (await opened(browser)).length === 1, 'the one new link opened in the browser when the app\'s redraw added it');
  assert.deepEqual(await opened(browser), [['https://example.com/parcel/7']]);
  await tui.until((s) => !waiting(s) && pane(s).includes('[ Track ]'), 'the button\'s own label again');

  // Esc stops a wait: the link a later redraw adds is not opened.
  await tui.keys('o');
  await tui.until(waiting, 'a second wait');
  await tui.keys('Escape');
  const stopped = await tui.until((s) => !waiting(s), 'the wait stopped by Esc: the label gone');
  assert.doesNotMatch(statusBar(stopped), /did not answer|failed/, 'with no toast');
  await publish(w, held, homeView(w, [section('Screens arrive Friday', 's1', TRACK), section('Your parcel', 's2', button('See the parcel', 'parcel', { url: 'https://example.com/parcel/7' })), section('Your other parcel', 's3', button('See the other', 'other', { url: 'https://example.com/parcel/8' })), HOME[1]]));
  await tui.until((s) => pane(s).includes('Your other parcel'), 'a redraw with another new link, after Esc');
  await stays(async () => (await opened(browser)).length === 1, 'nothing more opened once Esc stopped the wait', 1500);
});

behavior('tui-apps/home-o-several-links-warns', 'when the redraw a press with o waits for adds two links, none opens, the waiting label goes and a toast says "! <app> added 2 links: pick one on the Home"', async (t) => {
  const { w, tui, held, browser } = await relayHome(t, HOME);
  await focusOn(tui, 'track');
  await tui.keys('o');
  await tui.until(waiting, 'the button reading "Waiting for relay…"');
  await publish(w, held, homeView(w, [HOME[0], section('Parcel seven', 's2', button('See seven', 'seven', { url: 'https://example.com/parcel/7' })), section('Parcel eight', 's3', button('See eight', 'eight', { url: 'https://example.com/parcel/8' })), HOME[1]]));
  const warned = await tui.until((s) => statusBar(s).includes('! relay added 2 links: pick one on the Home'), 'the toast "! relay added 2 links: pick one on the Home"');
  assert.ok(!waiting(warned), 'the waiting label is gone');
  await stays(async () => (await opened(browser)).length === 0, 'neither link opened', 1500);
});

behavior('tui-apps/home-o-no-answer', 'a press with o that gets no new link in ten seconds stops waiting and a toast says "! <app> did not answer", cleared after three seconds; a press with Enter waits for nothing and says nothing', async (t) => {
  const { w, tui } = await relayHome(t, HOME);
  await focusOn(tui, 'track');
  await tui.keys('o');
  await tui.until(waiting, 'the button reading "Waiting for relay…"');
  await stays(async () => { const s = await tui.screen(); return waiting(s) && !statusBar(s).includes('did not answer'); }, 'still waiting, with no toast, in the first eight seconds', 8000);
  const gaveUp = await tui.until((s) => statusBar(s).includes('! relay did not answer'), 'the toast "! relay did not answer" once ten seconds passed');
  assert.ok(!waiting(gaveUp), 'the waiting label is gone');
  await tui.until((s) => !statusBar(s).includes('did not answer'), 'the toast cleared', 6000);

  await tui.keys('Enter');
  await w.slack.until(() => presses(w).length === 2, 'the press sent by Enter');
  await stays(async () => { const s = await tui.screen(); return !waiting(s) && !statusBar(s).includes('did not answer'); }, 'no wait and no toast for twelve seconds after a press with Enter', 12000);
});

behavior('tui-apps/home-press-fails', 'when Slack refuses a press on an app\'s Home a toast says "<app> failed: <Slack\'s error code>", or "<app> failed: refused" when Slack gives no code, and a waiting label goes', async (t) => {
  const { w, tui } = await relayHome(t, HOME);
  await focusOn(tui, 'track');
  // Slack keeps its refusal back until the label is seen.
  let refuse;
  const seen = new Promise((resolve) => (refuse = resolve));
  await w.slack.answer('blocks.actions', async () => { await seen; return { ok: false, error: 'app_unavailable' }; });
  await tui.keys('o');
  await tui.until(waiting, 'the button reading "Waiting for relay…"');
  refuse();
  const failed = await tui.until((s) => statusBar(s).includes('relay failed: app_unavailable'), 'the toast "relay failed: app_unavailable"');
  assert.ok(!waiting(failed), 'the waiting label is gone');

  await w.slack.answer('blocks.actions', () => ({ ok: false }));
  await tui.keys('Enter');
  await tui.until((s) => statusBar(s).includes('relay failed: refused'), 'the toast "relay failed: refused" when Slack gives no code');
});

behavior('tui-apps/home-confirm-box', 'Enter or o on a button of an app\'s Home that asks for confirmation sends nothing and opens a box with the app\'s title and text and "enter <confirm>  esc <deny>" ("Yes" and "Cancel" when the app names none); another key does nothing, Esc closes the box and sends nothing, Enter sends the press with what the key was to do after it', async (t) => {
  const { w, tui } = await relayHome(t, [
    section('Three deliveries are booked', 's1', button('Cancel all', 'cancel', { confirm: confirm('Cancel the deliveries?', 'The three bookings are given up.', 'Cancel them', 'Keep them') })),
    section('One trolley is booked', 's2', button('Release', 'release', { confirm: confirm('Release the trolley?', 'Someone else may take it.') })),
  ]);
  await focusOn(tui, 'cancel all');
  const box = (s) => pane(s).includes('Cancel the deliveries?') && pane(s).includes('The three bookings are given up.') && /enter Cancel them  esc Keep them/.test(pane(s));

  await tui.keys('Enter');
  const asked = await tui.until(box, 'the confirm box: the app\'s title, its text and "enter Cancel them  esc Keep them"');
  assert.match(hint(asked), /^enter Cancel them  esc Keep them/, 'the hint line shows the same two keys');
  await tui.keys('j', 'x', 'm');
  await stays(async () => box(await tui.screen()) && presses(w).length === 0, 'the box open and nothing sent after other keys', 1500);
  await tui.keys('Escape');
  const closed = await tui.until((s) => !box(s), 'the box closed by Esc');
  assert.match(hint(closed), /enter cancel all  m messages$/, 'the hint line names the button\'s keys again');
  await stays(() => presses(w).length === 0, 'nothing sent by Esc', 1000);

  await tui.keys('Enter');
  await tui.until(box, 'the confirm box again');
  await tui.keys('Enter');
  await w.slack.until(() => presses(w).length === 1, 'the press sent once Enter confirms');
  assert.equal(presses(w)[0].actions[0].action_id, 'cancel');
  const sent = await tui.until((s) => !box(s), 'the box closed by Enter');
  assert.ok(!waiting(sent), 'a press with Enter waits for nothing');

  // o: the box first, then the press and the wait o was to start.
  await tui.keys('o');
  await tui.until(box, 'the confirm box for o');
  assert.equal(presses(w).length, 1, 'nothing sent before the confirmation');
  await tui.keys('Enter');
  await tui.until((s) => !box(s) && waiting(s), 'the press confirmed and waiting for a link, as o does');
  await w.slack.until(() => presses(w).length === 2, 'the second press sent');
  await tui.keys('Escape');
  await tui.until((s) => !waiting(s), 'the wait stopped');

  await tui.keys('j');
  await focusOn(tui, 'release');
  await tui.keys('Enter');
  await tui.until((s) => pane(s).includes('Release the trolley?') && /enter Yes  esc Cancel/.test(pane(s)), 'a confirm box reading "enter Yes  esc Cancel" for an app that names neither');
});

behavior('tui-apps/home-select', 'Enter on a select of an app\'s Home opens its options in place, "(•) <chosen>" and "( ) <other>", with the hint "enter choose  esc close"; choosing another option sends blocks.actions with selected_option and the choice in state, and the select shows it at once; choosing the chosen one sends nothing, Esc closes the options, o and O do nothing', async (t) => {
  const newest = option('Newest first', 'new');
  const oldest = option('Oldest first', 'old');
  const sort = select('sort', [newest, oldest], newest);
  const { w, tui, browser } = await relayHome(t, [section('Order of deliveries', 's1', sort)]);
  const open = (s) => /\(•\) Newest first/.test(pane(s)) && /\( \) Oldest first/.test(pane(s));
  const home = await tui.until((s) => /Newest first ▾/.test(pane(s)), 'the select showing its chosen option ("Newest first ▾")');
  assert.ok(!open(home), 'its options are closed');

  await tui.keys('o', 'O');
  await stays(async () => !open(await tui.screen()) && presses(w).length === 0 && (await opened(browser)).length === 0, 'nothing after o and O on a select', 1200);

  await tui.keys('Enter');
  const options = await tui.until(open, 'the options open in place: "(•) Newest first" and "( ) Oldest first"');
  assert.match(hint(options), /^enter choose  esc close/, 'with the hint "enter choose  esc close"');
  await tui.keys('Escape');
  await tui.until((s) => !open(s), 'the options closed by Esc');

  await tui.keys('Enter');
  await tui.until(open, 'the options again');
  await tui.keys('Enter');
  await tui.until((s) => !open(s), 'the options closed on choosing the chosen option');
  await stays(() => presses(w).length === 0, 'nothing sent for the option already chosen', 1000);

  await tui.keys('Enter');
  await tui.until(open, 'the options a third time');
  await tui.keys('j', 'Enter');
  await tui.until((s) => /Oldest first ▾/.test(pane(s)) && !/\( \) Newest first/.test(pane(s)), 'the select showing the new choice ("Oldest first ▾")');
  await w.slack.until(() => presses(w).length === 1, 'a blocks.actions for the choice');
  const press = presses(w)[0];
  assert.equal(press.actions.length, 1);
  assert.equal(press.actions[0].action_id, 'sort', 'the action is the select');
  assert.deepEqual(press.actions[0].selected_option, oldest, 'with selected_option set to the option chosen');
  assert.deepEqual(press.state.values.s1.sort.selected_option, oldest, 'and state holds the choice');
});

behavior('tui-apps/home-modal-opens-form', 'a modal that answers a press on an app\'s Home (a view_opened carrying the press\'s client_token) opens as a form over the screen and ends a wait started with o; the same token a second time opens nothing', async (t) => {
  const { w, tui } = await relayHome(t, HOME);
  await focusOn(tui, 'track');
  await tui.keys('o');
  await tui.until(waiting, 'the button reading "Waiting for relay…"');
  const press = await w.slack.until(() => presses(w)[0], 'the press sent to Slack');
  const form = (s) => formRows(s).some((row) => row.includes('File a ticket')) && formRows(s).some((row) => /› Title/.test(row));

  await w.slack.send(viewOpened(ticket(w), press.client_token));
  const drawn = await tui.until(form, 'the modal that answers the press, open as a form ("File a ticket", with the focus on "Title")');
  assert.match(formRows(drawn).at(-1), /ctrl\+s File · esc Discard/, 'with the form\'s footer');
  await tui.keys('Escape');
  const closed = await tui.until((s) => !form(s), 'the form closed by Esc');
  assert.ok(!waiting(closed), 'the wait started with o has ended');

  await w.slack.send(viewOpened(ticket(w), press.client_token));
  await stays(async () => !form(await tui.screen()), 'no form for the same token a second time', 2000);
});

behavior('tui-apps/home-modal-closed-when-busy', 'when the modal for a press on an app\'s Home arrives while something else holds the keys (the help), it is not drawn, the help stays, and Slack gets views.close for it', async (t) => {
  const { w, tui } = await relayHome(t, HOME);
  await focusOn(tui, 'track');
  await tui.keys('Enter');
  const press = await w.slack.until(() => presses(w)[0], 'the press sent to Slack');
  await tui.keys('?');
  await tui.until((s) => s.includes('Keybindings') && /HELP/.test(statusBar(s)), 'the help, holding the keys');

  const modal = ticket(w);
  await w.slack.send(viewOpened(modal, press.client_token));
  const closes = () => w.slack.sent('views.close');
  await w.slack.until(() => closes().length === 1, 'a views.close for the modal nobody sees');
  assert.equal(closes()[0].fields.view_id, modal.id, 'for the modal that arrived');
  await stays(async () => { const s = await tui.screen(); return s.includes('Keybindings') && !s.includes('File a ticket'); }, 'the help as it was, with no form over it', 1500);
});
