// A message Slack shows to the reader alone (an ephemeral): it stays
// where it is for the session, in the conversation or the thread it came
// to, and Slack is never told to count it.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { after, chooseRow, connected, ephemeral, pane, relayInGeneral, selected, slackHoldsRelay, withRelay } from './relay.mjs';

const GENERAL = 'C0GENERAL';
const LAUNCH = 'C0LAUNCH';
const HINT = 'Only you: the east door is open.';
// The pane's rows that say a text, top to bottom, as row numbers.
const at = (screen, text) => pane(screen).split('\n').findIndex((row) => row.includes(text));
const inOrder = (screen, ...texts) => texts.every((text, i) => at(screen, text) >= 0 && (i === 0 || at(screen, texts[i - 1]) < at(screen, text)));
const newest = (w, channel) => w.workspace.channel(channel).messages.at(-1);
const toLaunchAndBack = async (tui) => {
  await chooseRow(tui, '# launch');
  await tui.until((s) => pane(s).includes('Launch checklist is ready for review.'), '#launch');
  await chooseRow(tui, '# general', { up: true });
  await tui.until((s) => pane(s).includes('Reminder: the floor plan is pinned in the lobby.'), '#general again');
};

behavior('tui-apps/ephemeral-stays-for-session', 'a message Slack showed to the reader alone stays at its place by time when the conversation is loaded again in the session (the reader leaves and comes back, slk reloads it), is never written to the cache, and is gone after slk restarts', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const ts = after(newest(w, GENERAL).ts);
  await w.slack.send(ephemeral(GENERAL, ts, HINT));
  const shown = await tui.until((s) => pane(s).includes(HINT), 'the message Slack showed to the reader alone');
  assert.match(pane(shown), /Only visible to you/, 'under "Only visible to you"');
  await w.workspace.post(GENERAL, { from: 'cleo', text: 'The east door is for deliveries.' });
  const order = ['Reminder: the floor plan is pinned in the lobby.', HINT, 'The east door is for deliveries.'];
  await tui.until((s) => inOrder(s, ...order), 'the reader-only message between the message before it and the one after');

  await toLaunchAndBack(tui);
  await tui.until((s) => inOrder(s, ...order), 'the reader-only message still at its place by time after the reader left the conversation and came back');
  const loads = () => w.slack.sent('conversations.history').filter((r) => r.fields.channel === GENERAL).length;
  const before = loads();
  await tui.keys('C-r');
  await w.slack.until(() => loads() > before, 'the conversation\'s history asked of Slack again (Ctrl+R)');
  await stays(async () => inOrder(await tui.screen(), ...order), 'the reader-only message at its place after the history was loaded again', 2500);

  assert.deepEqual(await w.cache(`select ts from messages where ts = '${ts}' or text like 'Only you:%'`), [], 'no row for it in the cache');

  await tui.stop();
  const again = await w.terminal();
  await connected(again);
  await again.until((s) => pane(s).includes('The east door is for deliveries.'), '#general after slk restarted');
  await stays(async () => !pane(await again.screen()).includes(HINT), 'the reader-only message gone after a restart', 2500);
});

behavior('tui-apps/ephemeral-in-thread', 'a message Slack showed to the reader alone as a reply shows in that thread\'s panel, after the replies before it, and never in the conversation\'s pane; it does not raise the reply count under the parent, and is there again when the thread is closed and opened again', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const parent = w.workspace.channel(GENERAL).messages.find((m) => m.text === 'Who is on site to sign for the delivery?');
  await tui.keys('k', 'Enter');
  const open = await tui.until((s) => s.includes('I will bring the mounting kit.'), 'the thread\'s panel with its replies');
  // The thread's panel is the screen's right side, from where its replies stand.
  const side = open.split('\n').find((line) => line.includes('I will bring the mounting kit.')).indexOf('I will bring the mounting kit.') - 12;
  const inThread = (screen, text) => screen.split('\n').some((line) => line.indexOf(text) >= side);
  const inConversation = (screen, text) => screen.split('\n').some((line) => line.slice(0, side).includes(text));
  const row = (screen, text) => screen.split('\n').findIndex((line) => line.indexOf(text) >= side);

  await w.slack.send(ephemeral(GENERAL, after(newest(w, GENERAL).ts), HINT, { thread_ts: parent.ts }));
  const shown = await tui.until((s) => inThread(s, HINT), 'the reader-only reply in the thread\'s panel');
  assert.ok(row(shown, 'I will bring the mounting kit.') < row(shown, HINT), 'after the replies before it');
  assert.ok(!inConversation(shown, HINT), 'and not in the conversation\'s pane');
  assert.match(shown.split('\n').map((line) => line.slice(0, side)).join('\n'), /\[2 replies/, 'the reply count under the parent stays 2');

  await tui.keys('Escape');
  const closed = await tui.until((s) => !s.includes('I will bring the mounting kit.'), 'the thread closed');
  assert.ok(!closed.includes(HINT), 'the reader-only reply is nowhere once its thread is closed');
  await tui.keys('Enter');
  await tui.until((s) => inThread(s, HINT) && inThread(s, 'I will bring the mounting kit.'), 'the reader-only reply in the thread\'s panel again, when the thread is opened again');
  assert.ok(!inConversation(await tui.screen(), HINT), 'and still not in the conversation\'s pane');
});

