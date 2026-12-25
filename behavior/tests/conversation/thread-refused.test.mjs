// conversation, "Opening and closing a thread": what slk refuses. slk
// runs in a terminal, driven by its keys and read by its screen; the
// page's requests are made by hand.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { esc, held, inTerminal, mode, openThread, shows, text, threadParent, threadShown, upload } from './byhand.mjs';

const NO_THREAD = 'No thread is open in slk. Open one and it shows here.';
const BUSY = {
  uploading: 'slk is uploading a file. Try again when it finishes.',
  editing: 'slk is editing a message. Finish or cancel the edit there first.',
  picker: 'slk has a prompt or picker open. Close it there first.',
  writing: 'slk is writing a message in the terminal. Send it or press Esc there first.',
};

// The kiosk with a second thread in #general, and the reader's own
// message as its newest.
const twoThreads = () => {
  const k = kiosk();
  k.channels[0].messages.push({ from: 'ben', text: 'Which van takes the stands?', replies: [{ from: 'cleo', text: 'The white one.' }] });
  k.channels[0].messages.push({ from: 'ana', text: 'My own newest message.' });
  return k;
};

// busyInTurn makes the terminal busy in each of its four ways in turn,
// the kiosk's thread open beside #general, and calls refusedWhile(state)
// in each: what it asks then must be refused in that state's words.
async function busyInTurn(t, s, refusedWhile) {
  const { w, tui, r, general } = s;
  const parent = threadParent(w);
  const check = async (state) => {
    const screen = await tui.screen();
    await refusedWhile(state);
    assert.equal(await shows(r), general.id, `${state}: slk still shows #general`);
    assert.ok(await threadShown(r, general, parent), `${state}: the thread slk shows is still the one that was open`);
    assert.equal(await tui.screen(), screen, `${state}: the terminal is as it was, to the character: its text stays in its box`);
  };

  // Editing a message: E on the reader's own newest message.
  await tui.keys('E');
  await tui.until((screen) => mode(screen) !== 'NORMAL' && screen.split('My own newest message.').length > 2, 'the message open for edit in the terminal\'s box');
  await check('editing');
  await esc(tui);

  // A picker open: the finder.
  await tui.keys('C-t');
  await tui.until((screen) => screen.includes('Switch Channel'), 'the finder');
  await check('picker');
  await esc(tui);
  await tui.until((screen) => !screen.includes('Switch Channel'), 'the finder closed');

  // A reply being written in the thread's box.
  await tui.keys('l');
  await tui.keys('i');
  await tui.type('a reply half done');
  await tui.until((screen) => mode(screen) === 'INSERT' && screen.includes('a reply half done'), 'half a reply in the terminal\'s thread box');
  await check('writing');
  await esc(tui);

  // Uploading a file: a reply with a file whose bytes Slack is slow to take.
  const bytes = held(t);
  await w.slack.answer('files.getUploadURLExternal', () => ({ ok: true, file_id: 'F0FILE1', upload_url: 'https://files.slack.com/upload/v1/F0FILE1' }));
  await w.slack.answer('files.slack.com', async () => {
    await bytes.back;
    return w.slack.http(200, { 'Content-Type': 'text/plain' }, 'OK');
  });
  await w.slack.answer('files.completeUploadExternal', (f) => ({ ok: true, files: JSON.parse(f.files) }));
  await upload(r, { channel: general.id, thread: parent.ts }, 'floor-plan.txt', 'Stage left, bar right.');
  const reply = await r.act({ type: 'reply', channel: general.id, thread: parent.ts, text: 'a reply half done', files: [{ name: 'floor-plan.txt', size: 22 }] });
  await until(async () => (await r.outcome(reply))?.state === 'pending', 'the reply waiting on its upload');
  await check('uploading');
  bytes.letGo();
  assert.equal((await r.settled(reply)).state, 'done', 'the reply and its file go out once Slack takes the bytes');
}

