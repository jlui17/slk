// 1.1 of the catalogue: the cache file, and what a start does to it.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { cacheFile, connected, dump, exists, of, openLaunch, sh, sql, statusBar } from './seat.mjs';
import { OLDER_SCHEMA } from './older-schema.mjs';

// The catalogue's list of what the fork added to the schema.
const FORK_TABLES = ['pane_state', 'herdr_pane_ids', 'herdr_tab_labels', 'agent_thread_marks', 'agent_thread_marks_version', 'pinned_thread_groups', 'pinned_thread_sessions', 'pinned_thread_session_options', 'inbox_done', 'counted_mentions', 'fork_migrations'];
const UPSTREAM_TABLES = ['workspaces', 'users', 'channels', 'messages', 'reactions'];
const ONE_TIME_CHANGES = ['drop-thread-sweep-claims', 'pinned-at-from-marked-at', 'table-cells-lossy-decode'];

const noCache = (w) => sh(w, `rm -f ${cacheFile(w)} ${cacheFile(w)}-wal ${cacheFile(w)}-shm`);

behavior('shared-cache/new-cache-gets-every-fork-table', 'started on a data folder with no cache.db, each of `slk herdr pane states`, `slk` and `slk gui` makes one that holds the eleven fork tables beside upstream\'s, one row of agent_thread_marks_version with version 0 that takes no second row, and the three names in fork_migrations', async (t) => {
  const w = await world(t);
  const starts = {
    '`slk herdr pane states`': async () => assert.equal((await w.slk(['herdr', 'pane', 'states'])).code, 0),
    '`slk`': async () => {
      const tui = await w.terminal();
      await connected(tui);
      await tui.stop();
    },
    '`slk gui`': async () => (await w.gui()).stop(),
  };
  for (const [command, start] of Object.entries(starts)) {
    await noCache(w);
    assert.equal(await exists(w, cacheFile(w)), false, 'no cache.db before the start');
    await start();

    const tables = (await w.cache('select name from sqlite_master where type = \'table\'')).map((row) => row.name);
    for (const table of FORK_TABLES) assert.ok(tables.includes(table), `the cache ${command} made holds the fork table ${table}`);
    for (const table of UPSTREAM_TABLES) assert.ok(tables.includes(table), `the cache ${command} made holds upstream's table ${table}`);
    assert.deepEqual(await w.cache('select id, version from agent_thread_marks_version'), [{ id: 1, version: 0 }], `one row of agent_thread_marks_version, with version 0, after ${command}`);
    const second = await sql(w, 'insert into agent_thread_marks_version (id, version) values (2, 0);');
    assert.notEqual(second.code, 0, 'a second row of agent_thread_marks_version is refused');
    assert.equal((await w.cache('select count(*) as n from agent_thread_marks_version'))[0].n, 1);
    assert.deepEqual((await w.cache('select name from fork_migrations order by name')).map((row) => row.name), ONE_TIME_CHANGES, `the three one-time changes are written down after ${command}`);
  }
});

behavior('shared-cache/opening-again-changes-nothing', 'a start on a cache that slk has opened before changes no row and no column: a row whose pinned_at is 0 stays 0, and a message cached after table-cells-lossy-decode ran keeps its raw_json', async (t) => {
  const w = await world(t);
  // A cache with rows in it: slk ran against Slack once.
  const tui = await w.terminal();
  await connected(tui);
  await w.slack.until(() => of(w.slack.requests, 'conversations.history').length, 'the open channel\'s messages asked of Slack');
  await until(async () => (await w.cache('select count(*) as n from messages'))[0].n >= 3, 'the messages of #general in the cache');
  await tui.stop();
  // And two rows only a one-time change would touch: a thread marked
  // with four columns, pinned_at left at 0, and a message whose table
  // cell holds an elements list.
  const lossy = JSON.stringify({ blocks: [{ type: 'table', rows: [[{ type: 'raw_text', elements: [] }]] }] });
  const wrote = await sql(w, `insert into agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at) values ('T0KIOSK', 'C0GENERAL', '1700000000.000100', 1700000500);
insert into messages (ts, channel_id, workspace_id, user_id, text, raw_json) values ('1700000000.000200', 'C0GENERAL', 'T0KIOSK', 'U0BEN', 'Sizes by floor', '${lossy}');`);
  assert.equal(wrote.code, 0, wrote.stderr);
  const before = await dump(w);
  assert.match(before, /Sizes by floor/);

  for (const round of ['first', 'second']) {
    assert.equal((await w.slk(['herdr', 'pane', 'states'])).code, 0);
    assert.equal(await dump(w), before, `every row and every column as it was after the ${round} start on the cache`);
  }
  assert.deepEqual(await w.cache('select pinned_at from agent_thread_marks'), [{ pinned_at: 0 }]);
  assert.deepEqual(await w.cache('select raw_json from messages where ts = \'1700000000.000200\''), [{ raw_json: lossy }]);
});

