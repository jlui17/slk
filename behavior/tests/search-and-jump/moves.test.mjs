// search-and-jump: the moves the page asks of a slk that runs in a
// terminal, driven by its keys and read by its screen; the page's
// requests are made by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { asks, BUSY, busyInTurn, esc, held, inTerminal, jumpFed, mode, notInDock, ownNewest, shows, threadParent, withDock } from './byhand.mjs';

// A link to a message, as Slack writes it.
const linkTo = (w, channel, message) => `https://${w.workspace.team.domain}.slack.com/archives/${channel.id}/p${message.ts.replace('.', '')}`;
// What slk asked Slack that reads or joins a conversation.
const reads = (w) => w.slack.requests.filter((q) => /^conversations\.(history|replies|join|info|mark)$/.test(q.method)).length;

behavior('search-and-jump/busy-terminal-refuses-every-move', 'while the terminal is writing a message, editing one, uploading a file, or has a prompt or picker open, a jump, open-search-result, walk-unread, walk-mentions, walk-history, open-slack-link, toggle-activity, jump-to-mark, back-jump, open-mentioned-channel or pins-open for a row opened here is refused with the sentence for that state; slk shows what it showed, no request reaches Slack, and the terminal is as it was', async (t) => {
  const data = withDock();
  data.channels[0].messages.push({ from: 'ben', text: 'The plans are in <#C0LAUNCH|launch>.' });
  const s = await inTerminal(t, { workspace: ownNewest(data) }, async (w) => {
    await notInDock(w);
  });
  const { w, r, general, launch } = s;
  const parent = threadParent(w);
  const mention = w.workspace.history('general').find((m) => m.text.includes('The plans are in'));
  const inLaunch = w.workspace.history('launch')[0];

  // With the terminal free: a mark and a place to go back to, a pin, a
  // channel Jump found, and a conversation with a mention unread.
  await jumpFed(r);
  assert.equal((await r.settled(await r.act({ type: 'set-channel-mark', channel: launch.id, letter: 'b' }))).state, 'done', 'a mark is set on #launch');
  assert.equal((await r.settled(await r.act({ type: 'jump-to-mark', letter: 'b', from: { team: w.workspace.team.id, channel: '', thread: '', message: '' } }))).state, 'done', 'a jump to the mark is taken while the terminal is free');
  await until(async () => (await shows(r)) === launch.id, 'slk on #launch, by the mark');
  await r.act({ type: 'open-conversation', channel: general.id });
  await until(async () => (await shows(r)) === general.id, 'slk on #general again');
  await w.slack.answer('pins.list', (f) => (f.channel === general.id ? { ok: true, items: [{ type: 'message', created: 1700000000, channel: general.id, message: { ...parent, permalink: linkTo(w, general, parent) } }] } : undefined));
  await r.settled(await r.act({ type: 'pins-list', channel: general.id }));
  await until(async () => (await r.part('pins')).includes(`data-key="${parent.ts}"`), 'the pinned message in the page\'s pins');
  await w.workspace.post('launch', { from: 'ben', text: '<@U0ANA> the banner is up.' });
  await until(async () => /data-id="C0LAUNCH"[^>]*>.*?aria-label="[^"]*"/.test(await r.part('list')), 'a mark of what is unread on #launch\'s row');

  const from = { team: w.workspace.team.id, channel: '', thread: '', message: '' };
  const moves = {
    jump: { type: 'jump', channel: launch.id },
    'open-search-result': { type: 'open-search-result', channel: launch.id, message: inLaunch.ts, name: 'launch' },
    'walk-unread': { type: 'walk-unread', step: 1 },
    'walk-mentions': { type: 'walk-mentions', step: -1 },
    'walk-history': { type: 'walk-history', step: -1 },
    'open-slack-link': { type: 'open-slack-link', url: linkTo(w, launch, inLaunch) },
    'toggle-activity': { type: 'toggle-activity' },
    'jump-to-mark': { type: 'jump-to-mark', letter: 'b', from },
    'back-jump': { type: 'back-jump', from },
    'open-mentioned-channel': { type: 'open-mentioned-channel', channel: general.id, message: mention.ts, mentioned: launch.id },
    'pins-open': { type: 'pins-open', channel: general.id, list: 'pins', index: 0, key: parent.ts, in: '' },
  };
  await busyInTurn(t, s, async (state) => {
    await w.slack.sync();
    const before = reads(w);
    for (const [name, fields] of Object.entries(moves)) assert.equal(await r.refused(fields, `the ${name} while the terminal is ${state}`), BUSY[state], `${state}: the page's ${name} is refused in that state's words`);
    await w.slack.sync();
    assert.equal(reads(w), before, `${state}: no request to read or join a conversation reached Slack`);
  });

  // With the terminal free again, a move is taken.
  await r.act(moves.jump);
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch once the terminal is free');
});

