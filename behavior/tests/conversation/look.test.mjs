// conversation, "Reading on the page": a page reports what someone is
// looking at (look), and slk marks read what arrives there. slk runs in
// a terminal that has no focus, in a herdr pane whose tab is viewed; the
// page's reports are made by hand, and the read marks are what Slack
// gets.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { herdrFor, inTerminal, marks, openThread, reader, shows, text } from './byhand.mjs';

// slk's wait before a read mark goes out is 5 s: a mark that must not
// come is waited for this long.
const PAST_THE_WAIT = 6500;

// watched is a terminal's slk in a herdr pane whose tab is viewed, with
// no focus (inside the harness's terminal slk has none until it is told
// so), its page read by one reader. It answers, beside the world:
//   look(seen, page, team)   the page's report: the columns whose newest
//                            message is on screen, "<channel>/" or
//                            "<channel>/<thread>"
//   arrives(words, thread)   a message from someone else in #general
//   since()                  the read marks Slack got since watched()
//   noMark(what)             holds while no further mark comes, past
//                            slk's wait
//   marked(mark, what)       waits for exactly that one further mark
async function watched(t) {
  const s = await inTerminal(t, undefined, (w) => herdrFor(w));
  const { w, r, general } = s;
  s.herdr = s.extra;
  await s.herdr.until(() => s.herdr.sent('events.subscribe').length, 'slk\'s subscription to herdr\'s events');
  s.look = (seen, page = 'reader', team = w.workspace.team.id, by = r) => by.act({ type: 'look', page, seen, team });
  s.arrives = (words, thread) => w.workspace.post('general', { from: 'ben', text: words, thread });
  const from = w.slack.requests.length;
  let counted = 0;
  s.since = () => marks(w, from);
  s.noMark = (what, ms = PAST_THE_WAIT) =>
    stays(() => {
      const got = s.since().slice(counted);
      if (got.length) throw new Error(`${what}: Slack got ${got.join(', ')}`);
      return true;
    }, what, ms);
  s.marked = async (mark, what) => {
    await w.slack.until(() => s.since().length > counted, what, 14_000);
    await w.slack.sync();
    assert.deepEqual(s.since().slice(counted), [mark], what);
    counted = s.since().length;
  };
  s.here = `${general.id}/`;
  s.mark = (m) => `conversations.mark ${general.id} ${m.ts}`;
  return s;
}

behavior('conversation/looked-at-arrival-marked-read', 'with the terminal without focus and a page\'s last look naming the conversation or the thread slk shows, a message from someone else that arrives there is marked read after slk\'s 5 s wait, by one read mark for that arrival: conversations.mark for the conversation, subscriptions.thread.mark for the thread; with two pages either one looking is enough; a thread opened from the page is marked read the same way once a page shows it', async (t) => {
  const s = await watched(t);
  const { w, r, general } = s;

  // The conversation.
  await s.look([s.here]);
  const posted = Date.now();
  const first = await s.arrives('The van is outside.');
  await s.marked(s.mark(first), 'one read mark for the arrival in the conversation a page looks at');
  assert.ok(Date.now() - posted > 4000, `the mark came after slk's wait, not at once (${Date.now() - posted} ms)`);

  // Two pages: one sees nothing, the other the conversation.
  await s.look([]);
  await s.look([s.here], 'second');
  const second = await s.arrives('Parking is full.');
  await s.marked(s.mark(second), 'one read mark for an arrival that one of two pages looks at');

  // A thread opened from the page, shown by a page.
  const parent = await openThread(s);
  const thread = `${general.id}/${parent.ts}`;
  const newest = w.workspace.thread(general.id, parent.ts).at(-1);
  await s.look([s.here, thread]);
  await s.marked(`subscriptions.thread.mark ${general.id} ${parent.ts} ${newest.ts}`, 'one read mark for the thread opened from the page, once a page shows it');

  // An arrival in the thread.
  await s.look([s.here, thread]);
  const reply = await s.arrives('Nine works for the dock too.', parent.ts);
  await s.marked(`subscriptions.thread.mark ${general.id} ${parent.ts} ${reply.ts}`, 'one read mark for the arrival in the thread a page looks at');
  assert.ok(text(await r.part('thread')).includes('Nine works for the dock too.'), 'the reply is on the page');
});

