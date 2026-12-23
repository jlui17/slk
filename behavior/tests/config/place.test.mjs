import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { configFile, connected, inPane, knowsHelper, rows, widest } from './slk.mjs';
import { LONG, WORD, agentThread, office, permalink } from './workspace.mjs';

// The channel in front is named on the screen's second line.
const inFront = (screen, channel) => screen.split('\n')[1].includes(`# ${channel}`);
const threadOpen = (screen) => screen.includes('› Thread');

behavior('config/restore-disabled-saves-and-restores-nothing', 'with [restore] disabled = true slk writes and changes no row of pane_state, and the row an earlier run left stays as it was; each start opens the conversation visited last with no thread open, and not the place the row names; a message link on the command line still opens; and in a herdr pane the resume command left with herdr still carries the open thread\'s link', async (t) => {
  const w = await world(t, { workspace: office() });
  const herdr = await inPane(w);
  const thread = agentThread(w).ts;

  // An earlier run, with the key not set, leaves a row: #general with
  // the agent's thread open.
  const earlier = await w.terminal();
  await connected(earlier);
  await knowsHelper(w);
  await earlier.keys('Enter');
  await earlier.until((s) => threadOpen(s) && s.includes('Drafting the delivery note now.'), 'the agent\'s thread, in the earlier run');
  await until(async () => (await w.cache('select thread_ts from pane_state')).some((row) => row.thread_ts === thread), 'the earlier run\'s row in pane_state, which names the thread');
  await earlier.stop();
  const row = await w.cache('select * from pane_state');
  assert.equal(row.length, 1);

  // The key set: the start opens #general, visited last, with no thread.
  await w.write(configFile(w), '[restore]\ndisabled = true\n');
  const tui = await w.terminal();
  await connected(tui);
  await tui.until((s) => inFront(s, 'general') && s.includes('please draft the delivery note'), '#general, the conversation visited last');
  await stays(async () => !threadOpen(await tui.screen()), 'no thread open after a start with [restore] disabled = true', 1500);

  // The reader opens the thread: herdr is still left a resume command
  // that carries its link, and the row is not touched.
  const before = herdr.requests.length;
  await tui.keys('Enter');
  await tui.until((s) => threadOpen(s) && s.includes('Drafting the delivery note now.'), 'the agent\'s thread');
  const resumes = () => herdr.requests.slice(before).map((r) => r.params?.resume_argv?.at(-1)).filter((last) => last?.includes('thread_ts='));
  await herdr.until(() => resumes().length > 0, 'a resume command left with herdr that carries a thread\'s link');
  assert.ok(resumes().at(-1).startsWith(`https://kiosk-behavior.slack.com/archives/C0GENERAL/p${thread.replace('.', '')}`), `the resume command carries the open thread's link, got ${resumes().at(-1)}`);
  await tui.keys('q');
  await tui.until((s) => !threadOpen(s), 'the thread closed');
  await tui.stop();
  assert.deepEqual(await w.cache('select * from pane_state'), row, 'the earlier run\'s row is as it was after a run that opened and closed a thread');

  // A message link on the command line still opens: #launch.
  const linked = await w.terminal({ args: [permalink(w, 'launch')] });
  await connected(linked);
  await linked.until((s) => inFront(s, 'launch') && s.includes('Launch checklist is ready for review.'), 'the linked message of #launch');
  await linked.stop();

  // The next start opens #launch, visited last, and not #general, which
  // the row names; the row is still as it was.
  const last = await w.terminal();
  await connected(last);
  await last.until((s) => inFront(s, 'launch') && s.includes('Launch checklist is ready for review.'), '#launch, the conversation visited last, and not the row\'s #general');
  await last.stop();
  assert.deepEqual(await w.cache('select * from pane_state'), row, 'the earlier run\'s row is as it was after every run');
});

behavior('config/message-width-caps-the-text-column', 'in a pane with more room than the cap, no row of a long message\'s text is wider than 120 cells when [appearance] message_width is not set, than the number when it is 20 or more, and than 20 when it is 1 to 19; with 0 or a negative number the text uses all the pane leaves', async (t) => {
  const w = await world(t);
  await w.workspace.post('general', { from: 'ben', text: LONG });
  // drawn starts slk in a terminal 250 cells wide and answers the screen
  // with the long message's rows on it.
  const drawn = async (set) => {
    if (set !== undefined) await w.write(configFile(w), `[appearance]\nmessage_width = ${set}\n`);
    const tui = await w.terminal({ cols: 250 });
    await connected(tui);
    const screen = await tui.until((s) => rows(s).length > 1, 'rows of the long message');
    await tui.stop();
    return screen;
  };

  // A cap: the widest row is as wide as the cap, or less than a word
  // short of it.
  for (const [set, cap] of [[undefined, 120], [60, 60], [7, 20]]) {
    const got = widest(await drawn(set));
    assert.ok(got <= cap && got > cap - WORD, `with message_width ${set === undefined ? 'not set' : set}, the widest row of text is ${cap} cells or less than a word short of it, got ${got}`);
  }

  // No cap: the rows run to the pane's right border, less than a word
  // and the pane's own margin short of it.
  for (const set of [0, -5]) {
    const full = rows(await drawn(set)).slice(0, -1);
    assert.ok(full.length > 0 && full.every((row) => row.width > 120 && row.left < WORD + 5), `with message_width ${set}, the text uses all the pane leaves, got rows ${JSON.stringify(full)}`);
  }
});
