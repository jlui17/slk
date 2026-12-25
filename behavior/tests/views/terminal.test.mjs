// views, beside a terminal: slk runs in a terminal with its page open
// beside it, and the page's requests are made by hand. What the page does
// in a view is held against what the terminal shows and against what the
// terminal's own keys send.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { actions, BUSY, busyIn, button, draft, draftRows, focusThread, header, held, herdrFor, homeShown, inTerminal, mode, openThread, openView, option, own, ownNewest, press, RELAY, section, select, shows, slackHoldsDrafts, slackHoldsRelay, threadParent, uploadsHeld, withRelay } from './byhand.mjs';

// The kiosk with two more channels.
const withDock = (k) => {
  k.channels.push({ id: 'C0DOCK', name: 'loading-dock', messages: [{ from: 'ben', text: 'Pallets wait at bay two.' }] });
  k.channels.push({ id: 'C0ROOF', name: 'roof-deck', messages: [{ from: 'cleo', text: 'The roof deck opens in May.' }] });
  return k;
};

// slk's wait before a read mark goes out is 5 s: a mark that must not
// come is waited for this long.
const PAST_THE_WAIT = 6500;

behavior('views/conversation-acts-refused-under-view', 'while slk shows Threads, Activity or Drafts in place of a conversation, an action that names that conversation (send, star, react, edit, delete, mark-unread, open-thread, pins-list) is refused with "This conversation is no longer open in slk, so nothing was sent." and Slack hears none of them; a look that names the conversation marks nothing read there, where the same look marks a new message read once slk shows the conversation again', async (t) => {
  // The terminal has no focus, in a herdr pane whose tab is viewed: there
  // a page's look is what marks an arrival read.
  const s = await inTerminal(t, { workspace: ownNewest(kiosk()) }, (w) => herdrFor(w));
  const { w, r, general } = s;
  await s.extra.until(() => s.extra.sent('events.subscribe').length, 'slk\'s subscription to herdr\'s events');
  const mine = w.workspace.history('general').find((m) => m.text === 'My own newest message.');
  const theirs = w.workspace.history('general').find((m) => m.text.startsWith('Reminder:'));
  const here = `${general.id}/`;
  await w.slack.sync();
  const from = w.slack.requests.length;
  const HEARS = ['chat.postMessage', 'stars.add', 'stars.remove', 'reactions.add', 'chat.update', 'chat.delete', 'pins.list', 'conversations.mark'];
  const heard = () => w.slack.requests.slice(from).filter((q) => HEARS.includes(q.method)).map((q) => [q.method, q.fields.channel, q.fields.ts].filter(Boolean).join(' '));

  const GONE = 'This conversation is no longer open in slk, so nothing was sent.';
  const ACTS = [
    { type: 'send', text: 'Sent under a view.' },
    { type: 'star', starred: true },
    { type: 'react', message: theirs.ts, emoji: 'tada' },
    { type: 'edit', message: mine.ts, text: 'Edited under a view.' },
    { type: 'delete', message: mine.ts },
    { type: 'mark-unread', message: theirs.ts },
    { type: 'open-thread', message: threadParent(w).ts },
    { type: 'pins-list' },
  ];
  for (const view of ['threads', 'activity', 'drafts']) {
    await openView(r, view);
    for (const act of ACTS) assert.equal(await r.refused({ ...act, channel: general.id }, `the ${act.type} naming #general while slk shows its ${view} view`), GONE, `the ${act.type} naming #general while slk shows its ${view} view is refused as no longer open`);
    await r.act({ type: 'look', page: 'reader', seen: [here] });
    await w.workspace.post('general', { from: 'ben', text: `Posted while slk shows ${view}.` });
  }
  await stays(async () => {
    await w.slack.sync();
    if (heard().length) throw new Error(`Slack heard ${heard().join(', ')}`);
    return true;
  }, 'Slack hears none of the refused actions, and no read mark for #general, past slk\'s wait before a mark', PAST_THE_WAIT);
  assert.ok(!(await r.part('thread')).includes('data-thread="C0GENERAL/'), 'no thread was opened');

  // slk shows the conversation again: the same look marks an arrival read.
  const back = await r.settled(await r.act({ type: 'open-conversation', channel: general.id }));
  assert.equal(back.state, 'done', `slk opens #general again: ${back.reason}`);
  await until(async () => (await shows(r)) === general.id, 'slk showing #general');
  await r.act({ type: 'look', page: 'reader', seen: [here] });
  const arrival = await w.workspace.post('general', { from: 'ben', text: 'Posted once slk shows #general again.' });
  await w.slack.until(() => heard().includes(`conversations.mark ${general.id} ${arrival.ts}`), 'the read mark for an arrival in #general once slk shows it and a page looks at it', 14_000);
});