behavior('conversation/no-look-waits-for-focus', 'with the terminal without focus, a message that arrives in the conversation slk shows while the page has sent no look, one with seen empty, one naming only the thread, one naming another conversation, or one naming another workspace, is not marked read; when the terminal gets focus it sends the one mark', async (t) => {
  const s = await watched(t);
  const { w, tui, general, launch } = s;

  // No look at all.
  await s.arrives('The van is outside.');
  await s.noMark('no read mark for an arrival while no page has reported a look');

  // Looks that do not name the place of the arrival in this workspace.
  const parent = w.workspace.history('general').find((m) => m.reply_count);
  await s.look([], 'sees-nothing');
  await s.look([`${general.id}/${parent.ts}`], 'thread-only');
  await s.look([`${launch.id}/`], 'another-conversation');
  await s.look([s.here], 'another-workspace', 'T0ELSEWHERE');
  const newest = await s.arrives('Parking is full.');
  await s.noMark('no read mark for an arrival no look names');

  // The terminal gets focus: the report a terminal sends when its window
  // comes to the front.
  await tui.type('\x1b[I');
  await s.marked(s.mark(newest), 'the one read mark, up to the newest arrival, once the terminal has focus');
  await s.noMark('no second read mark', 1500);
});

// Whether a conversation's row in the page's list shows its unread dot.
const dot = (list, id) => /aria-label="unread"/.test(list.match(new RegExp(`<button[^>]*data-id="${id}"[^>]*>.*?</button>`))?.[0] || '');

behavior('conversation/look-lapses', 'after a page\'s look named the conversation slk shows, an arrival is not marked read, and its unread dot shows in the list, once the page did not renew the look for 35 s, or its event stream closed, or slk\'s herdr tab stopped being the one viewed, or the look ended inside slk\'s 5 s wait; the next valid look, or the tab viewed again, sends the mark that waited', async (t) => {
  const s = await watched(t);
  const { w, herdr, general } = s;
  let { r } = s;
  const look = () => s.look([s.here], 'reader', w.workspace.team.id, r);
  const unread = () => r.part('list').then((list) => dot(list, general.id));
  const read = () => until(async () => !(await unread()), 'the conversation\'s row without its unread dot once its mark went out');
  // Whether the dot showed for each arrival that was not marked.
  const dots = {};
  assert.equal(await unread(), false, 'the conversation is read at the start');

  // The look ends inside slk's wait.
  await look();
  const inside = await s.arrives('The van is outside.');
  await s.look([]);
  await s.noMark('no read mark for an arrival whose look ended inside slk\'s wait');
  dots['the look ended inside slk\'s wait'] = await unread();
  await look();
  await s.marked(s.mark(inside), 'the mark that waited, sent by the next valid look');
  await read();

  // slk's herdr tab is not the one viewed.
  await look();
  herdr.view(false);
  const hidden = await s.arrives('Parking is full.');
  await s.noMark('no read mark for an arrival while slk\'s tab is not viewed');
  dots['slk\'s tab stopped being the one viewed'] = await unread();
  herdr.view(true);
  await look();
  await s.marked(s.mark(hidden), 'the mark that waited, sent once the tab is viewed again');
  await read();

  // The page's event stream closes.
  await look();
  r.stream.close();
  const left = await s.arrives('The dock opens at seven.');
  await s.noMark('no read mark for an arrival after the looking page\'s event stream closed');
  r = await reader(w, { http: w.page.http, stream: w.page.stream }, { headers: r.headers, token: r.prefix.slice(1) });
  await until(async () => (await shows(r)) === general.id, 'the page reading again');
  dots['the page\'s event stream closed'] = await unread();
  await look();
  await s.marked(s.mark(left), 'the mark that waited, sent by the next valid look of a page that holds the stream');
  await read();

  // The look is not renewed for 35 s.
  await look();
  await s.noMark('no read mark while the look ages past 35 s, nothing having arrived', 36_000);
  const late = await s.arrives('The lift is fixed.');
  await s.noMark('no read mark for an arrival after the look was not renewed for 35 s');
  dots['the look was not renewed for 35 s'] = await unread();
  await look();
  await s.marked(s.mark(late), 'the mark that waited, sent by the look renewed');

  assert.deepEqual(dots, { 'the look ended inside slk\'s wait': true, 'slk\'s tab stopped being the one viewed': true, 'the page\'s event stream closed': true, 'the look was not renewed for 35 s': true }, 'the unread dot shows in the list for each arrival that was not marked read');
});

