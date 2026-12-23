// The profile card: the small box about a person that a click on their
// @mention opens, and a link to their profile. The tests of the card's
// rows and keys reach it with o on a message that links to the person's
// profile.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { clickOn, pane, relayInGeneral, selected, statusBar, withRelay } from './relay.mjs';

const FOOTER = 'm message · o open in Slack · esc';
const profile = (w, user) => `https://${w.team.domain}.slack.com/team/${user}`;

// people is the kiosk workspace with what the card shows about Ben and
// Cleo, a direct message with Ben, and as #general's newest message one
// that links to both profiles.
function people() {
  const data = withRelay();
  const person = (id) => data.users.find((u) => u.id === id);
  person('U0BEN').slack = { tz: 'Europe/Lisbon', tz_label: 'Western European Time', tz_offset: 0, profile: { title: 'Floor lead', status_text: 'On site until five', status_emoji: '', status_expiration: 0 } };
  person('U0CLEO').slack = { profile: { status_text: 'Out last week', status_emoji: '', status_expiration: 1700000000 } };
  data.channels.push({ id: 'D0BEN', name: 'ben-direct', slack: { is_channel: false, is_im: true, is_open: true, user: 'U0BEN', name: undefined, name_normalized: undefined }, messages: [{ from: 'ben', text: 'Morning. The keys are at the desk.' }] });
  data.channels.find((c) => c.id === 'C0GENERAL').messages.push({ from: 'ana', text: `Ask <${profile(data, 'U0BEN')}> or <${profile(data, 'U0CLEO')}> about the keys.` });
  return data;
}

// The card on screen: { name, rows }, the name in its top border and the
// rows between its side borders; null when no card is drawn.
const card = (screen) => {
  const lines = screen.split('\n');
  const top = lines.findIndex((line) => /╭─ .+? ─*╮/.test(line));
  if (top < 0) return null;
  const left = lines[top].indexOf('╭');
  const rows = [];
  for (let i = top + 1; i < lines.length && lines[i][left] === '│'; i++) rows.push(lines[i].slice(left + 1).split('│')[0].trim());
  return { name: /╭─ (.+?) ─*╮/.exec(lines[top])[1], rows };
};
const cardOf = (name) => (screen) => card(screen)?.name === name;

// openCard opens the card of the nth profile linked from the selected
// message (#general's newest): o, the list of its links, Enter.
async function openCard(tui, nth, name) {
  await tui.keys('o');
  await tui.until((s) => s.includes('Open link'), 'the list of the message\'s links');
  for (let i = 0; i < nth; i++) await tui.keys('j');
  await tui.keys('Enter');
  return tui.until(cardOf(name), `the card of ${name}`);
}

// mentioned is people() with, in place of the message that links to the
// two profiles, one of Cleo's that mentions Ben, everyone here and
// #launch and links to two pages, with a reply under it; and after it
// the newest, which the keyboard starts on.
function mentioned() {
  const data = people();
  const general = data.channels.find((c) => c.id === 'C0GENERAL');
  general.messages.pop();
  general.messages.push(
    { from: 'cleo', text: 'Can <@U0BEN> sign? <!here> see <#C0LAUNCH>, <https://example.com/floor-plan|the plan> or <https://example.com/rota|the rota>.', replies: [{ from: 'ana', text: 'He is in at nine.' }] },
    { from: 'ana', text: 'The mounting kit is in the van.' },
  );
  return data;
}
const onNewest = (tui) => tui.until((s) => selected(s, 'The mounting kit is in the van.') && pane(s).includes('Can @ben sign?'), '#general with the keyboard on its newest message, under the message that mentions @ben');
// A thread open beside the conversation: its panel's header reads "› Thread".
const threadOpen = (screen) => screen.includes('› Thread');

behavior('tui-apps/mention-click-opens-card', 'a click on an @mention opens a card about that person over the dimmed screen, in mode PROFILE', async (t) => {
  const { w, tui, browser } = await relayInGeneral(t, { workspace: mentioned() });
  await onNewest(tui);
  const asked = (method) => w.slack.sent(method).filter((r) => r.fields.user === 'U0BEN').length;
  const before = { info: asked('users.info'), presence: asked('users.getPresence') };

  await clickOn(tui, '@ben', { dx: 1 });
  const open = await tui.until((s) => card(s)?.name === 'Ben Okafor' && card(s).rows.some((row) => row.endsWith('On site until five')), 'the card of Ben Okafor after a click on his mention, filled with what Slack answered');
  assert.equal(card(open).rows[0], '@ben · Floor lead', 'the handle and the title');
  assert.equal(card(open).rows.at(-1), FOOTER, 'and the card\'s keys');
  assert.match(statusBar(open), /^\s*PROFILE\b/, 'the status bar\'s mode reads PROFILE');
  assert.ok(asked('users.info') > before.info && asked('users.getPresence') > before.presence, 'Slack was asked about the person (users.info) and their presence (users.getPresence)');

  await tui.keys('Escape');
  const closed = await tui.until((s) => !card(s) && /^\s*NORMAL\b/.test(statusBar(s)), 'the card closed');
  assert.ok(!threadOpen(open) && !threadOpen(closed), 'the click opened no thread');
  assert.equal((await browser.calls()).length, 0, 'and nothing in the browser');
});

