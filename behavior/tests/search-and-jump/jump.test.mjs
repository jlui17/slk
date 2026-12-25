// search-and-jump: Jump and the search of messages, with slk gui serving
// and the page's requests made by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { asks, held, jumpFed, NOT_THE_PAGE, notInDock, reader, served, shows, started, withDock } from './byhand.mjs';

const NO_SUCH = 'slk has no such conversation in this workspace, so nothing was opened.';
const channelSearches = (w) => w.slack.sent('edge:channels/search').map((q) => q.fields.query);
const rowsOf = (answer) => JSON.parse(answer.body).rows.map((row) => row.id);

behavior('search-and-jump/jump-ask-of-slack-is-a-guarded-post', 'a POST /jump?q=dock from another origin, with no Origin and Sec-Fetch-Site: cross-site, or under another Host answers 403, and one whose body type is not JSON 415; a GET /jump answers 200 from slk\'s own list, with remote=1 in its query or not; none of them reaches Slack, and only the page\'s own POST does', async (t) => {
  const { w, r } = await served(t, { workspace: withDock() }, notInDock);
  await jumpFed(r);
  for (const [what, options, status] of NOT_THE_PAGE) {
    const got = await asks(r, '/jump?q=dock', {}, options);
    assert.equal(got.status, status, `a POST /jump ${what} answers ${status}: ${got.body}`);
    assert.ok(!got.body.includes('C0DOCK'), `a POST /jump ${what} answers no row Slack found`);
  }
  for (const path of ['/jump?q=dock', '/jump?q=dock&remote=1', '/jump?q=la&remote=1', '/jump?remote=1&q=dock&pinned=1']) {
    const got = await asks(r, path, undefined, { method: 'GET' });
    assert.equal(got.status, 200, `GET ${path} answers 200`);
    assert.ok(!rowsOf(got).includes('C0DOCK'), `GET ${path} answers from slk's own list, without the channel only Slack knows: ${got.body}`);
  }
  assert.deepEqual(rowsOf(await asks(r, '/jump?q=la', undefined, { method: 'GET' })), ['C0LAUNCH'], 'a GET finds #launch in slk\'s own list');
  await stays(async () => {
    await w.slack.sync();
    return channelSearches(w).length === 0;
  }, 'no search of channels reaching Slack', 1000);

  // The page's own POST asks Slack, once.
  const own = await asks(r, '/jump?q=dock', {});
  assert.equal(own.status, 200, `the page's own POST answers 200: ${own.body}`);
  assert.deepEqual(rowsOf(own), ['C0DOCK'], 'and holds the channel Slack found');
  await w.slack.sync();
  assert.deepEqual(channelSearches(w), ['dock'], 'Slack was asked once, for what the page typed');
});

behavior('search-and-jump/jump-joins-a-channel-the-reader-is-not-in', 'a jump to a channel Slack found that the reader is not in sends Slack one conversations.join for it; the outcome is pending until Slack answers; then slk shows the channel, the channel is in the list and the outcome is done', async (t) => {
  const { w, r, general, extra: dock } = await served(t, { workspace: withDock() }, notInDock);
  await jumpFed(r);
  const found = JSON.parse((await asks(r, '/jump?q=dock', {})).body).rows;
  assert.deepEqual(found.map((row) => [row.id, row.group]), [['C0DOCK', 'other']], 'Jump lists the channel Slack found among those the reader is not in');
  assert.ok(found[0].html.includes('Not joined'), `its row says so: ${found[0].html}`);
  assert.ok(!(await r.part('list')).includes('data-id="C0DOCK"'), 'the channel is not in the list yet');

  dock.held = held(t);
  const id = await r.act({ type: 'jump', channel: 'C0DOCK' });
  await r.pending(id, 'the jump\'s outcome while Slack has not answered the join');
  await until(() => dock.asked.length === 1, 'slk asking Slack to join the channel');
  assert.equal(await shows(r), general.id, 'slk stays on #general until Slack answers');
  dock.held.letGo();
  assert.deepEqual(await r.settled(id, 'the jump\'s outcome once Slack answered the join'), { id, state: 'done', reason: '' });
  await until(async () => (await shows(r)) === 'C0DOCK', 'slk showing the channel it joined');
  await until(async () => (await r.part('list')).includes('data-id="C0DOCK"'), 'the joined channel in the list');
  await w.slack.sync();
  assert.deepEqual(w.slack.sent('conversations.join').map((q) => q.fields.channel), ['C0DOCK'], 'Slack was asked for one join, of that channel');
});

