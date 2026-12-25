// way-in, sections 1.2 and 1.3 of the catalogue: what slk gui leaves to
// the terminal slks (a pane's link, notifications, herdr), the place it
// comes back to, and what it tells Slack was read. Nobody sees what slk
// gui shows unless a page shows it, so a read mark goes only for what a
// page asked to open or reports someone is looking at.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { dataFile, holdStream } from './app.mjs';

const NO_THREAD = 'No thread is open in slk. Open one and it shows here.';
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

// reader is a page of the app, made by hand: it holds the event stream
// as an open page does (slk fills the page's parts only then), and it
// answers
//   part(name)             the text of one part of the page, '' with none
//   open(channel)          the page's request to open a conversation
//   openThread(channel, ts)  and a thread of it, by its first message
//   looks(seen)            the page's report that someone looks at it and
//                          it shows these at their newest message: a
//                          conversation as "<id>/", a thread as
//                          "<id>/<ts of its first message>"
async function reader(w, app, name = 'reader') {
  const headers = await app.pageHeaders();
  await holdStream(w, app.port, { headers });
  let acts = 0;
  const act = async (action) => {
    const place = JSON.parse((await app.http({ path: '/commits', headers })).body).commits.at(-1).place;
    const got = await app.http({ method: 'POST', path: '/action', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: `${name}-${++acts}`, place, team: w.workspace.team.id, ...action }) });
    assert.equal(got.status, 202, `the page's ${action.type} is taken: ${got.body}`);
  };
  const page = {
    part: async (part) => {
      const got = await app.http({ path: `/part/${part}`, headers });
      return got.status === 200 ? text(got.body) : '';
    },
    open: (channel) => act({ type: 'open-conversation', channel: w.workspace.channel(channel).id }),
    openThread: (channel, ts) => act({ type: 'open-thread', channel: w.workspace.channel(channel).id, message: ts }),
    looks: (seen) => act({ type: 'look', page: name, seen }),
  };
  await until(async () => (await page.part('channel')).length > 0, 'the page showing a conversation');
  return page;
}

// place is slk gui's saved place, the row of table pane_state whose key
// is gui, as "<conversation> <thread>"; undefined with no such row.
const savedPlaces = async (w) => Object.fromEntries((await w.cache('select pane_key, workspace_id, channel_id, thread_ts from pane_state')).map((r) => [r.pane_key, `${r.workspace_id} ${r.channel_id} ${r.thread_ts}`.trim()]));
const place = async (w) => (await savedPlaces(w)).gui;

// The read marks Slack got, from request number `from` on, each as
// "<method> <conversation> <thread> <up to>".
const MARKS = ['conversations.mark', 'subscriptions.thread.mark'];
const marks = (w, from = 0) => w.slack.requests.slice(from).filter((r) => MARKS.includes(r.method)).map((r) => [r.method, r.fields.channel, r.fields.thread_ts, r.fields.ts].filter(Boolean).join(' '));
// How often Slack was asked for a conversation's messages, and for a
// thread's, from request number `from` on.
const fetched = (w, channel, from = 0) => w.slack.requests.slice(from).filter((r) => r.method === 'conversations.history' && r.fields.channel === w.workspace.channel(channel).id).length;
const fetchedThread = (w, ts, from = 0) => w.slack.requests.slice(from).filter((r) => r.method === 'conversations.replies' && r.fields.ts === ts).length;
// noMark holds while Slack gets no read mark, from request number `from`
// on, for ms; when one comes it fails, saying which.
async function noMark(w, from, what, ms) {
  await stays(() => {
    const got = marks(w, from);
    if (got.length) throw new Error(`${what}: Slack got ${got.join(', ')}`);
    return true;
  }, what, ms);
}
const link = (w, channel, ts) => `https://${w.workspace.team.domain}.slack.com/archives/${w.workspace.channel(channel).id}/p${ts.replace('.', '')}`;