// One item of Slack's Activity feed: a mention of the reader in a message.
const mention = (channel, m) => ({ is_unread: true, is_bot: false, feed_ts: '1700000001.000100', key: `at_user-${channel}-${m.ts}`, item: { type: 'at_user', message: { ts: m.ts, channel, author_user_id: m.user, thread_ts: '' } } });

behavior('views/moves-refused-while-terminal-busy', 'while the terminal is writing a message, editing one, uploading a file or has a picker open, each of these is refused with the sentence for what the terminal is doing: an open-view of each view from a conversation, an apphome-tab from an app\'s messages, and, from its view with the terminal busy in the thread beside it, a drafts-open, a drafts-delete, a threads-open and an activity-open; each time the terminal is as it was to the character and Slack is asked nothing; with the terminal free again each of them is done', async (t) => {
  const data = withRelay(withDock(ownNewest(kiosk())), { said: ['Relay is set up for this workspace.', { from: 'ana', text: 'My own note to Relay.' }] });
  data.channels[1].messages.push({ from: 'ben', text: '<@U0ANA> the banner is up.' });
  let feed = [];
  const s = await inTerminal(t, { workspace: data }, async (world) => {
    await slackHoldsRelay(world, [header('Reports', 'head'), actions('acts', button('Refresh', 'refresh'))]);
    await slackHoldsDrafts(world, [draft('Dr0LAUNCH', 'C0LAUNCH', 'Paint dries by noon.'), draft('Dr0DOCK', 'C0DOCK', 'Bay two is full.')]);
    await world.slack.answer('activity.feed', () => ({ ok: true, items: feed, response_metadata: { next_cursor: '' } }));
    return uploadsHeld(t, world);
  });
  const { w, tui, r, general, launch } = s;
  const uploads = s.extra;
  const banner = mention(launch.id, w.workspace.history('launch').find((m) => m.text.includes('banner')));
  feed = [banner];
  const parent = threadParent(w);
  const refused = async (state, fields) => assert.equal(await r.refused(fields, `the ${fields.type} while the terminal is ${state}`), BUSY[state], `the ${fields.type} is refused with the sentence for a terminal that is ${state}`);
  const done = async (fields) => {
    const o = await r.settled(await r.act(fields));
    assert.equal(o.state, 'done', `with the terminal free, the ${fields.type} is done: ${o.reason}`);
  };

  // From a conversation: no view opens.
  await busyIn(t, s, { channel: general.id, mine: 'My own newest message.', typed: 'half a thought', uploads }, async (state) => {
    for (const view of ['threads', 'activity', 'drafts']) await refused(state, { type: 'open-view', view });
  });

  // From an app's messages: its Home tab does not open.
  await homeShown(r, 1);
  await done({ type: 'apphome-tab', channel: RELAY.dm, tab: 'messages' });
  await until(async () => (await shows(r)) === RELAY.dm, 'slk showing Relay\'s messages');
  await tui.until((screen) => screen.includes('My own note to Relay.'), 'Relay\'s messages in the terminal');
  await busyIn(t, s, { channel: RELAY.dm, mine: 'My own note to Relay.', typed: 'half a note', uploads }, (state) => refused(state, { type: 'apphome-tab', channel: RELAY.dm, tab: 'home' }));
  await done({ type: 'apphome-tab', channel: RELAY.dm, tab: 'home' });

  // From a view, with the kiosk's thread open beside it and the terminal's
  // keys in the thread.
  const beside = async (view, during) => {
    await done({ type: 'open-conversation', channel: general.id });
    await until(async () => (await shows(r)) === general.id, 'slk showing #general');
    await openThread(s);
    await openView(r, view);
    await focusThread(tui);
    await busyIn(t, s, { channel: general.id, thread: parent.ts, mine: 'I will bring the mounting kit.', typed: 'half a reply', uploads }, during);
  };
  const row = async (id) => (await draftRows(r)).find((d) => d.id === id);
  await beside('drafts', async (state) => {
    await refused(state, { type: 'drafts-open', draft: 'Dr0LAUNCH' });
    await refused(state, { type: 'drafts-delete', draft: 'Dr0DOCK', shown: (await row('Dr0DOCK')).shown });
  });
  await done({ type: 'drafts-delete', draft: 'Dr0DOCK', shown: (await row('Dr0DOCK')).shown });
  await done({ type: 'drafts-open', draft: 'Dr0LAUNCH' });

  await beside('threads', (state) => refused(state, { type: 'threads-open', channel: general.id, thread: parent.ts }));
  await done({ type: 'threads-open', channel: general.id, thread: parent.ts });

  await beside('activity', (state) => refused(state, { type: 'activity-open', key: banner.key }));
  await done({ type: 'activity-open', key: banner.key });
});

