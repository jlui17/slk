// Section 3 of the catalogue: what waits while the tab is not in view.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, focused, herdrFor, statusBar } from './herdr.mjs';

behavior('herdr/frozen-frame-while-not-in-view', 'while its tab is not in view slk hands the terminal the same frame it drew last, whatever changes, and the first frame after the tab comes back into view is drawn fresh', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await herdr.subscribed();

  herdr.view(false);
  const last = await tui.screen();
  await w.workspace.post('general', { from: 'ben', text: 'The van is booked for eight.' });
  await tui.keys('C-b');
  await stays(async () => (await tui.screen()) === last, 'the frame slk drew last, after a message arrived and Ctrl+B was pressed while its tab is not in view', 1500);

  herdr.view(true);
  const fresh = await tui.until((s) => s.includes('The van is booked for eight.'), 'the message that arrived, drawn once the tab is back in view');
  assert.doesNotMatch(fresh, /# launch/, 'and the channel list Ctrl+B hid is gone from the fresh frame');
});

behavior('herdr/frozen-frame-exceptions', 'while its tab is not in view slk still draws its start-up screen away and a fresh frame when the connection state changes (reconnecting, connected)', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w, { inView: false });
  const tui = await w.terminal();
  // The start: the start-up screen is drawn away, though the tab is not in view.
  await tui.until((s) => /# general/.test(s) && statusBar(s).includes('NORMAL'), 'the start-up screen gone, with the tab not in view');
  await herdr.subscribed();
  await w.slack.until(() => w.slack.openSockets > 0, 'slk\'s event socket open');

  // Frozen from here on: a message that arrives is not drawn.
  await w.workspace.post('general', { from: 'ben', text: 'The van is booked for eight.' });
  await stays(async () => !(await tui.screen()).includes('The van is booked for eight.'), 'the message that arrived, off the screen while the tab is not in view', 1000);

  // The connection drops and Slack refuses a new one: that is drawn.
  await w.slack.answer('socket', () => w.slack.http(503));
  await w.slack.dropSockets();
  await tui.until((s) => /Reconnecting|Disconnected/.test(statusBar(s)), 'the lost connection in the status bar, with the tab not in view');
  await w.slack.answer('socket');
  await tui.until((s) => statusBar(s).includes('● Connected'), '"Connected" again in the status bar, with the tab not in view', 40_000);
});

// awayWithUnread is a slk whose tab is not in view, with #general and the
// thread in it open, a message and a reply just arrived in them.
async function awayWithUnread(t) {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await herdr.subscribed();
  await focused(tui);
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('› Thread') && s.includes('I will bring the mounting kit.'), 'the thread\'s side, with its newest reply');
  // In view, a message that arrives is marked read once its five seconds are over.
  const seen = await w.workspace.post('general', { from: 'cleo', text: 'The dock opens at seven.' });
  await w.slack.until(() => w.slack.sent('conversations.mark').some((r) => r.fields.ts === seen.ts), 'the read mark of a message that arrived while the tab was in view', 12_000);

  herdr.view(false);
  const parent = w.workspace.history('general').find((m) => m.reply_count);
  const message = await w.workspace.post('general', { from: 'ben', text: 'The van is booked for eight.' });
  const reply = await w.workspace.post('general', { from: 'ben', text: 'Nine works for the dock too.', thread: parent.ts });
  const threadMarks = (from) => w.slack.sent('subscriptions.thread.mark').filter((r) => r.fields.ts >= from.ts);
  const marks = () => [...w.slack.sent('conversations.mark').filter((r) => r.fields.ts >= message.ts), ...threadMarks(reply)];

  // loadsAway is the open thread's replies loading while the tab is not
  // in view: Slack's socket drops and comes back, as after a laptop's
  // sleep, and slk asks for the thread's replies again. A reply sent while
  // the socket was down is among them, and loadsAway answers it.
  const loadsAway = async () => {
    const asked = w.slack.sent('conversations.replies').length;
    await w.slack.adjust('event', () => null);
    await w.slack.dropSockets();
    const unloaded = await w.workspace.post('general', { from: 'cleo', text: 'Ten is too late for the dock.', thread: parent.ts });
    await w.slack.adjust('event');
    await w.slack.until(() => w.slack.sent('conversations.replies').slice(asked).some((r) => r.fields.ts === parent.ts), 'slk asking Slack for the open thread\'s replies while its tab is not in view');
    return unloaded;
  };
  return { w, herdr, tui, marks, threadMarks, loadsAway };
}

behavior('herdr/unviewed-pane-marks-nothing-read', 'while its tab is not in view slk sends Slack no read mark for new messages in the open conversation or thread, also once the five-second wait of a read mark has run out', async (t) => {
  const { marks, loadsAway } = await awayWithUnread(t);
  await stays(() => marks().length === 0, 'no read mark while the tab is not in view', 7500);

  // A thread's replies finish loading while the tab is not in view.
  await loadsAway();
  await stays(() => marks().length === 0, 'no read mark for the thread\'s replies that finished loading while the tab is not in view', 2000);
});

behavior('herdr/held-read-mark-goes-on-return', 'when the tab comes back into view the five-second wait starts again, and the read mark held while it was away is sent when it runs out', async (t) => {
  const { w, herdr, tui, marks, threadMarks, loadsAway } = await awayWithUnread(t);
  await stays(() => marks().length === 0, 'the read mark held while the tab is away, past its five-second wait', 6500);

  herdr.view(true);
  let back = Date.now();
  await tui.until((s) => s.includes('The van is booked for eight.'), 'the message drawn once the tab is back in view');
  await w.slack.until(() => marks().some((r) => r.method === 'conversations.mark') && marks().some((r) => r.method === 'subscriptions.thread.mark'), 'the held read marks of the conversation and of the thread, sent once the tab is back in view', 12_000);
  assert.ok(Date.now() - back > 4000, `the wait started again at the return: the marks came ${Date.now() - back} ms after it, not at once`);

  // A thread whose replies loaded while the tab was away is marked the same way on return.
  herdr.view(false);
  const unloaded = await loadsAway();
  await stays(() => threadMarks(unloaded).length === 0, 'no read mark before the return for the thread\'s replies that finished loading while the tab was away', 2000);
  herdr.view(true);
  back = Date.now();
  await w.slack.until(() => threadMarks(unloaded).length, 'the read mark of the thread whose replies loaded while the tab was away, sent once the tab is back in view', 12_000);
  assert.ok(Date.now() - back > 4000, `the loaded thread's mark waits its five seconds from the return: it came ${Date.now() - back} ms after it, not at once`);
});
