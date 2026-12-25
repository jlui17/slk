// views: slk's Threads, Activity and Drafts views and an app's Home as
// the page shows them, and what the page may do in them, with slk gui
// serving and the page's requests made by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { actions, button, confirm, draft, draftRows, elements, header, homeOf, homeShown, noElementOf, openView, option, own, press, publish, RELAY, section, select, served, shows, slackHoldsDrafts, slackHoldsRelay, text, threadParent, threadShown, withRelay } from './byhand.mjs';

// The kiosk with two more channels.
const withDock = (k) => {
  k.channels.push({ id: 'C0DOCK', name: 'loading-dock', messages: [{ from: 'ben', text: 'Pallets wait at bay two.' }] });
  k.channels.push({ id: 'C0ROOF', name: 'roof-deck', messages: [{ from: 'cleo', text: 'The roof deck opens in May.' }] });
  return k;
};

// A message's text as Slack sends it: its < and > as entities.
const sent = (shown) => shown.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

behavior('views/strings-escaped', 'a channel name, a person\'s name, a message, a draft and its id, an Activity item\'s key, and an app\'s handle, heading, text, button label, menu choice and question, each holding HTML, show in the Threads, Activity and Drafts views and on the Home as the characters they are: none makes an element or an event handler, and every tag of those parts reads whole', async (t) => {
  const SHOWN = {
    channel: '<u>dock</u>',
    name: 'dana<b onmouseover=alert(1)>bold</b>',
    parent: 'Who moved the <script>alert(2)</script> pallets?',
    reply: 'Not me <img src=x onerror=alert(3)>.',
    mention: 'look at <em>bay two</em> "now"',
    draft: 'A <s>struck</s> "quoted" & <i>slanted</i> draft.',
    draftId: 'Dr0"><b>id</b>',
    key: 'at_user-"><i>key</i>',
    handle: 'relay<u>desk</u>',
    heading: 'Reports <b>today</b>',
    body: 'Four are <i onclick=alert(4)>open</i>.',
    label: 'Close <u>all</u> "now"',
    choice: '<em>Ground</em> "floor"',
    askTitle: 'Close "them"><script>alert(5)</script>',
    askText: 'It\'s <b>final</b>.',
    askYes: '<i onclick=alert(6)>Yes</i>',
  };
  const data = withRelay(kiosk(), { handle: SHOWN.handle });
  data.users.push({ id: 'U0DANA', name: 'dana', real_name: 'Dana Ito', slack: { profile: { display_name: SHOWN.name } } });
  // slk learns a person's name where it shows their message: #general, which it shows first.
  data.channels[0].messages.unshift({ from: 'dana', text: 'Morning, all.' });
  data.channels.push({
    id: 'C0MARKUP',
    name: SHOWN.channel,
    messages: [{ from: 'dana', text: sent(SHOWN.parent), replies: [{ from: 'ana', text: sent(SHOWN.reply) }] }, { from: 'dana', text: `<@U0ANA> ${sent(SHOWN.mention)}` }],
  });
  const blocks = [
    header(SHOWN.heading, 'head'),
    section(sent(SHOWN.body), 'body'),
    actions('acts', button(SHOWN.label, 'close', { confirm: confirm(SHOWN.askTitle, SHOWN.askText, SHOWN.askYes) })),
    section('Pick a floor', 'floor', select('floor', [option(SHOWN.choice, 'g'), option('First', 'f')])),
  ];
  const { w, r } = await served(t, { workspace: data }, async (world) => {
    await slackHoldsRelay(world, blocks);
    await slackHoldsDrafts(world, [draft(SHOWN.draftId, 'C0MARKUP', SHOWN.draft)]);
    const asked = world.workspace.history('C0MARKUP').find((m) => m.text.includes('U0ANA'));
    const item = { is_unread: true, is_bot: false, feed_ts: '1700000001.000100', key: SHOWN.key, item: { type: 'at_user', message: { ts: asked.ts, channel: 'C0MARKUP', author_user_id: asked.user, thread_ts: '' } } };
    await world.slack.answer('activity.feed', () => ({ ok: true, items: [item], response_metadata: { next_cursor: '' } }));
  });

  // Each view, once it shows what Slack sent, holds each string as text
  // and nothing made of it.
  const holds = async (part, strings) => {
    const html = await until(async () => {
      const now = await r.part(part);
      return strings.every(([, shown]) => text(now).includes(shown)) && now;
    }, `the ${part} part showing as text: ${strings.map(([what]) => what).join(', ')}`).catch(async (e) => {
      throw new Error(`${e.message}\nthe part reads: ${text(await r.part(part))}`);
    });
    noElementOf(html, part);
    return elements(html, part);
  };
  await openView(r, 'threads');
  await holds('view-threads', [['the channel\'s name', SHOWN.channel], ['the author\'s name', SHOWN.name], ['the thread\'s first message', SHOWN.parent]]);
  await openView(r, 'activity');
  const activity = await holds('view-activity', [['the channel\'s name', SHOWN.channel], ['the author\'s name', SHOWN.name], ['the message', SHOWN.mention]]);
  assert.ok(activity.some((el) => el.attributes['data-key'] === SHOWN.key), 'the Activity item\'s key is its row\'s key, whole');
  await openView(r, 'drafts');
  const drafts = await holds('view-drafts', [['the channel\'s name', SHOWN.channel], ['the draft', SHOWN.draft]]);
  assert.ok(drafts.some((el) => el.attributes['data-key'] === SHOWN.draftId), 'the draft\'s id is its row\'s key, whole');
  await homeShown(r, 2);
  const home = await holds('view-apphome', [['the app\'s handle', SHOWN.handle], ['its heading', SHOWN.heading], ['its text', SHOWN.body], ['its button\'s label', SHOWN.label], ['its menu\'s choice', SHOWN.choice]]);
  const asks = home.find((el) => el.attributes['data-action'] === 'close').attributes;
  assert.deepEqual([asks['data-ask-title'], asks['data-ask-text'], asks['data-ask-yes']], [SHOWN.askTitle, SHOWN.askText, SHOWN.askYes], 'the button\'s question is carried whole, as text');
  await w.slack.sync();
});