behavior('search-and-jump/jump-opens-only-what-slk-or-its-search-found', 'a jump naming a conversation slk\'s finder does not hold and no ask of Slack from this page found (a channel Slack knows but the page never searched for, an unknown id, or no id) is refused with "slk has no such conversation in this workspace, so nothing was opened."; nothing is joined and slk stays where it was', async (t) => {
  const { w, r, general, extra: dock } = await served(t, { workspace: withDock() }, notInDock);
  await jumpFed(r);
  // The page searched Slack for another channel than the one it then names.
  assert.deepEqual(rowsOf(await asks(r, '/jump?q=roof', {})), ['C0ROOF'], 'the page\'s search of Slack found #roof-deck');
  for (const [what, channel] of [['a channel Slack knows but the page never searched for', 'C0DOCK'], ['an id nobody knows', 'C0NOSUCH'], ['a person\'s id', 'U0BEN'], ['no id', '']]) {
    assert.equal(await r.refused({ type: 'jump', channel }, `the jump naming ${what}`), NO_SUCH, `a jump naming ${what} is refused with its reason`);
    assert.equal(await shows(r), general.id, `slk stays on #general after a jump naming ${what}`);
  }
  await stays(async () => {
    await w.slack.sync();
    return dock.asked.length === 0 && w.slack.sent('conversations.join').length === 0;
  }, 'no join reaching Slack', 1000);
  // What the page's search found, slk opens.
  const id = await r.act({ type: 'jump', channel: 'C0ROOF' });
  assert.equal((await r.settled(id)).state, 'done', 'a jump to the channel the search found is taken');
  assert.deepEqual(dock.asked, ['C0ROOF'], 'and joins that channel alone');
});

behavior('search-and-jump/search-is-a-guarded-post', '/search answers 405 to a GET; 403 to a POST from another origin, under another Host, or cross-site with no Origin; 415 to a body that is not JSON; 409 "slk has switched to another workspace, so nothing was searched." to the page\'s own POST naming another workspace; 400 "Type what to search for." to an empty query; and 503 "slk is not ready to search yet. Try again in a moment." before slk is ready; in none of these does a request reach Slack', async (t) => {
  const w = await world(t);
  const app = await w.gui();
  const team = w.workspace.team.id;
  const searches = () => w.slack.sent('search.messages').map((q) => q.fields.query);
  // Before any page reads slk, it is not ready to search.
  const early = { w, app, headers: await app.pageHeaders(), prefix: '', base: {} };
  assert.deepEqual(await asks(early, '/search', { team, query: 'checklist' }), { status: 503, body: 'slk is not ready to search yet. Try again in a moment.' }, 'a search before slk is ready');

  const r = await reader(w, app);
  await until(async () => (await shows(r)) === w.workspace.channel('general').id, 'slk showing #general');
  await started(w);
  await until(async () => (await asks(r, '/search', { team, query: '' })).status !== 503, 'slk ready to search');
  for (const [what, options, status] of NOT_THE_PAGE) {
    const got = await asks(r, '/search', { team, query: 'checklist' }, options);
    assert.equal(got.status, status, `a POST /search ${what} answers ${status}: ${got.body}`);
    assert.ok(!got.body.includes('checklist'), `a POST /search ${what} answers no result`);
  }
  assert.equal((await asks(r, '/search', undefined, { method: 'GET' })).status, 405, 'a GET /search answers 405');
  assert.equal((await asks(r, '/search?team=T0KIOSK&query=checklist', undefined, { method: 'GET' })).status, 405, 'a GET /search with the query in its address answers 405');
  assert.deepEqual(await asks(r, '/search', { team: 'T0ELSEWHERE', query: 'checklist' }), { status: 409, body: 'slk has switched to another workspace, so nothing was searched.' }, 'a search naming another workspace');
  assert.deepEqual(await asks(r, '/search', { team: '', query: 'checklist' }), { status: 409, body: 'slk has switched to another workspace, so nothing was searched.' }, 'a search naming no workspace');
  assert.deepEqual(await asks(r, '/search', { team, query: '' }), { status: 400, body: 'Type what to search for.' }, 'a search for nothing');
  await stays(async () => {
    await w.slack.sync();
    return searches().length === 0;
  }, 'no search of messages reaching Slack', 1000);

  // The page's own POST searches Slack, once.
  const own = await asks(r, '/search', { team, query: 'checklist' });
  assert.equal(own.status, 200, `the page's own search answers 200: ${own.body}`);
  const found = JSON.parse(own.body);
  assert.deepEqual([found.team, found.count], [team, 1], 'and finds the one message that holds the word');
  assert.ok(found.html.includes('data-channel="C0LAUNCH"'), `in #launch: ${found.html}`);
  await w.slack.sync();
  assert.deepEqual(searches(), ['checklist'], 'Slack was asked once, for what the page typed');
});