behavior('tui-apps/mention-click-neighbours-unchanged', 'a click beside a mention opens the thread, a click on a link opens it, a click on a #channel mention opens the channel, and @here is no link', async (t) => {
  const { tui, browser } = await relayInGeneral(t, { workspace: mentioned() });
  await onNewest(tui);
  const itsThread = (s) => threadOpen(s) && s.includes('He is in at nine.');
  const closeThread = async () => {
    await tui.keys('Escape');
    await tui.until((s) => !threadOpen(s), 'the thread closed by Esc');
  };

  await clickOn(tui, 'sign?');
  const beside = await tui.until(itsThread, 'the thread of the message, with its reply, after a click beside the mention');
  assert.ok(!card(beside), 'and no card');
  await closeThread();

  await clickOn(tui, '@here', { dx: 1 });
  const here = await tui.until(itsThread, 'the thread of the message after a click on @here, as after a click on any of its words: @here is no link');
  assert.ok(!card(here), 'and no card');
  await closeThread();
  assert.equal((await browser.calls()).length, 0, 'neither click opened the browser');

  await clickOn(tui, 'the plan', { dx: 2 });
  await until(async () => (await browser.calls()).length === 1, 'the browser opened by a click on the link beside the mention');
  assert.deepEqual(await browser.calls(), [['https://example.com/floor-plan']], 'on the link\'s address');

  // The keyboard is on the message now: o lists its links.
  await tui.keys('o');
  const links = await tui.until((s) => s.includes('Open link'), 'the list of the message\'s links, after o');
  const rows = links.split('\n');
  const listed = rows.slice(rows.findIndex((row) => row.includes('Open link')) + 1, rows.findIndex((row) => row.includes('enter select'))).join('\n');
  assert.match(listed, /the plan\s+https:\/\/example\.com\/floor-plan/, 'the ordinary link is listed');
  assert.doesNotMatch(listed, /@ben|U0BEN|@here/, 'and neither the mention nor @here');
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('Open link'), 'the list closed');

  await clickOn(tui, '#launch', { dx: 1 });
  const launch = await tui.until((s) => pane(s).includes('Launch checklist is ready for review.'), '#launch, opened by a click on its mention');
  assert.ok(!card(launch), 'and no card');
  assert.equal((await browser.calls()).length, 1, 'and nothing more in the browser');
});

behavior('tui-apps/card-rows', 'the card shows the person\'s name in its border, "@<handle> · <title>", presence as a dot and a word ("● Active", "○ Away") with the local time and its zone, the status, a blank row and its keys; a row with nothing to show is left out: no title, no time for an unknown zone, no expired status', async (t) => {
  const { w, tui } = await relayInGeneral(t, { workspace: people() });
  await w.slack.adjust('users.getPresence', (std, fields) => (fields.user === 'U0CLEO' ? { ...std, presence: 'away' } : std));
  await openCard(tui, 0, 'Ben Okafor');
  const ben = await tui.until((s) => card(s)?.rows.some((row) => row.endsWith('On site until five')), 'the card of Ben filled with what Slack answered: his status');
  const rows = card(ben).rows;
  assert.equal(rows[0], '@ben · Floor lead', 'the handle and the title');
  assert.match(rows[1], /^● Active · \d{1,2}:\d\d( [AP]M)? local( \(\S+\))?$/, 'presence as a dot and a word, then the local time');
  assert.match(rows[2], /On site until five$/, 'then the status');
  assert.deepEqual(rows.slice(3), ['', FOOTER], 'then a blank row and the card\'s keys');
  assert.match(statusBar(ben), /^\s*PROFILE\b/, 'the status bar\'s mode reads PROFILE');

  await tui.keys('Escape');
  await tui.until((s) => !card(s), 'the card closed');
  await openCard(tui, 1, 'Cleo Marsh');
  const cleo = await tui.until((s) => card(s)?.rows.includes('○ Away'), 'the card of Cleo saying "○ Away": the word beside the dot, and no time for a zone slk does not know');
  assert.deepEqual(card(cleo).rows, ['@cleo', '○ Away', '', FOOTER], 'no title, no time and no expired status: each row with nothing to show is left out');
});

