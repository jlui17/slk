import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { asked, of } from './terminal.mjs';

const FILES = [{ name: 'floor-plan.txt', text: 'Stage left, bar right.' }, { name: 'guest-list.txt', text: 'Ben, Cleo and the band.' }];
const ADDRESS = 'files.getUploadURLExternal';
const SHARE = 'files.completeUploadExternal';

// A world has no clipboard for the terminal to take a file from, so the
// files go into slk's message box the way the page puts them there: by
// requests to slk gui, made by hand.
behavior('slack-wire/upload-one-message-all-files', 'several files sent with a caption go up one by one and are shared by one files.completeUploadExternal that lists every file', async (t) => {
  const w = await world(t);
  const general = w.workspace.channel('general').id;
  // Slack's side of an upload, none of which the fake has: an address
  // for each file, the address itself, and the share, which lists the
  // files it shared: all of them, until the test says fewer.
  let addresses = 0;
  let shares = (files) => files;
  await w.slack.answer(ADDRESS, () => ({ ok: true, file_id: `F0FILE${++addresses}`, upload_url: `https://files.slack.com/upload/v1/F0FILE${addresses}` }));
  await w.slack.answer('files.slack.com', () => w.slack.http(200, { 'Content-Type': 'text/plain' }, 'OK'));
  await w.slack.answer(SHARE, (f) => ({ ok: true, files: shares(JSON.parse(f.files)) }));

  const app = await w.gui();
  const headers = await app.pageHeaders();
  // The page's event stream, open as a page's is: slk keeps its parts
  // for a page that listens.
  const stream = await app.stream({ path: '/events', headers });
  await stream.until((lines) => lines.includes('event: commit'), 'the page\'s first commit');
  // The page as slk has it now: each part's HTML, and slk's place
  // counter, which every write names.
  const now = async () => JSON.parse((await app.http({ path: '/commits', headers })).body).commits.at(-1);
  const box = async () => (await now()).parts['channel-box'] || '';
  const [, team, channel] = await until(async () => (await box()).match(/data-team="([^"]+)" data-thread="([^"/]+)\/"/), 'the page\'s message box for the channel slk shows');
  assert.equal(channel, general, 'slk shows #general');
  // What slk says became of one request of the page's, by the id the page gave it.
  const outcome = async (id) => (await now()).parts.outcomes.match(new RegExp(`<i data-id="${id}" data-state="(\\w+)"[^>]*>([^<]*)</i>`))?.slice(1);

  // sendFiles sends FILES with a caption as the page does: each file's
  // bytes into slk's box, one request a file; the caption into the box;
  // then the send of what the box holds. n counts the sends.
  const sendFiles = async (n, caption) => {
    for (const [i, file] of FILES.entries()) {
      const { place } = await now();
      // The counter's fields go in the address, each as place.<field>.
      const q = new URLSearchParams({ id: `file-${n}-${i}`, team, channel, thread: '', name: file.name, ...Object.fromEntries(Object.entries(place).map(([field, value]) => [`place.${field}`, value])) });
      const taken = await app.http({ method: 'POST', path: `/upload?${q}`, headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body: file.text });
      assert.equal(taken.status, 202, `slk takes ${file.name}: ${taken.body}`);
      await until(async () => (await box()).includes(`data-name="${file.name}"`), `${file.name} in slk's message box`);
    }
    const act = async (fields) => {
      const { place } = await now();
      const taken = await app.http({ method: 'POST', path: '/action', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ place, team, channel, thread: '', message: '', ...fields }) });
      assert.equal(taken.status, 202, `slk takes the page's ${fields.type}: ${taken.body}`);
    };
    await act({ type: 'draft', id: `caption-${n}`, page: 'by-hand', seq: n, after: 0, base: '', text: caption, typed: true });
    await until(async () => (await box()).includes(`data-draft="${caption}"`), 'the caption in slk\'s message box');
    await act({ type: 'send', id: `send-${n}`, text: caption, files: FILES.map((f) => ({ name: f.name, size: f.text.length })) });
  };

  await sendFiles(1, 'Both for Friday.');
  await w.slack.until(() => of(w.slack.requests, SHARE).length, 'the files.completeUploadExternal that shares the files');
  const sent = w.slack.requests.filter((r) => [ADDRESS, SHARE].includes(r.method) || r.host === 'files.slack.com');
  assert.deepEqual(sent.map((r) => r.method || `${r.verb} ${r.host}${r.path}`), [ADDRESS, 'POST files.slack.com/upload/v1/F0FILE1', ADDRESS, 'POST files.slack.com/upload/v1/F0FILE2', SHARE], 'each file\'s address asked for and its bytes sent there before the next file\'s, then one share');
  assert.deepEqual(of(sent, ADDRESS).map(asked), FILES.map((f) => ({ filename: f.name, length: String(f.text.length) })), 'an address asked for each file, by its name and size');
  assert.deepEqual(sent.filter((r) => !r.method).map((r) => String.fromCharCode(...r.fields.file.data)), FILES.map((f) => f.text), 'each file\'s bytes, at the address Slack gave for it');
  const { files, ...share } = asked(of(sent, SHARE)[0]);
  assert.deepEqual(JSON.parse(files), FILES.map((f, i) => ({ id: `F0FILE${i + 1}`, title: f.name })), 'one files.completeUploadExternal that lists every file');
  assert.deepEqual(share, { channel_id: general, initial_comment: 'Both for Friday.' }, 'the conversation and the caption, and no thread_ts for a message that is no reply');
  await until(async () => (await outcome('send-1'))?.[0] === 'done', 'the send said to be done, once Slack shared both files');
  await stays(() => of(w.slack.requests, SHARE).length === 1, 'one files.completeUploadExternal for the message', 1000);

  // Slack's answer lists one file of the two: the send is said to have failed.
  shares = (files) => files.slice(0, 1);
  await until(async () => !(await box()).includes('data-name='), 'slk\'s message box empty after the send');
  await sendFiles(2, 'And again.');
  const [state, why] = await until(async () => {
    const o = await outcome('send-2');
    return o && o[0] !== 'pending' && o;
  }, 'what slk says became of the second send');
  assert.equal(state, 'failed', 'a send of which Slack shared one file of two is not said to be sent');
  assert.match(why, /sharing files: Slack shared 1 of 2/, 'the failure says how many Slack shared');
});