// A cache a binary of before pinned threads wrote, as far as the fork's
// tables go: `:agent` marks in agent_thread_marks, with its four columns.
const FOUR_COLUMN_MARKS = `PRAGMA journal_mode = WAL;
CREATE TABLE agent_thread_marks (workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, thread_ts TEXT NOT NULL, marked_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (workspace_id, channel_id, thread_ts));
INSERT INTO agent_thread_marks VALUES ('T0KIOSK', 'C0GENERAL', '1700000000.000100', 1700000500), ('T0KIOSK', 'C0LAUNCH', '1700000900.000100', 1700000950);
`;

behavior('shared-cache/agent-marks-from-before-pinned-threads-become-pins', 'this build opens a cache a binary of before pinned threads wrote without an error, and every :agent mark in it is a pinned thread, pinned at the time it was marked, with nothing else set', async (t) => {
  const w = await world(t);
  await w.exec(['mkdir', '-p', w.paths.data]);
  assert.equal((await sql(w, FOUR_COLUMN_MARKS)).code, 0);

  const run = await w.slk(['herdr', 'pane', 'states']);
  assert.equal(run.code, 0, `the start succeeds: ${run.stderr}`);
  const marks = await w.cache('select * from agent_thread_marks order by marked_at');
  assert.deepEqual(marks.map((m) => [m.channel_id, m.thread_ts, m.marked_at]), [['C0GENERAL', '1700000000.000100', 1700000500], ['C0LAUNCH', '1700000900.000100', 1700000950]], 'the marks, as they were');
  assert.deepEqual(marks.map((m) => m.pinned_at), [1700000500, 1700000950], 'each mark pinned at the time it was marked');
  for (const mark of marks) {
    const { workspace_id, channel_id, thread_ts, marked_at, pinned_at, ...rest } = mark;
    assert.ok(Object.keys(rest).length >= 16, 'the columns of a pinned thread are there');
    for (const [column, value] of Object.entries(rest)) assert.ok(value === 0 || value === '', `nothing else is set: ${column} of ${thread_ts} is ${JSON.stringify(value)}`);
  }
});

// Caches older builds left, each lacking something this build adds. The
// second and third lack that one thing and nothing a start changes
// before it, so each of several slks started while the file's write
// lock is held sees the thing missing and waits to add it: when the
// lock is let go, every slk but the first finds it added by another.
// The first lacks every table, and there the slks wait at their first
// change to the file, before they have seen what it lacks.
// The third is the older slk's cache after one start of this build, with
// the names taken out again: the older schema alone also lacks a table
// this build adds (counted_reaction_removals), and the slks would wait
// there, before any of them had looked for the names.
const AN_OLD_MARK = 'INSERT INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at) VALUES (\'T0KIOSK\', \'C0GENERAL\', \'1700000000.000100\', 1700000500);\n';
const OLD_CACHES = [
  { lacks: 'the tables and columns of pinned threads', made: FOUR_COLUMN_MARKS, lacking: 'select count(*) as n from sqlite_master where name = \'pinned_thread_groups\'' },
  { lacks: 'messages.subtype, a column upstream added', made: `PRAGMA journal_mode = WAL;\n${OLDER_SCHEMA.replace('subtype TEXT NOT NULL DEFAULT \'\', ', '')}${AN_OLD_MARK}`, lacking: 'select count(*) as n from pragma_table_info(\'messages\') where name = \'subtype\'' },
  { lacks: 'the names of its one-time changes', made: `PRAGMA journal_mode = WAL;\n${OLDER_SCHEMA}${AN_OLD_MARK}`, afterAStart: 'DELETE FROM fork_migrations;\n', lacking: 'select count(*) as n from fork_migrations' },
];