behavior.todo('tui-apps/ephemeral-background-workspace', 'a message Slack showed the reader alone in a conversation of a workspace slk is not showing is there when he goes to that conversation', 'a world holds one workspace: there is no second workspace for the message to arrive in');

behavior('tui-apps/ephemeral-replaced-in-place', 'when its app replaces a message Slack showed to the reader alone (a message_changed marked is_ephemeral), the new content shows in the old one\'s place with no "(edited)" mark, and stays so after the conversation is loaded again', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const ts = after(newest(w, GENERAL).ts);
  await w.slack.send(ephemeral(GENERAL, ts, HINT));
  await tui.until((s) => pane(s).includes(HINT), 'the message Slack showed to the reader alone');
  await w.workspace.post(GENERAL, { from: 'cleo', text: 'The east door is for deliveries.' });
  await tui.until((s) => pane(s).includes('The east door is for deliveries.'), 'a message after it');

  const shuffled = 'Only you: try the west door instead.';
  await w.slack.send({ type: 'message', subtype: 'message_changed', hidden: true, channel: GENERAL, message: ephemeral(GENERAL, ts, shuffled), event_ts: after(ts, 5), ts: after(ts, 5) });
  const order = ['Reminder: the floor plan is pinned in the lobby.', shuffled, 'The east door is for deliveries.'];
  const replaced = await tui.until((s) => inOrder(s, ...order), 'the new content in the old one\'s place');
  assert.ok(!pane(replaced).includes(HINT), 'the old content is gone');
  assert.doesNotMatch(pane(replaced), /\(edited\)/, 'with no "(edited)" mark');

  await toLaunchAndBack(tui);
  const back = await tui.until((s) => inOrder(s, ...order), 'the new content still in its place after the conversation was loaded again');
  assert.ok(!pane(back).includes(HINT), 'and the old content has not come back');
});

behavior('tui-apps/ephemeral-deleted-stays-gone', 'when Slack deletes a message it showed to the reader alone, it goes, and does not come back when the conversation is loaded again', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const ts = after(newest(w, GENERAL).ts);
  await w.slack.send(ephemeral(GENERAL, ts, HINT));
  await tui.until((s) => pane(s).includes(HINT), 'the message Slack showed to the reader alone');
  // It stays through a reload while Slack has not deleted it.
  await toLaunchAndBack(tui);
  await tui.until((s) => pane(s).includes(HINT), 'the reader-only message after the conversation was loaded again');

  await w.slack.send({ type: 'message', subtype: 'message_deleted', hidden: true, channel: GENERAL, deleted_ts: ts, event_ts: after(ts, 5), ts: after(ts, 5) });
  await tui.until((s) => !pane(s).includes(HINT), 'the reader-only message gone once Slack deleted it');
  await toLaunchAndBack(tui);
  await stays(async () => !pane(await tui.screen()).includes(HINT), 'the deleted reader-only message not coming back when the conversation is loaded again', 2500);
});

behavior('tui-apps/ephemeral-older-paging', 'when the oldest message on screen is one Slack showed to the reader alone, older than every loaded message, scrolling up past it asks Slack for the history before the oldest loaded real message, and the older page lands around the reader-only message in time order', async (t) => {
  const data = withRelay();
  data.channels.push({ id: 'C0LOG', name: 'log', messages: Array.from({ length: 30 }, (_, i) => ({ from: 'ben', text: `Log entry ${String(i + 1).padStart(2, '0')}.` })) });
  const w = await world(t, { workspace: data });
  await slackHoldsRelay(w);
  // Slack gives the log ten messages a page.
  await w.slack.adjust('conversations.history', (std, fields) => (fields.channel === 'C0LOG' ? { ...std, messages: std.messages.slice(0, 10), has_more: std.messages.length > 10 } : std));
  const tui = await w.terminal();
  await connected(tui);
  await chooseRow(tui, '# log');
  await tui.until((s) => pane(s).includes('Log entry 30.') && pane(s).includes('Log entry 21.'), 'the log\'s newest page (entries 21 to 30)');
  const entries = w.workspace.channel('C0LOG').messages;

  await w.slack.send(ephemeral('C0LOG', after(entries[14].ts), HINT));
  await tui.until((s) => pane(s).includes(HINT), 'the reader-only message');
  // The log is loaded again: the message takes its place by time, above the oldest loaded message.
  await chooseRow(tui, '# launch', { up: true });
  await tui.until((s) => pane(s).includes('Launch checklist is ready for review.'), '#launch');
  await chooseRow(tui, '# log');
  await tui.until((s) => inOrder(s, HINT, 'Log entry 21.'), 'the reader-only message above the oldest loaded message');
  await tui.keys('g', 'g');
  await tui.until((s) => inOrder(s, HINT, 'Log entry 21.') && selected(s, HINT), 'the reader-only message above the oldest loaded message, selected');
  const older = () => w.slack.sent('conversations.history').filter((r) => r.fields.channel === 'C0LOG' && r.fields.latest);
  await tui.keys('k');
  const asked = await w.slack.until(() => older()[0], 'the older history asked of Slack');
  assert.equal(asked.fields.latest, entries[20].ts, 'the history before the oldest loaded message that is a real one (entry 21), not before the reader-only message');

  await tui.until((s) => inOrder(s, 'Log entry 15.', HINT, 'Log entry 16.'), 'the older page landed around the reader-only message in time order: entry 15, the message, entry 16');
});

