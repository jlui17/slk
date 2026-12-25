// list: what the page may not do while the terminal is busy, and what
// slk refuses of a direct message. slk runs in a terminal, driven by its
// keys and read by its screen; the page's requests are made by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { BUSY, busyInTurn, esc, heldOpen, inTerminal, mode, ownNewest, shows } from './byhand.mjs';

const opens = (w) => w.slack.sent('conversations.open').length;

behavior('list/open-conversation-refused-while-terminal-busy', 'while the terminal is writing a message, editing one, uploading a file, or has a prompt or picker open, an open-conversation opens nothing, leaves the terminal as it was, and is refused with the sentence for that state', async (t) => {
  const s = await inTerminal(t, { workspace: ownNewest(kiosk()) });
  const { w, r, launch } = s;
  const asked = () => w.slack.sent('conversations.history').filter((q) => q.fields.channel === launch.id).length;
  await busyInTurn(t, s, async (state) => {
    assert.equal(await r.refused({ type: 'open-conversation', channel: launch.id }, `the open-conversation while the terminal is ${state}`), BUSY[state], `${state}: the page's open-conversation is refused in that state's words`);
  });
  await w.slack.sync();
  assert.equal(asked(), 0, 'slk never asked Slack for #launch\'s messages');
  // With the terminal free the same request opens it.
  await r.act({ type: 'open-conversation', channel: launch.id });
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch once the terminal is free');
});

behavior('list/switch-refused', 'a switch-workspace slk should not make leaves slk and the terminal as they were and is refused: "slk is not signed in to that workspace, so nothing was switched." for a workspace slk is not signed in to, and "slk has switched to another workspace, so nothing was done." from a page that names a workspace slk has left', async (t) => {
  const s = await inTerminal(t);
  const { w, tui, r, general } = s;
  const team = w.workspace.team.id;
  const screen = await tui.screen();
  for (const [what, fields, reason] of [
    ['a workspace slk is not signed in to', { to: 'T0NOWHERE' }, 'slk is not signed in to that workspace, so nothing was switched.'],
    ['no workspace', { to: '' }, 'slk is not signed in to that workspace, so nothing was switched.'],
    ['a workspace, from a page that names one slk has left', { to: team, team: 'T0LEFT' }, 'slk has switched to another workspace, so nothing was done.'],
    ['a workspace slk is not signed in to, from a page that names one slk has left', { to: 'T0NOWHERE', team: 'T0LEFT' }, 'slk has switched to another workspace, so nothing was done.'],
  ]) assert.equal(await r.refused({ type: 'switch-workspace', ...fields }, `the switch-workspace to ${what}`), reason, `a switch-workspace to ${what} is refused with its reason`);
  assert.equal(await shows(r), general.id, 'slk shows what it showed');
  assert.equal(await tui.screen(), screen, 'and the terminal is as it was');
});

// The kiosk with seven more people, each with a message in #launch, so
// that a group can be too large.
const crowd = () => {
  const k = kiosk();
  for (const name of ['dev', 'eli', 'fay', 'gus', 'hal', 'ida', 'jon']) k.users.push({ id: `U0${name.toUpperCase()}`, name, real_name: `${name[0].toUpperCase()}${name.slice(1)} Kiosk` });
  for (const u of k.users.slice(3)) k.channels[1].messages.push({ from: u.name, text: `${u.name} is here.` });
  return k;
};