behavior('shared-cache/two-slks-start-at-once-on-an-old-cache', 'six slks of this build started at the same moment on a cache that lacks the tables and columns this build adds all start, none with "Error: opening cache", and the cache ends as one start alone leaves it', async (t) => {
  const w = await world(t);
  const read = async (file, query) => JSON.parse((await w.exec(['sqlite3', '-readonly', '-json', file, query])).stdout || '[]');
  const left = async (file) => ({
    schema: await read(file, 'select type, name, sql from sqlite_master order by type, name'),
    marks: await read(file, 'select * from agent_thread_marks order by marked_at'),
    version: await read(file, 'select * from agent_thread_marks_version'),
    changes: await read(file, 'select name from fork_migrations order by name'),
  });

  for (const [round, { lacks, made, afterAStart, lacking }] of OLD_CACHES.entries()) {
    // The same old cache twice: one for six slks at once, one for a slk
    // alone.
    const [together, alone] = ['together', 'alone'].map((name) => `${w.paths.work}/${name}-${round}`);
    for (const folder of [together, alone]) {
      await w.exec(['mkdir', '-p', `${folder}/slk`]);
      const wrote = await sql(w, made, `${folder}/slk/cache.db`);
      assert.equal(wrote.code, 0, wrote.stderr);
      if (!afterAStart) continue;
      const started = await w.slk(['herdr', 'pane', 'states'], { env: { XDG_DATA_HOME: folder } });
      assert.equal(started.code, 0, started.stderr);
      const took = await sql(w, afterAStart, `${folder}/slk/cache.db`);
      assert.equal(took.code, 0, took.stderr);
    }
    const file = `${together}/slk/cache.db`;
    assert.equal((await read(file, lacking))[0].n, 0, `the old cache lacks ${lacks}`);

    // Something holds the cache's write lock, so that every slk started
    // now waits at its first change to the file, and all go on together
    // when it lets go.
    const [held, go] = ['held', 'go'].map((name) => `${w.paths.work}/${name}-${round}`);
    await sh(w, `sqlite3 ${file} <<'SQL'\nBEGIN IMMEDIATE;\n.shell touch ${held}; while [ ! -e ${go} ]; do sleep 0.02; done\nCOMMIT;\nSQL`, { detach: true });
    await until(() => exists(w, held), 'the cache\'s write lock held');
    const runs = Promise.all([1, 2, 3, 4, 5, 6].map(() => w.slk(['herdr', 'pane', 'states'], { env: { XDG_DATA_HOME: together } })));
    await until(async () => (await sh(w, 'for p in /proc/[0-9]*; do tr "\\0" " " <$p/cmdline 2>/dev/null; echo; done | grep -c "^/slk/slk herdr pane states"')).stdout.trim() === '6', 'six slks started, each waiting for the cache');
    await w.write(go, '');

    for (const run of await runs) {
      assert.doesNotMatch(run.stderr, /Error: opening cache/, `no slk says "Error: opening cache" on a cache that lacks ${lacks}`);
      assert.equal(run.code, 0, `every slk starts: ${run.stderr}`);
    }
    assert.ok((await read(file, lacking))[0].n > 0, `the six starts gave the cache ${lacks}`);
    const one = await w.slk(['herdr', 'pane', 'states'], { env: { XDG_DATA_HOME: alone } });
    assert.equal(one.code, 0, one.stderr);
    assert.deepEqual(await left(file), await left(`${alone}/slk/cache.db`), `the cache six starts at once left is the cache one start alone leaves, on a cache that lacks ${lacks}`);
  }
});

