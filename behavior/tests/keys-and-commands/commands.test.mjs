// keys-and-commands: slk's own commands from the page (the headers' menus
// and the ":" line), with slk gui serving and the page's requests made by
// hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { elements, noElementOf, openThread, served, shows, text } from './byhand.mjs';

// The folder slk saves a thread's file in.
const exportsOf = (w) => `${w.paths.data}/exports`;

// threadOpen is a served slk with the kiosk's thread open: here names it,
// and save() saves it from the page and answers the outcome.
async function threadOpen(t, options) {
  const s = await served(t, options);
  const parent = await openThread(s);
  s.here = { channel: s.general.id, thread: parent.ts };
  s.run = async (fields) => s.r.settled(await s.r.act({ type: 'command', ...fields }));
  s.save = () => s.run({ name: 'save-thread', ...s.here });
  // What the commands part says of the file slk saved last: { id, name }.
  s.saved = async () => {
    const at = elements(await s.r.part('commands'), 'commands')[0].attributes;
    return { id: at['data-saved'] || '', name: at['data-saved-name'] || '' };
  };
  return s;
}

behavior('keys-and-commands/saved-file-download', 'GET /saved/<id> for the id slk names in its commands part after it saved a thread answers the file as a download (text/markdown; charset=utf-8, an attachment under the file\'s name); the id in another letter case, a shorter or longer one, the file\'s name and a path each answer 404 with nothing of the file; an id is random, at least twenty characters and no path; only the eight newest saved files are served; a saved file slk can no longer read answers 404 with "slk could not read the file it saved."', async (t) => {
  const s = await threadOpen(t);
  const { w, r } = s;
  const ids = [];
  const saveOne = async () => {
    const o = await s.save();
    assert.deepEqual([o.state, o.reason], ['done', ''], 'the save is done');
    const now = await until(async () => {
      const got = await s.saved();
      return got.id && got.id !== ids.at(-1) && got;
    }, 'the commands part naming the file slk just saved');
    ids.push(now.id);
    return now;
  };
  const first = await saveOne();
  assert.match(first.id, /^[A-Za-z0-9]{20,}$/, 'the id is at least twenty letters and digits, and no path');
  assert.match(first.name, /^slk-thread-general-[0-9-]+\.md$/, 'the file is named for the thread\'s conversation and the time');
  assert.ok(!first.name.includes(first.id) && !first.id.includes('general'), 'the id says nothing of the file\'s name');

  const got = await r.get(`/saved/${first.id}`);
  assert.equal(got.status, 200, 'the saved file is served under its id');
  assert.equal(got.headers['content-type'], 'text/markdown; charset=utf-8');
  assert.equal(got.headers['content-disposition'], `attachment; filename="${first.name}"`);
  for (const words of ['Who is on site to sign for the delivery?', 'I can be there from nine.', 'I will bring the mounting kit.']) assert.ok(got.body.includes(words), `the file holds the thread: ${words}`);

  // Any other id.
  const other = first.id.toLowerCase() === first.id ? first.id.toUpperCase() : first.id.toLowerCase();
  for (const [id, what] of [[other, 'the id in another letter case'], [first.id.slice(0, -1), 'the id without its last character'], [`${first.id}A`, 'the id with one character more'], ['nothing', 'an id slk never gave'], [first.name, 'the file\'s name'], [encodeURIComponent(`../exports/${first.name}`), 'a path to the file'], [encodeURIComponent('../cache.db'), 'a path to another file of slk\'s']]) {
    const no = await r.get(`/saved/${id}`);
    assert.equal(no.status, 404, `${what} answers 404`);
    assert.ok(!no.body.includes('sign for the delivery'), `${what} answers nothing of the file`);
  }

  // Nine more saves: the eight newest are served.
  for (let i = 0; i < 9; i++) await saveOne();
  assert.equal(new Set(ids).size, 10, 'each save has an id of its own');
  for (const [n, id] of ids.entries()) assert.equal((await r.get(`/saved/${id}`)).status, n < 2 ? 404 : 200, `of ten saved files, number ${n + 1} is ${n < 2 ? 'no longer served' : 'served'}: only the eight newest are`);

  // A saved file slk can no longer read.
  await w.exec(['sh', '-c', 'rm -f "$1"/*.md', 'sh', exportsOf(w)]);
  const gone = await r.get(`/saved/${ids.at(-1)}`);
  assert.deepEqual([gone.status, gone.body.trim()], [404, 'slk could not read the file it saved.'], 'a saved file slk can no longer read answers 404, saying so');
});

