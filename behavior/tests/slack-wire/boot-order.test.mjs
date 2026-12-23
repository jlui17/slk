import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, held, of, openChannel, statusBar } from './terminal.mjs';

behavior('slack-wire/boot-overlap-order', 'at a boot users.conversations and users.channelSections.list are answered while client.userBoot is not; after it client.counts, the channel\'s opening and channels/info are all sent with none of them answered; users/info is sent only once the opening is answered, for the people it returned', async (t) => {
  const w = await world(t);
  // A first run leaves #general as the channel the next start opens.
  const first = await w.terminal();
  await connected(first);
  await first.stop();
  const before = w.slack.requests.length;
  const answered = (method) => of(w.slack.requests.slice(before), method).length;
  const author = w.workspace.history('general')[0].user;

  // Slack keeps four answers back, and the test lets them go one by one.
  const sent = [];
  const kept = Object.fromEntries(['client.userBoot', 'client.counts', 'conversations.view', 'edge:channels/info'].map((method) => [method, held()]));
  for (const [method, answer] of Object.entries(kept)) {
    await w.slack.adjust(method, async (standard) => {
      sent.push(method);
      await answer.back;
      // The opening returns one person: the newest message's author.
      return method === 'conversations.view' ? { ...standard, users: standard.users.filter((u) => u.id === author) } : standard;
    });
  }
  let named;
  await w.slack.adjust('edge:users/info', (standard, fields) => {
    named ??= fields.ids || Object.keys(fields.updated_ids || {});
    return standard;
  });
  try {
    await w.terminal();
    await w.slack.until(() => answered('users.conversations') && answered('users.channelSections.list'), 'users.conversations and users.channelSections.list, answered while client.userBoot is not');
    assert.deepEqual(sent, ['client.userBoot'], 'what follows client.userBoot is not sent before its answer');

    kept['client.userBoot'].letGo();
    await w.slack.until(() => ['client.counts', 'conversations.view', 'edge:channels/info'].every((method) => sent.includes(method)), 'client.counts, conversations.view and channels/info, all sent while none of them is answered', 8000);
    await stays(() => !named, 'no users/info while the channel\'s opening is unanswered', 1000);

    kept['conversations.view'].letGo();
    await w.slack.until(() => named, 'users/info, once the channel\'s opening is answered');
    assert.deepEqual(named, [author], 'for the one person the opening returned');
  } finally {
    for (const answer of Object.values(kept)) answer.letGo();
  }
});

// Slack's own section for starred conversations, as users.channelSections.list has it.
const STARS = { channel_section_id: 'L0STARS', name: 'Starred', type: 'stars', emoji: '', next_channel_section_id: 'L0CHANNELS', last_updated: 1700000000, is_redacted: false, channel_ids_page: { channel_ids: [], count: 0 } };

behavior('slack-wire/boot-starred-survives-a-slow-boot', 'a boot whose calls each answer inside 15 seconds and take 18 together ends with the conversations client.userBoot starred in the Starred section', async (t) => {
  const w = await world(t);
  const launch = w.workspace.channel('launch').id;
  await w.slack.adjust('client.userBoot', async (boot) => {
    await w.slack.late(9000);
    return { ...boot, starred: [launch] };
  });
  await w.slack.adjust('client.counts', async (counts) => {
    await w.slack.late(9000);
    return counts;
  });
  await w.slack.adjust('users.channelSections.list', (list) => ({ ...list, channel_sections: [STARS, ...list.channel_sections] }));
  const tui = await w.terminal();

  const inStarred = (screen) => {
    const lines = screen.split('\n');
    const [head, row, next] = ['▾ Starred', '# launch', '▾ Channels'].map((mark) => lines.findIndex((line) => line.includes(mark)));
    return head >= 0 && head < row && row < next;
  };
  await tui.until((s) => statusBar(s).includes('● Connected') && inStarred(s), '#launch under Starred, at the end of a boot of 18 s', 32_000);
});