behavior('shared-cache/lossy-table-messages-blanked-once', 'the first start of this build on a cache that holds messages stored with a table whose cells lost their text empties raw_json of exactly those rows, writes table-cells-lossy-decode down, and leaves a like row written later alone', async (t) => {
  const w = await world(t);
  await w.exec(['mkdir', '-p', w.paths.data]);
  const cell = (c) => JSON.stringify({ text: 'Sizes by floor', blocks: [{ type: 'table', rows: [[c]] }] });
  const lostText = cell({ type: 'raw_text', elements: [{ type: 'text', text: 'Lobby' }] });
  const lostNumber = cell({ type: 'raw_number', elements: [] });
  const whole = cell({ type: 'raw_text', text: 'Lobby' });
  const plain = JSON.stringify({ text: 'No table here' });
  const message = (ts, raw) => `('${ts}', 'C0GENERAL', 'T0KIOSK', 'U0BEN', 'Sizes by floor', '${raw}')`;
  // The messages table as an earlier build left it, with no word of the
  // one-time change.
  const made = await sql(w, `PRAGMA journal_mode = WAL;
CREATE TABLE messages (ts TEXT NOT NULL, channel_id TEXT NOT NULL, workspace_id TEXT NOT NULL, user_id TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', thread_ts TEXT NOT NULL DEFAULT '', reply_count INTEGER NOT NULL DEFAULT 0, edited_at TEXT NOT NULL DEFAULT '', is_deleted INTEGER NOT NULL DEFAULT 0, raw_json TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (ts, channel_id));
INSERT INTO messages (ts, channel_id, workspace_id, user_id, text, raw_json) VALUES ${message('1700000001.000100', lostText)}, ${message('1700000002.000100', lostNumber)}, ${message('1700000003.000100', whole)}, ${message('1700000004.000100', plain)};
`);
  assert.equal(made.code, 0, made.stderr);
  const raw = async () => Object.fromEntries((await w.cache('select ts, raw_json from messages order by ts')).map((row) => [row.ts.slice(9, 10), row.raw_json]));

  assert.equal((await w.slk(['herdr', 'pane', 'states'])).code, 0);
  assert.deepEqual(await raw(), { 1: '', 2: '', 3: whole, 4: plain }, 'raw_json is empty in the two rows whose table cells lost their text, and kept in the others');
  assert.ok((await w.cache('select name from fork_migrations')).some((row) => row.name === 'table-cells-lossy-decode'), 'fork_migrations names table-cells-lossy-decode');

  // A like row written later, and one more start.
  assert.equal((await sql(w, `INSERT INTO messages (ts, channel_id, workspace_id, user_id, text, raw_json) VALUES ${message('1700000005.000100', lostText)};`)).code, 0);
  assert.equal((await w.slk(['herdr', 'pane', 'states'])).code, 0);
  assert.deepEqual(await raw(), { 1: '', 2: '', 3: whole, 4: plain, 5: lostText }, 'a like row written after the change is left alone');
});

behavior.todo('shared-cache/retired-sweep-claim-removed', 'opening a cache a much older build left with a table thread_sweep_claims, and files thread-sweep-*.lock beside it, removes the table and the files', 'risk D: no test');

behavior('shared-cache/cache-that-cannot-be-opened-stops-slk', 'started on a cache.db it cannot open or cannot migrate, slk exits with status 1 and says why on stderr ("Error: opening cache: opening database: …" for a file that is no database, "Error: opening cache: running migrations: …" for a migration that fails), draws nothing, sends Slack nothing, and leaves the file as it was', async (t) => {
  const w = await world(t);
  const file = cacheFile(w);

  // A file that is no database.
  await w.write(file, 'this is not a database\n');
  const first = await w.slk([]);
  assert.match(first.stderr, /^Error: opening cache: opening database: /, 'stderr starts "Error: opening cache: opening database: " on a file that is no database');
  assert.equal(first.code, 1, 'exit status 1');
  assert.equal(first.stdout, '', 'nothing is drawn');
  assert.equal(await w.read(file), 'this is not a database\n', 'the file that is no database is as it was');

  // A database a statement of the migration fails on: its users table
  // has no column the migration's index names.
  await sh(w, `rm -f ${file}`);
  assert.equal((await sql(w, 'CREATE TABLE users (id TEXT PRIMARY KEY);\nINSERT INTO users VALUES (\'U0BEN\');')).code, 0);
  const before = await dump(w);
  const second = await w.slk([]);
  assert.match(second.stderr, /^Error: opening cache: running migrations: /, 'stderr starts "Error: opening cache: running migrations: " on a database the migration fails on');
  assert.equal(second.code, 1, 'exit status 1');
  assert.equal(second.stdout, '', 'nothing is drawn');
  assert.match(await dump(w), /INSERT INTO users VALUES\('U0BEN'\)/, 'the database the migration failed on still holds its row');
  assert.match(before, /INSERT INTO users VALUES\('U0BEN'\)/);

  // In a terminal, too: slk ends at once and the screen stays empty.
  const tui = await w.terminal();
  await until(() => tui.exited(), 'slk to end in the terminal');
  assert.doesNotMatch(await tui.screen(), /Channels|general/, 'the terminal shows nothing of the workspace');
  assert.equal(w.slack.requests.length, 0, 'Slack is sent nothing');
});