behavior('way-in/takes-no-open-requests', 'slk gui takes no slk --open: with no terminal slk running the link finds no slk, slk gui\'s place does not move and it made no control socket; with a terminal slk running beside it, that slk takes the link as before', async (t) => {
  const w = await world(t);
  await w.gui();
  await until(async () => (await place(w)) === 'T0KIOSK C0GENERAL', 'slk gui showing #general, by its saved place');
  const launch = link(w, 'launch', w.workspace.history('launch')[0].ts);

  const alone = await w.slk(['--open', launch]);
  assert.equal(alone.code, 1, `slk --open with slk gui alone finds no slk to take the link, and fails: ${alone.stdout}${alone.stderr}`);
  assert.match(alone.stderr, /no running slk/, 'it says that no slk runs');
  const sockets = (await w.exec(['find', w.paths.data, w.paths.work, '/tmp', '/run', '-type', 's'], { allowFail: true })).stdout.trim();
  assert.equal(sockets, dataFile(w, 'gui.sock'), 'slk gui made no control socket: its one socket is gui.sock, where t3slack asks it');
  await stays(async () => (await place(w)) === 'T0KIOSK C0GENERAL', 'slk gui\'s place, still #general after the link', 1000);

  const tui = await w.terminal();
  await tui.until((s) => s.includes('● Connected'), 'a terminal slk beside slk gui, connected');
  const beside = await w.slk(['--open', launch]);
  assert.equal(beside.code, 0, `slk --open with a terminal slk beside slk gui is taken: ${beside.stdout}${beside.stderr}`);
  await tui.until((s) => s.includes('Launch checklist is ready for review.'), 'the terminal slk showing the link\'s message, in #launch');
  assert.equal(await place(w), 'T0KIOSK C0GENERAL', 'slk gui\'s place is still #general');
});

behavior('way-in/no-notifications-no-herdr', 'with notifications, a notify command, a status command and an image protocol in config.toml and a herdr pane in the environment, slk gui that takes a message which would notify runs neither command, does not take notify.lock, asks herdr nothing and writes nothing for a terminal; config.toml still says what it said but for version_ts, and its [restore] disabled is still obeyed', async (t) => {
  const w = await world(t);
  const notify = await w.recorder('notify');
  const status = await w.recorder('status');
  const config = [
    '[notifications]', 'enabled = true', 'on_mention = true', 'on_dm = true', 'on_active_channel = true',
    `notify_command = '${notify.path} "$SLK_TITLE" "$SLK_BODY"'`,
    `status_command = '${status.path} "$SLK_UNREAD" "$SLK_MENTIONS"'`,
    '', '[appearance]', 'image_protocol = "kitty"',
    '', '[restore]', 'disabled = true', '',
  ].join('\n');
  await w.write(`${w.paths.config}/config.toml`, config);
  const herdr = await w.herdr();
  const app = await w.gui();
  const page = await reader(w, app);

  await w.workspace.post('general', { from: 'ben', text: '<@U0ANA> can you look at the checklist?' });
  await until(async () => (await page.part('channel')).includes('can you look at the checklist?'), 'slk gui showing the message that mentions the reader');
  await page.open('launch');
  await until(async () => (await page.part('channel')).includes('Launch checklist is ready for review.'), 'slk gui showing #launch');
  await stays(async () => (await notify.calls()).length === 0 && (await status.calls()).length === 0, 'neither the notify command nor the status command run', 2000);
  const lock = await w.exec(['sh', '-c', '[ ! -e "$1" ] || flock -n "$1" true', 'sh', dataFile(w, 'notify.lock')], { allowFail: true });
  assert.equal(lock.code, 0, 'notify.lock is not taken');
  assert.deepEqual(herdr.requests.map((r) => r.method), [], 'herdr is asked nothing');
  const output = await app.log();
  assert.equal(output.includes('\x1b'), false, `nothing is drawn for a terminal: ${JSON.stringify(output)}`);
  const now = await w.read(`${w.paths.config}/config.toml`);
  assert.equal(now.startsWith(config), true, `config.toml starts with what it said: ${now}`);
  const added = now.slice(config.length).split('\n').filter((line) => line.trim() && !line.startsWith('#'));
  assert.equal(added.filter((line) => !/^version_ts = "\d+"$/.test(line)).join('\n'), added.length ? '[workspaces.T0KIOSK]' : '', `and holds nothing more but the workspace's version_ts: ${now}`);
  assert.deepEqual(await savedPlaces(w), {}, '[restore] disabled is obeyed: no place is saved');
});

