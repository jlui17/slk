// The pinned threads' rows in the cache, 1.2 and 1.3 of the catalogue,
// written by `slk gui` as the page asks it to: the page's own requests,
// made by hand. What the page then draws is the pinned sidebar's area.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk, world } from '../../harness/world.mjs';
import { connected, sql } from './seat.mjs';

// page starts `slk gui` and answers act(type, fields): one action as
// the page sends it, naming the place slk is at.
async function page(w) {
  const app = await w.gui();
  const headers = await app.pageHeaders();
  const place = async () => JSON.parse((await app.http({ path: '/commits', headers })).body).commits.at(-1).place;
  let sent = 0;
  return async (type, fields) => {
    const body = JSON.stringify({ type, id: `by-hand-${++sent}`, place: await place(), team: w.workspace.team.id, ...fields });
    const res = await app.http({ method: 'POST', path: '/action', headers: { ...headers, 'Content-Type': 'application/json' }, body });
    assert.equal(res.status, 202, `slk takes the page's ${type}: ${res.body}`);
  };
}

// asked sends an action that may be sent twice (a second one changes
// nothing), once a second, until done() says slk did it: slk refuses an
// action on a thread it does not show yet, which is so for a moment
// after it starts.
async function asked(act, type, fields, done, what) {
  let sent = 0;
  await until(async () => {
    if (await done()) return true;
    if (Date.now() - sent >= 1000) {
      sent = Date.now();
      await act(type, fields);
    }
    return false;
  }, what);
}

// The thread of #general, by its root.
const generalThread = (w) => ({ channel: w.workspace.channel('general').id, thread: w.workspace.history('general').find((m) => m.reply_count).ts });

// Of the entry's writes, these have no test here: a title the model
// gives, a session's record and state, and a prune (each needs a model
// or a session that runs for longer than a test waits), and a write of
// a binary from before pinned threads (a run has one build of slk).
behavior('shared-cache/pinned-threads-version-moves-with-each-change-and-only-then', 'each write of the pinned threads by a slk of this build (a pin, a typed title, a move, a group, an unpin, a session option chosen, changed or not, and `:agent` on a thread that is not pinned) moves agent_thread_marks_version up by exactly one, in the same commit as the write, so a read that gets the new number gets the write; a title saved as it is stored and an unpin of a thread that is not pinned leave the number', async (t) => {
  // The kiosk with an agent in #general's thread, which `:agent` asks
  // for, and a claude host, which a session's options ask for.
  const workspace = kiosk();
  workspace.users.push({ id: 'U0CLAUDE', name: 'claude', real_name: 'Claude', slack: { is_bot: true } });
  workspace.channels[0].messages[1].replies.push({ from: 'claude', text: 'I have the delivery note.' });
  const w = await world(t, { workspace, claude: true });
  const act = await page(w);
  const thread = generalThread(w);
  // One read of the number and of everything the writes below change:
  // what a slk that reads the number also reads.
  const read = async () => (await w.cache(`select v.version,
    (select count(*) from agent_thread_marks) as pins,
    coalesce((select typed_title from agent_thread_marks), '') as title,
    coalesce((select settled_at from agent_thread_marks), 0) as settled,
    coalesce((select thread_group from agent_thread_marks), 0) as thread_group,
    (select count(*) from pinned_thread_groups) as groups,
    coalesce((select effort from pinned_thread_session_options), '') as effort,
    coalesce((select model from pinned_thread_session_options), '') as model
    from agent_thread_marks_version v`))[0];
  // moved waits for the number to leave what it was, and answers the
  // read that saw it leave.
  const moved = (from, what) => until(async () => {
    const now = await read();
    return now.version !== from && now;
  }, what);
  assert.deepEqual(await read(), { version: 0, pins: 0, title: '', settled: 0, thread_group: 0, groups: 0, effort: '', model: '' });

  await asked(act, 'pin-thread-in-place', thread, async () => (await read()).version !== 0, 'the version moved by the pin');
  let now = await read();
  assert.equal(now.version, 1, 'a pin moves the version up by exactly one');
  assert.equal(now.pins, 1, 'the read that gets the new version gets the pin');

  await act('rename-thread', { ...thread, title: 'Delivery' });
  now = await moved(1, 'the version moved by the typed title');
  assert.deepEqual([now.version, now.title], [2, 'Delivery'], 'a typed title moves the version up by exactly one, and the read that gets it gets the title');

  // The title it has, saved again; then a move, to see the number
  // after both.
  await act('rename-thread', { ...thread, title: 'Delivery' });
  await act('settle-thread', thread);
  now = await moved(2, 'the version moved by the move to Done');
  assert.ok(now.version === 3 && now.settled > 0, `a title saved as it is stored leaves the version, and the move after it moves it by exactly one: version ${now.version}, settled_at ${now.settled}`);

  await act('new-thread-group', { ...thread, name: 'Site' });
  now = await moved(3, 'the version moved by the group');
  assert.ok(now.version === 4 && now.groups === 1 && now.thread_group > 0, `a group made for the thread moves the version up by exactly one, and the read that gets it gets the group: ${JSON.stringify(now)}`);

  await act('unpin-thread', thread);
  now = await moved(4, 'the version moved by the unpin');
  assert.deepEqual([now.version, now.pins], [5, 0], 'an unpin moves the version up by exactly one, and the read that gets it gets no pin');

  // An unpin of the thread that is not pinned now; then a pin, to see
  // the number after both.
  await act('unpin-thread', thread);
  await act('pin-thread-in-place', thread);
  now = await moved(5, 'the version moved by the second pin');
  assert.deepEqual([now.version, now.pins], [6, 1], 'an unpin of a thread that is not pinned leaves the version, and the pin after it moves it by exactly one');

  // A session's option. slk takes a choice once it has read the
  // thread's options, so the first choice is asked until it is in the
  // cache; the two after it are each sent once. A choice names the panel
  // it was made in: a thread that never had a session has one, the new
  // session's.
  await act('read-session-options', thread);
  await asked(act, 'set-session-option', { ...thread, option: 'effort', value: 'high', for: 'new' }, async () => (await read()).effort === 'high', 'a session option\'s first choice in the cache');
  now = await read();
  assert.ok(now.version > 6, 'the first choice of a session option moves the version');
  await stays(async () => (await read()).version === now.version, 'the version, with nothing written', 1500);
  let from = now.version;
  await act('set-session-option', { ...thread, option: 'effort', value: 'high', for: 'new' });
  now = await moved(from, 'the version moved by a session option chosen as it is');
  assert.deepEqual([now.version, now.effort], [from + 1, 'high'], 'a session option chosen as it is stored moves the version up by exactly one');
  await act('set-session-option', { ...thread, option: 'model', value: 'opus', for: 'new' });
  now = await moved(from + 1, 'the version moved by another session option');
  assert.deepEqual([now.version, now.model, now.effort], [from + 2, 'opus', 'high'], 'another session option chosen moves the version up by exactly one, and the read that gets it gets the choice');

  // `:agent`, typed in a terminal's slk with the thread open, once the
  // thread is unpinned again.
  from = now.version;
  await act('unpin-thread', thread);
  now = await moved(from, 'the version moved by the unpin before :agent');
  assert.deepEqual([now.version, now.pins], [from + 1, 0]);
  await w.herdr();
  const tui = await w.terminal();
  await connected(tui);
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('› Thread') && s.includes('I have the delivery note.'), 'the thread open in the terminal, with the agent\'s reply');
  await tui.keys(':');
  await tui.type('agent');
  await tui.keys('Enter');
  now = await moved(from + 1, 'the version moved by :agent').catch(async (err) => {
    throw new Error(`${err.message}\nThe terminal:\n${await tui.screen()}`);
  });
  assert.deepEqual([now.version, now.pins], [from + 2, 1], '`:agent` on a thread that is not pinned moves the version up by exactly one, and the read that gets it gets the pin');
});