behavior('conversation/crafted-look-bounded', 'look reports of any content, at any rate, under any number of page names make slk do at most what the terminal\'s focus does: mark read the messages that arrive in the conversation slk shows; it marks nothing in another conversation, nothing that did not arrive, and nothing past the newest arrival, and it counts at most 8 pages\' reports at once', async (t) => {
  const s = await watched(t);
  const { w, r, general, launch } = s;
  const old = w.workspace.history('general').at(-1);

  // Reports of any content, under many names, as fast as they go, none
  // naming the conversation slk shows.
  const crafted = [[`${launch.id}/`], ['C0NOSUCH/'], [`${general.id}/9999999999.000100`], [`${general.id}/${old.ts}`], [`${launch.id}/`, 'D0NOSUCH/', '/'], ['../', '', `${general.id}`], ['x'.repeat(4000)], Array.from({ length: 300 }, (_, i) => `C${i}/`)];
  const place = await r.place();
  const posts = [];
  for (let i = 0; i < 48; i++) posts.push(r.post({ id: `crafted-${i}`, place, team: w.workspace.team.id, type: 'look', page: `crafted-${i}`, seen: crafted[i % crafted.length] }));
  for (const got of await Promise.all(posts)) assert.ok([202, 400].includes(got.status), `slk's door takes a look or refuses it as malformed: ${got.status} ${got.body}`);
  const elsewhere = await w.workspace.post('launch', { from: 'ben', text: 'The banner is printed.' });
  await s.noMark('no read mark for an arrival in another conversation, and none for what did not arrive');

  // Eight pages' reports count: the first names the conversation, seven
  // later ones another.
  await s.look([s.here], 'first');
  for (let i = 1; i <= 7; i++) await s.look([`${launch.id}/`], `later-${i}`);
  const kept = await s.arrives('The van is outside.');
  await s.marked(s.mark(kept), 'one read mark for an arrival the first of eight reporting pages looks at');

  // Eight more pages report: the first one's report is no longer counted.
  for (let i = 8; i <= 15; i++) await s.look([`${launch.id}/`], `later-${i}`);
  const dropped = await s.arrives('Parking is full.');
  await s.noMark('no read mark once eight newer pages have reported: the ninth page back is not counted');
  await s.look([s.here], 'first');
  await s.marked(s.mark(dropped), 'one read mark, up to the newest arrival and no further, once the page reports again');

  // Every mark named the conversation slk shows and a message that arrived there.
  assert.deepEqual(s.since(), [s.mark(kept), s.mark(dropped)], `Slack got no mark for #launch's arrival (${elsewhere.ts}) and none past the newest arrival`);
});

behavior('conversation/look-in-a-view-marks-nothing', 'while slk shows Threads, Activity or Drafts in the conversation\'s place, a page\'s look that names the conversation marks nothing read when a message arrives in it; back in the conversation, a look counts again', async (t) => {
  const s = await watched(t);
  const { r, general } = s;
  let newest;
  for (const [view, title] of [['threads', 'Threads'], ['activity', 'Activity'], ['drafts', 'Drafts']]) {
    await r.act({ type: 'open-view', view });
    await until(async () => text(await r.part('channel')).includes(`slk is showing ${title}.`), `slk showing ${title} in the conversation's place`);
    await s.look([s.here]);
    newest = await s.arrives(`A message behind ${title}.`);
    await s.noMark(`no read mark for the conversation while slk shows ${title}, whatever the page's look names`);
  }
  await r.act({ type: 'open-conversation', channel: general.id });
  await until(async () => (await shows(r)) === general.id, 'slk showing #general again');
  await s.look([s.here]);
  await s.marked(s.mark(newest), 'one read mark, up to the newest arrival, once slk shows the conversation and a page looks at it');
});