behavior('tui-apps/ephemeral-not-read-mark', 'opening a conversation from a cache slk has just synced, when its newest message on screen is one Slack showed to the reader alone, tells Slack it is read up to its newest real message, never up to the reader-only message\'s time', async (t) => {
  const { w, tui } = await relayInGeneral(t);
  const marks = () => w.slack.sent('conversations.mark').filter((r) => r.fields.channel === LAUNCH);
  // #launch is opened, so its cache is fresh, and left again.
  await chooseRow(tui, '# launch');
  await tui.until((s) => pane(s).includes('Launch checklist is ready for review.'), '#launch');
  await w.slack.until(() => marks().length === 1, 'the conversations.mark of the first visit to #launch');
  await chooseRow(tui, '# general', { up: true });
  await tui.until((s) => pane(s).includes('Reminder: the floor plan is pinned in the lobby.'), '#general');

  const ts = after(newest(w, LAUNCH).ts, 4000);
  await w.slack.send(ephemeral(LAUNCH, ts, HINT));
  // The frame is taken before the next one: a message in #general, seen on screen.
  await w.workspace.post(GENERAL, { from: 'cleo', text: 'The east door is for deliveries.' });
  await tui.until((s) => pane(s).includes('The east door is for deliveries.'), 'the message that followed the reader-only one on the socket');

  await chooseRow(tui, '# launch');
  await tui.until((s) => inOrder(s, 'Launch checklist is ready for review.', HINT), '#launch with the reader-only message as its newest');
  await w.slack.until(() => marks().length === 2, 'the conversations.mark of the second visit to #launch');
  assert.equal(marks()[1].fields.ts, newest(w, LAUNCH).ts, 'Slack is told the conversation is read up to its newest real message');
  await stays(() => !marks().some((r) => r.fields.ts === ts), 'no conversations.mark at the reader-only message\'s time', 2000);
});

behavior('tui-apps/ephemeral-uncached-conversation-loads', 'opening a conversation slk has no cached messages for, with one reader-only message remembered for it, shows the loading line while Slack has not answered for its history, and does not show the one message as if it were the whole history', async (t) => {
  const w = await world(t, { workspace: withRelay() });
  await slackHoldsRelay(w);
  // Slack keeps #launch's history back from the start, so slk has no
  // message of it cached when the reader-only one arrives.
  let answer;
  const kept = new Promise((resolve) => (answer = resolve));
  await w.slack.adjust('conversations.history', async (std, fields) => { if (fields.channel === LAUNCH) await kept; return std; });
  const tui = await w.terminal();
  await connected(tui);
  await tui.until((s) => pane(s).includes('Reminder: the floor plan is pinned in the lobby.'), '#general');
  await w.slack.send(ephemeral(LAUNCH, after(newest(w, LAUNCH).ts, 4000), HINT));
  await w.workspace.post(GENERAL, { from: 'cleo', text: 'The east door is for deliveries.' });
  await tui.until((s) => pane(s).includes('The east door is for deliveries.'), 'the message that followed the reader-only one on the socket');

  await chooseRow(tui, '# launch');
  const loading = await tui.until((s) => pane(s).includes('Loading messages...'), 'the loading line while Slack has not answered, as for a conversation never opened');
  assert.ok(!pane(loading).includes(HINT), 'the one reader-only message is not shown as if it were the whole history');
  answer();
  await w.slack.until(() => w.slack.sent('conversations.history').some((r) => r.fields.channel === LAUNCH), 'the history of #launch, asked of Slack');
  await tui.until((s) => inOrder(s, 'Launch checklist is ready for review.', HINT), 'the history, with the reader-only message after it');
});