behavior('conversation/open-thread-refused', 'an open-thread for a message no longer in the conversation, a conversation slk no longer shows, a message only the reader sees, a system notice, or while the terminal uploads a file, edits a message, has a prompt or picker open, or is writing in its thread box, opens no thread, leaves text being typed in the terminal in its box, and has the outcome refused with the reason', async (t) => {
  const s = await inTerminal(t, { workspace: twoThreads() });
  const { w, tui, r, general, launch } = s;
  const other = w.workspace.history('general').find((m) => m.text === 'Which van takes the stands?');
  const later = (n) => `${Number(w.workspace.history('general')[0].ts.split('.')[0]) + n}.000100`;

  // While the terminal is busy, with the kiosk's thread open: another
  // thread does not take its place.
  await openThread(s);
  await tui.until((now) => now.includes('I will bring the mounting kit.') && now.includes('esc close'), 'the thread in the terminal');
  await busyInTurn(t, s, async (state) => {
    assert.equal(await r.refused({ type: 'open-thread', channel: general.id, message: other.ts }, `the open-thread while the terminal is ${state}`), BUSY[state], `${state}: the page's open-thread is refused in that state's words`);
  });

  // With the terminal free, and the thread closed from the page: what is
  // no message to open a thread on.
  const parent = threadParent(w);
  await r.act({ type: 'close-thread', channel: general.id, thread: parent.ts });
  await until(async () => text(await r.part('thread')).includes(NO_THREAD), 'the thread closed once the terminal is free');

  // A message only the reader sees, and a system notice, in #general.
  const [onlyYou, notice] = [later(60), later(120)];
  await w.slack.send({ type: 'message', channel: general.id, is_ephemeral: true, user: 'USLACKBOT', text: 'Only you can see this note.', ts: onlyYou });
  await w.slack.send({ type: 'message', subtype: 'channel_join', channel: general.id, user: w.workspace.user('cleo').id, text: `<@${w.workspace.user('cleo').id}> has joined the channel`, ts: notice, event_ts: notice });
  await until(async () => /Only you can see this note\..*joined/.test(text(await r.part('channel'))), 'the note only the reader sees and the system notice on the page');

  const screen = await tui.screen();
  for (const [what, message, reason] of [
    ['a message no longer in the conversation', { channel: general.id, message: later(999) }, 'That message is no longer in the conversation, so nothing was sent.'],
    ['a conversation slk no longer shows', { channel: launch.id, message: w.workspace.history('launch')[0].ts }, 'This conversation is no longer open in slk, so nothing was sent.'],
    ['a message only the reader sees', { channel: general.id, message: onlyYou }, 'Only you can see that message, so it has no thread.'],
    ['a system notice', { channel: general.id, message: notice }, 'Can\'t reply to a system message.'],
  ]) {
    assert.equal(await r.refused({ type: 'open-thread', ...message }, `the open-thread for ${what}`), reason, `the open-thread for ${what} is refused with its reason`);
    assert.ok(text(await r.part('thread')).includes(NO_THREAD), `no thread opens for ${what}`);
  }
  assert.equal(await tui.screen(), screen, 'the terminal is as it was after the four refusals');

  assert.deepEqual(w.slack.sent('conversations.replies').map((q) => q.fields.ts).filter((ts) => ts !== parent.ts), [], 'Slack was asked for no other thread\'s replies');
});

behavior('conversation/close-thread-refused', 'a close-thread while the terminal is busy, or naming a thread slk no longer shows, leaves the thread slk shows open and has the outcome refused with the reason', async (t) => {
  const s = await inTerminal(t, { workspace: twoThreads() });
  const { w, tui, r, general } = s;
  const parent = await openThread(s);
  const other = w.workspace.history('general').find((m) => m.text === 'Which van takes the stands?');
  await tui.until((now) => now.includes('I will bring the mounting kit.') && now.includes('esc close'), 'the thread in the terminal');

  // A thread slk no longer shows.
  assert.equal(await r.refused({ type: 'close-thread', channel: general.id, thread: other.ts }, 'the close-thread naming a thread slk does not show'), 'This thread is no longer open in slk, so nothing was sent.');
  assert.ok(await threadShown(r, general, parent), 'the thread slk shows stays open after a close-thread that names another');

  await busyInTurn(t, s, async (state) => {
    assert.equal(await r.refused({ type: 'close-thread', channel: general.id, thread: parent.ts }, `the close-thread while the terminal is ${state}`), BUSY[state], `${state}: the page's close-thread is refused in that state's words`);
  });

  // With the terminal free again the same request closes the thread.
  const id = await r.act({ type: 'close-thread', channel: general.id, thread: parent.ts });
  await until(async () => text(await r.part('thread')).includes(NO_THREAD), 'the thread closed once the terminal is free');
  assert.equal((await r.settled(id)).state, 'done');
});