behavior('list/open-direct-message-refusals', 'an open-direct-message that names nobody, more than eight people, fewer names than people, a person twice, a person slk does not know, the reader in a group, a name that is not slk\'s name for that id, or another workspace, or that comes while the terminal is busy or another open is still on its way, does not call Slack and is refused with its sentence', async (t) => {
  const s = await inTerminal(t, { workspace: crowd() });
  const { w, tui, r, general, launch } = s;
  // slk learns the people from #launch, where each of them wrote.
  await r.act({ type: 'open-conversation', channel: launch.id });
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch');
  await r.act({ type: 'open-conversation', channel: general.id });
  await until(async () => (await shows(r)) === general.id, 'slk showing #general again');
  const everyone = w.workspace.users.filter((u) => u.id !== w.workspace.self);
  const dm = (people, more = {}) => ({ type: 'open-direct-message', users: people.map((u) => u.id), names: people.map((u) => u.name), ...more });
  const [ben, cleo] = [w.workspace.user('ben'), w.workspace.user('cleo')];
  const ana = w.workspace.user('ana');

  assert.equal(everyone.length, 9, 'the workspace has nine people beside the reader');
  for (const [what, fields, reason] of [
    ['nobody', dm([]), 'Choose someone to message.'],
    ['more than eight people', dm(everyone), 'A group message holds 8 people besides you at most.'],
    ['fewer names than people', { ...dm([ben, cleo]), names: ['ben'] }, 'The page did not name everyone, so nothing was opened.'],
    ['a person twice', dm([ben, ben]), 'Each person can be chosen once, so nothing was opened.'],
    ['a person slk does not know', dm([{ id: 'U0NOBODY', name: 'nobody' }]), 'slk does not know that person, so nothing was opened.'],
    ['the reader in a group', dm([ana, ben]), 'You are in every group message already, so nothing was opened.'],
    ['a name that is not slk\'s name for that id', { ...dm([cleo]), names: ['ben'] }, 'slk calls that person cleo, not ben, so nothing was opened. Check who you chose.'],
    ['a name that is not slk\'s, for the second of two', { ...dm([ben, cleo]), names: ['ben', 'Cleo Marsh the second'] }, 'slk calls that person cleo, not Cleo Marsh the second, so nothing was opened. Check who you chose.'],
    ['a person, from a page showing another workspace', dm([cleo], { team: 'T0ELSEWHERE' }), 'slk has switched to another workspace, so nothing was done.'],
  ]) assert.equal(await r.refused(fields, `the open-direct-message for ${what}`), reason, `an open-direct-message for ${what} is refused with its reason`);

  // While the terminal is busy: a picker open, and a message being written.
  await tui.keys('C-t');
  await tui.until((screen) => screen.includes('Switch Channel'), 'the finder');
  assert.equal(await r.refused(dm([cleo]), 'the open-direct-message while the terminal has a picker open'), BUSY.picker);
  await esc(tui);
  await tui.until((screen) => !screen.includes('Switch Channel'), 'the finder closed');
  await tui.keys('i');
  await tui.type('half a thought');
  await tui.until((screen) => mode(screen) === 'INSERT' && screen.includes('half a thought'), 'half a message in the terminal\'s box');
  assert.equal(await r.refused(dm([cleo]), 'the open-direct-message while the terminal is writing'), BUSY.writing);
  await esc(tui);
  await stays(async () => {
    await w.slack.sync();
    return opens(w) === 0;
  }, 'no conversations.open for a refused open-direct-message', 1000);

  // Another open is still on its way: Slack holds its answer.
  const answer = await heldOpen(t, w);
  const first = await r.act(dm([cleo]));
  await r.pending(first, 'the outcome of the first open-direct-message');
  await until(() => answer.asked() === 1, 'slk asking Slack to open the conversation with cleo');
  assert.equal(await r.refused(dm([ben]), 'the open-direct-message while another open is on its way'), 'slk is still opening another conversation. Try again in a moment.');
  answer.letGo();
  assert.equal((await r.settled(first)).state, 'done', 'the first open lands');
  await until(async () => (await r.part('list')).includes('data-id="D0CLEO"'), 'the conversation that was opened in the list');
  await w.slack.sync();
  assert.deepEqual(w.slack.sent('conversations.open').map((q) => q.fields.users), [cleo.id], 'Slack was asked for the first open alone');
});

behavior('list/open-direct-message-busy-on-landing', 'when Slack answers an open-direct-message while the reader is writing in the terminal, slk does not switch: the terminal keeps its conversation and its text, the new conversation joins the list, and the outcome is done saying "Opened the conversation with NAME. slk did not switch to it because you are busy in the terminal."', async (t) => {
  const s = await inTerminal(t);
  const { w, tui, r, general } = s;
  const cleo = w.workspace.user('cleo');
  const answer = await heldOpen(t, w);
  const id = await r.act({ type: 'open-direct-message', users: [cleo.id], names: [cleo.name] });
  await r.pending(id, 'the outcome of the open-direct-message, until Slack answers');
  await until(() => answer.asked() === 1, 'slk asking Slack to open the conversation with cleo');

  // The reader starts writing in the terminal, then Slack answers.
  await tui.keys('i');
  await tui.type('half a thought');
  const writing = await tui.until((screen) => mode(screen) === 'INSERT' && screen.includes('half a thought'), 'half a message in the terminal\'s box');
  answer.letGo();
  const landed = await r.settled(id, 'the outcome of the open-direct-message that landed on a busy terminal');
  assert.deepEqual(landed, { id, state: 'done', reason: 'Opened the conversation with cleo. slk did not switch to it because you are busy in the terminal.' }, `the open that landed on a busy terminal is done, saying slk did not switch: ${landed.state} "${landed.reason}"`);
  assert.equal(await shows(r), general.id, 'slk still shows #general');
  const after = await tui.screen();
  assert.ok(mode(after) === 'INSERT' && after.includes('half a thought'), 'the terminal keeps its text and its mode');
  assert.equal(after.split('\n')[1], writing.split('\n')[1], 'and its conversation');
  // The list holds the conversation slk said it opened.
  await until(async () => (await r.part('list')).includes('data-id="D0CLEO"'), 'the new conversation in the list').catch(async (e) => {
    throw new Error(`${e.message}. The list's rows: ${[...(await r.part('list')).matchAll(/data-id="([^"]*)"/g)].map((m) => m[1]).join(', ')}`);
  });
});