behavior('views/drafts-delete', 'a drafts-delete naming a draft and what its row showed has slk ask Slack to delete that draft (drafts.delete), with the fields the terminal\'s d then y sends for a draft, and no prompt opens in the terminal; the outcome is pending until Slack answers, then done, and the draft goes from the page\'s view; when Slack refuses, the outcome is failed with "Slack did not delete the draft: " and Slack\'s error', async (t) => {
  const s = await inTerminal(t, { workspace: withDock(kiosk()) }, (world) =>
    slackHoldsDrafts(world, [draft('Dr0LAUNCH', 'C0LAUNCH', 'Paint dries by noon.'), draft('Dr0DOCK', 'C0DOCK', 'Bay two is full.'), draft('Dr0ROOF', 'C0ROOF', 'Chairs go up Friday.')]));
  const { w, tui, r } = s;
  const slack = s.extra;
  const rows = async () => Object.fromEntries(((await draftRows(r)) || []).map((d) => [d.id, d]));
  const asked = () => slack.deletes.map((f) => f.draft_id);
  await openView(r, 'drafts');
  const saw = await until(async () => {
    const now = await rows();
    return Object.keys(now).length === 3 && now;
  }, 'the three drafts in the page\'s Drafts view');
  await tui.until((screen) => ['Paint dries by noon.', 'Bay two is full.', 'Chairs go up Friday.'].every((words) => screen.includes(words)), 'the three drafts in the terminal\'s Drafts view');

  // Slack is slow to answer: the outcome waits, and the terminal asks nothing.
  const answer = held(t);
  slack.answer = async (standard) => {
    await answer.back;
    return standard;
  };
  const before = await tui.screen();
  const id = await r.act({ type: 'drafts-delete', draft: 'Dr0LAUNCH', shown: saw.Dr0LAUNCH.shown });
  await until(() => asked().length === 1, 'slk asking Slack to delete the draft');
  await r.pending(id, 'the delete\'s outcome while Slack has not answered');
  await stays(async () => (await r.outcome(id)).state === 'pending' && mode(await tui.screen()) === 'NORMAL' && !(await tui.screen()).includes('Delete draft?'), 'the outcome pending and no prompt in the terminal while Slack has not answered', 700);
  assert.equal(await tui.screen(), before, 'the terminal shows what it showed: no prompt opened');
  answer.letGo();
  assert.deepEqual(await r.settled(id), { id, state: 'done', reason: '' }, 'the outcome is done once Slack answered');
  await until(async () => !(await rows()).Dr0LAUNCH, 'the deleted draft gone from the page\'s view');
  assert.deepEqual(asked(), ['Dr0LAUNCH'], 'Slack was asked once, for the draft the page named');

  // The terminal's own delete, of the draft its cursor is on: d, then y.
  await tui.until((screen) => mode(screen) === 'NORMAL', 'the terminal in NORMAL mode');
  await tui.keys('d');
  await tui.until((screen) => screen.includes('Delete draft?'), 'the terminal\'s own question');
  await tui.keys('y');
  await until(() => asked().length === 2, 'the terminal\'s delete reaching Slack');
  const fields = (f) => {
    const { draft_id: named, client_last_updated_ts: at, ...rest } = own(f);
    assert.match(named, /^Dr0/, 'the delete names a draft');
    assert.match(at, /^\d{13}$/, 'the delete carries the time it was made, in milliseconds');
    return rest;
  };
  assert.deepEqual(fields(slack.deletes[0]), fields(slack.deletes[1]), 'the page\'s delete sends the fields the terminal\'s d then y sends');
  const left = await until(async () => {
    const ids = Object.keys(await rows());
    return ids.length === 1 && ids[0];
  }, 'one draft left in the page\'s view');

  // Slack refuses.
  slack.answer = () => ({ ok: false, error: 'draft_has_conflict' });
  const refusedBySlack = await r.settled(await r.act({ type: 'drafts-delete', draft: left, shown: saw[left].shown }));
  assert.deepEqual([refusedBySlack.state, refusedBySlack.reason], ['failed', 'Slack did not delete the draft: draft_has_conflict'], 'a delete Slack refuses fails, with Slack\'s error');
  assert.deepEqual(asked().slice(2), [left], 'Slack was asked once for that draft too');
  await w.slack.sync();
});