behavior('keys-and-commands/save-failure-names-no-path', 'a save-thread slk cannot write fails with the cause alone: "slk could not save the thread (not a directory)." when a file stands where its folder should be, and "slk could not save the thread (permission denied)." when it may not write in the folder; no outcome and no toast of the page holds a slash or the folder\'s name', async (t) => {
  const s = await threadOpen(t);
  const { w, r } = s;
  const folder = exportsOf(w);
  await w.exec(['sh', '-c', 'rm -rf "$1" && mkdir -p "$(dirname "$1")" && echo taken >"$1"', 'sh', folder]);
  const notFolder = await s.save();
  assert.deepEqual([notFolder.state, notFolder.reason], ['failed', 'slk could not save the thread (not a directory).'], 'a save that finds a file where its folder should be fails with the cause alone');
  await w.exec(['sh', '-c', 'rm -rf "$1" && mkdir "$1" && chmod 555 "$1"', 'sh', folder]);
  const noWrite = await s.save();
  assert.deepEqual([noWrite.state, noWrite.reason], ['failed', 'slk could not save the thread (permission denied).'], 'a save into a folder slk may not write in fails with the cause alone');
  const { parts } = await r.snapshot();
  for (const part of ['outcomes', 'toasts', 'commands']) {
    assert.doesNotMatch(text(parts[part]), /[/\\]/, `the ${part} part holds no slash: ${text(parts[part])}`);
    assert.ok(!parts[part].includes('exports') && !parts[part].includes('xdg'), `the ${part} part names nothing of the folder`);
  }
  assert.deepEqual(await s.saved(), { id: '', name: '' }, 'the page is offered no file');
});

behavior('keys-and-commands/command-refuses-a-place-slk-no-longer-shows', 'with a thread open in slk, a command named agent, retitle or save-thread for another thread or for the conversation with no thread is refused with "This thread is no longer open in slk, so nothing was sent."; huddle for a conversation slk does not show with "This conversation is no longer open in slk, so nothing was sent."; reload naming another workspace with "slk has switched to another workspace, so nothing was done."; a name that is not one of the five with "The page cannot run that command."; nothing runs: no file is saved, nothing is copied, no mark is set and Slack is asked nothing; the same commands for the place slk shows run', async (t) => {
  const s = await threadOpen(t);
  const { w, r, general, launch, here } = s;
  await w.slack.sync();
  const asked = w.slack.requests.length;
  const refused = (fields, what) => r.refused({ type: 'command', ...fields }, what);

  const THREAD = 'This thread is no longer open in slk, so nothing was sent.';
  for (const name of ['agent', 'retitle', 'save-thread']) {
    for (const [place, what] of [[{ channel: general.id, thread: '1700000000.000100' }, 'another thread of the conversation'], [{ channel: launch.id, thread: here.thread }, 'a thread of another conversation'], [{ channel: general.id }, 'the conversation with no thread'], [{}, 'no place at all']]) {
      assert.equal(await refused({ name, ...place }, `the ${name} for ${what}`), THREAD);
    }
  }
  assert.equal(await refused({ name: 'huddle', channel: launch.id }, 'the huddle for a conversation slk does not show'), 'This conversation is no longer open in slk, so nothing was sent.');
  assert.equal(await refused({ name: 'huddle', channel: general.id, thread: '1700000000.000100' }, 'the huddle for a thread slk does not show'), THREAD);
  for (const team of ['T0ELSEWHERE', '']) assert.equal(await refused({ name: 'reload', team }, `the reload naming the workspace "${team}"`), 'slk has switched to another workspace, so nothing was done.');
  for (const name of ['ws', 'star', 'RELOAD', 'reload ', 'sp', '']) assert.equal(await refused({ name, ...here }, `the command named "${name}"`), 'The page cannot run that command.');

  // Nothing ran.
  await stays(async () => {
    await w.slack.sync();
    return w.slack.requests.length === asked;
  }, 'Slack is asked nothing by a refused command', 700);
  const { parts } = await r.snapshot();
  assert.ok(!parts.outcomes.includes('data-copied'), 'nothing was copied');
  assert.ok(!/data-saved|data-agent/.test(parts.commands), `no file was saved and no mark set: ${parts.commands}`);
  assert.equal(await shows(r), general.id, 'slk still shows #general');

  // The same commands for the place slk shows.
  const saved = await s.save();
  assert.equal(saved.state, 'done', `the save of the open thread is done: ${saved.reason}`);
  await until(async () => (await s.saved()).id, 'the commands part naming the saved file');
  const huddle = await s.run({ name: 'huddle', channel: general.id });
  assert.deepEqual([huddle.state, huddle.reason], ['done', 'Copied huddle link.'], 'the huddle of the conversation slk shows is done');
  assert.ok((await r.part('outcomes')).includes(`data-copied="https://app.slack.com/huddle/${w.workspace.team.id}/${general.id}"`), 'its link is given to the page to copy');
  const reload = await s.run({ name: 'reload' });
  assert.equal(reload.state, 'done', `the reload of the workspace slk shows is done: ${reload.reason}`);
  await w.slack.until(() => w.slack.requests.length > asked, 'slk asking Slack again as it reloads');
});