behavior('shared-cache/deleted-cache-is-rebuilt-and-loses-only-what-slk-alone-held', 'started after cache.db was deleted, slk starts as on a new machine: the channel list, the messages and the people come back from Slack, and what only slk held is gone (its marks, the pane\'s saved place, the record of visits)', async (t) => {
  const w = await world(t);
  const count = async (table, where = '1') => (await w.cache(`select count(*) as n from ${table} where ${where}`))[0].n;
  const first = await w.terminal();
  await connected(first);
  // What only slk holds: a mark that outlives the session (a capital
  // letter's) on the newest message, a visit of #launch, and the pane's
  // place there.
  await first.keys('m');
  await first.keys('A');
  await until(async () => (await count('marks')) === 1, 'the mark in the cache');
  await openLaunch(first);
  await until(async () => (await count('pane_state', 'channel_id = \'C0LAUNCH\'')) === 1 && (await count('channel_visits', 'channel_id = \'C0LAUNCH\'')) === 1, 'the pane\'s place in #launch and the visit, in the cache');
  await first.stop();

  await sh(w, `rm -f ${cacheFile(w)} ${cacheFile(w)}-wal ${cacheFile(w)}-shm`);
  const before = w.slack.requests.length;
  const second = await w.terminal();
  const screen = await second.until((s) => s.includes('The kiosk screens arrive on Thursday.') && statusBar(s).includes('● Connected'), '#general and its messages, as on a new machine');
  assert.match(screen, /# general/);
  assert.match(screen, /# launch/);
  const since = w.slack.requests.slice(before);
  for (const method of ['client.userBoot', 'conversations.history']) assert.ok(of(since, method).length, `${method} is asked of Slack again`);

  // Back from Slack, in the new cache.
  const page = w.workspace.history('general');
  await until(async () => (await count('messages', 'channel_id = \'C0GENERAL\'')) >= page.length, 'the messages of #general in the new cache');
  assert.deepEqual((await w.cache('select name from channels order by name')).map((row) => row.name), ['general', 'launch'], 'the channel list');
  await until(async () => {
    const names = (await w.cache('select name from users')).map((row) => row.name);
    return ['ben', 'cleo'].every((name) => names.includes(name));
  }, 'the people who wrote in #general, ben and cleo, in the new cache');
  // Gone, because only slk held them. These three follow from the
  // deletion itself, whatever slk does: what the test shows of slk is
  // above, and in the place it opens at.
  assert.equal(await count('marks'), 0, 'slk\'s own mark is gone');
  assert.equal(await count('pane_state', 'channel_id = \'C0LAUNCH\''), 0, 'the pane\'s saved place in #launch is gone');
  assert.equal(await count('channel_visits', 'channel_id = \'C0LAUNCH\''), 0, 'the visit of #launch is gone');
  assert.match(statusBar(screen), /#general/, 'slk opens the first channel, not the place it had saved');
});

behavior.todo('shared-cache/writes-are-not-synced-one-by-one', 'a commit to the cache does not wait for the disk: after the machine loses power the cache still opens, and may lack the last commits', 'risk D: no test');

behavior.todo('shared-cache/hot-reads-use-an-index', 'on a cache the size of the owner\'s, reading a thread\'s newest message, the unread channels of every workspace, or a workspace\'s people in name order costs what it returns, not the table', 'shows at none of the interfaces: what a read costs is load on the machine, and a test here sees what slk draws, sends and stores, not how long a read took');