behavior('way-in/comes-back-where-it-was', 'slk gui started again shows the same workspace and conversation with the same thread open; the place is the row of table pane_state whose key is gui, and the row of the herdr pane it was started from is not written; a first start with no such row opens the last visited conversation with no thread', async (t) => {
  const w = await world(t);
  await w.herdr({ pane: 'p_7' });
  let app = await w.gui();
  await until(async () => (await place(w)) === 'T0KIOSK C0GENERAL', 'a first start\'s place, row gui of pane_state: #general with no thread');
  let page = await reader(w, app);
  assert.equal(await page.part('thread'), NO_THREAD, 'a first start opens no thread');

  const parent = await w.workspace.post('launch', { from: 'cleo', text: 'Who brings the banner on launch day?' });
  await w.workspace.post('launch', { from: 'ben', text: 'The banner is in my car.', thread: parent.ts });
  await page.open('launch');
  await until(async () => (await page.part('channel')).includes('Who brings the banner on launch day?'), 'the page showing #launch');
  await page.openThread('launch', parent.ts);
  await until(async () => (await page.part('thread')).includes('The banner is in my car.'), 'the page showing the thread');
  await until(async () => (await place(w)) === `T0KIOSK C0LAUNCH ${parent.ts}`, 'the place, row gui of pane_state: #launch with the thread');

  await app.stop();
  app = await w.gui();
  page = await reader(w, app);
  await until(async () => (await page.part('channel')).includes('Who brings the banner on launch day?') && (await page.part('thread')).includes('The banner is in my car.'), 'slk gui back in #launch with the same thread open');
  assert.deepEqual(await savedPlaces(w), { gui: `T0KIOSK C0LAUNCH ${parent.ts}` }, 'the only saved place is row gui: the pane slk gui was started from has none');
});

behavior('way-in/saved-place-gone-falls-back', 'slk gui whose saved place names a conversation the workspace no longer lists shows the conversation a start with no saved place would show, with no thread, sends Slack no read mark, and the saved place becomes that conversation', async (t) => {
  const w = await world(t);
  let app = await w.gui();
  let page = await reader(w, app);
  const parent = await w.workspace.post('launch', { from: 'cleo', text: 'Who brings the banner on launch day?' });
  await w.workspace.post('launch', { from: 'ben', text: 'The banner is in my car.', thread: parent.ts });
  await page.open('launch');
  await until(async () => (await page.part('channel')).includes('Who brings the banner on launch day?'), 'the page showing #launch');
  await page.openThread('launch', parent.ts);
  await until(async () => (await page.part('thread')).includes('The banner is in my car.'), 'the page showing the thread');
  await until(async () => (await place(w)) === `T0KIOSK C0LAUNCH ${parent.ts}`, 'the saved place: #launch with its thread');
  await app.stop();

  // Slack no longer lists #launch, and knows nothing of it.
  const gone = w.workspace.channel('launch').id;
  const without = (list) => list.filter((c) => (c.id || c) !== gone);
  await w.slack.adjust('client.userBoot', (standard) => ({ ...standard, channels: without(standard.channels), is_open: without(standard.is_open) }));
  await w.slack.adjust('users.conversations', (standard) => ({ ...standard, channels: without(standard.channels) }));
  await w.slack.adjust('client.counts', (standard) => ({ ...standard, channels: without(standard.channels) }));
  for (const method of ['conversations.info', 'conversations.history', 'conversations.replies', 'conversations.members', 'conversations.view']) {
    await w.slack.adjust(method, (standard, fields) => (fields.channel === gone ? { ok: false, error: 'channel_not_found' } : standard));
  }
  const from = w.slack.requests.length;

  app = await w.gui();
  page = await reader(w, app);
  await until(async () => (await place(w)) === 'T0KIOSK C0GENERAL', 'the saved place becoming #general, with no thread');
  await until(async () => (await page.part('channel')).includes('The kiosk screens arrive on Thursday.'), 'the page showing #general');
  assert.equal(await page.part('thread'), NO_THREAD, 'no thread is open');
  await noMark(w, from, 'no read mark sent to Slack', 2000);
});