behavior('views/drafts-open', 'a drafts-open naming a draft of slk\'s Drafts view is done: slk shows the draft\'s conversation, or its thread beside its conversation, and the page\'s box for it holds the draft\'s text to the character; a draft slk\'s Drafts view does not hold, and any draft while slk shows no Drafts view, is refused and slk stays where it is', async (t) => {
  const WORDS = {
    launch: 'Paint dries by noon, then two coats & a "seal" <b>bold</b> one.',
    general: 'Doors at 9:30; bring \'both\' keys.',
    thread: 'I can sign at ten - if the van is early.',
  };
  const { w, r, general, launch } = await served(t, {}, (world) =>
    slackHoldsDrafts(world, [draft('Dr0LAUNCH', 'C0LAUNCH', WORDS.launch), draft('Dr0GENERAL', 'C0GENERAL', WORDS.general), draft('Dr0THREAD', 'C0GENERAL', WORDS.thread, { thread: threadParent(world).ts })]));
  const parent = threadParent(w);
  const inBox = async (part) => elements(await r.part(part), part).find((el) => 'data-draft' in el.attributes)?.attributes;
  const open = async (id) => {
    await openView(r, 'drafts');
    await until(async () => (await draftRows(r))?.some((row) => row.id === id), `the draft ${id} in the page's Drafts view`);
    return r.settled(await r.act({ type: 'drafts-open', draft: id }), `the drafts-open of ${id} settled`);
  };

  // No Drafts view shown: nothing opens.
  assert.equal(await r.refused({ type: 'drafts-open', draft: 'Dr0LAUNCH' }, 'a drafts-open while slk shows #general'), 'slk no longer shows Drafts, so nothing was done.');
  assert.equal(await shows(r), general.id, 'slk still shows #general');

  // A conversation's draft.
  assert.equal((await open('Dr0LAUNCH')).state, 'done', 'the drafts-open of #launch\'s draft is done');
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch');
  assert.deepEqual([(await inBox('channel-box'))['data-thread'], (await inBox('channel-box'))['data-draft']], [`${launch.id}/`, WORDS.launch], 'the box of #launch holds the draft\'s text to the character');

  // A thread's draft: the thread opens beside its conversation.
  assert.equal((await open('Dr0THREAD')).state, 'done', 'the drafts-open of the thread\'s draft is done');
  await until(async () => (await shows(r)) === general.id && (await threadShown(r, general, parent)), 'slk showing #general with the thread open');
  const box = await until(async () => {
    const now = await inBox('box');
    return now?.['data-draft'] && now;
  }, 'the thread\'s box holding a draft');
  assert.deepEqual([box['data-thread'], box['data-draft']], [`${general.id}/${parent.ts}`, WORDS.thread], 'the thread\'s box holds the draft\'s text to the character');
  assert.equal((await inBox('channel-box'))['data-draft'], WORDS.general, 'the box of #general holds its own draft, not the thread\'s');

  // A draft the view does not hold.
  await openView(r, 'drafts');
  assert.equal(await r.refused({ type: 'drafts-open', draft: 'Dr0NOWHERE' }, 'a drafts-open of a draft slk does not hold'), 'That draft is no longer in slk\'s Drafts view, so nothing was done.');
  await stays(async () => (await draftRows(r)) !== undefined, 'slk still showing its Drafts view', 500);
});