behavior('keys-and-commands/commands-part-carries-names-as-text', 'a workspace\'s and a conversation\'s name that hold quotes, an ampersand and tags are in the commands part (GET /part/commands) only as text: each attribute reads back as the name, whole, no element comes of them, and every tag of the part reads whole; with a view shown in place of a conversation the part names only the workspace', async (t) => {
  const NAMES = { workspace: 'Kiosk "<b>&</b>" \'co\'', channel: '<u>dock</u>&"q"' };
  const data = kiosk();
  data.team.name = NAMES.workspace;
  data.channels.push({ id: 'C0MARKUP', name: NAMES.channel, messages: [{ from: 'ben', text: 'Pallets?', replies: [{ from: 'ana', text: 'Bay two.' }] }] });
  const s = await served(t, { workspace: data });
  const { w, r } = s;
  const read = async () => {
    const got = await r.get('/part/commands');
    assert.equal(got.status, 200, 'GET /part/commands answers');
    noElementOf(got.body, 'commands', ['b', 'u']);
    return elements(got.body, 'commands');
  };
  const opened = await r.settled(await r.act({ type: 'open-conversation', channel: 'C0MARKUP' }));
  assert.equal(opened.state, 'done', `slk opens the conversation: ${opened.reason}`);
  await until(async () => (await shows(r)) === 'C0MARKUP', 'slk showing the conversation');
  const parent = w.workspace.history('C0MARKUP').find((m) => m.text === 'Pallets?');
  await r.settled(await r.act({ type: 'open-thread', channel: 'C0MARKUP', message: parent.ts }));
  await until(async () => (await r.part('commands')).includes('data-col="thread"'), 'the commands part naming the open thread');

  const [top, ...cols] = await read();
  assert.equal(top.attributes['data-workspace'], NAMES.workspace, 'the workspace\'s name reads back whole');
  assert.deepEqual(cols.map((el) => [el.name, el.attributes['data-col'], el.attributes['data-where']]), [['i', 'channel', `in #${NAMES.channel}`], ['i', 'thread', `in #${NAMES.channel}`]], 'the conversation\'s name reads back whole, for the conversation and for its thread');

  // A view in place of the conversation, and no thread: only the workspace.
  await r.settled(await r.act({ type: 'close-thread', channel: 'C0MARKUP', thread: parent.ts }));
  await r.settled(await r.act({ type: 'open-view', view: 'drafts' }));
  await until(async () => (await r.part('view-drafts')).includes('data-view="drafts"'), 'slk showing its Drafts view');
  const alone = await until(async () => {
    const now = await read();
    return now.length === 1 && now;
  }, 'the commands part naming only the workspace');
  assert.equal(alone[0].attributes['data-workspace'], NAMES.workspace);
});