behavior('way-in/herdr-commands-skip-the-apps-place', 'with a pane\'s row and the app\'s row (key gui) in table pane_state, slk herdr pane states, slk herdr reboot --dry-run and slk herdr pin open threads --dry-run each print or plan for the pane\'s row alone, and none names gui', async (t) => {
  const w = await world(t);
  const herdr = await w.herdr();
  // herdr says two panes live: the terminal slk's, and one that is named
  // as the app's row is, the only pane the row could be taken for.
  herdr.answer('pane.list', () => ({ panes: [{ pane_id: 'p_1', tab_id: 't_1', workspace_id: 'w_1' }, { pane_id: 'gui', tab_id: 't_1', workspace_id: 'w_1' }] }));
  const tui = await w.terminal();
  await tui.until((s) => s.includes('● Connected'), 'a terminal slk in pane p_1, connected');
  await tui.keys('k');
  await tui.keys('Enter');
  const thread = w.workspace.history('general')[1].ts;
  await until(async () => (await savedPlaces(w)).p_1 === `T0KIOSK C0GENERAL ${thread}`, 'the pane\'s row: #general with its thread open');
  await w.gui();
  await until(async () => (await place(w)) === 'T0KIOSK C0GENERAL', 'the app\'s row, key gui: #general with no thread');

  for (const command of [['herdr', 'pane', 'states'], ['herdr', 'reboot', '--dry-run'], ['herdr', 'pin', 'open', 'threads', '--dry-run']]) {
    const got = await w.slk(command);
    assert.equal(got.code, 0, `slk ${command.join(' ')} ends well: ${got.stderr}`);
    const rows = got.stdout.split('\n').filter((line) => line.includes('\t'));
    assert.equal(rows.length, 1, `slk ${command.join(' ')} prints one row, the pane's: ${got.stdout}`);
    assert.equal(rows[0].split('\t').includes('p_1') || rows[0].endsWith(`\tC0GENERAL\t${thread}`), true, `slk ${command.join(' ')} prints the pane's row, by its name or by its thread: ${got.stdout}`);
    assert.doesNotMatch(got.stdout + got.stderr, /\bgui\b/, `slk ${command.join(' ')} does not name gui: ${got.stdout}`);
    if (command[1] === 'pin') assert.match(got.stdout, /would pin 1 thread; 0 already pinned; 0 live panes with no thread open/, `slk ${command.join(' ')} counts the pane alone: ${got.stdout}`);
  }
});

behavior('way-in/coming-back-marks-nothing-read', 'slk gui that starts and opens its saved place by itself, a conversation with a message not yet read and an open thread with a reply not yet read, sends Slack no conversations.mark and no subscriptions.thread.mark for either; the thread\'s mark goes only once a page someone is looking at reports that it shows the thread at its newest reply, and a page that shows only the conversation sends nothing', async (t) => {
  const w = await world(t);
  let app = await w.gui();
  let page = await reader(w, app);
  const parent = w.workspace.history('general')[1];
  await page.openThread('general', parent.ts);
  await until(async () => (await place(w)) === `T0KIOSK C0GENERAL ${parent.ts}`, 'the saved place: #general with its thread open');
  await app.stop();
  await w.workspace.post('general', { from: 'cleo', text: 'Posted while slk gui was down.' });
  const reply = await w.workspace.post('general', { from: 'cleo', text: 'A reply while slk gui was down.', thread: parent.ts });
  const from = w.slack.requests.length;

  // One start does both: it shows the conversation from the cache, then
  // fetches it.
  app = await w.gui();
  await w.slack.until(() => fetched(w, 'general', from) && fetchedThread(w, parent.ts, from), 'slk gui back in #general and its thread, fetching both');
  await noMark(w, from, 'no read mark for the conversation or the thread slk gui came back to', 7000);

  page = await reader(w, app, 'second');
  let shown;
  await until(async () => {
    shown = { channel: await page.part('channel'), thread: await page.part('thread') };
    return shown.channel.includes('Posted while slk gui was down.') && shown.thread.includes('A reply while slk gui was down.');
  }, 'the page showing the message and the reply not yet read').catch(async (e) => {
    throw new Error(`${e.message}. The conversation's part ends "${shown.channel.slice(-300)}" and the thread's "${shown.thread.slice(-300)}"; since slk gui came back Slack was asked ${w.slack.requests.slice(from).map((r) => r.method).join(', ')}. slk gui's last lines:\n${(await app.log()).split('\n').slice(-25).join('\n')}`);
  });
  await page.looks(['C0GENERAL/']);
  await noMark(w, from, 'no read mark while the page looked at shows only the conversation', 7000);
  await page.looks(['C0GENERAL/', `C0GENERAL/${parent.ts}`]);
  await w.slack.until(() => marks(w, from).includes(`subscriptions.thread.mark C0GENERAL ${parent.ts} ${reply.ts}`), 'the thread\'s read mark, up to its newest reply, once a page looked at shows the thread');
});