behavior('views/drafts-delete-refused-when-changed', 'a drafts-delete that names what a row showed before the draft\'s text, its conversation or its kind changed on another device, or that names nothing the row showed, is refused with "That draft changed since the page showed it, so nothing was deleted. Look at it again." and Slack is asked for no delete; a draft whose time alone moved is deleted by the delete that names what its row showed before, and a changed draft by one that names what its row shows now', async (t) => {
  const ago = (minutes) => `${Math.floor(Date.now() / 1000) - minutes * 60}.000000`;
  const first = () => [draft('Dr0TEXT', 'C0LAUNCH', 'Paint dries by noon.'), draft('Dr0PLACE', 'C0DOCK', 'Bay two is full.'), draft('Dr0KIND', 'C0GENERAL', 'I can sign at ten.'), draft('Dr0TIME', 'C0ROOF', 'Chairs go up Friday.', { updated: ago(10) })];
  let held;
  const { w, r } = await served(t, { workspace: withDock(kiosk()) }, async (world) => {
    held = await slackHoldsDrafts(world, first());
  });
  const rows = async () => Object.fromEntries(((await draftRows(r)) || []).map((row) => [row.id, row]));
  await openView(r, 'drafts');
  const saw = await until(async () => {
    const now = await rows();
    return Object.keys(now).length === 4 && now;
  }, 'the four drafts in the page\'s Drafts view');
  assert.equal(saw.Dr0TIME.when, '10m', 'the page showed the fourth draft as ten minutes old');

  // Another device changes each draft; slk reads Slack's drafts again.
  const [words, place, kind, time] = first();
  words.blocks[0].elements[0].elements[0].text = 'Paint dries by one.';
  place.destinations = [{ channel_id: 'C0ROOF' }];
  kind.file_ids = ['F0PLAN'];
  time.last_updated_ts = ago(185);
  held.drafts = [words, place, kind].map((d) => ({ ...d, last_updated_ts: ago(1) })).concat(time);
  await openView(r, 'threads');
  await openView(r, 'drafts');
  const now = await until(async () => {
    const got = await rows();
    return got.Dr0TEXT?.words.includes('by one') && got.Dr0PLACE?.words.includes('#roof-deck') && got.Dr0KIND?.words.includes('1 file') && got.Dr0TIME?.when === '3h' && got;
  }, 'the page\'s Drafts view showing each draft as it is now').catch(async (e) => {
    throw new Error(`${e.message}\nthe view reads: ${JSON.stringify(await rows())}`);
  });

  const CHANGED = 'That draft changed since the page showed it, so nothing was deleted. Look at it again.';
  for (const [id, what] of [['Dr0TEXT', 'text'], ['Dr0PLACE', 'conversation'], ['Dr0KIND', 'kind']]) {
    assert.notEqual(now[id].shown, saw[id].shown, `the row of the draft whose ${what} changed shows something else now`);
    assert.equal(await r.refused({ type: 'drafts-delete', draft: id, shown: saw[id].shown }, `the drafts-delete naming what the row showed before its ${what} changed`), CHANGED);
  }
  for (const [shown, what] of [['', 'nothing'], [undefined, 'no shown field'], ['0000000000000000', 'what no row showed'], [now.Dr0PLACE.shown, 'what another row shows']]) {
    assert.equal(await r.refused({ type: 'drafts-delete', draft: 'Dr0TEXT', ...(shown === undefined ? {} : { shown }) }, `the drafts-delete naming ${what}`), CHANGED);
  }
  await w.slack.sync();
  assert.deepEqual(held.deletes.map((f) => f.draft_id), [], 'Slack was asked for no delete');
  assert.deepEqual(Object.keys(await rows()).sort(), ['Dr0KIND', 'Dr0PLACE', 'Dr0TEXT', 'Dr0TIME'], 'the four drafts are still in the view');

  // Time alone: the delete that names what the row showed before goes through.
  assert.equal(now.Dr0TIME.shown, saw.Dr0TIME.shown, 'the row whose time alone moved shows the same draft');
  const aged = await r.settled(await r.act({ type: 'drafts-delete', draft: 'Dr0TIME', shown: saw.Dr0TIME.shown }));
  assert.equal(aged.state, 'done', `the delete of the draft whose time alone moved is done: ${aged.reason}`);
  // A changed draft, named as its row shows now.
  const fresh = await r.settled(await r.act({ type: 'drafts-delete', draft: 'Dr0TEXT', shown: now.Dr0TEXT.shown }));
  assert.equal(fresh.state, 'done', `the delete naming what the row shows now is done: ${fresh.reason}`);
  assert.deepEqual(held.deletes.map((f) => f.draft_id), ['Dr0TIME', 'Dr0TEXT'], 'Slack was asked to delete those two drafts, once each');
  await until(async () => Object.keys(await rows()).sort().join(' ') === 'Dr0KIND Dr0PLACE', 'the two deleted drafts gone from the page\'s view');
});