behavior.todo('shared-cache/pinned-write-waits-for-another-slks-write', 'a pin made while another slk holds the cache\'s write lock for a write of its own waits for that slk\'s commit instead of failing at once: after the commit both writes are in the cache', 'slk loses a pin made while another slk holds the cache\'s write lock in about half the runs: the pin is answered done and shown as pinned, and after the other slk\'s commit the cache holds no row for it (the test that showed it is in this file\'s history at 3a9a6ae0)');

behavior('shared-cache/rows-of-a-thread-with-no-slack-thread-sit-apart', 'when this build writes a title and a group of a thread with no Slack thread in workspace T, the thread\'s row in agent_thread_marks stays under workspace_id t3:T with an empty channel_id and its id as thread_ts, no row with an empty channel is under T or under an empty workspace, and its group\'s row in pinned_thread_groups is under T', async (t) => {
  const w = await world(t);
  const team = w.workspace.team.id;
  const id = 't-floorplan001';
  // Nothing of this build makes such a thread yet (docs/fork.md, "A
  // thread with no Slack thread"), so it is given as the store keeps
  // one, in a cache a start has made, before the slk that writes it
  // starts: that slk reads it with its pinned threads.
  assert.equal((await w.slk(['herdr', 'pane', 'states'])).code, 0);
  const given = await sql(w, `INSERT INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at, pinned_at, first_prompt) VALUES ('t3:${team}', '', '${id}', 1700000500, 1700000500, 'Draft the floor plan');
UPDATE agent_thread_marks_version SET version = version + 1;`);
  assert.equal(given.code, 0, given.stderr);
  const act = await page(w);
  const rows = () => w.cache(`select workspace_id, channel_id, thread_ts, typed_title, thread_group from agent_thread_marks where thread_ts = '${id}'`);
  const target = { channel: '', thread: id };

  await asked(act, 'rename-thread', { ...target, title: 'Floor plan' }, async () => (await rows()).some((row) => row.workspace_id === `t3:${team}` && row.typed_title === 'Floor plan'), `the typed title in the thread's row under t3:${team}`).catch(async (err) => {
    // What the cache held when the title did not come.
    throw new Error(`${err.message}\nthe thread's rows: ${JSON.stringify(await rows())}\nthe pins' version: ${JSON.stringify(await w.cache('select version from agent_thread_marks_version'))}`);
  });
  await act('new-thread-group', { ...target, name: 'Plans' });
  await until(async () => (await rows()).some((row) => row.workspace_id === `t3:${team}` && row.thread_group > 0), `the group in the thread's row under t3:${team}`);

  const [row, ...others] = await rows();
  assert.deepEqual([others.length, row.workspace_id, row.channel_id, row.thread_ts, row.typed_title], [0, `t3:${team}`, '', id, 'Floor plan'], `the thread has one row, under t3:${team} with an empty channel_id and its id as thread_ts`);
  assert.deepEqual(await w.cache('select workspace_id, thread_ts from agent_thread_marks where channel_id = \'\' and workspace_id not like \'t3:%\''), [], `no row with an empty channel is under ${team} or under an empty workspace`);
  assert.deepEqual(await w.cache(`select workspace_id, name from pinned_thread_groups where id = ${row.thread_group}`), [{ workspace_id: team, name: 'Plans' }], `the group's row is under ${team}, since a group holds both kinds`);
});