behavior('way-in/only-a-pages-open-marks-read', 'a page\'s open-conversation for a conversation with unread messages sends Slack one read mark for that conversation, and fetching it a second time sends no second one; a conversation slk gui enters with no page asking sends none', async (t) => {
  const w = await world(t);
  await w.workspace.post('general', { from: 'ben', text: 'Not yet read, in #general.' });
  const unread = await w.workspace.post('launch', { from: 'ben', text: 'Not yet read, in #launch.' });
  const app = await w.gui();
  await w.slack.until(() => fetched(w, 'general'), 'slk gui entering #general by itself, fetching it');
  const page = await reader(w, app);
  await page.open('launch');
  await w.slack.until(() => marks(w).includes(`conversations.mark C0LAUNCH ${unread.ts}`), 'one read mark for #launch, which the page opened');
  assert.deepEqual(marks(w), [`conversations.mark C0LAUNCH ${unread.ts}`], 'no read mark for #general, which slk gui entered with no page asking');

  const before = fetched(w, 'launch');
  await w.slack.dropSockets();
  await w.slack.until(() => fetched(w, 'launch') > before, '#launch fetched a second time');
  await stays(() => marks(w).length === 1, 'still one read mark after #launch was fetched again', 2000);
});

behavior('way-in/arrivals-wait-for-a-look', 'a message that arrives in the conversation slk gui shows and a reply that arrives in its open thread send Slack no read mark while no page someone is looking at shows them; once a page reports that it shows them and is looked at, both marks go; a terminal slk with focus marks the same arrival at once', async (t) => {
  const w = await world(t);
  const parent = w.workspace.history('general')[1];

  const tui = await w.terminal();
  await tui.until((s) => s.includes('● Connected'), 'a terminal slk showing #general, connected');
  // What a terminal sends a program when its window takes the focus.
  await tui.type('\x1b[I');
  const first = await w.workspace.post('general', { from: 'ben', text: 'An arrival for the terminal.' });
  await w.slack.until(() => marks(w).includes(`conversations.mark C0GENERAL ${first.ts}`), 'the terminal slk with focus marking the arrival read');
  await tui.stop();

  const app = await w.gui();
  const page = await reader(w, app);
  await page.openThread('general', parent.ts);
  await until(async () => (await page.part('thread')).includes('I will bring the mounting kit.'), 'slk gui showing #general with the thread open');
  const from = w.slack.requests.length;
  const message = await w.workspace.post('general', { from: 'ben', text: 'An arrival in the conversation.' });
  const reply = await w.workspace.post('general', { from: 'ben', text: 'An arrival in the thread.', thread: parent.ts });
  await until(async () => (await page.part('channel')).includes('An arrival in the conversation.') && (await page.part('thread')).includes('An arrival in the thread.'), 'slk gui showing both arrivals');
  await noMark(w, from, 'no read mark for either arrival while no page is looked at', 8000);

  await page.looks(['C0GENERAL/', `C0GENERAL/${parent.ts}`]);
  await w.slack.until(() => marks(w, from).includes(`conversations.mark C0GENERAL ${message.ts}`) && marks(w, from).includes(`subscriptions.thread.mark C0GENERAL ${parent.ts} ${reply.ts}`), 'both read marks, once a page looked at shows the arrivals');
});