// Relay's Home in these tests: buttons that act at once, buttons that ask
// first, and a menu. counts says how many reports the close button names.
const home = ({ closes = 4, refresh = 'r1', warning = 'This archives the week.', floors = [option('Ground', 'g'), option('First', 'f')] } = {}) => [
  header('Reports', 'head'),
  actions('acts', button('Refresh', 'refresh', { value: refresh }), button(`Close ${closes} reports`, 'close', { value: 'open', style: 'danger', confirm: confirm('Close them?', 'This closes every open report.', 'Close them', 'Keep') })),
  actions('more', button('Archive', 'archive', { confirm: confirm('Archive?', warning) }), button('Sweep', 'sweep', { confirm: {} })),
  section('Pick a floor', 'floor', select('floor', floors, floors[0])),
];
const CONTROLS = 5;
const relay = async (t) => {
  let held;
  const s = await served(t, { workspace: withRelay(kiosk()) }, async (world) => {
    held = await slackHoldsRelay(world, home());
  });
  s.held = held;
  s.home = await homeShown(s.r, CONTROLS);
  s.row = (h, action) => h.rows.find((row) => row.action === action);
  // What Slack was asked to press, by the action each names.
  s.pressed = async () => {
    await s.w.slack.sync();
    return held.presses.map((f) => JSON.parse(f.actions)[0].action_id);
  };
  s.silent = (what) => stays(async () => (await s.pressed()).length === 0, what, 700);
  return s;
};

behavior('views/home-press-confirm', 'a button of a Home that carries a question shows it on the page in the app\'s words (its title, its text, its word for yes; "Yes" when the app gave none); an apphome-press of such a button that is not marked confirmed is refused with "This button asks first, and the page did not ask, so nothing was sent." and Slack hears nothing; marked confirmed it is done, and Slack gets the one click', async (t) => {
  const s = await relay(t);
  const { r, row } = s;
  const [close, archive, sweep] = ['close', 'archive', 'sweep'].map((action) => row(s.home, action));
  assert.deepEqual(close.ask, { title: 'Close them?', text: 'This closes every open report.', yes: 'Close them' }, 'the question is shown in the app\'s words');
  assert.deepEqual(archive.ask, { title: 'Archive?', text: 'This archives the week.', yes: 'Yes' }, 'the word for yes is "Yes" when the app gave none');
  assert.deepEqual(sweep.ask, { title: '', text: '', yes: 'Yes' }, 'a question with no words of the app\'s still asks, with "Yes"');
  assert.equal(row(s.home, 'refresh').ask, undefined, 'a button with no question shows none');

  const ASKS = 'This button asks first, and the page did not ask, so nothing was sent.';
  for (const button of [close, archive, sweep]) {
    assert.equal(await r.refused(press(s.home, button), `the press of "${button.action}" not marked confirmed`), ASKS);
    assert.equal(await r.refused(press(s.home, button, { confirmed: false }), `the press of "${button.action}" marked not confirmed`), ASKS);
  }
  await s.silent('Slack hears no click of a button that asks first while none was confirmed');

  for (const [n, button] of [close, archive, sweep].entries()) {
    const done = await r.settled(await r.act(press(s.home, button, { confirmed: true })));
    assert.equal(done.state, 'done', `the confirmed press of "${button.action}" is done: ${done.reason}`);
    assert.deepEqual(await s.pressed(), ['close', 'archive', 'sweep'].slice(0, n + 1), 'Slack got the one click of the button confirmed');
  }
});