behavior('search-and-jump/a-join-that-lands-on-a-busy-terminal-does-not-switch', 'when Slack answers a join the page asked for (from Jump, or from a channel mention\'s Join) after the reader started writing in the terminal, the join stands and the channel is in the list, but slk does not switch to it; the terminal\'s text stays in its box; the outcome is done with "Joined #<name>. slk did not open it because you are busy in the terminal."', async (t) => {
  const data = withDock();
  data.channels[0].messages.push({ from: 'ben', text: 'The stairs are in <#C0ROOF|roof-deck>.' });
  const s = await inTerminal(t, { workspace: data }, notInDock);
  const { w, tui, r, general, extra: dock } = s;
  const mention = w.workspace.history('general')[0];
  await jumpFed(r);
  assert.ok((await asks(r, '/jump?q=dock', {})).body.includes('C0DOCK'), 'Jump found #loading-dock at Slack');
  await until(async () => (await r.part('channel')).includes('data-channel="C0ROOF"'), 'the mention of #roof-deck on the page');

  // landsBusy asks for the join, has the reader write in the terminal
  // before Slack answers it, and answers the outcome.
  const landsBusy = async (fields, channel, words) => {
    dock.held = held(t);
    const asked = dock.asked.length;
    const id = await r.act(fields);
    await r.pending(id, `the outcome of the ${fields.type} while Slack has not answered the join`);
    await until(() => dock.asked.length === asked + 1, 'slk asking Slack for the join');
    await tui.keys('i');
    await tui.type(words);
    const writing = await tui.until((screen) => mode(screen) === 'INSERT' && screen.includes(words), 'a message being written in the terminal');
    dock.held.letGo();
    const landed = await r.settled(id, `the outcome of the ${fields.type} once Slack answered`);
    await until(async () => (await r.part('list')).includes(`data-id="${channel}"`), 'the joined channel in the list');
    await stays(async () => (await shows(r)) === general.id, 'slk showing #general', 1000);
    const after = await tui.screen();
    assert.ok(mode(after) === 'INSERT' && after.includes(words), `the terminal keeps its text and its mode after the ${fields.type}`);
    assert.equal(after.split('\n')[1], writing.split('\n')[1], 'and its conversation');
    await esc(tui);
    return landed;
  };

  const jump = await landsBusy({ type: 'jump', channel: 'C0DOCK' }, 'C0DOCK', 'half a thought');
  assert.deepEqual([jump.state, jump.reason], ['done', 'Joined #loading-dock. slk did not open it because you are busy in the terminal.'], 'a join from Jump that landed on a busy terminal is done, saying slk did not open the channel');
  const join = await landsBusy({ type: 'open-mentioned-channel', channel: general.id, message: mention.ts, mentioned: 'C0ROOF', join: true, name: '' }, 'C0ROOF', ' and more');
  assert.deepEqual([join.state, join.reason], ['done', 'Joined #roof-deck. slk did not open it because you are busy in the terminal.'], 'a join from a mention that landed on a busy terminal is done, saying slk did not open the channel');
  await w.slack.sync();
  assert.deepEqual(w.slack.sent('conversations.join').map((q) => q.fields.channel), ['C0DOCK', 'C0ROOF'], 'both joins stand: Slack was asked for each once');
});

behavior('search-and-jump/mark-jump-switches-in-the-step-that-checked-the-terminal', 'a jump to a mark in another conversation has moved slk there by the commit that says the jump is done: text typed in the terminal straight after is typed in the conversation the jump went to, and no switch of conversation arrives after it', async (t) => {
  const { w, tui, r, general, launch } = await inTerminal(t);
  assert.equal((await r.settled(await r.act({ type: 'set-channel-mark', channel: launch.id, letter: 'b' }))).state, 'done', 'a mark is set on #launch');
  const since = (await r.snapshot()).version;
  const id = await r.act({ type: 'jump-to-mark', letter: 'b', from: { team: w.workspace.team.id, channel: '', thread: '', message: '' } });
  assert.equal((await r.settled(id)).state, 'done', 'the jump is done');
  // The page's commits since the jump was asked, in order: where slk is
  // when the one that says "done" arrives.
  const { commits } = JSON.parse((await r.get(`/commits?since=${since}`)).body);
  let showing = general.id;
  let doneAt = '';
  for (const c of commits) {
    showing = c.parts?.['channel-box']?.match(/data-thread="([^"/]*)\//)?.[1] ?? showing;
    if (!doneAt && new RegExp(`data-id="${id}" data-state="done"`).test(c.parts?.outcomes || '')) doneAt = showing;
  }
  assert.equal(doneAt, launch.id, 'slk is on the marked conversation in the commit that says the jump is done');

  await tui.keys('i');
  await tui.type('typed after the jump');
  const typed = await tui.until((screen) => mode(screen) === 'INSERT' && screen.includes('typed after the jump'), 'the text typed in the terminal');
  assert.ok(typed.split('\n')[1].includes('# launch'), `the text is typed in #launch: ${typed.split('\n')[1]}`);
  await stays(async () => (await shows(r)) === launch.id, 'slk showing #launch', 1000);
  await until(async () => (await r.part('channel-box')).includes('typed after the jump'), '#launch\'s box on the page holding what was typed');
});
