import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, of, statusBar } from './terminal.mjs';

// The boot chain's requests, by the entry's list.
const BOOT = ['auth.test', 'client.userBoot', 'client.counts', 'users.conversations', 'users.channelSections.list', 'edge:channels/info', 'edge:users/info'];
const NEVER = ['subscriptions.thread.getView', 'users.list', 'conversations.list'];
// What Slack's client makes anew for every request: its ids and traces.
const PER_REQUEST = /^(token|_x_id|_x_csid|_x_b3_\w+)$/;

// boot starts slk in a world where Slack answers each method of late
// that many milliseconds late, and answers the boot chain's requests as
// "method {fields}" lines, sorted, once nothing more comes.
async function boot(t, late = {}) {
  const w = await world(t);
  for (const [method, ms] of Object.entries(late)) await w.slack.answer(method, async () => void (await w.slack.late(ms)));
  const tui = await w.terminal();
  await connected(tui);
  await w.slack.until(() => BOOT.every((method) => of(w.slack.requests, method).length), 'each request of the boot chain');
  const count = () => of(w.slack.requests, ...BOOT, ...NEVER).length;
  const settled = count();
  await stays(() => count() === settled, 'the number of the boot chain\'s requests', 1500);
  const lines = of(w.slack.requests, ...BOOT).map((r) => `${r.method} ${JSON.stringify(Object.fromEntries(Object.entries(r.fields).filter(([k]) => !PER_REQUEST.test(k)).sort()))}`);
  return { w, lines: lines.sort() };
}

behavior('slack-wire/boot-same-requests-as-serial', 'a boot sends Slack each request of the boot chain once and no other, with the same fields whatever order Slack answers in', async (t) => {
  const prompt = await boot(t);
  for (const method of BOOT) assert.equal(of(prompt.w.slack.requests, method).length, 1, `one ${method} in a boot, got ${of(prompt.w.slack.requests, method).length}`);
  for (const method of NEVER) assert.equal(of(prompt.w.slack.requests, method).length, 0, `no ${method} in a boot`);

  // Slack answers in another order: the boot's data last, the sections after the counts.
  const shuffled = await boot(t, { 'client.userBoot': 900, 'users.channelSections.list': 500 });
  assert.deepEqual(shuffled.lines, prompt.lines, 'the same requests with the same fields, whatever order Slack answers in');
});

behavior('slack-wire/boot-and-reconnect-ask-no-threads-view', 'a boot and a reconnect ask Slack for no threads view, though the reader follows a thread', async (t) => {
  const w = await world(t);
  // The method has an answer here, so that asking it would not fail the
  // test for another reason than this one.
  await w.slack.answer('subscriptions.thread.getView', () => ({ ok: true, total_unread_replies: 0, new_threads_count: 0, threads: [], has_more: false }));
  const tui = await w.terminal();
  await connected(tui);
  // ana replied in the thread of #general, so she follows it.
  assert.ok(w.workspace.thread('general', w.workspace.history('general')[1].ts).some((m) => m.user === w.workspace.self), 'the reader has replied in a thread');

  await w.slack.dropSockets();
  await w.slack.until(() => of(w.slack.requests, 'socket').length === 2 && w.slack.openSockets === 1, 'a second socket, after the drop');
  await connected(tui);
  await stays(() => of(w.slack.requests, 'subscriptions.thread.getView').length === 0, 'no subscriptions.thread.getView after the boot and the reconnect', 1500);
});

behavior('slack-wire/rate-limit-waited-out-and-said', 'a 429 on a page of conversations.members is said in a notice, waited out for the Retry-After Slack named, and the same page is asked again', async (t) => {
  const w = await world(t);
  let refused = 0;
  await w.slack.answer('conversations.members', () => (refused++ ? undefined : w.slack.http(429, { 'Retry-After': '3' }, { ok: false, error: 'ratelimited' })));
  const tui = await w.terminal();

  await tui.until((s) => s.includes('Slack rate-limited; retrying in 3s'), 'the notice "Slack rate-limited; retrying in 3s"');
  const pages = await w.slack.until(() => of(w.slack.requests, 'conversations.members').length === 2 && of(w.slack.requests, 'conversations.members'), 'the page asked for again');
  const waited = pages[1].at - pages[0].at;
  assert.ok(waited >= 3000, `the page is asked again no sooner than the 3 s Slack named, got ${waited} ms`);
  assert.ok(waited < 5000, `and not long after them, got ${waited} ms`);
  assert.deepEqual([pages[1].fields.channel, pages[1].fields.cursor, pages[1].fields.limit], [pages[0].fields.channel, pages[0].fields.cursor, pages[0].fields.limit], 'the same page');
});

behavior('slack-wire/cache-first-paint', 'started again on its data folder, slk shows the workspace from the cache before Slack has answered anything, and says "cached · syncing"', async (t) => {
  const w = await world(t);
  const newest = w.workspace.history('general')[0].text;
  const first = await w.terminal();
  await first.until((s) => s.includes(newest) && statusBar(s).includes('● Connected'), '#general from Slack');
  await first.stop();

  // Slack holds its first answer back until the test lets it go.
  let letGo;
  const held = new Promise((resolve) => (letGo = resolve));
  await w.slack.answer('auth.test', async () => void (await held));
  const before = w.slack.requests.length;
  const second = await w.terminal();
  const screen = await second.until((s) => s.includes(newest), `the cached #general, with "${newest}"`);
  assert.equal(w.slack.requests.length, before, 'Slack has answered nothing yet');
  assert.match(statusBar(screen), /◌ cached · syncing/, 'the status bar says "cached · syncing"');
  assert.match(screen, /# general/, 'the sidebar names the cached channel');
  assert.doesNotMatch(screen, /Connecting to/, 'no "connecting" overlay covers it');

  letGo();
  const live = await connected(second);
  assert.doesNotMatch(statusBar(live), /cached · syncing/, 'the mark goes once Slack has answered');
});