behavior('views/home-press-carries-drawn', 'after an app publishes its Home again with a control changed at the same ids (a button\'s label, its value or its question, a menu\'s choices), an apphome-press that names the control as the page drew it before is refused, confirmed or not, with "The app changed that button since the page showed it, so nothing was sent. Look at it again." ("that menu" for a menu) and Slack hears nothing; a press of the control as the page draws it now is done', async (t) => {
  const s = await relay(t);
  const { w, r, held, row } = s;
  const before = s.home;
  await publish(w, held, home({ closes: 40, refresh: 'r2', warning: 'This archives the year.', floors: [option('Ground', 'g'), option('First', 'mezzanine')] }));
  const after = await until(async () => {
    const now = await homeOf(r);
    return now && text(now.html).includes('Close 40 reports') && now;
  }, 'the page showing the Home the app published again');

  const BUTTON = 'The app changed that button since the page showed it, so nothing was sent. Look at it again.';
  const MENU = 'The app changed that menu since the page showed it, so nothing was sent. Look at it again.';
  for (const [action, what] of [['close', 'label'], ['refresh', 'value'], ['archive', 'question']]) {
    assert.notEqual(row(after, action).drawn, row(before, action).drawn, `the button whose ${what} changed is drawn anew`);
    for (const confirmed of [false, true]) {
      assert.equal(await r.refused(press(before, row(before, action), { confirmed }), `the press of the button whose ${what} changed, as drawn before${confirmed ? ', confirmed' : ''}`), BUTTON, `the press of the button whose ${what} changed, as drawn before${confirmed ? ', confirmed' : ''}, is refused as changed`);
    }
  }
  for (const value of ['f', 'g', 'mezzanine']) {
    assert.equal(await r.refused(press(before, row(before, 'floor'), { value }), `the choice "${value}" of the menu whose choices changed, as drawn before`), MENU);
  }
  await s.silent('Slack hears no click of a control named as it was drawn before');
  // The one control the app left as it was is the same drawing.
  assert.equal(row(after, 'sweep').drawn, row(before, 'sweep').drawn, 'a control the app left as it was is drawn the same');

  // Each control as the page draws it now.
  for (const [action, more] of [['close', { confirmed: true }], ['refresh', {}], ['archive', { confirmed: true }], ['floor', { value: 'mezzanine' }], ['sweep', { confirmed: true }]]) {
    const done = await r.settled(await r.act(press(after, row(after, action), more)));
    assert.equal(done.state, 'done', `the press of "${action}" as drawn now is done: ${done.reason}`);
  }
  assert.deepEqual(await s.pressed(), ['close', 'refresh', 'archive', 'floor', 'sweep'], 'Slack got each of those clicks once');
  assert.equal(JSON.parse(held.presses[0].actions)[0].text.text, 'Close 40 reports', 'the click Slack got is of the button as the app publishes it now');
});

