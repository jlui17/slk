// An app's Home tab: what choosing the app's row shows, the two tabs,
// and what Slack is asked and told.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { actions, button, chooseRow, connected, header, hint, homeView, own, pane, paneRows, publish, relayHome, section, selected, slackHoldsRelay, statusBar, withRelay, RELAY, ROW } from './relay.mjs';

// The Home most of these tests show: a header, a section with a button,
// and a row of two buttons.
const HOME = [header('Deliveries'), section('Screens arrive Thursday', 's1', button('Track', 'track', { value: 'screens' })), actions('a1', button('Earlier', 'earlier'), button('Later', 'later'))];
const shown = (tui, what = 'the Home\'s blocks ("Deliveries")') => tui.until((s) => pane(s).includes('Deliveries'), what);

// What Slack was asked about the app's Home: each conversations.info for
// the app's direct message with return_app_home=true. One choice of the
// row sends two, slk's read of the Home and upstream's check whether the
// reader may post there.
const homeReads = (w) => w.slack.sent('conversations.info').filter((r) => r.fields.channel === RELAY.dm && r.fields.return_app_home === 'true');

behavior('tui-apps/home-opens-on-app-row', 'choosing an app\'s row shows the app\'s Home where its direct message would be: "▣ <app>", the row "Home   Messages", the blocks the app published and a line of key hints at the bottom, and "Loading <app>\'s Home…" while Slack has not answered; Slack gets two conversations.info for the direct message with return_app_home=true, the Home\'s read and the check whether the reader may post', async (t) => {
  const { w, tui, held } = await relayHome(t, HOME, { choose: false });
  let letGo;
  const back = new Promise((resolve) => (letGo = resolve));
  held.info = async () => void (await back);
  try {
    await chooseRow(tui, ROW);
    const loading = await tui.until((s) => pane(s).includes('Loading relay\'s Home…'), 'the line "Loading relay\'s Home…" while Slack keeps its answer back');
    assert.doesNotMatch(pane(loading), /Deliveries|Relay is set up for this workspace\./, 'neither the Home\'s blocks nor the direct message yet');

    letGo();
    const home = await shown(tui);
    assert.deepEqual(paneRows(home).slice(0, 2), ['▣ relay', 'Home   Messages'], 'the app\'s name, then its two tabs');
    assert.match(pane(home), /▌Screens arrive Thursday\s+\[ Track \]/, 'the blocks the app published, the first control marked');
    assert.match(pane(home), /\[ Earlier \]\s+\[ Later \]/, 'and its row of buttons');
    assert.match(hint(home), /enter track  m messages$/, 'a line of key hints at the bottom');
    assert.doesNotMatch(pane(home), /Relay is set up for this workspace\.|Message #relay/, 'the direct message and its message box are not shown');

    await w.slack.until(() => homeReads(w).length >= 2, 'the conversations.info of the choice');
    await stays(() => homeReads(w).length === 2, 'two conversations.info for one choice of the app\'s row: the Home\'s read and the check whether the reader may post', 1500);
    assert.deepEqual(homeReads(w).map(own), [{ channel: RELAY.dm, return_app_home: 'true' }, { channel: RELAY.dm, return_app_home: 'true' }], 'each names the direct message and asks for the app\'s Home');
  } finally {
    letGo();
  }
});

behavior('tui-apps/home-tells-app-each-time-shown', 'each time an app\'s Home comes on screen, after it loads and when m comes back to it, Slack gets apps.home.dispatchOpenEvent with the direct message as id, type=home and the app\'s team as service_team_id', async (t) => {
  const { w, tui } = await relayHome(t, HOME);
  const opens = () => w.slack.sent('apps.home.dispatchOpenEvent');
  await shown(tui);
  await w.slack.until(() => opens().length === 1, 'an apps.home.dispatchOpenEvent once the Home has loaded');
  assert.deepEqual(own(opens()[0]), { id: RELAY.dm, type: 'home', service_team_id: w.workspace.team.id });

  await tui.keys('m');
  await tui.until((s) => pane(s).includes('m home'), 'the Messages tab');
  await stays(() => opens().length === 1, 'one open event while the Messages tab shows', 1000);
  await tui.keys('m');
  await shown(tui);
  await w.slack.until(() => opens().length === 2, 'a second apps.home.dispatchOpenEvent when m shows the Home again');
  assert.deepEqual(own(opens()[1]), { id: RELAY.dm, type: 'home', service_team_id: w.workspace.team.id });
  await stays(() => opens().length === 2, 'two open events for the two times the Home came on screen', 1000);
});

behavior('tui-apps/home-tabs-m-switches', 'm on an app\'s Home shows its direct message as any direct message, its message box reading "Message relay..." with no "#", with "Home   Messages" under its header and "m home" at the right of that row; m again shows the Home, whose hint line ends "m messages"', async (t) => {
  const { tui } = await relayHome(t, HOME);
  const home = await shown(tui);
  assert.match(hint(home), /m messages$/, 'on the Home the hint line ends "m messages"');

  await tui.keys('m');
  const messages = await tui.until((s) => pane(s).includes('Relay is set up for this workspace.'), 'the Messages tab: the app\'s direct message');
  assert.match(pane(messages), /Home   Messages\s+m home\s*[┃│]/, '"Home   Messages" with "m home" at the right');
  assert.match(pane(messages), /Message relay\.\.\. \(i to insert\)/, 'with its message box, which names the app with no "#", as any direct message\'s');
  assert.doesNotMatch(pane(messages), /Deliveries/, 'the Home is gone');

  await tui.keys('m');
  const back = await shown(tui, 'the Home again, after a second m');
  assert.doesNotMatch(pane(back), /Relay is set up for this workspace\./);
});

behavior('tui-apps/home-m-takes-mark-key', 'in an app\'s direct message that has a Home, m in the messages pane switches the tab and asks for no mark; with the channel list focused m still asks for a mark; the help lists m as "set mark (sidebar: conversation)" and as "app\'s Home or Messages tab"', async (t) => {
  const { tui } = await relayHome(t, HOME);
  await shown(tui);
  await tui.keys('m');
  const messages = await tui.until((s) => pane(s).includes('m home'), 'the Messages tab, after m');
  assert.doesNotMatch(statusBar(messages), /m…/, 'no mark is asked for');
  // A key that follows is not taken as the mark's letter: it moves to the Home.
  await tui.keys('m');
  const home = await shown(tui, 'the Home, after a second m');
  assert.doesNotMatch(statusBar(home), /m…/, 'no mark is asked for');

  await tui.keys('Escape');
  await tui.until((s) => s.split('\n').filter((line) => line.startsWith('┃')).length > 3, 'the keyboard in the channel list');
  await tui.keys('m');
  const asked = await tui.until((s) => /m…/.test(statusBar(s)), 'the status bar asking for the mark\'s letter ("m…"), with the channel list focused');
  assert.match(pane(asked), /Deliveries/, 'the Home stays');
  await tui.keys('Escape');
  await tui.until((s) => !/m…/.test(statusBar(s)), 'the mark given up');

  await tui.keys('?');
  await tui.until((s) => s.includes('Keybindings'), 'the help');
  const row = (screen, desc) => screen.split('\n').some((line) => new RegExp(`│\\s+▌?\\s*m\\s+${desc}\\s`).test(line));
  await tui.keys('/');
  await tui.type('mark');
  await tui.until((s) => row(s, 'set mark \\(sidebar: conversation\\)'), 'the help\'s row "m  set mark (sidebar: conversation)"');
  await tui.keys('Escape');
  // Esc and a key right after it reach slk as one key with Alt: the
  // search is seen left before the next key is pressed.
  await tui.until((s) => s.includes('Press / to search'), 'the search left by Esc ("Press / to search")');
  await tui.keys('/');
  await tui.type('Messages');
  await tui.until((s) => row(s, 'app\'s Home or Messages tab'), 'the help\'s row "m  app\'s Home or Messages tab"');
});

behavior('tui-apps/app-without-home-opens-messages', 'an app whose Home tab is off opens as any direct message, with no tab row, and m shows no Home; choosing its row again in the session goes straight to the direct message, with no loading line, also while Slack keeps its answer back, and Slack is not asked for the Home again: it gets the one check whether the reader may post', async (t) => {
  const { w, tui, held } = await relayHome(t, HOME, { homeTab: false });
  const dm = await tui.until((s) => pane(s).includes('Relay is set up for this workspace.'), 'the app\'s direct message');
  assert.doesNotMatch(pane(dm), /Home\s+Messages/, 'no tab row');
  await tui.keys('m');
  await stays(async () => !/Deliveries|Home\s+Messages/.test(pane(await tui.screen())), 'no Home after m', 1000);
  await tui.keys('Escape');

  await chooseRow(tui, '# general', { up: true });
  await tui.until((s) => pane(s).includes('The kiosk screens arrive on Thursday.'), '#general');
  // From here Slack keeps back every answer about the app's Home: a slk
  // that asked for it again would show its loading line and wait.
  const first = homeReads(w).length;
  assert.equal(first, 2, 'the first choice asked twice: the Home\'s read and the check whether the reader may post');
  let letGo;
  const back = new Promise((resolve) => (letGo = resolve));
  held.info = async () => void (await back);
  try {
    await chooseRow(tui, ROW);
    const again = await tui.until((s) => pane(s).includes('Relay is set up for this workspace.'), 'the app\'s direct message at once when its row is chosen again, with no loading line', 6000);
    assert.doesNotMatch(pane(again), /Loading relay's Home/, 'no loading line');
  } finally {
    letGo();
  }
  // Slack is not asked for the Home again: what it gets is the one check
  // whether the reader may post.
  await w.slack.until(() => homeReads(w).length >= first + 1, 'the check whether the reader may post, at the second choice');
  await stays(() => homeReads(w).length === first + 1, 'one conversations.info at the second choice of an app with no Home: no second read of the Home', 1500);
});

behavior('tui-apps/home-load-fails', 'when Slack\'s answer about an app\'s Home fails, its direct message shows as any direct message and a toast says "Could not load <app>\'s Home"; the failure is not remembered: choosing the row again asks again, and shows the Home Slack then answers with', async (t) => {
  const { tui, held } = await relayHome(t, HOME, { choose: false });
  held.info = () => ({ ok: false, error: 'internal_error' });
  await chooseRow(tui, ROW);
  const failed = await tui.until((s) => statusBar(s).includes('Could not load relay\'s Home'), 'the toast "Could not load relay\'s Home"');
  assert.match(pane(failed), /Relay is set up for this workspace\./, 'the direct message shows');
  assert.doesNotMatch(pane(failed), /Home\s+Messages|Deliveries/, 'with no tab row and no Home');

  await chooseRow(tui, '# general', { up: true });
  await tui.until((s) => pane(s).includes('The kiosk screens arrive on Thursday.'), '#general');
  held.info = null;
  await chooseRow(tui, ROW);
  await shown(tui, 'the Home when the row is chosen again and Slack answers: the failure was not remembered');
});

behavior('tui-apps/home-only-app', 'for an app with a Home and no Messages tab the tab row reads "Home" alone, the hint line has no "m messages", and m stays on the Home', async (t) => {
  const { tui } = await relayHome(t, HOME, { messagesTab: false });
  const home = await shown(tui);
  assert.deepEqual(paneRows(home).slice(0, 2), ['▣ relay', 'Home'], 'the tab row reads "Home" alone');
  assert.match(hint(home), /enter track$/, 'the hint line ends with the control\'s keys, with no "m messages"');

  // m, then j: the Home is still there to take the j.
  await tui.keys('m');
  await tui.keys('j');
  const moved = await tui.until((s) => /enter earlier$/.test(hint(s)), 'the Home still on screen after m, its focus moved by the j that followed');
  assert.doesNotMatch(pane(moved), /Relay is set up for this workspace\./, 'm did not show the direct message');
});

behavior('tui-apps/link-into-app-dm-opens-messages', 'a Slack link to a message in the app\'s own direct message, opened from the app\'s Home or given on the command line, on a first run too, shows the Messages tab with that message selected, not the Home', async (t) => {
  const w = await world(t, { workspace: withRelay({ said: ['First thing Relay said.', 'Second thing Relay said.', 'Third thing Relay said.'] }) });
  const held = await slackHoldsRelay(w, { home: homeView(w, HOME) });
  const second = w.workspace.channel(RELAY.dm).messages[1];
  const link = `https://${w.workspace.team.domain}.slack.com/archives/${RELAY.dm}/p${second.ts.replace('.', '')}`;
  const onMessages = (s) => /Home   Messages\s+m home/.test(pane(s)) && selected(s, 'Second thing Relay said.');

  // From the command line on an empty data folder: slk opens the direct
  // message before it has read who it is with, as a person's, and it
  // turns into the app's when its peer resolves.
  const first = await w.terminal({ args: [link] });
  await connected(first);
  const onFirstRun = await first.until((s) => onMessages(s) && !s.includes(RELAY.user), 'the Messages tab with the linked message selected and the app named, from the command line on an empty data folder');
  assert.doesNotMatch(pane(onFirstRun), /Deliveries/, 'not the Home');
  // It leaves from #general, where the next slk comes back.
  await first.keys('Escape');
  await first.until((s) => !pane(s).includes('› Thread'), 'the linked message\'s thread closed by Esc');
  await chooseRow(first, '# general', { up: true });
  await first.until((s) => pane(s).includes('The kiosk screens arrive on Thursday.'), '#general');
  await first.stop();

  const tui = await w.terminal();
  await connected(tui);
  await chooseRow(tui, ROW);
  await shown(tui);
  await publish(w, held, homeView(w, [header('Deliveries'), section('What Relay said', 's1', button('Read it', 'read', { url: link }))]));
  await tui.until((s) => /^o open /.test(hint(s)), 'the Home with the link button');
  await tui.keys('Enter');
  const fromHome = await tui.until(onMessages, 'the Messages tab with the linked message selected, from the link on the Home');
  assert.doesNotMatch(pane(fromHome), /Deliveries/, 'not the Home');

  // From the command line, on the data folder this slk has filled.
  await tui.stop();
  const started = await w.terminal({ args: [link] });
  await connected(started);
  const fromLine = await started.until(onMessages, 'the Messages tab with the linked message selected, from the command line');
  assert.doesNotMatch(pane(fromLine), /Deliveries/, 'not the Home');
});

behavior('tui-apps/home-unpublished-then-published', 'an app that has published no Home shows an empty Home with its tabs and hint line; when the app publishes, the blocks show with the focus on the first control', async (t) => {
  const { w, tui, held } = await relayHome(t, null);
  const empty = await tui.until((s) => hint(s) === 'm messages', 'an empty Home: the hint line "m messages" alone');
  assert.deepEqual(paneRows(empty), ['▣ relay', 'Home   Messages', 'm messages'], 'the app\'s name, its tabs, the hint line and nothing else');

  await publish(w, held, homeView(w, HOME));
  const published = await shown(tui, 'the published blocks ("Deliveries")');
  assert.match(pane(published), /▌Screens arrive Thursday\s+\[ Track \]/, 'the first control is marked');
  assert.match(hint(published), /enter track  m messages$/, 'and the hint line names its keys');
});

behavior('tui-apps/home-closes-on-leave', 'choosing another conversation from an app\'s Home or from its Messages tab takes the Home and the tab row away: the pane shows the other conversation', async (t) => {
  const { tui } = await relayHome(t, HOME);
  await shown(tui);
  await chooseRow(tui, '# general', { up: true });
  const general = await tui.until((s) => pane(s).includes('The kiosk screens arrive on Thursday.'), '#general, chosen from the Home');
  assert.doesNotMatch(pane(general), /Deliveries|Home\s+Messages/, 'the Home and the tab row are gone');

  await chooseRow(tui, ROW);
  await shown(tui);
  await tui.keys('m');
  await tui.until((s) => pane(s).includes('m home'), 'the Messages tab');
  await chooseRow(tui, '# launch', { up: true });
  const launch = await tui.until((s) => pane(s).includes('Launch checklist is ready for review.'), '#launch, chosen from the Messages tab');
  assert.doesNotMatch(pane(launch), /Home\s+Messages|m home/, 'no tab row over the other conversation');
});

behavior('tui-apps/home-behind-stays-unread', 'a message that arrives in the app\'s direct message while its Home covers it is not marked read: no conversations.mark goes out for it, and the conversation stays unread until m shows the Messages tab, which marks it read with one conversations.mark', async (t) => {
  const { w, tui } = await relayHome(t, HOME);
  await shown(tui);
  // What a terminal sends a program when its window takes the focus: slk
  // marks an arrival read only in a terminal that has said it has it.
  await tui.type('\x1b[I');
  const marked = (m) => w.slack.sent('conversations.mark').some((r) => r.fields.channel === RELAY.dm && r.fields.ts === m.ts);

  // On the Messages tab an arrival is marked read as it comes.
  await tui.keys('m');
  await tui.until((s) => pane(s).includes('m home'), 'the Messages tab');
  const seen = await w.workspace.post(RELAY.dm, { from: 'relay', text: 'Your delivery is booked.' });
  await w.slack.until(() => marked(seen), 'a conversations.mark for a message that arrived while the Messages tab showed the direct message');

  await tui.keys('m');
  await shown(tui, 'the Home again');
  const behind = await w.workspace.post(RELAY.dm, { from: 'relay', text: 'Your delivery has left the depot.' });
  // The app's row in the channel list counts what is unread in it.
  const unread = (screen) => /▣ relay\s+1\b/.test(screen.split('\n').map((line) => line.slice(0, 30)).join('\n'));
  await tui.until(unread, 'the arrival behind the Home stays unread: the app\'s row in the channel list counts 1');
  await stays(async () => !marked(behind) && unread(await tui.screen()), 'the arrival behind the Home stays unread: no conversations.mark for it, and the row\'s count', 3000);

  // Shown at last: m brings the Messages tab in front, and what it shows is read.
  await tui.keys('m');
  await tui.until((s) => pane(s).includes('m home') && pane(s).includes('Your delivery has left the depot.'), 'the Messages tab with the arrival on it');
  await w.slack.until(() => marked(behind), 'a conversations.mark for the arrival once m shows the Messages tab');
  await tui.until((s) => !unread(s), 'the app\'s row counting nothing once the Messages tab showed the arrival');
  const marks = () => w.slack.sent('conversations.mark').filter((r) => r.fields.channel === RELAY.dm && r.fields.ts === behind.ts).length;
  await stays(async () => marks() === 1, 'one conversations.mark for the arrival, and no second', 1000);
});

behavior('tui-apps/home-name-resolves', 'a person an app\'s Home mentions whom slk has no name for yet is drawn "@<id>", and "@<name>" once slk learns the name', async (t) => {
  // Dana is in the workspace and in no conversation: slk starts without her name.
  const data = withRelay();
  data.users.push({ id: 'U0DANA', name: 'dana', real_name: 'Dana Kim' });
  const w = await world(t, { workspace: data });
  const held = await slackHoldsRelay(w);
  held.view = homeView(w, [section('Ask <@U0DANA> about the trolley', 's1')]);
  const tui = await w.terminal();
  await connected(tui);
  await chooseRow(tui, ROW);
  await tui.until((s) => pane(s).includes('Ask @U0DANA about the trolley'), 'the mention drawn "@U0DANA" while slk has no name for the person');
  // slk learns who Dana is when she posts: it asks Slack about a message's author.
  await w.workspace.post('C0GENERAL', { from: 'dana', text: 'I have the trolley.' });
  await tui.until((s) => /Ask @(dana|Dana Kim) about the trolley/.test(pane(s)), 'the mention drawn with the person\'s name once slk learned it');
});