behavior('slack-wire/cache-first-nothing-cached-keeps-the-overlay', 'a first run, with nothing in the cache, paints nothing from it and keeps the "Connecting to" overlay until Slack answers', async (t) => {
  const w = await world(t);
  const answer = held();
  await w.slack.adjust('auth.test', async (standard) => {
    await answer.back;
    return standard;
  });
  try {
    const tui = await w.terminal();
    await tui.until((s) => s.includes('Connecting to Kiosk'), 'the overlay "Connecting to Kiosk..."');
    await stays(async () => {
      const screen = await tui.screen();
      return screen.includes('Connecting to Kiosk') && !/cached · syncing/.test(statusBar(screen));
    }, 'the overlay "Connecting to Kiosk...", with nothing said to be from the cache', 2000);

    answer.letGo();
    const screen = await connected(tui);
    assert.match(screen, /# general/, 'the workspace, once Slack answers');
    assert.doesNotMatch(screen, /Connecting to/);
  } finally {
    answer.letGo();
  }
});

behavior('slack-wire/cache-first-gives-way-to-slack', 'a reader who moved to another channel while slk showed the cache stays on it when Slack answers; "cached · syncing" goes when the workspace connects, the pane says "Loading messages..." until that channel\'s messages arrive, and they are asked for once and shown', async (t) => {
  const w = await world(t);
  const launch = w.workspace.channel('launch').id;
  const [general, checklist] = ['general', 'launch'].map((name) => w.workspace.history(name)[0].text);
  const first = await w.terminal();
  await first.until((s) => s.includes(general) && statusBar(s).includes('● Connected'), '#general from Slack');
  await first.stop();
  const before = w.slack.requests.length;
  // A read of one message is the pin count's, not the conversation's.
  const asked = () => of(w.slack.requests.slice(before), 'conversations.history').filter((r) => r.fields.channel === launch && r.fields.limit !== '1').length;

  const answer = held();
  const messages = held();
  await w.slack.adjust('auth.test', async (standard) => {
    await answer.back;
    return standard;
  });
  await w.slack.adjust('conversations.history', async (standard, fields) => {
    if (fields.channel === launch && fields.limit !== '1') await messages.back;
    return standard;
  });
  try {
    const second = await w.terminal();
    await second.until((s) => s.includes(general) && /cached · syncing/.test(statusBar(s)), 'the cached #general');
    // The reader moves on before Slack has answered anything.
    await openChannel(second, 'launch');
    await second.until((s) => statusBar(s).includes('#launch'), '#launch in front, while slk shows the cache');

    answer.letGo();
    await second.until((s) => statusBar(s).includes('● Connected') && !/cached · syncing/.test(statusBar(s)), '"Connected" with "cached · syncing" gone, once Slack answers');
    await stays(async () => {
      const screen = await second.screen();
      return statusBar(screen).includes('#launch') && !/cached · syncing/.test(statusBar(screen)) && screen.includes('Loading messages...');
    }, '#launch still in front once Slack has answered, saying "Loading messages..." with no "cached · syncing" while its messages are kept back', 1500);

    messages.letGo();
    const live = await second.until((s) => s.includes(checklist) && !/cached · syncing/.test(statusBar(s)), '#launch\'s messages from Slack');
    assert.match(statusBar(live), /#launch/, 'the reader is still on #launch');
    await stays(() => asked() === 1, 'one request for #launch\'s messages', 1000);
  } finally {
    answer.letGo();
    messages.letGo();
  }
});

behavior('slack-wire/boot-opened-channel-not-fetched-twice', 'a start that opens the channel the reader was last on with conversations.view shows what that answer carried, keeps it in the cache as Slack sent it and stamps the channel as synced; the one conversations.history slk then sends for that channel is of one message, for the pin count', async (t) => {
  const w = await world(t);
  const general = w.workspace.channel('general').id;
  const newest = w.workspace.history('general')[0].text;
  const first = await w.terminal();
  await first.until((s) => s.includes(newest) && statusBar(s).includes('● Connected'), '#general from Slack');
  await first.stop();
  // Said while no slk ran: the boot's opening of #general is what brings it.
  const said = await w.workspace.post('general', { from: 'ben', text: 'The van is back at four.' });
  const before = w.slack.requests.length;
  const since = (method) => of(w.slack.requests.slice(before), method).filter((r) => r.fields.channel === general);

  const second = await w.terminal();
  await second.until((s) => s.includes('The van is back at four.') && statusBar(s).includes('● Connected'), 'the message said while slk was down, from the boot\'s opening of #general');
  assert.equal(since('conversations.view').length, 1, 'the boot opened #general with one conversations.view');
  await w.slack.until(() => since('conversations.history').length >= 1, 'the pin count\'s read of #general');
  await stays(() => since('conversations.history').length === 1, 'one conversations.history for the channel the boot opened', 2000);
  assert.deepEqual(since('conversations.history').map((r) => r.fields.limit), ['1'], 'of one message: the pin count\'s read, not a second read of the messages');

  const rows = await w.cache(`select raw_json from messages where channel_id = '${general}' and ts = '${said.ts}'`);
  assert.equal(rows.length && JSON.parse(rows[0].raw_json).text, 'The van is back at four.', 'the message is in the cache as Slack sent it');
  const stamped = await w.cache(`select synced_at from channels where id = '${general}'`);
  assert.ok(stamped[0]?.synced_at > 0, 'and #general is stamped as synced');
});

behavior.todo('slack-wire/token-file-never-half-written', 'a slk that reads a workspace\'s token file while another rewrites it gets the whole old file or the whole new one, and the file\'s mode is 0600', 'a world\'s only write of the token file is the sign-in (slk --add-workspace), and shared-cache/token-file-is-whole-or-old-never-partial holds this entry\'s whole claim through it: a test here would repeat that one');
