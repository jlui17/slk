// A response that does not end is read as it arrives: slk gui's event
// stream stays open for as long as the page does, so app.http, which
// answers when a response ends, never answers for it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { until } from '../behavior.mjs';
import { world } from '../world.mjs';

test('a stream is read as it arrives: its head, each line slk has sent so far, a line that comes later, and no longer than the wait given', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const headers = await app.pageHeaders();

  const stream = await app.stream({ path: '/events', headers });
  assert.equal(stream.status, 200);
  assert.match(stream.headers['content-type'], /^text\/event-stream/);
  await stream.until((lines) => lines.includes('event: commit'), 'the first commit');
  assert.equal(stream.lines[0], 'retry: 250');
  assert.equal(stream.ended, false, 'the stream is still open');

  // What slk sends after a change comes while the same stream is read.
  const before = stream.lines.length;
  await w.workspace.post('general', { from: 'ben', text: 'the crate is at the dock' });
  const later = await stream.until((lines) => lines.slice(before).find((line) => line.startsWith('data: {')), 'a frame after the message');
  assert.notEqual(later, stream.lines[2], 'the versions moved');

  // A wait ends at its bound, and says what did not come and what did.
  const started = Date.now();
  await assert.rejects(stream.until((lines) => lines.includes('event: never'), 'a frame slk never sends', 300), /read for 0\.3 s and a frame slk never sends did not come\. Its last lines:\n[\s\S]*event: commit/);
  assert.ok(Date.now() - started < 2000, 'the wait ended at its bound');

  stream.close();
  await until(() => stream.ended, 'the stream closed from this end');
  await assert.rejects(stream.until((lines) => lines.includes('event: never'), 'a frame slk never sends'), /the stream ended before a frame slk never sends/);

  // A stream a test leaves open is closed with its world.
  const left = await app.stream({ path: '/events', headers });
  t.after(() => assert.equal(left.ended, true, 'the world closed the stream the test left open'));
});

test('a stream slk refuses answers its status and ends, and one whose head does not come is given up at the bound', async (t) => {
  const w = await world(t);
  const app = await w.gui();

  const refused = await app.stream({ path: '/events' });
  assert.equal(refused.status, 404, 'no cookie, no stream');
  await until(() => refused.ended, 'the refused stream ended');

  // slk held still answers nothing: the request is given up, not waited on.
  const headers = await app.pageHeaders();
  const held = `kill -STOP "$(cat ${w.paths.work}/gui.pid)"`;
  await w.exec(['sh', '-c', held]);
  t.after(() => w.exec(['sh', '-c', held.replace('-STOP', '-CONT')], { allowFail: true }));
  const started = Date.now();
  await assert.rejects(app.stream({ path: '/events', headers }, 500), /\/events sent no head of an answer within 0\.5 s/);
  assert.ok(Date.now() - started < 3000, 'the request ended at its bound');
  await w.exec(['sh', '-c', held.replace('-STOP', '-CONT')]);
  const again = await app.stream({ path: '/events', headers });
  assert.equal(again.status, 200);
  again.close();
});