behavior('views/home-press-refused', 'an apphome-press that names what slk does not show is refused and Slack hears nothing: another direct message, "slk no longer shows that app\'s direct message, so nothing was done."; another view id, "The app\'s Home is not the one the page shows, so nothing was sent."; a control the Home does not hold, "That control is no longer on the app\'s Home, so nothing was sent."; a choice the menu does not hold, "That choice is no longer in the menu, so nothing was sent."; a choice sent for a button, "A button has no choices, so nothing was sent."; and any press while slk shows the Messages tab, "slk no longer shows the app\'s Home, so nothing was sent."', async (t) => {
  const s = await relay(t);
  const { r, general, row } = s;
  const refresh = row(s.home, 'refresh');
  const floor = row(s.home, 'floor');
  const ELSEWHERE = 'slk no longer shows that app\'s direct message, so nothing was done.';
  for (const channel of [general.id, 'D0NOBODY', '']) {
    assert.equal(await r.refused(press(s.home, refresh, { channel }), `the press naming the conversation "${channel}"`), ELSEWHERE);
  }
  for (const view of ['V0OTHERHOME', '']) {
    assert.equal(await r.refused(press(s.home, refresh, { view }), `the press naming the view "${view}"`), 'The app\'s Home is not the one the page shows, so nothing was sent.');
  }
  const GONE = 'That control is no longer on the app\'s Home, so nothing was sent.';
  assert.equal(await r.refused(press(s.home, refresh, { action: 'reopen' }), 'the press of an action the Home does not hold'), GONE);
  assert.equal(await r.refused(press(s.home, refresh, { block: 'footer' }), 'the press of a block the Home does not hold'), GONE);
  assert.equal(await r.refused(press(s.home, refresh, { block: 'more' }), 'the press of a button under another block than its own'), GONE);
  for (const value of ['roof', '']) {
    assert.equal(await r.refused(press(s.home, floor, { value }), `the choice "${value}", which the menu does not hold`), 'That choice is no longer in the menu, so nothing was sent.');
  }
  assert.equal(await r.refused(press(s.home, refresh, { value: 'f' }), 'a choice sent for a button'), 'A button has no choices, so nothing was sent.');

  // The Messages tab shown.
  const tab = await r.settled(await r.act({ type: 'apphome-tab', channel: RELAY.dm, tab: 'messages' }));
  assert.equal(tab.state, 'done', `the Messages tab opens: ${tab.reason}`);
  await until(async () => (await shows(r)) === RELAY.dm, 'slk showing Relay\'s messages');
  const MESSAGES = 'slk no longer shows the app\'s Home, so nothing was sent.';
  assert.equal(await r.refused(press(s.home, refresh), 'a press while slk shows the Messages tab'), MESSAGES);
  assert.equal(await r.refused(press(s.home, floor, { value: 'f' }), 'a choice while slk shows the Messages tab'), MESSAGES);
  await s.silent('Slack hears no click of any refused press');

  // The Home shown again: the same press is taken.
  const back = await homeShown(r, CONTROLS);
  const done = await r.settled(await r.act(press(back, row(back, 'refresh'))));
  assert.equal(done.state, 'done', `the press of a button the Home shows is done: ${done.reason}`);
  assert.deepEqual(await s.pressed(), ['refresh'], 'Slack got that one click');
});

behavior('views/threads-names-arrive', 'a row of the Threads view whose thread was started by a person slk has no name for yet shows that person\'s name once Slack has answered slk with it, and never the person\'s id from then on, with nothing else asked of slk', async (t) => {
  const data = kiosk();
  data.users.push({ id: 'U0DANA', name: 'dana', real_name: 'Dana Ito', slack: { profile: { display_name: 'Dana Ito' } } });
  // dana wrote nowhere but in #loading-dock, which slk has not shown.
  data.channels.push({ id: 'C0DOCK', name: 'loading-dock', messages: [{ from: 'dana', text: 'Who moved the pallets?', replies: [{ from: 'ana', text: 'Not me.' }] }] });
  const { w, r } = await served(t, { workspace: data });
  await openView(r, 'threads');
  const row = async () => {
    const drawn = (await r.part('view-threads')).split('<article').find((a) => a.includes('data-channel="C0DOCK"'));
    return drawn ? text(`<article${drawn.split('</article>')[0]}`) : '';
  };
  await until(async () => (await row()).includes('Who moved the pallets?'), 'the Threads row of dana\'s thread');
  const asked = () => w.slack.requests.filter((q) => /users[./]info/.test(q.method)).map((q) => `${q.method} ${JSON.stringify(own(q.fields || {}))}`).join('; ') || 'nobody';
  const named = await until(async () => (await row()).includes('Dana Ito') && (await row()), 'the row naming Dana Ito').catch(async (err) => {
    throw new Error(`${err.message}\nThe row reads: ${await row()}\nslk asked Slack for a person: ${asked()}`);
  });
  assert.ok(!named.includes('U0DANA'), `the row that names her shows her id no more: ${named}`);
});