// held is an answer Slack keeps back: `await it.back` in an answer waits
// until the test calls it.letGo(). A test lets each one go before it
// ends, also when it fails: the fake's end waits for every request it
// was still answering.
function held() {
  let letGo;
  const back = new Promise((resolve) => (letGo = resolve));
  return { back, letGo };
}

behavior('tui-apps/card-fetch', 'the card opens with what slk knew, and Slack\'s answer about the person shown fills it; the presence slk knew stays when the presence request fails, and so does do not disturb, which the answer never carries; a failed answer leaves the card as it was and a toast says "Failed to load profile"; an answer for a card that was closed since, or opened on someone else, changes nothing', async (t) => {
  const { w, tui } = await relayInGeneral(t, { workspace: people() });
  // What Slack answers about a person: kept back while holds names them,
  // refused while refused does. Ben's presence is always refused.
  const holds = {};
  const refused = new Set();
  try {
    await w.slack.adjust('users.info', async (std, fields) => {
      await holds[fields.user]?.back;
      return refused.has(fields.user) ? { ok: false, error: 'user_not_found' } : std;
    });
    await w.slack.adjust('users.getPresence', (std, fields) => (fields.user === 'U0BEN' ? { ok: false, error: 'internal_error' } : std));
    // What slk knows of Ben before any card: he is away, and has paused
    // his notifications.
    await w.slack.send({ type: 'presence_change', user: 'U0BEN', presence: 'away' });
    await w.slack.send({ type: 'dnd_updated_user', user: 'U0BEN', dnd_status: { dnd_enabled: false, snooze_enabled: true, snooze_endtime: 4102444800, next_dnd_start_ts: 0, next_dnd_end_ts: 0 } });
    const rowsOf = async () => card(await tui.screen())?.rows;
    const knownOfBen = (rows) => rows?.some((row) => row.startsWith('○ Away')) && rows.some((row) => row.includes('Do not disturb'));

    // With what slk knew, while Slack keeps its answer back.
    holds.U0BEN = held();
    await tui.keys('o');
    await tui.until((s) => s.includes('Open link'), 'the list of the message\'s links');
    await tui.keys('Enter');
    const known = await tui.until((s) => knownOfBen(card(s)?.rows), 'the card of Ben with what slk knew before Slack answered: "○ Away" and "Do not disturb"');
    assert.equal(card(known).rows[0], '@ben', 'the handle alone: the title is Slack\'s to answer');
    assert.ok(!card(known).rows.some((row) => /Floor lead|local/.test(row)), `neither the title nor the local time, which come with Slack's answer: ${JSON.stringify(card(known).rows)}`);

    // The answer fills it; the presence request failed.
    holds.U0BEN.letGo();
    const filled = await tui.until((s) => card(s)?.rows[0] === '@ben · Floor lead', 'the card filled by Slack\'s answer: "@ben · Floor lead"');
    assert.equal(card(filled).name, 'Ben Okafor', 'the name from the answer in the border');
    assert.ok(card(filled).rows.some((row) => row.includes('On site until five')), `the status from the answer: ${JSON.stringify(card(filled).rows)}`);
    assert.ok(card(filled).rows.some((row) => /^○ Away · \d{1,2}:\d\d( [AP]M)? local/.test(row)), `the presence slk knew, after an answer whose presence request failed, and the local time from the answer: ${JSON.stringify(card(filled).rows)}`);
    assert.ok(card(filled).rows.some((row) => row.includes('Do not disturb')), `do not disturb, which the answer does not carry: ${JSON.stringify(card(filled).rows)}`);
    await tui.keys('Escape');
    await tui.until((s) => !card(s), 'the card closed');

    // A failed answer.
    refused.add('U0CLEO');
    holds.U0CLEO = held();
    await tui.keys('o');
    await tui.until((s) => s.includes('Open link'), 'the list of the message\'s links');
    await tui.keys('j', 'Enter');
    const before = card(await tui.until((s) => card(s)?.rows.at(-1) === FOOTER && card(s).rows.some((row) => row.startsWith('@')) && !knownOfBen(card(s).rows), 'the card of Cleo with what slk knew')).rows;
    holds.U0CLEO.letGo();
    const failed = await tui.until((s) => statusBar(s).includes('Failed to load profile'), 'the toast "Failed to load profile" after Slack refused the answer');
    assert.deepEqual(card(failed)?.rows, before, 'the card stays open as it was');
    await stays(async () => JSON.stringify(await rowsOf()) === JSON.stringify(before), 'the card as it was after the failed answer', 1000);
    await tui.until((s) => !statusBar(s).includes('Failed to load profile'), 'the toast gone');

    // A failed answer for a card closed since: no toast.
    holds.U0CLEO = held();
    await tui.keys('Escape');
    await tui.until((s) => !card(s), 'the card closed');
    // The answers Slack has given about Cleo: a request it keeps back is
    // not among them until it is let go.
    const answered = () => w.slack.sent('users.info').filter((r) => r.fields.user === 'U0CLEO').length;
    const answeredBefore = answered();
    await tui.keys('o');
    await tui.until((s) => s.includes('Open link'), 'the list of the message\'s links');
    await tui.keys('j', 'Enter');
    await tui.until((s) => card(s)?.rows.at(-1) === FOOTER && !knownOfBen(card(s).rows), 'the card of Cleo again');
    await tui.keys('Escape');
    await tui.until((s) => !card(s), 'the card closed before Slack answered');
    holds.U0CLEO.letGo();
    await w.slack.until(() => answered() === answeredBefore + 1, 'Slack\'s refusal about Cleo, sent after the card closed');
    await stays(async () => {
      const screen = await tui.screen();
      return !card(screen) && !statusBar(screen).includes('Failed to load profile');
    }, 'no card and no toast after a failed answer for a card that was closed', 1500);

    // An answer about Cleo that arrives when the card shows Ben.
    refused.delete('U0CLEO');
    holds.U0CLEO = held();
    await tui.keys('o');
    await tui.until((s) => s.includes('Open link'), 'the list of the message\'s links');
    await tui.keys('j', 'Enter');
    await tui.until((s) => card(s)?.rows.at(-1) === FOOTER && !knownOfBen(card(s).rows), 'the card of Cleo a third time');
    await tui.keys('Escape');
    await tui.until((s) => !card(s), 'the card closed');
    await openCard(tui, 0, 'Ben Okafor');
    const ben = card(await tui.until((s) => card(s)?.rows[0] === '@ben · Floor lead', 'the card of Ben, filled')).rows;
    holds.U0CLEO.letGo();
    await w.slack.until(() => answered() === answeredBefore + 2, 'Slack\'s answer about Cleo, sent while the card shows Ben');
    await stays(async () => {
      const shown = card(await tui.screen());
      return shown?.name === 'Ben Okafor' && JSON.stringify(shown.rows) === JSON.stringify(ben);
    }, 'the card of Ben as it was after Slack\'s answer about Cleo arrived', 1500);
  } finally {
    Object.values(holds).forEach((h) => h.letGo());
  }
});

