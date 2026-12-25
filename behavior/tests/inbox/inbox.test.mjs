// inbox: the Inbox's rows and what the page may do to them, with slk gui
// serving and the page's requests made by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { doneMarks, inboxRows, pick, rowOf, served, shows } from './byhand.mjs';

behavior('inbox/done-refused-when-row-changed', 'an inbox-done that names an older ask than the row holds now is refused with "That row changed since the page showed it, so nothing was done."; inbox_done gains nothing and the row stays in Waiting with the newer ask; a done on the row as it shows now is taken', async (t) => {
  const { w, r, launch } = await served(t);
  await w.workspace.post('launch', { from: 'ben', text: '<@U0ANA> can you sign for the banner?' });
  const older = await rowOf(r, launch.id, 'sign for the banner');
  assert.equal(older.group, 'waiting', 'the mention waits for the reader');
  // A newer ask arrives on the row before the page's done reaches slk.
  await w.workspace.post('launch', { from: 'cleo', text: '<@U0ANA> and the paint, today?' });
  const newer = await rowOf(r, launch.id, 'and the paint');
  assert.notEqual(newer.ask, older.ask, 'the row holds the newer ask');

  const CHANGED = 'That row changed since the page showed it, so nothing was done.';
  for (const [what, ask] of [['the older ask', older.ask], ['no ask', ''], ['an ask the row never held', '1.000100'], ['a later ask than the row holds', '9999999999.000100']]) {
    assert.equal(await r.refused({ type: 'inbox-done', ...pick(newer), ask }, `the inbox-done naming ${what}`), CHANGED, `an inbox-done naming ${what} is refused with its reason`);
  }
  assert.deepEqual(await doneMarks(w), [], 'inbox_done gained nothing');
  const still = (await inboxRows(r)).find((row) => row.channel === launch.id);
  assert.deepEqual([still.group, still.ask], ['waiting', newer.ask], 'the row stays in Waiting with the newer ask');

  // The row as it shows now.
  const id = await r.act({ type: 'inbox-done', ...pick(newer) });
  assert.deepEqual(await r.settled(id), { id, state: 'done', reason: '' }, 'a done on the row as it shows now is taken');
  await until(async () => !(await inboxRows(r)).some((row) => row.channel === launch.id && row.group === 'waiting'), 'the row gone from Waiting');
  assert.deepEqual(await doneMarks(w), [`${launch.id}  ${newer.ask}`], 'inbox_done holds the row with the ask the reader saw');
});

behavior('inbox/one-workspace', 'an Inbox action that names another workspace than the one slk shows is refused with "slk has switched to another workspace, so nothing was done.", and nothing is read or written: no mark, no move, and no read of the Activity feed by an inbox-fetch', async (t) => {
  const READ = t.name.match(/inbox-\w+etch/)[0];
  const { w, r, general, launch } = await served(t);
  await w.workspace.post('launch', { from: 'ben', text: '<@U0ANA> can you sign for the banner?' });
  const row = await rowOf(r, launch.id, 'sign for the banner');
  await w.slack.sync();
  const reads = () => w.slack.sent('activity.feed').length;
  const before = reads();
  const ELSEWHERE = 'slk has switched to another workspace, so nothing was done.';
  for (const team of ['T0ELSEWHERE', '']) {
    assert.equal(await r.refused({ type: 'inbox-done', ...pick(row), team }, `the inbox-done naming the workspace "${team}"`), ELSEWHERE);
    assert.equal(await r.refused({ type: 'inbox-open', ...pick(row), team }, `the inbox-open naming the workspace "${team}"`), ELSEWHERE);
    await r.act({ type: READ, team });
  }
  await stays(async () => {
    await w.slack.sync();
    return reads() === before && (await shows(r)) === general.id;
  }, 'no read of the Activity feed, and slk on #general', 1000);
  assert.deepEqual(await doneMarks(w), [], 'no mark was written');
  assert.equal((await inboxRows(r)).find((x) => x.channel === launch.id)?.group, 'waiting', 'the row still waits');

  // The same three from the page of the workspace slk shows are taken.
  await r.act({ type: READ });
  await w.slack.until(() => reads() === before + 1, 'slk reading the Activity feed for the page of its own workspace');
  assert.equal((await r.settled(await r.act({ type: 'inbox-done', ...pick(row) }))).state, 'done', 'the done from the workspace slk shows is taken');
});