behavior('views/home-press-button', 'an apphome-press of a button of a Home, naming the app\'s direct message, the Home\'s view id, the button\'s block and action ids and what was drawn of it, sends Slack the click the terminal\'s Enter on that button sends (blocks.actions with the same action, the same state of the Home\'s menu and the same view), for a button with a value, one with none and one beside a text; the outcome is pending until Slack took the click, then done, and the terminal shows what it showed', async (t) => {
  const blocks = [
    header('Reports', 'head'),
    actions('one', button('Refresh', 'refresh', { value: 'r1' })),
    actions('two', button('File a report', 'report', { style: 'primary' })),
    section('The log of today.', 'log', button('Open the log', 'open-log', { value: 'today' })),
    section('Pick a floor', 'floor', select('floor', [option('Ground', 'g'), option('First', 'f')], option('Ground', 'g'))),
  ];
  const s = await inTerminal(t, { workspace: withRelay(kiosk()) }, (world) => slackHoldsRelay(world, blocks));
  const { w, tui, r } = s;
  const slack = s.extra;
  const home = await homeShown(r, 4);
  const row = (action) => home.rows.find((x) => x.action === action);
  await tui.until((screen) => screen.includes('[ Refresh ]') && screen.includes('[ File a report ]') && screen.includes('[ Open the log ]'), 'the Home in the terminal');
  // What Slack was asked for one click, without the token Slack's client makes for each.
  const click = (f) => {
    const { client_token: token, ...rest } = own(f);
    assert.match(token, /\S/, 'the click carries a token of its own');
    return { ...rest, actions: JSON.parse(rest.actions), container: JSON.parse(rest.container), state: JSON.parse(rest.state) };
  };

  // The menu is set from the page first, so each click carries a state.
  const chosen = await r.settled(await r.act(press(home, row('floor'), { value: 'f' })));
  assert.equal(chosen.state, 'done', `the menu's choice is done: ${chosen.reason}`);
  await tui.until((screen) => /First\s*▾/.test(screen), 'the menu\'s choice in the terminal\'s Home');
  assert.equal(slack.presses.length, 1, 'Slack got the menu\'s click');

  // Slack is slow to take the first click: its outcome waits.
  const answer = held(t);
  slack.press = async () => {
    await answer.back;
    return { ok: true };
  };
  for (const [n, action] of ['refresh', 'report', 'open-log'].entries()) {
    // The terminal's cursor goes to the button's row: the first, then one down each time.
    if (n) await tui.keys('j');
    const before = await tui.screen();
    const id = await r.act(press(home, row(action)));
    await until(() => slack.presses.length === 2 + 2 * n, `Slack asked for the page's click of "${action}"`);
    if (!n) {
      await r.pending(id, 'the press\'s outcome while Slack has not taken the click');
      await stays(async () => (await r.outcome(id)).state === 'pending', 'the outcome pending while Slack has not taken the click', 500);
      answer.letGo();
    }
    assert.deepEqual(await r.settled(id), { id, state: 'done', reason: '' }, `the press of "${action}" is done once Slack took the click`);
    assert.equal(await tui.screen(), before, 'the terminal shows what it showed');

    await tui.keys('Enter');
    await until(() => slack.presses.length === 3 + 2 * n, `Slack asked for the terminal's click of "${action}"`);
    const [fromPage, fromTerminal] = slack.presses.slice(-2).map(click);
    assert.equal(fromPage.actions[0].action_id, action, 'the page\'s click is of the button it named');
    assert.deepEqual(fromPage.container, { type: 'view', view_id: RELAY.home }, 'the click names the Home\'s view');
    assert.equal(fromPage.state.values.floor?.floor.selected_option.value, 'f', 'the click carries the state of the Home\'s menu');
    assert.deepEqual(fromPage, fromTerminal, `the page's click of "${action}" is the click the terminal's Enter sends`);
  }
  await w.slack.sync();
});