behavior('tui-apps/card-keys', 'on the card Esc or q closes it, m closes it and opens the direct message with that person with the keyboard in its message box, o closes it and opens the person\'s profile address in the browser, and every other key does nothing', async (t) => {
  const { w, tui, browser } = await relayInGeneral(t, { workspace: people() });
  await w.slack.answer('conversations.open', () => ({ ok: true, no_op: true, already_open: true, channel: { id: 'D0BEN' } }));
  const closed = (what) => tui.until((s) => !card(s) && /^\s*NORMAL\b/.test(statusBar(s)), what);

  await openCard(tui, 0, 'Ben Okafor');
  await tui.keys('x', 'j', 'i', '.');
  await stays(async () => cardOf('Ben Okafor')(await tui.screen()), 'the card open after keys that are not its own', 1500);
  await tui.keys('Escape');
  await closed('the card closed by Esc');
  await openCard(tui, 0, 'Ben Okafor');
  await tui.keys('q');
  await closed('the card closed by q');
  assert.match(pane(await tui.screen()), /Reminder: the floor plan is pinned in the lobby\./, 'with #general under it as it was');

  await openCard(tui, 0, 'Ben Okafor');
  await tui.keys('o');
  await until(async () => (await browser.calls()).length === 1, 'the browser opened by o');
  assert.deepEqual(await browser.calls(), [[profile(w.workspace, 'U0BEN')]], 'on the person\'s profile address');
  await closed('the card closed by o');

  await openCard(tui, 0, 'Ben Okafor');
  await tui.keys('m');
  await tui.until((s) => pane(s).includes('Morning. The keys are at the desk.') && !card(s), 'the direct message with the person, opened by m, with the card closed');
  await tui.until((s) => /^\s*INSERT\b/.test(statusBar(s)), 'the keyboard in the direct message\'s message box (mode INSERT)');
  assert.deepEqual(w.slack.sent('conversations.open').map((r) => r.fields.users), ['U0BEN'], 'Slack was asked to open the conversation with that person');
});
