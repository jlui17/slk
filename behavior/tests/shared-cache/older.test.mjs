// 1.1 and 1.2 of the catalogue: a cache an older slk made, and an older
// slk beside this one on the same cache.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { kiosk, world } from '../../harness/world.mjs';
import { cacheFile, sql } from './seat.mjs';
import { OLDER_SCHEMA } from './older-schema.mjs';

const PINNED_TABLES = ['agent_thread_marks', 'agent_thread_marks_version', 'pinned_thread_groups', 'pinned_thread_sessions', 'pinned_thread_session_options'];

// What the older slk left in its cache for five threads of the
// workspace, each { channel, ts, text }: pinned threads in every kind
// of state, a group, a session's record and items, options, and one
// mark a binary from before pinned threads made (marked_at alone).
const olderRows = ([one, two, three, four, five]) => {
  const mark = (thread, columns) => {
    const row = { workspace_id: 'T0KIOSK', channel_id: thread.channel, thread_ts: thread.ts, marked_at: 1700000500, pinned_at: 1700000500, ...columns };
    return `INSERT INTO agent_thread_marks (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map((v) => (typeof v === 'string' ? `'${v}'` : v)).join(', ')});`;
  };
  const key = `'T0KIOSK', '${one.channel}', '${one.ts}'`;
  return [
    'INSERT INTO pinned_thread_groups (id, workspace_id, name, icon, created_at) VALUES (1, \'T0KIOSK\', \'Site\', \'pin\', 1700000100), (2, \'T0KIOSK\', \'Plans\', \'\', 1700000200);',
    mark(one, { settled_at: 1700000900, auto_title: 'Kiosk delivery', typed_title: 'Delivery', title_asked_at: 1700000600, thread_group: 1 }),
    mark(two, { settled_at: 1700000910, auto_settled: 1, unsettled_at: 1700000950, verdict_key: '1700000940.000100', verdict_state: 'waiting', auto_title: 'Floor plan', title_failures: 2, verdict_asked_key: '1700000940.000100', verdict_asked_at: 1700000945, thread_group: 1 }),
    mark(three, { snooze_until: 1900000000, until_woken: 1, thread_group: 2 }),
    mark(four, { woke_at: 1700000990 }),
    mark(five, { marked_at: 1700000400, pinned_at: 0 }),
    'UPDATE agent_thread_marks_version SET version = 41;',
    `INSERT INTO pinned_thread_sessions (workspace_id, channel_id, thread_ts, session_id, folder, worktree, model, effort, permission_mode, chrome, started_at, state, state_at, ended_why, items_json, items_run, items_n) VALUES (${key}, 'session-1', '/work/kiosk', '', 'opus', 'high', 'auto', 'off', 1700000700, 'ended', 1700000800, 'done', '[{"type":"text","text":"Signed for."}]', 'run-1', 1);`,
    `INSERT INTO pinned_thread_session_options (workspace_id, channel_id, thread_ts, model, effort, permission_mode, where_to_run, chrome) VALUES (${key}, 'opus', 'high', 'auto', 'worktree', 'on');`,
    // What else only slk holds: an ask marked done in the Inbox, a mark
    // of its own, a pane's place and tab label, a visit and an emoji used.
    `INSERT INTO inbox_done (workspace_id, channel_id, thread_ts, ask_ts, done_at) VALUES (${key}, '1700000001.000200', 1700000650);`,
    `INSERT INTO marks (workspace_id, letter, channel_id, message_ts, thread_ts, channel_name, channel_type, author_name, excerpt) VALUES ('T0KIOSK', 'A', '${one.channel}', '${one.ts}', '', 'general', 'channel', 'ben', 'The kiosk screens');`,
    `INSERT INTO pane_state (pane_key, workspace_id, channel_id, thread_ts, updated_at) VALUES ('w_1:p_1', ${key}, 1700000660);`,
    'INSERT INTO herdr_pane_ids (pane_key, current_pane_id, updated_at) VALUES (\'w_1:p_1\', \'p_7\', 1700000661);',
    'INSERT INTO herdr_tab_labels (pane_key, label, updated_at) VALUES (\'w_1:p_1\', \'Delivery\', 1700000662);',
    `INSERT INTO channel_visits (workspace_id, channel_id, last_visited) VALUES ('T0KIOSK', '${one.channel}', 1700000663);`,
    'INSERT INTO frecent_emoji (emoji, use_count, last_used) VALUES (\'tada\', 3, 1700000664);',
    // And what Slack gave it: the workspace, a channel, a person and a
    // message.
    'INSERT INTO workspaces (id, name, domain) VALUES (\'T0KIOSK\', \'Kiosk\', \'kiosk\');',
    `INSERT INTO channels (id, workspace_id, name, last_read_ts, synced_at) VALUES ('${one.channel}', 'T0KIOSK', 'general', '${one.ts}', 1700000670);`,
    'INSERT INTO users (id, workspace_id, name, display_name, version) VALUES (\'U0BEN\', \'T0KIOSK\', \'ben\', \'Ben\', 1700000000);',
    `INSERT INTO messages (ts, channel_id, workspace_id, user_id, text, raw_json, created_at) VALUES ('${one.ts}', '${one.channel}', 'T0KIOSK', 'U0BEN', '${one.text}', '{"text":"${one.text}"}', 1700000671);`,
  ].join('\n');
};

