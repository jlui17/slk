// search-and-jump: slk's marks, channel mentions and pins, with slk gui
// serving and the page's requests made by hand.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { elements, noElementOf, notInDock, plain, served, shows, text, threadParent, withDock } from './byhand.mjs';

// The marks the page's list shows: [{ letter, where, at }], at as
// "<team> <channel>/<thread> <message>".
const marksOf = async (r) => [...(await r.part('marks')).matchAll(/<i data-letter="([^"]*)" data-where="([^"]*)" data-author="[^"]*" data-at="([^"]*)"/g)].map(([, letter, where, at]) => ({ letter, where: plain(where), at }));
const listed = async (r) => {
  await r.settled(await r.act({ type: 'marks-list' }));
  return marksOf(r);
};
// The place a row showed, as a delete names it.
const shown = (at) => {
  const [, team, channel, thread, message] = at.match(/^(\S*) ([^/]*)\/(\S*) (\S*)$/);
  return { team, channel, thread, message };
};

behavior('search-and-jump/mark-delete-names-the-place-its-row-showed', 'a delete-mark names the letter and the place the row showed: slk deletes the mark, an uppercase one from its database too, and the list no longer shows it; when the letter was set on another place since the list was drawn it is refused with "Mark A was set again in slk. The list shows where it is now." and nothing is deleted; when the mark is already gone, "Mark A is no longer set."', async (t) => {
  const { w, r, general, launch } = await served(t);
  const newest = w.workspace.history('general')[0];
  const saved = async () => (await w.cache('SELECT letter, channel_id FROM marks ORDER BY letter')).map((row) => `${row.letter} ${row.channel_id}`);
  const set = async (fields, what) => assert.equal((await r.settled(await r.act(fields))).state, 'done', what);
  await set({ type: 'set-channel-mark', channel: launch.id, letter: 'A' }, 'mark A is set on #launch');
  await set({ type: 'set-mark', channel: general.id, message: newest.ts, letter: 'b' }, 'mark b is set on a message of #general');
  const drawn = await listed(r);
  assert.deepEqual(drawn.map((m) => `${m.letter} ${m.where}`).sort(), ['A #launch', 'b #general'], 'the list shows both marks');
  await until(async () => (await saved()).includes(`A ${launch.id}`), 'mark A saved in slk\'s database');
  const [a, b] = [drawn.find((m) => m.letter === 'A'), drawn.find((m) => m.letter === 'b')];

  // The letter is set on another place after the list was drawn.
  await set({ type: 'set-channel-mark', channel: general.id, letter: 'A' }, 'mark A is set again, on #general');
  assert.equal(await r.refused({ type: 'delete-mark', letter: 'A', shown: shown(a.at) }, 'the delete of mark A at the place the row showed before it was set again'), 'Mark A was set again in slk. The list shows where it is now.');
  const now = await marksOf(r);
  assert.deepEqual(now.map((m) => `${m.letter} ${m.where}`).sort(), ['A #general', 'b #general'], 'nothing was deleted, and the list shows where mark A is now');
  assert.deepEqual(await saved(), [`A ${general.id}`], 'mark A is still saved, at its new place');
  // A place that never held the mark, and a row of another letter's place.
  assert.equal(await r.refused({ type: 'delete-mark', letter: 'A', shown: shown(b.at) }, 'the delete of mark A at the place of mark b'), 'Mark A was set again in slk. The list shows where it is now.');
  assert.equal(await r.refused({ type: 'delete-mark', letter: 'A', shown: { team: '', channel: '', thread: '', message: '' } }, 'the delete of mark A at no place'), 'Mark A was set again in slk. The list shows where it is now.');

  // The delete that names the place the list shows now is taken.
  const current = now.find((m) => m.letter === 'A');
  await set({ type: 'delete-mark', letter: 'A', shown: shown(current.at) }, 'the delete of mark A at the place its row shows is taken');
  await until(async () => !(await marksOf(r)).some((m) => m.letter === 'A'), 'mark A gone from the list, which is still open');
  await until(async () => (await saved()).length === 0, 'mark A gone from slk\'s database');
  assert.equal(await r.refused({ type: 'jump-to-mark', letter: 'A', from: shown(current.at) }, 'a jump to the deleted mark'), 'Mark A is not set.');
  assert.equal(await r.refused({ type: 'delete-mark', letter: 'A', shown: shown(current.at) }, 'a second delete of mark A'), 'Mark A is no longer set.');
  // The lowercase mark, which lives in slk's memory.
  await set({ type: 'delete-mark', letter: 'b', shown: shown(b.at) }, 'the delete of mark b at the place its row shows is taken');
  await until(async () => (await marksOf(r)).length === 0, 'the list empty');
  assert.equal(await r.refused({ type: 'delete-mark', letter: 'b', shown: shown(b.at) }, 'a second delete of mark b'), 'Mark b is no longer set.');
});

// The kiosk with the two channels the reader is not in, and in #general
// a message of ben's that mentions channels: #launch, #loading-dock by
// its name, #roof-deck under another channel's name, a channel Slack does
// not know written with a name, and a channel nobody knows.
const mentions = () => {
  const data = withDock();
  data.channels[0].messages.push({ from: 'ben', text: 'See <#C0LAUNCH|launch>, <#C0DOCK|loading-dock>, <#C0ROOF|announcements>, <#C0GONE|old-plans> and <#C0NOWHERE>.' });
  return data;
};
const mentioning = async (t) => {
  const s = await served(t, { workspace: mentions() }, notInDock);
  const { w, r } = s;
  s.message = w.workspace.history('general')[0];
  s.open = (mentioned, more = {}) => ({ type: 'open-mentioned-channel', channel: s.general.id, message: s.message.ts, mentioned, ...more });
  await until(async () => (await r.part('channel')).includes('data-channel="C0ROOF"'), 'the message and its mentions on the page');
  // The name the page's question would show for a mention: slk's own.
  s.named = async (id) => elements(await r.part('channel'), 'channel').find((el) => el.attributes['data-channel'] === id).attributes['data-name'];
  return s;
};
const ASK = 'You are not in that channel. slk joins it only after you confirm.';
const joins = (w) => w.slack.sent('conversations.join').map((q) => q.fields.channel);

// How often slk asked Slack what a channel is called.
const nameAsks = (w, id) => w.slack.asked('conversations.info').filter((q) => q.fields.channel === id).length;
const askNamed = (name) => `You are not in #${name}. slk joins it only after you confirm.`;

behavior('search-and-jump/a-mention-joins-nothing-until-the-reader-says-join', 'an open-mentioned-channel that carries no join, for a channel the reader is not in, joins nothing: for a channel slk has no name for, slk asks Slack once what it is called and refuses with "You are not in #loading-dock. slk joins it only after you confirm."; with the name known it refuses with "You are not in that channel. slk joins it only after you confirm." and asks Slack nothing more; when Slack does not know the channel the open fails with "Slack did not tell slk that channel\'s name (channel_not_found). Nothing was joined."; only the action sent again with the join flag and the name the question showed joins the channel and opens it', async (t) => {
  const s = await mentioning(t);
  const { w, r, general, open, extra: dock } = s;
  assert.equal(await s.named('C0DOCK'), '', 'before a click the mention carries no name of slk\'s for a channel slk does not know');
  const asked = nameAsks(w, 'C0DOCK');
  // The first click: slk asks Slack for the name, and says it with the refusal.
  assert.equal(await r.refused(open('C0DOCK'), 'the open-mentioned-channel with no join flag, the first for the channel'), askNamed('loading-dock'), 'the first open-mentioned-channel with no join is refused with the sentence the page asks on, naming the channel as Slack does');
  assert.equal(nameAsks(w, 'C0DOCK'), asked + 1, 'slk asked Slack once what the channel is called');
  assert.equal(await shows(r), general.id, 'slk stays on #general');
  const name = await until(async () => (await s.named('C0DOCK')) || '', 'the mention carrying the name Slack gave');
  assert.equal(name, 'loading-dock', 'the name the question shows is Slack\'s name for the channel');
  // With the name known slk asks Slack nothing more.
  for (const [what, more] of [['no join flag, as an old page sends it', {}], ['the join flag off', { join: false }], ['the join flag off and the channel\'s name', { join: false, name: 'loading-dock' }], ['no join flag and no name', { name: '' }]]) {
    assert.equal(await r.refused(open('C0DOCK', more), `the open-mentioned-channel with ${what}`), ASK, `an open-mentioned-channel with ${what} is refused with the sentence the page asks on`);
    assert.equal(await shows(r), general.id, 'slk stays on #general');
  }
  // A channel Slack does not know, written with a name.
  const gone = await r.settled(await r.act(open('C0GONE')), 'the open-mentioned-channel for a channel Slack does not know');
  assert.deepEqual([gone.state, gone.reason], ['failed', 'Slack did not tell slk that channel\'s name (channel_not_found). Nothing was joined.'], 'the open of a mention whose channel Slack will not name fails, saying why');
  await stays(async () => {
    await w.slack.sync();
    return dock.asked.length === 0 && joins(w).length === 0 && nameAsks(w, 'C0DOCK') === asked + 1;
  }, 'no join reaching Slack, and no second question about #loading-dock\'s name', 1000);

  const id = await r.act(open('C0DOCK', { join: true, name }));
  assert.equal((await r.settled(id, 'the outcome of the join the reader said yes to')).state, 'done', 'the action with the join flag and the name the question showed is taken');
  await until(async () => (await shows(r)) === 'C0DOCK', 'slk showing the channel it joined');
  await w.slack.sync();
  assert.deepEqual(joins(w), ['C0DOCK'], 'Slack was asked for one join, of that channel');
});

behavior('search-and-jump/the-join-question-names-the-channel-by-slks-name', 'a mention written under another channel\'s name gives the page no name while slk has none, never the label; the click has slk ask Slack what the channel is called, and the refusal the page asks on then names it as Slack does ("You are not in #roof-deck. slk joins it only after you confirm."), as the mention does from then on, still showing the label its author wrote; a join that carries a name is refused with "That mention calls the channel #a, but slk knows it as #b. Nothing was joined." unless the name is slk\'s own for the channel; one that carries no name for a channel slk has since learned the name of is refused with "slk now knows this channel as #b. Ask again."; the join under slk\'s own name joins that channel', async (t) => {
  const s = await mentioning(t);
  const { w, r, general, open, extra: dock } = s;
  assert.equal(await s.named('C0ROOF'), '', 'the mention written as #announcements gives the page no name while slk has none of its own, and never the label');
  const refusedAs = async (what, name, reason) => {
    assert.equal(await r.refused(open('C0ROOF', { join: true, name }), `the join under ${what}`), reason, `a join under ${what} is refused with its reason`);
    assert.equal(await shows(r), general.id, 'slk stays on #general');
  };
  // The click: slk asks Slack what the channel is called, once, and the
  // refusal the page asks on names it.
  const asked = nameAsks(w, 'C0ROOF');
  assert.equal(await r.refused(open('C0ROOF'), 'the click on the mention written as #announcements'), askNamed('roof-deck'), 'the refusal the page asks on names the channel as Slack does, not by the label');
  assert.equal(nameAsks(w, 'C0ROOF'), asked + 1, 'slk asked Slack once what the channel is called');
  await until(async () => (await s.named('C0ROOF')) === 'roof-deck', 'the mention written as #announcements giving the page slk\'s own name for the channel');
  const label = text((await r.part('channel')).match(/<button type="button" class="mention" data-channel="C0ROOF"[^>]*>[^<]*<\/button>/)[0]);
  assert.equal(label, '#announcements', 'the mention still shows the label its author wrote');
  await refusedAs('the label the author wrote', 'announcements', 'That mention calls the channel #announcements, but slk knows it as #roof-deck. Nothing was joined.');
  await refusedAs('another channel\'s name', 'loading-dock', 'That mention calls the channel #loading-dock, but slk knows it as #roof-deck. Nothing was joined.');
  await refusedAs('slk\'s name in other letters', 'Roof-Deck', 'That mention calls the channel #Roof-Deck, but slk knows it as #roof-deck. Nothing was joined.');
  await refusedAs('no name, as a question asked before slk learned it', '', 'slk now knows this channel as #roof-deck. Ask again.');
  await stays(async () => {
    await w.slack.sync();
    return dock.asked.length === 0 && joins(w).length === 0 && nameAsks(w, 'C0ROOF') === asked + 1;
  }, 'no join reaching Slack, and no second question about the channel\'s name', 1000);

  const id = await r.act(open('C0ROOF', { join: true, name: 'roof-deck' }));
  assert.equal((await r.settled(id, 'the outcome of the join under slk\'s own name')).state, 'done', 'the join under slk\'s own name for the channel is taken');
  await until(async () => (await shows(r)) === 'C0ROOF', 'slk showing the channel it joined');
  await w.slack.sync();
  assert.deepEqual(joins(w), ['C0ROOF'], 'Slack was asked to join the channel whose name the reader was shown');
});

behavior('search-and-jump/a-mention-opens-only-a-channel-the-message-names', 'an open-mentioned-channel is refused with "That message does not mention that channel, so nothing was opened." when the message it names does not mention that channel, and with "That channel isn\'t in this workspace, so nothing was opened." when the channel is not in this workspace; nothing is opened or joined', async (t) => {
  const { w, r, general, launch, open, extra: dock } = await mentioning(t);
  const other = threadParent(w);
  const NOT_MENTIONED = 'That message does not mention that channel, so nothing was opened.';
  for (const [what, fields, reason] of [
    ['a channel another message mentions', { ...open(launch.id), message: other.ts }, NOT_MENTIONED],
    ['a channel the reader is not in that another message mentions, with the join flag', { ...open('C0DOCK', { join: true, name: '' }), message: other.ts }, NOT_MENTIONED],
    ['a channel no message mentions', open('C0NOSUCH', { join: true, name: '' }), NOT_MENTIONED],
    ['the conversation the message is in', open(general.id), NOT_MENTIONED],
    ['a person the workspace has', open('U0BEN'), NOT_MENTIONED],
    ['no channel', open(''), NOT_MENTIONED],
    ['a channel that is not in this workspace', open('C0NOWHERE'), 'That channel isn\'t in this workspace, so nothing was opened.'],
    ['a channel that is not in this workspace, with the join flag', open('C0NOWHERE', { join: true, name: '' }), 'That channel isn\'t in this workspace, so nothing was opened.'],
  ]) {
    assert.equal(await r.refused(fields, `the open-mentioned-channel for ${what}`), reason, `an open-mentioned-channel for ${what} is refused with its reason`);
    assert.equal(await shows(r), general.id, `slk stays on #general after an open-mentioned-channel for ${what}`);
  }
  await stays(async () => {
    await w.slack.sync();
    return dock.asked.length === 0 && joins(w).length === 0;
  }, 'no join reaching Slack', 1000);
  // The channel the message does mention, which the reader is in, opens.
  assert.equal((await r.settled(await r.act(open(launch.id)))).state, 'done', 'the mention of #launch is taken');
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch');
});

behavior('search-and-jump/pins-rows-show-as-text', 'a pin shows its author, day and text, and "File" or "In a thread"; a bookmark shows its title, its site, its folder, and "Opens in slk" for one slk opens itself; each list has its count; an empty list says "No messages are pinned here." or "No bookmarks here."; every string is drawn as text, and a bookmark\'s link is kept for the page to open only when its scheme is a safe one', async (t) => {
  const { w, r, general, launch } = await served(t);
  const parent = threadParent(w);
  const reply = w.workspace.thread(general.id, parent.ts).at(-1);
  const home = `https://${w.workspace.team.domain}.slack.com`;
  const MARKUP = 'Keys are <b>under</b> the "mat" & <script>alert(1)</script>';
  const TITLE = 'Plan <i onclick=alert(2)>v2</i> "final"';
  await w.slack.answer('pins.list', (f) => (f.channel !== general.id ? undefined : {
    ok: true,
    items: [
      { type: 'message', created: 1700000300, channel: general.id, message: { type: 'message', user: 'U0BEN', ts: '1700000000.000100', text: MARKUP, permalink: `${home}/archives/${general.id}/p1700000000000100` } },
      { type: 'message', created: 1700000200, channel: general.id, message: { ...reply, permalink: `${home}/archives/${general.id}/p${reply.ts.replace('.', '')}?thread_ts=${parent.ts}` } },
      { type: 'file', created: 1700000100, file: { name: 'floor <u>plan</u>.pdf', title: 'Floor plan', permalink: `${home}/files/U0BEN/F0PLAN/floor-plan.pdf` } },
    ],
  }));
  await w.slack.answer('bookmarks.list', (f) => (f.channel_id !== general.id ? undefined : {
    ok: true,
    bookmarks: [
      { id: 'Bk1', title: TITLE, link: 'https://plans.example/v2?a=1&b="2"', type: 'link', rank: 'a' },
      { id: 'Bk2', title: 'The checklist', link: `${home}/archives/${launch.id}`, type: 'link', rank: 'b' },
      { id: 'Bk3', title: 'Suppliers <u>list</u>', type: 'folder', rank: 'c' },
      { id: 'Bk4', title: 'Carpenter', link: 'https://carpenter.example/', type: 'link', rank: 'd', parent_id: 'Bk3' },
      { id: 'Bk5', title: 'Click me', link: 'javascript:alert(document.cookie)', type: 'link', rank: 'e' },
      { id: 'Bk6', title: 'A data page', link: 'data:text/html,<script>alert(4)</script>', type: 'link', rank: 'f' },
    ],
  }));
  await r.settled(await r.act({ type: 'pins-list', channel: general.id }));
  const html = await until(async () => {
    const part = await r.part('pins');
    return part.includes('data-list="bookmarks" data-state="ready"') && part.includes('data-list="pins" data-state="ready"') && part.includes('Carpenter') && part;
  }, 'the pins and the bookmarks, read from Slack');
  const [pins, bookmarks] = html.split('<section class="plist" data-list="bookmarks"');
  const rowsIn = (section) => section.split('<div class="prow"').slice(1).map((row) => ({ words: text(`<div${row}`), html: `<div class="prow"${row}`, el: elements(`<div class="prow"${row}`, 'pins')[0] }));

  const pinRows = rowsIn(pins);
  assert.equal(pinRows.length, 3, 'three pins');
  assert.ok(text(pins).includes('Pins 3'), `the pins' count: ${text(pins).slice(0, 80)}`);
  assert.ok(pinRows[0].words.includes('ben') && pinRows[0].words.includes(MARKUP), `a pin shows its author and its text as typed: ${pinRows[0].words}`);
  assert.ok(!pinRows[0].words.includes('In a thread') && !pinRows[0].words.includes('File'), 'a pinned message outside a thread carries neither tag');
  assert.ok(pinRows[1].words.includes('In a thread') && pinRows[1].words.includes(reply.text) && pinRows[1].words.includes('Today'), `a pinned reply says "In a thread", with its day: ${pinRows[1].words}`);
  assert.ok(pinRows[2].words.includes('File') && pinRows[2].words.includes('floor <u>plan</u>.pdf'), `a pinned file says "File", with its name as typed: ${pinRows[2].words}`);

  const marks = rowsIn(bookmarks);
  assert.ok(text(`<section${bookmarks}`).includes(`Bookmarks ${marks.length}`), 'the bookmarks\' count is the number of rows');
  const row = (title) => marks.find((m) => m.words.includes(title));
  assert.ok(row(TITLE).words.includes('plans.example'), `a bookmark shows its title as typed and its site: ${row(TITLE).words}`);
  assert.equal(row(TITLE).el.attributes['data-href'], 'https://plans.example/v2?a=1&b="2"', 'a web link is kept, as it was written');
  assert.ok(row('The checklist').words.includes('Opens in slk'), `a link into this workspace says "Opens in slk": ${row('The checklist').words}`);
  assert.ok(row('Carpenter').words.includes('Suppliers <u>list</u>'), `a bookmark in a folder shows the folder's title as typed: ${row('Carpenter').words}`);
  for (const title of ['Click me', 'A data page']) {
    assert.ok(row(title), `the bookmark "${title}" is listed`);
    assert.equal(row(title).el.attributes['data-href'], '', `the link of "${title}", whose scheme is not a safe one, is not kept for the page to open`);
    assert.ok(!row(title).words.includes('Opens in slk'), `and slk does not open "${title}" itself`);
  }
  noElementOf(html, 'pins');
  for (const el of elements(html, 'pins')) assert.ok(!['a', 'script', 'iframe', 'img'].includes(el.name) && !('href' in el.attributes) && !('src' in el.attributes), `the pins part holds no link or loaded thing of its own: ${el.html}`);

  // A conversation with neither.
  await r.act({ type: 'open-conversation', channel: launch.id });
  await until(async () => (await shows(r)) === launch.id, 'slk showing #launch');
  await r.settled(await r.act({ type: 'pins-list', channel: launch.id }));
  const empty = await until(async () => {
    const part = await r.part('pins');
    return part.includes(`data-channel="${launch.id}"`) && !part.includes('data-state="loading"') && part;
  }, 'the pins of #launch');
  assert.ok(text(empty).includes('Pins 0 No messages are pinned here.') && text(empty).includes('Bookmarks 0 No bookmarks here.'), `empty lists say so, with their counts: ${text(empty)}`);
});