// The tables of that cache that hold a row: the five of the pinned
// threads, and the others above.
const OTHER_TABLES_WITH_ROWS = ['inbox_done', 'marks', 'pane_state', 'herdr_pane_ids', 'herdr_tab_labels', 'channel_visits', 'frecent_emoji', 'workspaces', 'channels', 'users', 'messages'];

// pinnedList answers a reader of the pinned list of a running slk gui,
// as the page shows it: the text of the part, with no browser. slk
// feeds the page's parts only while a page holds its event stream open,
// and a request by app.http ends with its answer, so the stream is held
// by curl in slk's own container until slk gui ends.
async function pinnedList(w, app) {
  const headers = await app.pageHeaders();
  const asPage = [`Host: ${new URL(headers.Origin).host}`, `Cookie: ${headers.Cookie}`, 'Sec-Fetch-Site: same-origin', `Origin: ${headers.Origin}`];
  await w.exec(['curl', '-sN', ...asPage.flatMap((h) => ['-H', h]), '-o', '/dev/null', `http://127.0.0.1:${app.port}/events`], { detach: true });
  return async () => (await app.http({ path: '/part/pinned', headers })).body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

behavior('shared-cache/cache-from-the-older-build-gains-one-column-and-loses-nothing', 'this build starts on a cache with the schema the older slk makes, holding pinned threads in every kind of state, a group, a session\'s record and items, options, a mark from before pinned threads, and a row in each other table slk keeps: every table, every column and every row of the file is as it was, this build adds eleven columns and no other (first_prompt and place_at to agent_thread_marks, place_at to pinned_thread_groups, fast to pinned_thread_session_options, and to pinned_thread_sessions fast, question, continued_at, continue_open, halt_why, ended_by and end_written_for), each empty in every row but ended_by, which says "unwritten", and this build lists the pinned threads the older slk listed', async (t) => {
  // The kiosk, with a fifth message to pin.
  const workspace = kiosk();
  workspace.channels[1].messages.push({ from: 'ben', text: 'The banner goes up at noon.' });
  const w = await world(t, { workspace });
  const threads = ['general', 'launch'].flatMap((name) => [...w.workspace.history(name)].reverse().map((m) => ({ channel: w.workspace.channel(name).id, ts: m.ts, text: m.text })));
  assert.equal(threads.length, 5);
  await w.exec(['mkdir', '-p', w.paths.data]);
  const made = await sql(w, `${OLDER_SCHEMA}\n${olderRows(threads)}\n`);
  assert.equal(made.code, 0, made.stderr);
  const query = async (text) => JSON.parse((await w.exec(['sqlite3', '-readonly', '-json', cacheFile(w), text])).stdout || '[]');
  // Every table of the file: its columns, and its rows with each value
  // as SQL writes it (a text in quotes, a number bare).
  const read = async () => {
    const tables = {};
    for (const { tbl, ...column } of await query('select m.name as tbl, p.name, p.type, p."notnull", p.dflt_value, p.pk from sqlite_master m, pragma_table_info(m.name) p where m.type = \'table\' order by m.name, p.cid')) (tables[tbl] ||= { columns: [], rows: [] }).columns.push(column);
    const rowsOf = Object.entries(tables).map(([name, { columns }]) => `select '${name}' as tbl, json_group_array(json_array(${columns.map((column) => `quote(${column.name})`).join(', ')})) as found from ${name}`);
    for (const { tbl, found } of await query(rowsOf.join(' union all '))) tables[tbl].rows = JSON.parse(found).map((values) => Object.fromEntries(values.map((value, i) => [tables[tbl].columns[i].name, value])));
    return tables;
  };
  const before = await read();
  assert.deepEqual(PINNED_TABLES.map((table) => before[table].rows.length), [5, 1, 2, 1, 1], 'the older slk\'s rows of the pinned threads are there before the start');
  for (const table of OTHER_TABLES_WITH_ROWS) assert.equal(before[table].rows.length, 1, `the older slk's row of ${table} is there before the start`);

  const run = await w.slk(['herdr', 'pane', 'states']);
  assert.equal(run.code, 0, `the start succeeds: ${run.stderr}`);

  const after = await read();
  const added = {};
  for (const [table, was] of Object.entries(before)) {
    const is = after[table];
    assert.ok(is, `the file keeps the table ${table}`);
    const kept = was.columns.map((column) => column.name);
    assert.deepEqual(is.columns.filter((column) => kept.includes(column.name)), was.columns, `${table} keeps every column it had`);
    added[table] = is.columns.map((column) => column.name).filter((name) => !kept.includes(name));
    assert.deepEqual(is.rows.map((row) => Object.fromEntries(kept.map((name) => [name, row[name]]))), was.rows, `every row of ${table} is as the older slk left it`);
    // ended_by says of a row no slk has written an end to that none has: "unwritten".
    for (const name of added[table]) for (const row of is.rows) assert.ok(name === 'ended_by' ? row[name] === '\'unwritten\'' : row[name] === '\'\'' || row[name] === '0', `the column this build added, ${table}.${name}, is empty in every row ("unwritten" in ended_by): ${row[name]}`);
  }
  // What this build keeps that the older slk did not: the first prompt
  // of a thread with no Slack thread, the place of a pinned thread and of
  // a group in the list, a session's speed, as it ran and as chosen, and
  // how a session ended and was continued.
  assert.deepEqual(
    Object.fromEntries(Object.entries(added).filter(([, names]) => names.length).map(([table, names]) => [table, names.sort()])),
    { agent_thread_marks: ['first_prompt', 'place_at'], pinned_thread_groups: ['place_at'], pinned_thread_session_options: ['fast'], pinned_thread_sessions: ['continue_open', 'continued_at', 'end_written_for', 'ended_by', 'fast', 'halt_why', 'question'] },
    'the columns this build adds to the older slk\'s tables are first_prompt and place_at in agent_thread_marks, place_at in pinned_thread_groups, fast in pinned_thread_session_options, and fast, question, continued_at, continue_open, halt_why, ended_by and end_written_for in pinned_thread_sessions, and no other',
  );

  // The pinned list of this build's slk gui: a row for each of the five
  // threads, the mark from before pinned threads among them, each row
  // ending in its Unpin. Two rows have a title in the cache, the typed
  // one where there are both; the others show their first message once
  // slk has read it from Slack, which this test does not wait for.
  const list = await pinnedList(w, await w.gui());
  await until(async () => {
    const shown = await list();
    return shown.split(' Unpin ').length - 1 === 5 && shown.includes('Delivery') && shown.includes('Floor plan');
  }, 'the pinned list showing each of the five threads the older slk had pinned').catch(async (err) => {
    throw new Error(`${err.message}\nThe pinned list shows: ${await list()}`);
  });
});

// Each of these needs a door the harness has not got: an older build
// of slk beside this one.
behavior.todo('shared-cache/older-slk-starts-and-works-on-a-newer-cache', 'an older slk started on a cache this build has written starts without an error and changes no row, lists the pinned Slack threads it listed before, and its settle lands and is read by this build; a four-column mark of a binary from before pinned threads is accepted, with every newer column at its default', 'needs an older build of slk as an actor beside this one on the same cache: a run has one build of slk (SLK_BEHAVIOR_BIN swaps the build of the whole run, it adds no second one)');

behavior.todo('shared-cache/older-binarys-agent-mark-is-a-pin-at-the-next-load', 'a thread a binary from before pinned threads marks with :agent is a pinned thread for this build, pinned at the time of the mark, shown when this build next loads its pinned threads: agent_thread_marks_version does not move', 'needs an older build of slk as an actor beside this one on the same cache: a run has one build of slk (SLK_BEHAVIOR_BIN swaps the build of the whole run, it adds no second one)');

behavior.todo('shared-cache/older-slk-never-sees-a-thread-with-no-slack-thread', 'an older slk on a cache that holds a thread with no Slack thread lists only the Slack threads and their sessions, reads nothing of that thread by its key, sends Slack nothing for it and draws no row for it', 'needs an older build of slk as an actor beside this one on the same cache: a run has one build of slk (SLK_BEHAVIOR_BIN swaps the build of the whole run, it adds no second one)');

behavior.todo('shared-cache/older-slks-writes-leave-a-thread-with-no-slack-thread-alone', 'after an older slk makes every write it can, every row of a thread with no Slack thread in agent_thread_marks, pinned_thread_sessions and pinned_thread_session_options is as it was, to the last column', 'needs an older build of slk as an actor beside this one on the same cache: a run has one build of slk (SLK_BEHAVIOR_BIN swaps the build of the whole run, it adds no second one)');

behavior.todo('shared-cache/what-an-older-slk-can-still-do-to-such-a-thread', 'an older slk\'s prune deletes the session record of a thread with no Slack thread whose session ended over 30 days ago or that was removed over an hour ago, and keeps one that may still run; its group write deletes a group only such threads are in', 'needs an older build of slk as an actor beside this one on the same cache: a run has one build of slk (SLK_BEHAVIOR_BIN swaps the build of the whole run, it adds no second one)');
